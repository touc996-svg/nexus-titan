import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {openStore,createUser,sha} from '../src/store.mjs'
import {titanServer} from '../src/server.mjs'
import {fixture} from '../src/fixture.mjs'
import {workOnce} from '../src/runtime.mjs'
import {workAgentOnce} from '../src/agents.mjs'
import {enrollAdmin,totp} from '../src/mfa.mjs'
import {tickSchedules} from '../src/enterprise-v5.mjs'
import {workerHeartbeat} from '../src/enterprise-observability.mjs'
import {read,put} from '../src/enterprise-records.mjs'
const secret='JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',password='Test only enterprise passphrase'
let s,server,base,manager,engineer,employee,foreign,otherSession,alphaId,a,c,ev,dep,dir,key
const receipt=(id,result)=>console.log(JSON.stringify({capabilityId:'TITAN-'+id,output:result}))
async function api(path,body,token=manager,status=200){
 const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})})
 assert.match(r.headers.get('x-request-id'),/^[a-f0-9-]{36}$/)
 const j=await r.json();assert.equal(r.status,status,JSON.stringify(j));return j
}
async function train(seed){
 const input=fixture();input.parameters.seed=seed
 const q=await api('models',{name:'Original dense '+seed,input},engineer,202);assert.ok(await workOnce(s));assert.equal((await api('jobs/'+q.jobId)).status,'completed')
 await api('models/'+q.modelId+'/review',{});await api('models/'+q.modelId+'/publish',{});return q.modelId
}
const rows=Array.from({length:12},(_,i)=>({x:[(i%2?1:-1)*(2.1+i*.031),.17],y:i%2}))
before(async()=>{
 dir=mkdtempSync(join(tmpdir(),'titan-v5-'));key=randomBytes(32).toString('hex');s=openStore(join(dir,'data.sqlite'),key)
 for(const [tenant,username,role] of [['alpha','manager','manager'],['alpha','engineer','engineer'],['alpha','employee','employee'],['beta','manager','manager']]){
  const id=createUser(s,{tenant,username,password,role});if(tenant==='alpha'&&role==='manager')alphaId=id
 }
 // Enroll in past synthetic time, log in with prior step and authorize with current step.
 const step=Math.floor(Date.now()/30000)
 enrollAdmin(s,'alpha','manager',secret,totp(secret,step-2),(step-2)*30000)
 server=titanServer(s);server.listen(0,'127.0.0.1');await once(server,'listening');base='http://127.0.0.1:'+server.address().port+'/api/'
 manager=(await api('login',{tenant:'alpha',username:'manager',password,totp:totp(secret,step-1)},null)).token
 engineer=(await api('login',{tenant:'alpha',username:'engineer',password},null)).token
 employee=(await api('login',{tenant:'alpha',username:'employee',password},null)).token
 foreign=(await api('login',{tenant:'beta',username:'manager',password},null)).token
 otherSession=(await api('login',{tenant:'alpha',username:'engineer',password},null)).token
 a=await train(42);c=await train(43)
})
after(async()=>{if(server){server.close();await once(server,'close')}s?.close();rmSync(dir,{recursive:true,force:true})})
test('TITAN-0201 administrative step-up requires password and fresh enrolled MFA, bound to session',async()=>{
 await api('v5/stepup',{password,totp:'000000'},manager,401)
 await api('v5/stepup',{password:'wrong',totp:'000000'},manager,401)
 await api('v5/stepup',{password,totp:'000000'},engineer,403)
 const code=totp(secret,Math.floor(Date.now()/30000))
 const r=await api('v5/stepup',{password,totp:code});assert.ok(r.expires>Date.now())
 await api('v5/stepup',{password,totp:code},manager,401)
 assert.equal((await api('v5/stepup')).active,true)
 assert.equal((await api('v5/stepup',undefined,foreign)).active,false)
 receipt('0201',{expires:r.expires,replay:'401',engineer:'403',foreignSessionActive:false})
})
test('TITAN-0202 owned sessions list and revocation denies foreign session and invalidates real token',async()=>{
 const r=await api('v5/sessions',undefined,engineer);assert.equal(r.length,2)
 const target=r.find(x=>!x.current);assert.ok(target)
 const f=await api('v5/sessions',undefined,foreign)
 await api('v5/sessions/revoke',{id:f[0].id,confirm:true},engineer,404)
 await api('v5/sessions/revoke',{id:target.id,confirm:false},engineer,403)
 await api('v5/sessions/revoke',{id:target.id,confirm:true},engineer)
 await api('v5/sessions',undefined,otherSession,401)
 assert.equal((await api('v5/sessions',undefined,engineer)).length,1)
 receipt('0202',{before:2,after:1,revokedToken:'401',foreign:'404',scope:'session list and revocation; no hardware fingerprint'})
})
test('TITAN-0059 independent labeled benchmark ingestion rejects exact feature leakage, missing rights and tenant substitution',async()=>{
 const b={confirm:true,authorized:true,source:'Synthetic independent sign boundary',license:'CC0 synthetic',championId:a,challengerId:c,rows}
 await api('v5/evaluate',{...b,authorized:false},engineer,400)
 await api('v5/evaluate',{...b,rows:[...rows.slice(1),fixture().dataset.train[0]]},engineer,409)
 await api('v5/evaluate',b,foreign,404);await api('v5/evaluate',b,employee,403)
 ev=await api('v5/evaluate',b,engineer,201)
 assert.equal(ev.datasetDigest,sha(rows));assert.equal(ev.rows,12);assert.equal(ev.champion.accuracy,1);assert.equal(ev.challenger.accuracy,1)
 receipt('0059',{digest:ev.datasetDigest,rows:ev.rows,contaminated:'409',foreign:'404',rights:'400',scope:ev.scope})
})
test('TITAN-0434 paired model comparison actual same examples and measured timing',()=>{
 assert.equal(ev.agreement,1);assert.deepEqual(ev.discordant,{championOnly:0,challengerOnly:0})
 assert.ok(ev.champion.meanLatencyMs>=0&&ev.challenger.meanLatencyMs>=0)
 assert.equal(read(s,'alpha','evaluation',ev.id).data.datasetDigest,sha(rows))
 receipt('0434',{champion:ev.champion,challenger:ev.challenger,discordant:ev.discordant,agreement:ev.agreement})
})
test('TITAN-0330 promotion approval queue uses fresh manager step-up; reject and stale concurrent approval',async()=>{
 const proposal={name:'Production candidate',evaluationId:ev.id,canaryPercent:0,shadow:true,confirm:true}
 const p=await api('v5/propose',proposal,engineer,201)
 assert.equal((await api('v5/catalog')).deployments.length,0)
 await api('v5/decide',{id:p.id,decision:'approve',confirm:true},engineer,403)
 await api('v5/decide',{id:p.id,decision:'approve',confirm:true},foreign,403)
 await api('v5/decide',{id:p.id,decision:'approve',confirm:true})
 dep=p.deploymentId
 const p2=await api('v5/propose',{...proposal,deploymentId:dep},engineer,201)
 const p3=await api('v5/propose',{...proposal,deploymentId:dep,canaryPercent:100},engineer,201)
 await api('v5/decide',{id:p3.id,decision:'approve',confirm:true})
 await api('v5/decide',{id:p2.id,decision:'approve',confirm:true},manager,409)
 await api('v5/decide',{id:p2.id,decision:'reject',confirm:true})
 assert.equal((await api('v5/catalog')).deployments[0].revision,2)
 receipt('0330',{approvedRevision:2,stale:'409',unapprovedRole:'403',rejected:p2.id})
})
let prediction
test('TITAN-0331 canary actual model traffic and idempotency',async()=>{
 const body={id:dep,requestId:randomUUID(),features:[2.2,.1]}
 prediction=await api('v5/predict',body,engineer)
 assert.equal(prediction.modelId,c);assert.equal(prediction.result.class,1)
 assert.equal((await api('v5/predict',body,engineer)).replayed,true)
 await api('v5/predict',{...body,features:[-2.2,.1]},engineer,409);await api('v5/predict',body,foreign,404)
 receipt('0331',{revision:prediction.revision,modelId:prediction.modelId,chosenArtifact:prediction.result.artifactSha256,replay:true,changedInput:'409',foreign:'404'})
})
test('TITAN-0332 shadow inference actually executes alternate artifact and records agreement',async()=>{
 assert.equal(prediction.shadow.modelId,a);assert.equal(prediction.shadow.class,1);assert.equal(prediction.shadow.agrees,true)
 assert.notEqual(prediction.shadow.artifactSha256,undefined)
 const m=await api('v5/monitor?id='+dep);assert.equal(m.requests,1);assert.equal(m.shadowComparisons,1);assert.equal(m.shadowAgreement,1)
 receipt('0332',{shadow:prediction.shadow,comparisonCount:m.shadowComparisons,agreement:m.shadowAgreement})
})
test('TITAN-0339 label feedback checks immutable linked prediction, negative and tenant denial',async()=>{
 await api('v5/feedback',{requestId:prediction.id,label:2,confirm:true},engineer,400)
 await api('v5/feedback',{requestId:prediction.id,label:1,confirm:true},foreign,404)
 const f=await api('v5/feedback',{requestId:prediction.id,label:1,confirm:true},engineer,201);assert.equal(f.correct,true)
 await api('v5/feedback',{requestId:prediction.id,label:0,confirm:true},engineer,409)
 const m=await api('v5/monitor?id='+dep);assert.equal(m.feedbackCount,1);assert.equal(m.feedbackAccuracy,1)
 receipt('0339',{accuracy:m.feedbackAccuracy,duplicate:'409',foreign:'404',n:m.feedbackCount})
})
test('TITAN-0338 prediction drift based on actual class distribution, empty and small windows unknown',async()=>{
 let m=await api('v5/monitor?id='+dep);assert.equal(m.models[0].drift,null)
 for(let i=0;i<10;i++)await api('v5/predict',{id:dep,requestId:randomUUID(),features:[3+i*.01,.1]},engineer)
 m=await api('v5/monitor?id='+dep)
 assert.equal(m.requests,11);assert.ok(m.models.every(x=>x.samples===11&&x.drift===true&&x.absoluteDelta===.5))
 await api('v5/monitor?id='+dep,undefined,foreign,404)
 receipt('0338',{samples:m.requests,models:m.models,unknownBelow10:true})
})
test('TITAN-0333 rollback routes to actual prior revision; stale change denied',async()=>{
 await api('v5/deployment/change',{id:dep,expectedRevision:1,action:'rollback',confirm:true},manager,409)
 const r=await api('v5/deployment/change',{id:dep,expectedRevision:2,action:'rollback',confirm:true})
 assert.equal(r.revision,3);assert.equal(r.canaryPercent,0)
 const p=await api('v5/predict',{id:dep,requestId:randomUUID(),features:[-2.3,.1]},engineer);assert.equal(p.modelId,a);assert.equal(p.result.class,0)
 assert.equal((await api('v5/monitor?id='+dep)).requests,1)
 receipt('0333',{revision:r.revision,modelId:p.modelId,stale:'409'})
})
test('Governed retraining queues original new dataset with ancestry; cancellation and retirement deny inference',async()=>{
 const input=fixture();input.dataset.provenance='new synthetic labeled fixture';input.dataset.train=input.dataset.train.map(r=>({...r,x:r.x.map(x=>x*1.1)}))
 await api('v5/retrain',{id:dep,name:'No change',input:fixture(),confirm:true},manager,409)
 await api('v5/retrain',{id:dep,name:'New data',input,confirm:true},engineer,403)
 const q=await api('v5/retrain',{id:dep,name:'New data',input,confirm:true},manager,202)
 assert.equal(s.get('SELECT previous FROM models WHERE id=?',q.modelId).previous,a);assert.ok(await workOnce(s));assert.equal((await api('jobs/'+q.jobId)).status,'completed')
 assert.equal((await api('models/'+q.modelId)).status,'draft')
 const r=await api('v5/deployment/change',{id:dep,expectedRevision:3,action:'retire',confirm:true});assert.equal(r.status,'retired')
 await api('v5/predict',{id:dep,requestId:randomUUID(),features:[2,.1]},engineer,409)
})
test('TITAN-0083 durable recurring agent schedule, queue and restart evidence, no overlapping occurrences',async()=>{
 const d=await api('agents',{name:'Recurring calculation',config:{nodes:[{id:'done',tool:'synthesis',dependsOn:[],args:{}}],toolGrants:['synthesis'],maxCalls:1,timeoutMs:1000}},engineer,201);await api('agents/'+d.id+'/publish',{})
 const b={definitionId:d.id,input:{},intervalMinutes:1,maxRuns:2,confirm:true}
 await api('v5/schedule',b,engineer,403);await api('v5/schedule',{...b,maxRuns:101},manager,400)
 const r=await api('v5/schedule',b,manager,201);const now=Date.now()
 assert.equal(tickSchedules(s,now),1);assert.equal(tickSchedules(s,now),0)
 const other=openStore(join(dir,'data.sqlite'),key)
 try{assert.equal(tickSchedules(other,now+61000),0);assert.equal(read(other,'alpha','schedule',r.id).data.runs,1)}finally{other.close()}
 assert.ok(await workAgentOnce(s));assert.equal(tickSchedules(s,now+122000),1);assert.ok(await workAgentOnce(s))
 const v=read(s,'alpha','schedule',r.id).data;assert.equal(v.status,'completed');assert.equal(v.runs,2)
 assert.equal((await api('agent-runs/'+v.lastRun)).status,'completed')
 await api('v5/schedule/change',{id:r.id,action:'resume',confirm:true},manager,409)
 receipt('0083',{runs:v.runs,status:v.status,reopenedStore:true,lastRun:v.lastRun,scope:'Local durable pure-tool schedule; no remote actions'})
})
test('Schedule revocation pauses rather than running an unauthorized definition',async()=>{
 const d=await api('agents',{name:'Revoked',config:{nodes:[{id:'done',tool:'synthesis',dependsOn:[],args:{}}],toolGrants:['synthesis'],maxCalls:1,timeoutMs:1000}},engineer,201);await api('agents/'+d.id+'/publish',{})
 const r=await api('v5/schedule',{definitionId:d.id,input:{},intervalMinutes:1,maxRuns:2,confirm:true},manager,201)
 await api('agents/'+d.id+'/revoke',{})
 assert.equal(tickSchedules(s),0);assert.equal(read(s,'alpha','schedule',r.id).data.status,'paused')
 const listing=await api('v5/catalog',undefined,foreign);assert.equal(listing.schedules.length,0)
})
test('TITAN-0416 request correlation, real HTTP metrics and tenant isolation',async()=>{
 const h=await api('v5/operations');assert.ok(h.http.count>0);assert.ok(h.http.sum>=0);assert.ok(h.http.statuses['4xx']>0)
 const other=(await api('v5/operations',undefined,foreign)).http;assert.ok(other.count<h.http.count)
 const r=await fetch(base+'v5/metrics',{headers:{authorization:'Bearer '+manager}});assert.equal(r.status,200);assert.match(await r.text(),/titan_http_request_duration_seconds_count \d+/)
 await api('v5/operations',undefined,employee,403)
 receipt('0416',{scope:h.http.scope,count:h.http.count,statuses:h.http.statuses,requestIdHeader:true,foreignCount:other.count})
})
test('Worker heartbeat persisted and stale based on real clock; no invented online worker',async()=>{
 let a=await api('v5/operations');assert.equal(a.workers.length,0)
 const id=randomUUID();workerHeartbeat(s,id,'working',Date.now()-120000)
 a=await api('v5/operations');assert.equal(a.workers[0].status,'stale')
 workerHeartbeat(s,id,'idle');assert.equal((await api('v5/operations')).workers[0].status,'idle')
 workerHeartbeat(s,id,'stopped');assert.equal((await api('v5/operations')).workers[0].status,'stopped')
})
test('Enterprise ciphertext rejects tenant and record substitution, transaction rollback',()=>{
 s.tx(()=>put(s,'alpha','fixture','one',{secret:'synthetic'}));const row=s.get("SELECT * FROM enterprise_records WHERE tenant='alpha' AND kind='fixture'")
 assert.throws(()=>s.open(JSON.stringify(['enterprise:v1','beta','fixture','one']),row.body_box))
 assert.throws(()=>s.tx(()=>{put(s,'alpha','fixture','two',{n:1});throw Error('rollback')}),/rollback/)
 assert.equal(read(s,'alpha','fixture','two'),null)
 assert.equal(s.verifyAudit('alpha').invalid,0)
})
test('Evaluation dataset export is reproducible and manager-confirmed, engineer cannot export',async()=>{
 const r=await api('v5/evaluation/export',{id:ev.id,confirm:true});assert.deepEqual(r.rows,rows);assert.equal(r.digest,sha(rows))
 await api('v5/evaluation/export',{id:ev.id,confirm:true},engineer,403)
 await api('v5/evaluation/export',{id:ev.id,confirm:false},manager,403)
})
test('Partial canary selects both published versions, exact stable routing and revocation fence',async()=>{
 const p=await api('v5/propose',{name:'Partial traffic',evaluationId:ev.id,canaryPercent:30,shadow:false,confirm:true},engineer,201)
 await api('v5/decide',{id:p.id,decision:'approve',confirm:true})
 let selected=0;const attempts=[]
 for(let i=0;i<30;i++){const requestId=randomUUID(),b={id:p.deploymentId,requestId,features:[2.6,.1]};const r=await api('v5/predict',b,engineer);assert.equal(r.modelId,r.bucket<30?c:a);if(r.modelId===c)selected++;attempts.push(b)}
 // Deterministic selection verification for all 30 requests, not a statistical SLO.
 assert.equal((await api('v5/monitor?id='+p.deploymentId)).challengerServed,selected)
 console.log(JSON.stringify({probe:'partial-canary',attempted:30,challengerServed:selected,rate:selected/30}))
 await api('models/'+c+'/revoke',{})
 await api('v5/predict',attempts[0],engineer,409)
})
test('TITAN-0204 offline data-key epoch rotation migrates ciphertext and retains old backup and audit verification',async()=>{
 const {rotateDataKeys}=await import('../src/rotate-data-keys.mjs')
 const {backupStore,restoreStore}=await import('../src/backup.mjs')
 const {ingest,memory}=await import('../src/knowledge.mjs')
 const {twin,scenario}=await import('../src/twin.mjs')
 const u=s.get('SELECT * FROM users WHERE id=?',alphaId)
 const doc=ingest(s,u,{title:'Rotation fixture',text:'Synthetic confidential text',license:'CC0',source:'fixture',authorized:true})
 memory(s,u,{op:'save',text:'Synthetic memory',ttlHours:1,consent:true});twin(s,u)
 const before=s.get('SELECT result_box,digest FROM models WHERE id=?',a)
 const saved=backupStore(s,join(dir,'pre-rotation.sqlite'))
 const auditBefore=s.verifyAudit('alpha');const r=rotateDataKeys(s,'epoch-test-2')
 assert.ok(r.changed>20);assert.equal(r.details['models.result_box']>=2,true)
 const after=s.get('SELECT result_box,digest FROM models WHERE id=?',a)
 assert.match(after.result_box,/^v2\.epoch-test-2\./);assert.notEqual(after.result_box,before.result_box);assert.equal(after.digest,before.digest)
 assert.deepEqual(s.open('alpha:'+a+':model-result',before.result_box),s.open('alpha:'+a+':model-result',after.result_box))
 assert.throws(()=>s.open('beta:'+a+':model-result',after.result_box))
 assert.throws(()=>s.open('alpha:'+a+':model-result',after.result_box.replace('epoch-test-2','epoch-other')))
 assert.equal((await api('models/'+a+'/predict',{features:[2,.1]},engineer)).class,1)
 assert.equal((await api('knowledge/documents/'+doc.id)).text,'Synthetic confidential text')
 const reopened=openStore(join(dir,'data.sqlite'),key);try{assert.match(reopened.seal('test','new'),/^v2\.epoch-test-2\./)}finally{reopened.close()}
 assert.equal(s.verifyAudit('alpha').invalid,0);assert.ok(s.verifyAudit('alpha').verified>auditBefore.verified)
 const dest=join(dir,'restored.sqlite');restoreStore(join(dir,'pre-rotation.sqlite'),dest,key,saved.sha256)
 const old=openStore(dest,key);try{assert.equal(old.get('SELECT result_box FROM models WHERE id=?',a).result_box,before.result_box);assert.equal(old.verifyAudit('alpha').invalid,0)}finally{old.close()}
 // Inject corrupt legacy record; first updates must roll back if any field fails authentication.
 const box=s.get('SELECT input_box FROM models WHERE id=?',a).input_box
 const docBox=s.get('SELECT content_box FROM knowledge_documents WHERE id=?',doc.id).content_box
 s.run('UPDATE knowledge_documents SET content_box=? WHERE id=?','broken',doc.id)
 assert.throws(()=>rotateDataKeys(s,'epoch-test-3'))
 assert.equal(s.get('SELECT input_box FROM models WHERE id=?',a).input_box,box)
 s.run('UPDATE knowledge_documents SET content_box=? WHERE id=?',docBox,doc.id)
 receipt('0204',{rotated:r.changed,scope:r.scope,legacyBackupRestored:true,failedMigrationRolledBack:true,auditInvalid:0})
})
test('TITAN-0208 concurrent independent worker processes claim one recurring occurrence',async()=>{
 const {spawn}=await import('node:child_process')
 const d=await api('agents',{name:'Concurrent schedule',config:{nodes:[{id:'done',tool:'synthesis',dependsOn:[],args:{}}],toolGrants:['synthesis'],maxCalls:1,timeoutMs:1000}},engineer,201)
 await api('agents/'+d.id+'/publish',{})
 const r=await api('v5/schedule',{definitionId:d.id,input:{},intervalMinutes:1,maxRuns:1,confirm:true},manager,201)
 const worker=()=>new Promise((resolve,reject)=>{
  const env={...process.env,TITAN_DB:join(dir,'data.sqlite'),TITAN_KEY:key}
  delete env.NODE_TEST_CONTEXT
  const p=spawn(process.execPath,['--input-type=module','-e',"import {openStore} from './src/store.mjs';import {tickSchedules} from './src/enterprise-v5.mjs';const s=openStore();let n;try{n=tickSchedules(s)}finally{s.close()}process.send({dispatched:n},err=>{if(err)process.exitCode=1;process.disconnect()})"],{env,stdio:['ignore','ignore','pipe','ipc']})
  let error='',messages=[]
  p.on('message',m=>messages.push(m))
  p.stderr.on('data',b=>error+=b)
  p.on('error',reject)
  p.on('close',code=>code===0&&messages.length===1&&Number.isInteger(messages[0]?.dispatched)?resolve(messages[0].dispatched):reject(Error('schedule worker failed: '+code+' '+error)))
 })
 const results=await Promise.all([worker(),worker()]);assert.deepEqual(results.sort(),[0,1])
 const x=read(s,'alpha','schedule',r.id).data;assert.equal(x.runs,1);assert.equal(x.status,'completed')
 assert.equal(s.get('SELECT count(*) n FROM agent_runs WHERE tenant=? AND definition_id=?','alpha',d.id).n,1)
 assert.ok(await workAgentOnce(s));assert.equal((await api('agent-runs/'+x.lastRun)).status,'completed')
 receipt('0208',{dispatchResults:results,persistedRuns:1,completed:true,scope:'Two independent SQLite worker processes for one schedule; not distributed PostgreSQL load.'})
})
