import {neonRuntimeClientConfig,neonBoundClient,configureNeonSession} from './neon-staging-config.mjs'
import {workerData} from 'node:worker_threads'
import {pgRow,pgQuery} from './pg-sql.mjs'
const {port,config}=workerData
let pool,client,transaction=false,poisoned=false,initStage='driver'
const tables=['tenants','users','sessions','models','jobs','steps','review_tasks','audit','model_checkpoints','dataset_versions','inference_events','knowledge_documents','knowledge_links','consent_memory','twin_states','twin_proposals','admin_mfa','password_recovery','semantic_indexes','agent_definitions','agent_runs','agent_run_steps']
async function initialize(){
 const pg=await import('pg')
 const {Pool,types}=pg.default
 types.setTypeParser(20,x=>{const n=Number(x);if(!Number.isSafeInteger(n))throw Error('database_integer_out_of_range');return n})
 initStage='connect'
 if(config.neonStaging===true){
  const Client=neonBoundClient(pg.default.Client)
  client=new Client(neonRuntimeClientConfig(config))
  client.on('error',()=>{poisoned=true})
  await client.connect()
  initStage='session'
  await configureNeonSession(client)
 }else{
  pool=new Pool({host:config.host,port:config.port,database:config.database,user:config.user,password:config.password||undefined,ssl:config.remoteTLS===true?{ca:config.ca,rejectUnauthorized:true,servername:config.host}:false,max:1,connectionTimeoutMillis:4000,statement_timeout:5000,query_timeout:6000,application_name:'nexus-titan-tenant',options:'-c search_path=titan,pg_catalog -c lock_timeout=4000 -c idle_in_transaction_session_timeout=10000'})
  pool.on('error',()=>{poisoned=true})
  client=await pool.connect();client.on('error',()=>{poisoned=true})
  if(config.remoteTLS===true){const tls=(await client.query('SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()')).rows[0];if(tls?.ssl!==true)throw Error('postgres_tls_required')}
 }
 initStage='role'
 const role=(await client.query(`SELECT current_user AS current_role,session_user AS login_role,titan.current_tenant() AS tenant,r.rolsuper,r.rolbypassrls,r.rolcreatedb,r.rolcreaterole,r.rolreplication
 FROM pg_roles r WHERE r.rolname=session_user`)).rows[0]
 if(!role||role.tenant!==config.tenant||role.current_role!==config.user||role.login_role!==config.user||role.rolsuper||role.rolbypassrls||role.rolcreatedb||role.rolcreaterole||role.rolreplication)throw Error('postgres_role_scope_rejected')
 initStage='memberships'
 const memberships=(await client.query("SELECT rolname FROM pg_roles WHERE rolname<>session_user AND pg_has_role(session_user,oid,'MEMBER')")).rows
 if(memberships.some(r=>r.rolname!=='titan_tenant_access_no_login')||!memberships.some(r=>r.rolname==='titan_tenant_access_no_login'))throw Error('postgres_role_membership_rejected')
 initStage='owner'
 const owner=(await client.query("SELECT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_roles r ON r.oid=c.relowner WHERE n.nspname='titan' AND pg_has_role(session_user,r.oid,'MEMBER')) OR EXISTS(SELECT 1 FROM pg_namespace n JOIN pg_roles r ON r.oid=n.nspowner WHERE n.nspname='titan' AND pg_has_role(session_user,r.oid,'MEMBER')) OR has_schema_privilege(session_user,'titan','CREATE') AS privileged")).rows[0]
 if(owner.privileged)throw Error('postgres_owner_rejected')
 initStage='metadata'
 const hidden=(await client.query("SELECT has_table_privilege(session_user,'titan.store_meta','SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege(session_user,'titan.tenant_role_map','SELECT,INSERT,UPDATE,DELETE') AS elevated")).rows[0]
 if(hidden.elevated)throw Error('postgres_metadata_access_rejected')
 initStage='audit'
 const auditGrants=(await client.query("SELECT has_table_privilege(session_user,'titan.audit','UPDATE,DELETE,TRUNCATE') AS elevated")).rows[0]
 if(auditGrants.elevated)throw Error('postgres_audit_privileges_rejected')
 initStage='rls'
 const scoped=(await client.query("SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='titan' AND c.relname=ANY($1)",[tables])).rows
 if(scoped.length!==tables.length||scoped.some(r=>!r.relrowsecurity||!r.relforcerowsecurity))throw Error('postgres_rls_required')
 initStage='enterprise'
 const extension=(await client.query("SELECT c.relrowsecurity,c.relforcerowsecurity,has_table_privilege(session_user,c.oid,'TRUNCATE') AS truncatable FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='titan' AND c.relname='enterprise_records'")).rows[0]
 if(extension&&(!extension.relrowsecurity||!extension.relforcerowsecurity||extension.truncatable))throw Error('postgres_enterprise_rls_required')
 if(extension){
  const policies=(await client.query("SELECT policyname,permissive,cmd,qual,with_check FROM pg_policies WHERE schemaname='titan' AND tablename='enterprise_records'")).rows
  const normal=x=>String(x).replace(/[()\s]/g,'')
  if(policies.length!==1||policies[0].policyname!=='tenant_isolation'||policies[0].cmd!=='ALL'||!['tenant=titan.current_tenant','tenant=current_tenant'].includes(normal(policies[0].qual))||normal(policies[0].qual)!==normal(policies[0].with_check))throw Error('postgres_enterprise_policy_required')
 }
 initStage='sentinel'
 const sentinel=(await client.query('SELECT titan.runtime_key_sentinel() AS value')).rows[0]?.value
 if(typeof sentinel!=='string')throw Error('postgres_imported_sentinel_required')
 return {sentinel,enterpriseV5:Boolean(extension),tenant:role.tenant,role:role.login_role,backend:'postgresql'}
}
async function close(){
 if(client){if(transaction)await client.query('ROLLBACK').catch(()=>{});if(pool)client.release(true);else await client.end();client=null}
 if(pool)await pool.end();pool=null
}
async function operation(m){
 if(m.op==='init')return initialize()
 if(m.op==='close'){await close();return true}
 if(!client||poisoned)throw Error('postgres_connection_unavailable')
 if(m.op==='begin'){
  if(transaction)throw Error('postgres_nested_transaction')
  await client.query('BEGIN');transaction=true
  try{await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[config.tenant])}catch(e){await client.query('ROLLBACK').catch(()=>{poisoned=true});transaction=false;throw e}
  return true
 }
 if(m.op==='commit'||m.op==='rollback'){
  if(!transaction)throw Error('postgres_no_transaction')
  try{const r=await client.query(m.op==='commit'?'COMMIT':'ROLLBACK');if(m.op==='commit'&&r.command!=='COMMIT')throw Error('postgres_transaction_aborted');return true}
  catch(e){poisoned=true;throw e}finally{transaction=false}
 }
 if(m.op==='health')return (await client.query('SELECT titan.current_tenant() AS tenant')).rows[0]?.tenant===config.tenant
 const prepared=pgQuery(m.sql,m.args)
 let r
 if(m.op==='run'&&!transaction){
  await client.query('BEGIN')
  try{
   await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[config.tenant])
   r=await client.query(prepared)
   const commit=await client.query('COMMIT');if(commit.command!=='COMMIT')throw Error('postgres_transaction_aborted')
  }catch(e){await client.query('ROLLBACK').catch(()=>{poisoned=true});throw e}
 }else r=await client.query(prepared)
 if(m.op==='get')return pgRow(r.rows[0])
 if(m.op==='all')return r.rows.map(pgRow)
 if(m.op==='run')return {changes:r.rowCount}
 throw Error('postgres_invalid_operation')
}
port.on('message',async m=>{
 const state=new Int32Array(m.state);let reply
 try{reply={ok:true,value:await operation(m)}}catch(e){
  // Log-free error codes: never send query parameters or database secrets to HTTP clients.
  if(m.op==='init'){await close().catch(()=>{});reply={ok:false,code:e.code==='ERR_MODULE_NOT_FOUND'?'postgres_driver_missing':/^postgres_/.test(e.message)?e.message:config.neonStaging===true?'postgres_neon_init_'+initStage+(typeof e.code==='string'&&/^[0-9A-Z]{5}$/.test(e.code)?'_'+e.code:'_failed'):'postgres_initialization_failed'}}
  else{const code=typeof e.code==='string'&&/^[0-9A-Z]{5}$/.test(e.code)?e.code:null;reply={ok:false,code:code?'postgres_sql_'+code:'postgres_operation_failed'}}
 }
 try{port.postMessage(reply)}finally{Atomics.store(state,0,1);Atomics.notify(state,0)}
})
