import {requireStep} from './enterprise-v5.mjs'
import {randomUUID} from 'node:crypto'
import {sha} from './store.mjs'
import {requireAccess} from './errors.mjs'
import {ready,read,list,count,put} from './enterprise-records.mjs'
import {integrationConfig,a2aMessage,a2aTaskId,a2aTaskStatus,mcpRead,mcpDiscover,mcpApprovedMutation} from './protocols.mjs'
const manager=u=>requireAccess(u.role==='manager','manager_required',403)
const idOk=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)
const peerDigest=c=>sha({endpoint:c.a2a,credentialDigest:c.a2aToken?sha(c.a2aToken):null})
// A process-level peer has no remote tenant identity. Bind it to one authorized tenant.
function peerTenant(s,u){
 const explicit=process.env.TITAN_INTEGRATION_TENANT
 const tenants=s.all('SELECT id FROM tenants')
 const allowed=explicit||(s.backend!=='postgresql'&&tenants.length===1?tenants[0].id:null)
 requireAccess(allowed===u.tenant,'peer_tenant_not_authorized',403)
}
const current=(s,u)=>requireAccess(s.get("SELECT id FROM users WHERE tenant=? AND id=? AND active=1 AND role='manager'",u.tenant,u.id),'manager_required',403)
export async function discoverTools(s,u,b,signal){manager(u);peerTenant(s,u);const result=await mcpDiscover(b,undefined,signal);current(s,u);s.audit(u.tenant,u.id,'integration.mcp_discovered',sha(result));return result}
export async function invokeTool(s,u,b,signal){
 manager(u);peerTenant(s,u);const result=await mcpRead(b,undefined,signal);current(s,u)
 const receipt={id:randomUUID(),tool:result.tool,outputDigest:sha(result.result),transport:result.transport}
 s.audit(u.tenant,u.id,'integration.mcp_read',result.tool)
 s.audit(u.tenant,u.id,'integration.mcp_receipt',sha(receipt));return {...result,receipt}
}
// Reservation precedes network dispatch. A crash or unknown delivery never triggers automatic resend.
export async function sendMessage(s,u,b,signal){
 ready(s);manager(u);peerTenant(s,u);requireAccess(b.confirm===true,'explicit_confirmation_required',403)
 requireAccess(typeof b.text==='string'&&b.text.length>0&&b.text.length<=2000,'invalid_message')
 const id=b.requestId??randomUUID(),c=integrationConfig(),peer=peerDigest(c),inputDigest=sha({text:b.text,peer})
 requireAccess(idOk(id),'invalid_request_id')
 const cached=s.tx(()=>{
  current(s,u);const prior=read(s,u.tenant,'a2a_exchange',id)
  if(prior){requireAccess(prior.data.owner===u.id&&prior.data.inputDigest===inputDigest,'a2a_request_conflict',409);requireAccess(prior.data.state==='returned','a2a_delivery_uncertain',409);return prior.data.result}
  requireAccess(count(s,u.tenant,'a2a_exchange')<100,'a2a_receipt_quota',429)
  put(s,u.tenant,'a2a_exchange',id,{owner:u.id,peer,inputDigest,state:'dispatching',created:Date.now()})
  s.audit(u.tenant,u.id,'integration.a2a_reserved',id);return null
 })
 if(cached)return {...cached,receiptId:id,replayed:true}
 try{
  const result=await a2aMessage(b,c,signal)
  requireAccess(Buffer.byteLength(JSON.stringify(result))<=120000,'peer_receipt_limit',502)
  s.tx(()=>{current(s,u);const prior=read(s,u.tenant,'a2a_exchange',id);requireAccess(prior?.data.state==='dispatching','a2a_delivery_uncertain',409)
   put(s,u.tenant,'a2a_exchange',id,{...prior.data,state:'returned',taskId:a2aTaskId(result.result),result});s.audit(u.tenant,u.id,'integration.a2a_message',result.messageId)})
  return {...result,receiptId:id,replayed:false}
 }catch(e){
  s.tx(()=>{const prior=read(s,u.tenant,'a2a_exchange',id);if(prior?.data.state==='dispatching'){put(s,u.tenant,'a2a_exchange',id,{...prior.data,state:'uncertain'});s.audit(u.tenant,u.id,'integration.a2a_uncertain',id)}});throw e
 }
}
export function exchanges(s,u){
 manager(u);return list(s,u.tenant,'a2a_exchange',100).filter(r=>r.data.owner===u.id).map(r=>({id:r.id,state:r.data.state,taskId:r.data.taskId??null,created:r.data.created,agent:r.data.result?.agent??null,lastStatus:r.data.lastStatus??null}))
}
export async function taskStatus(s,u,b,signal){
 manager(u);requireAccess(b.confirm===true,'explicit_confirmation_required',403)
 requireAccess(idOk(b.id),'invalid_request_id')
 const prior=read(s,u.tenant,'a2a_exchange',b.id),c=integrationConfig()
 requireAccess(prior?.data.owner===u.id,'not_found',404);peerTenant(s,u);requireAccess(prior.data.state==='returned'&&prior.data.taskId,'a2a_task_required',409)
 requireAccess(prior.data.peer===peerDigest(c),'a2a_peer_changed',409)
 const result=await a2aTaskStatus(prior.data.taskId,c,signal);current(s,u)
 s.tx(()=>{const record=read(s,u.tenant,'a2a_exchange',b.id);requireAccess(record?.data.owner===u.id&&record.data.taskId===result.id&&record.data.peer===peerDigest(c),'a2a_receipt_changed',409);put(s,u.tenant,'a2a_exchange',b.id,{...record.data,lastStatus:result.status.state});s.audit(u.tenant,u.id,'integration.a2a_status',b.id)})
 return {receiptId:b.id,result,scope:'Read-only status of previously returned task, pinned to the configured peer.'}
}

// Separate two-person review and one-shot dispatch for explicitly declared mutating MCP tools.
const mutationEnabled=tool=>process.env.TITAN_MCP_MUTATIONS_ENABLE==='YES_LOCAL_APPROVED'&&(process.env.TITAN_MCP_MUTATION_TOOLS||'').split(',').includes(tool)&&!integrationConfig().tools.includes(tool)
const mutationPeer=()=>sha({url:integrationConfig().mcp,tools:process.env.TITAN_MCP_MUTATION_TOOLS,enabled:process.env.TITAN_MCP_MUTATIONS_ENABLE})
export function proposeMutation(s,u,b){
 requireAccess(['manager','engineer'].includes(u.role)&&b.confirm===true,'confirmation_required',403);peerTenant(s,u)
 requireAccess(idOk(b.id)&&typeof b.tool==='string'&&mutationEnabled(b.tool)&&b.args&&typeof b.args==='object'&&!Array.isArray(b.args)&&Buffer.byteLength(JSON.stringify(b.args))<=32000,'mutation_not_enabled',403)
 return s.tx(()=>{
  requireAccess(!read(s,u.tenant,'mutation_approval',b.id),'mutation_exists',409)
  requireAccess(count(s,u.tenant,'mutation_approval')<100,'mutation_quota',429)
  const data={owner:u.id,peer:mutationPeer(),tool:b.tool,args:b.args,state:'pending',created:Date.now()}
  put(s,u.tenant,'mutation_approval',b.id,data);s.audit(u.tenant,u.id,'integration.mutation_proposed',b.id);return {id:b.id,state:'pending',inputDigest:sha(b.args)}
 })
}
export function mutationList(s,u){
 requireAccess(['manager','engineer'].includes(u.role),'engineering_role_required',403)
 return list(s,u.tenant,'mutation_approval',100).filter(x=>x.data.owner===u.id||u.role==='manager').map(x=>({id:x.id,...x.data}))
}
export async function decideMutation(s,u,b,signal,token){
 manager(u);requireAccess(b.confirm===true&&idOk(b.id)&&['approve','reject'].includes(b.decision),'confirmation_required',403);peerTenant(s,u)
 const record=s.tx(()=>{
  current(s,u);const r=read(s,u.tenant,'mutation_approval',b.id);requireAccess(r,'not_found',404)
  const x=r.data;requireAccess(x.owner!==u.id,'separate_approver_required',403);requireAccess(x.state==='pending','mutation_already_decided',409)
  if(b.decision==='approve'){
   requireStep(s,u,token);requireAccess(x.peer===mutationPeer()&&mutationEnabled(x.tool),'mutation_config_changed',409)
   requireAccess(s.get("SELECT id FROM users WHERE tenant=? AND id=? AND active=1 AND role IN ('manager','engineer')",u.tenant,x.owner),'requester_revoked',403)
  }
  const data={...x,state:b.decision==='approve'?'dispatching':'rejected',approver:u.id,decided:Date.now()}
  put(s,u.tenant,'mutation_approval',b.id,data);s.audit(u.tenant,u.id,'integration.mutation_'+data.state,b.id);return data
 })
 if(record.state==='rejected')return {id:b.id,state:'rejected'}
 try{
  const output=await mcpApprovedMutation(record,integrationConfig(),signal,()=>s.tx(()=>{requireStep(s,u,token);peerTenant(s,u);requireAccess(record.peer===mutationPeer()&&mutationEnabled(record.tool),'mutation_config_changed',409);requireAccess(s.get("SELECT id FROM users WHERE tenant=? AND id=? AND active=1 AND role IN ('manager','engineer')",u.tenant,record.owner),'requester_revoked',403)}))
  const resultDigest=sha(output.result)
  s.tx(()=>{const r=read(s,u.tenant,'mutation_approval',b.id);requireAccess(r?.data.state==='dispatching','mutation_state',409);put(s,u.tenant,'mutation_approval',b.id,{...r.data,state:'returned',resultDigest});s.audit(u.tenant,u.id,'integration.mutation_returned',resultDigest)})
  return {id:b.id,state:'returned',resultDigest,output}
 }catch(e){
  s.tx(()=>{const r=read(s,u.tenant,'mutation_approval',b.id);if(r?.data.state==='dispatching'){put(s,u.tenant,'mutation_approval',b.id,{...r.data,state:'uncertain'});s.audit(u.tenant,u.id,'integration.mutation_uncertain',b.id)}});throw e
 }
}
