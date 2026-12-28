import test from 'node:test'
import assert from 'node:assert/strict'
import {Worker} from 'node:worker_threads'
import {researchWorkerLimits} from '../src/worker-resource.mjs'
test('TITAN-0271 actual research-worker V8 heap ceiling terminates isolated allocation fixture and parent remains live',async()=>{
 const w=new Worker(new URL('./fixtures/heap-limit.mjs',import.meta.url),{resourceLimits:researchWorkerLimits,execArgv:[]})
 let timer
 try{
  const err=await new Promise((resolve,reject)=>{timer=setTimeout(()=>reject(Error('heap_fixture_timeout')),10000);w.once('error',resolve);w.once('message',()=>reject(Error('ceiling_not_enforced')))})
  assert.equal(err.code,'ERR_WORKER_OUT_OF_MEMORY');assert.equal(researchWorkerLimits.maxOldGenerationSizeMb,64);assert.equal(2+2,4)
  console.log(JSON.stringify({capabilityId:'TITAN-0271',output:{limits:researchWorkerLimits,observedError:err.code,parentAlive:true,scope:'V8 heap/stack only; not native allocations, system memory or production container limits.'}}))
 }finally{clearTimeout(timer);await w.terminate()}
})
