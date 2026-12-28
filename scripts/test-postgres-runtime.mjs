// Real PostgreSQL integration. Fresh synthetic isolated cluster only. No cloud or existing database.
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {mkdtempSync,mkdirSync,rmSync,existsSync,readFileSync} from 'node:fs'
import {sealPgBackup,openPgBackup,completedCatalogPipe} from '../src/pg-backup-codec.mjs'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {openStore,createUser} from '../src/store.mjs'
import {enqueueTraining,transitionModel,workOnce} from '../src/runtime.mjs'
import {workAgentOnce} from '../src/agents.mjs'
import {fixture} from '../src/fixture.mjs'
import {ingest} from '../src/knowledge.mjs'
import {exportPg} from './pg-export.mjs'
import {openPostgresStore} from '../src/postgres-store.mjs'
import {enrollAdmin,totp} from '../src/mfa.mjs'
import {rotateDataKeys} from '../src/rotate-data-keys.mjs'
import {tickSchedules} from '../src/enterprise-v5.mjs'
import {tickBatch} from '../src/priority-operations.mjs'
import {put,read,quarantineRestoredEnterprise} from '../src/enterprise-records.mjs'
import {titanServer} from '../src/server.mjs'
if(process.env.TITAN_PG_TEST_CONFIRM!=='YES_DISPOSABLE_DATABASE')throw Error('Explicit authorization for an isolated synthetic local PostgreSQL cluster required.')
try{await import('pg')}catch{throw Error('PostgreSQL driver missing: npm install --include=optional; confirm npm ls pg')}
process.env.NODE_ENV='test';process.env.TITAN_REQUIRE_MFA='0'
const dir=mkdtempSync('/tmp/titan-pg-runtime-'),socket=join(dir,'s'),data=join(dir,'data'),db='titan_runtime_test',port=55433,admin='titan_test_admin'
mkdirSync(socket,{mode:0o700})
const env={...process.env}
for(const k of Object.keys(env))if(/^PG[A-Z]/.test(k))delete env[k]
const bin=process.env.TITAN_PG_BIN||''
function run(command,args,{input,quiet=false}={}){
 const r=spawnSync(bin?join(bin,command):command,args,{input,encoding:'utf8',timeout:90000,maxBuffer:4_000_000,env})
 if((r.error&&!completedCatalogPipe(command,args,r))||r.status!==0)throw Error(command+' failed: '+String(r.stderr||r.error||'unknown').slice(-1800))
 if(!quiet&&r.stdout.trim())console.log(r.stdout.trim())
 return r.stdout
}
const args=(database=db,user=admin)=>['-X','-v','ON_ERROR_STOP=1','-h',socket,'-p',String(port),'-U',user,'-d',database]
const sql=(text,database=db)=>run('psql',[...args(database),'-c',text],{quiet:true})
const base={host:socket,port,database:db}
const alpha={...base,user:'titan_runtime_alpha',tenant:'alpha'},beta={...base,user:'titan_runtime_beta',tenant:'beta'}
const key=randomBytes(32).toString('hex'),password=randomBytes(16).toString('hex')
let started=false,source,s,w,other,server,restored
try{
 // Seed real SQLite rows, encrypted model artifact and tenant-scoped knowledge.
 source=openStore(join(dir,'synthetic.sqlite'),key)
 const aid=createUser(source,{tenant:'alpha',username:'manager',password}),bid=createUser(source,{tenant:'beta',username:'manager',password})
 const u={id:aid,tenant:'alpha',role:'manager'},v={id:bid,tenant:'beta',role:'manager'}
 const existing=enqueueTraining(source,u,{name:'SQLite original model',input:fixture()})
 assert.ok(await workOnce(source));transitionModel(source,u,existing.modelId,'review');transitionModel(source,u,existing.modelId,'publish')
 const doc=ingest(source,u,{title:'Maintenance manual',text:'The engine requires a preventive inspection.',source:'synthetic test',license:'CC0',authorized:true})
 const foreign=ingest(source,v,{title:'Private other tenant',text:'Isolated synthetic data.',source:'synthetic test',license:'CC0',authorized:true})
 source.close();source=null
 const exported=exportPg(join(dir,'synthetic.sqlite'),join(dir,'staging.sql'))
 console.log('SQLite export: '+JSON.stringify(exported))
 run('initdb',['-D',data,'-U',admin,'--locale=C','--encoding=UTF8','--auth-local=trust','--auth-host=scram-sha-256'],{quiet:true})
 run('pg_ctl',['-D',data,'-l',join(dir,'server.log'),'-o',"-k "+socket+" -p "+port+" -c listen_addresses='' -c unix_socket_permissions=0700",'-w','start'],{quiet:true});started=true
 run('createdb',['-h',socket,'-p',String(port),'-U',admin,db],{quiet:true})
 run('psql',[...args(),'-f','postgres/schema-v5.sql'],{quiet:true})
 run('psql',[...args(),'-f','postgres/runtime-v5.sql'],{quiet:true})
 run('psql',[...args(),'-f','postgres/enterprise-v5.sql'],{quiet:true})
 run('psql',[...args(),'-f',join(dir,'staging.sql')],{quiet:true})
 sql("CREATE ROLE titan_runtime_alpha LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS; CREATE ROLE titan_runtime_beta LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS; GRANT titan_tenant_access_no_login TO titan_runtime_alpha,titan_runtime_beta; INSERT INTO titan.tenant_role_map VALUES ('titan_runtime_alpha','alpha'),('titan_runtime_beta','beta');")
 console.log('PostgreSQL staging import completed with SQL row-count assertions.')
 assert.throws(()=>openPostgresStore(alpha,randomBytes(32).toString('hex')),/wrong_key/)
 assert.throws(()=>openPostgresStore({...alpha,tenant:'beta'},key),/postgres_role_scope_rejected/)
 assert.throws(()=>openPostgresStore({...alpha,user:admin},key),/postgres_role_scope_rejected|postgres_initialization_failed/)
 s=openPostgresStore(alpha,key);w=openPostgresStore(alpha,key);other=openPostgresStore(beta,key)
 assert.equal(s.enterpriseV5,true);assert.equal(other.enterpriseV5,true)
 s.tx(()=>put(s,'alpha','fixture','pg-extension',{marker:'synthetic'}))
 assert.equal(read(s,'alpha','fixture','pg-extension').data.marker,'synthetic')
 assert.equal(other.get("SELECT id FROM enterprise_records WHERE id='pg-extension'"),undefined)
 assert.throws(()=>put(other,'alpha','fixture','foreign',{marker:'denied'}),/postgres_sql_/)
 assert.deepEqual(s.all('SELECT id FROM tenants').map(r=>r.id),['alpha'])
 assert.deepEqual(other.all('SELECT id FROM tenants').map(r=>r.id),['beta'])
 assert.equal(s.get('SELECT id FROM knowledge_documents WHERE id=?',foreign.id),undefined)
 assert.throws(()=>s.run('INSERT INTO knowledge_links VALUES(?,?,?,?)','beta',foreign.id,foreign.id,'denied'),/postgres_sql_/)
 assert.throws(()=>s.run('DELETE FROM audit WHERE tenant=?','alpha'),/postgres_sql_/)
 assert.throws(()=>s.get('SELECT value FROM store_meta WHERE key=?','encryption_sentinel'),/postgres_sql_/)
 assert.throws(()=>s.tx(()=>{s.run('UPDATE users SET active=0 WHERE tenant=?','alpha');throw Error('rollback probe')}),/rollback probe/)
 assert.equal(s.get('SELECT active FROM users WHERE id=?',aid).active,1)
 console.log('Actual RLS read/write isolation, metadata and audit denial, rollback, key and role guards passed.')
 server=titanServer(s);server.listen(0,'127.0.0.1');await once(server,'listening')
 const url='http://127.0.0.1:'+server.address().port
 const req=async(path,body,token,expected=200)=>{const r=await fetch(url+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const result=await r.json();assert.equal(r.status,expected,JSON.stringify(result));return result}
 assert.equal((await req('/health')).database,'postgresql')
 await req('/api/login',{tenant:'beta',username:'manager',password},undefined,401)
 const token=(await req('/api/login',{tenant:'alpha',username:'manager',password})).token
 assert.equal((await req('/api/models/'+existing.modelId+'/predict',{features:[1,.1]},token)).class,1)
 assert.equal((await req('/api/knowledge/documents/'+doc.id,undefined,token)).id,doc.id)
 await req('/api/knowledge/documents/'+foreign.id,undefined,token,404)
 const q=await req('/api/models',{name:'PostgreSQL-trained model',input:fixture()},token,202)
 assert.ok(await workOnce(w));assert.equal((await req('/api/jobs/'+q.jobId,undefined,token)).status,'completed')
 await req('/api/models/'+q.modelId+'/review',{},token);await req('/api/models/'+q.modelId+'/publish',{},token)
 const outcome=await req('/api/models/'+q.modelId+'/predict',{features:[1,.1]},token);assert.equal(outcome.class,1)
 const mission=await req('/api/models/'+q.modelId+'/mission',{requestId:randomUUID(),features:[1,.1]},token,202)
 assert.ok(await workOnce(w));const result=await req('/api/jobs/'+mission.jobId,undefined,token);assert.equal(result.status,'completed');assert.equal(result.steps.length,3)
 await req('/api/reviews/'+result.review.id+'/approve',{},token)
 const def=await req('/api/agents',{name:'Postgres workflow',config:{nodes:[{id:'final',tool:'synthesis',args:{},dependsOn:[]}],toolGrants:['synthesis'],maxCalls:1,timeoutMs:20000}},token,201)
 await req('/api/agents/'+def.id+'/publish',{},token)
 const ar=await req('/api/agents/'+def.id+'/run',{requestId:randomUUID(),input:{}},token,202);assert.ok(await workAgentOnce(w));assert.equal((await req('/api/agent-runs/'+ar.id,undefined,token)).status,'completed')
 assert.equal((await req('/api/v5/operations',undefined,token)).backend,'postgresql')
 assert.equal((await req('/api/v5/catalog',undefined,token)).deployments.length,0)
 // Exercise the new queue on the actual tenant-scoped PostgreSQL runtime.
 const digest=s.get('SELECT digest FROM models WHERE tenant=? AND id=?','alpha',q.modelId).digest
 const batchRequest={requestId:randomUUID(),modelId:q.modelId,expectedDigest:digest,inputs:[[2.2,.1],[-2.2,.1]],confirm:true}
 const batch=await req('/api/v5/batch/create',batchRequest,token,202)
 assert.equal(batch.state,'queued')
 assert.equal(other.get("SELECT id FROM enterprise_records WHERE id=? AND kind='batch_job'",batch.id),undefined)
 assert.equal(tickBatch(w),1);assert.equal(tickBatch(s),1)
 const batchDone=await req('/api/v5/batch?id='+batch.id,undefined,token)
 assert.equal(batchDone.state,'completed');assert.deepEqual(batchDone.results.map(x=>x.result.class),[1,0])
 assert.ok((await req('/api/v5/storage',undefined,token)).encodedBytes>0)
 assert.equal((await req('/api/v5/scope',undefined,token)).priority,350)
 console.log('PASS: PostgreSQL durable batch inference with separate connections, RLS isolation, ciphertext metric and priority registry.')

 const overview=await req('/api/overview',undefined,token);assert.equal(overview.health.backend,'postgresql');assert.equal(typeof overview.inference.avgLatencyMs,'number')
 assert.equal((await req('/api/audit/verify',undefined,token)).invalid,0)
 await req('/api/logout',{},token)
 const secret='JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',step=Math.floor(Date.now()/30000)
 enrollAdmin(s,'alpha','manager',secret,totp(secret,step-2),(step-2)*30000)
 const newToken=(await req('/api/login',{tenant:'alpha',username:'manager',password,totp:totp(secret,step-1)})).token
 await req('/api/v5/stepup',{password,totp:totp(secret,Math.floor(Date.now()/30000))},newToken)
 const ev=await req('/api/v5/evaluate',{championId:existing.modelId,challengerId:q.modelId,confirm:true,authorized:true,source:'Independent synthetic sign boundary',license:'CC0 synthetic',rows:Array.from({length:12},(_,i)=>({x:[(i%2?1:-1)*(2.1+i*.031),.17],y:i%2}))},newToken,201)
 const deployment=await req('/api/v5/propose',{name:'PG deployment',evaluationId:ev.id,canaryPercent:100,shadow:true,confirm:true},newToken,201)
 await req('/api/v5/decide',{id:deployment.id,decision:'approve',confirm:true},newToken)
 const pred=await req('/api/v5/predict',{id:deployment.deploymentId,requestId:randomUUID(),features:[2.2,.1]},newToken)
 assert.equal(pred.modelId,q.modelId);assert.equal(pred.result.class,1);assert.equal(pred.shadow.modelId,existing.modelId)
 await req('/api/v5/feedback',{requestId:pred.id,label:1,confirm:true},newToken,201)
 assert.equal((await req('/api/v5/monitor?id='+deployment.deploymentId,undefined,newToken)).feedbackAccuracy,1)
 const schedule=await req('/api/v5/schedule',{definitionId:def.id,input:{},intervalMinutes:1,maxRuns:2,confirm:true},newToken,201)
 assert.equal(tickSchedules(w),1);assert.ok(await workAgentOnce(w));assert.equal(read(s,'alpha','schedule',schedule.id).data.runs,1)
 await req('/api/logout',{},newToken)
 await new Promise(resolve=>server.close(resolve));server=null
 s.close();s=null;w.close();w=null;other.close();other=null
 s=openPostgresStore(alpha,key)
 const before=s.get('SELECT result_box,digest FROM models WHERE id=?',q.modelId)
 const rotation=rotateDataKeys(s,'pg-fixture-epoch',{postgresOffline:true});assert.ok(rotation.changed>0);s.close();s=null
 s=openPostgresStore(alpha,key);assert.equal(s.encryptionEpoch,'pg-fixture-epoch')
 const after=s.get('SELECT result_box,digest FROM models WHERE id=?',q.modelId)
 assert.notEqual(after.result_box,before.result_box);assert.equal(after.digest,before.digest);assert.match(after.result_box,/^v2\.pg-fixture-epoch\./)
 assert.equal(s.verifyAudit('alpha').invalid,0)
 other=openPostgresStore(beta,key);assert.equal(other.encryptionEpoch,null);assert.equal(other.get('SELECT id FROM models WHERE id=?',q.modelId),undefined)
 s.close();s=null;other.close();other=null
 console.log('PASS: offline tenant data-key rotation, persistent epoch and cross-tenant separation.')
 console.log('HTTP login, imported model inference, new actual training, publication, agent/mission persistence, approval and audit verified on PostgreSQL.')
 run('pg_dump',['-Fc','-h',socket,'-p',String(port),'-U',admin,'-f',join(dir,'snapshot.dump'),db],{quiet:true})
 const restoredDb='titan_runtime_restore'
 run('createdb',['-h',socket,'-p',String(port),'-U',admin,restoredDb],{quiet:true})
 const backupKey=randomBytes(32).toString('hex')
 const archive=sealPgBackup(readFileSync(join(dir,'snapshot.dump')),{tenant:'alpha',titanKey:key},backupKey)
 const opened=openPgBackup(archive,backupKey)
 const altered=Buffer.from(archive);altered[altered.length-1]^=1
 assert.throws(()=>openPgBackup(altered,backupKey),/authentication failed/)
 const catalogue=run('pg_restore',['--list'],{input:opened.dump,quiet:true})
 assert.match(catalogue,/TABLE DATA titan models/)
 run('pg_restore',['--exit-on-error','--single-transaction','-h',socket,'-p',String(port),'-U',admin,'-d',restoredDb],{input:opened.dump,quiet:true})
 // Recovery of a database snapshot intentionally revokes session and recovery tokens.
 sql('DELETE FROM titan.sessions; DELETE FROM titan.password_recovery;',restoredDb)
 restored=openPostgresStore({...alpha,database:restoredDb},key)
 assert.equal(read(restored,'alpha','fixture','pg-extension').data.marker,'synthetic')
 assert.equal(restored.tx(()=>quarantineRestoredEnterprise(restored)).paused,1)
 assert.equal(read(restored,'alpha','schedule',schedule.id).data.status,'paused')
 assert.equal(read(restored,'alpha','prediction',pred.id).data.result.class,1)
 assert.equal(restored.get('SELECT status FROM models WHERE id=?',q.modelId).status,'published')
 assert.equal(restored.get('SELECT status FROM agent_runs WHERE id=?',ar.id).status,'completed')
 assert.equal(restored.verifyAudit('alpha').invalid,0);assert.equal(restored.all('SELECT id FROM tenants').length,1)
 console.log('PASS: real PostgreSQL runtime, synthetic migration, tenant RLS, model/agent lifecycle, encrypted dump authentication and pg_restore.')
}finally{
 if(server?.listening)await new Promise(resolve=>server.close(resolve))
 for(const store of [source,s,w,other,restored])try{store?.close()}catch{}
 if(started)try{run('pg_ctl',['-D',data,'-m','fast','-w','stop'],{quiet:true})}catch(e){console.error('Temporary cluster stop failed; preserved at '+dir);throw e}
 if(!started&&existsSync(join(data,'postmaster.pid'))){console.error('Temporary cluster may be running; preserved at '+dir)}
 else rmSync(dir,{recursive:true,force:true})
}
