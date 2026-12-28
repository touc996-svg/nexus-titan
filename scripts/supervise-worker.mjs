import {spawn} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {once} from 'node:events'
const worker=fileURLToPath(new URL('../src/worker.mjs',import.meta.url))
export async function supervise({signal,maxRestarts=2,delayMs=250,onSpawn=()=>{}}={}){
 if(!Number.isInteger(maxRestarts)||maxRestarts<0||maxRestarts>5||!Number.isInteger(delayMs)||delayMs<100||delayMs>5000)throw Error('supervisor_bounds')
 let attempts=0
 while(!signal?.aborted){
  attempts++
  const child=spawn(process.execPath,[worker],{stdio:['ignore','inherit','inherit']})
  const stop=()=>child.kill('SIGTERM')
  signal?.addEventListener('abort',stop,{once:true})
  onSpawn(child.pid,attempts)
  if(signal?.aborted)stop()
  let exit
  try{exit=await once(child,'exit')}finally{signal?.removeEventListener('abort',stop)}
  if(signal?.aborted)return {attempts,stopped:true}
  if(exit[0]===0)return {attempts,stopped:true}
  if(attempts>maxRestarts)return {attempts,stopped:false,exhausted:true}
  await new Promise(r=>setTimeout(r,delayMs))
 }
 return {attempts,stopped:true}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const controller=new AbortController()
 process.on('SIGTERM',()=>controller.abort());process.on('SIGINT',()=>controller.abort())
 const result=await supervise({signal:controller.signal,onSpawn:(pid,attempt)=>console.log(JSON.stringify({workerPid:pid,attempt}))})
 console.log(JSON.stringify(result));if(result.exhausted)process.exitCode=1
}
