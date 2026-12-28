import {sha} from './store.mjs'
import {requireAccess} from './errors.mjs'
import {validateInput} from './model.ts'
import {enqueueTraining} from './runtime.mjs'
import {read,put,count} from './enterprise-records.mjs'
const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max
const engineer=u=>requireAccess(['manager','engineer'].includes(u.role),'engineering_role_required',403)
const idOk=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)
// Count actual configured training examples, candidate learning rates and epochs.
// Work units count parameter/sample visits, not FLOPs, wall time, or total JS RSS.
export function estimateDense(raw){
 const c=validateInput(raw),{architecture:a,dataset:d,parameters:p}=c
 requireAccess([...d.train,...d.validation,...d.holdout].every(r=>r.x.length===a.inputs),'titan_tensor_shape')
 const parameters=a.hidden*(a.inputs+1)+(a.hidden||a.inputs)+1
 const trainVisits=d.train.length*p.epochs*p.learningRates.length
 const validationVisits=d.validation.length*(p.epochs+1)*p.learningRates.length
 const workUnits=parameters*(trainVisits+validationVisits)
 return {parameters,trainVisits,validationVisits,workUnits,configDigest:sha(c),scope:'Dense CPU upper bound on configured optimization/validation parameter-example visits; early stopping may reduce visits; not FLOPs, RAM, final holdout, energy or elapsed time.'}
}
export function estimate(s,u,b){engineer(u);return estimateDense(b.input)}
export function queueBudgeted(s,u,b){
 engineer(u);requireAccess(b.confirm===true,'confirmation_required',403)
 requireAccess(idOk(b.id)&&typeof b.name==='string'&&b.name.trim().length>=1&&b.name.length<=100&&integer(b.maxWorkUnits,1,100000000)&&integer(b.maxActive,1,8)&&integer(b.costCeilingCents,0,1000000),'compute_budget_invalid')
 // Only original local dense CPU engine is eligible. No billable provider is selected.
 requireAccess(b.device==='cpu'&&b.costCeilingCents===0,'external_compute_not_authorized',403)
 const estimate=estimateDense(b.input);requireAccess(estimate.workUnits<=b.maxWorkUnits,'compute_work_limit',409)
 const fingerprint=sha({name:b.name,input:b.input,maxWorkUnits:b.maxWorkUnits,maxActive:b.maxActive,device:b.device,costCeilingCents:b.costCeilingCents})
 return s.tx(()=>{
  const prior=read(s,u.tenant,'compute_admission',b.id)
  if(prior){requireAccess(prior.data.owner===u.id&&prior.data.fingerprint===fingerprint,'compute_request_conflict',409);return {...prior.data,replayed:true}}
  requireAccess(count(s,u.tenant,'compute_admission')<100,'compute_admission_quota',429)
  const active=Number(s.get("SELECT count(*) n FROM jobs WHERE tenant=? AND status IN ('queued','running')",u.tenant).n)
  requireAccess(active<b.maxActive,'compute_capacity_limit',429)
  const job=enqueueTraining(s,u,{name:b.name,input:b.input},true)
  const data={id:b.id,owner:u.id,fingerprint,...job,estimate,device:'cpu',authorizedProviderCostCents:0,maxActive:b.maxActive,scope:'Admitted local dense CPU queue item; no paid provider or remote GPU; not a total cost guarantee.'}
  put(s,u.tenant,'compute_admission',b.id,data);s.audit(u.tenant,u.id,'compute.admitted',b.id)
  return {...data,replayed:false}
 })
}
