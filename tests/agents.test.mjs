import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {openStore,createUser,sha} from '../src/store.mjs'
import {titanServer} from '../src/server.mjs'
import {workAgentOnce} from '../src/agents.mjs'
import {workOnce} from '../src/runtime.mjs'
import {fixture} from '../src/fixture.mjs'
const password='Agent fixture password!'
let s,server,base,manager,engineer,other,employee
async function req(path,body,token,expect=200){const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(token?{authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const j=await r.json();assert.equal(r.status,expect,JSON.stringify(j).slice(0,250));return j}
before(async()=>{s=openStore(':memory:',randomBytes(32).toString('hex'));for(const [tenant,username,role] of [['alpha','manager','manager'],['alpha','engineer','engineer'],['alpha','employee','employee'],['beta','manager','manager']])createUser(s,{tenant,username,password,role});server=titanServer(s);server.listen(0,'127.0.0.1');await once(server,'listening');base='http://127.0.0.1:'+server.address().port+'/api/'
 const login=async(tenant,username)=>(await req('login',{tenant,username,password})).token
 manager=await login('alpha','manager');engineer=await login('alpha','engineer');employee=await login('alpha','employee');other=await login('beta','manager')
})
after(async()=>{server.close();await once(server,'close');s.close()})
const cfg=()=>({toolGrants:['research','synthesis'],maxCalls:3,timeoutMs:10000,nodes:[
 {id:'estimate',tool:'research',args:{capabilityId:'TITAN-0542',input:{values:[10,12,14,16],alpha:.5,horizon:3}},dependsOn:[],bindings:{}},
 {id:'verify',tool:'research',args:{capabilityId:'TITAN-0545'},dependsOn:['estimate'],bindings:{input:{from:'input',path:['validation']}}},
 {id:'report',tool:'synthesis',args:{},dependsOn:['estimate','verify'],bindings:{}}
]})
const create=(config=cfg(),token=engineer,previous)=>req('agents',{name:'Research workflow',config,...(previous?{previous}:{})},token,201)
const publish=async(config=cfg(),token=engineer,approver=manager)=>{const d=await create(config,token);await req('agents/'+d.id+'/publish',{},approver);return d}
const input={validation:{actual:[1,2,3],lower:[0,1,4],upper:[2,3,5]}}
const queue=(id,token=engineer,requestId=randomUUID(),runInput=input)=>req('agents/'+id+'/run',{requestId,input:runInput},token,202)
test('TITAN-0079 agent definition create: positive persistence, tenant denial and invalid definition',async()=>{const d=await create();const r=await req('agents/'+d.id,undefined,engineer);assert.equal(r.status,'draft');assert.equal(r.revision,1);assert.deepEqual(r.config,cfg());assert.equal(r.digest,sha(r.config));await req('agents/'+d.id,undefined,other,404);await req('agents',{name:'',config:cfg()},engineer,400);await req('agents',{name:'denied',config:cfg()},employee,403)})
test('TITAN-0080 agent version publication: manager approval, immutable revisions and revocation',async()=>{const d=await create();await req('agents/'+d.id+'/run',{requestId:randomUUID(),input},engineer,409);await req('agents/'+d.id+'/publish',{},engineer,403);assert.equal((await req('agents/'+d.id+'/publish',{},manager)).status,'published');const next=await create(cfg(),engineer,d.id);assert.equal(next.revision,2);assert.equal((await req('agents/'+next.id,undefined,engineer)).previous,d.id);await req('agents/'+d.id+'/publish',{},manager,409);await req('agents/'+next.id+'/publish',{},manager);await req('agents/'+d.id+'/revoke',{},manager);assert.equal((await req('agents/'+d.id,undefined,engineer)).status,'revoked')})
test('TITAN-0081 permission manifest explicit allowed tools and unknown grant denied',async()=>{const d=await create();assert.deepEqual((await req('agents/'+d.id,undefined,engineer)).config.toolGrants,['research','synthesis']);const bad=cfg();bad.toolGrants.push('shell');await req('agents',{name:'bad',config:bad},engineer,400)})
test('TITAN-0082 bounded budget allocation rejects impossible timeout and input budgets',async()=>{const d=await create();const r=await req('agents/'+d.id,undefined,engineer);assert.equal(r.config.timeoutMs,10000);await req('agents',{name:'bad',config:{...cfg(),timeoutMs:30000}},engineer,400);await req('agents',{name:'bad',config:{...cfg(),timeoutMs:0}},engineer,400)})
test('TITAN-0084 agent tool grant validation denies ungranted tool and nonexistent target',async()=>{const c=cfg();c.toolGrants=['research'];await req('agents',{name:'bad',config:c},engineer,400);const d=await create();assert.equal((await req('agents/'+d.id,undefined,engineer)).config.nodes[2].tool,'synthesis');await req('agents',{name:'foreign',config:{toolGrants:['model'],maxCalls:1,timeoutMs:1000,nodes:[{id:'predict',tool:'model',dependsOn:[],args:{modelId:randomUUID()},bindings:{}}]}},engineer,409)})
test('TITAN-0086 dependency cycle detection and stable topological order',async()=>{const c=cfg();c.nodes.reverse();const d=await create(c);assert.deepEqual((await req('agents/'+d.id,undefined,engineer)).config.nodes.map(n=>n.id),['estimate','verify','report']);const cycle=cfg();cycle.nodes[0].dependsOn=['report'];await req('agents',{name:'cycle',config:cycle},engineer,400);const missing=cfg();missing.nodes[0].dependsOn=['unknown'];await req('agents',{name:'missing',config:missing},engineer,400)})
test('TITAN-0091 call quota rejects over-budget graph; actual invocation count bounded',async()=>{const c=cfg();c.maxCalls=2;await req('agents',{name:'bad',config:c},engineer,400);const d=await publish(),j=await queue(d.id);await workAgentOnce(s);const r=await req('agent-runs/'+j.id,undefined,engineer);assert.equal(r.status,'completed');assert.equal(r.steps.length,3);assert.equal(s.get("SELECT count(*) n FROM audit WHERE tenant='alpha' AND event='agent.step_completed' AND target LIKE ?",j.id+':%').n,3)})
test('TITAN-0092 execution trace: persisted ordered steps, content digests, network tenant denial',async()=>{const d=await publish(),j=await queue(d.id);assert.equal((await req('agent-runs/'+j.id,undefined,engineer)).status,'queued');await workAgentOnce(s);const r=await req('agent-runs/'+j.id,undefined,engineer);assert.deepEqual(r.steps.map(x=>x.node_id),['estimate','verify','report']);for(const x of r.steps)assert.equal(x.digest,sha(x.result));assert.equal(r.report.externalActions,0);await req('agent-runs/'+j.id,undefined,other,404);console.log(JSON.stringify({capabilityId:'TITAN-0092',status:r.status,trace:r.steps.map(x=>({id:x.node_id,digest:x.digest}))}))})
test('TITAN-0095 dependency handoff passes prior forecast into numerical sum and rejects unauthorized references',async()=>{const c={toolGrants:['research'],maxCalls:2,timeoutMs:10000,nodes:[{id:'forecast',tool:'research',dependsOn:[],args:{capabilityId:'TITAN-0542',input:{values:[10,12,14,16],alpha:.5,horizon:3}},bindings:{}},{id:'check',tool:'research',dependsOn:['forecast'],args:{capabilityId:'TITAN-0509',input:{}},bindings:{'input.values':{from:'forecast',path:['output','forecast']}}}]}
 const d=await publish(c),j=await queue(d.id);await workAgentOnce(s);const r=await req('agent-runs/'+j.id,undefined,engineer);assert.equal(r.status,'completed');assert.deepEqual(r.steps[0].result.output.forecast,[14.25,14.25,14.25]);assert.equal(r.report.final.output.sum,42.75)
 const invalid=structuredClone(c);invalid.nodes[1].dependsOn=[];await req('agents',{name:'bad',config:invalid},engineer,400)
 const missing=structuredClone(c);missing.nodes[1].bindings['input.values'].path=['output','notPresent'];const bad=await publish(missing),job=await queue(bad.id);await workAgentOnce(s);assert.equal((await req('agent-runs/'+job.id,undefined,engineer)).error,'agent_binding_missing')
})
test('TITAN-0097 structured result synthesis combines actual dependency outputs and stops on invalid input',async()=>{const d=await publish(),j=await queue(d.id);await workAgentOnce(s);const r=await req('agent-runs/'+j.id,undefined,engineer);assert.equal(r.report.final.dependencies.length,2);assert.equal(r.report.final.dependencies[0].output.output.level,14.25);assert.equal(r.report.final.dependencies[1].output.output.coverage,2/3)
 const fail=await queue(d.id,engineer,randomUUID(),{});await workAgentOnce(s);const f=await req('agent-runs/'+fail.id,undefined,engineer);assert.equal(f.status,'failed');assert.equal(f.report,null);assert.equal(f.error,'agent_binding_missing')})
test('TITAN-0098 run replay recovers persisted steps without duplicate execution; idempotency conflict',async()=>{const d=await publish(),id=randomUUID(),j=await queue(d.id,engineer,id);assert.equal((await queue(d.id,engineer,id)).id,id);await req('agents/'+d.id+'/run',{requestId:id,input:{other:true}},engineer,409);await workAgentOnce(s);const old=await req('agent-runs/'+j.id,undefined,engineer);s.run("UPDATE agent_runs SET status='running',lease='expired',lease_until=0,result_box=NULL WHERE id=?",id);assert.equal(await workAgentOnce(s),true);const r=await req('agent-runs/'+id,undefined,engineer);assert.equal(r.attempts,2);assert.deepEqual(r.steps,old.steps);assert.deepEqual(r.report,old.report);assert.equal(s.get("SELECT count(*) n FROM audit WHERE event='agent.step_completed' AND target LIKE ?",id+':%').n,3)})
test('TITAN-0099 one active workflow per tenant across worker claims and cancellation',async()=>{const d=await publish(),j=await queue(d.id);s.run("UPDATE agent_runs SET status='running',lease='test-active',lease_until=? WHERE id=?",Date.now()+60000,j.id);const j2=await queue(d.id);assert.equal(await workAgentOnce(s),false);const foreign=await publish(cfg(),other,other),k=await queue(foreign.id,other);assert.equal(await workAgentOnce(s),true);assert.equal((await req('agent-runs/'+k.id,undefined,other)).status,'completed');await req('agent-runs/'+j.id+'/cancel',{},other,404);await req('agent-runs/'+j.id+'/cancel',{},manager);assert.equal(await workAgentOnce(s),true);assert.equal((await req('agent-runs/'+j2.id,undefined,engineer)).status,'completed')})

test('Actual original model training, published model agent inference, foreign model denial and revocation at execution',async()=>{
 const m=await req('models',{name:'Original agent classifier',input:fixture()},other,202)
 assert.equal(await workOnce(s),true)
 assert.equal((await req('jobs/'+m.jobId,undefined,other)).status,'completed')
 await req('models/'+m.modelId+'/review',{},other);await req('models/'+m.modelId+'/publish',{},other)
 const c={toolGrants:['model','synthesis'],maxCalls:2,timeoutMs:10000,nodes:[{id:'classify',tool:'model',args:{modelId:m.modelId,features:[1,.1],quantized:true},dependsOn:[]},{id:'report',tool:'synthesis',args:{},dependsOn:['classify']}]}
 await req('agents',{name:'Foreign model denied',config:c},engineer,409)
 const d=await publish(c,other,other),j=await queue(d.id,other)
 assert.equal(await workAgentOnce(s),true);const r=await req('agent-runs/'+j.id,undefined,other)
 assert.equal(r.status,'completed');assert.equal(r.steps[0].result.class,1);assert.equal(r.report.final.dependencies[0].output.class,1)
 const pending=await queue(d.id,other);await req('models/'+m.modelId+'/revoke',{},other);assert.equal(await workAgentOnce(s),true);const failed=await req('agent-runs/'+pending.id,undefined,other);assert.equal(failed.status,'failed');assert.equal(failed.error,'published_model_required');assert.equal(failed.steps.length,0)
 console.log(JSON.stringify({scope:'Original local classifier trained, reviewed, published and used through governed workflow; revoked model refused',modelId:m.modelId,result:r.steps[0].result,receipt:r.steps[0].digest}))
})

test('TITAN-0064 stale worker fenced when active lease is cancelled before asynchronous handoff',async()=>{
 const c={execution:'parallel',parallelism:2,toolGrants:['research'],maxCalls:2,timeoutMs:15000,nodes:[{id:'one',tool:'research',dependsOn:[],args:{capabilityId:'TITAN-0528',input:{a:[[1]],b:[3],x:[2],tolerance:1e-9}}},{id:'two',tool:'research',dependsOn:[],args:{capabilityId:'TITAN-0528',input:{a:[[1]],b:[1],x:[2],tolerance:1e-9}}}]}
 const d=await publish(c),j=await queue(d.id);const work=workAgentOnce(s);const current=s.get('SELECT lease,status FROM agent_runs WHERE id=?',j.id);assert.equal(current.status,'running');assert.ok(current.lease)
 await req('agent-runs/'+j.id+'/cancel',{},engineer);await work;const r=await req('agent-runs/'+j.id,undefined,engineer);assert.equal(r.status,'cancelled');assert.equal(r.steps.length,0);assert.equal(r.report,null)
 console.log(JSON.stringify({capabilityId:'TITAN-0064',output:{cancelled:true,oldLeaseOutputCommitted:false,scope:'Concurrent local worker and HTTP cancellation; distributed PostgreSQL fencing pending.'}}))
})
test('TITAN-0087 independent parallel research tasks produce separate worker thread identities with dependency barrier',async()=>{
 const c={execution:'parallel',parallelism:2,toolGrants:['research','synthesis'],maxCalls:3,timeoutMs:15000,nodes:[{id:'one',tool:'research',dependsOn:[],args:{capabilityId:'TITAN-0528',input:{a:[[1]],b:[3],x:[2],tolerance:1e-9}}},{id:'two',tool:'research',dependsOn:[],args:{capabilityId:'TITAN-0528',input:{a:[[1]],b:[1],x:[2],tolerance:1e-9}}},{id:'report',tool:'synthesis',dependsOn:['one','two'],args:{}}]}
 await req('agents',{name:'Bad parallelism',config:{...c,parallelism:5}},engineer,400)
 const d=await publish(c),j=await queue(d.id);await workAgentOnce(s);const r=await req('agent-runs/'+j.id,undefined,engineer)
 assert.equal(r.status,'completed');const ids=r.steps.slice(0,2).map(x=>x.result.workerThread);assert.ok(ids.every(x=>x>0)&&ids[0]!==ids[1]);assert.equal(r.report.final.dependencies.length,2)
 console.log(JSON.stringify({capabilityId:'TITAN-0087',output:{workerThreads:ids,dependencies:2,invalidParallelismDenied:400,scope:'Actual separate local workers; not external peer delegation.'}}))
})
test('TITAN-0094 actual invalid research input classified and blocks dependent output',async()=>{
 const d=await publish(),j=await queue(d.id,engineer,randomUUID(),{validation:{actual:[1],lower:[4],upper:[0]}})
 await workAgentOnce(s);const r=await req('agent-runs/'+j.id,undefined,engineer);assert.equal(r.status,'failed');assert.ok(r.error&&r.error!=='agent_execution_failed');assert.equal(r.report,null);assert.ok(!r.steps.some(x=>x.node_id==='report'))
 console.log(JSON.stringify({capabilityId:'TITAN-0094',output:{error:r.error,dependentOutputAbsent:true}}))
})
test('TITAN-0096 revised agent plan persists independent version and prior digest remains unchanged; foreign revision denied',async()=>{
 const d=await publish(),prior=await req('agents/'+d.id,undefined,engineer),next=cfg();next.nodes[0].args.input.horizon=2
 const revision=await create(next,engineer,d.id),r=await req('agents/'+revision.id,undefined,engineer);assert.equal(r.revision,2);assert.equal(r.previous,d.id);assert.notEqual(r.digest,prior.digest);assert.equal((await req('agents/'+d.id,undefined,engineer)).digest,prior.digest);await req('agents',{name:'foreign revision',config:next,previous:d.id},other,404)
 console.log(JSON.stringify({capabilityId:'TITAN-0096',output:{revision:r.revision,oldDigest:prior.digest,newDigest:r.digest,foreignDenied:404}}))
})
