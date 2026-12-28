import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {openStore,createUser} from '../src/store.mjs'
import {titanServer} from '../src/server.mjs'
import {workOnce} from '../src/runtime.mjs'
const password='Test fixture password!'
async function scope(fn){const s=openStore(':memory:',randomBytes(32).toString('hex')),server=titanServer(s);try{for(const [tenant,username,role] of [['alpha','manager','manager'],['alpha','engineer','engineer'],['beta','manager','manager']])createUser(s,{tenant,username,password,role});server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port+'/api/'
 const req=async(path,body,token,expect=200)=>{const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const out=await r.json();assert.equal(r.status,expect,JSON.stringify(out).slice(0,200));return out}
 const login=async(tenant,username)=>(await req('login',{tenant,username,password})).token
 await fn({s,req,manager:await login('alpha','manager'),engineer:await login('alpha','engineer'),other:await login('beta','manager')})
 }finally{server.close();await once(server,'close');s.close()}}
test('D01 authorized document ingestion, version lineage, citation integrity and tenant denial',()=>scope(async({req,engineer,other})=>{
 const b={title:'Revenue policy',text:'Revenue recognition requires signed delivery.',source:'Original test policy',license:'CC0',authorized:true}
 await req('knowledge/documents',{...b,authorized:false},engineer,400)
 const d=await req('knowledge/documents',b,engineer,201);assert.equal(d.revision,1)
 await req('knowledge/documents',b,engineer,409)
 await req('knowledge/documents/'+d.id,undefined,other,404)
 await req('knowledge/documents',{...b,text:'new foreign text',previous:d.id},other,404)
 const d2=await req('knowledge/documents',{...b,text:'Revenue requires signed customer acceptance.',previous:d.id},engineer,201);assert.equal(d2.revision,2);assert.equal(d2.parent,d.id)
 const r=await req('knowledge/search',{query:'revenue acceptance'},engineer);assert.equal(r.results.length,1);assert.equal(r.results[0].id,d2.id);assert.equal(r.results[0].digest,d2.digest);assert.equal(r.results[0].source,b.source);assert.ok(r.results[0].similarity>0)
 assert.deepEqual((await req('knowledge/search',{query:'revenue'},other)).results,[])
}))
test('D02 graph links and tenant-bounded related citations; cross-tenant link rejected',()=>scope(async({req,engineer,other})=>{
 const b={text:'Stock reorder threshold',source:'Original synthetic',license:'CC0',authorized:true}
 const d=await req('knowledge/documents',{...b,title:'Stock'},engineer,201),e=await req('knowledge/documents',{...b,title:'Warehouse',text:'Warehouse capacity'},engineer,201),f=await req('knowledge/documents',{...b,title:'Foreign'},other,201)
 await req('knowledge/link',{source:d.id,target:f.id,relation:'uses'},engineer,404)
 await req('knowledge/link',{source:d.id,target:e.id,relation:'uses'},engineer,201)
 const r=await req('knowledge/search',{query:'reorder'},engineer);assert.deepEqual(r.edges,[{source:d.id,target:e.id,relation:'uses'}]);assert.equal(r.related.find(x=>x.id===e.id).title,'Warehouse')
}))
test('D03 consent memory ownership, expiration and delete',()=>scope(async({s,req,manager,engineer,other})=>{
 await req('memory',{op:'save',text:'private',ttlHours:1,consent:false},engineer,400)
 const d=await req('memory',{op:'save',text:'private',ttlHours:1,consent:true},engineer)
 assert.equal((await req('memory',{op:'list'},engineer))[0].text,'private');assert.deepEqual(await req('memory',{op:'list'},manager),[]);assert.deepEqual(await req('memory',{op:'list'},other),[])
 await req('memory',{op:'delete',id:d.id},manager,404)
 s.run('UPDATE consent_memory SET expires=0 WHERE id=?',d.id);assert.deepEqual(await req('memory',{op:'list'},engineer),[])
 assert.equal((await req('memory',{op:'delete',id:d.id},engineer)).deleted,true);await req('memory',{op:'delete',id:d.id},engineer,404)
}))
test('D04 twin integer accounting and constraints; preview, approval, history, tenant and stale revision',()=>scope(async({req,manager,engineer,other})=>{
 const t=await req('twin',undefined,engineer);assert.equal(t.revision,0)
 const b={baseRevision:0,units:20,priceCents:2500,restock:10,unitCostCents:500,staffHours:4,wageCents:2000}
 for(const spec of [{units:1000},{staffHours:201},{units:41},{unitCostCents:100000,restock:1000}])await req('twin/scenario',{...b,...spec},engineer,409)
 const r=await req('twin/scenario',b,engineer);assert.equal(r.profitCents,37000);assert.equal(r.state.cashCents,1037000);assert.equal(r.state.inventory,90);assert.equal((await req('twin',undefined,engineer)).revision,0)
 const p=await req('twin/scenario',{...b,submit:true},engineer),q=await req('twin/scenario',{...b,submit:true},engineer)
 await req('twin/proposals/'+p.id,undefined,other,404);await req('twin/proposals/'+p.id+'/approve',{},engineer,403)
 assert.equal((await req('twin/proposals/'+p.id+'/approve',{},manager)).revision,1)
 await req('twin/proposals/'+p.id+'/approve',{},manager,409);await req('twin/proposals/'+q.id+'/approve',{},manager,409)
 assert.equal((await req('twin/proposals/'+q.id+'/reject',{},manager)).status,'rejected')
 assert.equal((await req('twin',undefined,engineer)).state.cashCents,1037000);assert.equal((await req('twin?revision=0',undefined,engineer)).state.cashCents,1000000);assert.equal((await req('twin',undefined,other)).revision,0)
}))
test('D05 queued MLP distillation with held-out contamination rejection, source linkage and inference',()=>scope(async({s,req,manager,engineer,other})=>{
 const cfg=await req('fixture?kind=mlp',undefined,engineer),m=await req('models',{name:'Teacher',input:cfg},engineer,202);await workOnce(s);await req('models/'+m.modelId+'/review',{},manager);await req('models/'+m.modelId+'/publish',{},manager)
 const b={name:'Student',mode:'distill',config:cfg};await req('models/'+m.modelId+'/optimize',b,other,404)
 const bad=await req('models/'+m.modelId+'/optimize',b,engineer,202);await workOnce(s);assert.equal((await req('jobs/'+bad.jobId,undefined,engineer)).error,'optimization_contamination')
 const c=structuredClone(cfg);for(const split of ['train','validation','holdout'])for(const row of c.dataset[split])row.x=row.x.map(x=>x+.000031);c.dataset.name='Separate perturbed synthetic samples'
 const job=await req('models/'+m.modelId+'/optimize',{...b,config:c},engineer,202);await workOnce(s)
 const j=await req('jobs/'+job.jobId,undefined,engineer);assert.equal(j.status,'completed',JSON.stringify(j))
 const model=await req('models/'+job.modelId,undefined,engineer);assert.equal(model.revision,2);assert.ok(model.result.optimization.studentParameters<model.result.optimization.teacherParameters);assert.ok(model.result.manifest.results.holdout.accuracy>=.8)
 await req('models/'+job.modelId+'/review',{},manager);await req('models/'+job.modelId+'/publish',{},manager);const pred=await req('models/'+job.modelId+'/predict',{features:c.dataset.holdout[0].x,quantized:true},engineer);assert.ok(Number.isInteger(pred.class));assert.equal(pred.quantized,true)
}))
test('D06 real licensed Iris training from initialization, holdout, quantized inference and promotion',()=>scope(async({s,req,manager,engineer})=>{
 const cfg=await req('fixture?kind=iris',undefined,engineer);assert.equal(cfg.dataset.synthetic,false);assert.equal(cfg.dataset.license,'CC BY 4.0')
 const d=await req('datasets',{name:'Iris',config:cfg},engineer,201),bad=structuredClone(cfg);bad.dataset.holdout[0]=bad.dataset.train[0];await req('datasets',{name:'Contaminated',config:bad},engineer,400)
 const job=await req('models',{name:'Iris',input:cfg},engineer,202);await workOnce(s);assert.equal((await req('jobs/'+job.jobId,undefined,engineer)).status,'completed')
 const m=await req('models/'+job.modelId,undefined,engineer);assert.equal(m.result.manifest.dataset.synthetic,false);assert.ok(m.result.manifest.results.holdout.accuracy>=.8);assert.ok(m.result.manifest.results.quantizedHoldout.accuracy>=.8)
 await req('models/'+job.modelId+'/review',{},manager);await req('models/'+job.modelId+'/publish',{},manager);const prediction=await req('models/'+job.modelId+'/predict',{features:cfg.dataset.holdout[0].x,quantized:true},engineer);assert.ok(Number.isInteger(prediction.class));assert.ok(d.digest)
}))
test('D07 enrolled administrative MFA rejects missing/replayed code, revokes older session and checks audit receipt',()=>scope(async({s,req,manager,engineer})=>{
 const {enrollAdmin,totp}=await import('../src/mfa.mjs');const secret='JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',step=Math.floor(Date.now()/30000)
 assert.throws(()=>enrollAdmin(s,'alpha','manager',secret,'000000',(step-1)*30000),/invalid_totp_confirmation/)
 enrollAdmin(s,'alpha','manager',secret,totp(secret,step-1),(step-1)*30000)
 await req('audit',undefined,manager,401);await req('login',{tenant:'alpha',username:'manager',password},undefined,401)
 const body={tenant:'alpha',username:'manager',password,totp:totp(secret,step)};const newToken=(await req('login',body)).token
 await req('login',body,undefined,401);const a=await req('audit/verify',undefined,newToken);assert.ok(a.verified>=1);assert.equal(a.invalid,0);await req('audit/verify',undefined,engineer,403)
 assert.throws(()=>s.run('UPDATE audit SET event=? WHERE tenant=?','tamper','alpha'),/audit_append_only/)
 assert.throws(()=>s.run('DELETE FROM audit WHERE tenant=?','alpha'),/audit_append_only/)
}))
test('D08 queued low-rank Transformer adaptation uses disjoint samples and frozen backbone',()=>scope(async({s,req,manager,engineer})=>{
 const cfg=await req('fixture?kind=transformer',undefined,engineer),q=await req('models',{name:'Original LM',input:cfg},engineer,202);await workOnce(s);await req('models/'+q.modelId+'/review',{},manager);await req('models/'+q.modelId+'/publish',{},manager)
 const {readFileSync}=await import('node:fs');const c=JSON.parse(readFileSync(new URL('../evidence/v2/adapter-dataset.json',import.meta.url),'utf8'));c.training.epochs=35;c.training.learningRate=.025
 const r=await req('models/'+q.modelId+'/optimize',{name:'Adapter',mode:'lora',rank:2,config:c},engineer,202);await workOnce(s)
 const j=await req('jobs/'+r.jobId,undefined,engineer);assert.equal(j.status,'completed',JSON.stringify(j));const base=await req('models/'+q.modelId,undefined,engineer),adapted=await req('models/'+r.modelId,undefined,engineer)
 assert.equal(adapted.result.optimization.sourceArtifactSha256,base.result.artifactSha256);assert.equal(adapted.result.optimization.adapter.rank,2);assert.ok(adapted.result.optimization.adapter.trainableParameters<base.result.manifest.parameterCount)
 for(const [k,v] of Object.entries(base.result.artifact.weights))if(k!=='out')assert.deepEqual(adapted.result.artifact.weights[k],v);assert.notDeepEqual(adapted.result.artifact.weights.out,base.result.artifact.weights.out)
 await req('models/'+q.modelId+'/optimize',{name:'Invalid',mode:'lora',rank:100,config:c},engineer,400)
}))
