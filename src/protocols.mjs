import {randomUUID} from 'node:crypto'
import {requireAccess,ApiError} from './errors.mjs'
const maxBytes=131072,version='2025-03-26'
function endpoint(value){requireAccess(typeof value==='string'&&value.length<200,'peer_not_configured',409);let u;try{u=new URL(value)}catch{throw new ApiError('peer_url_invalid')}
 // Admin-provided, literal loopback only. Reject redirects, DNS, userinfo and billable peers.
 requireAccess(/^http:\/\/127\.0\.0\.1:\d+(?:\/|$)/.test(value)&&u.protocol==='http:'&&u.hostname==='127.0.0.1'&&u.port&&!u.username&&!u.password&&!u.search&&!u.hash,'peer_loopback_required',403);return u
}
const deadline=(signal,ms=5000)=>AbortSignal.any([AbortSignal.timeout(ms),...(signal?[signal]:[])])
async function boundedResponse(response){
 requireAccess(response.ok,'peer_http_error',502);const reader=response.body?.getReader();requireAccess(reader,'empty_peer_response',502);const parts=[];let n=0
 try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;requireAccess(n<=maxBytes,'peer_response_limit',502);parts.push(value)}}finally{await reader.cancel().catch(()=>{})}
 try{return JSON.parse(Buffer.concat(parts).toString())}catch{throw new ApiError('peer_invalid_json',502)}
}
// Request-scoped SSE: bounded framing, matching response only, never execute peer-initiated requests.
async function sseResponse(response,id){
 requireAccess(response.ok,'peer_http_error',502);const reader=response.body?.getReader();requireAccess(reader,'empty_peer_response',502)
 const decoder=new TextDecoder('utf-8',{fatal:true});let buffer='',size=0,data=[],events=0
 try{
  for(;;){
   const {done,value}=await reader.read();if(done)break;size+=value.length;requireAccess(size<=maxBytes,'peer_response_limit',502);buffer+=decoder.decode(value,{stream:true})
   let nl;while((nl=buffer.indexOf('\n'))>=0){
    const line=buffer.slice(0,nl).replace(/\r$/,'');buffer=buffer.slice(nl+1)
    if(line===''){
     if(!data.length)continue
     requireAccess(++events<=100,'peer_event_limit',502);let msg;try{msg=JSON.parse(data.join('\n'))}catch{throw new ApiError('peer_invalid_json',502)}data=[]
     requireAccess(msg?.jsonrpc==='2.0','peer_rpc_error',502)
     if(Object.hasOwn(msg,'id')){requireAccess(!msg.method&&msg.id===id,'peer_unexpected_rpc',502);return msg}
     requireAccess(typeof msg.method==='string'&&!Object.hasOwn(msg,'result'),'peer_unexpected_rpc',502)
    }else if(line.startsWith('data:'))data.push(line.slice(5).replace(/^ /,''))
   }
  }
  throw new ApiError('peer_missing_response',502)
 }finally{await reader.cancel().catch(()=>{})}
}
async function rpc(url,method,params={},headers={},signal,{sse=false}={}){
 const id=randomUUID(),r=await fetch(url,{method:'POST',headers:{'content-type':'application/json','accept':sse?'application/json, text/event-stream':'application/json',...headers},body:JSON.stringify({jsonrpc:'2.0',id,method,params}),redirect:'error',signal:deadline(signal)})
 const mime=r.headers.get('content-type')?.split(';')[0].trim()
 requireAccess(mime==='application/json'||sse&&mime==='text/event-stream','peer_json_transport_required',502)
 const body=mime==='text/event-stream'?await sseResponse(r,id):await boundedResponse(r)
 requireAccess(body?.jsonrpc==='2.0'&&body.id===id&&!body.error&&body.result!==undefined,'peer_rpc_error',502)
 const session=r.headers.get('mcp-session-id')
 requireAccess(!session||/^[\x21-\x7e]{1,128}$/.test(session),'peer_session_invalid',502)
 return {result:body.result,session,transport:mime}
}
export const integrationConfig=()=>({mcp:process.env.TITAN_MCP_PEER_URL,a2a:process.env.TITAN_A2A_PEER_URL,tools:(process.env.TITAN_MCP_READ_TOOLS||'').split(',').filter(Boolean),a2aToken:process.env.TITAN_A2A_PEER_TOKEN})
export function integrationStatus(){const c=integrationConfig();return {mcpConfigured:!!c.mcp,a2aConfigured:!!c.a2a,a2aAuthenticated:!!c.a2aToken,scope:'Administrator-configured literal loopback only. MCP JSON and request-scoped SSE subset; A2A JSON-RPC subset. No paid services, remote network access or commercial mutations.'}}
function schemaValid(schema){
 const obj=x=>x&&typeof x==='object'&&!Array.isArray(x)
 const safe=k=>typeof k==='string'&&/^[A-Za-z_][A-Za-z0-9_-]{0,63}$/.test(k)&&!['__proto__','constructor','prototype'].includes(k)
 return obj(schema)&&schema.type==='object'&&schema.additionalProperties===false&&Object.keys(schema).every(k=>['type','properties','required','additionalProperties','description'].includes(k))&&obj(schema.properties)&&Object.keys(schema.properties).length<=32&&Object.entries(schema.properties).every(([k,p])=>safe(k)&&obj(p)&&Object.keys(p).every(z=>['type','description'].includes(z))&&['string','number','integer','boolean'].includes(p.type))&&(schema.required===undefined||Array.isArray(schema.required)&&new Set(schema.required).size===schema.required.length&&schema.required.every(k=>safe(k)&&Object.hasOwn(schema.properties,k)))
}
function validateArgs(schema,args){
 requireAccess(schemaValid(schema),'unsupported_tool_schema',409)
 for(const [k,v] of Object.entries(args)){const p=Object.hasOwn(schema.properties,k)?schema.properties[k]:null;requireAccess(p,'tool_schema_invalid');requireAccess(p.type==='integer'?Number.isSafeInteger(v):p.type==='number'?typeof v==='number'&&Number.isFinite(v):typeof v===p.type,'tool_argument_type')}
 requireAccess((schema.required||[]).every(k=>Object.hasOwn(args,k)),'tool_argument_required')
}
async function mcpSession(options,signal){
 const url=endpoint(options.mcp),init=await rpc(url,'initialize',{protocolVersion:version,capabilities:{},clientInfo:{name:'NEXUS TITAN',version:'0.3.0'}},{},signal,{sse:true})
 requireAccess(init.result.protocolVersion===version&&init.result.capabilities?.tools,'mcp_negotiation_failed',502)
 const headers={'MCP-Protocol-Version':version,...(init.session?{'Mcp-Session-Id':init.session}:{})}
 const notice=await fetch(url,{method:'POST',headers:{...headers,'content-type':'application/json','accept':'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'}),redirect:'error',signal:deadline(signal)});requireAccess(notice.ok,'mcp_initialization_failed',502);await notice.body?.cancel()
 const found=await rpc(url,'tools/list',{},headers,signal,{sse:true})
 requireAccess(Array.isArray(found.result.tools)&&found.result.tools.length<=100&&!found.result.nextCursor,'mcp_tool_list_unsupported',502)
 requireAccess(new Set(found.result.tools.map(t=>t?.name)).size===found.result.tools.length,'mcp_duplicate_tool',502)
 return {url,headers,found:found.result.tools,transport:found.transport}
}
export async function mcpDiscover({confirm},options=integrationConfig(),signal){
 requireAccess(confirm===true,'explicit_confirmation_required',403)
 const session=await mcpSession(options,deadline(signal,10000))
 return {protocolVersion:version,transport:session.transport,tools:session.found.filter(x=>options.tools.includes(x?.name)&&x.annotations?.readOnlyHint===true&&schemaValid(x.inputSchema)).map(x=>({name:x.name,inputSchema:x.inputSchema})),scope:'Only configured read-only tools with supported schemas; no external dispatch.'}
}
export async function mcpRead({tool,args,confirm},options=integrationConfig(),signal){
 requireAccess(confirm===true,'explicit_confirmation_required',403)
 requireAccess(typeof tool==='string'&&options.tools.includes(tool)&&args&&typeof args==='object'&&!Array.isArray(args)&&Buffer.byteLength(JSON.stringify(args))<=32000,'tool_denied',403)
 signal=deadline(signal,10000)
 const session=await mcpSession(options,signal),item=session.found.find(x=>x?.name===tool)
 requireAccess(item&&item.annotations?.readOnlyHint===true,'tool_not_readonly',403)
 validateArgs(item.inputSchema,args)
 const call=await rpc(session.url,'tools/call',{name:tool,arguments:args},session.headers,signal,{sse:true});requireAccess(!call.result.isError,'mcp_tool_error',502)
 return {protocolVersion:version,tool,transport:call.transport,result:call.result,scope:'Explicitly approved read-only loopback tool. Peer is trusted administrator-configured service; readOnlyHint is not a cryptographic guarantee.'}
}
function auth(options){
 if(!options.a2aToken)return {}
 requireAccess(typeof options.a2aToken==='string'&&/^[\x21-\x7e]{16,512}$/.test(options.a2aToken),'peer_auth_configuration',409)
 return {Authorization:'Bearer '+options.a2aToken}
}
async function a2aPeer(options,signal){
 const origin=endpoint(options.a2a),cardUrl=new URL('/.well-known/agent-card.json',origin),headers=auth(options)
 const card=await boundedResponse(await fetch(cardUrl,{headers,redirect:'error',signal:deadline(signal)}))
 requireAccess(typeof card.name==='string'&&typeof card.protocolVersion==='string'&&typeof card.url==='string','invalid_agent_card',502)
 const remote=endpoint(card.url);requireAccess(remote.origin===origin.origin&&remote.pathname===origin.pathname,'agent_endpoint_mismatch',403)
 return {remote,card,headers}
}
export async function a2aMessage({text,confirm},options=integrationConfig(),signal){
 requireAccess(confirm===true,'explicit_confirmation_required',403);requireAccess(typeof text==='string'&&text.length>0&&text.length<=2000,'invalid_message')
 signal=deadline(signal,10000);const {remote,card,headers}=await a2aPeer(options,signal)
 const messageId=randomUUID(),r=await rpc(remote,'message/send',{message:{kind:'message',messageId,role:'user',parts:[{kind:'text',text}]}},headers,signal)
 return {agent:card.name,protocolVersion:card.protocolVersion,messageId,result:r.result,scope:'Explicitly confirmed loopback message. No autonomous downstream execution authorization.'}
}
export function a2aTaskId(result){return result?.kind==='task'&&typeof result.id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(result.id)?result.id:null}
export async function a2aTaskStatus(id,options=integrationConfig(),signal){
 requireAccess(typeof id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(id),'invalid_task_id')
 signal=deadline(signal,10000);const {remote,headers}=await a2aPeer(options,signal)
 const {result}=await rpc(remote,'tasks/get',{id},headers,signal)
 requireAccess(a2aTaskId(result)===id&&typeof result.status?.state==='string','a2a_task_mismatch',502)
 return result
}

// Only the governed approval dispatcher calls this operation; never expose directly as a route.
export async function mcpApprovedMutation({tool,args},options=integrationConfig(),signal,beforeCall){
 requireAccess(process.env.TITAN_MCP_MUTATIONS_ENABLE==='YES_LOCAL_APPROVED'&&typeof tool==='string'&&(process.env.TITAN_MCP_MUTATION_TOOLS||'').split(',').includes(tool)&&!options.tools.includes(tool),'mutation_not_enabled',403)
 requireAccess(args&&typeof args==='object'&&!Array.isArray(args)&&Buffer.byteLength(JSON.stringify(args))<=32000,'tool_denied',403)
 signal=deadline(signal,10000)
 const session=await mcpSession(options,signal),item=session.found.find(x=>x?.name===tool)
 requireAccess(item&&item.annotations?.readOnlyHint===false,'mutation_tool_not_declared',403)
 validateArgs(item.inputSchema,args)
 requireAccess(typeof beforeCall==='function','mutation_approval_required',403);beforeCall()
 const call=await rpc(session.url,'tools/call',{name:tool,arguments:args},session.headers,signal,{sse:true})
 requireAccess(!call.result.isError,'mcp_tool_error',502)
 return {tool,result:call.result,transport:call.transport,scope:'Approved local loopback mutation; remote effects not independently inspected beyond peer response.'}
}
