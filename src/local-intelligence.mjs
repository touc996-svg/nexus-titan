import {readLocalReply} from './reply-stream.mjs'
import {requireAccess,ApiError} from './errors.mjs'
import {sha} from './store.mjs'
import {randomUUID} from 'node:crypto'
import {read,put,count,remove,list} from './enterprise-records.mjs'
import {createHash} from 'node:crypto'
import {performance} from 'node:perf_hooks'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const imageScript=fileURLToPath(new URL('../ml/vision_input.py',import.meta.url))
const hash=b=>createHash('sha256').update(b).digest('hex')
const modelPattern=/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,100}$/
function localConfig(kind){
 const asr=kind==='speech',raw=process.env[asr?'TITAN_ASR_URL':'TITAN_OLLAMA_URL'],model=process.env[{text:'TITAN_OLLAMA_MODEL',vision:'TITAN_OLLAMA_VISION_MODEL',embedding:'TITAN_OLLAMA_EMBED_MODEL',speech:'TITAN_ASR_MODEL'}[kind]]
 if(!raw||!model||process.env[asr?'TITAN_ASR_LOCAL_ONLY':'TITAN_OLLAMA_LOCAL_ONLY']!=='YES')return null
 let url;try{url=new URL(raw)}catch{throw new ApiError('local_url_invalid',409)}
 requireAccess(url.protocol==='http:'&&url.hostname==='127.0.0.1'&&url.port&&url.pathname==='/'&&!url.username&&!url.password&&!url.search&&!url.hash,'local_loopback_required',403)
 requireAccess(modelPattern.test(model)&&!/(?:cloud|remote)/i.test(model),'local_model_invalid',409)
 return {url,model}
}
export function localStatus(){return Object.fromEntries(['text','vision','embedding','speech'].map(kind=>{try{const c=localConfig(kind);return [kind,{configured:!!c,model:c?.model??null,verified:false}]}catch{return [kind,{configured:false,model:null,verified:false}]}}))}
export function configuredLocal(kind){const c=localConfig(kind);requireAccess(c,'local_'+kind+'_not_configured',409);return c}
const active=new Set(),windows=new Map()
async function guarded(u,fn){
 const now=Date.now();for(const [k,v] of windows)if(v.until<=now)windows.delete(k)
 const w=windows.get(u.tenant)||{until:now+60000,count:0}
 requireAccess(w.count<20&&windows.size<10000&&!active.has(u.tenant)&&active.size<2,'local_rate_limit',429)
 w.count++;windows.set(u.tenant,w);active.add(u.tenant)
 try{return await fn()}finally{active.delete(u.tenant)}
}
async function jsonPeer(c,path,body,cap=128000,signal){
 try{
 const r=await fetch(new URL(path,c.url),{method:body===undefined?'GET':'POST',redirect:'error',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000),...(body===undefined?{}:body instanceof FormData?{body}:{headers:{'content-type':'application/json'},body:JSON.stringify(body)})})
 requireAccess(r.ok&&r.headers.get('content-type')?.includes('application/json'),'local_upstream_error',502)
 const reader=r.body?.getReader();requireAccess(reader,'local_empty_response',502)
 const parts=[];let size=0;try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;requireAccess(size<=cap,'local_response_limit',502);parts.push(value)}}finally{await reader.cancel().catch(()=>{})}
 try{return JSON.parse(Buffer.concat(parts).toString('utf8'))}catch{throw new ApiError('local_invalid_json',502)}
 }catch(e){if(e.status)throw e;throw new ApiError('local_peer_unavailable',502)}
}
async function identity(c,signal){
 const r=await jsonPeer(c,'/api/tags',undefined,256000,signal)
 const matches=Array.isArray(r.models)?r.models.filter(x=>x.name===c.model||x.model===c.model):[]
 requireAccess(matches.length===1&&typeof matches[0].digest==='string'&&/^[a-f0-9]{64}$/.test(matches[0].digest),'local_model_not_installed',409)
 return matches[0].digest
}
function validatePrompt(prompt,maxTokens){requireAccess(typeof prompt==='string'&&prompt.trim().length>0&&prompt.length<=12000&&Number.isInteger(maxTokens)&&maxTokens>=1&&maxTokens<=256,'local_prompt_or_token_limit')}
export async function generateLocal(u,{kind='text',prompt,maxTokens=128,image,signal,onDelta}){
 requireAccess(kind==='text'||kind==='vision','local_kind');validatePrompt(prompt,maxTokens);const c=configuredLocal(kind)
 return guarded(u,async()=>{
 const started=performance.now(),digest=await identity(c,signal),identified=performance.now()
 let firstChunkMs=null,result
  const payload={model:c.model,prompt,stream:!!onDelta,options:{num_predict:maxTokens,temperature:0},...(image?{images:[image]}:{}),...(onDelta?{keep_alive:'10m'}:{})}
  if(onDelta){
   const deadline=AbortSignal.timeout(20000),bounded=signal?AbortSignal.any([deadline,signal]):deadline
   try{
    const response=await fetch(new URL('/api/generate',c.url),{method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify(payload),signal:bounded})
    result=await readLocalReply(response,{model:c.model,maxTokens,signal:bounded,onDelta:async delta=>{if(firstChunkMs===null)firstChunkMs=performance.now()-started;await onDelta(delta)}})
   }catch(e){if(e.status)throw e;throw new ApiError('local_peer_unavailable',502)}
  }else result=await jsonPeer(c,'/api/generate',payload,256000,signal)
 requireAccess(result.done===true&&result.model===c.model&&typeof result.response==='string'&&result.response.trim()&&result.response.length<=32000&&Number.isInteger(result.eval_count)&&result.eval_count>=0&&result.eval_count<=maxTokens,'local_generate_response',502)
 const generated=performance.now()
 requireAccess(await identity(c,signal)===digest,'local_model_changed',409)
 const verified=performance.now()
 return {provider:'ollama',model:c.model,modelDigest:digest,text:result.response,generatedTokens:result.eval_count,outputDigest:sha(result.response),latencyMs:verified-started,phasesMs:{identity:identified-started,generation:generated-identified,verifyIdentity:verified-generated,...(onDelta?{firstChunkMs}:{})},...(onDelta?{streamed:true,doneReason:result.doneReason}:{}),scope:'Local peer output; configured model identity reported by peer, not independent hardware verification.'}
 })
}
export async function embedLocal(u,inputs,{expectedDigest,signal}={}){
 requireAccess(Array.isArray(inputs)&&inputs.length>=1&&inputs.length<=32&&inputs.every(x=>typeof x==='string'&&x.trim()&&x.length<=1800),'embedding_input_limit')
 const c=configuredLocal('embedding')
 return guarded(u,async()=>{
 const digest=await identity(c,signal);requireAccess(!expectedDigest||digest===expectedDigest,'embedding_model_changed',409)
 const started=performance.now(),r=await jsonPeer(c,'/api/embed',{model:c.model,input:inputs,truncate:false},2_000_000,signal)
 requireAccess(r.model===c.model&&Array.isArray(r.embeddings)&&r.embeddings.length===inputs.length&&r.embeddings.every(v=>Array.isArray(v)&&v.length===768&&v.every(Number.isFinite)&&Math.hypot(...v)>1e-12),'embedding_shape',502)
 requireAccess(await identity(c,signal)===digest,'embedding_model_changed',409)
 return {model:c.model,modelDigest:digest,dimensions:768,vectors:r.embeddings.map(v=>{const n=Math.hypot(...v);requireAccess(Number.isFinite(n),'embedding_norm',502);return v.map(x=>x/n)}),latencyMs:performance.now()-started}
 })
}
function decode64(v,max){requireAccess(typeof v==='string'&&v.length>0&&v.length<=Math.ceil(max/3)*4&&/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(v),'media_base64')
 const raw=Buffer.from(v,'base64');requireAccess(raw.length<=max&&raw.toString('base64')===v,'media_size');return raw}
export function validateImage(v){
 const raw=decode64(v,524288)
 const p=spawnSync(process.env.TITAN_PYTHON||'python3',['-I',imageScript],{input:raw,encoding:'utf8',timeout:5000,maxBuffer:2_000_000})
 requireAccess(!p.error&&p.status===0,'image_invalid_or_decoder_unavailable',400)
 let r;try{r=JSON.parse(p.stdout)}catch{throw new ApiError('image_decoder_invalid',502)}
 const normalized=decode64(r.image,524288)
 return {image:r.image,width:r.width,height:r.height,inputDigest:hash(raw),frameDigest:hash(normalized)}
}
export async function visionAnalyze(s,u,b,signal,onDelta,authorizeCompletion){
 requireAccess(b.confirm===true&&['camera','screen','file'].includes(b.source),'frame_consent_required',403)
 requireAccess(typeof b.frameId==='string'&&/^[a-f0-9-]{36}$/.test(b.frameId),'frame_id')
 requireAccess(Number.isSafeInteger(b.capturedAt)&&Math.abs(Date.now()-b.capturedAt)<=30000,'frame_stale',409)
 requireAccess(typeof b.prompt==='string'&&b.prompt.trim().length>0&&b.prompt.length<=1000,'vision_prompt')
 const started=performance.now(),frame=validateImage(b.image),decoded=performance.now(),result=await generateLocal(u,{kind:'vision',prompt:b.prompt,maxTokens:b.maxTokens??128,image:frame.image,signal,onDelta})
 const receipt={...result,frameId:b.frameId,source:b.source,capturedAt:b.capturedAt,width:frame.width,height:frame.height,inputDigest:frame.inputDigest,frameDigest:frame.frameDigest,receivedAt:Date.now(),mediaPersisted:false,decodeMs:decoded-started,totalLatencyMs:performance.now()-started}
 const traceId=randomUUID(),trace={kind:'vision',frameId:receipt.frameId,source:receipt.source,capturedAt:receipt.capturedAt,receivedAt:receipt.receivedAt,width:receipt.width,height:receipt.height,frameDigest:receipt.frameDigest,inputDigest:receipt.inputDigest,outputDigest:receipt.outputDigest,modelDigest:receipt.modelDigest,mediaPersisted:false,decodeMs:receipt.decodeMs,totalLatencyMs:receipt.totalLatencyMs,providerMs:receipt.latencyMs,phasesMs:receipt.phasesMs}
 authorizeCompletion?.();saveMediaTrace(s,u,traceId,trace,'vision.current_frame')
 return {...receipt,traceId,traceDigest:sha(trace)}
}
export function validateWav(value){
 const b=decode64(value,480044);requireAccess(b.length>=6444&&b.length<=480044&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,16)==='WAVEfmt '&&b.readUInt32LE(4)===b.length-8&&b.readUInt32LE(16)===16&&b.readUInt16LE(20)===1&&b.readUInt16LE(22)===1&&b.readUInt32LE(24)===16000&&b.readUInt32LE(28)===32000&&b.readUInt16LE(32)===2&&b.readUInt16LE(34)===16&&b.toString('ascii',36,40)==='data'&&b.readUInt32LE(40)===b.length-44&&(b.length-44)%2===0,'audio_wav_format')
 return {bytes:b,durationMs:(b.length-44)/32,audioDigest:hash(b)}
}
export async function transcribeLocal(s,u,b,signal){
 requireAccess(b.confirm===true,'audio_consent_required',403);requireAccess(b.language==='auto'||/^[a-z]{2}$/.test(b.language),'audio_language')
 const c=configuredLocal('speech'),wav=validateWav(b.audio)
 return guarded(u,async()=>{
 const form=new FormData();form.append('file',new Blob([wav.bytes],{type:'audio/wav'}),'turn.wav');form.append('model',c.model);form.append('response_format','json');if(b.language!=='auto')form.append('language',b.language)
 const started=performance.now(),r=await jsonPeer(c,'/v1/audio/transcriptions',form,64000,signal)
 requireAccess(typeof r.text==='string'&&r.text.trim().length>0&&r.text.length<=4000,'speech_response_invalid',502)
 const result={text:r.text,model:c.model,durationMs:wav.durationMs,latencyMs:performance.now()-started,audioDigest:wav.audioDigest,outputDigest:sha(r.text),mediaPersisted:false,final:true,scope:'Local turn-based transcription; not streaming speech recognition.'}
 const traceId=randomUUID(),trace={kind:'speech',durationMs:result.durationMs,providerMs:result.latencyMs,audioDigest:result.audioDigest,outputDigest:result.outputDigest,mediaPersisted:false,final:true}
 saveMediaTrace(s,u,traceId,trace,'speech.transcribed')
 return {...result,traceId,traceDigest:sha(trace)}
 })
}

// Only digests and measured timings are persisted. No raw frame/audio or transcript is stored here.
// A bounded FIFO retention policy deletes old trace metadata; peer retention is outside this guarantee.
function saveMediaTrace(s,u,id,trace,event){
 if(!s.enterpriseV5){s.audit(u.tenant,u.id,event,sha(trace));return}
 s.tx(()=>{
  const n=count(s,u.tenant,'media_trace')
  if(n>=1000){const all=list(s,u.tenant,'media_trace',1000);for(const row of all.slice(999))remove(s,u.tenant,'media_trace',row.id)}
  put(s,u.tenant,'media_trace',id,{owner:u.id,trace})
  s.audit(u.tenant,u.id,event,sha(trace))
 })
}
export function mediaTrace(s,u,id){
 requireAccess(typeof id==='string'&&/^[a-f0-9-]{36}$/.test(id),'trace_id')
 const r=read(s,u.tenant,'media_trace',id);requireAccess(r?.data.owner===u.id,'not_found',404)
 return {id,trace:r.data.trace,traceDigest:sha(r.data.trace),scope:'Tenant/actor-bound metadata receipt. No raw media or model output stored in this record; provider truth and retention are not certified.'}
}
export function deleteMediaTrace(s,u,b){
 requireAccess(b.confirm===true,'confirmation_required',403)
 return s.tx(()=>{const r=mediaTrace(s,u,b.id);remove(s,u.tenant,'media_trace',b.id);s.audit(u.tenant,u.id,'media.trace_deleted',r.traceDigest);return {id:b.id,deleted:true,scope:'Deletes live trace metadata only; no stored raw media; historic digest/audit and backups remain.'}})
}
