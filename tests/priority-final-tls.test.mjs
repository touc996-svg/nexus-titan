import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync,spawn} from 'node:child_process'
import {mkdtempSync,rmSync,chmodSync,readFileSync,writeFileSync,symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {request} from 'node:https'
import {openStore,createUser} from '../src/store.mjs'
import {privateTLS} from '../src/private-tls.mjs'
import {titanServer} from '../src/server.mjs'
const receipt=(id,output)=>console.log(JSON.stringify({capabilityId:'TITAN-'+id,output}))
test('TITAN-0197 actual private HTTPS TITAN endpoint validates trust, host and key permissions, authenticated request',async()=>{
 const d=mkdtempSync(join(tmpdir(),'titan-tls-')),cert=join(d,'cert.pem'),key=join(d,'key.pem')
 let server,s
 try{
  const cnf=join(d,'openssl.cnf');writeFileSync(cnf,'[req]\nprompt=no\ndistinguished_name=dn\nx509_extensions=ext\n[dn]\nCN=localhost\n[ext]\nsubjectAltName=IP:127.0.0.1,DNS:localhost\n');const p=spawnSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-config',cnf,'-keyout',key,'-out',cert],{encoding:'utf8',timeout:8000});assert.equal(p.status,0,p.stderr)
  chmodSync(key,0o600)
  const env={TITAN_PRIVATE_TLS:'YES_LOCAL_TLS',TITAN_TLS_CERT_FILE:cert,TITAN_TLS_KEY_FILE:key}
  assert.throws(()=>privateTLS({...env,TITAN_HOST:'0.0.0.0'}),/private_tls_loopback_only/)
  chmodSync(key,0o644);assert.throws(()=>privateTLS(env),/tls_file_permissions/);chmodSync(key,0o600)
  s=openStore(':memory:',randomBytes(32).toString('hex'));createUser(s,{tenant:'tls-fixture',username:'manager',password:'Synthetic TLS password'})
  server=titanServer(s,privateTLS(env));server.listen(0,'127.0.0.1');await once(server,'listening')
  const call=(path,options={},body)=>new Promise((resolve,reject)=>{const r=request({host:'127.0.0.1',port:server.address().port,path,method:body?'POST':'GET',...(body?{headers:{'Content-Type':'application/json'}}:{}),...options},res=>{const version=res.socket.getProtocol();let data='';res.on('data',c=>data+=c);res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(data),version,headers:res.headers}))});r.on('error',reject);r.end(body?JSON.stringify(body):undefined)})
  await assert.rejects(call('/health'),/self.signed|certificate/i)
  const ca=readFileSync(cert);await assert.rejects(call('/health',{ca,servername:'wrong.invalid'}),/Hostname\/IP|altnames/i)
  const health=await call('/health',{ca});assert.equal(health.status,200);assert.ok(health.version.startsWith('TLSv1.'))
  const login=await call('/api/login',{ca},{tenant:'tls-fixture',username:'manager',password:'Synthetic TLS password'});assert.equal(login.status,200);assert.ok(login.body.token);assert.ok(login.headers['content-security-policy'])
  receipt('0197',{actualProtocol:health.version,health:200,login:200,untrustedAndWrongHostDenied:true,unsafeKeyPermissionsDenied:true,scope:'Private loopback TLS with synthetic trusted certificate; no public reverse proxy or production certificate acceptance.'})
 }finally{server?.closeAllConnections();if(server)await new Promise(r=>server.close(r));s?.close();rmSync(d,{recursive:true,force:true})}
})
test('TITAN-0196 environment secret injection starts real server with existing encrypted database, missing or wrong key denied without secret logs',async()=>{
 const d=mkdtempSync(join(tmpdir(),'titan-secret-')),file=join(d,'store.sqlite'),key=randomBytes(32).toString('hex')
 const s=openStore(file,key);s.close()
 const children=[]
 // Do not inherit live TITAN provider, OTLP, worker, or NODE_OPTIONS settings.
 const env={...Object.fromEntries(['PATH','HOME','TMPDIR','TMP','TEMP','SystemRoot'].filter(k=>process.env[k]!==undefined).map(k=>[k,process.env[k]])),TITAN_DB_BACKEND:'sqlite',TITAN_DB:file,TITAN_PRIVATE_TLS:'',PORT:'0',TITAN_HOST:'127.0.0.1',TITAN_INLINE_WORKER:'0'}
 const alias=join(d,'TITAN server.mjs');symlinkSync(resolve('src/server.mjs'),alias)
 const start=(secret)=>{const e={...env};if(secret===undefined)delete e.TITAN_KEY;else e.TITAN_KEY=secret;const child=spawn(process.execPath,[alias],{env:e,stdio:['ignore','pipe','pipe']});children.push(child);const log={out:''};child.stdout.on('data',b=>log.out+=b);child.stderr.on('data',b=>log.out+=b);return {child,log}}
 try{
  for(const bad of [undefined,randomBytes(32).toString('hex')]){const p=start(bad),[code]=await once(p.child,'exit');assert.notEqual(code,0);assert.match(p.log.out,bad===undefined?/TITAN_KEY must be 64 hex characters/:/wrong_key/);assert.ok(!p.log.out.includes(key));if(bad)assert.ok(!p.log.out.includes(bad))}
  const good=start(key);const deadline=Date.now()+8000;let m;while(Date.now()<deadline&&!(m=good.log.out.match(/TITAN listening on (\d+)/))){assert.equal(good.child.exitCode,null,'Server exited during startup; inspect isolated configuration');assert.equal(good.child.signalCode,null,'Server terminated during startup');await new Promise(r=>setTimeout(r,20))}assert.ok(m,'Server did not announce a listening port')
  assert.equal((await fetch('http://127.0.0.1:'+m[1]+'/health')).status,200);assert.ok(!good.log.out.includes(key));good.child.kill('SIGTERM');await once(good.child,'exit')
  receipt('0196',{envInjected:true,missingAndWrongDenied:true,secretAbsentInCapturedLogs:true,health:200,scope:'Local child-process environment only; no production vault or secret transport certification.'})
 }finally{for(const p of children)if(p.exitCode===null&&p.signalCode===null){p.kill('SIGKILL');await once(p,'exit')}rmSync(d,{recursive:true,force:true})}
})
