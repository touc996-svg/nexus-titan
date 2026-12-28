// Offline operator-only migration. Root key and historical audit HMAC stay unchanged.
import {sha} from './store-crypto.mjs'
import {requireAccess} from './errors.mjs'
export const fields=[
 ['models','input_box',['tenant','id'],r=>r.tenant+':'+r.id+':model-input'],
 ['models','result_box',['tenant','id'],r=>r.tenant+':'+r.id+':model-result'],
 ['jobs','input_box',['tenant','id'],r=>r.tenant+':'+r.id+':job-input'],
 ['jobs','result_box',['tenant','id'],r=>r.tenant+':'+r.id+':job-result'],
 ['steps','result_box',['job_id','name'],r=>r.tenant+':'+r.job_id+':'+r.name,'SELECT steps.*,jobs.tenant FROM steps JOIN jobs ON jobs.id=steps.job_id'],
 ['model_checkpoints','state_box',['tenant','model_id'],r=>r.tenant+':'+r.model_id+':checkpoint'],
 ['dataset_versions','data_box',['tenant','id'],r=>r.tenant+':'+r.id+':dataset'],
 ['knowledge_documents','content_box',['tenant','id'],r=>r.tenant+':'+r.id+':knowledge'],
 ['consent_memory','value_box',['tenant','id'],r=>r.tenant+':'+r.id+':knowledge'],
 ['twin_states','state_box',['tenant','revision'],r=>r.tenant+':twin:'+r.revision],
 ['twin_proposals','proposal_box',['tenant','id'],r=>r.tenant+':twin:'+r.id],
 ['admin_mfa','secret_box',['user_id'],r=>r.tenant+':'+r.user_id+':mfa','SELECT admin_mfa.*,users.tenant FROM admin_mfa JOIN users ON users.id=admin_mfa.user_id'],
 ['semantic_indexes','artifact_box',['tenant','id'],r=>r.tenant+':'+r.id+':semantic'],
 ['agent_definitions','config_box',['tenant','id'],r=>r.tenant+':'+r.id+':agent:definition'],
 ['agent_runs','input_box',['tenant','id'],r=>r.tenant+':'+r.id+':agent:input'],
 ['agent_runs','result_box',['tenant','id'],r=>r.tenant+':'+r.id+':agent:report'],
 ['agent_run_steps','result_box',['tenant','run_id','node_id'],r=>r.tenant+':'+r.run_id+':agent:step:'+r.node_id],
 ['enterprise_records','body_box',['tenant','kind','id'],r=>JSON.stringify(['enterprise:v1',r.tenant,r.kind,r.id])]
]
export function rotateDataKeys(s,epoch,{postgresOffline=false}={}){
 requireAccess((s.db||postgresOffline&&s.backend==='postgresql')&&s.enterpriseV5,'offline_rotation_required',409)
 requireAccess(typeof epoch==='string'&&/^[a-zA-Z0-9_-]{1,32}$/.test(epoch),'invalid_data_key_epoch')
 return s.tx(()=>{
  requireAccess(!s.get("SELECT id FROM jobs WHERE status IN ('queued','running') LIMIT 1")&&!s.get("SELECT id FROM agent_runs WHERE status IN ('queued','running') LIMIT 1"),'drain_jobs_before_rotation',409)
  let changed=0;const details={}
  for(const [table,column,keys,aad,query] of fields){
   const rows=s.all(query||'SELECT * FROM '+table);let n=0
   for(const row of rows){
    if(row[column]===null)continue
    const context=aad(row),value=s.open(context,row[column])
    if(row[column].startsWith('v2.'+epoch+'.'))continue
    const box=s.sealWithEpoch(context,value,epoch)
    requireAccess(JSON.stringify(s.open(context,box))===JSON.stringify(value),'rotation_replay_failed',409)
    requireAccess(s.run('UPDATE '+table+' SET '+column+'=? WHERE '+keys.map(k=>k+'=?').join(' AND '),box,...keys.map(k=>row[k])).changes===1,'rotation_update_failed',409)
    changed++;n++
   }
   details[table+'.'+column]=n
  }
  if(s.backend==='postgresql'){
   const value={epoch},aad=JSON.stringify(['enterprise:v1',s.tenant,'key_epoch','current']),now=Date.now()
   s.run("INSERT INTO enterprise_records(tenant,kind,id,body_box,digest,created,updated) VALUES(?,'key_epoch','current',?,?,?,?) ON CONFLICT(tenant,kind,id) DO UPDATE SET body_box=excluded.body_box,digest=excluded.digest,updated=excluded.updated",s.tenant,s.sealWithEpoch(aad,value,epoch),sha(value),now,now)
  }else s.run("INSERT INTO store_meta(key,value) VALUES('data_key_epoch',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",epoch)
  for(const t of s.all('SELECT id FROM tenants')){requireAccess(s.verifyAudit(t.id).invalid===0,'audit_integrity',409);s.audit(t.id,'offline-operator','data_key_epoch.rotated',epoch)}
  return {epoch,changed,details,scope:(s.backend==='postgresql'?'Tenant PostgreSQL':'SQLite')+' encrypted field migration using HKDF-derived versioned data subkeys; root key, sentinel and historical audit HMAC unchanged. Not master-key rotation.'}
 })
}
