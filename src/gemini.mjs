import {requireAccess,ApiError} from './errors.mjs'
import {sha} from './store.mjs'
import {performance} from 'node:perf_hooks'
function config(){
 const key=process.env.TITAN_GEMINI_API_KEY,model=process.env.TITAN_GEMINI_MODEL,limit=Number(process.env.TITAN_GEMINI_DAILY_REQUESTS)
 if(process.env.TITAN_GEMINI_EXTERNAL_AUTHORIZED!=='YES'||!key||!model)return null
 requireAccess(/^gemini-[a-z0-9.-]{1,75}$/.test(model)&&Number.isInteger(limit)&&limit>=1&&limit<=100,'gemini_operator_config',409)
 return {key,model,limit}
}
export function geminiStatus(){try{const c=config();return {configured:!!c,model:c?.model??null,dailyRequestLimit:c?.limit??null,scope:'External provider; explicit manager consent per request; provider charges may apply; no monetary price guarantee or automatic retry.'}}catch{return {configured:false,reason:'Invalid Gemini operator configuration'}}}
export function geminiRouter(http=fetch){
 let active=false
 return async(s,u,b)=>{
 const c=config();requireAccess(c,'gemini_not_configured',409)
 requireAccess(u.role==='manager'&&b.confirm===true&&b.acceptPotentialCharges===true&&b.model===c.model,'gemini_approval_required',403)
 requireAccess(typeof b.prompt==='string'&&b.prompt.trim().length>0&&b.prompt.length<=4000,'prompt_limit')
 const max=b.maxTokens??128;requireAccess(Number.isInteger(max)&&max>=1&&max<=256,'token_limit')
 requireAccess(!active,'gemini_concurrent_limit',429)
 const day=Math.floor(Date.now()/86400000)*86400000,receipt=sha({tenant:u.tenant,actor:u.id,time:Date.now(),promptDigest:sha(b.prompt),model:c.model})
 // Reserve before any network operation, including failures. Global across tenants and persistent across restart.
 s.tx(()=>{requireAccess(s.get("SELECT count(*) n FROM audit WHERE event='provider.gemini_reserved' AND created>=?",day).n<c.limit,'gemini_daily_limit',429);s.audit(u.tenant,u.id,'provider.gemini_reserved',receipt)})
 active=true;const start=performance.now()
 try{
 const r=await http(new URL('https://generativelanguage.googleapis.com/v1beta/models/'+c.model+':generateContent'),{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),headers:{'content-type':'application/json','x-goog-api-key':c.key},body:JSON.stringify({contents:[{role:'user',parts:[{text:b.prompt}]}],generationConfig:{maxOutputTokens:max,temperature:0,candidateCount:1}})})
 requireAccess(r.ok&&r.headers.get('content-type')?.includes('application/json'),'gemini_upstream_error',502)
 const reader=r.body?.getReader();requireAccess(reader,'gemini_empty_response',502);const parts=[];let bytes=0;try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.length;requireAccess(bytes<=128000,'gemini_response_limit',502);parts.push(value)}}finally{await reader.cancel().catch(()=>{})}
 let data;try{data=JSON.parse(Buffer.concat(parts).toString('utf8'))}catch{throw new ApiError('gemini_invalid_response',502)}
 const candidate=data.candidates?.[0],usage=data.usageMetadata,text=candidate?.content?.parts?.filter(p=>p.thought!==true&&typeof p.text==='string').map(p=>p.text).join('')
 requireAccess(candidate?.finishReason==='STOP'&&typeof text==='string'&&text.length>0&&text.length<=64000&&Number.isInteger(usage?.candidatesTokenCount)&&usage.candidatesTokenCount>=0&&usage.candidatesTokenCount<=max,'gemini_response_invalid',502)
 const outputDigest=sha(text);s.audit(u.tenant,u.id,'provider.gemini',receipt)
 return {provider:'gemini',model:c.model,text,outputDigest,reservation:receipt,generatedTokens:usage.candidatesTokenCount,promptTokens:Number.isInteger(usage.promptTokenCount)?usage.promptTokenCount:null,latencyMs:performance.now()-start,scope:'External model output; not original TITAN training. Provider billing and model behavior not independently verified.',cost:null}
 }catch(e){s.audit(u.tenant,u.id,'provider.gemini_failed',receipt);if(e.status)throw e;throw new ApiError('gemini_unavailable',502)}finally{active=false}
 }
}
