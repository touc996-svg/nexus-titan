// A small executable account compromise playbook. No global shutdown or network mutation.
import {randomUUID} from 'node:crypto'
import {requireAccess} from './errors.mjs'
import {read,put,list,count,remove} from './enterprise-records.mjs'
import {requireStep} from './enterprise-v5.mjs'
const idOk=x=>typeof x==='string'&&/^[a-f0-9-]{36}$/.test(x)
const manager=(s,u,token,b)=>{requireAccess(u.role==='manager'&&b.confirm===true,'manager_confirmation_required',403);requireStep(s,u,token)}
export function securityIncidents(s,u){requireAccess(u.role==='manager','manager_required',403);return list(s,u.tenant,'security_incident',100).map(r=>({id:r.id,...r.data}))}
export function openIncident(s,u,token,b){
 manager(s,u,token,b);requireAccess(idOk(b.userId)&&b.userId!==u.id&&['credential_exposure','suspicious_session','account_compromise'].includes(b.category),'security_incident_input')
 requireAccess(s.get('SELECT id FROM users WHERE tenant=? AND id=?',u.tenant,b.userId),'not_found',404)
 return s.tx(()=>{requireAccess(count(s,u.tenant,'security_incident')<100,'incident_quota',429)
 const id=randomUUID(),data={affectedUser:b.userId,category:b.category,openedBy:u.id,openedAt:Date.now(),state:'open'}
 put(s,u.tenant,'security_incident',id,data);s.audit(u.tenant,u.id,'security.incident_opened',id);return {id,...data}})
}
export function containIncident(s,u,token,b){
 manager(s,u,token,b);requireAccess(idOk(b.id),'incident_id')
 return s.tx(()=>{
  const r=read(s,u.tenant,'security_incident',b.id);requireAccess(r,'not_found',404);const v=r.data
  requireAccess(v.state==='open'&&v.affectedUser!==u.id,'security_incident_state',409)
  const id=v.affectedUser,t=u.tenant,at=Date.now()
  const target=s.get('SELECT id,active FROM users WHERE tenant=? AND id=?',t,id);requireAccess(target,'not_found',404)
  // Deactivate before future worker claims; revoke current sessions and associated step-up.
  const sessions=s.all('SELECT digest FROM sessions WHERE user_id=?',id)
  s.run('UPDATE users SET active=0 WHERE tenant=? AND id=?',t,id)
  s.run('DELETE FROM sessions WHERE user_id=?',id)
  for(const ss of sessions)remove(s,t,'stepup',ss.digest)
  const jobs=s.all("SELECT id,kind,model_id FROM jobs WHERE tenant=? AND owner=? AND status IN ('queued','running')",t,id)
  for(const j of jobs){s.run("UPDATE jobs SET status='cancelled',lease=NULL,error='security_containment',updated=? WHERE tenant=? AND id=?",at,t,j.id);if(j.kind==='train')s.run("UPDATE models SET status='cancelled' WHERE tenant=? AND id=? AND status IN ('queued','training')",t,j.model_id)}
  const agents=s.all("SELECT id FROM agent_runs WHERE tenant=? AND owner=? AND status IN ('queued','running')",t,id)
  for(const j of agents)s.run("UPDATE agent_runs SET status='cancelled',lease=NULL,error='security_containment',updated=? WHERE tenant=? AND id=?",at,t,j.id)
  let quarantined=0
  for(const kind of ['mutation_approval','agent_delegation','gpu_permit'])for(const item of list(s,t,kind,100))if([item.data.owner,item.data.requester,item.data.approver,item.data.worker].includes(id)&&['pending','approved','dispatching','claimed'].includes(item.data.state)){put(s,t,kind,item.id,{...item.data,state:'security_quarantined'});quarantined++}
  const data={...v,state:'contained',containedBy:u.id,containedAt:at,receipt:{accountDisabled:true,sessionsRevoked:sessions.length,jobsCancelled:jobs.length,agentRunsCancelled:agents.length,approvalsQuarantined:quarantined},scope:'Local account containment. Previously dispatched external actions may require independent investigation; no automated account reactivation.'}
  put(s,t,'security_incident',b.id,data);s.audit(t,u.id,'security.incident_contained',b.id);return {id:b.id,...data}
 })
}
export function verifyIncident(s,u,token,b){
 manager(s,u,token,b);requireAccess(idOk(b.id),'incident_id')
 return s.tx(()=>{const r=read(s,u.tenant,'security_incident',b.id);requireAccess(r,'not_found',404);const v=r.data;requireAccess(v.state==='contained','security_incident_state',409)
  const user=s.get('SELECT active FROM users WHERE tenant=? AND id=?',u.tenant,v.affectedUser),n=s.get('SELECT count(*) n FROM sessions WHERE user_id=?',v.affectedUser),audit=s.verifyAudit(u.tenant)
  requireAccess(user?.active===0&&Number(n.n)===0&&audit.invalid===0,'containment_verification_failed',409)
  const result={...v,state:'verified_contained',verifiedAt:Date.now(),verifiedBy:u.id,verification:{active:false,sessions:0,auditInvalid:audit.invalid}}
  put(s,u.tenant,'security_incident',b.id,result);s.audit(u.tenant,u.id,'security.incident_verified',b.id);return {id:b.id,...result}
 })
}
