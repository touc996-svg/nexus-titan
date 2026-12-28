import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {randomBytes,randomUUID} from 'node:crypto'
import {openStore,createUser} from '../src/store.mjs'
import {enrollAdmin,totp} from '../src/mfa.mjs'
import {titanServer} from '../src/server.mjs'
test('TITAN-0299 two-person approval changes real peer state once, unapproved, self-approved, revoked config and repeat denied',async()=>{
 const s=openStore(':memory:',randomBytes(32).toString('hex')),password='Mutation synthetic password'
 let peer,server,base,count=0;const envKeys=['TITAN_MCP_MUTATIONS_ENABLE','TITAN_MCP_MUTATION_TOOLS','TITAN_MCP_READ_TOOLS','TITAN_MCP_PEER_URL','TITAN_INTEGRATION_TENANT'],old=Object.fromEntries(envKeys.map(k=>[k,process.env[k]]))
 try{
  peer=createServer(async(req,res)=>{
   let data='';for await(const c of req)data+=c;const p=JSON.parse(data)
   if(p.method==='notifications/initialized'){res.writeHead(202);return res.end()}
   let result
   if(p.method==='initialize')result={protocolVersion:'2025-03-26',capabilities:{tools:{}}}
   if(p.method==='tools/list')result={tools:[{name:'increment_fixture',annotations:{readOnlyHint:false},inputSchema:{type:'object',properties:{amount:{type:'integer'}},required:['amount'],additionalProperties:false}}]}
   if(p.method==='tools/call'){count+=p.params.arguments.amount;result={content:[{type:'text',text:String(count)}]}}
   res.setHeader('content-type','application/json');res.end(JSON.stringify({jsonrpc:'2.0',id:p.id,result}))
  })
  peer.listen(0,'127.0.0.1');await once(peer,'listening')
  Object.assign(process.env,{TITAN_MCP_MUTATIONS_ENABLE:'YES_LOCAL_APPROVED',TITAN_MCP_MUTATION_TOOLS:'increment_fixture',TITAN_MCP_READ_TOOLS:'',TITAN_MCP_PEER_URL:'http://127.0.0.1:'+peer.address().port+'/mcp',TITAN_INTEGRATION_TENANT:'alpha'})
  for(const [tenant,username,role] of [['alpha','manager','manager'],['alpha','engineer','engineer'],['alpha','approver','manager'],['beta','manager','manager']])createUser(s,{tenant,username,password,role})
  const secret='JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',step=Math.floor(Date.now()/30000);enrollAdmin(s,'alpha','approver',secret,totp(secret,step-2),(step-2)*30000)
  server=titanServer(s);server.listen(0,'127.0.0.1');await once(server,'listening');base='http://127.0.0.1:'+server.address().port+'/api/'
  async function req(path,body,t,expected=200){const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(t?{authorization:'Bearer '+t}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const d=await r.json();assert.equal(r.status,expected,JSON.stringify(d));return d}
  const login=async(tenant,username)=>(await req('login',{tenant,username,password,...(username==='approver'?{totp:totp(secret,step-1)}:{})})).token
  const manager=await login('alpha','manager'),eng=await login('alpha','engineer'),second=await login('alpha','approver'),foreign=await login('beta','manager')
  const id=randomUUID(),b={id,tool:'increment_fixture',args:{amount:4},confirm:true}
  await req('integrations/mutations',b,manager,201);assert.equal(count,0)
  await req('integrations/mcp',{tool:b.tool,args:b.args,confirm:true},manager,403)
  await req('integrations/mutations/decide',{id,decision:'approve',confirm:true},manager,403)
  await req('integrations/mutations/decide',{id,decision:'approve',confirm:true},eng,403)
  await req('integrations/mutations/decide',{id,decision:'approve',confirm:true},foreign,403);assert.equal(count,0)
  await req('integrations/mutations/decide',{id,decision:'approve',confirm:true},second,403);await req('v5/stepup',{password,totp:totp(secret,step)},second);process.env.TITAN_MCP_MUTATIONS_ENABLE='NO';await req('integrations/mutations/decide',{id,decision:'approve',confirm:true},second,409);process.env.TITAN_MCP_MUTATIONS_ENABLE='YES_LOCAL_APPROVED'
  const r=await req('integrations/mutations/decide',{id,decision:'approve',confirm:true},second);assert.equal(r.state,'returned');assert.equal(count,4)
  await req('integrations/mutations/decide',{id,decision:'approve',confirm:true},second,409);assert.equal(count,4)
  console.log(JSON.stringify({capabilityId:'TITAN-0299',output:{beforeApproval:0,afterApproval:4,afterReplay:count,independentManager:true,stepUpRequired:true,configChangedDenied:true,scope:'Actual controlled loopback fixture mutation, no paid or commercial external operations.'}}))
 }finally{for(const k of envKeys)if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];server?.closeAllConnections();server?.close();peer?.closeAllConnections();peer?.close();s.close()}
})
test('Restored snapshot quarantines pending consequential requests and uncertain dispatch before workers start',async()=>{
 const {put,read,quarantineRestoredEnterprise}=await import('../src/enterprise-records.mjs')
 const s=openStore(':memory:',randomBytes(32).toString('hex'))
 try{
  const owner=createUser(s,{tenant:'alpha',username:'manager',password:'Synthetic restore password'})
  for(const [kind,state] of [['mutation_approval','pending'],['agent_delegation','pending']])put(s,'alpha',kind,'fixture',{owner,state})
  put(s,'alpha','mutation_approval','uncertain',{owner,state:'dispatching'})
  assert.equal(quarantineRestoredEnterprise(s).paused,3)
  for(const [kind,id] of [['mutation_approval','fixture'],['mutation_approval','uncertain'],['agent_delegation','fixture']])assert.equal(read(s,'alpha',kind,id).data.state,'restore_quarantined')
 }finally{s.close()}
})
