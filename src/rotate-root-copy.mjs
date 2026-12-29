// Copy-only offline root rotation. The old database is never rewritten.
import {openHardenedSQLite} from './sqlite-hardening.mjs'
import {existsSync,rmSync} from 'node:fs'
import {openStore} from './store.mjs'
import {storePrimitives,sentinelHistory,sha} from './store-crypto.mjs'
import {backupStore} from './backup.mjs'
import {fields} from './rotate-data-keys.mjs'
import {quarantineRestoredEnterprise} from './enterprise-records.mjs'
import {requireAccess} from './errors.mjs'
export function rotateRootCopy(source,destination,oldKey,newKey){
 requireAccess(/^[a-f0-9]{64}$/i.test(oldKey)&&/^[a-f0-9]{64}$/i.test(newKey)&&oldKey.toLowerCase()!==newKey.toLowerCase(),'distinct_root_keys_required')
 requireAccess(existsSync(source)&&!['','-wal','-shm'].some(x=>existsSync(destination+x)),'new_destination_required')
 oldKey=oldKey.toLowerCase();newKey=newKey.toLowerCase()
 let s,copy,created=false,changed=0
 try{
  s=openHardenedSQLite(source,{readOnly:true})
  requireAccess(s.prepare('PRAGMA user_version').get().user_version===5,'source_schema_required',409)
  backupStore({db:s},destination);created=true;s.close();s=null
  copy=openStore(destination,oldKey)
  requireAccess(!copy.get("SELECT id FROM jobs WHERE status IN ('queued','running') LIMIT 1")&&!copy.get("SELECT id FROM agent_runs WHERE status IN ('queued','running') LIMIT 1"),'drain_jobs_before_rotation',409)
  const old=sentinelHistory(copy,copy.get("SELECT value FROM store_meta WHERE key='encryption_sentinel'").value)
  const history={legacyAuditKey:old?.legacyAuditKey??oldKey,auditKeys:old?{...old.auditKeys,[sha(oldKey).slice(0,24)]:oldKey}:{}}
  requireAccess(Object.keys(history.auditKeys).length<=8,'audit_history_limit',409)
  requireAccess(![history.legacyAuditKey,...Object.values(history.auditKeys)].includes(newKey),'historical_root_reuse_denied',409)
  const primitives=storePrimitives(newKey,copy,'SQLite',null,history)
  copy.tx(()=>{
   for(const t of copy.all('SELECT id FROM tenants'))requireAccess(copy.verifyAudit(t.id).invalid===0,'audit_integrity',409)
   // Revoke sessions and quarantine recurring/automatic work in the new copy only.
   copy.run('DELETE FROM sessions');copy.run('DELETE FROM password_recovery');quarantineRestoredEnterprise(copy)
   for(const [table,column,keys,aad,query] of fields){
    for(const row of copy.all(query||'SELECT * FROM '+table)){
     if(row[column]===null)continue
     const value=copy.open(aad(row),row[column]),box=primitives.sealWithEpoch(aad(row),value,null)
     requireAccess(JSON.stringify(primitives.open(aad(row),box))===JSON.stringify(value),'rotation_replay_failed',409)
     requireAccess(copy.run('UPDATE '+table+' SET '+column+'=? WHERE '+keys.map(k=>k+'=?').join(' AND '),box,...keys.map(k=>row[k])).changes===1,'rotation_update_failed',409);changed++
    }
   }
   const sentinel=primitives.sealWithEpoch('titan:key-check:v1',{marker:'TITAN',version:2,...history},null)
   copy.run("UPDATE store_meta SET value=? WHERE key='encryption_sentinel'",sentinel)
   copy.run("DELETE FROM store_meta WHERE key='data_key_epoch'")
   for(const t of copy.all('SELECT id FROM tenants')){requireAccess(primitives.verifyAudit(t.id).invalid===0,'audit_integrity',409);primitives.audit(t.id,'offline-operator','security.root_rotated','copy')}
  })
  copy.close();copy=null
  copy=openStore(destination,newKey)
  for(const t of copy.all('SELECT id FROM tenants'))requireAccess(copy.verifyAudit(t.id).invalid===0,'audit_integrity',409)
  return {changed,sourcePreserved:true,sessionsRevoked:true,restoredAutomationPaused:true,scope:'New SQLite copy under distinct data root; new receipts signed with new root, historical receipt keys retained encrypted. Prior backups and old root remain sensitive. No live cutover.'}
 }catch(e){copy?.close();copy=null;if(created)for(const suffix of ['','-wal','-shm'])rmSync(destination+suffix,{force:true});throw e}
 finally{s?.close();copy?.close()}
}
