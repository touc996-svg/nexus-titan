// Reproducible, bounded local HTTP load test. No network beyond loopback and no existing DB.
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {performance} from 'node:perf_hooks'
import {platform,arch,cpus,totalmem} from 'node:os'
import {openStore,createUser} from '../src/store.mjs'
import {titanServer} from '../src/server.mjs'
import assert from 'node:assert/strict'
const s=openStore(':memory:',randomBytes(32).toString('hex')),password=randomBytes(16).toString('hex')
createUser(s,{tenant:'load-fixture',username:'engineer',password,role:'engineer'})
const server=titanServer(s);server.listen(0,'127.0.0.1');await once(server,'listening')
try{
 const url='http://127.0.0.1:'+server.address().port
 const login=await fetch(url+'/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({tenant:'load-fixture',username:'engineer',password})});assert.equal(login.status,200)
 const token=(await login.json()).token,concurrency=8,requests=240,times=[];let errors=0
 const start=performance.now()
 await Promise.all(Array.from({length:concurrency},async(_,j)=>{for(let i=j;i<requests;i+=concurrency){const begin=performance.now();try{const r=await fetch(url+'/api/v5/operations',{headers:{authorization:'Bearer '+token},signal:AbortSignal.timeout(5000)});await r.json();if(!r.ok)errors++}catch{errors++}times.push(performance.now()-begin)}}))
 const elapsed=performance.now()-start;times.sort((a,b)=>a-b)
 const p=x=>times[Math.ceil(x*times.length)-1]
 console.log(JSON.stringify({scope:'Local in-memory SQLite authenticated operations endpoint; not model serving, PostgreSQL, WAN or production capacity.',hardware:{platform:platform(),arch:arch(),logicalCpu:cpus().length,cpu:cpus()[0]?.model,memoryBytes:totalmem()},node:process.version,requests,concurrency,errors,elapsedMs:elapsed,requestsPerSecond:requests/(elapsed/1000),p50Ms:p(.5),p95Ms:p(.95),p99Ms:p(.99)},null,2))
 assert.equal(errors,0)
}finally{server.close();await once(server,'close');s.close()}
