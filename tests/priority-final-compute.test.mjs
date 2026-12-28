import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {openStore,createUser} from '../src/store.mjs'
import {titanServer} from '../src/server.mjs'
import {fixture} from '../src/fixture.mjs'
import {workOnce} from '../src/runtime.mjs'
const log=(id,output)=>console.log(JSON.stringify({capabilityId:'TITAN-'+id,output}))
let s,server,base,eng,foreign,employee
before(async()=>{
 s=openStore(':memory:',randomBytes(32).toString('hex'));const password='Synthetic resource password'
 for(const [tenant,username,role] of [['alpha','engineer','engineer'],['alpha','employee','employee'],['beta','engineer','engineer']])createUser(s,{tenant,username,password,role})
 server=titanServer(s);server.listen(0,'127.0.0.1');await once(server,'listening');base='http://127.0.0.1:'+server.address().port+'/api/'
 eng=(await req('login',{tenant:'alpha',username:'engineer',password},null)).token;foreign=(await req('login',{tenant:'beta',username:'engineer',password},null)).token;employee=(await req('login',{tenant:'alpha',username:'employee',password},null)).token
})
after(()=>{server?.closeAllConnections();server?.close();s?.close()})
async function req(path,body,token=eng,expected=200){const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const data=await r.json();assert.equal(r.status,expected,JSON.stringify(data));return data}
const input=()=>{const f=fixture();f.parameters.epochs=8;return f}
const plan=()=>({id:randomUUID(),name:'Budgeted training',input:input(),confirm:true,device:'cpu',maxWorkUnits:1000000,maxActive:1,costCeilingCents:0})
test('TITAN-0269 workload estimate computed from actual validated model and data, invalid shape and employee denied',async()=>{
 const c=input(),q=await req('v5/compute-estimate',{input:c}),expected=25*(80*8*2+24*9*2);assert.equal(q.parameters,25);assert.equal(q.workUnits,expected)
 c.dataset.train[0].x=[1];await req('v5/compute-estimate',{input:c},eng,400);await req('v5/compute-estimate',{input:input()},employee,403)
 log('0269',{workUnits:q.workUnits,expected,parameters:q.parameters,invalidShapeDenied:true,employeeDenied:true})
})
test('TITAN-0270 resource admission schedules actual local job, denies overcapacity and resumes after completion',async()=>{
 const b=plan(),first=await req('v5/compute-queue',b,eng,202)
 await req('v5/compute-queue',plan(),eng,429);await req('v5/compute-queue',{...plan(),maxWorkUnits:1},eng,409)
 assert.equal((await req('v5/compute-queue',b,eng,202)).replayed,true)
 await req('v5/compute-queue',{...b,name:'changed'},eng,409)
 await req('jobs/'+first.jobId,undefined,foreign,404)
 await workOnce(s);assert.equal((await req('jobs/'+first.jobId,undefined)).status,'completed')
 const next=await req('v5/compute-queue',plan(),eng,202);await workOnce(s);assert.equal((await req('jobs/'+next.jobId,undefined)).status,'completed')
 log('0270',{first:'completed',second:'completed',overCapacityDenied:429,workBudgetDenied:409,foreignDenied:404,replayNoDuplicate:true})
})
test('TITAN-0378 local cost ceiling admission rejects nonzero budget or remote GPU before queue creation',async()=>{
 const before=s.get('SELECT count(*) n FROM jobs').n
 await req('v5/compute-queue',{...plan(),device:'remote-gpu'},eng,403);await req('v5/compute-queue',{...plan(),costCeilingCents:1},eng,403);await req('v5/compute-queue',{...plan(),confirm:false},eng,403)
 assert.equal(s.get('SELECT count(*) n FROM jobs').n,before)
 const a=await req('v5/compute-queue',plan(),eng,202);assert.equal(a.authorizedProviderCostCents,0);await workOnce(s)
 log('0378',{acceptedProviderCostCents:0,remoteAndNonzeroDenied:true,noJobsFromDenied:true,scope:'Local zero external-provider budget; no electricity or total operating cost guarantee.'})
})
