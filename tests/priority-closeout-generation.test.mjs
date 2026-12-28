import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {openStore,createUser,sha} from '../src/store.mjs'
import {put} from '../src/enterprise-records.mjs'
import {authorizeGeneration,generationStatus} from '../src/generative-media.mjs'
for(const [kind,id,key] of [['image','0162','TITAN_IMAGE_MODEL_DIR'],['video','0164','TITAN_VIDEO_MODEL_DIR']])test('TITAN-'+id+' '+kind+' consent authorization rejects cost, role, step-up and unavailable configuration',()=>{
 const s=openStore(':memory:',randomBytes(32).toString('hex')),u={tenant:'alpha',role:'manager',id:createUser(s,{tenant:'alpha',username:'manager',password:'Synthetic media permit password'})},token=randomBytes(32).toString('hex')
 const vars=['TITAN_MEDIA_ENABLE','TITAN_MEDIA_DEVICE',key],old=vars.map(k=>process.env[k])
 try{
  const b={kind,prompt:'synthetic authorized prompt',seed:42,ttlHours:1,confirm:true,localOnly:true,maxCostCents:0}
  s.run('INSERT INTO sessions VALUES(?,?,?)',sha(token),u.id,Date.now()+60000)
  assert.throws(()=>authorizeGeneration(s,u,token,b),/stepup_required/)
  put(s,u.tenant,'stepup',sha(token),{userId:u.id,expires:Date.now()+60000})
  delete process.env.TITAN_MEDIA_ENABLE
  assert.equal(generationStatus()[kind].configured,false);assert.throws(()=>authorizeGeneration(s,u,token,b),/generation_not_configured/)
  process.env.TITAN_MEDIA_ENABLE='YES_LOCAL_MODELS';process.env[key]='/operator-model-directory';process.env.TITAN_MEDIA_DEVICE='cpu'
  for(const invalid of [{confirm:false},{localOnly:false},{maxCostCents:1}])assert.throws(()=>authorizeGeneration(s,u,token,{...b,...invalid}),/media_generation_consent/)
  assert.throws(()=>authorizeGeneration(s,{...u,role:'engineer'},token,b),/manager_required/)
  assert.throws(()=>authorizeGeneration(s,u,token,{...b,ttlHours:25}),/generation_input/)
  assert.equal(authorizeGeneration(s,u,token,b).device,'cpu')
  console.log(JSON.stringify({capabilityId:'TITAN-'+id,scope:'Authorization policy only; configured path fixture, no model loaded or AI generation performed',consentRequired:true,zeroCost:true,roleDenied:true,stepUp:true}))
 }finally{vars.forEach((k,i)=>old[i]===undefined?delete process.env[k]:process.env[k]=old[i]);s.close()}
})
