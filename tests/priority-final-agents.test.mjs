import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {openStore,createUser} from '../src/store.mjs'
import {titanServer} from '../src/server.mjs'
import {workAgentOnce} from '../src/agents.mjs'
import {memory} from '../src/knowledge.mjs'
const receipt=(id,output)=>console.log(JSON.stringify({capabilityId:'TITAN-'+id,output}))
let s,server,base,manager,engineer,foreign,ownerId,def
before(async()=>{
 s=openStore(':memory:',randomBytes(32).toString('hex'));const password='Agent final synthetic password'
 for(const [tenant,username,role] of [['alpha','manager','manager'],['alpha','engineer','engineer'],['beta','manager','manager']]){const id=createUser(s,{tenant,username,password,role});if(username==='engineer')ownerId=id}
 server=titanServer(s);server.listen(0,'127.0.0.1');await once(server,'listening');base='http://127.0.0.1:'+server.address().port+'/api/'
 manager=(await req('login',{tenant:'alpha',username:'manager',password},null)).token;engineer=(await req('login',{tenant:'alpha',username:'engineer',password},null)).token;foreign=(await req('login',{tenant:'beta',username:'manager',password},null)).token
})
after(()=>{server?.closeAllConnections();server?.close();s?.close()})
async function req(path,body,token=engineer,expected=200){const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const data=await r.json();assert.equal(r.status,expected,JSON.stringify(data));return data}
test('TITAN-0085 typed scenario task decomposition builds actual bounded executable DAG with independent outputs',async()=>{
 const scenarios=[{a:[[1]],b:[4],x:[2],tolerance:1e-9},{a:[[1]],b:[1],x:[2],tolerance:1e-9}]
 await req('agents/decompose',{scenarios,confirm:false},engineer,403)
 const d=await req('agents/decompose',{scenarios,confirm:true});assert.equal(d.config.nodes.length,3)
 def=(await req('agents',{name:'Scenario decomposition',config:d.config},engineer,201)).id
 await req('agents/'+def+'/publish',{},manager)
 const run=await req('agents/'+def+'/run',{requestId:randomUUID(),input:{}},engineer,202);await workAgentOnce(s)
 const result=await req('agent-runs/'+run.id,undefined);assert.equal(result.status,'completed')
 assert.equal(result.steps.find(x=>x.node_id==='scenario1').result.output.feasible,true)
 assert.equal(result.steps.find(x=>x.node_id==='scenario2').result.output.feasible,false)
 receipt('0085',{nodes:3,actualFeasible:[true,false],proposalConfirmationDenied:403})
})
test('TITAN-0088 manager-approved delegation queues exact immutable workflow as requester, rejects foreign/repeat/unapproved execution',async()=>{
 const id=randomUUID(),r=await req('agents/delegations',{id,definitionId:def,input:{},confirm:true},engineer,201)
 assert.equal(r.state,'pending');assert.equal(s.get('SELECT id FROM agent_runs WHERE id=?',id),undefined)
 await req('agents/delegations/decide',{id,decision:'approve',confirm:true},engineer,403)
 await req('agents/delegations/decide',{id,decision:'approve',confirm:true},foreign,404)
 const d=await req('agents/delegations/decide',{id,decision:'approve',confirm:true},manager)
 assert.equal(d.run.id,id);assert.equal(s.get('SELECT owner FROM agent_runs WHERE id=?',id).owner,ownerId)
 await req('agents/delegations/decide',{id,decision:'approve',confirm:true},manager,409)
 await workAgentOnce(s);assert.equal((await req('agent-runs/'+id,undefined)).status,'completed')
 receipt('0088',{state:'approved',executedAsRequester:true,unapprovedNoJob:true,foreignDenied:404,repeatDenied:409})
})
test('TITAN-0093 agent memory scoped to consent owner and private run, other tenant denied and expired memory fails closed',async()=>{
 const mem=memory(s,{tenant:'alpha',id:ownerId},{op:'save',consent:true,text:'Unique private synthetic agent memory',ttlHours:1})
 const config={toolGrants:['memory','synthesis'],maxCalls:2,timeoutMs:1000,nodes:[{id:'mem',tool:'memory',args:{memoryId:mem.id,confirm:true},dependsOn:[]},{id:'report',tool:'synthesis',args:{},dependsOn:['mem']}]}
 const id=(await req('agents',{name:'Private memory',config},engineer,201)).id;await req('agents/'+id+'/publish',{},manager)
 await req('agents/'+id+'/run',{requestId:randomUUID(),input:{}},engineer,403)
 const r=await req('agents/'+id+'/run',{requestId:randomUUID(),input:{memoryConsent:true}},engineer,202);await workAgentOnce(s)
 const result=await req('agent-runs/'+r.id,undefined);assert.equal(result.steps[0].result.text,'Unique private synthetic agent memory')
 await req('agent-runs/'+r.id,undefined,manager,404);await req('agent-runs/'+r.id,undefined,foreign,404)
 s.run('UPDATE consent_memory SET expires=? WHERE id=?',Date.now()-1,mem.id)
 const expired=await req('agents/'+id+'/run',{requestId:randomUUID(),input:{memoryConsent:true}},engineer,202);await workAgentOnce(s);assert.equal((await req('agent-runs/'+expired.id,undefined)).status,'failed')
 receipt('0093',{ownerRead:true,managerAndForeignDenied:true,unconsentedDenied:true,expiredFailed:true,scope:'Private run output remains encrypted in history; expiry prevents new reads but is not retroactive deletion.'})
})
