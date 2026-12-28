import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {openStore,createUser,sha} from '../src/store.mjs'
import {titanServer} from '../src/server.mjs'
import {fixture} from '../src/fixture.mjs'
import {workOnce} from '../src/runtime.mjs'
import {tickBatch} from '../src/priority-operations.mjs'
import {workerHeartbeat} from '../src/enterprise-observability.mjs'
import {put,read,quarantineRestoredEnterprise} from '../src/enterprise-records.mjs'
import {loadRegistry,scopedRegistry,scopeSummary} from '../src/release-scope.mjs'
let dir,key,s,server,base,owner,manager,engineer,foreign,employee,a,b,digest
const password='Synthetic 350 priority strong password'
const receipt=(id,output)=>console.log(JSON.stringify({capabilityId:'TITAN-'+id,output}))
async function api(path,body,token=manager,expected=200){
 const res=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const j=await res.json();assert.equal(res.status,expected,JSON.stringify(j));return j
}
before(async()=>{
 dir=mkdtempSync(join(tmpdir(),'titan-priority-'));key=randomBytes(32).toString('hex');s=openStore(join(dir,'local.sqlite'),key)
 for(const [tenant,username,role] of [['alpha','manager','manager'],['alpha','engineer','engineer'],['alpha','employee','employee'],['beta','manager','manager']]){
  const id=createUser(s,{tenant,username,password,role});if(tenant==='alpha'&&role==='manager')owner=id
 }
 server=titanServer(s);server.listen(0,'127.0.0.1');await once(server,'listening');base='http://127.0.0.1:'+server.address().port+'/api/'
 manager=(await api('login',{tenant:'alpha',username:'manager',password},null)).token
 engineer=(await api('login',{tenant:'alpha',username:'engineer',password},null)).token
 employee=(await api('login',{tenant:'alpha',username:'employee',password},null)).token
 foreign=(await api('login',{tenant:'beta',username:'manager',password},null)).token
 // Existing independently tested step-up middleware is exercised through protected route.
 put(s,'alpha','stepup',sha(manager),{userId:owner,expires:Date.now()+300000})
 for(const seed of [42,43]){
  const input=fixture();input.parameters.seed=seed
  const q=await api('models',{name:'Priority model '+seed,input},engineer,202);assert.ok(await workOnce(s));await api('models/'+q.modelId+'/review',{});await api('models/'+q.modelId+'/publish',{})
  if(!a){a=q.modelId;digest=s.get('SELECT digest FROM models WHERE id=?',a).digest}else b=q.modelId
 }
})
after(async()=>{server?.close();if(server)await once(server,'close');s?.close();if(dir)rmSync(dir,{recursive:true,force:true})})
test('350/650 explicit scope exhausts registry, preserves historical evidence, denies malformed partition and unauthorized endpoint',async()=>{
 const r=loadRegistry(),scope=JSON.parse(readFileSync('docs/release-scope.json','utf8')),summary=scopeSummary(r)
 assert.equal(summary.priority,350);assert.equal(summary.backlog,650);assert.equal(summary.total,1000);assert.ok(summary.priorityEvidenceLinked>=226)
 assert.throws(()=>scopedRegistry(r,{...scope,backlogIds:[scope.priorityIds[0],...scope.backlogIds.slice(1)]}))
 const http=await api('registry',undefined,engineer)
 assert.equal(http.filter(x=>x.deliveryScope==='priority').length,350)
 assert.equal(http.filter(x=>x.deliveryScope==='backlog').length,650)
 await api('v5/scope',undefined,employee,403);await api('v5/scope',undefined,null,401)
 assert.equal((await api('v5/scope')).priority,350)
})
test('TITAN-0335 durable batch inference actual pinned model outputs, resume after reopen, duplicate and tenant rejection',async()=>{
 const body={requestId:randomUUID(),modelId:a,expectedDigest:digest,inputs:[[2.2,.1],[-2.2,.1],[2.3,.1]],confirm:true}
 await api('v5/batch/create',{...body,expectedDigest:'0'.repeat(64)},engineer,409)
 await api('v5/batch/create',body,employee,403);await api('v5/batch/create',body,foreign,404)
 const queued=await api('v5/batch/create',body,engineer,202);assert.equal(queued.state,'queued')
 assert.equal((await api('v5/batch/create',body,engineer,202)).id,body.requestId)
 await api('v5/batch/create',{...body,inputs:[[1,.2]]},engineer,409)
 assert.equal(tickBatch(s),1)
 const second=openStore(join(dir,'local.sqlite'),key);try{assert.equal(tickBatch(second),1)}finally{second.close()}
 assert.equal(tickBatch(s),1);assert.equal(tickBatch(s),0)
 const result=await api('v5/batch?id='+body.requestId,undefined,engineer)
 assert.equal(result.state,'completed');assert.equal(result.cursor,3);assert.deepEqual(result.results.map(r=>r.result.class),[1,0,1])
 assert.equal(result.inputs,undefined);await api('v5/batch?id='+body.requestId,undefined,foreign,404)
 receipt('0335',{state:result.state,classes:result.results.map(x=>x.result.class),processed:3,reopenedDatabase:true,tenantDenied:404,changedReplayDenied:409})
})
test('batch cancellation, quarantine restore, manager-only resume and revocation fence',async()=>{
 const make=()=>({requestId:randomUUID(),modelId:a,expectedDigest:digest,inputs:[[2.2,.1],[2.3,.1]],confirm:true})
 let q=await api('v5/batch/create',make(),engineer,202)
 await api('v5/batch/change',{id:q.id,action:'cancel',confirm:true},foreign,404)
 await api('v5/batch/change',{id:q.id,action:'cancel',confirm:true},engineer);assert.equal(tickBatch(s),0)
 q=await api('v5/batch/create',make(),engineer,202)
 assert.equal(tickBatch(s),1);s.tx(()=>quarantineRestoredEnterprise(s));assert.equal(tickBatch(s),0)
 assert.equal((await api('v5/batch?id='+q.id,undefined,engineer)).state,'paused')
 await api('v5/batch/change',{id:q.id,action:'resume',confirm:true},engineer,403)
 // Restore clears step-up; reestablish previously verified step-up fixture.
 put(s,'alpha','stepup',sha(manager),{userId:owner,expires:Date.now()+300000})
 await api('v5/batch/change',{id:q.id,action:'resume',confirm:true},manager)
 assert.equal(tickBatch(s),1);assert.equal((await api('v5/batch?id='+q.id,undefined,engineer)).state,'completed')
})
let deployment
test('TITAN-0060 deployment health checks real published artifact integrity, tenant boundary and revoked state',async()=>{
 const evaluation=await api('v5/evaluate',{championId:a,challengerId:b,rows:Array.from({length:12},(_,i)=>({x:[(i%2?1:-1)*(3+i*.01),.12],y:i%2})),source:'Synthetic independent evaluation',license:'CC0 synthetic',authorized:true,confirm:true},engineer,201)
 const p=await api('v5/propose',{evaluationId:evaluation.id,name:'Health fixture',canaryPercent:10,shadow:true,confirm:true},engineer,201)
 await api('v5/decide',{id:p.id,decision:'approve',confirm:true});deployment=p.deploymentId
 const h=await api('v5/deployment-health?id='+deployment,undefined,engineer);assert.equal(h.ready,true);assert.ok(h.models.every(x=>x.artifactValid))
 await api('v5/deployment-health?id='+deployment,undefined,foreign,404);await api('v5/deployment-health?id='+deployment,undefined,employee,403)
 await api('models/'+b+'/revoke',{})
 const broken=await api('v5/deployment-health?id='+deployment,undefined,engineer);assert.equal(broken.ready,false);assert.equal(broken.models.find(x=>x.id===b).status,'revoked')
 receipt('0060',{ready:h.ready,afterRevocation:broken.ready,foreignDenied:404,models:h.models,scope:h.scope})
})
let child,parent
test('TITAN-0308 dataset lineage traverses verified parent versions with tenant-denial and digest tamper rejection',async()=>{
 const config=JSON.parse(readFileSync('datasets/mlp.json','utf8'))
 parent=await api('datasets',{name:'Parent dataset',config},engineer,201)
 child=await api('datasets',{name:'Child dataset',config,previous:parent.id},engineer,201)
 const p=await api('v5/dataset-lineage?id='+child.id,undefined,engineer)
 assert.deepEqual(p.chain.map(x=>x.id),[child.id,parent.id]);assert.deepEqual(p.chain.map(x=>x.revision),[2,1])
 await api('v5/dataset-lineage?id='+child.id,undefined,foreign,404)
 const old=s.get('SELECT digest FROM dataset_versions WHERE id=?',parent.id).digest;s.run('UPDATE dataset_versions SET digest=? WHERE id=?','0'.repeat(64),parent.id)
 await api('v5/dataset-lineage?id='+child.id,undefined,engineer,409)
 s.run('UPDATE dataset_versions SET digest=? WHERE id=?',old,parent.id)
 receipt('0308',{chain:p.chain,tamperDenied:409,foreignDenied:404})
})
test('TITAN-0310 immutable dataset snapshot digest remains identical after new version; foreign and tampered snapshot denied',async()=>{
 const p=await api('v5/dataset-snapshot?id='+parent.id,undefined,engineer),q=await api('v5/dataset-snapshot?id='+parent.id,undefined,engineer)
 assert.deepEqual(p,q);assert.equal(p.datasetDigest,parent.digest);assert.equal(p.revision,1)
 const config=JSON.parse(readFileSync('datasets/mlp.json','utf8'))
 await api('datasets',{name:'Third version',config,previous:child.id},engineer,201)
 assert.deepEqual(await api('v5/dataset-snapshot?id='+parent.id,undefined,engineer),p)
 await api('v5/dataset-snapshot?id='+parent.id,undefined,foreign,404)
 const old=s.get('SELECT digest FROM dataset_versions WHERE id=?',parent.id).digest;s.run('UPDATE dataset_versions SET digest=? WHERE id=?','0'.repeat(64),parent.id)
 await api('v5/dataset-snapshot?id='+parent.id,undefined,engineer,409);s.run('UPDATE dataset_versions SET digest=? WHERE id=?',old,parent.id)
 receipt('0310',{snapshot:p,unchangedAfterNewVersion:true,foreignDenied:404,tamperDenied:409})
})
test('TITAN-0413 tenant-selected encrypted storage measured from actual columns, other tenant sees zero',async()=>{
 const alpha=await api('v5/storage',undefined,engineer),beta=await api('v5/storage',undefined,foreign)
 const direct=s.all('SELECT body_box FROM enterprise_records WHERE tenant=?','alpha').reduce((v,x)=>v+Buffer.byteLength(x.body_box),0)
 assert.equal(alpha.tables.find(x=>x.table==='enterprise_records').encodedBytes,direct);assert.ok(alpha.encodedBytes>0);assert.equal(beta.encodedBytes,0)
 await api('v5/storage',undefined,employee,403)
 receipt('0413',{alphaBytes:alpha.encodedBytes,betaBytes:beta.encodedBytes,enterpriseBytes:direct,scope:alpha.scope})
})
test('TITAN-0419 queue-based autoscaling recommendation uses actual queued batch and worker observations, no external mutation',async()=>{
 const q=await api('v5/batch/create',{requestId:randomUUID(),modelId:a,expectedDigest:digest,inputs:[[2.1,.1]],confirm:true},engineer,202)
 const h=await api('v5/capacity',{maxQueuedPerWorker:1},engineer);assert.ok(h.queued>=1);assert.equal(h.observedWorkers,0);assert.equal(h.action,'review_scale_out')
 workerHeartbeat(s,randomUUID(),'idle');const w=await api('v5/capacity',{maxQueuedPerWorker:1},engineer)
 assert.ok(w.observedWorkers>=1);assert.equal(w.recommendedWorkers,Math.max(1,w.queued))
 await api('v5/capacity',{maxQueuedPerWorker:0},engineer,400);await api('v5/capacity',{maxQueuedPerWorker:1},employee,403)
 await api('v5/batch/change',{id:q.id,action:'cancel',confirm:true},engineer)
 receipt('0419',{before:h,after:w,invalidThresholdDenied:400})
})
let incident
test('TITAN-0390 SLO breach alert uses real failed inference measurements and deduplicates open incident',async()=>{
 const no=await api('v5/slo/check',{minutes:60,target:99,confirm:true},foreign);assert.equal(no.breach,false)
 // Invalid feature shape goes through actual existing prediction API and records failure.
 await api('models/'+a+'/predict',{features:[1],quantized:false},engineer,400)
 const r=await api('v5/slo/check',{minutes:60,target:100,confirm:true},engineer);assert.equal(r.breach,true);assert.ok(r.incident.failed>0);incident=r.incident.id
 const again=await api('v5/slo/check',{minutes:60,target:100,confirm:true},engineer);assert.equal(again.incident.id,incident);assert.equal(again.deduplicated,true)
 await api('v5/slo/check',{minutes:60,target:100,confirm:false},engineer,403)
 receipt('0390',{incident:r.incident,duplicateDeduplicated:true,emptyTenantBreach:false})
})
test('TITAN-0418 persisted SLO incident acknowledgment manager confirmation, no cross-tenant discovery or repeat acknowledgment',async()=>{
 await api('v5/incident/ack',{id:incident,note:'Review fixture',confirm:true},engineer,403)
 await api('v5/incident/ack',{id:incident,note:'Review fixture',confirm:true},foreign,404)
 const ack=await api('v5/incident/ack',{id:incident,note:'Investigate controlled failure',confirm:true})
 assert.equal(ack.state,'acknowledged');assert.equal(ack.acknowledgedBy,owner)
 await api('v5/incident/ack',{id:incident,note:'Again',confirm:true},manager,409)
 assert.equal((await api('v5/incidents',undefined,foreign)).length,0);assert.equal(read(s,'alpha','slo_incident',incident).data.state,'acknowledged')
 receipt('0418',{state:ack.state,acknowledged:ack.acknowledged,engineerDenied:403,foreignDenied:404,repeatDenied:409})
})
