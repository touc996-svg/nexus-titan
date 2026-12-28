// Governance for a separately provisioned, operator-approved remote worker.
// This service never launches compute, calls AWS, or estimates a live AWS price.
import {randomUUID} from 'node:crypto'
import {requireAccess} from './errors.mjs'
import {read,put,list,count} from './enterprise-records.mjs'
import {requireStep} from './enterprise-v5.mjs'
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const idOk=x=>typeof x==='string'&&/^[a-f0-9-]{36}$/.test(x)
function policy(){
 const worker=process.env.TITAN_REMOTE_GPU_WORKER_ID,rate=Number(process.env.TITAN_REMOTE_GPU_CEILING_CENTS_PER_MINUTE),max=Number(process.env.TITAN_REMOTE_GPU_MAX_CENTS)
 if(process.env.TITAN_REMOTE_GPU_ENABLE!=='YES_APPROVED_SEPARATE_WORKER'||!idOk(worker)||!Number.isSafeInteger(rate)||rate<1||!Number.isSafeInteger(max)||max<rate||max>100000)return null
 return {worker,rate,max}
}
export function gpuStatus(){const p=policy();return {configured:!!p,dispatchAvailable:false,scope:'One-shot authorization for an explicitly assigned remote worker; no cloud launch, remote executor or pricing verification.'}}
export function gpuPropose(s,u,b){
 requireAccess(['manager','engineer'].includes(u.role),'engineering_role_required',403)
 const p=policy();requireAccess(p,'remote_gpu_disabled',409)
 requireAccess(b.confirm===true&&b.acceptPotentialCharges===true,'remote_gpu_explicit_consent',403)
 requireAccess(hash(b.configDigest)&&hash(b.datasetDigest)&&Number.isSafeInteger(b.minutes)&&b.minutes>=1&&b.minutes<=60&&Number.isSafeInteger(b.maxCostCents)&&b.maxCostCents>=p.rate*b.minutes&&b.maxCostCents<=p.max,'remote_gpu_budget')
 const worker=s.get("SELECT id FROM users WHERE tenant=? AND id=? AND active=1 AND role='engineer'",u.tenant,p.worker)
 requireAccess(worker,'remote_gpu_worker_unavailable',409)
 return s.tx(()=>{
  requireAccess(count(s,u.tenant,'gpu_permit')<100,'gpu_permit_quota',429)
  requireAccess(!list(s,u.tenant,'gpu_permit',100).some(r=>['pending','approved','claimed'].includes(r.data.state)&&r.data.expires>Date.now()),'gpu_permit_active',429)
  const id=randomUUID(),v={owner:u.id,worker:p.worker,rate:p.rate,minutes:b.minutes,maxCostCents:b.maxCostCents,configDigest:b.configDigest,datasetDigest:b.datasetDigest,state:'pending',expires:Date.now()+600000}
  put(s,u.tenant,'gpu_permit',id,v);s.audit(u.tenant,u.id,'gpu.requested',id);return {id,...v}
 })
}
function row(s,u,id){requireAccess(idOk(id),'permit_id');const r=read(s,u.tenant,'gpu_permit',id);requireAccess(r,'not_found',404);return r.data}
export function gpuDecide(s,u,token,b){
 requireAccess(u.role==='manager'&&b.confirm===true,'manager_confirmation_required',403);requireStep(s,u,token)
 return s.tx(()=>{const v=row(s,u,b.id);requireAccess(v.owner!==u.id,'independent_approval_required',403);requireAccess(v.state==='pending'&&v.expires>Date.now(),'gpu_permit_state',409)
 const p=policy();requireAccess(p&&p.worker===v.worker&&p.rate===v.rate&&v.maxCostCents<=p.max,'gpu_policy_changed',409)
 requireAccess(s.get('SELECT id FROM users WHERE tenant=? AND id=? AND active=1',u.tenant,v.owner),'gpu_owner_revoked',403)
 const next={...v,state:b.approve===true?'approved':'rejected',approver:u.id};put(s,u.tenant,'gpu_permit',b.id,next);s.audit(u.tenant,u.id,'gpu.'+next.state,b.id);return {id:b.id,...next}})
}
export function gpuClaim(s,u,b){
 requireAccess(u.role==='engineer'&&b.confirm===true,'worker_confirmation_required',403)
 return s.tx(()=>{
  const v=row(s,u,b.id),p=policy()
  requireAccess(v.worker===u.id,'worker_not_assigned',403)
  requireAccess(v.state==='approved'&&v.expires>Date.now(),'gpu_permit_state',409)
  requireAccess(p&&p.worker===u.id&&p.rate===v.rate&&v.maxCostCents<=p.max&&v.configDigest===b.configDigest&&v.datasetDigest===b.datasetDigest,'gpu_policy_or_artifact_mismatch',409)
  requireAccess(s.get("SELECT id FROM users WHERE tenant=? AND id=? AND role='manager' AND active=1",u.tenant,v.approver),'gpu_approver_revoked',403)
  for(const id of [v.owner,v.approver,u.id])requireAccess(s.get('SELECT id FROM users WHERE tenant=? AND id=? AND active=1',u.tenant,id),'gpu_principal_revoked',403)
  const next={...v,state:'claimed',claimedAt:Date.now(),runDeadline:Date.now()+v.minutes*60000};put(s,u.tenant,'gpu_permit',b.id,next);s.audit(u.tenant,u.id,'gpu.claimed',b.id);return {id:b.id,...next,dispatch:false}
 })
}
export function gpuList(s,u){return list(s,u.tenant,'gpu_permit',100).filter(r=>u.role==='manager'||r.data.owner===u.id||r.data.worker===u.id).map(r=>({id:r.id,...r.data}))}
