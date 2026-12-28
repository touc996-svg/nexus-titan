import {openStore} from './store.mjs'
import {workOnce} from './runtime.mjs'
const s=openStore();let stop=false;process.on('SIGTERM',()=>stop=true);process.on('SIGINT',()=>stop=true)
try{while(!stop){if(!await workOnce(s))await new Promise(r=>setTimeout(r,350))}}finally{s.close()}
