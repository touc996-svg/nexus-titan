import {sha} from './store.mjs'
import {requireAccess} from './errors.mjs'
import {agentRead,agentEnqueue} from './agents.mjs'
import {read,put,list,count} from './enterprise-records.mjs'
const eng=u=>requireAccess(['engineer','manager'].includes(u.role),'engineering_role_required',403)
const idOk=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)
// Deliberately narrow decomposition: actual feasibility evaluation per scenario, then dependency synthesis.
// No arbitrary tools or LLM-generated arguments.
export function decompose(s,u,b){
 eng(u);requireAccess(b.confirm===true,'confirmation_required',403)
 requireAccess(Array.isArray(b.scenarios)&&b.scenarios.length>=2&&b.scenarios.length<=6&&Buffer.byteLength(JSON.stringify(b.scenarios))<=32000,'decomposition_bounds')
 for(const x of b.scenarios)requireAccess(x&&typeof x==='object'&&!Array.isArray(x)&&Array.isArray(x.a)&&Array.isArray(x.b)&&Array.isArray(x.x)&&typeof x.tolerance==='number','decomposition_input')
 const nodes=b.scenarios.map((input,i)=>({id:'scenario'+(i+1),tool:'research',args:{capabilityId:'TITAN-0528',input},dependsOn:[]}))
 nodes.push({id:'report',tool:'synthesis',args:{},dependsOn:nodes.map(n=>n.id)})
 const config={toolGrants:['research','synthesis'],maxCalls:nodes.length,timeoutMs:15000,execution:'parallel',parallelism:2,nodes}
 const result={config,digest:sha(config),scope:'Typed feasibility scenario decomposition; no open-ended LLM planning or execution until published and queued.'}
 s.audit(u.tenant,u.id,'agent.decomposed',result.digest);return result
}
export function delegation(s,u,b){
 eng(u);requireAccess(b.confirm===true,'confirmation_required',403)
 requireAccess(idOk(b.id)&&idOk(b.definitionId)&&b.input&&typeof b.input==='object'&&!Array.isArray(b.input)&&Buffer.byteLength(JSON.stringify(b.input))<=32000,'delegation_input')
 const def=agentRead(s,u,b.definitionId);requireAccess(def.status==='published','agent_not_published',409)
 // Private memory and local provider consent must be executed directly by owner, not delegated.
 requireAccess(def.config.nodes.every(n=>!['memory','grounded'].includes(n.tool)),'delegation_private_tool',403)
 return s.tx(()=>{
  requireAccess(!read(s,u.tenant,'agent_delegation',b.id),'delegation_exists',409)
  requireAccess(count(s,u.tenant,'agent_delegation')<100,'delegation_quota',429)
  const data={owner:u.id,definitionId:def.id,definitionDigest:def.digest,input:b.input,state:'pending',created:Date.now()}
  put(s,u.tenant,'agent_delegation',b.id,data);s.audit(u.tenant,u.id,'agent.delegation_requested',b.id)
  return {id:b.id,state:'pending',definitionDigest:def.digest}
 })
}
export function delegationList(s,u){
 eng(u);return list(s,u.tenant,'agent_delegation',100).filter(r=>r.data.owner===u.id||u.role==='manager').map(r=>({id:r.id,owner:r.data.owner,definitionId:r.data.definitionId,definitionDigest:r.data.definitionDigest,state:r.data.state,inputDigest:sha(r.data.input),created:r.data.created}))
}
export function delegationDetail(s,u,id){
 eng(u);requireAccess(idOk(id),'delegation_id');const r=read(s,u.tenant,'agent_delegation',id);requireAccess(r&&(r.data.owner===u.id||u.role==='manager'),'not_found',404);return {id,...r.data,inputDigest:sha(r.data.input)}
}
export function decideDelegation(s,u,b){
 requireAccess(u.role==='manager'&&b.confirm===true,'manager_confirmation_required',403)
 requireAccess(idOk(b.id)&&['approve','reject'].includes(b.decision),'delegation_decision')
 return s.tx(()=>{
  const row=read(s,u.tenant,'agent_delegation',b.id);requireAccess(row,'not_found',404);const r=row.data
  requireAccess(r.state==='pending','delegation_decided',409)
  let run=null
  if(b.decision==='approve'){
   const owner=s.get("SELECT * FROM users WHERE tenant=? AND id=? AND active=1 AND role IN ('manager','engineer')",u.tenant,r.owner)
   requireAccess(owner,'agent_owner_revoked',403)
   const d=agentRead(s,owner,r.definitionId);requireAccess(d.status==='published'&&d.digest===r.definitionDigest,'agent_definition_revoked',409)
   run=agentEnqueue(s,owner,r.definitionId,{requestId:b.id,input:r.input},true)
  }
  const state=b.decision==='approve'?'approved':'rejected'
  put(s,u.tenant,'agent_delegation',b.id,{...r,state,decidedBy:u.id,decidedAt:Date.now()})
  s.audit(u.tenant,u.id,'agent.delegation_'+state,b.id);return {id:b.id,state,run}
 })
}
