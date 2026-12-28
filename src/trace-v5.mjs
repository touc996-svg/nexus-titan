import {randomBytes} from 'node:crypto'
const hex=n=>randomBytes(n).toString('hex')
export function traceExporter(env=process.env){
 const endpoint=env.TITAN_OTLP_HTTP
 // Only allow an explicitly approved local collector with an exact fixed path.
 if(endpoint&&(!/^http:\/\/127\.0\.0\.1:[0-9]{1,5}\/v1\/traces$/.test(endpoint)||env.TITAN_OTLP_LOCAL_CONFIRM!=='YES_LOCAL_COLLECTOR'))throw Error('otlp_local_confirmation_required')
 if(endpoint){const p=Number(new URL(endpoint).port||80);if(p<1024||p>65535)throw Error('otlp_local_port')}
 let pending=0,exported=0,dropped=0,failed=0
 function begin(method){
  const traceId=hex(16),spanId=hex(8),start=BigInt(Date.now())*1000000n,hr=process.hrtime.bigint()
  return {header:'00-'+traceId+'-'+spanId+(endpoint?'-01':'-00'),end(status){
   if(!endpoint)return
   if(pending>=16){dropped++;return}pending++
   const end=start+(process.hrtime.bigint()-hr)
   const span={traceId,spanId,name:'HTTP '+(['GET','POST'].includes(method)?method:'OTHER'),kind:2,startTimeUnixNano:String(start),endTimeUnixNano:String(end),attributes:[{key:'http.response.status_code',value:{intValue:String(status)}}],status:{code:status>=500?2:0}}
   const body={resourceSpans:[{resource:{attributes:[{key:'service.name',value:{stringValue:'nexus-titan'}}]},scopeSpans:[{scope:{name:'titan.http.local'},spans:[span]}]}]}
   fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(1500)}).then(r=>{if(r.ok)exported++;else failed++;return r.body?.cancel()}).catch(()=>{failed++}).finally(()=>pending--)
  }}
 }
 return {begin,status:()=>({configured:Boolean(endpoint),pending,exported,dropped,failed,scope:'Bounded local OTLP/HTTP JSON export; new root spans; no SDK, external collector, distributed propagation or provider tracing certified.'})}
}
