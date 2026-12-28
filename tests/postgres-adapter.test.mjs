import test from 'node:test'
import assert from 'node:assert/strict'
import {pgQuery,pgRow} from '../src/pg-sql.mjs'
import {pgConfig} from '../src/postgres-store.mjs'
import {storePrimitives} from '../src/store-crypto.mjs'
import {openStore} from '../src/store.mjs'
import {randomBytes} from 'node:crypto'
test('PostgreSQL SQL binding preserves literals, converts SQLite no-op inserts and rejects unbound SQL',()=>{
 const q=pgQuery("SELECT * FROM jobs WHERE tenant=? AND status='queued' AND error='what?''s wrong' AND id=?",['alpha',"x' OR 1=1"])
 assert.equal(q.text,"SELECT * FROM jobs WHERE tenant=$1 AND status='queued' AND error='what?''s wrong' AND id=$2")
 assert.deepEqual(q.values,['alpha',"x' OR 1=1"])
 assert.equal(pgQuery('INSERT OR IGNORE INTO knowledge_links VALUES(?,?,?,?)',[1,2,3,4]).text,'INSERT INTO knowledge_links VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING')
 assert.deepEqual(pgRow({avglatencyms:42,externalcost:0,calls:1}),{avgLatencyMs:42,externalCost:0,calls:1})
 for(const [sql,p] of [['SELECT ?; DROP TABLE users',[1]],['SELECT ? -- comment',[1]],['SELECT $1',[1]],['SELECT ?',[]],["SELECT 'bad",[]],['SET ROLE admin',[]]])assert.throws(()=>pgQuery(sql,p))
})
test('PostgreSQL configuration is explicit, dedicated and local-socket-only; no fallback',()=>{
 const env={TITAN_PG_LOCAL_CONFIRM:'YES_DEDICATED_TITAN_DATABASE',TITAN_PG_HOST:'/tmp/titan/socket',TITAN_PG_PORT:'55433',TITAN_PG_DATABASE:'titan',TITAN_PG_USER:'titan_alpha',TITAN_PG_TENANT:'alpha'}
 assert.equal(pgConfig(env).tenant,'alpha')
 assert.throws(()=>pgConfig({...env,TITAN_PG_HOST:'localhost'}),/local_unix_socket_required/)
 assert.throws(()=>pgConfig({...env,TITAN_PG_LOCAL_CONFIRM:'NO'}),/confirmation_required/)
 assert.throws(()=>pgConfig({...env,TITAN_PG_TENANT:''}),/configuration_required/)
})
test('Shared encryption and audit receipt preserve imported SQLite ciphertext',()=>{
 const key=randomBytes(32).toString('hex'),s=openStore(':memory:',key)
 try{const pg=storePrimitives(key,{all:s.all,run:s.run},'PostgreSQL')
 assert.equal(pg.open('titan:key-check:v1',s.get("SELECT value FROM store_meta WHERE key='encryption_sentinel'").value),'TITAN')
 const msg={name:'example',number:14};assert.deepEqual(pg.open('alpha:id',s.seal('alpha:id',msg)),msg);assert.deepEqual(s.open('alpha:id',pg.seal('alpha:id',msg)),msg)
 }finally{s.close()}
})

test('remote PostgreSQL TLS is separately opt-in, CA-bound and rejects IP and URL inputs',async()=>{
 const {pgTLSConfig}=await import('../src/postgres-store.mjs')
 const {mkdtempSync,writeFileSync,rmSync}=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path')
 const {rootCertificates}=await import('node:tls')
 const dir=mkdtempSync(join(tmpdir(),'titan-ca-')),file=join(dir,'ca.pem')
 try{
 writeFileSync(file,rootCertificates[0])
 const env={TITAN_PG_TLS_CONFIRM:'YES_PRIVATE_TLS_STAGING',TITAN_PG_HOST:'db.example.internal',TITAN_PG_DATABASE:'titan',TITAN_PG_USER:'titan_alpha',TITAN_PG_TENANT:'alpha',TITAN_PG_PASSWORD:'Fixture-secret-01',TITAN_PG_CA_FILE:file}
 const cfg=pgTLSConfig(env);assert.equal(cfg.remoteTLS,true);assert.ok(cfg.ca.includes('BEGIN CERTIFICATE'))
 for(const host of ['127.0.0.1','postgres://db.example.internal','/tmp/socket','localhost'])assert.throws(()=>pgTLSConfig({...env,TITAN_PG_HOST:host}),/tls_configuration_required/)
 assert.throws(()=>pgTLSConfig({...env,TITAN_PG_TLS_CONFIRM:'NO'}),/confirmation_required/)
 assert.throws(()=>pgTLSConfig({...env,TITAN_PG_PASSWORD:''}),/tls_configuration_required/)
 writeFileSync(file,'invalid');assert.throws(()=>pgTLSConfig(env),/tls_ca_invalid/)
 }finally{rmSync(dir,{recursive:true,force:true})}
})
