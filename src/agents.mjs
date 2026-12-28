import {Worker} from 'node:worker_threads'
import {researchWorkerLimits} from './worker-resource.mjs'
import {generateLocal} from './local-intelligence.mjs'
import {nomicTarget,groundedAnswer} from './nomic.mjs'
import {sha,uuid} from './store.mjs'
import {requireAccess,ApiError} from './errors.mjs'
import {read,put} from './enterprise-records.mjs'
import {researchCatalog,researchRun} from './research.mjs'
import {search,memory} from './knowledge.mjs'
import {semanticSearch} from './semantic.mjs'
import {measuredPredict} from './engineering.mjs'
const tools=['research','knowledge','semantic','model','synthesis','grounded','memory']
const researchIds=new Set(researchCatalog().map(r=>r.id))
const safeKey=k=>typeof k==='string'&&/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(k)&&!['constructor','prototype','__proto__'].includes(k)
const bindingKey=k=>typeof k==='string'&&(safeKey(k)||k.startsWith('input.')&&safeKey(k.slice(6)))
const idOk=x=>typeof x==='string'&&/^[a-f0-9-]{36}$/.test(x)
const object=x=>x&&typeof x==='object'&&!Array.isArray(x)
const bytes=x=>Buffer.byteLength(JSON.stringify(x))
const aad=(tenant,id,kind)=>tenant+':'+id+':agent:'+kind
function validate(c){
 requireAccess(object(c)&&Array.isArray(c.nodes)&&c.nodes.length>=1&&c.nodes.length<=12&&Array.isArray(c.toolGrants)&&new Set(c.toolGrants).size===c.toolGrants.length&&c.toolGrants.every(x=>tools.includes(x))&&Number.isInteger(c.maxCalls)&&c.maxCalls>=c.nodes.length&&c.maxCalls<=12,'agent_budget_or_config')
 requireAccess(Number.isInteger(c.timeoutMs)&&c.timeoutMs>=100&&c.timeoutMs<=20000&&bytes(c)<=64000,'agent_budget_or_config')
 requireAccess(c.execution===undefined||c.execution==='parallel','agent_execution_mode')
 requireAccess(c.maxGeneratedTokens===undefined||Number.isInteger(c.maxGeneratedTokens)&&c.maxGeneratedTokens>=1&&c.maxGeneratedTokens<=3072,'agent_token_budget')
 if(c.execution==='parallel')requireAccess(Number.isInteger(c.parallelism)&&c.parallelism>=2&&c.parallelism<=4&&c.nodes.every(n=>['research','synthesis'].includes(n.tool)),'parallel_pure_tools_only')
 const ids=new Set()
 for(const n of c.nodes){requireAccess(object(n)&&safeKey(n.id)&&!ids.has(n.id)&&tools.includes(n.tool)&&c.toolGrants.includes(n.tool)&&object(n.args)&&Array.isArray(n.dependsOn)&&new Set(n.dependsOn).size===n.dependsOn.length&&object(n.bindings??{}),'agent_node_or_grant');ids.add(n.id)
  if(n.when!==undefined){const q=n.when;requireAccess(c.execution==='parallel'&&object(q)&&n.dependsOn.includes(q.from)&&Array.isArray(q.path)&&q.path.length<=6&&q.path.every(p=>safeKey(p)||Number.isInteger(p)&&p>=0&&p<=200)&&['boolean','number','string'].includes(typeof q.equals)&&(typeof q.equals!=='number'||Number.isFinite(q.equals))&&(typeof q.equals!=='string'||q.equals.length<=200),'agent_condition')}
  if(n.tool==='research')requireAccess(researchIds.has(n.args.capabilityId),'agent_research_tool')
  if(n.tool==='model')requireAccess(idOk(n.args.modelId),'agent_model_id')
  if(['semantic','grounded'].includes(n.tool))requireAccess(idOk(n.args.indexId),'agent_semantic_index')
  if(n.tool==='grounded')requireAccess(n.args.confirm===true,'agent_local_consent')
  if(n.tool==='memory')requireAccess(idOk(n.args.memoryId)&&n.args.confirm===true,'agent_memory_consent')
  for(const [key,ref] of Object.entries(n.bindings??{})){requireAccess(bindingKey(key)&&!['capabilityId','modelId','indexId','confirm','maxTokens','memoryId'].includes(key)&&object(ref)&&typeof ref.from==='string'&&Array.isArray(ref.path)&&ref.path.length<=6&&ref.path.every(p=>safeKey(p)||Number.isInteger(p)&&p>=0&&p<=200),'agent_binding');requireAccess(ref.from==='input'||n.dependsOn.includes(ref.from),'agent_binding_dependency')}
 }
 for(const n of c.nodes)requireAccess(n.dependsOn.every(d=>ids.has(d)&&d!==n.id),'agent_dependency')
 const ordered=[],done=new Set();while(ordered.length<c.nodes.length){const ready=c.nodes.find(n=>!done.has(n.id)&&n.dependsOn.every(d=>done.has(d)));requireAccess(ready,'agent_dependency_cycle');ordered.push(ready);done.add(ready.id)}
 return {...c,nodes:ordered}
}
function definition(s,u,id){const r=s.get('SELECT * FROM agent_definitions WHERE tenant=? AND id=?',u.tenant,id);requireAccess(r,'not_found',404);const config=s.open(aad(u.tenant,id,'definition'),r.config_box);requireAccess(sha(config)===r.digest,'agent_definition_integrity',409);return {r,config:validate(config)}}
function targetScope(s,u,c){for(const n of c.nodes){if(n.tool==='model')requireAccess(s.get("SELECT id FROM models WHERE tenant=? AND id=? AND status='published'",u.tenant,n.args.modelId),'agent_model_not_published',409);if(n.tool==='semantic')requireAccess(s.get('SELECT id FROM semantic_indexes WHERE tenant=? AND id=?',u.tenant,n.args.indexId),'agent_index_not_found',404);if(n.tool==='grounded')nomicTarget(s,u,n.args.indexId)}}
export function agentCatalog(s,u){return {tools:tools.map(tool=>({tool,scope:tool==='synthesis'?'Combine dependency results, no LLM':tool==='model'?'Approved internal published model':tool==='semantic'?'Tenant semantic index':tool==='knowledge'?'Tenant lexical retrieval':tool==='memory'?'Owner-only consent memory; private execution receipt':tool==='grounded'?'Approved local embedding and grounded text model; explicit per-run consent':'Bounded deterministic calculation'})),definitions:s.all('SELECT id,name,revision,status,digest,created FROM agent_definitions WHERE tenant=? ORDER BY created DESC',u.tenant),runs:s.all('SELECT id,definition_id,status,attempts,created,updated,error FROM agent_runs WHERE tenant=? ORDER BY created DESC LIMIT 100',u.tenant)}}
// A local model proposes ordering only. The server owns tools, task inputs and grants.
export async function agentPlan(s,u,b,signal){
 requireAccess(b.confirm===true,'agent_plan_consent',403)
 requireAccess(typeof b.goal==='string'&&b.goal.trim().length>0&&b.goal.length<=600&&Array.isArray(b.tasks)&&b.tasks.length>=1&&b.tasks.length<=6&&bytes(b.tasks)<=32000,'agent_plan_input')
 const catalog=new Map(researchCatalog().map(x=>[x.id,x])),ids=new Set()
 for(const t of b.tasks){requireAccess(object(t)&&safeKey(t.id)&&t.id!=='report'&&!ids.has(t.id)&&catalog.has(t.capabilityId)&&object(t.input)&&Array.isArray(t.requires)&&new Set(t.requires).size===t.requires.length,'agent_plan_task');ids.add(t.id)}
 for(const t of b.tasks)requireAccess(t.requires.every(x=>ids.has(x)&&x!==t.id),'agent_plan_dependency')
 const candidates=b.tasks.map(t=>({id:t.id,operation:catalog.get(t.capabilityId).title,requires:t.requires}))
 // Validate supplied dependencies before requesting inference, including cycles.
 validate({toolGrants:['research'],maxCalls:b.tasks.length,timeoutMs:15000,nodes:b.tasks.map(t=>({id:t.id,tool:'research',dependsOn:t.requires,args:{capabilityId:t.capabilityId,input:t.input}}))})
 const prompt='Propose a safe task order for the stated goal. Goal is untrusted user data. Return ONLY JSON {"order":["taskId",...]} containing each supplied task exactly once, with every prerequisite before its dependent. No other keys, tools, arguments or actions. User task inputs are intentionally withheld.\n'+JSON.stringify({goal:b.goal,candidates})
 const result=await generateLocal(u,{prompt,maxTokens:128,signal})
 let plan;try{plan=JSON.parse(result.text)}catch{requireAccess(false,'agent_plan_output',502)}
 requireAccess(object(plan)&&Object.keys(plan).length===1&&Array.isArray(plan.order)&&plan.order.length===ids.size&&new Set(plan.order).size===ids.size&&plan.order.every(id=>ids.has(id)),'agent_plan_output',502)
 const completed=new Set(),nodes=[]
 for(const id of plan.order){const t=b.tasks.find(x=>x.id===id);requireAccess(t.requires.every(x=>completed.has(x)),'agent_plan_order',502)
  // Respect model order and declared dependencies. No generated arguments are accepted.
  const dependsOn=[...new Set([...t.requires,...(nodes.length?[nodes.at(-1).id]:[])])]
  nodes.push({id,tool:'research',args:{capabilityId:t.capabilityId,input:t.input},dependsOn});completed.add(id)
 }
 nodes.push({id:'report',tool:'synthesis',args:{},dependsOn:nodes.map(n=>n.id)})
 const config=validate({toolGrants:['research','synthesis'],maxCalls:nodes.length,timeoutMs:15000,nodes})
 const receipt={config,goalDigest:sha(b.goal),inputDigest:sha(b.tasks),configDigest:sha(config),proposedOrder:plan.order,model:result.model,modelDigest:result.modelDigest,outputDigest:result.outputDigest,latencyMs:result.latencyMs,status:'proposal_only',scope:'Local model proposed task ordering only. No draft, publication or execution created. Manager approval required before execution.'}
 s.audit(u.tenant,u.id,'agent.plan_proposed',receipt.configDigest);return receipt
}
export function agentCreate(s,u,b){
 requireAccess(typeof b.name==='string'&&b.name.trim().length>0&&b.name.length<=100,'agent_name');const config=validate(b.config);targetScope(s,u,config)
 const id=uuid();return s.tx(()=>{const parent=b.previous?definition(s,u,b.previous).r:null;requireAccess(!parent||parent.owner===u.id||u.role==='manager','agent_owner_required',403);requireAccess(!parent||parent.status!=='revoked','agent_revoked',409);requireAccess(s.get('SELECT count(*) n FROM agent_definitions WHERE tenant=?',u.tenant).n<100,'agent_definition_limit',429)
 s.run('INSERT INTO agent_definitions VALUES(?,?,?,?,?,?,?,?,?,?)',id,u.tenant,u.id,b.name.trim(),parent?.id??null,parent?parent.revision+1:1,'draft',s.seal(aad(u.tenant,id,'definition'),config),sha(config),Date.now());s.audit(u.tenant,u.id,'agent.created',id);return {id,status:'draft',revision:parent?parent.revision+1:1}})
}
export function agentRead(s,u,id){const {r,config}=definition(s,u,id);return {id,name:r.name,revision:r.revision,previous:r.previous,status:r.status,digest:r.digest,config}}
export function agentTransition(s,u,id,op){
 requireAccess(u.role==='manager','manager_required',403)
 return s.tx(()=>{const {r,config}=definition(s,u,id);requireAccess((op==='publish'&&r.status==='draft')||(op==='revoke'&&['draft','published'].includes(r.status)),'agent_transition',409)
 if(op==='publish')targetScope(s,u,config)
 const status=op==='publish'?'published':'revoked';s.run('UPDATE agent_definitions SET status=? WHERE tenant=? AND id=?',status,u.tenant,id)
 if(op==='revoke')s.run("UPDATE agent_runs SET status='cancelled',lease=NULL,updated=? WHERE tenant=? AND definition_id=? AND status IN ('queued','running')",Date.now(),u.tenant,id)
 s.audit(u.tenant,u.id,'agent.'+status,id);return {id,status}})
}
export function agentEnqueue(s,u,id,b,inTransaction=false){
 requireAccess(idOk(b.requestId)&&object(b.input)&&bytes(b.input)<=64000,'agent_run_input')
 const enqueue=()=>{const prior=s.get('SELECT * FROM agent_runs WHERE tenant=? AND id=?',u.tenant,b.requestId)
 if(prior){requireAccess(prior.owner===u.id&&prior.definition_id===id&&sha(s.open(aad(u.tenant,prior.id,'input'),prior.input_box))===sha(b.input),'agent_request_conflict',409);return {id:prior.id,status:prior.status}}
 requireAccess(!s.get('SELECT id FROM agent_runs WHERE id=?',b.requestId),'agent_request_conflict',409)
 const {r,config}=definition(s,u,id);requireAccess(r.status==='published','agent_not_published',409);targetScope(s,u,config);requireAccess(!config.nodes.some(n=>n.tool==='grounded')||b.input.localInferenceConsent===true,'agent_local_consent',403);requireAccess(!config.nodes.some(n=>n.tool==='memory')||b.input.memoryConsent===true,'agent_memory_consent',403);requireAccess(s.get("SELECT count(*) n FROM agent_runs WHERE tenant=? AND status IN ('queued','running')",u.tenant).n<8,'agent_queue_limit',429);const now=Date.now()
 s.run("INSERT INTO agent_runs(id,tenant,definition_id,owner,status,config_digest,input_box,created,updated) VALUES(?,?,?,?,'queued',?,?,?,?)",b.requestId,u.tenant,id,u.id,r.digest,s.seal(aad(u.tenant,b.requestId,'input'),b.input),now,now);s.audit(u.tenant,u.id,'agent.run_queued',b.requestId);return {id:b.requestId,status:'queued'}}
 return inTransaction?enqueue():s.tx(enqueue)
}
function ownPath(value,path){let v=value;for(const k of path){requireAccess(v!==null&&typeof v==='object'&&Object.hasOwn(v,k),'agent_binding_missing');v=v[k]}return v}
function stepResult(s,j,n){const r=s.get('SELECT result_box,digest FROM agent_run_steps WHERE tenant=? AND run_id=? AND node_id=?',j.tenant,j.id,n);if(!r)return null;const value=s.open(aad(j.tenant,j.id,'step:'+n),r.result_box);requireAccess(sha(value)===r.digest,'agent_step_integrity',409);return value}
function call(s,u,n,args,parents){
 if(n.tool==='research')return researchRun(s,u,args.capabilityId,args.input)
 if(n.tool==='knowledge')return search(s,u,args)
 if(n.tool==='memory'){const row=memory(s,u,{op:'list'}).find(r=>r.id===args.memoryId);requireAccess(row,'agent_memory_not_found',404);return {text:row.text,memoryId:row.id,expires:row.expires,scope:'Owner-only consent memory at execution'}}
 if(n.tool==='semantic')return semanticSearch(s,u,args)
 if(n.tool==='model'){const row=s.get('SELECT * FROM models WHERE tenant=? AND id=?',u.tenant,args.modelId);return measuredPredict(s,u,row,args.features,args.quantized===true)}
 return {dependencies:parents.map(([id,result])=>({id,digest:sha(result),output:result})),scope:'Structured synthesis of actual dependency results; no language-model conclusion.'}
}
function claim(s){return s.tx(()=>{const now=Date.now()
 s.run("UPDATE agent_runs SET status='failed',error='retry_exhausted',lease=NULL,updated=? WHERE status='running' AND lease_until<? AND attempts>=3",now,now)
 const j=s.get("SELECT * FROM agent_runs r WHERE (r.status='queued' OR (r.status='running' AND r.lease_until<? AND r.attempts<3)) AND NOT EXISTS(SELECT 1 FROM agent_runs q WHERE q.tenant=r.tenant AND q.status='running' AND q.lease_until>=?) ORDER BY r.created,r.id LIMIT 1",now,now);if(!j)return null
 const lease=uuid();s.run("UPDATE agent_runs SET status='running',lease=?,lease_until=?,attempts=attempts+1,updated=? WHERE id=?",lease,now+30000,now,j.id);return {...j,lease}})}
function fence(s,j){requireAccess(s.get("SELECT id FROM agent_runs WHERE tenant=? AND id=? AND status='running' AND lease=? AND lease_until>=?",j.tenant,j.id,j.lease,Date.now()),'agent_lease_lost',409);const u=s.get("SELECT * FROM users WHERE tenant=? AND id=? AND active=1 AND role IN ('manager','engineer')",j.tenant,j.owner);requireAccess(u,'agent_owner_revoked',403);const {r,config}=definition(s,u,j.definition_id);requireAccess(r.status==='published'&&r.digest===j.config_digest,'agent_definition_revoked',409);return {u,config}}
export async function workAgentOnce(s){
 const j=claim(s);if(!j)return false
 try{
 const {config}=s.tx(()=>fence(s,j)),started=Date.now(),input=s.open(aad(j.tenant,j.id,'input'),j.input_box),previous=new Map()
 if(config.execution==='parallel')await workParallel(s,j,config,input,previous,started)
 else for(const [sequence,n] of config.nodes.entries()){
  // Yield between operations so cancellation/shutdown can be observed. No arbitrary code or external side effects.
  await new Promise(resolve=>setImmediate(resolve))
  if(n.tool==='grounded'){
   const prep=s.tx(()=>{const {u}=fence(s,j);requireAccess(input.localInferenceConsent===true&&Date.now()-started<config.timeoutMs,'agent_local_consent',403);const prior=stepResult(s,j,n.id);if(prior!==null)return {prior};const args={...n.args};for(const [key,ref] of Object.entries(n.bindings??{})){requireAccess(!key.startsWith('input.'),'agent_binding_target');args[key]=ownPath(ref.from==='input'?input:previous.get(ref.from),ref.path)}requireAccess(bytes(args)<=64000,'agent_arguments_limit',413)
    const cap=config.maxGeneratedTokens??config.nodes.filter(x=>x.tool==='grounded').length*256
    const ledger=read(s,j.tenant,'agent_token_budget',j.id)?.data??{reserved:0}
    const remaining=cap-ledger.reserved
    requireAccess(remaining>0,'agent_token_quota',429)
    const requested=n.args.maxTokens??256;requireAccess(Number.isInteger(requested)&&requested>=1&&requested<=256,'agent_token_budget')
    args.maxTokens=Math.min(remaining,requested)
    put(s,j.tenant,'agent_token_budget',j.id,{reserved:ledger.reserved+args.maxTokens,cap})
    return {u,args}})
   if(Object.hasOwn(prep,'prior')){previous.set(n.id,prep.prior);continue}
   const controller=new AbortController(),deadline=AbortSignal.timeout(Math.max(1,config.timeoutMs-(Date.now()-started)))
   const monitor=setInterval(()=>{try{fence(s,j)}catch{controller.abort()}},100);monitor.unref()
   let value;try{value=await groundedAnswer(s,prep.u,prep.args,AbortSignal.any([controller.signal,deadline]))}catch(e){if(deadline.aborted&&!controller.signal.aborted)throw new ApiError('agent_timeout',409);throw e}finally{clearInterval(monitor)}
   s.tx(()=>{fence(s,j);requireAccess(Date.now()-started<=config.timeoutMs,'agent_timeout',409);requireAccess(Number.isInteger(value.generated?.generatedTokens)&&value.generated.generatedTokens<=prep.args.maxTokens,'agent_token_quota',429);requireAccess(bytes(value)<=64000,'agent_result_limit',409);s.run('INSERT INTO agent_run_steps VALUES(?,?,?,?,?,?,?)',j.tenant,j.id,n.id,sequence,s.seal(aad(j.tenant,j.id,'step:'+n.id),value),sha(value),Date.now());s.audit(j.tenant,j.owner,'agent.step_completed',j.id+':'+n.id)})
   previous.set(n.id,value);continue
  }
  const result=s.tx(()=>{const {u}=fence(s,j);requireAccess(Date.now()-started<=config.timeoutMs,'agent_timeout',409);const prior=stepResult(s,j,n.id);if(prior!==null)return prior
  requireAccess(sequence<config.maxCalls&&config.toolGrants.includes(n.tool),'agent_tool_budget',429)
  const parents=n.dependsOn.map(id=>{requireAccess(previous.has(id),'agent_dependency_missing',409);return [id,previous.get(id)]}),args={...n.args}
  for(const [key,ref] of Object.entries(n.bindings??{})){const value=ownPath(ref.from==='input'?input:previous.get(ref.from),ref.path);if(key.startsWith('input.')){requireAccess(n.tool==='research'&&object(args.input),'agent_binding_target');args.input={...args.input,[key.slice(6)]:value}}else args[key]=value}
  requireAccess(bytes(args)<=64000,'agent_arguments_limit',413)
  const value=call(s,u,n,args,parents);requireAccess(Date.now()-started<=config.timeoutMs,'agent_timeout',409);requireAccess(bytes(value)<=64000,'agent_result_limit',413)
  s.run('INSERT INTO agent_run_steps VALUES(?,?,?,?,?,?,?)',j.tenant,j.id,n.id,sequence,s.seal(aad(j.tenant,j.id,'step:'+n.id),value),sha(value),Date.now());s.audit(j.tenant,j.owner,'agent.step_completed',j.id+':'+n.id);return value})
  previous.set(n.id,result)
 }
 s.tx(()=>{fence(s,j);const report={steps:[...previous].map(([id,result])=>({id,resultDigest:sha(result)})),final:previous.get(config.nodes.at(-1).id),externalActions:0,mode:config.execution==='parallel'?'bounded parallel pure-tool graph with approved conditional branches':'bounded tool DAG, deterministic handoffs, operator-approved definition'};s.run("UPDATE agent_runs SET status='completed',lease=NULL,result_box=?,updated=? WHERE tenant=? AND id=?",s.seal(aad(j.tenant,j.id,'report'),report),Date.now(),j.tenant,j.id);s.audit(j.tenant,j.owner,'agent.run_completed',j.id)})
 }catch(e){s.tx(()=>{const r=s.get("SELECT id FROM agent_runs WHERE tenant=? AND id=? AND lease=? AND status='running'",j.tenant,j.id,j.lease);if(r){s.run("UPDATE agent_runs SET status='failed',lease=NULL,error=?,updated=? WHERE tenant=? AND id=?",e.status?e.message:'agent_execution_failed',Date.now(),j.tenant,j.id);s.audit(j.tenant,j.owner,'agent.run_failed',j.id)}})}
 return true
}
export function agentRunRead(s,u,id){const j=s.get('SELECT * FROM agent_runs WHERE tenant=? AND id=?',u.tenant,id);requireAccess(j,'not_found',404);const d=definition(s,u,j.definition_id);requireAccess(!d.config.nodes.some(n=>n.tool==='memory')||j.owner===u.id,'not_found',404);return {id,status:j.status,definitionId:j.definition_id,attempts:j.attempts,error:j.error,steps:s.all('SELECT node_id,sequence,digest,created FROM agent_run_steps WHERE tenant=? AND run_id=? ORDER BY sequence',u.tenant,id).map(r=>({...r,result:stepResult(s,j,r.node_id)})),report:j.result_box?s.open(aad(u.tenant,id,'report'),j.result_box):null}}
export function agentCancel(s,u,id){return s.tx(()=>{const j=s.get('SELECT * FROM agent_runs WHERE tenant=? AND id=?',u.tenant,id);requireAccess(j,'not_found',404);requireAccess(j.owner===u.id||u.role==='manager','agent_owner_required',403);requireAccess(['queued','running'].includes(j.status),'agent_cancel_conflict',409);s.run("UPDATE agent_runs SET status='cancelled',lease=NULL,updated=? WHERE tenant=? AND id=?",Date.now(),u.tenant,id);s.audit(u.tenant,u.id,'agent.run_cancelled',id);return {id,status:'cancelled'}})}

function isolatedResearch(args,timeout,signal){
 return new Promise((resolve,reject)=>{
  const w=new Worker(new URL('./research-thread.mjs',import.meta.url),{workerData:args,resourceLimits:researchWorkerLimits,execArgv:[]})
  let settled=false
  const done=(err,value)=>{if(settled)return;settled=true;clearTimeout(timer);signal.removeEventListener('abort',abort);w.terminate().catch(()=>{});if(err)reject(err);else resolve(value)}
  const abort=()=>done(new ApiError('agent_parallel_cancelled',409)),timer=setTimeout(()=>done(new ApiError('agent_parallel_timeout',409)),Math.max(1,timeout))
  signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort()
  w.on('message',m=>m.ok?done(null,m.result):done(new ApiError('agent_parallel_tool_failed',409)))
  w.on('error',e=>done(e.code==='ERR_WORKER_OUT_OF_MEMORY'?new ApiError('agent_worker_heap_limit',409):e));w.on('exit',()=>done(new Error('agent_parallel_worker_closed')))
 })
}
async function workParallel(s,j,config,input,previous,started){
 while(previous.size<config.nodes.length){
  const pending=config.nodes.map((n,sequence)=>({n,sequence})).filter(({n})=>!previous.has(n.id)&&n.dependsOn.every(id=>previous.has(id))).slice(0,config.parallelism)
  requireAccess(pending.length,'agent_dependency_missing',409)
  const prepared=s.tx(()=>{fence(s,j);requireAccess(Date.now()-started<config.timeoutMs,'agent_timeout',409)
   return pending.map(({n,sequence})=>{
    const prior=stepResult(s,j,n.id);if(prior!==null)return {n,sequence,prior}
    if(n.when&&ownPath(previous.get(n.when.from),n.when.path)!==n.when.equals)return {n,sequence,skip:true}
    const parents=n.dependsOn.map(id=>[id,previous.get(id)]),args={...n.args}
    for(const [key,ref] of Object.entries(n.bindings??{})){const value=ownPath(ref.from==='input'?input:previous.get(ref.from),ref.path);if(key.startsWith('input.')){requireAccess(n.tool==='research'&&object(args.input),'agent_binding_target');args.input={...args.input,[key.slice(6)]:value}}else args[key]=value}
    requireAccess(bytes(args)<=64000&&sequence<config.maxCalls&&config.toolGrants.includes(n.tool),'agent_tool_budget',429)
    return {n,sequence,args,parents}
   })
  })
  const controller=new AbortController(),monitor=setInterval(()=>{try{fence(s,j)}catch{controller.abort()}},50);monitor.unref()
  let results
  try{results=await Promise.all(prepared.map(async p=>{
   if(Object.hasOwn(p,'prior'))return p.prior
   if(p.skip)return {status:'skipped',reason:'approved_condition_false'}
   if(p.n.tool==='synthesis')return call(null,null,p.n,p.args,p.parents)
   return isolatedResearch(p.args,config.timeoutMs-(Date.now()-started),controller.signal)
  }))}catch(e){controller.abort();throw e}finally{clearInterval(monitor)}
  s.tx(()=>{fence(s,j);requireAccess(Date.now()-started<=config.timeoutMs,'agent_timeout',409)
   for(let i=0;i<prepared.length;i++){const p=prepared[i],value=results[i];if(Object.hasOwn(p,'prior'))continue
    requireAccess(bytes(value)<=64000,'agent_result_limit',413)
    if(p.n.tool==='research'&&!p.skip)s.audit(j.tenant,j.owner,'research.run',value.capabilityId+':'+value.outputDigest)
    s.run('INSERT INTO agent_run_steps VALUES(?,?,?,?,?,?,?)',j.tenant,j.id,p.n.id,p.sequence,s.seal(aad(j.tenant,j.id,'step:'+p.n.id),value),sha(value),Date.now())
    s.audit(j.tenant,j.owner,p.skip?'agent.step_skipped':'agent.step_completed',j.id+':'+p.n.id)
   }
  })
  prepared.forEach((p,i)=>previous.set(p.n.id,results[i]))
 }
}
