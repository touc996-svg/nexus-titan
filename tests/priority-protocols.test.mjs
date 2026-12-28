import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {randomBytes,randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openStore,createUser,sha} from '../src/store.mjs'
import {titanServer} from '../src/server.mjs'
import {mcpRead,mcpDiscover,a2aMessage} from '../src/protocols.mjs'
let peer,server,s,dir,origin,base,manager,engineer,foreign,options,mode='normal',calls=[],task
const token='synthetic-peer-token-not-production',password='Synthetic priority protocol strong password'
const receipt=(id,output)=>console.log(JSON.stringify({capabilityId:'TITAN-'+id,output}))
const envKeys=['TITAN_MCP_PEER_URL','TITAN_MCP_READ_TOOLS','TITAN_A2A_PEER_URL','TITAN_A2A_PEER_TOKEN','TITAN_INTEGRATION_TENANT'],old=Object.fromEntries(envKeys.map(k=>[k,process.env[k]]))
const schema={type:'object',properties:{a:{type:'integer'},b:{type:'integer'}},required:['a','b'],additionalProperties:false}
before(async()=>{
 peer=createServer(async(req,res)=>{
  if(req.url==='/.well-known/agent-card.json'){res.setHeader('content-type','application/json');return res.end(JSON.stringify({name:'Local test peer',protocolVersion:'0.3.0',url:origin+'/a2a'}))}
  let raw='';for await(const chunk of req)raw+=chunk
  const p=JSON.parse(raw);calls.push(p.method)
  if(p.method==='notifications/initialized'){res.writeHead(202);return res.end()}
  let result
  if(p.method==='initialize')result={protocolVersion:mode==='version'?'unsupported':'2025-03-26',capabilities:{tools:{}}}
  if(p.method==='tools/list')result={tools:[{name:'sum',annotations:{readOnlyHint:true},inputSchema:schema},{name:'unsafe',annotations:{readOnlyHint:false},inputSchema:schema},{name:'complex',annotations:{readOnlyHint:true},inputSchema:{...schema,properties:{a:{type:'integer',minimum:5}}}}]}
  if(p.method==='tools/call'){
   if(mode==='stall'){res.writeHead(200,{'content-type':'text/event-stream'});res.write(': waiting\n\n');return}
   if(mode==='redirect'){res.writeHead(302,{location:origin+'/elsewhere'});return res.end()}
   result={content:[{type:'text',text:String(p.params.arguments.a+p.params.arguments.b)}]}
  }
  if(p.method==='message/send'||p.method==='tasks/get'){
   if(req.headers.authorization!=='Bearer '+token){res.writeHead(401,{'content-type':'application/json'});return res.end('{}')}
   result={kind:'task',id:p.method==='tasks/get'?p.params.id:'fixture-task',contextId:'fixture-context',status:{state:p.method==='tasks/get'?'completed':'working'}}
  }
  const out={jsonrpc:'2.0',id:mode==='wrong-id'&&p.method==='tools/call'?'wrong':p.id,result}
  if(p.method==='tools/call'||p.method==='initialize'||p.method==='tools/list'){
   res.writeHead(200,{'content-type':'text/event-stream','Mcp-Session-Id':'fixture-session'})
   res.write(': progress\r\n\r\n');res.write('data: '+JSON.stringify({jsonrpc:'2.0',method:'notifications/progress',params:{progress:1}})+'\n\n')
   res.write('data: '+JSON.stringify(out).slice(0,20));res.end(JSON.stringify(out).slice(20)+'\n\n')
  }else{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(out))}
 })
 peer.listen(0,'127.0.0.1');await once(peer,'listening');origin='http://127.0.0.1:'+peer.address().port
 options={mcp:origin+'/mcp',tools:['sum','unsafe','complex'],a2a:origin+'/a2a',a2aToken:token}
 Object.assign(process.env,{TITAN_MCP_PEER_URL:options.mcp,TITAN_MCP_READ_TOOLS:options.tools.join(','),TITAN_A2A_PEER_URL:options.a2a,TITAN_A2A_PEER_TOKEN:token,TITAN_INTEGRATION_TENANT:'alpha'})
 dir=mkdtempSync(join(tmpdir(),'titan-peer-'));s=openStore(join(dir,'titan.sqlite'),randomBytes(32).toString('hex'))
 for(const [tenant,username,role] of [['alpha','manager','manager'],['alpha','engineer','engineer'],['beta','manager','manager']])createUser(s,{tenant,username,password,role})
 server=titanServer(s);server.listen(0,'127.0.0.1');await once(server,'listening');base='http://127.0.0.1:'+server.address().port+'/api/'
 manager=(await api('login',{tenant:'alpha',username:'manager',password},null)).token;engineer=(await api('login',{tenant:'alpha',username:'engineer',password},null)).token;foreign=(await api('login',{tenant:'beta',username:'manager',password},null)).token
})
after(async()=>{for(const k of envKeys)if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];server?.closeAllConnections();server?.close();peer?.closeAllConnections();peer?.close();s?.close();if(dir)rmSync(dir,{recursive:true,force:true})})
async function api(path,body,t=manager,expected=200){const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(t?{authorization:'Bearer '+t}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const result=await r.json();assert.equal(r.status,expected,JSON.stringify(result));return result}
const body={tool:'sum',args:{a:4,b:7},confirm:true}
test('TITAN-0278 MCP negotiates pinned version, rejects mismatched peer before listing',async()=>{
 const r=await mcpDiscover({confirm:true},options);assert.equal(r.protocolVersion,'2025-03-26')
 mode='version';calls=[];try{await assert.rejects(mcpDiscover({confirm:true},options),/mcp_negotiation_failed/);assert.deepEqual(calls,['initialize'])}finally{mode='normal'}
 receipt('0278',{version:r.protocolVersion,mismatchDeniedBeforeListing:true})
})
test('TITAN-0279 discover approved read-only tools, filter unsupported and mutating schema',async()=>{
 const r=await api('integrations/mcp/discover',{confirm:true});assert.deepEqual(r.tools.map(x=>x.name),['sum'])
 await api('integrations/mcp/discover',{confirm:false},manager,403)
 receipt('0279',{tools:r.tools.map(x=>x.name),unconfirmedDenied:403})
})
test('TITAN-0280 validate full supported tool schema and required properties before invocation',async()=>{
 calls=[];await assert.rejects(mcpRead({...body,args:{a:4}},options),/required/);assert.ok(!calls.includes('tools/call'))
 await assert.rejects(mcpRead({...body,args:{a:4,b:7,extra:1}},options),/schema_invalid/)
 await assert.rejects(mcpRead({...body,tool:'complex'},options),/unsupported_tool_schema/)
 await assert.rejects(mcpRead({...body,args:{a:4,b:7.1}},options),/argument_type/)
 const r=await mcpRead(body,options);assert.equal(r.result.content[0].text,'11');receipt('0280',{valid:'11',requiredExtraUnsupportedTypeRejected:true})
})
test('TITAN-0281 actual HTTP SSE fragmented messages and notifications, mismatched RPC denied',async()=>{
 const r=await mcpRead(body,options);assert.equal(r.transport,'text/event-stream');assert.equal(r.result.content[0].text,'11')
 mode='wrong-id';try{await assert.rejects(mcpRead(body,options),/peer_unexpected_rpc/)}finally{mode='normal'}
 receipt('0281',{transport:r.transport,fragmented:true,mismatchDenied:true})
})
test('TITAN-0283 actual read-only tool call and deny mutating invocation',async()=>{
 const r=await api('integrations/mcp',body);assert.equal(r.result.content[0].text,'11')
 calls=[];await api('integrations/mcp',{...body,tool:'unsafe'},manager,403);assert.ok(!calls.includes('tools/call'))
 receipt('0283',{output:r.result.content[0].text,mutationDenied:403})
})
test('TITAN-0284 stalled stream cancelled by caller, actual completed request remains healthy',async()=>{
 mode='stall';calls=[];const c=new AbortController()
 try{const pending=mcpRead(body,options,c.signal);const start=Date.now();while(!calls.slice(-1).includes('tools/call')){if(Date.now()-start>1000)break;await new Promise(r=>setTimeout(r,5))}assert.equal(calls.at(-1),'tools/call');setTimeout(()=>c.abort(),30);await assert.rejects(pending,/abort/i);assert.ok(Date.now()-start<2000)}finally{mode='normal'}
 assert.equal((await mcpRead(body,options)).result.content[0].text,'11');receipt('0284',{cancelled:true,subsequentRequestHealthy:true,scope:'Local transport abort; no peer-side cancellation acknowledgment.'})
})
test('TITAN-0285 SSRF allows literal pinned loopback only; reject DNS, metadata, alternate notation and redirects',async()=>{
 for(const endpoint of ['http://169.254.169.254:80/','http://localhost:80/','http://2130706433:80/','http://127.0.0.1:80@outside.example/'])await assert.rejects(mcpRead(body,{...options,mcp:endpoint}),/loopback_required/)
 mode='redirect';try{await assert.rejects(mcpRead(body,options))}finally{mode='normal'}
 assert.equal((await mcpRead(body,options)).result.content[0].text,'11');receipt('0285',{literalLoopbackAccepted:true,ssrfVariantsDenied:4,redirectDenied:true})
})
test('TITAN-0288 real manager-only MCP access and denied engineer or unauthenticated requests before dispatch',async()=>{
 calls=[];await api('integrations/mcp',body,engineer,403);await api('integrations/mcp',body,null,401);await api('integrations/mcp',body,foreign,403);assert.equal(calls.length,0)
 delete process.env.TITAN_INTEGRATION_TENANT;try{await api('integrations/mcp',body,manager,403);assert.equal(calls.length,0)}finally{process.env.TITAN_INTEGRATION_TENANT='alpha'}
 await api('integrations/mcp',body,manager);assert.ok(calls.includes('tools/call'));receipt('0288',{managerAllowed:true,engineer:403,unauthenticated:401,otherTenant:403,missingPinInMultiTenant:403,scope:'Configured process-wide peer bound to one authorized tenant; not remote tenant identity.'})
})
test('TITAN-0289 audit receipt stores digest of actual output; denied invocation creates no receipt',async()=>{
 const r=await api('integrations/mcp',body);assert.equal(r.receipt.outputDigest,sha(r.result));assert.ok(s.get("SELECT id FROM audit WHERE tenant=? AND event='integration.mcp_receipt' AND target=?",'alpha',sha(r.receipt)))
 const before=s.get("SELECT count(*) n FROM audit WHERE tenant=? AND event='integration.mcp_receipt'",'alpha').n
 await api('integrations/mcp',{...body,confirm:false},manager,403);assert.equal(s.get("SELECT count(*) n FROM audit WHERE tenant=? AND event='integration.mcp_receipt'",'alpha').n,before)
 receipt('0289',{verifiedOutputDigest:r.receipt.outputDigest,unauthorizedReceiptAbsent:true})
})
test('TITAN-0291 authorized A2A task submission returns genuine peer task receipt',async()=>{
 task=randomUUID();const r=await api('integrations/a2a',{requestId:task,text:'Synthetic analysis request',confirm:true});assert.equal(r.result.kind,'task');assert.equal(r.receiptId,task)
 await api('integrations/a2a',{text:'unconfirmed',confirm:false},manager,403);receipt('0291',{taskId:r.result.id,state:r.result.status.state,unconfirmedDenied:403})
})
test('TITAN-0292 status query bound to returned peer task and rejects invented receipt',async()=>{
 const r=await api('integrations/a2a/status',{id:task,confirm:true});assert.equal(r.result.status.state,'completed');await api('integrations/a2a/status',{id:randomUUID(),confirm:true},manager,404)
 receipt('0292',{state:r.result.status.state,inventedReceiptDenied:404})
})
test('TITAN-0295 peer bearer authentication verified on actual HTTP; wrong credential denied',async()=>{
 assert.equal((await a2aMessage({text:'fixture',confirm:true},options)).result.status.state,'working')
 await assert.rejects(a2aMessage({text:'fixture',confirm:true},{...options,a2aToken:'incorrect-synthetic-token'}));receipt('0295',{validCredentialAccepted:true,wrongCredentialDenied:true,scope:'Loopback bearer auth; not TLS peer authentication.'})
})
test('TITAN-0296 A2A exchange isolation denies other tenant before peer request',async()=>{
 calls=[];await api('integrations/a2a/status',{id:task,confirm:true},foreign,404);assert.equal(calls.length,0);assert.equal((await api('integrations/a2a/exchanges',undefined,foreign)).length,0);assert.equal((await api('integrations/a2a/exchanges')).length,1);receipt('0296',{crossTenantDenied:404,foreignList:0,ownerList:1})
})
test('TITAN-0300 external execution idempotency reserves before dispatch, exact replay not transmitted, changed replay denied',async()=>{
 calls=[];const r=await api('integrations/a2a',{requestId:task,text:'Synthetic analysis request',confirm:true});assert.equal(r.replayed,true);assert.equal(calls.length,0)
 await api('integrations/a2a',{requestId:task,text:'changed',confirm:true},manager,409);assert.equal(calls.length,0)
 receipt('0300',{exactReplayNoDispatch:true,changedReplayDenied:409,scope:'Local durable reservation; no distributed exactly-once claim.'})
})
