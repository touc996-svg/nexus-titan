import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {openStore,createUser,sha} from '../src/store.mjs'
import {workOnce} from '../src/runtime.mjs'
import {automlOperations} from '../src/automl.mjs'
import {trainAny,predictAny} from '../src/advanced-model.mjs'
import {titanServer} from '../src/server.mjs'
let s,server,base,manager,engineer,employee,foreign,logistic,forest
const password='Synthetic V45 fixture password'
const example=id=>structuredClone(automlOperations.find(x=>x.id===id).example)
const config=(id='TITAN-0325')=>({engine:'titan.automl.v1',operation:id,dataset:example(id)})
const receipt=(id,output)=>console.log(JSON.stringify({capabilityId:'TITAN-'+id,output}))
async function api(path,body,token=manager,status=200){
 const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const j=await r.json();assert.equal(r.status,status,JSON.stringify(j));return j
}
async function train(input=config(),previous=null){
 const q=await api('models',{name:'Synthetic AutoML',input,previous},engineer,202)
 assert.equal((await api('jobs/'+q.jobId)).status,'queued');assert.equal(await workOnce(s),true)
 const job=await api('jobs/'+q.jobId);assert.equal(job.status,'completed',JSON.stringify(job))
 const m=await api('models/'+q.modelId);assert.equal(m.status,'draft')
 return {...q,m}
}
async function publish(q){
 await api('models/'+q.modelId+'/review',{},manager);await api('models/'+q.modelId+'/publish',{},manager)
 return api('models/'+q.modelId)
}
before(async()=>{
 s=openStore(':memory:',randomBytes(32).toString('hex'))
 for(const [tenant,username,role] of [['alpha','manager','manager'],['alpha','engineer','engineer'],['alpha','employee','employee'],['beta','manager','manager']])createUser(s,{tenant,username,password,role})
 server=titanServer(s);server.listen(0,'127.0.0.1');await once(server,'listening');base='http://127.0.0.1:'+server.address().port+'/api/'
 const login=async(tenant,username)=>(await api('login',{tenant,username,password},null)).token
 manager=await login('alpha','manager');engineer=await login('alpha','engineer');employee=await login('alpha','employee');foreign=await login('beta','manager')
 logistic=await train();await publish(logistic);forest=await train(config('TITAN-0323'));await publish(forest)
})
after(async()=>{server.close();await once(server,'close');s.close()})
test('AutoML deployed lifecycle: original CPU training, publish, inference, gateway, denial and deterministic artifact',async()=>{
 for(const q of [logistic,forest]){
  const kind=q.m.result.artifact.architecture.kind,digest=q.m.result.artifactSha256
  for(const [x,y] of [[[-2,0],0],[[2,1],1]]){
   const r=await api('models/'+q.modelId+'/predict',{features:x},engineer);assert.equal(r.class,y);assert.equal(r.artifactSha256,digest)
  }
  const g=await api('gateway/infer',{kind,preference:'quality',privacy:'local-only',maxCost:0,datasetFingerprint:q.m.result.manifest.datasetFingerprint,input:[2,1]},engineer);assert.equal(g.result.class,1)
  await api('models/'+q.modelId+'/predict',{features:[2,1],quantized:true},engineer,409)
  await api('models/'+q.modelId+'/predict',{features:[2]},engineer,400)
  await api('models/'+q.modelId,undefined,foreign,404)
 }
 const a=await trainAny(config());assert.equal(a.artifactSha256,logistic.m.result.artifactSha256)
 await api('models',{name:'No rights',input:{...config(),dataset:{...example('TITAN-0325'),authorized:false}}},engineer,400)
 await api('models',{name:'Bad algorithm',input:{...config(),operation:'TITAN-0001'}},engineer,400)
 const c=new AbortController();c.abort();await assert.rejects(trainAny(config(),c.signal),/cancelled/)
})
test('All deployable AutoML variants replay fitted holdout probabilities',async()=>{
 for(const operation of ['TITAN-0322','TITAN-0323','TITAN-0324','TITAN-0325','TITAN-0327','TITAN-0328']){
  const c=config(operation),r=await trainAny(c)
  for(const [i,row] of c.dataset.holdout.entries())assert.equal(predictAny(r,row.x).probability,r.manifest.results.holdout.predictions[i].probability)
  assert.equal(r.artifactSha256,sha(r.artifact))
 }
})
test('TITAN-0034 promotion threshold rejects adverse holdout and permits accepted reviewed model',async()=>{
 const c=config();c.dataset.holdout=c.dataset.holdout.map(r=>({...r,y:1-r.y}))
 const q=await train(c);await api('models/'+q.modelId+'/review',{},manager);await api('models/'+q.modelId+'/publish',{},manager,409)
 assert.equal((await api('models/'+logistic.modelId)).status,'published')
 receipt('0034',{accepted:logistic.m.result.manifest.results.holdout.accuracy,adverse:q.m.result.manifest.results.holdout.accuracy,baseline:q.m.result.manifest.results.baselineAccuracy,adversePublication:'HTTP 409'})
})
test('TITAN-0035 artifact ancestry creates distinct revision and rejects foreign parent',async()=>{
 const q=await train(config(),logistic.modelId);const row=s.get('SELECT previous,revision FROM models WHERE id=?',q.modelId)
 assert.equal(row.previous,logistic.modelId);assert.equal(row.revision,2);assert.equal(q.m.revision,2)
 await api('models',{name:'Forbidden parent',input:config(),previous:logistic.modelId},foreign,409)
 receipt('0035',{parent:row.previous,revision:row.revision,child:q.modelId,foreign:'HTTP 409'})
})
test('TITAN-0042 actual inference latency recorded for model and authenticated tenant',async()=>{
 const p=await api('models/'+logistic.modelId+'/predict',{features:[2,1]},engineer)
 const events=s.all('SELECT latency_ms,success FROM inference_events WHERE tenant=? AND model_id=?','alpha',logistic.modelId)
 assert.ok(p.latencyMs>=0&&Number.isFinite(p.latencyMs));assert.ok(events.some(r=>r.success===1&&r.latency_ms>=0&&Number.isFinite(r.latency_ms)))
 await api('models/'+logistic.modelId+'/predict',{features:[2]},engineer,400)
 const failed=s.get('SELECT count(*) n FROM inference_events WHERE tenant=? AND model_id=? AND success=0','alpha',logistic.modelId);assert.ok(failed.n>=1)
 receipt('0042',{latencyMs:p.latencyMs,recordedEvents:events.length,failedEvents:failed.n})
})
test('TITAN-0043 offline artifact export executes original fitted model in independent CLI process',async()=>{
 const exportData=await api('models/'+forest.modelId+'/export',{confirm:true},manager)
 assert.equal(sha(exportData.artifact),exportData.artifactSha256);assert.deepEqual(Object.keys(exportData).sort(),['artifact','artifactSha256'])
 const d=mkdtempSync(join(tmpdir(),'titan-v45-'));try{const p=join(d,'model.json');writeFileSync(p,JSON.stringify(exportData));const r=spawnSync(process.execPath,['scripts/infer-offline.mjs',p,'[2,1]'],{encoding:'utf8',timeout:10000});assert.equal(r.status,0,r.stderr);const result=JSON.parse(r.stdout);assert.equal(result.class,1);assert.equal(result.artifactSha256,exportData.artifactSha256);receipt('0043',{digest:result.artifactSha256,class:result.class,cliExit:r.status,containsTrainingRows:false})}finally{rmSync(d,{recursive:true,force:true})}
})
test('TITAN-0046 measured training wall time is recorded on actual fitted artifact',()=>{
 const r=logistic.m.result.manifest.results;assert.ok(Number.isFinite(r.elapsedMs)&&r.elapsedMs>0)
 receipt('0046',{elapsedMs:r.elapsedMs,artifact:logistic.m.result.artifactSha256,scope:'CPU fit and manifest construction; excludes queue'})
})
test('TITAN-0047 process CPU measurement is recorded on actual fitted artifact',()=>{
 const c=logistic.m.result.manifest.results.cpuMicros;assert.ok(Number.isInteger(c.user)&&c.user>=0&&Number.isInteger(c.system)&&c.system>=0&&c.user+c.system>0)
 receipt('0047',c)
})
test('TITAN-0048 hardware inventory reports actual process host, manager-only',async()=>{
 const r=await api('operations',undefined,manager);assert.equal(r.host.architecture,process.arch);assert.ok(r.host.availableParallelism>=1&&r.host.totalMemoryBytes>=r.host.freeMemoryBytes&&r.host.processRssBytes>0)
 assert.equal((await api('operations',undefined,engineer)).host,undefined);await api('operations',undefined,employee,403);await api('operations',undefined,null,401)
 receipt('0048',r.host)
})
test('TITAN-0051 model artifact download requires manager consent and audits tenant export',async()=>{
 const route='models/'+logistic.modelId+'/export',r=await api(route,{confirm:true},manager)
 assert.equal(r.artifactSha256,logistic.m.result.artifactSha256)
 await api(route,{confirm:false},manager,403);await api(route,{confirm:true},engineer,403);await api(route,{confirm:true},employee,403);await api(route,{confirm:true},foreign,404);await api(route,{confirm:true},null,401)
 assert.ok(s.get("SELECT id FROM audit WHERE tenant=? AND event=? AND target=?",'alpha','model.artifact_exported',logistic.modelId))
 receipt('0051',{artifactSha256:r.artifactSha256,denied:'unconfirmed, engineer, employee, foreign, anonymous'})
})
test('TITAN-0056 model access policy enforces review role, tenant and revoked model denial',async()=>{
 const q=await train();await api('models/'+q.modelId+'/review',{},engineer,403);await api('models/'+q.modelId+'/predict',{features:[2,1]},engineer,409)
 await publish(q);await api('models/'+q.modelId+'/predict',{features:[2,1]},foreign,404);await api('models/'+q.modelId+'/predict',{features:[2,1]},employee,403);await api('models/'+q.modelId+'/revoke',{},manager)
 await api('models/'+q.modelId+'/predict',{features:[2,1]},engineer,409);await api('models/'+q.modelId+'/export',{confirm:true},manager,409)
 receipt('0056',{draftInference:409,foreign:404,employee:403,engineerReview:403,revokedInference:409})
})
test('AutoML artifact integrity rejects tamper and malformed input, no quantization claim',()=>{
 const r=structuredClone(logistic.m.result);r.artifact.model.weights[0]+=1;assert.throws(()=>predictAny(r,[2,1]),/artifact_integrity/)
 r.artifactSha256=sha(r.artifact);r.artifact.model.scales[0]=0;r.artifactSha256=sha(r.artifact);assert.throws(()=>predictAny(r,[2,1]),/invalid_automl_artifact/)
})
test('TITAN-0073 ordered dependency execution through actual model mission',async()=>{
 const jobId=randomUUID();await api('models/'+forest.modelId+'/mission',{requestId:jobId,features:[2,1]},engineer,202);await workOnce(s)
 const j=await api('jobs/'+jobId);assert.equal(j.status,'completed');assert.deepEqual(j.steps.map(x=>x.name),['inference-agent','verification-agent','report-agent']);assert.equal(j.steps[0].result.class,1);assert.equal(j.steps[1].result.matched,true);assert.equal(j.result.verification.matched,true);assert.equal(j.review.status,'pending')
 await api('jobs/'+jobId,undefined,foreign,404)
 receipt('0073',{jobId,steps:j.steps.map(x=>x.name),matched:j.result.verification.matched})
})
test('TITAN-0076 manager review rejection persists and denies concurrent second decision',async()=>{
 const id=randomUUID();await api('models/'+logistic.modelId+'/mission',{requestId:id,features:[2,1]},engineer,202);await workOnce(s)
 const j=await api('jobs/'+id);await api('reviews/'+j.review.id+'/reject',{},engineer,403);await api('reviews/'+j.review.id+'/reject',{},foreign,404)
 assert.equal((await api('reviews/'+j.review.id+'/reject',{},manager)).status,'rejected')
 await api('reviews/'+j.review.id+'/approve',{},manager,409)
 receipt('0076',{reviewId:j.review.id,status:(await api('jobs/'+id)).review.status,repeat:409})
})
test('TITAN-0078 mission audit trail contains authenticated queue and completed events',async()=>{
 const id=randomUUID();await api('models/'+logistic.modelId+'/mission',{requestId:id,features:[-2,0]},engineer,202);await workOnce(s)
 const a=(await api('audit')).filter(r=>r.target===id);assert.ok(a.some(x=>x.event==='mission.queued'));assert.ok(a.some(x=>x.event==='mission.completed'));assert.equal((await api('audit',undefined,foreign)).some(x=>x.target===id),false);assert.equal((await api('audit/verify')).invalid,0)
 receipt('0078',{events:a.map(x=>x.event),auditInvalid:0})
})
test('TITAN-0186 model input ciphertext binds tenant model and purpose',()=>{
 const {input_box:b}=s.get('SELECT input_box FROM models WHERE id=?',logistic.modelId),aad='alpha:'+logistic.modelId+':model-input'
 assert.equal(s.open(aad,b).engine,'titan.automl.v1');assert.throws(()=>s.open('beta:'+logistic.modelId+':model-input',b));assert.throws(()=>s.open('alpha:'+forest.modelId+':model-input',b))
 assert.ok(!b.includes('titan.automl.v1'));receipt('0186',{ciphertextDigest:sha(b),wrongTenantDenied:true,wrongModelDenied:true})
})
test('TITAN-0187 model output ciphertext rejects context substitution and altered authentication tag',()=>{
 const {result_box:b}=s.get('SELECT result_box FROM models WHERE id=?',logistic.modelId),aad='alpha:'+logistic.modelId+':model-result'
 assert.equal(s.open(aad,b).artifactSha256,logistic.m.result.artifactSha256);assert.throws(()=>s.open('alpha:'+forest.modelId+':model-result',b))
 const parts=b.split('.'),tag=Buffer.from(parts[1],'base64');tag[0]^=1;parts[1]=tag.toString('base64');assert.throws(()=>s.open(aad,parts.join('.')))
 receipt('0187',{ciphertextDigest:sha(b),tamperDenied:true,wrongModelDenied:true})
})
test('TITAN-0188 job result encrypted and authenticated by tenant and job',()=>{
 const {result_box:b}=s.get('SELECT result_box FROM jobs WHERE id=?',logistic.jobId);assert.equal(s.open('alpha:'+logistic.jobId+':job-result',b).artifactSha256,logistic.m.result.artifactSha256)
 assert.throws(()=>s.open('alpha:'+forest.jobId+':job-result',b));assert.throws(()=>s.open('beta:'+logistic.jobId+':job-result',b));receipt('0188',{ciphertextDigest:sha(b),wrongJobDenied:true,wrongTenantDenied:true})
})
test('TITAN-0218 tenant job completion timing uses actual persisted created/updated values',async()=>{
 const r=await api('operations?minutes=60'),rows=s.all("SELECT created,updated FROM jobs WHERE tenant=? AND status='completed'",'alpha')
 assert.equal(r.jobs.completed,rows.length);assert.equal(r.jobs.meanCompletionMs,rows.reduce((v,j)=>v+j.updated-j.created,0)/rows.length)
 assert.equal((await api('operations',undefined,foreign)).jobs.meanCompletionMs,null)
 receipt('0218',{completed:r.jobs.completed,meanCompletionMs:r.jobs.meanCompletionMs,scope:'queue plus execution'})
})
test('TITAN-0219 review-required rate is based on actual completed missions and review tasks',async()=>{
 const r=await api('operations');assert.ok(r.jobs.completedMissions>=3);assert.equal(r.jobs.reviewRequiredRate,1);assert.ok(r.jobs.reviewTasksCreated>=3)
 assert.equal((await api('operations',undefined,foreign)).jobs.reviewRequiredRate,null)
 receipt('0219',r.jobs)
})
test('TITAN-0220 error rate uses measured failed and successful calls, empty window not zero errors',async()=>{
 const r=await api('operations');assert.ok(r.inference.failed>0&&r.inference.succeeded>0);assert.equal(r.inference.errorRate,r.inference.failed/r.inference.calls)
 assert.equal((await api('operations',undefined,foreign)).inference.errorRate,null)
 receipt('0220',{calls:r.inference.calls,failed:r.inference.failed,errorRate:r.inference.errorRate})
})
test('TITAN-0334 pinned inference rejects incorrect digest without executing, preserves exact revision',async()=>{
 const path='models/'+logistic.modelId+'/predict-pinned',p={features:[2,1],expectedDigest:logistic.m.result.artifactSha256}
 const r=await api(path,p,engineer);assert.equal(r.modelId,logistic.modelId);assert.equal(r.revision,1);assert.equal(r.artifactSha256,p.expectedDigest)
 const before=s.get('SELECT count(*) n FROM inference_events').n;await api(path,{...p,expectedDigest:forest.m.result.artifactSha256},engineer,409);assert.equal(s.get('SELECT count(*) n FROM inference_events').n,before)
 await api(path,p,foreign,404);await api(path,{features:p.features},engineer,400)
 receipt('0334',{modelId:r.modelId,revision:r.revision,digest:r.artifactSha256,mismatch:409})
})
test('TITAN-0336 measured bounded sequential serving throughput, successes and input errors',async()=>{
 const path='models/'+forest.modelId+'/probe';const r=await api(path,{confirm:true,inputs:[[2,1],[-2,0],[2]]},engineer)
 assert.equal(r.attempted,3);assert.equal(r.succeeded,2);assert.equal(r.failed,1);assert.ok(r.elapsedMs>0);assert.equal(r.successfulCallsPerSecond,2000/r.elapsedMs);assert.ok(r.results[0].artifactSha256===forest.m.result.artifactSha256)
 await api(path,{confirm:true,inputs:Array(17).fill([2,1])},engineer,400);await api(path,{confirm:false,inputs:[[2,1]]},engineer,403);await api(path,{confirm:true,inputs:[[2,1]]},foreign,404)
 receipt('0336',r)
})
test('TITAN-0411 measured latency histogram matches persisted inference event buckets',async()=>{
 const r=await api('operations');const e=s.all('SELECT latency_ms FROM inference_events WHERE tenant=?','alpha'),bounds=[10,50,250,1000,Infinity],expected=Array(5).fill(0)
 for(const x of e)expected[bounds.findIndex(v=>x.latency_ms<v)]++
 assert.deepEqual(r.inference.latencyHistogram.map(x=>x.count),expected);assert.equal(expected.reduce((a,b)=>a+b,0),r.inference.calls)
 receipt('0411',r.inference.latencyHistogram)
})
test('TITAN-0414 dependency check reports actual database query, never invents worker or peer metrics',async()=>{
 const r=await api('operations');assert.equal(r.dependencies.database,'query passed');assert.equal(r.dependencies.backend,'sqlite');assert.equal(r.dependencies.worker,'not independently monitored');assert.equal(r.dependencies.providers,'not probed');await api('operations?minutes=1441',undefined,manager,400)
 receipt('0414',r.dependencies)
})
test('TITAN-0417 configurable error budget uses observed inference failures, no fake no-traffic SLO',async()=>{
 const r=await api('operations?target=95'),o=r.inference.slo
 assert.equal(o.observedFailures,r.inference.failed);assert.equal(o.remainingFailureBudget,r.inference.calls*(1-.95)-r.inference.failed);assert.equal(o.met,r.inference.succeeded/r.inference.calls*100>=95)
 assert.equal((await api('operations',undefined,foreign)).inference.slo.met,null);await api('operations?target=101',undefined,manager,400)
 receipt('0417',o)
})
test('AutoML governed custom agent executes a published model under grants and fails closed after revoke',async()=>{
 const {workAgentOnce}=await import('../src/agents.mjs')
 const q=await train();await publish(q)
 const c={toolGrants:['model','synthesis'],maxCalls:2,timeoutMs:10000,nodes:[{id:'classify',tool:'model',args:{modelId:q.modelId,features:[2,1]},dependsOn:[]},{id:'report',tool:'synthesis',args:{},dependsOn:['classify']}]}
 await api('agents',{name:'Forbidden foreign model',config:c},foreign,409)
 const a=await api('agents',{name:'AutoML governed agent',config:c},engineer,201)
 await api('agents/'+a.id+'/publish',{},manager)
 const requestId=randomUUID()
 await api('agents/'+a.id+'/run',{requestId,input:{}},engineer,202)
 assert.equal(await workAgentOnce(s),true)
 const run=await api('agent-runs/'+requestId)
 assert.equal(run.status,'completed',JSON.stringify(run));assert.ok(JSON.stringify(run).includes(q.m.result.artifactSha256))
 await api('models/'+q.modelId+'/revoke',{},manager)
 await api('agents/'+a.id+'/run',{requestId:randomUUID(),input:{}},engineer,409)
})
test('TITAN-0044 offline imported artifact bytes verify digest and reject tampering before inference',async()=>{
 const model=await api('models/'+logistic.modelId+'/export',{confirm:true},manager)
 const d=mkdtempSync(join(tmpdir(),'titan-v45-import-'))
 try{
  const p=join(d,'portable.json'),run=()=>spawnSync(process.execPath,['scripts/infer-offline.mjs',p,'[2,1]'],{encoding:'utf8',timeout:10000})
  writeFileSync(p,JSON.stringify(model));const valid=run();assert.equal(valid.status,0,valid.stderr);assert.equal(JSON.parse(valid.stdout).artifactSha256,model.artifactSha256)
  model.artifact.model.bias+=1;writeFileSync(p,JSON.stringify(model));const invalid=run();assert.notEqual(invalid.status,0);assert.match(invalid.stderr,/artifact_integrity/);assert.equal(invalid.stdout,'')
  receipt('0044',{validExit:valid.status,tamperedExit:invalid.status,validDigest:model.artifactSha256,scope:'Offline import for inference; digest is not a signature or registry import'})
 }finally{rmSync(d,{recursive:true,force:true})}
})
