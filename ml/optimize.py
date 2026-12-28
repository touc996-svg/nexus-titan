"""Registry-compatible bounded adaptation. Only trusted server-provided base artifacts."""
import sys,json,time,platform,resource
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent.parent))
import numpy as np
from ml.engine import *
from ml.adapt import adapt_transformer,distill_mlp

def optimize(raw):
    start=time.perf_counter();cpu=time.process_time()
    base,original,cfg,mode=raw['base'],raw['original'],raw['config'],raw['mode']
    validate(original);validate(cfg);insist(not ({'lrDecay','gradientClipNorm'} & set(cfg['training'])),'optimization_schedule_not_supported');a=cfg['architecture'];insist(a==base['artifact']['architecture'],'optimization_architecture')
    def key(x):return digest(normal_text(x)) if isinstance(x,str) else digest(np.asarray(x['x'],dtype=float).tolist())
    old={key(x) for p in ('train','validation','holdout') for x in original['dataset'][p]}
    insist(not any(key(x) in old for p in ('train','validation','holdout') for x in cfg['dataset'][p]),'optimization_contamination')
    epochs=cfg['training']['epochs'];insist(epochs<=100,'optimization_epoch_limit')
    if mode=='lora':
        r=adapt_transformer(base,original,cfg,raw['rank'],epochs,cfg['training']['learningRate']);m=r['manifest'];history=m['trainingHistory'];selected=m['selectedEpoch'];initial=m['baseHoldout'];extra={'adapter':r['adapter']}
    elif mode=='distill':
        r=distill_mlp(base,cfg,epochs);m=r['manifest'];history=m['history'];selected=min(history,key=lambda h:h['validation']['loss'])['epoch'];initial=m['teacherHoldout'];extra={'teacherParameters':m['teacherParameters'],'studentParameters':m['studentParameters']}
    else:raise ValueError('invalid_optimization_mode')
    artifact=r['artifact'];arch=artifact['architecture'];token=Tokenizer(vocabulary=artifact['vocabulary']) if artifact['vocabulary'] else None
    n=len(token.vocab) if token else 0;net=Network(arch,np.random.default_rng(1),n,artifact['weights']);edge=Network(arch,np.random.default_rng(1),n,dequantize(artifact['quantized']))
    tr,ho=[batch_data(arch,cfg['dataset'][p],token) for p in ('train','holdout')]
    labels=tr[1].reshape(-1) if tr[2] is None else tr[1][tr[2]];targets=ho[1].reshape(-1) if ho[2] is None else ho[1][ho[2]]
    freq=np.bincount(labels,minlength=n or arch['classes'])+1
    return {'artifact':artifact,'optimization':{'mode':mode,'sourceArtifactSha256':base['artifactSha256'],**extra},'manifest':{'engine':VERSION,'datasetFingerprint':digest(cfg['dataset']),'splitFingerprints':{s:digest(cfg['dataset'][s]) for s in ('train','validation','holdout')},'dataset':{k:cfg['dataset'][k] for k in ('name','license','provenance','synthetic')},'architecture':arch,'trainingParameters':{'epochs':epochs,'mode':mode,'rank':raw.get('rank'),'seed':515 if mode=='lora' else 616,'learningRate':cfg['training']['learningRate'] if mode=='lora' else .08},'dependencies':{'python':platform.python_version(),'numpy':np.__version__},'hardware':{'machine':platform.machine(),'system':platform.system(),'device':'CPU','gpuUsed':False},'checkpoint':{'epoch':selected,'sha256':digest(artifact['weights'])},'parameterCount':sum(p.size for p in net.p.values()),'methodology':'Exact sample disjointness from all source splits; validation-only selection; holdout never optimized.','results':{'history':history,'initialHoldout':initial,'holdout':evaluate(net,ho),'quantizedHoldout':evaluate(edge,ho),'baselineAccuracy':float((targets==freq.argmax()).mean()),'baselineLoss':float(-np.log(freq[targets]/freq.sum()).mean()),'elapsedMs':(time.perf_counter()-start)*1000,'cpuMs':(time.process_time()-cpu)*1000,'peakRssKiB':resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,'artifactBytes':len(canonical(artifact).encode()),'externalComputeInvocations':0},'limitations':['CPU only; no optimizer checkpoint recovery for adaptations; bounded output-head LoRA or MLP student distillation only.','No independent external evaluation or semantic contamination guarantee.']}}
if __name__=='__main__':
    try:print(canonical({'type':'result','result':optimize(json.load(sys.stdin))}),flush=True)
    except (ValueError,KeyError,TypeError,OverflowError) as exc:print(canonical({'type':'error','error':str(exc)[:120]}),flush=True);sys.exit(2)
