// Isolated pure compute worker: no database handle, dynamic code, or network tool.
import {parentPort,workerData,threadId} from 'node:worker_threads'
import {computeResearch} from './research.mjs'
try{
 const started=Date.now(),result=computeResearch(workerData.capabilityId,workerData.input)
 parentPort.postMessage({ok:true,result:{...result,workerThread:threadId,workerStarted:started,workerFinished:Date.now()}})
}catch{parentPort.postMessage({ok:false})}
