// Actual disposable PostgreSQL 17 RLS + cold-copy streaming replica + fenced promotion.
// Works with a minimal local PostgreSQL distribution (initdb, pg_ctl, postgres) and pg.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,rmSync,cpSync,writeFileSync,appendFileSync,readFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {randomBytes} from 'node:crypto'
import {Client} from 'pg'
import {openStore,createUser} from '../src/store.mjs'
import {openPostgresStore} from '../src/postgres-store.mjs'
import {put,read} from '../src/enterprise-records.mjs'
import {DatabaseSync} from 'node:sqlite'
assert.equal(process.env.TITAN_PG_CLOSEOUT_CONFIRM,'YES_DISPOSABLE_CLOSEOUT')
const bin=process.env.TITAN_PG_BIN;assert.ok(bin)
const root=mkdtempSync('/tmp/titan-pg-closeout-'),socket=join(root,'s'),primary=join(root,'primary'),standby=join(root,'standby'),ports=[55464,55465],admin='titan_closeout_admin'
mkdirSync(socket,{mode:0o700})
const tcp=process.env.TITAN_PG_CLOSEOUT_TCP==='YES_PRIVATE_LOOPBACK_FIXTURE',host=tcp?'127.0.0.1':socket,dbpass=randomBytes(24).toString('hex');writeFileSync(join(root,'password'),dbpass+'\n',{mode:0o600})
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^PG[A-Z]/.test(k)))
function run(name,args,allow=false){const r=spawnSync(join(bin,name),args,{encoding:'utf8',timeout:60000,env});if(!allow&&r.status!==0)throw Error(name+': '+String(r.stderr||r.error||'').slice(-1500));return r}
const start=d=>{const log=join(root,d===primary?'primary.log':'standby.log');try{return run('pg_ctl',['-D',d,'-l',log,'-w','start'])}catch(e){throw Error(e.message+' '+(existsSync(log)?readFileSync(log,'utf8').slice(-1800):''))}}
const stop=d=>run('pg_ctl',['-D',d,'-m','fast','-w','stop'])
const client=async(port,user=admin)=>{const c=new Client({host,port,user,database:'postgres',password:dbpass,connectionTimeoutMillis:3000});await c.connect();return c}
const wait=async(fn)=>{for(let i=0;i<80;i++){if(await fn())return;await new Promise(r=>setTimeout(r,250))}throw Error('replication timeout')}
const key=randomBytes(32).toString('hex'),password=randomBytes(16).toString('hex')
let p,r,s,other,sqlite
try{
 run('initdb',['-D',primary,'-U',admin,'--locale=C','--encoding=UTF8','--auth-local=trust','--auth-host=scram-sha-256','--pwfile='+join(root,'password')])
 appendFileSync(join(primary,'postgresql.conf'),"\nlisten_addresses='"+(tcp?"127.0.0.1":"")+"'\nport="+ports[0]+"\nunix_socket_directories='"+(tcp?"":socket)+"'\nunix_socket_permissions=0700\nwal_level=replica\nmax_wal_senders=5\nwal_keep_size='128MB'\n")
 start(primary);p=await client(ports[0])
 assert.match((await p.query('SHOW server_version')).rows[0].server_version,/^17\./)
 for(const f of ['schema-v5.sql','runtime-v5.sql','enterprise-v5.sql'])await p.query(readFileSync('postgres/'+f,'utf8'))
 // Existing full RLS exercise (no psql metacommands).
 const sql=readFileSync('postgres/test-rls.sql','utf8').replace(/^\\set ON_ERROR_STOP on\s*$/m,'')
 const results=await p.query(sql);assert.match(results.at(-1).rows[0].result,/RLS test completed successfully/)
 // Create actual encrypted SQLite fixture, import its rows through parameterized SQL.
 const path=join(root,'seed.sqlite');const source=openStore(path,key)
 try{createUser(source,{tenant:'alpha',username:'manager',password});createUser(source,{tenant:'beta',username:'manager',password})}finally{source.close()}
 sqlite=new DatabaseSync(path,{readOnly:true})
 for(const table of ['store_meta','tenants','users','audit']){
  const rows=sqlite.prepare('SELECT * FROM '+table).all()
  for(const row of rows){const cols=Object.keys(row);assert.ok(cols.every(c=>/^[a-z_]+$/.test(c)));await p.query('INSERT INTO titan.'+table+' ('+cols.join(',')+') VALUES ('+cols.map((_,i)=>'$'+(i+1)).join(',')+')',Object.values(row))}
 }
 sqlite.close();sqlite=null
 await p.query("SELECT setval(pg_get_serial_sequence('titan.audit','id'),coalesce((SELECT max(id) FROM titan.audit),1),EXISTS(SELECT 1 FROM titan.audit))")
 await p.query("CREATE ROLE closeout_alpha LOGIN INHERIT NOSUPERUSER NOBYPASSRLS; CREATE ROLE closeout_beta LOGIN INHERIT NOSUPERUSER NOBYPASSRLS; GRANT titan_tenant_access_no_login TO closeout_alpha,closeout_beta; INSERT INTO titan.tenant_role_map VALUES('closeout_alpha','alpha'),('closeout_beta','beta')")
 if(tcp)await p.query("ALTER ROLE closeout_alpha PASSWORD '"+dbpass+"'; ALTER ROLE closeout_beta PASSWORD '"+dbpass+"'");
 const config=(port,tenant)=>({host:socket,port,database:'postgres',user:'closeout_'+tenant,tenant})
 if(tcp){
  const a=await client(ports[0],'closeout_alpha'),b=await client(ports[0],'closeout_beta')
  try{
   await a.query("INSERT INTO titan.enterprise_records VALUES('alpha','fixture','rls-record','fixture','fixture',1,1)")
   assert.equal((await b.query("SELECT id FROM titan.enterprise_records WHERE id='rls-record'")).rowCount,0)
   await assert.rejects(b.query("INSERT INTO titan.enterprise_records VALUES('alpha','fixture','foreign','fixture','fixture',1,1)"),e=>e.code==='42501')
   await b.query("SELECT set_config('titan.tenant_id','alpha',false)");assert.equal((await b.query("SELECT titan.current_tenant() AS tenant")).rows[0].tenant,'beta')
  }finally{await a.end();await b.end()}
 }else{
  s=openPostgresStore(config(ports[0],'alpha'),key);other=openPostgresStore(config(ports[0],'beta'),key)
  s.tx(()=>put(s,'alpha','fixture','rls-record',{marker:'isolated'}))
  assert.equal(read(s,'alpha','fixture','rls-record').data.marker,'isolated')
  assert.equal(other.get("SELECT id FROM enterprise_records WHERE id='rls-record'"),undefined)
  assert.throws(()=>put(other,'alpha','fixture','foreign',{marker:'denied'}),/postgres_sql_/)
  assert.throws(()=>openPostgresStore({...config(ports[0],'alpha'),tenant:'beta'},key),/postgres_role_scope_rejected/)
  s.close();s=null;other.close();other=null
 }
 console.log(JSON.stringify({capabilityId:'TITAN-0203',version:(await p.query('SHOW server_version')).rows[0].server_version,existingRlsSqlPassed:true,realTenantConnections:true,foreignReadDenied:true,foreignWriteDenied:true,spoofDenied:true,transport:tcp?'SCRAM loopback direct SQL; application Unix-socket restriction unchanged':'application Unix socket'}))
 // Consistent cold copy, never copy an active data directory. Only disposable fixture.
 await p.end();p=null;stop(primary);cpSync(primary,standby,{recursive:true,preserveTimestamps:true})
 appendFileSync(join(standby,'postgresql.conf'),"\nport="+ports[1]+"\nhot_standby=on\nprimary_conninfo='host="+host+" port="+ports[0]+" user="+admin+(tcp?" password="+dbpass:"")+" application_name=titan_closeout_standby'\n")
 writeFileSync(join(standby,'standby.signal'),'')
 start(primary);start(standby);p=await client(ports[0]);r=await client(ports[1])
 assert.equal((await r.query('SELECT pg_is_in_recovery() AS recovery')).rows[0].recovery,true)
 await wait(async()=>Number((await p.query("SELECT count(*) FROM pg_stat_replication WHERE state='streaming'")).rows[0].count)===1)
 if(tcp){const a=await client(ports[0],'closeout_alpha');try{await a.query("INSERT INTO titan.enterprise_records VALUES('alpha','fixture','replicated-after-copy','before-fence','fixture',1,1)")}finally{await a.end()}}else{s=openPostgresStore(config(ports[0],'alpha'),key);s.tx(()=>put(s,'alpha','fixture','replicated-after-copy',{marker:'before-fence'}));s.close();s=null}
 await wait(async()=>Number((await r.query("SELECT count(*) FROM titan.enterprise_records WHERE id='replicated-after-copy'")).rows[0].count)===1)
 async function fenced(){if(run('pg_ctl',['-D',primary,'status'],true).status!==3||existsSync(join(primary,'postmaster.pid')))return false;try{const c=await client(ports[0]);await c.end();return false}catch{return true}}
 assert.equal(await fenced(),false)
 await p.end();p=null;const now=Date.now();stop(primary);assert.equal(await fenced(),true)
 run('pg_ctl',['-D',standby,'-w','-t','60','promote'])
 assert.equal((await r.query('SELECT pg_is_in_recovery() AS recovery')).rows[0].recovery,false)
 if(tcp){const a=await client(ports[1],'closeout_alpha');try{assert.equal((await a.query("SELECT body_box FROM titan.enterprise_records WHERE id='replicated-after-copy'")).rows[0].body_box,'before-fence');await a.query("INSERT INTO titan.enterprise_records VALUES('alpha','fixture','after-failover','new-primary','fixture',1,1)");assert.equal((await a.query("SELECT body_box FROM titan.enterprise_records WHERE id='after-failover'")).rows[0].body_box,'new-primary')}finally{await a.end()}}else{
 s=openPostgresStore(config(ports[1],'alpha'),key)
 assert.equal(read(s,'alpha','fixture','replicated-after-copy').data.marker,'before-fence')
 s.tx(()=>put(s,'alpha','fixture','after-failover',{marker:'new-primary'}))
 assert.equal(read(s,'alpha','fixture','after-failover').data.marker,'new-primary')
 }
 assert.equal(await fenced(),true)
 console.log(JSON.stringify({capabilityId:'TITAN-0833',replication:'streaming',committedFixtureRetained:true,applicationStoreReconnected:!tcp,tenantSqlReconnected:true,postPromotionWrite:true,elapsedMs:Date.now()-now,scope:'cold-copy initial replica; real streaming WAL, controlled manual fencing/reconnect; not production HA or PITR'}))
 console.log(JSON.stringify({capabilityId:'TITAN-0834',runningPrimaryFenceDenied:true,stoppedPrimaryFenceVerified:true,oldPrimaryStillUnreachable:true,scope:'disposable local process and socket fencing; no distributed fencing service'}))
}finally{for(const v of [s,other,sqlite])try{v?.close()}catch{};for(const x of [p,r])try{await x?.end()}catch{};for(const d of [standby,primary])if(existsSync(join(d,'postmaster.pid')))run('pg_ctl',['-D',d,'-m','fast','-w','stop'],true);if(![standby,primary].some(d=>existsSync(join(d,'postmaster.pid'))))rmSync(root,{recursive:true,force:true})}
