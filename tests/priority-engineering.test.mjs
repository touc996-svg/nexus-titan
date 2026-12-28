import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,createHash} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {openStore,createUser,sha} from '../src/store.mjs'
import {titanServer} from '../src/server.mjs'
import {fixture} from '../src/fixture.mjs'
import {workOnce} from '../src/runtime.mjs'
import {weights,rng,seededEpochOrder,momentumUpdate,finiteTraining,trainTitanModel} from '../src/model.ts'
const receipt=(id,output)=>console.log(JSON.stringify({capabilityId:'TITAN-'+id,output}))
const small=()=>{const f=fixture();f.parameters.epochs=12;return f}
test('TITAN-0016 seeded parameter initialization matches independent LCG reference and rejects invalid seed',()=>{
 const a=fixture().architecture,w=weights(a,42)
 // Independent integer arithmetic uses BigInt, not the implementation's Math.imul.
 let state=42n;const expected=Array.from({length:25},()=>{state=(state*1664525n+1013904223n)%4294967296n;return (Number(state)/4294967296-.5)*.5})
 assert.deepEqual([...w.hidden.flat(),...w.output],expected);assert.deepEqual(weights(a,42),w);assert.notDeepEqual(weights(a,43),w);assert.throws(()=>weights(a,0),/seed_invalid/)
 receipt('0016',{count:expected.length,digest:sha(w),differentSeedChangesWeights:true,invalidSeedDenied:true})
})
test('TITAN-0017 seeded epoch shuffle is reproducible across epochs, permutation preserved and invalid length rejected',()=>{
 const first=rng(43),second=rng(43),a=seededEpochOrder(12,first),b=seededEpochOrder(12,first)
 assert.deepEqual(a,seededEpochOrder(12,second));assert.deepEqual(b,seededEpochOrder(12,second));assert.notDeepEqual(a,b);assert.deepEqual([...a].sort((x,y)=>x-y),Array.from({length:12},(_,i)=>i));assert.throws(()=>seededEpochOrder(0,second),/shuffle_length/)
 receipt('0017',{epoch1:a,epoch2:b,invalidLengthDenied:true})
})
test('TITAN-0019 momentum update matches two independent numerical reference steps; nonfinite denied',()=>{
 const [w,v]=momentumUpdate(1,0,.5,.1,.9);assert.equal(w,.95);assert.equal(v,.5)
 const [w2,v2]=momentumUpdate(w,v,-.2,.1,.9);assert.ok(Math.abs(v2-.25)<1e-12&&Math.abs(w2-.925)<1e-12);assert.throws(()=>momentumUpdate(w2,v2,NaN,.1,.9),/nonfinite/)
 receipt('0019',{weights:[w,w2],velocity:[v,v2],nonfiniteDenied:true})
})
test('TITAN-0021 actual selected epoch corresponds to lowest validation history and final artifact',async()=>{
 const f=small(),r=await trainTitanModel(f),c=r.manifest.checkpoint,e=r.manifest.results.experiments.find(x=>x.learningRate===c.selectedLearningRate)
 const min=Math.min(...e.history.map(x=>x.loss));assert.ok(Math.abs(min-e.validation.loss)<1e-9);assert.equal(e.bestEpoch,c.epoch);assert.equal(e.checkpointSha256,sha(r.artifact.checkpoint));f.parameters.epochs=0;await assert.rejects(trainTitanModel(f),/parameters_invalid/)
 receipt('0021',{epoch:c.epoch,minimumValidationLoss:min,artifactCheckpointMatch:true,invalidTrainingDenied:true})
})
test('TITAN-0023 actual training finite guard rejects overflow and NaN; correct finite weights accepted',async()=>{
 assert.doesNotThrow(()=>finiteTraining({hidden:[[1]],output:[2]},.2));assert.throws(()=>finiteTraining({hidden:[[Infinity]],output:[2]},.2),/nonfinite_training/);assert.throws(()=>finiteTraining({hidden:[[1]],output:[2]},NaN),/nonfinite_training/)
 const f=small();f.dataset.train[0].x[0]=Infinity;await assert.rejects(trainTitanModel(f),/dataset_invalid/)
 receipt('0023',{finiteAccepted:true,infiniteWeightsAndLossRejected:true,invalidTrainingDataRejected:true})
})
test('TITAN-0045 actual dense training memory profiling records RSS samples and denies invalid config',async()=>{
 const f=small(),r=await trainTitanModel(f),m=r.manifest.results.memory
 assert.ok(m.startRssBytes>0&&m.endRssBytes>0&&m.peakSampledRssBytes>=m.startRssBytes);f.architecture.hidden=1000;await assert.rejects(trainTitanModel(f),/architecture_invalid/)
 receipt('0045',m)
})
let s,dir,server,base,manager,engineer,foreign,a,b
const password='Synthetic engineering fixture password'
before(async()=>{
 dir=mkdtempSync(join(tmpdir(),'titan-engineering-'));s=openStore(join(dir,'test.sqlite'),randomBytes(32).toString('hex'))
 for(const [tenant,username,role] of [['alpha','manager','manager'],['alpha','engineer','engineer'],['beta','manager','manager']])createUser(s,{tenant,username,password,role})
 server=titanServer(s);server.listen(0,'127.0.0.1');await once(server,'listening');base='http://127.0.0.1:'+server.address().port+'/api/'
 manager=(await api('login',{tenant:'alpha',username:'manager',password},null)).token;engineer=(await api('login',{tenant:'alpha',username:'engineer',password},null)).token;foreign=(await api('login',{tenant:'beta',username:'manager',password},null)).token
 for(const seed of [42,43]){const input=small();input.parameters.seed=seed;const q=await api('models',{name:'Training '+seed,input},engineer,202);assert.ok(await workOnce(s));await api('models/'+q.modelId+'/review',{});await api('models/'+q.modelId+'/publish',{});if(!a)a=q.modelId;else b=q.modelId}
})
after(async()=>{server?.closeAllConnections();server?.close();s?.close();if(dir)rmSync(dir,{recursive:true,force:true})})
async function api(path,body,t=manager,expected=200){const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(t?{authorization:'Bearer '+t}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const result=await r.json();assert.equal(r.status,expected,JSON.stringify(result));return result}
test('TITAN-0053 comparison endpoint reports actual comparable model experiment metrics and denies foreign tenant',async()=>{
 const r=await api('v5/experiment-compare',{left:a,right:b},engineer);assert.equal(r.rows.length,2);assert.ok(r.rows.every(x=>x.loss>0&&x.parameters===25));await api('v5/experiment-compare',{left:a,right:b},foreign,404);await api('v5/experiment-compare',{left:a,right:a},engineer,400)
 receipt('0053',{models:r.rows.map(x=>({id:x.id,loss:x.loss,parameters:x.parameters})),dataset:r.datasetFingerprint,foreignDenied:404,duplicateDenied:400,scope:r.scope})
})
test('TITAN-0058 actual API parameter count agrees with number of stored artifact coefficients; foreign denied',async()=>{
 const r=await api('models/'+a,undefined,engineer),m=r.result.manifest,w=r.result.artifact.checkpoint
 assert.equal(m.parameterCount,w.hidden.flat().length+w.output.length);await api('models/'+a,undefined,foreign,404)
 receipt('0058',{parameters:m.parameterCount,actualCoefficients:w.hidden.flat().length+w.output.length,foreignDenied:404,scope:'HTTP model detail provides measured architecture count; browser rendering pending.'})
})
test('TITAN-0337 real sequential serving RSS measurements, successful and failed predictions, explicit confirmation and tenant isolation',async()=>{
 const r=await api('v5/serving-memory',{id:a,inputs:[[2,.1],[1]],confirm:true},engineer);assert.equal(r.succeeded,1);assert.equal(r.rssSamplesBytes.length,3);assert.ok(r.peakSampledRssBytes>=r.rssBeforeBytes);await api('v5/serving-memory',{id:a,inputs:[[2,.1]],confirm:false},engineer,403);await api('v5/serving-memory',{id:a,inputs:[[2,.1]],confirm:true},foreign,404);receipt('0337',r)
})
test('TITAN-0439 verified artifact provenance receipt and cross-tenant denial; recompute manifest digest',async()=>{
 const r=await api('v5/provenance?id='+a,undefined,engineer),m=await api('models/'+a,undefined,engineer)
 assert.equal(r.manifestSha256,sha(m.result.manifest));assert.equal(r.artifactSha256,m.result.artifactSha256);const {receiptSha256,...data}=r;assert.equal(receiptSha256,sha(data));await api('v5/provenance?id='+a,undefined,foreign,404);receipt('0439',r)
})
test('TITAN-0266 CPU probe performs known NumPy matrix multiplication, denies unauthorized role',async()=>{
 const r=await api('v5/compute-profile');assert.equal(r.cpu.available,true);assert.deepEqual(r.cpu.observed,[4,10]);await api('v5/compute-profile',undefined,engineer,403);receipt('0266',{cpu:r.cpu,architecture:r.architecture,engineerDenied:403})
})
test('TITAN-0267 GPU runtime detection distinguishes available, unavailable and not probed without CPU fallback',async()=>{
 const r=await api('v5/compute-profile');for(const kind of ['cuda','mps'])assert.equal(typeof r.gpu[kind].available,'boolean');await api('v5/compute-profile',undefined,null,401);receipt('0267',{gpu:r.gpu,scope:'Runtime availability only; no GPU execution claimed.',unauthenticated:401})
})

test('TITAN-0319 configurable NumPy gradient clipping records measured pre/post norms and rejects invalid bound',async()=>{
 const {spawnSync}=await import('node:child_process')
 const p=spawnSync(process.env.TITAN_PYTHON||'python3',['-c',`
import json
from ml.fixtures import config
from ml.engine import train
c=config('mlp');c['training'].update(epochs=4,gradientClipNorm=.01)
r=train(c)['manifest']['results']['history'];assert any(x['gradientClip']['clippedBatches']>0 for x in r)
assert all(x['gradientClip']['maxAfter']<=.010000001 for x in r)
c['training']['gradientClipNorm']=0
try: train(c);raise AssertionError('invalid clip accepted')
except ValueError as e: assert str(e)=='invalid_training_schedule'
print(json.dumps({'epochs':[x['gradientClip'] for x in r],'invalidBoundDenied':True}))
`],{encoding:'utf8',timeout:15000,env:{...process.env,OPENBLAS_NUM_THREADS:'1'}})
 assert.equal(p.status,0,p.stderr);receipt('0319',JSON.parse(p.stdout))
})
test('TITAN-0320 actual NumPy learning rate decay applied per epoch with reproducible checkpoint recovery',async()=>{
 const {spawnSync}=await import('node:child_process')
 const p=spawnSync(process.env.TITAN_PYTHON||'python3',['-c',`
import json
from ml.fixtures import config
from ml.engine import train,digest
c=config('mlp');c['training'].update(epochs=8,patience=20,lrDecay=.8)
checkpoints=[];r=train(c,emit=lambda cp: checkpoints.append(cp))
history=r['manifest']['results']['history'];rates=[x['learningRate'] for x in history]
assert len(rates)==8 and all(abs(x-c['training']['learningRate']*.8**i)<1e-12 for i,x in enumerate(rates))
recovered=train(c,resume=checkpoints[0]);assert digest(recovered['artifact'])==digest(r['artifact'])
c['training']['lrDecay']=1.5
try: train(c);raise AssertionError('invalid schedule accepted')
except ValueError as e: assert str(e)=='invalid_training_schedule'
print(json.dumps({'rates':rates,'resumedEpoch':checkpoints[0]['epoch'],'exactRecoveredArtifact':True,'invalidScheduleDenied':True}))
`],{encoding:'utf8',timeout:15000,env:{...process.env,OPENBLAS_NUM_THREADS:'1'}})
 assert.equal(p.status,0,p.stderr);receipt('0320',JSON.parse(p.stdout))
})
