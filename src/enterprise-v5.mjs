import {randomUUID} from 'node:crypto'
import {performance} from 'node:perf_hooks'
import {sha,passwordMatches} from './store.mjs'
import {requireAccess} from './errors.mjs'
import {checkAdmin} from './mfa.mjs'
import {modelResult,enqueueTraining} from './runtime.mjs'
import {predictAny,validateAny} from './advanced-model.mjs'
import {agentRead,agentEnqueue} from './agents.mjs'
import {ready,read,list,count,put,remove} from './enterprise-records.mjs'
const need=(x,e='not_found',status=404)=>{requireAccess(x,e,status);return x}
const manager=u=>requireAccess(u.role==='manager','manager_required',403)
const idOk=x=>typeof x==='string'&&/^[a-f0-9-]{36}$/.test(x)
const finite=x=>typeof x==='number'&&Number.isFinite(x)
const inputOk=x=>Array.isArray(x)&&x.length>=1&&x.length<=8&&x.every(v=>finite(v)&&Math.abs(v)<=10000)
const conf=b=>requireAccess(b.confirm===true,'confirmation_required',403)
const cap=(s,t,k,n)=>requireAccess(count(s,t,k)<n,'enterprise_quota',429)
const get=(s,t,k,id)=>need(read(s,t,k,id))
const ret=r=>({id:r.id,...r.data,created:r.created,updated:r.updated})
export function stepUp(s,u,token,b,now=Date.now()){
 ready(s);manager(u)
 // Password plus enrolled TOTP; the existing replay fence is reused.
 return s.tx(()=>{
  const current=need(s.get("SELECT u.* FROM users u JOIN sessions ss ON ss.user_id=u.id WHERE u.tenant=? AND u.id=? AND ss.digest=? AND ss.expires>? AND u.active=1 AND u.role='manager'",u.tenant,u.id,sha(token),now),'authentication_required',401)
  requireAccess(passwordMatches(b.password,current.password),'invalid_credentials',401)
  checkAdmin(s,current,b.totp,true,now)
  s.run("DELETE FROM enterprise_records WHERE tenant=? AND kind='stepup' AND id NOT IN (SELECT digest FROM sessions WHERE expires>?)",u.tenant,now)
  const expires=now+300000
  put(s,u.tenant,'stepup',sha(token),{userId:u.id,expires},now)
  s.audit(u.tenant,u.id,'security.stepup',u.id)
  return {expires}
 })
}
export function requireStep(s,u,token,now=Date.now()){
 manager(u);need(s.get("SELECT u.id FROM users u JOIN sessions ss ON ss.user_id=u.id WHERE u.tenant=? AND u.id=? AND ss.digest=? AND ss.expires>? AND u.active=1 AND u.role='manager'",u.tenant,u.id,sha(token),now),'authentication_required',401);const r=read(s,u.tenant,'stepup',sha(token))
 requireAccess(r?.data.userId===u.id&&r.data.expires>now,'stepup_required',403)
}
export function sessions(s,u,token,b){
 if(!b)return s.all('SELECT digest,expires FROM sessions WHERE user_id=? AND expires>? ORDER BY expires DESC',u.id,Date.now()).map(r=>({id:r.digest,expires:r.expires,current:r.digest===sha(token)}))
 conf(b)
 return s.tx(()=>{
  requireAccess(typeof b.id==='string'&&/^[a-f0-9]{64}$/.test(b.id),'session_id')
  const r=s.run('DELETE FROM sessions WHERE user_id=? AND digest=?',u.id,b.id);requireAccess(r.changes===1,'not_found',404)
  remove(s,u.tenant,'stepup',b.id);s.audit(u.tenant,u.id,'security.session_revoked',b.id);return {revoked:true}
 })
}
function published(s,u,id){
 const row=need(s.get('SELECT * FROM models WHERE tenant=? AND id=?',u.tenant,id))
 requireAccess(row.status==='published','published_model_required',409)
 const result=modelResult(s,row),cfg=s.open(u.tenant+':'+id+':model-input',row.input_box)
 const a=result.artifact.architecture
 requireAccess(['dense','logistic','random-forest'].includes(a.kind??'dense')&&Number.isInteger(a.inputs),'binary_tabular_model_required',409)
 return {row,result,cfg,dimensions:a.inputs}
}
function predict(m,x){
 requireAccess(inputOk(x)&&x.length===m.dimensions,'feature_shape')
 const start=performance.now(),r=predictAny(m.result,x)
 requireAccess([0,1].includes(r.class)&&finite(r.probability)&&r.probability>=0&&r.probability<=1,'binary_prediction_required',409)
 return {class:r.class,probability:r.probability,latencyMs:performance.now()-start,artifactSha256:r.artifactSha256}
}
export function evaluation(s,u,b){
 conf(b);requireAccess(b.authorized===true&&typeof b.source==='string'&&b.source.trim().length>0&&b.source.length<=200&&typeof b.license==='string'&&b.license.trim().length>0&&b.license.length<=120,'evaluation_dataset_rights')
 requireAccess(b.championId!==b.challengerId&&Array.isArray(b.rows)&&b.rows.length>=8&&b.rows.length<=64,'evaluation_rows')
 const a=published(s,u,b.championId),c=published(s,u,b.challengerId)
 requireAccess(a.dimensions===c.dimensions,'incompatible_model_dimensions',409)
 const existing=new Set([a,c].flatMap(m=>['train','validation','holdout'].flatMap(k=>(m.cfg.dataset?.[k]||[]).map(r=>sha(r.x)))))
 const seen=new Set(),labels=new Set(),pairs=[]
 for(const r of b.rows){
  requireAccess(inputOk(r?.x)&&r.x.length===a.dimensions&&[0,1].includes(r.y),'evaluation_row')
  const h=sha(r.x);requireAccess(!seen.has(h)&&!existing.has(h),'evaluation_contamination',409);seen.add(h);labels.add(r.y)
  pairs.push({a:predict(a,r.x),c:predict(c,r.x),label:r.y})
 }
 requireAccess(labels.size===2,'evaluation_class_coverage')
 const metric=k=>({accuracy:pairs.filter(p=>p[k].class===p.label).length/pairs.length,positiveRate:pairs.filter(p=>p[k].class===1).length/pairs.length,meanLatencyMs:pairs.reduce((v,p)=>v+p[k].latencyMs,0)/pairs.length})
 const champion=metric('a'),challenger=metric('c'),discordant={championOnly:pairs.filter(p=>p.a.class===p.label&&p.c.class!==p.label).length,challengerOnly:pairs.filter(p=>p.c.class===p.label&&p.a.class!==p.label).length}
 const data={championId:a.row.id,challengerId:c.row.id,championDigest:a.row.digest,challengerDigest:c.row.digest,source:b.source,license:b.license,datasetDigest:sha(b.rows),rows:b.rows.length,champion,challenger,discordant,agreement:pairs.filter(p=>p.a.class===p.c.class).length/pairs.length,scope:'Caller-attested independent binary evaluation; exact feature duplicate exclusion only; no generalization claim.'}
 return s.tx(()=>{cap(s,u.tenant,'evaluation',200);const id=randomUUID();put(s,u.tenant,'evaluation',id,data);put(s,u.tenant,'evaluation_data',id,{rows:b.rows,source:b.source,license:b.license,digest:data.datasetDigest});s.audit(u.tenant,u.id,'mlops.evaluated',id);return {id,...data}})
}
export function evaluationData(s,u,id){manager(u);const r=get(s,u.tenant,'evaluation_data',id).data;requireAccess(sha(r.rows)===r.digest,'evaluation_data_integrity',409);s.audit(u.tenant,u.id,'mlops.evaluation_exported',id);return r}
function deployment(s,u,id){return get(s,u.tenant,'deployment',id)}
export function propose(s,u,b){
 conf(b);requireAccess(typeof b.name==='string'&&b.name.trim()&&b.name.length<=100&&Number.isInteger(b.canaryPercent)&&b.canaryPercent>=0&&b.canaryPercent<=100&&typeof b.shadow==='boolean','deployment_config')
 const ev=get(s,u.tenant,'evaluation',b.evaluationId).data
 const a=published(s,u,ev.championId),c=published(s,u,ev.challengerId)
 requireAccess(a.row.digest===ev.championDigest&&c.row.digest===ev.challengerDigest,'evaluation_artifact_changed',409)
 requireAccess(b.canaryPercent===0||ev.challenger.accuracy>=ev.champion.accuracy&&ev.challenger.accuracy>=.8,'challenger_quality_gate',409)
 return s.tx(()=>{
  cap(s,u.tenant,'proposal',200);const prev=b.deploymentId?deployment(s,u,b.deploymentId):null
  requireAccess(!prev||prev.data.championId===ev.championId||prev.data.challengerId===ev.championId,'deployment_model_lineage',409)
  const id=randomUUID(),data={name:b.name.trim(),deploymentId:prev?.id??randomUUID(),expectedRevision:prev?.data.revision??0,evaluationId:b.evaluationId,championId:ev.championId,challengerId:ev.challengerId,canaryPercent:b.canaryPercent,shadow:b.shadow,state:'pending',owner:u.id}
  put(s,u.tenant,'proposal',id,data);s.audit(u.tenant,u.id,'mlops.proposed',id);return {id,...data}
 })
}
export function decide(s,u,token,b){
 conf(b);return s.tx(()=>{
  requireStep(s,u,token);const p=get(s,u.tenant,'proposal',b.id),v=p.data
  requireAccess(v.state==='pending'&&['approve','reject'].includes(b.decision),'proposal_state',409)
  if(b.decision==='approve'){
   const prev=read(s,u.tenant,'deployment',v.deploymentId);requireAccess((prev?.data.revision??0)===v.expectedRevision,'stale_deployment_revision',409)
   const ev=get(s,u.tenant,'evaluation',v.evaluationId).data
   requireAccess(published(s,u,v.championId).row.digest===ev.championDigest&&published(s,u,v.challengerId).row.digest===ev.challengerDigest,'evaluation_artifact_changed',409)
   if(!prev)cap(s,u.tenant,'deployment',50)
   const {state,owner,expectedRevision,...config}=v
   const data={...config,revision:expectedRevision+1,status:'active',previous:prev?.data??null,approvedBy:u.id}
   // Keep one previous state, not an unbounded recursive history.
   if(data.previous)data.previous={...data.previous,previous:null}
   put(s,u.tenant,'deployment',v.deploymentId,data)
   put(s,u.tenant,'revision',v.deploymentId+':'+data.revision,{...data,previous:null})
  }
  const data={...v,state:b.decision==='approve'?'approved':'rejected',decidedBy:u.id,decidedAt:Date.now()};put(s,u.tenant,'proposal',b.id,data);s.audit(u.tenant,u.id,'mlops.'+data.state,b.id);return {id:b.id,...data}
 })
}
export function changeDeployment(s,u,token,b){
 conf(b);return s.tx(()=>{
  requireStep(s,u,token);const r=deployment(s,u,b.id),v=r.data
  requireAccess(b.expectedRevision===v.revision,'stale_deployment_revision',409)
  requireAccess(['rollback','retire'].includes(b.action)&&v.status==='active','deployment_state',409)
  let data
  if(b.action==='rollback'){
   const prev=need(v.previous,'no_previous_deployment',409);published(s,u,prev.championId);published(s,u,prev.challengerId)
   data={...prev,revision:v.revision+1,previous:null,approvedBy:u.id}
  }else data={...v,status:'retired',revision:v.revision+1,previous:null}
  put(s,u.tenant,'deployment',b.id,data);put(s,u.tenant,'revision',b.id+':'+data.revision,{...data,previous:null});s.audit(u.tenant,u.id,'mlops.'+b.action,b.id);return {id:b.id,...data}
 })
}
export function serve(s,u,b){
 requireAccess(idOk(b.requestId)&&inputOk(b.features),'deployment_request')
 return s.tx(()=>{
  const d=deployment(s,u,b.id).data;requireAccess(d.status==='active','deployment_inactive',409)
  const fingerprint=sha({id:b.id,features:b.features}),prior=read(s,u.tenant,'prediction',b.requestId)
  // Revocation immediately denies both fresh and idempotent inference.
  const a=published(s,u,d.championId),c=published(s,u,d.challengerId)
  if(prior){requireAccess(prior.data.fingerprint===fingerprint&&prior.data.actor===u.id,'inference_request_conflict',409);return {id:b.requestId,...prior.data,replayed:true}}
  cap(s,u.tenant,'prediction',10000)
  const bucket=parseInt(sha(b.id+':'+b.requestId).slice(0,8),16)%100,useChallenger=bucket<d.canaryPercent
  const chosen=useChallenger?c:a,other=useChallenger?a:c,start=Date.now(),result=predict(chosen,b.features)
  let shadow=null
  if(d.shadow){const x=predict(other,b.features);shadow={modelId:other.row.id,...x,agrees:x.class===result.class}}
  const data={deploymentId:b.id,revision:d.revision,actor:u.id,fingerprint,bucket,modelId:chosen.row.id,result,shadow,recordedAt:start}
  for(const [m,p] of [[chosen,result],...(shadow?[[other,shadow]]:[])])s.run('INSERT INTO inference_events VALUES(?,?,?,?,?,?,?,?,?)',randomUUID(),u.tenant,m.row.id,u.id,'local',p.latencyMs,1,0,start)
  put(s,u.tenant,'prediction',b.requestId,data)
  recordPolicySample(s,u.tenant,b.id,d.revision,b.features)
  s.audit(u.tenant,u.id,'mlops.predicted',b.requestId)
  return {id:b.requestId,...data,replayed:false}
 })
}
export function feedback(s,u,b){
 conf(b);requireAccess([0,1].includes(b.label),'feedback_label')
 return s.tx(()=>{
  const p=get(s,u.tenant,'prediction',b.requestId).data
  requireAccess(!read(s,u.tenant,'feedback',b.requestId),'feedback_exists',409)
  const data={deploymentId:p.deploymentId,revision:p.revision,modelId:p.modelId,label:b.label,correct:p.result.class===b.label,shadowCorrect:p.shadow?p.shadow.class===b.label:null,actor:u.id}
  put(s,u.tenant,'feedback',b.requestId,data);s.audit(u.tenant,u.id,'mlops.feedback',b.requestId);return data
 })
}
export function monitor(s,u,id){
 const d=deployment(s,u,id).data, ev=get(s,u.tenant,'evaluation',d.evaluationId).data
 const rows=list(s,u.tenant,'prediction',10000).filter(r=>r.data.deploymentId===id&&r.data.revision===d.revision),f=list(s,u.tenant,'feedback',10000).filter(r=>r.data.deploymentId===id&&r.data.revision===d.revision)
 const models=[['champion',d.championId],['challenger',d.challengerId]].map(([role,modelId])=>{
  const results=rows.flatMap(r=>r.data.modelId===modelId?[r.data.result]:r.data.shadow?.modelId===modelId?[r.data.shadow]:[])
  const positiveRate=results.length?results.filter(r=>r.class===1).length/results.length:null,baseline=ev[role].positiveRate
  const delta=positiveRate===null?null:positiveRate-baseline
  return {role,modelId,samples:results.length,positiveRate,baseline,absoluteDelta:delta===null?null:Math.abs(delta),drift:results.length>=10?Math.abs(delta)>=.25:null,meanLatencyMs:results.length?results.reduce((a,r)=>a+r.latencyMs,0)/results.length:null}
 })
 const shadow=rows.filter(r=>r.data.shadow),n=rows.length
 return {id,revision:d.revision,requests:n,challengerServed:rows.filter(r=>r.data.modelId===d.challengerId).length,shadowComparisons:shadow.length,shadowAgreement:shadow.length?shadow.filter(r=>r.data.shadow.agrees).length/shadow.length:null,feedbackCount:f.length,feedbackAccuracy:f.length?f.filter(r=>r.data.correct).length/f.length:null,models,timeline:rows.slice(0,50).reverse().map(r=>({time:r.data.recordedAt,modelId:r.data.modelId,latencyMs:r.data.result.latencyMs})),scope:'Current revision observed prediction-class rate vs evaluation baseline; heuristic threshold 0.25 with at least 10 samples; no statistical drift certification.'}
}
export function retrain(s,u,token,b){
 conf(b);requireStep(s,u,token);const d=deployment(s,u,b.id).data;requireAccess(d.status==='active','deployment_inactive',409)
 const model=published(s,u,d.championId);validateAny(b.input)
 requireAccess(b.input?.dataset&&sha(b.input.dataset)!==sha(model.cfg.dataset),'new_training_dataset_required',409)
 // Existing training, review, and deployment approval gates stay separate.
 return enqueueTraining(s,u,{name:b.name,input:b.input,previous:model.row.id})
}
export function schedule(s,u,token,b){
 conf(b);return s.tx(()=>{
  requireStep(s,u,token);requireAccess(Number.isInteger(b.intervalMinutes)&&b.intervalMinutes>=1&&b.intervalMinutes<=10080&&Number.isInteger(b.maxRuns)&&b.maxRuns>=1&&b.maxRuns<=100&&b.input&&typeof b.input==='object'&&!Array.isArray(b.input),'schedule_config')
  const def=agentRead(s,u,b.definitionId);requireAccess(def.status==='published','agent_not_published',409)
  // Recurrence is restricted to local pure computations; no network calls or external tools.
  requireAccess(!def.config.nodes.some(n=>n.tool==='grounded'),'recurring_external_tool_denied',403)
  cap(s,u.tenant,'schedule',100);const id=randomUUID(),now=Date.now()
  const data={definitionId:def.id,definitionDigest:def.digest,owner:u.id,input:b.input,intervalMinutes:b.intervalMinutes,maxRuns:b.maxRuns,runs:0,nextAt:now,status:'active',lastRun:null,lastError:null}
  put(s,u.tenant,'schedule',id,data,now);s.audit(u.tenant,u.id,'schedule.created',id);return {id,...data}
 })
}
export function scheduleStatus(s,u,token,b){
 conf(b);return s.tx(()=>{
  requireStep(s,u,token);const r=get(s,u.tenant,'schedule',b.id),v=r.data
  requireAccess(['pause','resume','cancel'].includes(b.action)&&['active','paused'].includes(v.status),'schedule_state',409)
  requireAccess(b.action!=='resume'||v.status==='paused','schedule_state',409)
  const data={...v,status:{pause:'paused',resume:'active',cancel:'cancelled'}[b.action],nextAt:b.action==='resume'?Date.now():v.nextAt}
  put(s,u.tenant,'schedule',b.id,data);s.audit(u.tenant,u.id,'schedule.'+b.action,b.id);return {id,...data}
 })
}
export function tickSchedules(s,now=Date.now()){
 if(!s.enterpriseV5)return 0
 let dispatched=0
 // PostgreSQL tenant login only sees its own tenant; SQLite covers its local tenants.
 for(const {id:t} of s.all('SELECT id FROM tenants'))for(const r of list(s,t,'schedule',100)){
  if(r.data.status!=='active'||r.data.nextAt>now)continue
  s.tx(()=>{
   const current=get(s,t,'schedule',r.id).data
   if(current.status!=='active'||current.nextAt>now)return
   const v={...current}
   try{
    const u=need(s.get("SELECT * FROM users WHERE tenant=? AND id=? AND active=1 AND role='manager'",t,v.owner),'schedule_owner_revoked',403)
    const def=agentRead(s,u,v.definitionId);requireAccess(def.digest===v.definitionDigest&&def.status==='published','schedule_definition_revoked',409)
    // Do not overlap recurring occurrences while last run is active.
    if(v.lastRun&&s.get("SELECT id FROM agent_runs WHERE tenant=? AND id=? AND status IN ('queued','running')",t,v.lastRun)){v.nextAt=now+60000;put(s,t,'schedule',r.id,v,now);return}
    const result=agentEnqueue(s,u,v.definitionId,{requestId:randomUUID(),input:v.input},true)
    v.runs++;v.lastRun=result.id;v.lastError=null;v.nextAt=now+v.intervalMinutes*60000;if(v.runs>=v.maxRuns)v.status='completed';dispatched++
    s.audit(t,v.owner,'schedule.dispatched',r.id)
   }catch(e){
    if(!e.status)throw e // rollback unexpected DB failures
    v.lastError=e.message;v.nextAt=now+60000;if(e.status!==429)v.status='paused'
    s.audit(t,v.owner,'schedule.blocked',r.id)
   }
   put(s,t,'schedule',r.id,v,now)
  })
 }
 return dispatched
}
export function catalog(s,u){
 ready(s);const t=u.tenant
 return {evaluations:list(s,t,'evaluation').map(ret),deployments:list(s,t,'deployment',50).map(ret),proposals:list(s,t,'proposal').map(ret),schedules:list(s,t,'schedule',100).map(r=>{const {input,...data}=r.data;return {id:r.id,...data}})}
}

// One-shot, revision-pinned automation. No training on inferred labels or auto-publication.
const policyView=r=>{if(!r)return null;const {training,samples,...safe}=r.data;return {id:r.id,...safe,sampleCount:samples.length,trainingDigest:training?.digest??r.data.trainingDigest??null}}
export function ksDistance(a,b){
 requireAccess(Array.isArray(a)&&Array.isArray(b)&&a.length>0&&b.length>0&&a.every(finite)&&b.every(finite),'drift_samples')
 const x=[...a].sort((p,q)=>p-q),y=[...b].sort((p,q)=>p-q);let i=0,j=0,max=0
 while(i<x.length||j<y.length){const v=Math.min(x[i]??Infinity,y[j]??Infinity);while(i<x.length&&x[i]<=v)i++;while(j<y.length&&y[j]<=v)j++;max=Math.max(max,Math.abs(i/x.length-j/y.length))}
 return max
}
export function policyStatus(s,u,id){
 const d=deployment(s,u,id).data,r=read(s,u.tenant,'mlops_policy',id)
 return {deploymentRevision:d.revision,policy:policyView(r)}
}
export function policyConfigure(s,u,token,b){
 conf(b);return s.tx(()=>{
  requireStep(s,u,token);const d=deployment(s,u,b.id).data
  requireAccess(d.status==='active'&&d.revision===b.expectedRevision,'stale_deployment_revision',409)
  const old=read(s,u.tenant,'mlops_policy',b.id)
  if(b.action==='cancel'){
   requireAccess(old?.data.state==='armed','policy_state',409)
   const data={...old.data,state:'cancelled',samples:[],training:null};put(s,u.tenant,'mlops_policy',b.id,data);s.audit(u.tenant,u.id,'mlops.policy_cancelled',b.id);return policyView({id:b.id,data})
  }
  requireAccess(b.action==='arm'&&old?.data.state!=='armed','policy_state',409)
  if(!old)cap(s,u.tenant,'mlops_policy',50)
  requireAccess(b.retainEncryptedFeatures===true&&Number.isInteger(b.minSamples)&&b.minSamples>=20&&b.minSamples<=128&&Number.isInteger(b.minLabels)&&b.minLabels>=10&&b.minLabels<=128&&finite(b.maxKS)&&b.maxKS>=.15&&b.maxKS<=1&&finite(b.minAccuracy)&&b.minAccuracy>=.5&&b.minAccuracy<=1&&typeof b.autoRollback==='boolean','policy_config')
  requireAccess(d.canaryPercent>0||d.shadow,'policy_challenger_unobserved',409)
  let training=null
  if(b.training!==undefined){
   const t=b.training;requireAccess(t?.authorized===true&&typeof t.name==='string'&&t.name.trim().length>0&&t.name.length<=100&&t.input?.dataset,'policy_training_consent')
   const base=published(s,u,d.championId)
   validateAny(t.input)
   requireAccess(!t.input.engine||t.input.engine==='titan.automl.v1','policy_binary_training_only')
   const evalRows=get(s,u.tenant,'evaluation_data',d.evaluationId).data.rows
   const forbidden=new Set(evalRows.map(x=>sha(x.x)))
   for(const group of ['train','validation','holdout']){requireAccess(Array.isArray(t.input.dataset[group]),'policy_training_split');for(const row of t.input.dataset[group])requireAccess(!forbidden.has(sha(row.x)),'policy_evaluation_leakage',409)}
   requireAccess(sha(t.input.dataset)!==sha(base.cfg.dataset),'new_training_dataset_required',409)
   requireAccess(Buffer.byteLength(JSON.stringify(t.input))<=70000,'policy_training_limit',413)
   training={name:t.name.trim(),input:t.input,digest:sha(t.input),authorized:true}
  }
  const data={revision:d.revision,owner:u.id,state:'armed',minSamples:b.minSamples,minLabels:b.minLabels,maxKS:b.maxKS,minAccuracy:b.minAccuracy,autoRollback:b.autoRollback,training,samples:[],last:null,armedAt:Date.now()}
  requireAccess(data.autoRollback||training,'policy_action_required')
  put(s,u.tenant,'mlops_policy',b.id,data);s.audit(u.tenant,u.id,'mlops.policy_armed',b.id);return policyView({id:b.id,data})
 })
}
function recordPolicySample(s,t,id,revision,features){
 const p=read(s,t,'mlops_policy',id)
 if(p?.data.state!=='armed'||p.data.revision!==revision)return
 const data={...p.data,samples:[...p.data.samples,features].slice(-128)}
 put(s,t,'mlops_policy',id,data)
}
export function tickMLOps(s,now=Date.now()){
 if(!s.enterpriseV5)return 0
 let triggered=0
 for(const {id:t} of s.all('SELECT id FROM tenants'))for(const record of list(s,t,'mlops_policy',50)){
  if(record.data.state!=='armed'||(record.data.lastCheck??0)>now-10000)continue
  s.tx(()=>{
   const p=read(s,t,'mlops_policy',record.id);if(p?.data.state!=='armed'||(p.data.lastCheck??0)>now-10000)return
   const v=p.data,u=s.get("SELECT * FROM users WHERE tenant=? AND id=? AND active=1 AND role='manager'",t,v.owner),d=read(s,t,'deployment',record.id)?.data
   const finish=(state,reason,extra={})=>{put(s,t,'mlops_policy',p.id,{...v,...extra,state,reason,samples:[],training:null,last:now,trainingDigest:v.training?.digest??null});s.audit(t,v.owner,'mlops.policy_'+state,p.id)}
   if(!u||!d||d.status!=='active'||v.revision!==d.revision){finish('paused','owner_or_revision_changed');return}
   // Do not act on a revoked or altered artifact.
   try{const a=published(s,u,d.championId),c=published(s,u,d.challengerId),ev=get(s,u.tenant,'evaluation',d.evaluationId).data;requireAccess(a.row.digest===ev.championDigest&&c.row.digest===ev.challengerDigest,'evaluation_artifact_changed',409)}
   catch(e){if(!e.status)throw e;finish('paused','model_unavailable');return}
   const baseline=get(s,t,'evaluation_data',d.evaluationId).data
   requireAccess(sha(baseline.rows)===baseline.digest,'evaluation_data_integrity',409)
   const ks=v.samples.length>=v.minSamples?baseline.rows[0].x.map((_,i)=>ksDistance(baseline.rows.map(r=>r.x[i]),v.samples.map(x=>x[i]))):null
   const feedbacks=list(s,t,'feedback',10000).filter(r=>r.data.deploymentId===p.id&&r.data.revision===v.revision&&r.created>=v.armedAt&&(read(s,t,'prediction',r.id)?.data.recordedAt??0)>=v.armedAt)
   const outcomes=feedbacks.flatMap(({data:f})=>f.modelId===d.challengerId?[f.correct]:f.shadowCorrect===null?[]:[f.shadowCorrect])
   const accuracy=outcomes.length>=v.minLabels?outcomes.filter(Boolean).length/outcomes.length:null
   const drift=ks!==null&&ks.some(x=>x>=v.maxKS),degraded=accuracy!==null&&accuracy<v.minAccuracy
   if(!degraded&&!drift){put(s,t,'mlops_policy',p.id,{...v,lastCheck:now,measurement:{ks,accuracy,labels:outcomes.length,samples:v.samples.length}});return}
   // Feature distribution shift alone is not evidence of bad labels; it can trigger only an authorized new training job.
   const doRollback=degraded&&v.autoRollback
   let doTrain=Boolean(v.training&&(degraded||drift))
   if(!doRollback&&!doTrain){put(s,t,'mlops_policy',p.id,{...v,lastCheck:now,measurement:{ks,accuracy,labels:outcomes.length,samples:v.samples.length}});return}
   let queued=null
   if(doTrain){
    requireAccess(v.training.authorized&&sha(v.training.input)===v.training.digest,'policy_training_integrity',409)
    // Queue within the same database transaction as the trigger record.
    if(s.get("SELECT count(*) n FROM jobs WHERE tenant=? AND status IN ('queued','running')",t).n>=8){if(!doRollback)return;doTrain=false}
    if(doTrain)queued=enqueueTraining(s,u,{name:v.training.name,input:v.training.input,previous:d.championId},true)
   }
   if(doRollback){
    const next={...d,canaryPercent:0,shadow:false,revision:d.revision+1,previous:{...d,previous:null},approvedBy:u.id}
    put(s,t,'deployment',p.id,next);put(s,t,'revision',p.id+':'+next.revision,{...next,previous:null});s.audit(t,u.id,'mlops.auto_rollback',p.id)
   }
   finish('triggered',degraded?'challenger_accuracy_below_threshold':'feature_distribution_shift',{measurement:{ks,accuracy,labels:outcomes.length,samples:v.samples.length},rollback:doRollback,queued,trainingDeferred:Boolean(v.training&&!queued)});triggered++
  })
 }
 return triggered
}
