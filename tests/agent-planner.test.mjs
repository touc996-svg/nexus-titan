import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {randomBytes,randomUUID} from 'node:crypto'
import {openStore,createUser} from '../src/store.mjs'
import {titanServer} from '../src/server.mjs'
import {workAgentOnce} from '../src/agents.mjs'
test('Bounded local plan proposal: bounded model order, immutable supplied inputs, manager publication, real verification workflow',async()=>{
 const vars=['TITAN_OLLAMA_URL','TITAN_OLLAMA_LOCAL_ONLY','TITAN_OLLAMA_MODEL'],old=Object.fromEntries(vars.map(v=>[v,process.env[v]])),model='qwen-fixture:latest',modelDigest='a'.repeat(64)
 let mode='valid',calls=0,requestBody
 const peer=createServer(async(req,res)=>{res.setHeader('content-type','application/json');if(req.url==='/api/tags')return res.end(JSON.stringify({models:[{name:model,model,digest:modelDigest}]}));let raw='';for await(const c of req)raw+=c;requestBody=JSON.parse(raw);calls++;const output=mode==='valid'?{order:['conversion','constraint']}:mode==='cycle'?{order:['constraint','conversion']}:{order:['conversion','shell']};res.end(JSON.stringify({model,done:true,response:JSON.stringify(output),eval_count:12}))})
 const s=openStore(':memory:',randomBytes(32).toString('hex')),server=titanServer(s)
 try{
 peer.listen(0,'127.0.0.1');await once(peer,'listening');Object.assign(process.env,{TITAN_OLLAMA_URL:'http://127.0.0.1:'+peer.address().port,TITAN_OLLAMA_LOCAL_ONLY:'YES',TITAN_OLLAMA_MODEL:model})
 const password='Planner fixture password!';for(const [tenant,username,role] of [['alpha','engineer','engineer'],['alpha','manager','manager'],['alpha','employee','employee'],['beta','manager','manager']])createUser(s,{tenant,username,password,role})
 server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port+'/api/'
 async function req(path,body,token,status=200){const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body!==undefined?{'content-type':'application/json'}:{}),...(token?{authorization:'Bearer '+token}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});const data=await r.json();assert.equal(r.status,status,JSON.stringify(data).slice(0,400));return data}
 const login=async(tenant,username)=>(await req('login',{tenant,username,password})).token
 const engineer=await login('alpha','engineer'),manager=await login('alpha','manager'),employee=await login('alpha','employee'),foreign=await login('beta','manager')
 const tasks=[{id:'conversion',capabilityId:'TITAN-0116',input:{value:2.5,from:'km',to:'m',privateMarker:'not forwarded'},requires:[]},{id:'constraint',capabilityId:'TITAN-0118',input:{domains:{x:[1,2]},constraints:[{left:{var:'x'},op:'eq',right:{value:2}}]},requires:['conversion']}]
 const body={goal:'Verify conversion before checking constraints',confirm:true,tasks}
 await req('agents/plan',{...body,confirm:false},engineer,403);await req('agents/plan',body,employee,403);await req('agents/plan',body,undefined,401);assert.equal(calls,0)
 await req('agents/plan',{...body,tasks:[{...tasks[0],requires:['constraint']},tasks[1]]},engineer,400);assert.equal(calls,0)
 const proposed=await req('agents/plan',body,engineer);assert.equal(proposed.status,'proposal_only');assert.equal(proposed.modelDigest,modelDigest);assert.deepEqual(proposed.proposedOrder,['conversion','constraint']);assert.equal(requestBody.prompt.includes('privateMarker'),false);assert.equal(requestBody.prompt.includes('not forwarded'),false);assert.equal(proposed.config.nodes[0].args.input.privateMarker,'not forwarded');assert.equal(s.get('SELECT count(*) n FROM agent_definitions').n,0)
 mode='cycle';await req('agents/plan',body,engineer,502);mode='unknown';await req('agents/plan',body,engineer,502);mode='valid'
 const draft=await req('agents',{name:'Model proposed verification',config:proposed.config},engineer,201);await req('agents/'+draft.id+'/publish',{},engineer,403);await req('agents/'+draft.id+'/run',{requestId:randomUUID(),input:{}},engineer,409)
 await req('agents/'+draft.id+'/publish',{},manager);const queued=await req('agents/'+draft.id+'/run',{requestId:randomUUID(),input:{}},engineer,202);assert.equal(await workAgentOnce(s),true)
 const run=await req('agent-runs/'+queued.id,undefined,engineer);assert.equal(run.status,'completed');assert.equal(run.steps[0].result.output.value,2500);assert.deepEqual(run.steps[1].result.output.witness,{x:2});assert.equal(run.report.externalActions,0);await req('agent-runs/'+queued.id,undefined,foreign,404)
 console.log(JSON.stringify({scopeId:'agent-ordering-proposal',scope:'Model response contract fixture, actual approved deterministic task execution',order:proposed.proposedOrder,configDigest:proposed.configDigest,steps:run.steps.map(x=>({node:x.node_id,digest:x.digest})),result:run.status}))
 }finally{for(const k of vars)if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];for(const x of [server,peer]){x.close();await once(x,'close')}s.close()}
})
