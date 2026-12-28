import {workAgentOnce} from './agents.mjs'
import {openConfiguredStore} from './configured-store.mjs'
import {workOnce} from './runtime.mjs'
const s=openConfiguredStore();let stop=false;process.on('SIGTERM',()=>stop=true);process.on('SIGINT',()=>stop=true)
try{while(!stop){const model=await workOnce(s),agent=await workAgentOnce(s);if(!model&&!agent)await new Promise(r=>setTimeout(r,350))}}finally{s.close()}
