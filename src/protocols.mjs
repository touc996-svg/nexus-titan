import {randomUUID} from 'node:crypto'
import {requireAccess,ApiError} from './errors.mjs'
const maxBytes=131072
function endpoint(value){requireAccess(typeof value==='string'&&value.length<200,'peer_not_configured',409);let u;try{u=new URL(value)}catch{throw new ApiError('peer_url_invalid')}
// Admin-provided configuration only. No user-supplied destinations, redirects, DNS or billable remote peers.
 requireAccess(u.protocol==='http:'&&u.hostname==='127.0.0.1'&&u.port&&!u.username&&!u.password&&!u.search&&!u.hash,'peer_loopback_required',403);return u
}
async function boundedResponse(response){
 requireAccess(response.ok,'peer_http_error',502);const reader=response.body?.getReader();requireAccess(reader,'empty_peer_response',502);const parts=[];let n=0
 try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;requireAccess(n<=maxBytes,'peer_response_limit',502);parts.push(value)}}finally{await reader.cancel().catch(()=>{})}
 try{return JSON.parse(Buffer.concat(parts).toString())}catch{throw new ApiError('peer_invalid_json',502)}
}
async function rpc(url,method,params={},headers={},signal){
 const id=randomUUID(),r=await fetch(url,{method:'POST',headers:{'content-type':'application/json','accept':'application/json, text/event-stream',...headers},body:JSON.stringify({jsonrpc:'2.0',id,method,params}),redirect:'error',signal:AbortSignal.any([AbortSignal.timeout(5000),...(signal?[signal]:[])])})
 requireAccess(r.headers.get('content-type')?.includes('application/json'),'peer_json_transport_required',502)
 const body=await boundedResponse(r);requireAccess(body.jsonrpc==='2.0'&&body.id===id&&!body.error&&body.result!==undefined,'peer_rpc_error',502)
 return {result:body.result,session:r.headers.get('mcp-session-id')}
}
const config=()=>({mcp:process.env.TITAN_MCP_PEER_URL,a2a:process.env.TITAN_A2A_PEER_URL,tools:(process.env.TITAN_MCP_READ_TOOLS||'').split(',').filter(Boolean)})
export function integrationStatus(){const c=config();return {mcpConfigured:!!c.mcp,a2aConfigured:!!c.a2a,scope:'Administrator-configured literal loopback only. JSON-response MCP HTTP subset and A2A JSON-RPC subset. No paid services, remote network access or commercial mutations.'}}
export async function mcpRead({tool,args,confirm},options=config()){
 requireAccess(confirm===true,'explicit_confirmation_required',403)
 requireAccess(typeof tool==='string'&&options.tools.includes(tool)&&args&&typeof args==='object'&&!Array.isArray(args),'tool_denied',403)
 const url=endpoint(options.mcp),version='2025-03-26',init=await rpc(url,'initialize',{protocolVersion:version,capabilities:{},clientInfo:{name:'NEXUS TITAN',version:'0.2.0'}},{})
 requireAccess(init.result.protocolVersion===version&&init.result.capabilities?.tools,'mcp_negotiation_failed',502)
 const headers={'MCP-Protocol-Version':version,...(init.session?{'Mcp-Session-Id':init.session}:{})}
 const notice=await fetch(url,{method:'POST',headers:{...headers,'content-type':'application/json','accept':'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'}),redirect:'error',signal:AbortSignal.timeout(5000)});requireAccess(notice.ok,'mcp_initialization_failed',502);await notice.body?.cancel()
 const found=await rpc(url,'tools/list',{},headers)
 const item=found.result.tools?.find(x=>x.name===tool)
 requireAccess(item&&item.annotations?.readOnlyHint===true,'tool_not_readonly',403)
 // Conservative object-only JSON Schema subset: reject unsupported schema keywords, unknown properties and invalid types.
 const schema=item.inputSchema;requireAccess(schema?.type==='object'&&schema.additionalProperties===false&&Object.keys(schema).every(k=>['type','properties','required','additionalProperties','description'].includes(k)),'unsupported_tool_schema',409)
 for(const [k,v] of Object.entries(args)){const p=schema.properties?.[k];requireAccess(p&&Object.keys(p).every(z=>['type','description'].includes(z))&&['string','number','integer','boolean'].includes(p.type),'tool_schema_invalid');requireAccess(p.type==='integer'?Number.isInteger(v):typeof v===p.type,'tool_argument_type')}
 requireAccess((schema.required||[]).every(k=>Object.hasOwn(args,k)),'tool_argument_required')
 const call=await rpc(url,'tools/call',{name:tool,arguments:args},headers);requireAccess(!call.result.isError,'mcp_tool_error',502)
 return {protocolVersion:version,tool,result:call.result,scope:'Explicitly approved read-only loopback tool. Peer is trusted administrator-configured service; readOnlyHint is not a cryptographic guarantee.'}
}
export async function a2aMessage({text,confirm},options=config()){
 requireAccess(confirm===true,'explicit_confirmation_required',403);requireAccess(typeof text==='string'&&text.length>0&&text.length<=2000,'invalid_message')
 const origin=endpoint(options.a2a),cardUrl=new URL('/.well-known/agent-card.json',origin);const card=await boundedResponse(await fetch(cardUrl,{redirect:'error',signal:AbortSignal.timeout(5000)}))
 requireAccess(typeof card.name==='string'&&typeof card.protocolVersion==='string'&&typeof card.url==='string','invalid_agent_card',502)
 const remote=endpoint(card.url);requireAccess(remote.origin===origin.origin&&remote.pathname===origin.pathname,'agent_endpoint_mismatch',403)
 const messageId=randomUUID(),r=await rpc(remote,'message/send',{message:{kind:'message',messageId,role:'user',parts:[{kind:'text',text}]}},{})
 return {agent:card.name,protocolVersion:card.protocolVersion,messageId,result:r.result,scope:'Explicitly confirmed loopback message. No autonomous downstream execution authorization.'}
}
