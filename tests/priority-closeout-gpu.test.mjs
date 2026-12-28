import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {openStore,createUser,sha} from '../src/store.mjs'
import {gpuPropose,gpuDecide,gpuClaim,gpuStatus} from '../src/gpu-authorization.mjs'
import {put,quarantineRestoredEnterprise} from '../src/enterprise-records.mjs'
test('TITAN-0268 remote GPU one-shot bounded authorization, independent approval, actor and artifact denial',()=>{
 const s=openStore(':memory:',randomBytes(32).toString('hex')),mk=(tenant,username,role)=>({tenant,role,id:createUser(s,{tenant,username,role,password:'Synthetic GPU policy password'})})
 const a=mk('alpha','requester','manager'),m=mk('alpha','approver','manager'),w=mk('alpha','worker','engineer'),foreign=mk('beta','manager','manager'),token=randomBytes(32).toString('hex')
 const ks=['TITAN_REMOTE_GPU_ENABLE','TITAN_REMOTE_GPU_WORKER_ID','TITAN_REMOTE_GPU_CEILING_CENTS_PER_MINUTE','TITAN_REMOTE_GPU_MAX_CENTS'],old=ks.map(k=>process.env[k])
 try{
  const request={confirm:true,acceptPotentialCharges:true,minutes:5,maxCostCents:20,configDigest:'1'.repeat(64),datasetDigest:'2'.repeat(64)}
  delete process.env[ks[0]];assert.throws(()=>gpuPropose(s,a,request),/remote_gpu_disabled/)
  ;['YES_APPROVED_SEPARATE_WORKER',w.id,'3','30'].forEach((v,i)=>process.env[ks[i]]=v)
  assert.equal(gpuStatus().dispatchAvailable,false)
  assert.throws(()=>gpuPropose(s,a,{...request,maxCostCents:14}),/remote_gpu_budget/)
  assert.throws(()=>gpuPropose(s,a,{...request,acceptPotentialCharges:false}),/explicit_consent/)
  const {id}=gpuPropose(s,a,request);const b={id,approve:true,confirm:true}
  assert.throws(()=>gpuClaim(s,w,{...request,id}),/gpu_permit_state/)
  s.run('INSERT INTO sessions VALUES(?,?,?)',sha(token),m.id,Date.now()+60000);assert.throws(()=>gpuDecide(s,m,token,b),/stepup_required/)
  put(s,m.tenant,'stepup',sha(token),{userId:m.id,expires:Date.now()+60000})
  assert.throws(()=>gpuClaim(s,{...foreign,role:'engineer'},{...request,id}),/not_found/)
  assert.equal(gpuDecide(s,m,token,b).state,'approved')
  assert.throws(()=>gpuClaim(s,w,{...request,id,configDigest:'0'.repeat(64)}),/artifact_mismatch/)
  assert.equal(gpuClaim(s,w,{...request,id}).dispatch,false)
  assert.throws(()=>gpuClaim(s,w,{...request,id}),/gpu_permit_state/)
  assert.equal(quarantineRestoredEnterprise(s).paused,1)
  assert.equal(s.verifyAudit('alpha').invalid,0)
  console.log(JSON.stringify({capabilityId:'TITAN-0268',scope:'Actual encrypted authorization state and one-shot claim; no remote GPU dispatch or cost verification',maxCostCents:20,workerAssigned:true,approved:true,replayDenied:true,restoreQuarantined:true}))
 }finally{ks.forEach((k,i)=>old[i]===undefined?delete process.env[k]:process.env[k]=old[i]);s.close()}
})
