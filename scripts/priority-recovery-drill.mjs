import {randomBytes} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {performance} from 'node:perf_hooks'
import {openStore,createUser} from '../src/store.mjs'
import {enqueueTraining,workOnce,transitionModel} from '../src/runtime.mjs'
import {backupStore,restoreStore} from '../src/backup.mjs'
import {fixture} from '../src/fixture.mjs'
import {titanServer} from '../src/server.mjs'
import {requireAccess} from '../src/errors.mjs'
export async function recoveryDrill(targetMs){
 requireAccess(Number.isInteger(targetMs)&&targetMs>=1&&targetMs<=60000,'invalid_recovery_target')
 const dir=mkdtempSync(join(tmpdir(),'titan-priority-drill-')),key=randomBytes(32).toString('hex'),password=randomBytes(16).toString('hex')
 let s,restored,server
 try{
  s=openStore(join(dir,'source.sqlite'),key);const id=createUser(s,{tenant:'drill',username:'manager',password,role:'manager'}),u={tenant:'drill',id,role:'manager'}
  const q=enqueueTraining(s,u,{name:'Synthetic recovery model',input:fixture()});await workOnce(s);transitionModel(s,u,q.modelId,'review');transitionModel(s,u,q.modelId,'publish')
  const file=join(dir,'snapshot.sqlite'),destination=join(dir,'restored.sqlite'),snapshotAt=Date.now(),snapshot=backupStore(s,file)
  // This record was committed after the snapshot and must not be present after restore.
  const later=createUser(s,{tenant:'drill',username:'after_snapshot',password,role:'engineer'})
  let tamperDenied=false;try{restoreStore(file,destination,key,'0'.repeat(64))}catch(e){if(e.message!=='backup_digest_mismatch')throw e;tamperDenied=true}
  const started=performance.now(),restore=restoreStore(file,destination,key,snapshot.sha256);restored=openStore(destination,key)
  const restoredSnapshot=restored.get('SELECT status FROM models WHERE id=?',q.modelId)?.status==='published',postSnapshotAbsent=!restored.get('SELECT id FROM users WHERE id=?',later)
  server=titanServer(restored);server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port
  const health=await fetch(base+'/health'),login=await fetch(base+'/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({tenant:'drill',username:'manager',password})}),session=await login.json()
  requireAccess(health.ok&&login.ok,'recovered_service_unready',503)
  const prediction=await fetch(base+'/api/models/'+q.modelId+'/predict',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+session.token},body:JSON.stringify({features:[2,.1]})}),output=await prediction.json()
  const measuredRtoMs=performance.now()-started,audit=restored.verifyAudit('drill')
  requireAccess(tamperDenied&&restore.integrity==='ok'&&restoredSnapshot&&postSnapshotAbsent&&prediction.ok&&output.class===1&&audit.invalid===0,'recovery_drill_failed',409)
  return {snapshot:{sha256:snapshot.sha256,schema:snapshot.schema,bytes:snapshot.bytes},restore:{integrity:restore.integrity,tamperDenied,postSnapshotAbsent,restoredPublishedModel:restoredSnapshot},service:{health:health.status,login:login.status,inference:prediction.status,classification:output.class,auditInvalid:audit.invalid},timing:{targetMs,measuredRtoMs,metTarget:measuredRtoMs<=targetMs,snapshotAgeAtEndMs:Date.now()-snapshotAt},scope:'Isolated synthetic SQLite snapshot to working authenticated HTTP inference. No production RPO/RTO, PostgreSQL failover or actual outage certification.'}
 }finally{if(server){server.closeAllConnections();await new Promise(r=>server.close(r))}restored?.close();s?.close();rmSync(dir,{recursive:true,force:true})}
}
if(process.argv[1]&&new URL(import.meta.url).pathname===process.argv[1]){
 requireAccess(process.env.TITAN_SYNTHETIC_DRILL_CONFIRM==='YES_DISPOSABLE_SQLITE','drill_confirmation_required',403)
 const result=await recoveryDrill(Number(process.argv[2]||5000));console.log(JSON.stringify(result,null,2));if(!result.timing.metTarget)process.exitCode=1
}
