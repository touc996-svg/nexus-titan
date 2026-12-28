import {geminiRouter,geminiStatus} from './gemini.mjs'
import {requireAccess,ApiError} from './errors.mjs'
import {sha} from './store.mjs'
import {performance} from 'node:perf_hooks'
const MAX_BYTES=128000
// Only administrator-approved loopback Ollama endpoint; no model pulling, remote API, or billable provider.
function config(){const raw=process.env.TITAN_OLLAMA_URL,model=process.env.TITAN_OLLAMA_MODEL
 if(!raw||!model||process.env.TITAN_OLLAMA_LOCAL_ONLY!=='YES')return null
 let url;try{url=new URL(raw)}catch{throw new ApiError('ollama_url_invalid',409)}
 requireAccess(url.protocol==='http:'&&url.hostname==='127.0.0.1'&&url.port&&url.pathname==='/'&&!url.username&&!url.password&&!url.search&&!url.hash,'ollama_loopback_required',403)
 requireAccess(/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,100}$/.test(model)&&!/(?:cloud|remote)/i.test(model),'ollama_model_invalid',409)
 return {url,model}
}
export function providerStatus(){try{const c=config();return {ollama:{configured:!!c,model:c?.model??null,scope:'Operator attests local-only model and network isolation; loopback, no automatic download or direct external call.'},gemini:geminiStatus()}}catch{return {ollama:{configured:false,reason:'Invalid operator configuration'},gemini:geminiStatus()}}}
export function providerRouter(){
 const gemini=geminiRouter()
 const active=new Set(),windows=new Map()
 return async(s,u,b)=>{
 if(b.provider==='gemini')return gemini(s,u,b)
 const c=config();requireAccess(c,'ollama_not_configured',409)
 requireAccess(b.provider==='ollama'&&b.confirm===true&&b.model===c.model,'provider_approval_required',403)
 requireAccess(typeof b.prompt==='string'&&b.prompt.trim().length>0&&b.prompt.length<=4000,'prompt_limit')
 const max=b.maxTokens??128;requireAccess(Number.isInteger(max)&&max>=1&&max<=256,'token_limit')
 const now=Date.now();for(const [k,v] of windows)if(v.until<=now)windows.delete(k)
 const limit=windows.get(u.tenant)||{until:now+60000,count:0};requireAccess(limit.count<10&&windows.size<10000&&!active.has(u.tenant)&&active.size<4,'provider_rate_limit',429)
 limit.count++;windows.set(u.tenant,limit);active.add(u.tenant);const t=performance.now()
 try{
 const r=await fetch(new URL('/api/generate',c.url),{method:'POST',headers:{'content-type':'application/json'},redirect:'error',signal:AbortSignal.timeout(20000),body:JSON.stringify({model:c.model,prompt:b.prompt,stream:false,options:{num_predict:max,temperature:0}})})
 requireAccess(r.ok&&r.headers.get('content-type')?.includes('application/json'),'ollama_upstream_error',502)
 const reader=r.body?.getReader();requireAccess(reader,'ollama_empty_response',502);let n=0,parts=[];try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;requireAccess(n<=MAX_BYTES,'ollama_response_limit',502);parts.push(value)}}finally{await reader.cancel().catch(()=>{})}
 let data;try{data=JSON.parse(Buffer.concat(parts).toString('utf8'))}catch{throw new ApiError('ollama_invalid_response',502)}
 requireAccess(data&&data.done===true&&typeof data.response==='string'&&data.response.length<=64000&&data.model===c.model&&Number.isInteger(data.eval_count)&&data.eval_count>=0&&data.eval_count<=max,'ollama_response_invalid',502)
 const digest=sha(data.response);s.audit(u.tenant,u.id,'provider.ollama',digest)
 return {provider:'ollama',model:c.model,text:data.response,outputDigest:digest,generatedTokens:data.eval_count,latencyMs:performance.now()-t,scope:'Third-party model on approved local peer; no claim of original TITAN training or verified model availability.',directExternalRequests:0,peerBillingVerified:false}
 }catch(e){if(e.status)throw e;throw new ApiError('ollama_unavailable',502)}finally{active.delete(u.tenant)}
 }
}
