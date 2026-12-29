// Local-only operator command. Does not migrate production data or deploy to Render.
import {randomBytes} from 'node:crypto'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {mkdirSync,lstatSync,readFileSync,writeFileSync,existsSync,constants} from 'node:fs'
import {spawnSync} from 'node:child_process'
import pg from 'pg'
import {NEON_STAGING as spec,neonStageGuard,neonStageConfig,neonTLSOptions,neonBoundClient,verifyNeonClient,parseNeonURL} from '../src/neon-staging-config.mjs'
import {storePrimitives,sentinelHistory} from '../src/store-crypto.mjs'
import {openPostgresStore} from '../src/postgres-store.mjs'
import {createUser,passwordMatches} from '../src/store.mjs'
const dir=join(homedir(),'.nexus-titan-neon-staging'),file=join(dir,'runtime.json'),username='staging-engineer'
const safe=(ok,code)=>{if(!ok)throw Error(code)}
function privatePath(path,isDir){
 const stat=lstatSync(path)
 safe((isDir?stat.isDirectory():stat.isFile())&&stat.uid===process.getuid()&&(stat.mode&0o077)===0&&(!isDir?stat.nlink===1:true),'staging_private_path_required')
}
function readState(){
 privatePath(dir,true);privatePath(file,false)
 const state=JSON.parse(readFileSync(file,'utf8'))
 safe(state.project===spec.project&&/^[a-f0-9]{64}$/.test(state.key)&&typeof state.password==='string'&&state.password.length>=12,'staging_state_invalid')
 return state
}
function makeState(password){
 mkdirSync(dir,{recursive:false,mode:0o700})
 const state={project:spec.project,key:randomBytes(32).toString('hex'),password}
 writeFileSync(file,JSON.stringify(state)+'\n',{mode:0o600,flag:constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW})
 return state
}
function setRuntime(state){
 // A deliberately fresh, private app environment: no local DB or cloud AI settings
 // can leak into this process from the operator's current TITAN session.
 for(const k of Object.keys(process.env))if(k.startsWith('TITAN_'))delete process.env[k]
 Object.assign(process.env,{TITAN_NEON_STAGING_CONFIRM:'YES_SYNTHETIC_NEON_STAGING',TITAN_NEON_RUNTIME_PASSWORD:state.password,
  TITAN_KEY:state.key,TITAN_DB_BACKEND:'postgresql-neon-staging',TITAN_HOST:'127.0.0.1',PORT:'8084',TITAN_REQUIRE_MFA:'1',TITAN_INLINE_WORKER:'0'})
 neonStageGuard()
}
async function adminSetup(password,state){
 const Client=neonBoundClient(pg.Client)
 const c=new Client({host:spec.host,port:spec.port,database:spec.database,user:spec.admin,password,
  ssl:neonTLSOptions(spec.host),connectionTimeoutMillis:15000,statement_timeout:7000,query_timeout:8000})
 try{
  await c.connect()
  const protocol=verifyNeonClient(c,spec.host)
  await c.query('BEGIN')
  await c.query("SELECT pg_advisory_xact_lock(hashtext('nexus-titan-neon-staging-bootstrap'))")
  const identity=(await c.query('SELECT current_database() AS db,session_user AS login,current_user AS role')).rows[0]
  safe(identity.db===spec.database&&identity.login===spec.admin&&identity.role===spec.admin,'staging_admin_scope_rejected')
  const rows=(await c.query('SELECT id FROM titan.tenants ORDER BY id')).rows
  safe(rows.map(r=>r.id).join(',')==='titan-rls-probe,titan-staging','staging_tenants_unexpected')
  const mapping=(await c.query('SELECT role_name,tenant FROM titan.tenant_role_map ORDER BY role_name')).rows
  safe(mapping.length===2&&mapping.some(r=>r.role_name===spec.user&&r.tenant===spec.tenant)&&mapping.some(r=>r.role_name==='titan_runtime_probe'&&r.tenant==='titan-rls-probe'),'staging_role_map_unexpected')
  const sentinel=(await c.query("SELECT value FROM titan.store_meta WHERE key='encryption_sentinel'")).rows[0]
  const crypto=storePrimitives(state.key,{all:()=>[],run:()=>{throw Error('unexpected_write')}},'PostgreSQL')
  if(sentinel)sentinelHistory(crypto,sentinel.value)
  else{
   for(const table of ['users','sessions','models','jobs','audit','enterprise_records']){
    // Table names are fixed, not caller-controlled.
    safe((await c.query('SELECT count(*)::int AS n FROM titan.'+table)).rows[0].n===0,'staging_not_empty')
   }
   await c.query("INSERT INTO titan.store_meta(key,value) VALUES('encryption_sentinel',$1)",[crypto.seal('titan:key-check:v1','TITAN')])
  }
  await c.query('COMMIT')
  console.log(JSON.stringify({adminTransport:protocol,hostnameVerified:true,channelBinding:true,sentinel:'verified',scope:'dedicated synthetic staging only'}))
 }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}finally{await c.end().catch(()=>{})}
}

async function warmRuntime(password){
 const Client=neonBoundClient(pg.Client)
 const c=new Client({host:spec.host,port:spec.port,database:spec.database,user:spec.user,password,
  ssl:neonTLSOptions(spec.host),connectionTimeoutMillis:15000,statement_timeout:5000,query_timeout:6000})
 try{
  await c.connect()
  const protocol=verifyNeonClient(c,spec.host)
  const scope=(await c.query('SELECT session_user AS role,titan.current_tenant() AS tenant')).rows[0]
  safe(scope.role===spec.user&&scope.tenant===spec.tenant,'staging_runtime_scope_rejected')
  console.log(JSON.stringify({runtimeTransport:protocol,hostnameVerified:true,channelBinding:true}))
 }finally{await c.end().catch(()=>{})}
}
function checkStore(s){
 safe(s.backend==='postgresql'&&s.tenant===spec.tenant&&s.role===spec.user&&s.enterpriseV5&&s.health(),'staging_runtime_scope_rejected')
 safe(s.all('SELECT id FROM tenants').map(r=>r.id).join(',')===spec.tenant,'staging_isolation_failed')
 for(const q of ['SELECT key FROM store_meta','SELECT role_name FROM tenant_role_map']){
  let denied=false
  try{s.all(q)}catch(e){denied=e.message==='postgres_sql_42501'}
  safe(denied,'staging_metadata_denial_failed')
 }
 const audit=s.verifyAudit(spec.tenant)
 safe(audit.invalid===0&&audit.legacy===0,'staging_audit_integrity_failed')
 console.log(JSON.stringify({runtime:s.backend,tenant:s.tenant,role:s.role,readiness:true,foreignTenantHidden:true,metadataDenied:true,authenticatedAudit:audit.verified}))
}
async function run(){
 const action=process.argv[2]
 safe(['setup','resume','verify','start'].includes(action),'usage: neon-staging setup|resume|verify|start')
 safe(process.env.NODE_ENV!=='production'&&process.env.NODE_TLS_REJECT_UNAUTHORIZED!=='0','staging_environment_rejected')
 if(action==='setup'||action==='resume'){
  safe(process.env.TITAN_NEON_SETUP_CONFIRM==='YES_SYNTHETIC_DATA_ONLY','staging_confirmation_required')
  const password=process.env.TITAN_NEON_TEST_PASSWORD
  safe(typeof password==='string'&&password.length>=14&&password.length<=128,'staging_password_length')
  let state
  if(action==='setup'){
   const admin=parseNeonURL(process.env.TITAN_NEON_ADMIN_URL,spec.admin)
   const runtime=parseNeonURL(process.env.TITAN_NEON_RUNTIME_URL,spec.user)
   state=existsSync(dir)?readState():makeState(runtime)
   safe(state.password===runtime,'staging_runtime_password_changed')
   setRuntime(state)
   await adminSetup(admin,state)
  }else{
   // Reuse exactly the locally retained credential and key. No admin access and
   // no replacement of any database encryption sentinel is possible here.
   state=readState();setRuntime(state)
  }
  await warmRuntime(state.password)
  const s=openPostgresStore(neonStageConfig(),state.key)
  try{
   checkStore(s)
   const existing=s.get('SELECT * FROM users WHERE tenant=? AND username=?',spec.tenant,username)
   if(existing)safe(existing.role==='engineer'&&existing.active===1&&passwordMatches(password,existing.password),'staging_existing_user_mismatch')
   else createUser(s,{tenant:spec.tenant,username,password,role:'engineer'})
   checkStore(s)
  }finally{s.close()}
  console.log('PASS: staging storage, tenant fences, sentinel and audited synthetic engineer. No production data copied.')
 }else{
  const state=readState();setRuntime(state);await warmRuntime(state.password)
  const s=openPostgresStore(neonStageConfig(),state.key)
  try{checkStore(s)}finally{s.close()}
  if(action==='start'){
   console.log('Private staging: http://127.0.0.1:8084 (tenant titan-staging, staging-engineer).')
   const child=spawnSync(process.execPath,['src/server.mjs'],{stdio:'inherit',env:process.env})
   process.exitCode=child.status??1
  }
 }
}
try{await run()}catch(e){
 // Never print a database error detail, URI, key, password, or stack trace.
 const msg=String(e.message)
 console.error('Neon staging failed:',/^(staging_|postgres_|wrong_key|password_)[a-z0-9_ -]*$/i.test(msg)?msg:'operation failed; confirm credentials, network and private state')
 process.exitCode=1
}
