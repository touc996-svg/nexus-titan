// Explicit local streaming recognition through a stateful Vosk adapter.
// No audio or transcript persists. Provider sessions are short-lived and tenant/actor bound.
import {randomUUID} from 'node:crypto'
import {requireAccess,ApiError} from './errors.mjs'
import {sha} from './store.mjs'
const sessions=new Map(),requests=new Map()
const TTL=45000
function configuration(){
 if(!['YES_LOCAL_VOSK','YES_LOCAL_COMMAND_ASR'].includes(process.env.TITAN_STREAM_ASR_ENABLE))return null
 let url;try{url=new URL(process.env.TITAN_STREAM_ASR_URL)}catch{return null}
 if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!url.port||url.pathname!=='/'||url.search||url.hash||url.username||url.password)return null
 const model=process.env.TITAN_STREAM_ASR_MODEL
 if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,80}$/.test(model||''))return null
 return {url,model,mode:process.env.TITAN_STREAM_ASR_ENABLE}
}
export function streamingStatus(){const c=configuration();return {configured:!!c,model:c?.model??null,mode:c?.mode??null,verified:false,scope:'Configured stateful local adapter; no hardware or accuracy claim.'}}
async function peer(c,op,payload,signal){
 try{
 const r=await fetch(new URL('/v1/stream/'+op,c.url),{method:'POST',redirect:'error',signal:AbortSignal.any([AbortSignal.timeout(5000),...(signal?[signal]:[])]),headers:{'content-type':'application/json'},body:JSON.stringify(payload)})
 requireAccess(r.ok&&r.headers.get('content-type')?.includes('application/json'),'stream_peer_error',502)
 const reader=r.body.getReader(),parts=[];let n=0
 try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;requireAccess(n<=16000,'stream_response_limit',502);parts.push(value)}}finally{await reader.cancel().catch(()=>{})}
 return JSON.parse(Buffer.concat(parts).toString('utf8'))
 }catch(e){if(e.status)throw e;throw new ApiError('stream_peer_unavailable',502)}
}
const owner=(u,token)=>sha([u.tenant,u.id,token])
function reap(now){for(const [id,r] of sessions)if(r.expires<=now&&!r.busy){sessions.delete(id);void peer(r.config,'cancel',{id}).catch(()=>{})}for(const [id,r] of requests)if(r.until<=now)requests.delete(id)}
function pcm(input){
 requireAccess(typeof input==='string'&&input.length<=44000&&/^[A-Za-z0-9+/]+={0,2}$/.test(input),'stream_audio_format')
 const b=Buffer.from(input,'base64');requireAccess(b.toString('base64')===input&&b.length>=320&&b.length<=32000&&b.length%2===0,'stream_audio_format')
 return b
}
export async function streamingSpeech(s,u,token,op,b,signal){
 requireAccess(['manager','engineer'].includes(u.role),'engineering_role_required',403)
 const now=Date.now();reap(now);const who=owner(u,token)
 if(op==='start'){
  requireAccess(b.confirm===true&&b.language==='auto','stream_consent_or_language_required',403)
  const c=configuration();requireAccess(c,'stream_asr_not_configured',409)
  const w=requests.get(u.tenant)||{until:now+60000,total:0}
  requireAccess(w.total<6&&requests.size<1000&&sessions.size<4&&![...sessions.values()].some(x=>x.tenant===u.tenant),'stream_capacity',429)
  w.total++;requests.set(u.tenant,w)
  const id=randomUUID(),r={id,who,tenant:u.tenant,config:c,expires:now+TTL,seq:0,bytes:0,busy:true}
  sessions.set(id,r)
  try{const reply=await peer(c,'start',{id,model:c.model},signal);requireAccess(reply.id===id&&reply.model===c.model,'stream_peer_identity',502);s.audit(u.tenant,u.id,'speech.stream_started',id);r.busy=false;return {id,model:c.model,maxSeconds:15,chunkLimitBytes:32000}}
  catch(e){sessions.delete(id);void peer(c,'cancel',{id}).catch(()=>{});throw e}
 }
 requireAccess(typeof b.id==='string'&&sessions.get(b.id)?.who===who,'stream_not_found',404)
 const r=sessions.get(b.id)
 if(op==='cancel'){sessions.delete(b.id);void peer(r.config,'cancel',{id:b.id}).catch(()=>{});s.audit(u.tenant,u.id,'speech.stream_cancelled',b.id);return {cancelled:true}}
 requireAccess(!r.busy&&r.expires>now,'stream_busy_or_expired',409)
 requireAccess(op==='chunk'||op==='finish','stream_operation',404)
 requireAccess(Number.isInteger(b.sequence)&&b.sequence===r.seq,'stream_sequence',409)
 let raw;if(op==='chunk'){raw=pcm(b.audio);requireAccess(r.bytes+raw.length<=480000,'stream_duration_limit',413)}
 r.busy=true
 try{
  const result=await peer(r.config,op,{id:r.id,sequence:r.seq,...(raw?{audio:b.audio}:{})},signal)
  requireAccess(sessions.get(r.id)===r,'stream_cancelled',409)
  requireAccess(result.id===r.id&&result.sequence===r.seq&&typeof result.text==='string'&&result.text.length<=4000&&result.final===(op==='finish'),'stream_peer_response',502)
  if(raw)r.bytes+=raw.length
  const receipt={id:r.id,sequence:r.seq++,text:result.text,final:result.final,model:r.config.model,durationMs:r.bytes/32}
  if(result.final){sessions.delete(r.id);s.audit(u.tenant,u.id,'speech.stream_completed',sha({id:r.id,durationMs:receipt.durationMs,output:sha(result.text)}))}
  return receipt
 }catch(e){sessions.delete(r.id);void peer(r.config,'cancel',{id:r.id}).catch(()=>{});throw e}
 finally{r.busy=false}
}
