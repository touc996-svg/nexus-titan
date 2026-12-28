import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {openStore,createUser} from '../src/store.mjs'
import {titanServer} from '../src/server.mjs'
import {fixture} from '../src/fixture.mjs'
import {workOnce} from '../src/runtime.mjs'
import {enrollAdmin,checkAdmin,totp} from '../src/mfa.mjs'
let s,server,base,manager,engineer,employee,foreign,modelId,jobId,reviewId
const password='Synthetic governance fixture password'
const receipt=(id,output)=>console.log(JSON.stringify({capabilityId:'TITAN-'+id,output}))
before(async()=>{
 s=openStore(':memory:',randomBytes(32).toString('hex'))
 for(const [tenant,username,role] of [['alpha','manager','manager'],['alpha','engineer','engineer'],['alpha','employee','employee'],['beta','manager','manager']])createUser(s,{tenant,username,password,role})
 server=titanServer(s);server.listen(0,'127.0.0.1');await once(server,'listening');base='http://127.0.0.1:'+server.address().port+'/api/'
 manager=(await api('login',{tenant:'alpha',username:'manager',password},null)).token;engineer=(await api('login',{tenant:'alpha',username:'engineer',password},null)).token;employee=(await api('login',{tenant:'alpha',username:'employee',password},null)).token;foreign=(await api('login',{tenant:'beta',username:'manager',password},null)).token
 const q=await api('models',{name:'Governance fixture',input:fixture()},engineer,202);modelId=q.modelId;await workOnce(s);await api('models/'+modelId+'/review',{});await api('models/'+modelId+'/publish',{})
 const job=await api('models/'+modelId+'/mission',{requestId:randomUUID(),features:[2,.1]},engineer,202);jobId=job.jobId;await workOnce(s);reviewId=(await api('jobs/'+jobId,undefined,engineer)).review.id
})
after(async()=>{server?.closeAllConnections();server?.close();s?.close()})
async function api(path,body,t=manager,expected=200){const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(t?{authorization:'Bearer '+t}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const result=await r.json();assert.equal(r.status,expected,JSON.stringify(result));return result}
test('TITAN-0212 manager review inbox includes actual pending generated mission, engineer denied and foreign inbox empty',async()=>{
 const inbox=await api('reviews');assert.equal(inbox.find(x=>x.id===reviewId).status,'pending')
 await api('reviews',undefined,engineer,403);assert.equal((await api('reviews',undefined,foreign)).length,0)
 receipt('0212',{pending:reviewId,engineerDenied:403,foreignInboxEmpty:true,scope:'Real HTTP inbox data; previous UI retained.'})
})
test('TITAN-0215 rejected review persisted with audit event and denies repeat or cross-tenant rejection',async()=>{
 await api('reviews/'+reviewId+'/reject',{},foreign,404);await api('reviews/'+reviewId+'/reject',{},engineer,403);assert.equal((await api('reviews/'+reviewId+'/reject',{})).status,'rejected');assert.ok(s.get("SELECT id FROM audit WHERE tenant='alpha' AND event='review.rejected' AND target=?",reviewId));await api('reviews/'+reviewId+'/approve',{},manager,409);receipt('0215',{state:'rejected',auditVerified:s.verifyAudit('alpha').invalid===0,foreignDenied:404,repeatDenied:409})
})
test('TITAN-0216 operational job status list reflects queued, completed and cancelled states with tenant and role boundaries',async()=>{
 const q=await api('models',{name:'Cancellation fixture',input:fixture()},engineer,202);const first=await api('jobs',undefined,engineer);assert.equal(first.find(x=>x.id===jobId).status,'completed');assert.equal(first.find(x=>x.id===q.jobId).status,'queued');await api('jobs/'+q.jobId+'/cancel',{},engineer);assert.equal((await api('jobs',undefined,engineer)).find(x=>x.id===q.jobId).status,'cancelled');assert.equal((await api('jobs',undefined,foreign)).length,0);await api('jobs',undefined,employee,403);receipt('0216',{states:['queued','completed','cancelled'],foreignEmpty:true,employeeDenied:403})
})
test('TITAN-0200 actual TOTP expiration and single-use enforcement including time-window boundary',()=>{
 const store=openStore(':memory:',randomBytes(32).toString('hex'));try{
  const id=createUser(store,{tenant:'otp',username:'manager',password,role:'manager'}),u=store.get('SELECT * FROM users WHERE id=?',id),secret='JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',step=60000000
  enrollAdmin(store,'otp','manager',secret,totp(secret,step-5),(step-5)*30000)
  assert.throws(()=>checkAdmin(store,u,totp(secret,step-2),true,step*30000),/invalid_or_replayed_totp/)
  checkAdmin(store,u,totp(secret,step),true,step*30000)
  assert.throws(()=>checkAdmin(store,u,totp(secret,step),true,step*30000),/invalid_or_replayed_totp/)
  checkAdmin(store,u,totp(secret,step+1),true,(step+1)*30000)
  receipt('0200',{expiredDenied:true,replayDenied:true,nextStepAccepted:true,scope:'TOTP with existing ±1 step window; not email or SMS OTP delivery.'})
 }finally{store.close()}
})
test('TITAN-0206 adversarial cross-tenant requests across model, job, review and provenance deny reads and writes',async()=>{
 for(const path of ['models/'+modelId,'jobs/'+jobId,'v5/provenance?id='+modelId])await api(path,undefined,foreign,404)
 await api('models/'+modelId+'/revoke',{},foreign,404);await api('reviews/'+reviewId+'/approve',{},foreign,404);assert.equal((await api('models/'+modelId,undefined,manager)).status,'published');receipt('0206',{denied:5,ownerRetainsPublishedModel:true,scope:'SQLite application-layer tenant isolation; separate PostgreSQL baseline Mac RLS previously passed.'})
})
test('TITAN-0784 attempted role and tenant escalation in JSON body ignored by authorization',async()=>{
 await api('models/'+modelId+'/revoke',{role:'manager',tenant:'alpha'},engineer,403)
 await api('v5/secret-scan',{role:'manager',tenant:'alpha',confirm:true,text:'safe'},employee,403)
 await api('models/'+modelId+'/revoke',{role:'manager',tenant:'alpha'},foreign,404)
 assert.equal((await api('models/'+modelId,undefined,manager)).status,'published');receipt('0784',{attemptedRoleInjectionDenied:403,attemptedTenantInjectionDenied:404,modelUnchanged:true})
})
test('TITAN-0785 observed authorization matrix for manager, engineer, employee, anonymous across distinct operations',async()=>{
 const rows=[['v5/scope',undefined,[200,200,403,401]],['reviews',undefined,[200,403,403,401]],['v5/secret-scan',{confirm:true,text:'safe'},[200,403,403,401]],['models/'+modelId,undefined,[200,200,403,401]]]
 for(const [path,body,codes] of rows)for(const [i,t] of [manager,engineer,employee,null].entries())await api(path,body,t,codes[i])
 receipt('0785',{roles:['manager','engineer','employee','anonymous'],matrix:rows.map(([path,,codes])=>({path,codes})),checks:16,scope:'Representative new and existing endpoint authorization; not exhaustive proof over all endpoints.'})
})
