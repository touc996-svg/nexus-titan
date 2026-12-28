import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomBytes,randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {openStore,createUser} from '../src/store.mjs'
import {titanServer} from '../src/server.mjs'
import {workOnce} from '../src/runtime.mjs'
import {layout,project,architectureStages,architectureError} from '../public/spatial.js'
test('B01 perspective graph geometry and actual topology: no invented node links',()=>{
 const m=[{id:'m1',name:'model',status:'published'}],j=[{id:'j1',model_id:'m1',kind:'mission',status:'completed'},{id:'j2',model_id:'missing',kind:'train',status:'queued'}]
 const g=layout(m,j);assert.deepEqual(g.edges,[['root','m1'],['m1','j1']]);assert.equal(g.nodes.length,3);assert.equal(g.omitted,1)
 const p={x:1,y:0,z:0},c={yaw:0,pitch:0,panX:0,panY:0,zoom:1};assert.notDeepEqual(project(p,c,500,300),project(p,{...c,yaw:1},500,300));assert.equal(project(p,{...c,panX:20},500,300).x-project(p,c,500,300).x,20)
})
test('B02 actual architecture dimension and parameter calculation',()=>{
 assert.equal(architectureStages({kind:'mlp',inputs:3,hidden:[12,8],classes:3,activation:'tanh'}).reduce((s,x)=>s+x.params,0),179)
 const c=architectureStages({kind:'cnn',height:6,width:6,filters:4,kernel:3,classes:2});assert.deepEqual(c[1].shape,[4,4,4]);assert.equal(c[1].params,40)
 const t=architectureStages({kind:'transformer',context:16,width:16,heads:2,ff:24},20);assert.deepEqual(t.at(-1).shape,[16,20])
 assert.deepEqual(architectureStages(null),[]);assert.match(architectureError({kind:"transformer",context:16,width:16,heads:3,ff:24}),/divide/);assert.equal(architectureError({kind:"transformer",context:16,width:16,heads:2,ff:24}),null)
})
test('B03 actual HTTP advanced-model lifecycle, persisted checkpoint, tenant denial, generated text, gateway, event counters, dataset versions',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'titan-v2-')),key=randomBytes(32).toString('hex'),db=join(dir,'db'),s=openStore(db,key),w=openStore(db,key),server=titanServer(s)
 try{
  const pw='Test fixture password!';for(const tenant of ['alpha','beta'])createUser(s,{tenant,username:'manager',password:pw})
  createUser(s,{tenant:'alpha',username:'engineer',password:pw,role:'engineer'});server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port
  const req=async(path,body,token,expect=200)=>{const r=await fetch(base+'/api/'+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const v=await r.json();assert.equal(r.status,expect,JSON.stringify(v).slice(0,300));return v}
  const login=async(tenant,username)=>(await req('login',{tenant,username,password:pw})).token
  const manager=await login('alpha','manager'),engineer=await login('alpha','engineer'),other=await login('beta','manager')
  const cfg=await req('fixture?kind=transformer',undefined,engineer)
  const dataset=await req('datasets',{name:'Language corpus',config:cfg},engineer,201)
  assert.equal((await req('datasets/'+dataset.id,undefined,engineer)).digest,dataset.digest);await req('datasets/'+dataset.id,undefined,other,404)
  let next=await req('datasets',{name:'Language corpus v2',config:cfg,previous:dataset.id},engineer,201);assert.equal(next.revision,2)
  await req('datasets',{name:'foreign',config:cfg,previous:dataset.id},other,404)
  const bad=structuredClone(cfg);bad.architecture.heads=3;await req('models',{name:'bad',input:bad},engineer,400)
  const q=await req('models',{name:'Original language model',input:cfg},engineer,202);await req('models/'+q.modelId,undefined,other,404)
  await workOnce(w);const job=await req('jobs/'+q.jobId,undefined,engineer);assert.equal(job.status,'completed');assert.ok(job.checkpoint.epoch>=5);assert.ok(job.checkpoint.history.length)
  const trained=await req('models/'+q.modelId,undefined,engineer);assert.equal(trained.result.artifact.architecture.kind,'transformer');assert.ok(trained.result.manifest.results.holdout.loss<trained.result.manifest.results.baselineLoss)
  await req('models/'+q.modelId+'/publish',{},engineer,403);await req('models/'+q.modelId+'/review',{},manager);await req('models/'+q.modelId+'/publish',{},manager)
  const input={prompt:'a x a',maxNewTokens:12};const pred=await req('models/'+q.modelId+'/predict',{features:input},engineer);assert.ok(pred.generatedTokens>0);await req('models/'+q.modelId+'/predict',{features:{prompt:'x',maxNewTokens:100}},engineer,400)
  const att=await req('models/'+q.modelId+'/attention',{prompt:'a x'},engineer);assert.equal(att.heads.length,2);assert.ok(att.heads.every(h=>h[0].slice(1).every(v=>v===0)))
  const route=await req('gateway/infer',{kind:'transformer',preference:'quality',privacy:'local-only',maxCost:0,input},engineer);assert.equal(route.modelId,q.modelId);await req('gateway/infer',{kind:'transformer',preference:'quality',privacy:'external',maxCost:1,input},engineer,403)
  const route2=await req('gateway/infer',{kind:'transformer',preference:'latency',privacy:'local-only',maxCost:0,input},engineer);assert.ok(route2.routing.candidates[0].samples>=2)
  const mission=await req('models/'+q.modelId+'/mission',{features:input,requestId:randomUUID()},engineer,202);await workOnce(w);const done=await req('jobs/'+mission.jobId,undefined,engineer);assert.equal(done.status,'completed');assert.equal(done.result.inference.text,pred.text);assert.equal(done.steps.length,3);assert.equal(done.result.verification.matched,true)
  await req('reviews/'+done.review.id+'/approve',{},manager)
  const o=await req('overview',undefined,engineer);assert.equal(o.inference.calls,4);assert.equal(o.inference.succeeded,3);assert.equal(o.inference.externalCost,0)
  const foreign=await req('overview',undefined,other);assert.equal(foreign.inference.calls,0)
  const events=await req('timeline',undefined,engineer);assert.ok(events.some(e=>e.event==='training.completed'));assert.ok(events.every((e,i)=>!i||events[i-1].id<e.id))
  const html=await (await fetch(base)).text();assert.match(html,/Temporal intelligence/);assert.match(html,/Neural Architecture Studio/);assert.equal((await fetch(base+'/spatial.js')).status,200)
 }finally{await new Promise(r=>server.close(r));s.close();w.close();rmSync(dir,{recursive:true,force:true})}
})
test('B04 actual additive schema migration preserves V1 rows and refuses unknown version',async()=>{
 const {DatabaseSync}=await import('node:sqlite');const dir=mkdtempSync(join(tmpdir(),'titan-migrate-')),file=join(dir,'db'),key=randomBytes(32).toString('hex')
 try{const prior=new DatabaseSync(file);prior.exec(readFileSync(new URL('../migrations/001_foundation.sql',import.meta.url),'utf8'));prior.prepare('INSERT INTO tenants VALUES(?,?)').run('existing','Existing V1');prior.close();const s=openStore(file,key);assert.equal(s.get('SELECT name FROM tenants WHERE id=?','existing').name,'Existing V1');assert.equal(s.get('PRAGMA user_version').user_version,2);assert.ok(s.get("SELECT name FROM sqlite_master WHERE name='model_checkpoints'"));s.db.exec('PRAGMA user_version=99');s.close();assert.throws(()=>openStore(file,key),/unsupported_schema/)}finally{rmSync(dir,{recursive:true,force:true})}
})
test('B05 protocol endpoints enforce manager role and deny unconfirmed calls before any peer dispatch',async()=>{
 const s=openStore(':memory:',randomBytes(32).toString('hex')),server=titanServer(s)
 try{const pw='Long test password 123!';createUser(s,{tenant:'alpha',username:'manager',password:pw});createUser(s,{tenant:'alpha',username:'engineer',password:pw,role:'engineer'});server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port
 const request=async(path,body,token)=>fetch(base+'/api/'+path,{method:'POST',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(body)})
 const mgr=(await (await request('login',{tenant:'alpha',username:'manager',password:pw})).json()).token,eng=(await (await request('login',{tenant:'alpha',username:'engineer',password:pw})).json()).token
 for(const path of ['integrations/mcp','integrations/a2a']){assert.equal((await request(path,{confirm:true},eng)).status,403);assert.equal((await request(path,{confirm:false},mgr)).status,403);assert.equal((await request(path,{confirm:true})).status,401)}
 }finally{await new Promise(r=>server.close(r));s.close()}
})
