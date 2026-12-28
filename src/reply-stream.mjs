// Bounded parser for an already-authorized local Ollama generate request.
// Chunks are provisional until a complete result and model identity are verified.
import {once} from 'node:events'
import {ApiError,requireAccess} from './errors.mjs'
export async function readLocalReply(response,{model,maxTokens,onDelta,signal}){
 requireAccess(response.ok&&/^(application\/x-ndjson|application\/ndjson|application\/json)(?:;|$)/i.test(response.headers.get('content-type')||''),'local_stream_upstream_error',502)
 const reader=response.body?.getReader();requireAccess(reader,'local_empty_response',502)
 const decoder=new TextDecoder('utf-8',{fatal:true})
 let text='',buffer='',bytes=0,frames=0,final=null
 const consume=async line=>{
  if(!line.trim())return
  requireAccess(!final&&++frames<=4096&&line.length<=65536,'local_stream_frame_limit',502)
  let f;try{f=JSON.parse(line)}catch{throw new ApiError('local_stream_invalid_json',502)}
  requireAccess(f&&typeof f==='object'&&!Array.isArray(f)&&!f.error&&f.model===model&&typeof f.done==='boolean'&&typeof f.response==='string','local_stream_frame_invalid',502)
  requireAccess(text.length+f.response.length<=32000,'local_response_limit',502)
  signal?.throwIfAborted()
  if(f.response){text+=f.response;await onDelta(f.response)}
  if(f.done){
   requireAccess(text.trim()&&Number.isInteger(f.eval_count)&&f.eval_count>=0&&f.eval_count<=maxTokens,'local_generate_response',502)
   final={response:text,eval_count:f.eval_count,done:true,model,doneReason:f.done_reason==='length'?'length':'stop'}
  }
 }
 try{
  for(;;){
   signal?.throwIfAborted()
   const {done,value}=await reader.read();if(done)break
   bytes+=value.byteLength;requireAccess(bytes<=256000,'local_response_limit',502)
   buffer+=decoder.decode(value,{stream:true})
   let n;while((n=buffer.indexOf('\n'))!==-1){const line=buffer.slice(0,n);buffer=buffer.slice(n+1);await consume(line)}
   requireAccess(buffer.length<=65536,'local_stream_frame_limit',502)
  }
  buffer+=decoder.decode();if(buffer.trim())await consume(buffer)
  requireAccess(final,'local_stream_incomplete',502)
  signal?.throwIfAborted()
  return final
 }catch(e){if(e.status)throw e;throw new ApiError('local_stream_interrupted',502)}
 finally{await reader.cancel().catch(()=>{})}
}


// Stream only to an already authorized HTTP response. Delay headers until the
// first authorized event, so pre-dispatch failures keep their ordinary status.
export async function serveReplyEvents({res,headers,signal,authorize,run}){
 const send=async event=>{
  signal.throwIfAborted();authorize()
  if(!res.headersSent)res.writeHead(200,{...headers,'Content-Type':'application/x-ndjson; charset=utf-8','X-Accel-Buffering':'no'})
  if(!res.write(JSON.stringify(event)+'\n'))await once(res,'drain',{signal})
 }
 try{
  authorize()
  const result=await run(delta=>send({type:'delta',delta,provisional:true}))
  await send({type:'complete',result});res.end()
 }catch(e){
  if(signal.aborted||res.destroyed)return
  if(!res.headersSent)throw e
  res.end(JSON.stringify({type:'error',error:e.status?e.message:'local_stream_failed'})+'\n')
 }
}
