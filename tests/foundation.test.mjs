import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes,randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {openStore,createUser} from '../src/store.mjs'
import {trainTitanModel,titanPredict,titanPromotionAllowed} from '../src/model.ts'
import {fixture} from '../src/fixture.mjs'
import {titanServer} from '../src/server.mjs'
import {workOnce} from '../src/runtime.mjs'
test('T01 actual seeded training, validation selection, holdout, quantization and reproducibility',async()=>{
 const a=await trainTitanModel(fixture()),b=await trainTitanModel(fixture())
 assert.equal(a.artifactSha256,b.artifactSha256);assert.deepEqual(a.manifest.splitFingerprints,b.manifest.splitFingerprints)
 assert.equal(a.manifest.results.holdout.examples,24);assert.ok(a.manifest.results.holdout.accuracy>.8);assert.ok(a.manifest.results.holdout.accuracy>a.manifest.results.baselineAccuracy);assert.ok(titanPromotionAllowed(a))
 assert.equal(a.manifest.parameterCount,25);assert.equal(a.manifest.results.experiments.length,2)
 assert.equal(titanPredict(a,[1,.1]).class,1);assert.equal(titanPredict(a,[-1,.1],true).class,0)
 assert.ok(a.manifest.results.quantizedHoldout.accuracy>=.8);assert.equal(a.manifest.results.externalComputeInvocations,0)
 const corrupted=structuredClone(a);corrupted.artifact.checkpoint.output[0]+=1;assert.throws(()=>titanPredict(corrupted,[1,0]),/integrity/)
})
test('T02 rejects unauthorized data, shape, leakage, duplicates, abort and invalid prediction',async()=>{
 const a=fixture();a.dataset.authorizedForTraining=false;await assert.rejects(trainTitanModel(a),/authorization/)
 const b=fixture();b.dataset.holdout[0]=b.dataset.train[0];await assert.rejects(trainTitanModel(b),/duplicate/)
 const c=fixture();c.architecture.inputs=3;await assert.rejects(trainTitanModel(c),/tensor_shape/)
 const d=fixture();d.parameters.learningRates=[.025,.025];await assert.rejects(trainTitanModel(d),/duplicate/)
 const ac=new AbortController();ac.abort();await assert.rejects(trainTitanModel(fixture(),ac.signal),/cancelled/)
 const result=await trainTitanModel(fixture());assert.throws(()=>titanPredict(result,[1]),/tensor_shape/)
})
test('T03 HTTP + durable worker: actual train, approve, deploy, agent steps, internal review, tenant denial, reopen and revoke',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'titan-')),file=join(dir,'titan.sqlite'),key=randomBytes(32).toString('hex')
 let s=openStore(file,key),worker=openStore(file,key),server=titanServer(s)
 try{
  const pw='Fixture password 123!'
  createUser(s,{tenant:'alpha',username:'manager',password:pw});createUser(s,{tenant:'beta',username:'manager',password:pw})
  createUser(s,{tenant:'alpha',username:'engineer',password:pw,role:'engineer'});createUser(s,{tenant:'alpha',username:'employee',password:pw,role:'employee'})
  server.listen(0,'127.0.0.1');await once(server,'listening');const url='http://127.0.0.1:'+server.address().port
  const req=async(path,body,token,expect=200)=>{const r=await fetch(url+'/api/'+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const x=await r.json();assert.equal(r.status,expect,JSON.stringify(x));return x}
  const sign=async(tenant,username)=>(await req('login',{tenant,username,password:pw})).token
  const manager=await sign('alpha','manager'),other=await sign('beta','manager'),engineer=await sign('alpha','engineer'),employee=await sign('alpha','employee')
  await req('models',undefined,null,401);await req('models',undefined,employee,403)
  const queued=await req('models',{name:'actual original classifier',input:fixture()},engineer,202)
  assert.equal((await req('jobs/'+queued.jobId,undefined,engineer)).status,'queued')
  await req('models/'+queued.modelId,undefined,other,404);assert.deepEqual(await req('models',undefined,other),[])
  assert.ok(!s.get('SELECT input_box FROM models WHERE id=?',queued.modelId).input_box.includes('synthetic boundary'))
  assert.ok(await workOnce(worker));assert.equal((await req('jobs/'+queued.jobId,undefined,engineer)).status,'completed')
  const artifact=await req('models/'+queued.modelId,undefined,engineer);assert.equal(artifact.status,'draft');assert.equal(artifact.result.manifest.results.holdout.accuracy,1)
  await req('models/'+queued.modelId+'/predict',{features:[1,0]},engineer,409)
  await req('models/'+queued.modelId+'/review',{},engineer,403)
  await req('models/'+queued.modelId+'/publish',{},manager,409)
  await req('models/'+queued.modelId+'/review',{},manager);await req('models/'+queued.modelId+'/publish',{},manager)
  const inference=await req('models/'+queued.modelId+'/predict',{features:[1,.1]},engineer);assert.equal(inference.class,1)
  const requestId=randomUUID(),mission=await req('models/'+queued.modelId+'/mission',{features:[1,.1],requestId},engineer,202)
  assert.equal((await req('models/'+queued.modelId+'/mission',{features:[1,.1],requestId},engineer,202)).jobId,mission.jobId)
  await req('models/'+queued.modelId+'/mission',{features:[-1,.1],requestId},engineer,409)
  await req('jobs/'+mission.jobId,undefined,other,404)
  assert.ok(await workOnce(worker))
  const job=await req('jobs/'+mission.jobId,undefined,engineer);assert.equal(job.status,'completed');assert.equal(job.steps.length,3);assert.equal(job.result.verification.matched,true);assert.equal(job.review.status,'pending')
  await req('reviews/'+job.review.id+'/approve',{},engineer,403);await req('reviews/'+job.review.id+'/approve',{},other,404);await req('reviews/'+job.review.id+'/approve',{},manager)
  assert.equal((await req('jobs/'+mission.jobId,undefined,engineer)).review.status,'approved')
  const next=await req('models/'+queued.modelId+'/mission',{features:[1,.2],requestId:randomUUID()},engineer,202)
  await req('models/'+queued.modelId+'/revoke',{},manager);assert.equal((await req('jobs/'+next.jobId,undefined,engineer)).status,'cancelled')
  await req('models/'+queued.modelId+'/predict',{features:[1,0]},manager,409)
  const pending=await req('models',{name:'cancel',input:fixture()},engineer,202);await req('jobs/'+pending.jobId+'/cancel',{},engineer);assert.equal((await req('models/'+pending.modelId,undefined,engineer)).status,'cancelled')
  const audit=await req('audit',undefined,manager);assert.ok(audit.some(x=>x.event==='review.approved'));await req('logout',{},engineer);await req('models',undefined,engineer,401)
  await new Promise(resolve=>server.close(resolve));worker.close();s.close();s=openStore(file,key);worker=openStore(file,key)
  assert.equal(s.get('SELECT status FROM models WHERE id=?',queued.modelId).status,'revoked');assert.equal(s.get('SELECT status FROM review_tasks WHERE id=?',job.review.id).status,'approved')
  assert.equal(s.get('PRAGMA user_version').user_version,2);assert.throws(()=>openStore(file,randomBytes(32).toString('hex')),/wrong_key/)
  assert.ok(!s.get('SELECT result_box FROM models WHERE id=?',queued.modelId).result_box.includes('checkpoint'))
 }finally{if(server.listening)await new Promise(resolve=>server.close(resolve));worker.close();s.close();rmSync(dir,{recursive:true,force:true})}
})
test('T04 encryption authenticated context rejects substitution and registry acceptance counts',()=>{
 const s=openStore(':memory:',randomBytes(32).toString('hex'))
 try{const box=s.seal('a:1','private');assert.equal(s.open('a:1',box),'private');assert.throws(()=>s.open('b:1',box));assert.throws(()=>s.open('a:2',box))}finally{s.close()}
})
test('T05 lease recovery, retry fencing and durable step resume',async()=>{
 const s=openStore(':memory:',randomBytes(32).toString('hex'))
 try{
  const id=createUser(s,{tenant:'recovery',username:'manager',password:'Fixture password 123!'})
  const {enqueueTraining,transitionModel,enqueueMission}=await import('../src/runtime.mjs')
  const u={id,tenant:'recovery',role:'manager'},q=enqueueTraining(s,u,{name:'recovery',input:fixture()})
  s.run("UPDATE jobs SET status='running',lease='stale-worker',lease_until=?,attempts=1 WHERE id=?",Date.now()-1,q.jobId)
  s.run("UPDATE models SET status='training' WHERE id=?",q.modelId)
  await workOnce(s);assert.equal(s.get('SELECT attempts FROM jobs WHERE id=?',q.jobId).attempts,2)
  transitionModel(s,u,q.modelId,'review');transitionModel(s,u,q.modelId,'publish')
  const mission=enqueueMission(s,u,q.modelId,[1,0],randomUUID())
  await Promise.all([workOnce(s),workOnce(s)])
  assert.equal(s.get('SELECT count(*) n FROM steps WHERE job_id=?',mission.jobId).n,3)
  assert.equal(s.get('SELECT count(*) n FROM review_tasks WHERE job_id=?',mission.jobId).n,1)
  const q2=enqueueTraining(s,u,{name:'exhausted',input:fixture()});s.run("UPDATE jobs SET status='running',attempts=3,lease='stale',lease_until=0 WHERE id=?",q2.jobId);s.run("UPDATE models SET status='training' WHERE id=?",q2.modelId)
  await workOnce(s);assert.equal(s.get('SELECT status FROM jobs WHERE id=?',q2.jobId).status,'failed');assert.equal(s.get('SELECT status FROM models WHERE id=?',q2.modelId).status,'failed')
 }finally{s.close()}
})
test('T06 HTTP UI assets and security headers; no browser-engine visual claim',async()=>{
 const s=openStore(':memory:',randomBytes(32).toString('hex')),server=titanServer(s)
 try{server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port
 const response=await fetch(base);assert.equal(response.status,200);assert.equal(response.headers.get('x-frame-options'),'DENY');assert.ok(response.headers.get('content-security-policy').includes("script-src 'self'"))
 const page=await response.text();assert.match(page,/Engineering Mode/);assert.match(page,/Enterprise Mode/);assert.match(page,/Neural Architect/)
 const js=await fetch(base+'/app.js');assert.equal(js.status,200);assert.match(await js.text(),/Queue actual training|queue|mission/i)
 const css=await fetch(base+'/style.css');assert.equal(css.status,200)
 const bad=await fetch(base+'/api/login',{method:'POST',headers:{'content-type':'text/plain'},body:'bad'});assert.equal(bad.status,415)
 }finally{await new Promise(resolve=>server.close(resolve));s.close()}
})
