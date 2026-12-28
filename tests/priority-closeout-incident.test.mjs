import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {openStore,createUser,sha} from '../src/store.mjs'
import {put} from '../src/enterprise-records.mjs'
import {titanServer} from '../src/server.mjs'
import {enqueueTraining} from '../src/runtime.mjs'
import {fixture} from '../src/fixture.mjs'
test('TITAN-0789 actual HTTP incident containment revokes affected login, queued work and verifies audit; tenant and role denial',async()=>{
 const s=openStore(':memory:',randomBytes(32).toString('hex')),password='Synthetic incident test password'
 const mk=(t,username,role)=>({tenant:t,role,id:createUser(s,{tenant:t,username,password,role})}),m=mk('alpha','manager','manager'),e=mk('alpha','engineer','engineer'),f=mk('beta','foreign','manager')
 const job=enqueueTraining(s,e,{name:'Synthetic incident queue',input:fixture()})
 const server=titanServer(s);server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port+'/api/'
 const req=async(path,body,token,expected)=>{const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});assert.equal(r.status,expected);return r.json()}
 try{
  const login=(tenant,username)=>req('login',{tenant,username,password},null,200),mt=(await login('alpha','manager')).token,et=(await login('alpha','engineer')).token,ft=(await login('beta','foreign')).token
  put(s,'alpha','stepup',sha(mt),{userId:m.id,expires:Date.now()+60000});put(s,'beta','stepup',sha(ft),{userId:f.id,expires:Date.now()+60000})
  const input={userId:e.id,category:'account_compromise',confirm:true}
  await req('v5/security-incidents/open',input,null,401);await req('v5/security-incidents/open',input,et,403);await req('v5/security-incidents/open',input,ft,404)
  const {id}=await req('v5/security-incidents/open',input,mt,201)
  await req('v5/security-incidents/contain',{id,confirm:true},ft,404)
  const r=await req('v5/security-incidents/contain',{id,confirm:true},mt,200)
  assert.equal(r.receipt.sessionsRevoked,1);assert.equal(r.receipt.jobsCancelled,1)
  await req('jobs',undefined,et,401);await req('login',{tenant:'alpha',username:'engineer',password},null,401)
  assert.equal(s.get('SELECT status FROM jobs WHERE id=?',job.jobId).status,'cancelled')
  await req('v5/security-incidents/contain',{id,confirm:true},mt,409)
  const v=await req('v5/security-incidents/verify',{id,confirm:true},mt,200);assert.equal(v.state,'verified_contained');assert.equal(v.verification.auditInvalid,0)
  await req('jobs',undefined,ft,200)
  console.log(JSON.stringify({capabilityId:'TITAN-0789',output:v.receipt,verified:v.verification,tenantDenied:true,scope:v.scope}))
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));s.close()}
})
