import {spawn} from 'node:child_process'
import {isAbsolute} from 'node:path'
import {fileURLToPath} from 'node:url'
import {ApiError,requireAccess} from './errors.mjs'
import {sha} from './store.mjs'
const active=new Set()
function entry(){const p=process.env.TITAN_TTS_ESPEAK_ENTRY;return process.env.TITAN_TTS_ENABLE==='YES_LOCAL_ESPEAK'&&p&&isAbsolute(p)?p:null}
export const ttsStatus=()=>({configured:!!entry(),engine:'local-espeak-ng-wasm',scope:'Optional operator-installed offline synthesized speech, not a neural voice.'})
export async function synthesizeLocal(s,u,b,signal){
 requireAccess(b.confirm===true,'tts_consent',403)
 requireAccess(typeof b.text==='string'&&b.text.trim()&&b.text.length<=500&&['auto','en','fr','es','de','it','pt'].includes(b.language),'tts_input')
 const path=entry();requireAccess(path,'tts_not_configured',409);requireAccess(!active.size,'tts_busy',429);active.add(u.tenant)
 try{
  const base64=await new Promise((resolve,reject)=>{
   const child=spawn(process.execPath,[fileURLToPath(new URL('../scripts/local-tts-worker.mjs',import.meta.url))],{stdio:['pipe','pipe','ignore'],env:{PATH:process.env.PATH||'',HOME:process.env.HOME||''},signal:AbortSignal.any([AbortSignal.timeout(15000),...(signal?[signal]:[])])})
   let result='';child.stdout.on('data',v=>{result+=v;if(result.length>2_000_000)child.kill()});child.stdin.on('error',()=>{});child.once('error',reject);child.once('close',c=>c===0?resolve(result):reject(Error('tts_failed')));child.stdin.end(JSON.stringify({entry:path,text:b.text,language:b.language==='auto'?'en-us':b.language}))
  }).catch(()=>{throw new ApiError('tts_failed',502)})
  const bytes=Buffer.from(base64,'base64');requireAccess(bytes.length>100&&bytes.length<=1_500_000&&bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WAVE','tts_output',502)
  requireAccess(!signal?.aborted,'tts_cancelled',409);s.audit(u.tenant,u.id,'speech.synthesized',sha(bytes.toString('base64')))
  return {audio:base64,mime:'audio/wav',bytes:bytes.length,engine:'local-espeak-ng-wasm'}
 }finally{active.delete(u.tenant)}
}
