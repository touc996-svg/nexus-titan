"""Offline bounded parameter-efficient adaptation and distillation experiments.
The core registry/inference can read compatible artifacts; these experiments are intentionally CLI-only.
"""
import copy,json,sys,time,math
from pathlib import Path
import numpy as np
from ml.engine import Network,Tokenizer,batch_data,softmax,cross_entropy,evaluate,digest,quantize,validate,normal_text,insist
from ml.fixtures import config

def adapt_transformer(base,original,new,rank=2,epochs=35,lr=.025):
    insist(type(rank) is int and 1<=rank<=4 and type(epochs) is int and 1<=epochs<=100 and 0<lr<=.1,'adapter_parameters')
    validate(original);validate(new);a=base['artifact']['architecture'];insist(a['kind']=='transformer' and new['architecture']==a,'adapter_architecture')
    known={normal_text(x) for part in ('train','validation','holdout') for x in original['dataset'][part]}
    insist(not any(normal_text(x) in known for part in ('train','validation','holdout') for x in new['dataset'][part]),'adapter_contamination')
    token=Tokenizer(vocabulary=base['artifact']['vocabulary']);rng=np.random.default_rng(515);net=Network(a,rng,len(token.vocab),base['artifact']['weights'])
    old=net.export();X=rng.normal(0,.06,(a['width'],rank));Y=np.zeros((rank,len(token.vocab)))
    trainset,val,hold=[batch_data(a,new['dataset'][p],token) for p in ('train','validation','holdout')]
    # Freeze entire backbone and original output head; train only low-rank delta A@B.
    def features(ds):logits,cache=net.forward(ds[0]);return logits,cache[-1]
    train_logits,train_h=features(trainset);val_logits,val_h=features(val)
    initial=evaluate(net,hold);best=None;history=[]
    for epoch in range(epochs):
        for ix in np.array_split(rng.permutation(len(train_h)),max(1,math.ceil(len(train_h)/16))):
            h=train_h[ix];logits=train_logits[ix]+h@X@Y;_,_,g,_=cross_entropy(logits,trainset[1][ix],trainset[2][ix]);dY=(h@X).reshape(-1,rank).T@g.reshape(-1,g.shape[-1]);dX=h.reshape(-1,h.shape[-1]).T@(g@Y.T).reshape(-1,rank);X-=lr*dX;Y-=lr*dY
        loss,acc,_,_=cross_entropy(val_logits+val_h@X@Y,val[1],val[2]);history.append({'epoch':epoch+1,'validationLoss':loss,'validationAccuracy':acc})
        if best is None or loss<best[0]:best=(loss,X.copy(),Y.copy(),epoch+1)
    assert digest(old)==digest(net.export())
    _,X,Y,epoch=best;merged=copy.deepcopy(old);merged['out']=(net.p['out']+X@Y).tolist();adapted=Network(a,rng,len(token.vocab),merged)
    artifact={'format':'titan.numpy.model.v2','architecture':a,'weights':merged,'quantized':quantize(adapted.p),'vocabulary':token.vocab}
    return {'artifact':artifact,'baseArtifactSha256':base['artifactSha256'],'adapter':{'rank':rank,'left':X.tolist(),'right':Y.tolist(),'trainableParameters':X.size+Y.size,'frozenBaseDigest':digest(old)},'manifest':{'datasetFingerprint':digest(new['dataset']),'selectedEpoch':epoch,'trainingHistory':history,'baseHoldout':initial,'adaptedHoldout':evaluate(adapted,hold),'scope':'CLI low-rank output adaptation; merged output weights only; synthetic fixture; no enterprise publication.'}}
def distill_mlp(teacher,cfg,epochs=40):
    validate(cfg);a=copy.deepcopy(cfg['architecture']);insist(a['kind']=='mlp' and teacher['artifact']['architecture']==a,'teacher_architecture')
    rng=np.random.default_rng(616);base=Network(a,rng,weights=teacher['artifact']['weights']);small={**a,'hidden':[4]};student=Network(small,rng);tr,va,ho=[batch_data(a,cfg['dataset'][p],None) for p in ('train','validation','holdout')]
    best=None;history=[];temperature=2.;teacher_logits=base.forward(tr[0])[0];teacher_probs=softmax(teacher_logits/temperature)
    for epoch in range(epochs):
        for ix in np.array_split(rng.permutation(len(tr[0])),8):
            logits,cache=student.forward(tr[0][ix]);_,_,hard,_=cross_entropy(logits,tr[1][ix]);soft=(softmax(logits/temperature)-teacher_probs[ix])*(temperature/len(ix));grad=student.backward(.5*hard+.5*soft,cache)
            for n,p in student.p.items():p-=.08*grad[n]
        val=evaluate(student,va);history.append({'epoch':epoch+1,'validation':val})
        if best is None or val['loss']<best[0]:best=(val['loss'],student.export())
    trained=Network(small,rng,weights=best[1]);artifact={'format':'titan.numpy.model.v2','architecture':small,'weights':best[1],'quantized':quantize(trained.p),'vocabulary':None}
    return {'artifact':artifact,'teacherArtifactSha256':teacher['artifactSha256'],'manifest':{'datasetFingerprint':digest(cfg['dataset']),'teacherParameters':sum(p.size for p in base.p.values()),'studentParameters':sum(p.size for p in trained.p.values()),'teacherHoldout':evaluate(base,ho),'studentHoldout':evaluate(trained,ho),'history':history,'temperature':temperature,'scope':'CLI distillation using teacher soft targets on training only; synthetic fixture, not published.'}}
def adapted_config(original):
    c=copy.deepcopy(original);c['dataset']['name']='Synthetic shifted token association'
    for part in ('train','validation','holdout'):
        c['dataset'][part]=[s.translate(str.maketrans('xyz','yzx')) for s in original['dataset'][part]]
    c['dataset']['provenance']='Separate shifted grammar; no exact duplicate with base documents'
    return c
if __name__=='__main__':
    import hashlib
    # A JS-compatible digest is assigned by Node on registry ingestion; standalone experiments record canonical Python digest.
    load=lambda k:json.loads(Path('evidence/v2/'+k+'-trained-model.json').read_text())
    original=config('transformer');new=adapted_config(original);a=adapt_transformer(load('transformer'),original,new)
    d=distill_mlp(load('mlp'),config('mlp'))
    Path('evidence/v2/adapter-dataset.json').write_text(json.dumps(new,indent=2)+'\n')
    for kind,obj in [('lora-output-adapter',a),('distilled-mlp',d)]:
        obj['canonicalArtifactSha256']=digest(obj['artifact']);Path('evidence/v2/'+kind+'.json').write_text(json.dumps(obj,indent=2)+'\n')
    print(json.dumps({'adapter':{k:v for k,v in a['manifest'].items() if k!='trainingHistory'},'distillation':{k:v for k,v in d['manifest'].items() if k!='history'}},indent=2))
