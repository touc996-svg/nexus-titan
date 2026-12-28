import {sha} from './store.mjs'
import {requireAccess} from './errors.mjs'
export const ready=s=>requireAccess(s.enterpriseV5,'enterprise_extension_not_installed',503)
const aad=(t,k,id)=>JSON.stringify(['enterprise:v1',t,k,id])
function decode(s,r){
 if(!r)return null
 const data=s.open(aad(r.tenant,r.kind,r.id),r.body_box)
 requireAccess(sha(data)===r.digest,'enterprise_record_integrity',409)
 return {id:r.id,created:r.created,updated:r.updated,data}
}
export function read(s,t,k,id){ready(s);return decode(s,s.get('SELECT * FROM enterprise_records WHERE tenant=? AND kind=? AND id=?',t,k,id))}
export function list(s,t,k,limit=200){ready(s);return s.all('SELECT * FROM enterprise_records WHERE tenant=? AND kind=? ORDER BY updated DESC,id LIMIT ?',t,k,limit).map(r=>decode(s,r))}
export function count(s,t,k){ready(s);return Number(s.get('SELECT count(*) n FROM enterprise_records WHERE tenant=? AND kind=?',t,k).n)}
// Caller owns the transaction when multiple records and audit entries must commit together.
export function put(s,t,k,id,data,now=Date.now()){
 ready(s);requireAccess(Buffer.byteLength(JSON.stringify(data))<=128000,'enterprise_record_size',413)
 s.run('INSERT INTO enterprise_records(tenant,kind,id,body_box,digest,created,updated) VALUES(?,?,?,?,?,?,?) ON CONFLICT(tenant,kind,id) DO UPDATE SET body_box=excluded.body_box,digest=excluded.digest,updated=excluded.updated',t,k,id,s.seal(aad(t,k,id),data),sha(data),now,now)
 return {id,data}
}
export function remove(s,t,k,id){ready(s);s.run('DELETE FROM enterprise_records WHERE tenant=? AND kind=? AND id=?',t,k,id)}

// Called only on a restored database before any worker is started.
export function quarantineRestoredEnterprise(s){
 if(!s.enterpriseV5)return {paused:0}
 let paused=0
 for(const {id:t} of s.all('SELECT id FROM tenants')){
  for(const r of list(s,t,'schedule',100))if(r.data.status==='active'){
   put(s,t,'schedule',r.id,{...r.data,status:'paused',lastError:'restored_snapshot_requires_review'});paused++
   s.audit(t,'offline-operator','schedule.restore_paused',r.id)
  }
  for(const r of list(s,t,'mlops_policy',50))if(r.data.state==='armed'){
   put(s,t,'mlops_policy',r.id,{...r.data,state:'paused',reason:'restored_snapshot_requires_review',samples:[],training:null});s.audit(t,'offline-operator','mlops.policy_restore_paused',r.id)
  }
  for(const r of list(s,t,'batch_job',100))if(['queued','running'].includes(r.data.state)){
   put(s,t,'batch_job',r.id,{...r.data,state:'paused',reason:'restored_snapshot_requires_review',updated:Date.now()})
   s.audit(t,'offline-operator','batch.restore_paused',r.id)
  }
  // Restoring an older snapshot must never resurrect a consequential approval or uncertain dispatch.
  for(const kind of ['mutation_approval','agent_delegation','gpu_permit'])for(const r of list(s,t,kind,100))if(['pending','dispatching','approved','claimed'].includes(r.data.state)){
   put(s,t,kind,r.id,{...r.data,state:'restore_quarantined'});paused++
   s.audit(t,'offline-operator',kind+'.restore_quarantined',r.id)
  }
  s.run("DELETE FROM enterprise_records WHERE tenant=? AND kind IN ('stepup','worker','passkey_challenge')",t)
 }
 return {paused}
}
