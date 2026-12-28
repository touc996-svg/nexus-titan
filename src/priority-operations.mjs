import {randomUUID} from 'node:crypto'
import {sha} from './store.mjs'
import {requireAccess} from './errors.mjs'
import {ready,read,list,count,put} from './enterprise-records.mjs'
import {pinnedPredict,operations} from './operations.mjs'
import {modelResult} from './runtime.mjs'
import {workerSnapshot} from './enterprise-observability.mjs'
import {requireStep} from './enterprise-v5.mjs'
import {readDataset} from './engineering.mjs'
const idOk=x=>typeof x==='string'&&/^[a-f0-9-]{36}$/.test(x)
const engineering=u=>requireAccess(['manager','engineer'].includes(u.role),'engineering_role_required',403)
const manager=u=>requireAccess(u.role==='manager','manager_required',403)
const confirm=b=>requireAccess(b?.confirm===true,'confirmation_required',403)
const get=(s,t,k,id)=>{const r=read(s,t,k,id);requireAccess(r,'not_found',404);return r.data}
const liveUser=(s,t,id)=>s.get("SELECT * FROM users WHERE tenant=? AND id=? AND active=1 AND role IN ('manager','engineer')",t,id)
const shortName=x=>typeof x==='string'&&x.trim().length>0&&x.length<=100
const features=x=>Array.isArray(x)&&x.length>0&&x.length<=128&&x.every(n=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=10000)
function model(s,u,id,digest){
 const m=s.get('SELECT * FROM models WHERE tenant=? AND id=?',u.tenant,id)
 requireAccess(m,'not_found',404);requireAccess(m.status==='published','published_model_required',409)
 requireAccess(m.digest===digest,'model_version_mismatch',409)
 return m
}
function batchView(b){const {inputs,inputDigest,...rest}=b;return {...rest,total:inputs.length,inputDigest}}
export function batchCreate(s,u,b){
 ready(s);engineering(u);confirm(b)
 requireAccess(idOk(b.requestId)&&idOk(b.modelId)&&typeof b.expectedDigest==='string'&&/^[a-f0-9]{64}$/.test(b.expectedDigest)&&Array.isArray(b.inputs)&&b.inputs.length>=1&&b.inputs.length<=32&&b.inputs.every(features)&&Buffer.byteLength(JSON.stringify(b.inputs))<=32000,'batch_config')
 requireAccess(b.quantized===undefined||typeof b.quantized==='boolean','batch_config')
 const inputDigest=sha({modelId:b.modelId,digest:b.expectedDigest,inputs:b.inputs,quantized:b.quantized===true})
 return s.tx(()=>{
  const old=read(s,u.tenant,'batch_job',b.requestId)
  if(old){requireAccess(old.data.owner===u.id&&old.data.inputDigest===inputDigest,'batch_request_conflict',409);return {id:b.requestId,...batchView(old.data)}}
  requireAccess(count(s,u.tenant,'batch_job')<100,'batch_quota',429)
  model(s,u,b.modelId,b.expectedDigest)
  const data={owner:u.id,modelId:b.modelId,expectedDigest:b.expectedDigest,inputDigest,inputs:b.inputs,quantized:b.quantized===true,state:'queued',cursor:0,results:[],created:Date.now(),updated:Date.now(),reason:null}
  put(s,u.tenant,'batch_job',b.requestId,data);s.audit(u.tenant,u.id,'batch.queued',b.requestId)
  return {id:b.requestId,...batchView(data)}
 })
}
export function batches(s,u){
 ready(s);engineering(u);return list(s,u.tenant,'batch_job',100).filter(r=>r.data.owner===u.id||u.role==='manager').map(r=>({id:r.id,...batchView(r.data)}))
}
export function batchRead(s,u,id){
 engineering(u);const b=get(s,u.tenant,'batch_job',id);requireAccess(b.owner===u.id||u.role==='manager','not_found',404);return {id,...batchView(b)}
}
export function batchChange(s,u,token,b){
 engineering(u);confirm(b)
 return s.tx(()=>{
  const r=get(s,u.tenant,'batch_job',b.id)
  requireAccess(r.owner===u.id||u.role==='manager','not_found',404)
  if(b.action==='cancel'){requireAccess(['queued','running','paused'].includes(r.state),'batch_state',409);r.state='cancelled';r.reason='operator_cancelled'}
  else if(b.action==='resume'){requireStep(s,u,token);requireAccess(r.state==='paused','batch_state',409);requireAccess(liveUser(s,u.tenant,r.owner),'batch_owner_revoked',403);model(s,u,r.modelId,r.expectedDigest);r.state='queued';r.reason=null}
  else requireAccess(false,'batch_action')
  r.updated=Date.now();put(s,u.tenant,'batch_job',b.id,r);s.audit(u.tenant,u.id,'batch.'+b.action,b.id);return {id:b.id,...batchView(r)}
 })
}
// Execute at most one bounded local item per tenant per worker iteration.
// A single DB transaction holds the prediction, metering and cursor update together.
export function tickBatch(s){
 if(!s.enterpriseV5)return 0
 let progressed=0
 for(const {id:t} of s.all('SELECT id FROM tenants')){
  const pending=list(s,t,'batch_job',100).filter(x=>['queued','running'].includes(x.data.state)).sort((a,b)=>a.created-b.created||a.id.localeCompare(b.id))
  if(!pending.length)continue
  const id=pending[0].id
  s.tx(()=>{
   const r=get(s,t,'batch_job',id)
   if(!['queued','running'].includes(r.state))return
   const u=liveUser(s,t,r.owner)
   if(!u){r.state='failed';r.reason='owner_revoked'}
   else{
    let m
    try{m=model(s,u,r.modelId,r.expectedDigest)}catch(e){if(!e.status||e.status>=500)throw e;r.state='failed';r.reason=e.message}
    if(m){
     const index=r.cursor
     try{
      const result=pinnedPredict(s,u,m,r.inputs[index],r.expectedDigest,r.quantized)
      // Store output only, not repeated input, and cap unusually large output.
      requireAccess(Buffer.byteLength(JSON.stringify(result))<=2500,'batch_result_limit',413)
      r.results.push({index,ok:true,result})
     }catch(e){if(!e.status||e.status>=500)throw e;r.results.push({index,ok:false,error:e.message})}
     r.cursor++;r.state=r.cursor===r.inputs.length?'completed':'running';progressed++
    }
   }
   r.updated=Date.now()
   put(s,t,'batch_job',id,r);s.audit(t,r.owner,'batch.'+r.state,id)
  })
 }
 return progressed
}
export function deploymentHealth(s,u,id){
 engineering(u);const d=get(s,u.tenant,'deployment',id)
 const models=[d.championId,d.challengerId].filter(Boolean).map(modelId=>{
  const row=s.get('SELECT * FROM models WHERE tenant=? AND id=?',u.tenant,modelId)
  if(!row||row.status!=='published')return {id:modelId,status:row?.status||'missing',artifactValid:false}
  try{modelResult(s,row);return {id:modelId,status:row.status,artifactValid:true,digest:row.digest}}
  catch{return {id:modelId,status:row.status,artifactValid:false}}
 })
 return {id,revision:d.revision,state:d.status,ready:d.status==='active'&&models.length>0&&models.every(m=>m.artifactValid),models,scope:'Checks published artifact decryption/integrity and registry state; not external endpoint availability.'}
}
export function datasetLineage(s,u,id){
 engineering(u);const chain=[],seen=new Set()
 while(id){requireAccess(!seen.has(id)&&chain.length<100,'dataset_lineage_cycle',409);seen.add(id)
  const row=s.get('SELECT id,parent FROM dataset_versions WHERE tenant=? AND id=?',u.tenant,id)
  requireAccess(row,'not_found',404)
  const d=readDataset(s,u,id)
  chain.push({id:d.id,name:d.name,revision:d.revision,digest:d.digest,previous:row.parent})
  id=row.parent
 }
 return {chain,verified:chain.length>0,scope:'Immutable version chain with verified encrypted dataset digests; no personal data exported.'}
}
export function datasetSnapshot(s,u,id){
 engineering(u);const d=readDataset(s,u,id)
 return {id:d.id,revision:d.revision,datasetDigest:d.digest,configDigest:sha(d.config),scope:'Reproducible digest receipt of the existing immutable encrypted dataset configuration; no raw rows.'}
}
export function storageMetric(s,u){
 engineering(u);ready(s)
 // Byte length is counted from actual ciphertext. Does not expose physical/other-tenant database size.
 const fields=[['enterprise_records','body_box'],['dataset_versions','data_box'],['models','input_box'],['models','result_box'],['jobs','input_box'],['jobs','result_box']]
 const tables=fields.map(([table,column])=>{
  const q=s.get('SELECT count('+column+') n,coalesce(sum(length('+column+')),0) bytes FROM '+table+' WHERE tenant=?',u.tenant)
  return {table,column,records:Number(q.n),encodedBytes:Number(q.bytes)}
 })
 return {encodedBytes:tables.reduce((n,x)=>n+x.encodedBytes,0),tables,scope:'Tenant-selected Base64 ciphertext columns only; excludes database pages, indexes, WAL and other tables.'}
}
export function capacity(s,u,b){
 engineering(u);requireAccess(Number.isInteger(b.maxQueuedPerWorker)&&b.maxQueuedPerWorker>=1&&b.maxQueuedPerWorker<=100,'capacity_threshold')
 const t=u.tenant
 const queued=Number(s.get("SELECT count(*) n FROM jobs WHERE tenant=? AND status='queued'",t).n)+Number(s.get("SELECT count(*) n FROM agent_runs WHERE tenant=? AND status='queued'",t).n)+list(s,t,'batch_job',100).filter(x=>x.data.state==='queued'||x.data.state==='running').length
 const workers=workerSnapshot(s,u).filter(w=>['working','idle'].includes(w.status)).length
 const recommended=Math.max(1,Math.ceil(queued/b.maxQueuedPerWorker))
 return {queued,observedWorkers:workers,maxQueuedPerWorker:b.maxQueuedPerWorker,recommendedWorkers:recommended,action:recommended>workers?'review_scale_out':recommended<workers?'review_scale_in':'hold',scope:'Operator-defined queue-per-worker heuristic; no cloud mutation, accuracy or production autoscaling guarantee.'}
}
export function checkSlo(s,u,b){
 engineering(u);confirm(b)
 const m=operations(s,u,b.minutes,b.target).inference,window=b.minutes,target=b.target
 if(m.slo.met!==false)return {breach:false,calls:m.calls,slo:m.slo,incident:null}
 return s.tx(()=>{
  const prior=list(s,u.tenant,'slo_incident',100).find(r=>r.data.state==='open'&&r.data.window===window&&r.data.target===target)
  if(prior)return {breach:true,incident:{id:prior.id,...prior.data},deduplicated:true}
  requireAccess(count(s,u.tenant,'slo_incident')<100,'incident_quota',429)
  const id=randomUUID(),data={state:'open',window,target,calls:m.calls,succeeded:m.succeeded,failed:m.failed,errorRate:m.errorRate,opened:Date.now(),actor:u.id}
  put(s,u.tenant,'slo_incident',id,data);s.audit(u.tenant,u.id,'slo.breach_opened',id);return {breach:true,incident:{id,...data},deduplicated:false}
 })
}
export function incidents(s,u){engineering(u);return list(s,u.tenant,'slo_incident',100).map(r=>({id:r.id,...r.data}))}
export function incidentAck(s,u,b){
 manager(u);confirm(b);requireAccess(shortName(b.note),'incident_note')
 return s.tx(()=>{
  const r=get(s,u.tenant,'slo_incident',b.id)
  requireAccess(r.state==='open','incident_state',409)
  const data={...r,state:'acknowledged',acknowledged:Date.now(),acknowledgedBy:u.id,note:b.note.trim()}
  put(s,u.tenant,'slo_incident',b.id,data);s.audit(u.tenant,u.id,'slo.breach_acknowledged',b.id);return {id:b.id,...data}
 })
}
