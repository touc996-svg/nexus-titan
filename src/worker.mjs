import {openConfiguredStore} from './configured-store.mjs'
import {runWorker} from './worker-service.mjs'
const controller=new AbortController()
process.on('SIGTERM',()=>controller.abort());process.on('SIGINT',()=>controller.abort())
const s=openConfiguredStore()
try{await runWorker(s,{signal:controller.signal,onReady:()=>console.log('TITAN worker ready')})}
finally{s.close()}
