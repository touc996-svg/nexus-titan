import {workerLoop} from './enterprise-observability.mjs'
import {tickBatch} from './priority-operations.mjs'
import {tickSchedules,tickMLOps} from './enterprise-v5.mjs'
import {workAgentOnce} from './agents.mjs'
import {workOnce} from './runtime.mjs'

// Drain the current operation only. Never claim another operation after a stop.
export async function runWorker(s,{signal,onReady=()=>{}}={}){
 const lifecycle=workerLoop(s)
 const stopped=()=>signal?.aborted===true
 lifecycle.beat('idle',true)
 onReady()
 try{
  while(!stopped()){
   tickSchedules(s)
   if(stopped())break
   tickMLOps(s)
   if(stopped())break
   const model=await workOnce(s)
   if(stopped())break
   const agent=await workAgentOnce(s)
   if(stopped())break
   const batch=tickBatch(s)
   lifecycle.beat(model||agent||batch?'working':'idle')
   if(!model&&!agent&&!batch&&!stopped())await new Promise(resolve=>{
    const timer=setTimeout(done,350)
    function done(){clearTimeout(timer);signal?.removeEventListener('abort',done);resolve()}
    signal?.addEventListener('abort',done,{once:true})
    if(stopped())done()
   })
  }
 }catch(e){lifecycle.beat('error',true);throw e}
 finally{lifecycle.stop()}
}
