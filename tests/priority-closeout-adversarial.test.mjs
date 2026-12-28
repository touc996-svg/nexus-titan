// Authorized loopback-only adversarial matrix, not independent penetration certification.
import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {openStore,createUser,sha} from '../src/store.mjs'
import {titanServer} from '../src/server.mjs'
test('TITAN-0790 isolated HTTP penetration evidence: authorization, request injection, replay, CSP and credential lifecycle',async()=>{
 const s=openStore(':memory:',randomBytes(32).toString('hex')),password='Synthetic isolated test password',a=createUser(s,{tenant:'alpha',username:'manager',password}),e=createUser(s,{tenant:'alpha',username:'employee',password,role:'employee'}),b=createUser(s,{tenant:'beta',username:'manager',password})
 const server=titanServer(s);server.listen(0,'127.0.0.1');await once(server,'listening')
 const base='http://127.0.0.1:'+server.address().port,findings=[]
 const request=(path,token,body,extra={})=>fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(token?{authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'content-type':'application/json'}),...extra},...(body===undefined?{}:{body:JSON.stringify(body)})})
 const login=async(tenant,username)=>{const r=await request('/api/login',null,{tenant,username,password});assert.equal(r.status,200);return (await r.json()).token}
 const check=async(name,promise,expected)=>{const r=await promise;const status=r.status;await r.arrayBuffer();findings.push({case:name,expected,observed:status});assert.equal(status,expected)}
 try{
  const manager=await login('alpha','manager'),foreign=await login('beta','manager'),employee=await login('alpha','employee')
  s.audit('alpha',a,'fixture.alpha','private-alpha');s.audit('beta',b,'fixture.beta','private-beta')
  const own=await request('/api/audit',manager);assert.equal(own.status,200);const events=await own.json();assert.ok(events.some(x=>x.target==='private-alpha'));assert.ok(!events.some(x=>x.target==='private-beta'))
  const other=await request('/api/audit',foreign);assert.equal(other.status,200);assert.ok(!(await other.json()).some(x=>x.target==='private-alpha'));findings.push({case:'cross-tenant audit disclosure',expected:'no foreign event',observed:'no foreign event'})
  await check('unauthenticated audit',request('/api/audit'),401)
  await check('employee elevation',request('/api/audit',employee),403)
  await check('stored digest replay',request('/api/models',sha(manager)),401)
  await check('SQL-like login injection',request('/api/login',null,{tenant:"alpha' OR '1'='1",username:'manager',password}),401)
  await check('privileged body size exhaustion',request('/api/research/run',manager,{padding:'x'.repeat(130000)}),413)
  await check('wrong content type',request('/api/research/run',manager,{}, {'content-type':'text/plain'}),415)
  const root=await request('/');assert.equal(root.status,200);assert.match(root.headers.get('content-security-policy'),/script-src 'self'/);assert.equal(root.headers.get('x-frame-options'),'DENY');await root.arrayBuffer();findings.push({case:'script and framing policy',expected:'self and DENY',observed:'self and DENY'})
  s.run('UPDATE users SET active=0 WHERE id=?',a);await check('revoked active user replay',request('/api/models',manager),401)
  assert.equal(s.verifyAudit('alpha').invalid,0)
  console.log(JSON.stringify({capabilityId:'TITAN-0790',observedCases:findings.length,findings,scope:'Authorized self-assessment on isolated real HTTP application; no independent assessor, network perimeter or production pentest certification'}))
 }finally{server.closeAllConnections();server.close();await once(server,'close');s.close()}
})
