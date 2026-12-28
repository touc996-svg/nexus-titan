import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {mcpRead,a2aMessage} from '../src/protocols.mjs'
test('C01 HTTP MCP initialize, initialized notification, list, schema-valid read invocation and unauthorized tool denials',async()=>{
 const calls=[];const peer=createServer(async(req,res)=>{let chunks='';for await(const c of req)chunks+=c;const p=JSON.parse(chunks);calls.push(p.method)
  if(p.method==='notifications/initialized'){res.writeHead(202);return res.end()}
  let result
  if(p.method==='initialize')result={protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'Test peer',version:'1'}}
  else if(p.method==='tools/list')result={tools:[{name:'sum',annotations:{readOnlyHint:true},inputSchema:{type:'object',properties:{a:{type:'number'},b:{type:'number'}},required:['a','b'],additionalProperties:false}},{name:'write',annotations:{readOnlyHint:false}}]}
  else if(p.method==='tools/call')result={content:[{type:'text',text:String(p.params.arguments.a+p.params.arguments.b)}]}
  res.writeHead(200,{'content-type':'application/json','Mcp-Session-Id':'fixture-session'});res.end(JSON.stringify({jsonrpc:'2.0',id:p.id,result}))
 })
 peer.listen(0,'127.0.0.1');await once(peer,'listening');const options={mcp:'http://127.0.0.1:'+peer.address().port+'/mcp',tools:['sum','write']}
 try{const r=await mcpRead({tool:'sum',args:{a:8,b:9},confirm:true},options);assert.equal(r.result.content[0].text,'17');assert.deepEqual(calls,['initialize','notifications/initialized','tools/list','tools/call'])
  await assert.rejects(mcpRead({tool:'sum',args:{a:8,b:'9'},confirm:true},options),/tool_argument_type/)
  await assert.rejects(mcpRead({tool:'write',args:{},confirm:true},options),/tool_not_readonly/)
  await assert.rejects(mcpRead({tool:'sum',args:{a:8,b:9},confirm:false},options),/explicit_confirmation/)
  await assert.rejects(mcpRead({tool:'sum',args:{a:8,b:9},confirm:true},{mcp:'http://169.254.169.254:80',tools:['sum']}),/loopback_required/)
 }finally{await new Promise(r=>peer.close(r))}
})
test('C02 HTTP A2A agent-card discovery and authorized JSON-RPC message; endpoint mismatch and missing confirmation denied',async()=>{
 let origin,wrong=false;const peer=createServer(async(req,res)=>{res.setHeader('content-type','application/json')
 if(req.url==='/.well-known/agent-card.json')return res.end(JSON.stringify({name:'Fixture peer',protocolVersion:'0.3.0',url:wrong?'http://127.0.0.1:9/a2a':origin+'/a2a'}))
 let text='';for await(const c of req)text+=c;const p=JSON.parse(text);assert.equal(p.method,'message/send');res.end(JSON.stringify({jsonrpc:'2.0',id:p.id,result:{kind:'message',role:'agent',parts:[{kind:'text',text:'received: '+p.params.message.parts[0].text}]}}))
 });peer.listen(0,'127.0.0.1');await once(peer,'listening');origin='http://127.0.0.1:'+peer.address().port
 try{const config={a2a:origin+'/a2a'};assert.equal((await a2aMessage({text:'test',confirm:true},config)).result.parts[0].text,'received: test');await assert.rejects(a2aMessage({text:'test',confirm:false},config),/explicit_confirmation/);wrong=true;await assert.rejects(a2aMessage({text:'test',confirm:true},config),/agent_endpoint_mismatch/)}finally{await new Promise(r=>peer.close(r))}
})
