import {trainAny,predictAny,promotionAllowed} from './advanced-model.mjs'
import {sha,uuid} from './store.mjs'
import {requireAccess} from './errors.mjs'
const aad=(tenant,id,kind)=>tenant+':'+id+':'+kind
export const modelResult=(s,m)=>{requireAccess(m.result_box,'model_result_missing',409);const r=s.open(aad(m.tenant,m.id,'model-result'),m.result_box);requireAccess(sha(r.artifact)===r.artifactSha256&&r.artifactSha256===m.digest,'model_integrity',409);return r}
export function enqueueTraining(s,u,body,inTransaction=false){
 const {name,input,previous=null}=body;requireAccess(typeof name==='string'&&name.trim().length>=1&&name.length<=100,'invalid_name')
 // Input authorization and shape validation is also repeated at execution.
 const id=uuid(),job=uuid(),now=Date.now()
 const enqueue=()=>{const count=s.get("SELECT count(*) n FROM jobs WHERE tenant=? AND status IN ('queued','running')",u.tenant).n;requireAccess(count<8,'tenant_queue_limit',429)
 const parent=previous?s.get('SELECT * FROM models WHERE tenant=? AND id=?',u.tenant,previous):null
 requireAccess(!previous||parent&&parent.status!=='revoked','invalid_parent',409)
 s.run('INSERT INTO models(id,tenant,name,owner,previous,revision,status,input_box,created) VALUES(?,?,?,?,?,?,\'queued\',?,?)',id,u.tenant,name.trim(),u.id,previous,parent?parent.revision+1:1,s.seal(aad(u.tenant,id,'model-input'),input),now)
 s.run("INSERT INTO jobs(id,tenant,model_id,owner,kind,status,input_box,created,updated) VALUES(?,?,?,?,'train','queued',?,?,?)",job,u.tenant,id,u.id,s.seal(aad(u.tenant,job,'job-input'),{}),now,now)
 s.audit(u.tenant,u.id,'training.queued',id);return {modelId:id,jobId:job}}
 return inTransaction?enqueue():s.tx(enqueue)
}
export function transitionModel(s,u,id,op){
 return s.tx(()=>{const m=s.get('SELECT * FROM models WHERE tenant=? AND id=?',u.tenant,id);requireAccess(m,'not_found',404)
 const state={review:['draft','reviewed'],publish:['reviewed','published'],revoke:[m.status,'revoked']}[op]
 requireAccess(state&&m.status===state[0]&&!['queued','training','cancelled','failed','revoked'].includes(m.status),'invalid_model_transition',409)
 if(op==='publish')requireAccess(promotionAllowed(modelResult(s,m)),'holdout_gate',409)
 s.run('UPDATE models SET status=? WHERE tenant=? AND id=?',state[1],u.tenant,id)
 if(op==='revoke'){s.run("UPDATE jobs SET status='cancelled',lease=NULL,updated=? WHERE tenant=? AND model_id=? AND status IN ('queued','running')",Date.now(),u.tenant,id);s.run("UPDATE review_tasks SET status='rejected',decided=? WHERE tenant=? AND job_id IN (SELECT id FROM jobs WHERE tenant=? AND model_id=?) AND status='pending'",Date.now(),u.tenant,u.tenant,id)}
 s.audit(u.tenant,u.id,'model.'+op,id);return {id,status:state[1]}})
}
export function enqueueMission(s,u,id,features,requestId){
 requireAccess(typeof requestId==='string'&&/^[a-f0-9-]{36}$/.test(requestId),'invalid_request_id')
 return s.tx(()=>{const old=s.get('SELECT * FROM jobs WHERE id=? AND tenant=?',requestId,u.tenant)
 if(old){requireAccess(old.kind==='mission'&&old.owner===u.id&&old.model_id===id&&sha(s.open(aad(u.tenant,requestId,'job-input'),old.input_box))===sha({features}),'idempotency_conflict',409);return {jobId:old.id,status:old.status}}
 requireAccess(!s.get('SELECT id FROM jobs WHERE id=?',requestId),'idempotency_conflict',409)
 const m=s.get('SELECT * FROM models WHERE tenant=? AND id=?',u.tenant,id);requireAccess(m&&m.status==='published','published_model_required',409);predictAny(modelResult(s,m),features)
 requireAccess(s.get("SELECT count(*) n FROM jobs WHERE tenant=? AND status IN ('queued','running')",u.tenant).n<8,'tenant_queue_limit',429)
 const now=Date.now();s.run("INSERT INTO jobs(id,tenant,model_id,owner,kind,status,input_box,created,updated) VALUES(?,?,?,?,'mission','queued',?,?,?)",requestId,u.tenant,id,u.id,s.seal(aad(u.tenant,requestId,'job-input'),{features}),now,now)
 s.audit(u.tenant,u.id,'mission.queued',requestId);return {jobId:requestId,status:'queued'}})
}
function claim(s){return s.tx(()=>{const now=Date.now()
 s.run("UPDATE jobs SET status='failed',error='retry_exhausted',lease=NULL,updated=? WHERE status='running' AND lease_until<? AND attempts>=3",now,now)
 s.run("UPDATE models SET status='failed' WHERE status='training' AND EXISTS(SELECT 1 FROM jobs WHERE jobs.model_id=models.id AND jobs.tenant=models.tenant AND jobs.kind='train' AND jobs.status='failed')")
 const j=s.get("SELECT * FROM jobs WHERE status='queued' OR (status='running' AND lease_until<? AND attempts<3) ORDER BY created,id LIMIT 1",now);if(!j)return null
 const lease=uuid();s.run("UPDATE jobs SET status='running',lease=?,lease_until=?,attempts=attempts+1,updated=? WHERE id=?",lease,now+30000,now,j.id)
 if(j.kind==='train')s.run("UPDATE models SET status='training' WHERE tenant=? AND id=? AND status IN ('queued','training')",j.tenant,j.model_id)
 return {...j,lease}})}
function fence(s,j){const current=s.get("SELECT * FROM jobs WHERE id=? AND tenant=? AND lease=? AND status='running' AND lease_until>=?",j.id,j.tenant,j.lease,Date.now());requireAccess(current,'lease_lost',409);const user=s.get('SELECT * FROM users WHERE tenant=? AND id=? AND active=1',j.tenant,j.owner);requireAccess(user&&['manager','engineer'].includes(user.role),'owner_revoked',403);return current}
export async function workOnce(s){
 const j=claim(s);if(!j)return false
 const m=s.get('SELECT * FROM models WHERE tenant=? AND id=?',j.tenant,j.model_id)
 try{
  s.tx(()=>fence(s,j))
  if(j.kind==='train'){
   const input=s.open(aad(j.tenant,m.id,'model-input'),m.input_box)
   const source=()=>{if(input.engine==='titan.optimization.v1')requireAccess(s.get('SELECT status FROM models WHERE tenant=? AND id=?',j.tenant,m.previous)?.status==='published','source_revoked',409)}
   source()
   const controller=new AbortController(),check=setInterval(()=>{try{s.tx(()=>{fence(s,j);source()})}catch{controller.abort()}},100);check.unref()
   let result;try{
    const stored=s.get('SELECT * FROM model_checkpoints WHERE tenant=? AND model_id=? AND job_id=?',j.tenant,m.id,j.id)
    const resume=stored?s.open(aad(j.tenant,m.id,'checkpoint'),stored.state_box):null
    if(stored)requireAccess(sha(resume)===stored.digest,'checkpoint_integrity',409)
    result=await trainAny(input,controller.signal,checkpoint=>s.tx(()=>{
     fence(s,j)
     s.run('INSERT INTO model_checkpoints(tenant,model_id,job_id,epoch,state_box,digest,updated) VALUES(?,?,?,?,?,?,?) ON CONFLICT(tenant,model_id) DO UPDATE SET epoch=excluded.epoch,state_box=excluded.state_box,digest=excluded.digest,updated=excluded.updated',j.tenant,m.id,j.id,checkpoint.epoch,s.seal(aad(j.tenant,m.id,'checkpoint'),checkpoint),sha(checkpoint),Date.now())
    }),resume)
   }finally{clearInterval(check)}
   s.tx(()=>{fence(s,j);source();s.run("UPDATE models SET status='draft',result_box=?,digest=? WHERE tenant=? AND id=? AND status='training'",s.seal(aad(j.tenant,m.id,'model-result'),result),result.artifactSha256,j.tenant,m.id);s.run("UPDATE jobs SET status='completed',lease=NULL,result_box=?,updated=? WHERE id=?",s.seal(aad(j.tenant,j.id,'job-result'),{artifactSha256:result.artifactSha256,holdout:result.manifest.results.holdout}),Date.now(),j.id);s.audit(j.tenant,j.owner,'training.completed',j.id)})
  }else{
   // Deterministic specialized agents; persisted dependencies, no LLM or external action.
   const input=s.open(aad(j.tenant,j.id,'job-input'),j.input_box)
   const step=(name,sequence,fn)=>s.tx(()=>{fence(s,j);const live=s.get('SELECT * FROM models WHERE tenant=? AND id=?',j.tenant,j.model_id);requireAccess(live.status==='published','model_revoked',409)
    const old=s.get('SELECT result_box FROM steps WHERE job_id=? AND name=?',j.id,name);if(old)return s.open(aad(j.tenant,j.id,name),old.result_box)
    const value=fn(live);s.run('INSERT INTO steps VALUES(?,?,?,?)',j.id,name,sequence,s.seal(aad(j.tenant,j.id,name),value));return value})
   const a=step('inference-agent',1,live=>predictAny(modelResult(s,live),input.features))
   const b=step('verification-agent',2,live=>{const reference=predictAny(modelResult(s,live),input.features);requireAccess(reference.artifactSha256===a.artifactSha256&&reference.class===a.class&&reference.probability===a.probability&&reference.text===a.text&&reference.generatedTokens===a.generatedTokens,'inference_verification_failed',409);return {matched:true,scope:'Exact deterministic replay; not independent scientific validation'}})
   const report=step('report-agent',3,()=>({inference:a,verification:b,externalActions:0,reviewRequired:true,limitations:'Bounded local model execution; deterministic replay is not independent evaluation'}))
   s.tx(()=>{fence(s,j);const live=s.get('SELECT status FROM models WHERE tenant=? AND id=?',j.tenant,j.model_id);requireAccess(live.status==='published','model_revoked',409);s.run("INSERT OR IGNORE INTO review_tasks(id,tenant,job_id,owner,status,created) VALUES(?,?,?,?,'pending',?)",uuid(),j.tenant,j.id,j.owner,Date.now());s.run("UPDATE jobs SET status='completed',lease=NULL,result_box=?,updated=? WHERE id=?",s.seal(aad(j.tenant,j.id,'job-result'),report),Date.now(),j.id);s.audit(j.tenant,j.owner,'mission.completed',j.id)})
  }
 }catch(e){s.tx(()=>{const current=s.get("SELECT id FROM jobs WHERE id=? AND lease=? AND status='running'",j.id,j.lease);if(!current)return;s.run("UPDATE jobs SET status='failed',lease=NULL,error=?,updated=? WHERE id=?",e.status?e.message:'execution_failed',Date.now(),j.id);if(j.kind==='train')s.run("UPDATE models SET status='failed' WHERE tenant=? AND id=? AND status='training'",j.tenant,j.model_id);s.audit(j.tenant,j.owner,'job.failed',j.id)})}
 return true
}
export function inspectJob(s,u,id){const j=s.get('SELECT * FROM jobs WHERE id=? AND tenant=?',id,u.tenant);requireAccess(j,'not_found',404);return {id:j.id,kind:j.kind,modelId:j.model_id,status:j.status,attempts:j.attempts,error:j.error,result:j.result_box?s.open(aad(j.tenant,j.id,'job-result'),j.result_box):null,steps:s.all('SELECT name,sequence,result_box FROM steps WHERE job_id=? ORDER BY sequence',id).map(x=>({name:x.name,result:s.open(aad(j.tenant,j.id,x.name),x.result_box)})),checkpoint:checkpointSummary(s,u,j),review:s.get('SELECT id,status FROM review_tasks WHERE tenant=? AND job_id=?',u.tenant,id)||null}}

function checkpointSummary(s,u,j){const cp=s.get('SELECT * FROM model_checkpoints WHERE tenant=? AND model_id=? AND job_id=?',u.tenant,j.model_id,j.id);if(!cp)return null;const state=s.open(aad(u.tenant,j.model_id,'checkpoint'),cp.state_box);requireAccess(sha(state)===cp.digest,'checkpoint_integrity',409);return {epoch:cp.epoch,digest:cp.digest,updated:cp.updated,history:state.history}}
