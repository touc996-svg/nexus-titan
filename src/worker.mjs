import {tickBatch} from './priority-operations.mjs'
import {tickSchedules,tickMLOps} from './enterprise-v5.mjs'
import {workerLoop} from './enterprise-observability.mjs'
import {workAgentOnce} from './agents.mjs'
import {openConfiguredStore} from './configured-store.mjs'
import {workOnce} from './runtime.mjs'
const s=openConfiguredStore();const lifecycle=workerLoop(s);let stop=false;process.on('SIGTERM',()=>stop=true);process.on('SIGINT',()=>stop=true)
try{while(!stop){tickSchedules(s);tickMLOps(s);const model=await workOnce(s),agent=await workAgentOnce(s),batch=tickBatch(s);lifecycle.beat(model||agent||batch?'working':'idle');if(!model&&!agent&&!batch)await new Promise(r=>setTimeout(r,350))}}finally{try{lifecycle.stop()}finally{s.close()}}
