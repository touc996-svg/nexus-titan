import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {traceExporter} from '../src/trace-v5.mjs'
import {openStore,createUser} from '../src/store.mjs'
import {put,read} from '../src/enterprise-records.mjs'
import {exportPg} from '../scripts/pg-export.mjs'
import {backupStore,restoreStore} from '../src/backup.mjs'

test('OTLP/HTTP real local delivery, redacted payload, invalid endpoint denial',async()=>{
 let seen
 const server=createServer(async(req,res)=>{let raw='';for await(const ch of req)raw+=ch;seen={path:req.url,body:JSON.parse(raw),authorization:req.headers.authorization};res.end('{}')})
 server.listen(0,'127.0.0.1');await once(server,'listening')
 try{
  const endpoint='http://127.0.0.1:'+server.address().port+'/v1/traces'
  assert.throws(()=>traceExporter({TITAN_OTLP_HTTP:endpoint}),/confirmation/)
  assert.throws(()=>traceExporter({TITAN_OTLP_HTTP:'https://external.invalid/v1/traces',TITAN_OTLP_LOCAL_CONFIRM:'YES_LOCAL_COLLECTOR'}),/confirmation/)
  const tr=traceExporter({TITAN_OTLP_HTTP:endpoint,TITAN_OTLP_LOCAL_CONFIRM:'YES_LOCAL_COLLECTOR'}),span=tr.begin('POST')
  assert.match(span.header,/^00-[a-f0-9]{32}-[a-f0-9]{16}-01$/);span.end(403)
  for(let i=0;i<100&&tr.status().exported===0;i++)await new Promise(r=>setTimeout(r,20))
  assert.equal(tr.status().exported,1);assert.equal(seen.path,'/v1/traces');assert.equal(seen.authorization,undefined)
  const value=seen.body.resourceSpans[0].scopeSpans[0].spans[0];assert.equal(value.name,'HTTP POST');assert.equal(value.attributes[0].value.intValue,'403');assert.ok(BigInt(value.endTimeUnixNano)>=BigInt(value.startTimeUnixNano));assert.equal(value.traceId,span.header.split('-')[1])
  console.log(JSON.stringify({probe:'actual-local-otlp-http',status:tr.status(),span:value}))
 }finally{server.close();await once(server,'close')}
})
test('Schema5 additive migration and SQLite snapshot retain V5 rows; staging export includes actual extension data',()=>{
 const d=mkdtempSync(join(tmpdir(),'titan-v5-migrate-')),key=randomBytes(32).toString('hex'),db=join(d,'existing.sqlite')
 let s
 try{
  s=openStore(db,key);const id=createUser(s,{tenant:'alpha',username:'manager',password:'Synthetic migration password'})
  s.db.exec('DROP TABLE enterprise_records');s.close();s=openStore(db,key)
  assert.equal(s.get('SELECT id FROM users WHERE tenant=?','alpha').id,id);assert.equal(s.get('PRAGMA user_version').user_version,5)
  s.tx(()=>{put(s,'alpha','fixture','migration',{n:7});put(s,'alpha','schedule','test-schedule',{status:'active',runs:1});put(s,'alpha','stepup','old-session',{expires:Date.now()+100000})});const snapshot=join(d,'backup.sqlite'),backup=backupStore(s,snapshot)
  const dest=join(d,'restore.sqlite');restoreStore(snapshot,dest,key,backup.sha256)
  const copy=openStore(dest,key);try{assert.equal(read(copy,'alpha','fixture','migration').data.n,7);assert.equal(copy.verifyAudit('alpha').invalid,0);assert.equal(read(copy,'alpha','schedule','test-schedule').data.status,'paused');assert.equal(read(copy,'alpha','stepup','old-session'),null)}finally{copy.close()}
  const sql=join(d,'export.sql'),counts=exportPg(db,sql);assert.equal(counts.enterprise_records,3);assert.match(readFileSync(sql,'utf8'),/COPY titan\."enterprise_records"/)
 }finally{s?.close();rmSync(d,{recursive:true,force:true})}
})
test('TITAN-0067 worker rechecks owner authorization after queued training and refuses stale permissions',async()=>{
 const {enqueueTraining,workOnce}=await import('../src/runtime.mjs')
 const {fixture}=await import('../src/fixture.mjs')
 const s=openStore(':memory:',randomBytes(32).toString('hex'))
 try{
  const id=createUser(s,{tenant:'isolation',username:'engineer',password:'Synthetic authorization password',role:'engineer'})
  const u={tenant:'isolation',id,role:'engineer'},q=enqueueTraining(s,u,{name:'Revocation fixture',input:fixture()})
  s.run('UPDATE users SET active=0 WHERE id=?',id)
  assert.ok(await workOnce(s))
  const job=s.get('SELECT status,error FROM jobs WHERE id=?',q.jobId);assert.deepEqual({...job},{status:'failed',error:'owner_revoked'})
  assert.equal(s.get('SELECT result_box FROM models WHERE id=?',q.modelId).result_box,null)
  console.log(JSON.stringify({capabilityId:'TITAN-0067',output:{jobStatus:job.status,error:job.error,artifactCreated:false}}))
 }finally{s.close()}
})
test('TITAN-0063 queue claim persists across process restart, invalid owner case handled separately',async()=>{
 const {enqueueTraining,workOnce}=await import('../src/runtime.mjs'),{fixture}=await import('../src/fixture.mjs')
 const dir=mkdtempSync(join(tmpdir(),'titan-v5-queue-')),key=randomBytes(32).toString('hex'),db=join(dir,'queue.sqlite');let s
 try{
  s=openStore(db,key);const id=createUser(s,{tenant:'queue-test',username:'engineer',password:'Synthetic queue password',role:'engineer'})
  const q=enqueueTraining(s,{id,tenant:'queue-test',role:'engineer'},{name:'Durable training',input:fixture()});s.close()
  s=openStore(db,key);assert.equal(s.get('SELECT status FROM jobs WHERE id=?',q.jobId).status,'queued')
  assert.ok(await workOnce(s));assert.equal(await workOnce(s),false)
  const j=s.get('SELECT status,attempts FROM jobs WHERE id=?',q.jobId);assert.equal(j.status,'completed');assert.equal(j.attempts,1)
  console.log(JSON.stringify({capabilityId:'TITAN-0063',output:{reopened:true,status:j.status,attempts:j.attempts,secondClaim:false}}))
 }finally{s?.close();rmSync(dir,{recursive:true,force:true})}
})
test('TITAN-0260 actual HTTP readiness queries SQLite and fails closed after connection loss',async()=>{
 const {titanServer}=await import('../src/server.mjs'),s=openStore(':memory:',randomBytes(32).toString('hex')),server=titanServer(s)
 server.listen(0,'127.0.0.1');await once(server,'listening');let closed=false
 try{
  const url='http://127.0.0.1:'+server.address().port+'/health',r=await fetch(url);assert.equal(r.status,200);assert.equal((await r.json()).status,'ok')
  s.close();closed=true
  const broken=await fetch(url);assert.equal(broken.status,503);assert.equal((await broken.json()).status,'unavailable')
  console.log(JSON.stringify({capabilityId:'TITAN-0260',output:{ready:'HTTP 200',closedConnection:'HTTP 503',backend:'SQLite'}}))
 }finally{server.close();await once(server,'close');if(!closed)s.close()}
})
