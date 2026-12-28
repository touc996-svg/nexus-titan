// A separate real PostgreSQL fixture using pg client, not mocks. Needs initdb, pg_ctl, postgres only.
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {mkdtempSync,mkdirSync,rmSync,readFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {openStore,createUser} from '../src/store.mjs'
import {openPostgresStore} from '../src/postgres-store.mjs'
import {put,read} from '../src/enterprise-records.mjs'
import {rotateDataKeys} from '../src/rotate-data-keys.mjs'
import {Client} from 'pg'
if(process.env.TITAN_PG_TEST_CONFIRM!=='YES_DISPOSABLE_DATABASE')throw Error('Explicit disposable PostgreSQL confirmation required')
const dir=mkdtempSync('/tmp/titan-pg-key-'),sock=join(dir,'s'),data=join(dir,'data'),port=55447,admin='titan_test_admin',key=randomBytes(32).toString('hex')
mkdirSync(sock,{mode:0o700})
const env={...process.env};for(const k of Object.keys(env))if(/^PG[A-Z]/.test(k))delete env[k]
const run=(name,args)=>{const r=spawnSync(process.env.TITAN_PG_BIN?join(process.env.TITAN_PG_BIN,name):name,args,{encoding:'utf8',env,timeout:90000});if(r.error||r.status!==0)throw Error(name+' failed: '+String(r.stderr||r.error).slice(-1200))}
const base={host:sock,port,database:'postgres'}
const a={...base,user:'titan_runtime_alpha',tenant:'alpha'},b={...base,user:'titan_runtime_beta',tenant:'beta'}
let source,client,one,two,running=false
try{
 source=openStore(':memory:',key)
 for(const tenant of ['alpha','beta']){
  const id=createUser(source,{tenant,username:'manager',password:'Synthetic fixture credential',role:'manager'})
  put(source,tenant,'fixture','record',{label:tenant,number:5})
  source.audit(tenant,id,'fixture.created','record')
 }
 run('initdb',['-D',data,'-U',admin,'--locale=C','--encoding=UTF8','--auth-local=trust','--auth-host=scram-sha-256'])
 run('pg_ctl',['-D',data,'-l',join(dir,'server.log'),'-o',"-k "+sock+" -p "+port+" -c listen_addresses='' -c unix_socket_permissions=0700",'-w','start']);running=true
 client=new Client({...base,user:admin,ssl:false});await client.connect()
 for(const file of ['schema-v5.sql','runtime-v5.sql','enterprise-v5.sql'])await client.query(readFileSync(new URL('../postgres/'+file,import.meta.url),'utf8'))
 // Insert fixture through parameterized PostgreSQL statements; no SQL interpolation of values.
 for(const table of ['store_meta','tenants','users','audit','enterprise_records']){
  const rows=source.all('SELECT * FROM '+table)
  for(const row of rows){const cols=Object.keys(row);await client.query('INSERT INTO titan.'+table+' ('+cols.map(x=>'"'+x+'"').join(',')+') VALUES ('+cols.map((_,i)=>'$'+(i+1)).join(',')+')',Object.values(row))}
 }
 await client.query("SELECT setval(pg_get_serial_sequence('titan.audit','id'),(SELECT max(id) FROM titan.audit))")
 await client.query("CREATE ROLE titan_runtime_alpha LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS; CREATE ROLE titan_runtime_beta LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS; GRANT titan_tenant_access_no_login TO titan_runtime_alpha,titan_runtime_beta; INSERT INTO titan.tenant_role_map VALUES ('titan_runtime_alpha','alpha'),('titan_runtime_beta','beta');")
 await client.end();client=null;source.close();source=null
 one=openPostgresStore(a,key);two=openPostgresStore(b,key)
 const before=one.get("SELECT body_box,digest FROM enterprise_records WHERE id='record'"),otherBefore=two.get("SELECT body_box,digest FROM enterprise_records WHERE id='record'")
 assert.equal(one.all('SELECT id FROM tenants').length,1);assert.equal(read(one,'beta','fixture','record'),null)
 two.close();two=null
 assert.ok(rotateDataKeys(one,'pg-test-epoch',{postgresOffline:true}).changed>0);one.close();one=null
 one=openPostgresStore(a,key);two=openPostgresStore(b,key)
 assert.equal(one.encryptionEpoch,'pg-test-epoch');assert.equal(two.encryptionEpoch,null)
 const after=one.get("SELECT body_box,digest FROM enterprise_records WHERE id='record'")
 assert.notEqual(after.body_box,before.body_box);assert.equal(after.digest,before.digest);assert.match(after.body_box,/^v2\.pg-test-epoch\./)
 assert.deepEqual(two.get("SELECT body_box,digest FROM enterprise_records WHERE id='record'"),otherBefore)
 assert.equal(read(one,'alpha','fixture','record').data.label,'alpha')
 put(one,'alpha','fixture','after',{value:1});assert.match(one.get("SELECT body_box FROM enterprise_records WHERE id='after'").body_box,/^v2\.pg-test-epoch\./)
 assert.equal(one.verifyAudit('alpha').invalid,0);assert.equal(two.verifyAudit('beta').invalid,0)
 console.log('PASS: actual PostgreSQL tenant data-key rotation, restart, new ciphertext epoch, audit integrity and foreign tenant unchanged. Not root key or production rotation.')
}finally{
 try{await client?.end()}catch{};for(const s of [one,two,source])try{s?.close()}catch{}
 if(running||existsSync(join(data,'postmaster.pid')))run('pg_ctl',['-D',data,'-m','fast','-w','stop'])
 rmSync(dir,{recursive:true,force:true})
}
