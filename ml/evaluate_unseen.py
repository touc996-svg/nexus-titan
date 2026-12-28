"""Separately constructed synthetic audit fixtures; not third-party data.
Never calls train or mutates weights. Compares against all development samples.
"""
import json,random,math,sys
from pathlib import Path
import numpy as np
from ml.engine import Network,Tokenizer,batch_data,normal_text,digest,softmax
def extra(kind):
    if kind=="mlp":
        return [{"x":[round(v+(.07*math.sin(i*(j+1)+.43)),6) for j,v in enumerate(([1.15,.1,-.1],[-.85,1.2,.2],[-.95,-1.2,.8])[i%3])],"y":i%3} for i in range(45)]
    if kind=="cnn":
        data=[]
        for i in range(36):
            y=i%2;p=(i//2)%6;x=np.array([[.17*math.cos(i+rr*3+cc*2) for cc in range(6)] for rr in range(6)])
            if y==0:x[p,:]+=.9
            else:x[:,p]+=.9
            data.append({"x":x.tolist(),"y":y})
        return data
    rng=random.Random(84317)
    return [f"{'abc'[i%3]} {'xyz'[i%3]} {'abc'[i%3]} {'xyz'[i%3]} {'abc'[i%3]} {'xyz'[i%3]} {rng.randrange(100000,999999)}" for i in range(36)]
def main():
    report={}
    for kind in ('mlp','cnn','transformer'):
        c=json.loads(Path(f'datasets/{kind}.json').read_text());r=json.loads(Path(f'evidence/v2/{kind}-trained-model.json').read_text());a=r['artifact'];data=extra(kind)
        fingerprint=lambda x:digest(normal_text(x)) if isinstance(x,str) else digest(np.asarray(x['x'],dtype=float).tolist())
        known={fingerprint(row) for split in ('train','validation','holdout') for row in c['dataset'][split]}
        assert not any(fingerprint(x) in known for x in data),'contaminated audit'
        assert len({fingerprint(x) for x in data})==len(data),'duplicate audit'
        tok=Tokenizer(vocabulary=a['vocabulary']) if kind=='transformer' else None
        net=Network(a['architecture'],np.random.default_rng(1),len(tok.vocab) if tok else 0,a['weights'])
        x,y,mask=batch_data(a['architecture'],data,tok);pred=softmax(net.forward(x)[0]);p=pred.reshape(-1,pred.shape[-1]);yy=y.reshape(-1);sel=np.ones(len(yy),dtype=bool) if mask is None else mask.reshape(-1);observed=p[np.arange(len(yy)),yy][sel];loss=float(-np.log(np.maximum(observed,1e-15)).mean());accuracy=float((p.argmax(1)[sel]==yy[sel]).mean())
        report[kind]={'samples':len(data),'targets':int(sel.sum()),'accuracy':accuracy,'loss':loss,'perplexity':math.exp(loss) if tok else None,'fingerprint':digest(data),'overlapWithDevelopmentSplits':0,'artifactSha256':r['artifactSha256'],'scope':'New synthetic fixture generated separately after fitting; not external or third-party evaluation.'}
        Path(f'evidence/v2/{kind}-unseen-dataset.json').write_text(json.dumps(data,indent=2)+'\n')
    Path('evidence/v2/unseen-audit.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report,indent=2))
if __name__=='__main__':main()
