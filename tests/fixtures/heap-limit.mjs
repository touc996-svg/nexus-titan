// Trusted disposable test only. Large ordinary V8 arrays, not external buffers.
import {parentPort} from 'node:worker_threads'
const arrays=[]
for(let i=0;i<30;i++)arrays.push(Array(1024*1024).fill(i+.5))
parentPort.postMessage(arrays.length)
