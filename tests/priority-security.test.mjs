import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {randomBytes,createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {openStore,createUser} from '../src/store.mjs'
import {titanServer} from '../src/server.mjs'
import {scanSecrets,certificateExpiry,dependencyInventory,verifyPackageBytes} from '../src/priority-security.mjs'
import {wordErrorRate} from '../src/speech-evaluation.mjs'
const receipt=(id,output)=>console.log(JSON.stringify({capabilityId:'TITAN-'+id,output}))
let s,dir,server,base,manager,engineer,foreign,cert
const password='Synthetic security acceptance strong password'
before(async()=>{
 dir=mkdtempSync(join(tmpdir(),'titan-sec-'));s=openStore(join(dir,'test.sqlite'),randomBytes(32).toString('hex'))
 for(const [tenant,username,role] of [['alpha','manager','manager'],['alpha','engineer','engineer'],['beta','manager','manager']])createUser(s,{tenant,username,password,role})
 server=titanServer(s);server.listen(0,'127.0.0.1');await once(server,'listening');base='http://127.0.0.1:'+server.address().port+'/api/'
 manager=(await api('login',{tenant:'alpha',username:'manager',password},null)).token;engineer=(await api('login',{tenant:'alpha',username:'engineer',password},null)).token;foreign=(await api('login',{tenant:'beta',username:'manager',password},null)).token
 const p=spawnSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','2','-subj','/CN=titan-test.invalid','-keyout',join(dir,'fixture.key'),'-out',join(dir,'fixture.pem')],{encoding:'utf8',timeout:15000});assert.equal(p.status,0,p.stderr);cert=readFileSync(join(dir,'fixture.pem'),'utf8')
})
after(async()=>{server?.closeAllConnections();server?.close();s?.close();if(dir)rmSync(dir,{recursive:true,force:true})})
async function api(path,body,t=manager,expected=200){const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(t?{authorization:'Bearer '+t}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const result=await r.json();assert.equal(r.status,expected,JSON.stringify(result));return result}
test('TITAN-0782 bounded secret detector finds synthetic token patterns without returning secret values and denies unconfirmed/unauthorized scan',async()=>{
 const fake='ghp_'+'A'.repeat(36),text='safe line\n'+fake+'\n'+'-----BEGIN '+'PRIVATE KEY-----'
 const r=await api('v5/secret-scan',{text,confirm:true});assert.deepEqual(r.findings,[{line:2,kind:'github_token'},{line:3,kind:'private_key'}]);assert.ok(!JSON.stringify(r).includes(fake));assert.equal(scanSecrets('API_KEY="synthetic_placeholder_123456789"').findings.length,0)
 await api('v5/secret-scan',{text,confirm:false},manager,403);await api('v5/secret-scan',{text,confirm:true},engineer,403);receipt('0782',{findings:r.findings,rawSecretReturned:false,engineerDenied:403,scope:r.scope})
})
test('TITAN-0788 actual X.509 date inspection identifies expiry warning, expired and invalid certificate, manager gate',async()=>{
 const r=await api('v5/certificate-expiry',{pem:cert,warningDays:5,confirm:true});assert.equal(r.state,'expiring');assert.ok(r.remainingDays>1&&r.remainingDays<=2)
 const expired=certificateExpiry(cert,5,Date.parse(r.validTo)+1000);assert.equal(expired.state,'expired')
 await api('v5/certificate-expiry',{pem:'invalid',warningDays:5,confirm:true},manager,400);await api('v5/certificate-expiry',{pem:cert,warningDays:5,confirm:true},engineer,403)
 receipt('0788',{state:r.state,remainingDays:r.remainingDays,expiredAtFutureFixture:expired.state,invalidDenied:400,scope:r.scope})
})
test('TITAN-0272 actual package lock SHA512 inventory and independent byte integrity verification, tampering rejected',()=>{
 const lock=JSON.parse(readFileSync('package-lock.json','utf8')),inventory=dependencyInventory(lock)
 assert.equal(inventory.packages.length,Object.keys(lock.packages).length-1);assert.equal(inventory.missingIntegrity,0)
 const bytes=Buffer.from('authorized synthetic tarball fixture'),integrity='sha512-'+createHash('sha512').update(bytes).digest('base64')
 assert.equal(verifyPackageBytes(bytes,integrity).verified,true);assert.equal(verifyPackageBytes(Buffer.from('tampered'),integrity).verified,false)
 const key=Object.keys(lock.packages).find(k=>k);delete lock.packages[key].integrity;assert.equal(dependencyInventory(lock).missingIntegrity,1)
 receipt('0272',{declaredPackages:inventory.packages.length,missingIntegrity:inventory.missingIntegrity,tamperedFixtureRejected:true,missingIntegrityDetected:true,scope:inventory.scope})
})
test('TITAN-0742 multilingual word error rate matched independent reference; consent and empty reference denied',async()=>{
 const r=await api('v5/speech-wer',{reference:'Bonjou kijan ou ye',hypothesis:'Bonjou kòman ou ye jodi',confirm:true},engineer)
 assert.equal(r.substitutions,1);assert.equal(r.insertions,1);assert.equal(r.deletions,0);assert.equal(r.wer,.5)
 assert.equal(wordErrorRate('hello','').wer,1);assert.equal(wordErrorRate('hello','hello there everyone').wer,2)
 await api('v5/speech-wer',{reference:'',hypothesis:'hi',confirm:true},engineer,400);await api('v5/speech-wer',{reference:'hello',hypothesis:'hi',confirm:false},engineer,403)
 receipt('0742',r)
})
