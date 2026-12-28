// Browser only reads bounded, authenticated same-origin reply events.
export async function readReplyEvents(response,{signal,onDelta}){
 if(!response.ok){const r=await response.json();throw Error(r.error||'Local request failed')}
 if(!response.headers.get('content-type')?.includes('application/x-ndjson'))throw Error('Unexpected reply stream')
 const reader=response.body?.getReader();if(!reader)throw Error('Reply stream unavailable')
 const decoder=new TextDecoder('utf-8',{fatal:true})
 let buffer='',text='',result=null,bytes=0,frames=0
 const consume=line=>{
  if(!line.trim())return
  if(result||++frames>4096)throw Error('Invalid reply stream')
  const event=JSON.parse(line)
  signal?.throwIfAborted()
  if(event.type==='error')throw Error(event.error||'Reply interrupted')
  if(event.type==='delta'&&event.provisional===true&&typeof event.delta==='string'&&event.delta.length){
   text+=event.delta;if(text.length>32000)throw Error('Reply exceeds limit');onDelta(event.delta,text);return
  }
  if(event.type==='complete'&&event.result?.streamed===true&&event.result.text===text&&text.trim()){result=event.result;return}
  throw Error('Invalid reply event')
 }
 try{
  for(;;){signal?.throwIfAborted();const {done,value}=await reader.read();if(done)break
   bytes+=value.byteLength;if(bytes>384000)throw Error('Reply exceeds limit')
   buffer+=decoder.decode(value,{stream:true})
   let n;while((n=buffer.indexOf('\n'))!==-1){const line=buffer.slice(0,n);buffer=buffer.slice(n+1);consume(line)}
   if(buffer.length>96000)throw Error('Reply exceeds limit')
  }
  buffer+=decoder.decode();if(buffer.trim())consume(buffer)
  if(!result)throw Error('Reply incomplete; no turn saved')
  signal?.throwIfAborted();return result
 }finally{await reader.cancel().catch(()=>{})}
}
// A sentence is released only when the punctuation boundary has been observed.
// The unsent remainder is played after the verified final event.
export function sentenceQueue(emit){
 let tail=''
 return {push(delta){tail+=delta;let m;while((m=/^([\s\S]*?[.!?。！？](?:["”')\]]*)\s+)/.exec(tail))){const sentence=m[1].trim();tail=tail.slice(m[0].length);if(sentence)emit(sentence)}},finish(){if(tail.trim())emit(tail.trim());tail=''}}
}
// Wait for a genuinely new presented frame where the browser supports it.
// No camera frame is added to history or sent by this helper.
export function waitForFreshFrame(video,signal,timeoutMs=1200){
 if(signal.aborted)return Promise.reject(Error('Capture cancelled.'))
 if(video.readyState<2||video.paused||video.ended)return Promise.reject(Error('Camera or screen is not presenting a frame yet.'))
 if(typeof video.requestVideoFrameCallback!=='function')return Promise.resolve(false)
 return new Promise((resolve,reject)=>{
  let id=null,timer=null
  const cleanup=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);if(id!==null)video.cancelVideoFrameCallback?.(id)}
  const abort=()=>{cleanup();reject(Error('Capture cancelled.'))}
  signal.addEventListener('abort',abort,{once:true})
  timer=setTimeout(()=>{cleanup();reject(Error('No fresh frame received. Check camera, lighting or screen permission.'))},timeoutMs)
  id=video.requestVideoFrameCallback(()=>{id=null;cleanup();resolve(true)})
 })
}
export function frameTooDark(rgba){
 if(!rgba?.length)return true
 let total=0,min=255,max=0,n=0
 for(let i=0;i<rgba.length;i+=4){const y=.2126*rgba[i]+.7152*rgba[i+1]+.0722*rgba[i+2];total+=y;min=Math.min(min,y);max=Math.max(max,y);n++}
 return total/n<8&&max-min<12
}
