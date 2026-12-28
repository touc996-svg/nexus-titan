import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomBytes,createHash} from 'node:crypto'
import {openStore,createUser,sha} from '../src/store.mjs'
import {put} from '../src/enterprise-records.mjs'
import {generateMedia,getMedia,deleteMedia} from '../src/generative-media.mjs'
test('TITAN-0162 and TITAN-0164 actual original trained synthetic media generation, authorization, integrity and retention',async()=>{
 const root=mkdtempSync(join(tmpdir(),'titan-media-model-')),path=join(root,'model'),vars=['TITAN_MEDIA_ENABLE','TITAN_MEDIA_ENGINE','TITAN_MEDIA_DEVICE','TITAN_IMAGE_MODEL_DIR','TITAN_VIDEO_MODEL_DIR'],old=vars.map(k=>process.env[k])
 const s=openStore(':memory:',randomBytes(32).toString('hex')),mk=t=>({tenant:t,role:'manager',id:createUser(s,{tenant:t,username:'manager',password:'Synthetic test password'})}),u=mk('alpha'),other=mk('beta'),token=randomBytes(32).toString('hex')
 try{
  const train=spawnSync(process.env.TITAN_PYTHON||'python3',['ml/synthetic_media.py','train',path],{encoding:'utf8',timeout:30000});assert.equal(train.status,0,train.stderr);const manifest=JSON.parse(train.stdout);assert.equal(manifest.trainingExamples,128)
  ;['YES_LOCAL_MODELS','synthetic-gaussian','cpu',path,path].forEach((v,i)=>process.env[vars[i]]=v)
  s.run('INSERT INTO sessions VALUES(?,?,?)',sha(token),u.id,Date.now()+60000);put(s,u.tenant,'stepup',sha(token),{userId:u.id,expires:Date.now()+60000})
  for(const [kind,id] of [['image','TITAN-0162'],['video','TITAN-0164']]){
   const b={kind,prompt:'circle',seed:42,ttlHours:1,confirm:true,localOnly:true,maxCostCents:0}
   await assert.rejects(generateMedia(s,u,token,{...b,confirm:false}),/media_generation_consent/)
   const r=await generateMedia(s,u,token,b);assert.equal(r.engine,'titan.synthetic.gaussian.v1');assert.equal(r.modelDigest,manifest.sha256);assert.equal(r.mime,kind==='image'?'image/png':'video/mp4')
   const asset=getMedia(s,u,r.id),raw=Buffer.from(asset.data,'base64');assert.equal(createHash('sha256').update(raw).digest('hex'),r.sha256);assert.throws(()=>getMedia(s,other,r.id),/not_found/)
   const second=await generateMedia(s,u,token,{...b,seed:43});assert.notEqual(second.sha256,r.sha256)
   assert.equal(deleteMedia(s,u,{id:r.id,confirm:true}).deleted,true);assert.throws(()=>getMedia(s,u,r.id),/not_found/)
   deleteMedia(s,u,{id:second.id,confirm:true})
   console.log(JSON.stringify({capabilityId:id,trainingExamples:manifest.trainingExamples,engine:r.engine,modelDigest:r.modelDigest,artifactDigest:r.sha256,bytes:r.bytes,seedVariation:true,tenantDenied:true,consentDenied:true,deleted:true,scope:'Actual trained synthetic shape generator; image decode or 8-frame MP4 decode; not general prompt-to-media or Diffusers acceptance'}))
  }
 }finally{vars.forEach((k,i)=>old[i]===undefined?delete process.env[k]:process.env[k]=old[i]);s.close();rmSync(root,{recursive:true,force:true})}
})
