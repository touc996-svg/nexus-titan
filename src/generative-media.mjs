import {createHash,randomUUID} from 'node:crypto'
import {spawn} from 'node:child_process'
import {mkdtemp,rm,readFile,stat} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,isAbsolute} from 'node:path'
import {fileURLToPath} from 'node:url'
import {requireAccess,ApiError} from './errors.mjs'
import {sha} from './store.mjs'
import {read,put,remove,list,count} from './enterprise-records.mjs'
import {requireStep} from './enterprise-v5.mjs'
const active=new Set(),digest=b=>createHash('sha256').update(b).digest('hex')
const CHUNK=64000,MAX=4*1024*1024
function config(kind){
 const model=process.env[kind==='image'?'TITAN_IMAGE_MODEL_DIR':'TITAN_VIDEO_MODEL_DIR']
 const device=process.env.TITAN_MEDIA_DEVICE||'cpu',engine=process.env.TITAN_MEDIA_ENGINE||'diffusers'
 return process.env.TITAN_MEDIA_ENABLE==='YES_LOCAL_MODELS'&&model&&isAbsolute(model)&&['diffusers','synthetic-gaussian'].includes(engine)&&['cpu','mps','cuda'].includes(device)&&(engine!=='synthetic-gaussian'||device==='cpu')?{model,device,engine}:null
}
export function generationStatus(){return Object.fromEntries(['image','video'].map(k=>[k,{configured:!!config(k),device:config(k)?.device??null,engine:config(k)?.engine??null,verified:false}]))}
export function authorizeGeneration(s,u,token,b){
 requireAccess(u.role==='manager','manager_required',403);requireStep(s,u,token)
 requireAccess(b.confirm===true&&b.localOnly===true&&b.maxCostCents===0,'media_generation_consent',403)
 requireAccess(['image','video'].includes(b.kind)&&typeof b.prompt==='string'&&b.prompt.trim()&&b.prompt.length<=1000&&Number.isInteger(b.seed)&&b.seed>=0&&b.seed<=2147483647&&Number.isInteger(b.ttlHours)&&b.ttlHours>=1&&b.ttlHours<=24,'generation_input')
 const c=config(b.kind);requireAccess(c,'generation_not_configured',409)
 requireAccess(!active.size,'generation_busy',429)
 return c
}
const removeAsset=(s,t,r)=>{for(let i=0;i<r.data.chunks;i++)remove(s,t,'ai_media_chunk',r.id+':'+i);remove(s,t,'ai_media',r.id)}
async function execute(c,b,signal){
 const dir=await mkdtemp(join(tmpdir(),'titan-gen-'))
 try{
  const output=join(dir,b.kind==='image'?'asset.png':'asset.mp4')
  const cmd=fileURLToPath(new URL(c.engine==='synthetic-gaussian'?'../ml/synthetic_media.py':'../ml/generate_media.py',import.meta.url))
  const r=await new Promise((resolve,reject)=>{
   const env=Object.fromEntries(['PATH','HOME','TMPDIR','TMP','TEMP','SystemRoot','VIRTUAL_ENV','HF_HOME'].filter(k=>process.env[k]!==undefined).map(k=>[k,process.env[k]]))
   const child=spawn(process.env.TITAN_PYTHON||'python3',['-I',cmd],{env:{...env,HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',PYTORCH_ENABLE_MPS_FALLBACK:'0'},stdio:['pipe','pipe','ignore'],signal:AbortSignal.any([AbortSignal.timeout(100000),...(signal?[signal]:[])])})
   let out='';child.stdout.on('data',v=>{out+=v;if(out.length>8192)child.kill()})
   child.stdin.on('error',()=>{});child.once('error',reject);child.once('close',code=>{if(code!==0)return reject(Error('generation_failed'));try{resolve(JSON.parse(out))}catch(e){reject(e)}})
   child.stdin.end(JSON.stringify({...c,kind:b.kind,prompt:b.prompt,seed:b.seed,output}))
  }).catch(()=>{throw new ApiError('local_media_generation_failed',502)})
  const st=await stat(output);requireAccess(st.isFile()&&st.size<=MAX&&st.size>0,'generated_media_size',502)
  const data=await readFile(output)
  requireAccess(r.bytes===data.length&&r.sha256===digest(data)&&r.mime===(b.kind==='image'?'image/png':'video/mp4')&&r.device===c.device&&r.seed===b.seed,'generated_media_integrity',502)
  return {data,receipt:r}
 }finally{await rm(dir,{recursive:true,force:true})}
}
export async function generateMedia(s,u,token,b,signal){
 const c=authorizeGeneration(s,u,token,b);active.add(u.tenant)
 try{
  s.tx(()=>{for(const r of list(s,u.tenant,'ai_media',10))if(r.data.expires<=Date.now())removeAsset(s,u.tenant,r);requireAccess(count(s,u.tenant,'ai_media')<5,'media_quota',429);s.audit(u.tenant,u.id,'generation.authorized',sha({kind:b.kind,prompt:sha(b.prompt),seed:b.seed}))})
  const {data,receipt}=await execute(c,b,signal)
  requireAccess(!signal?.aborted,'generation_cancelled',409)
  // Check live authorization again before persisting; no late commit after session revocation.
  requireAccess(s.get('SELECT u.id FROM users u JOIN sessions ss ON ss.user_id=u.id WHERE u.tenant=? AND u.id=? AND u.active=1 AND u.role=? AND ss.digest=? AND ss.expires>?',u.tenant,u.id,'manager',sha(token),Date.now()),'generation_owner_revoked',403)
  const id=randomUUID(),created=Date.now(),meta={owner:u.id,kind:b.kind,...receipt,promptDigest:sha(b.prompt),created,expires:created+b.ttlHours*3600000,chunks:Math.ceil(data.length/CHUNK),scope:receipt.scope||'Local configured AI model output; SHA-256 verifies artifact bytes, not model identity or commercial licensing.'}
  return s.tx(()=>{for(let i=0;i<meta.chunks;i++)put(s,u.tenant,'ai_media_chunk',id+':'+i,{data:data.subarray(i*CHUNK,(i+1)*CHUNK).toString('base64')});put(s,u.tenant,'ai_media',id,meta);s.audit(u.tenant,u.id,'generation.completed',receipt.sha256);return {id,...meta}})
 }finally{active.delete(u.tenant)}
}
function metadata(s,u,id){requireAccess(typeof id==='string'&&/^[a-f0-9-]{36}$/.test(id),'asset_id');const r=read(s,u.tenant,'ai_media',id);requireAccess(r?.data.owner===u.id,'not_found',404);return r}
export function getMedia(s,u,id){
 const r=metadata(s,u,id);requireAccess(r.data.expires>Date.now(),'not_found',404)
 requireAccess(Number.isInteger(r.data.chunks)&&r.data.chunks>0&&r.data.chunks<=Math.ceil(MAX/CHUNK),'generated_media_integrity',409)
 const raw=Buffer.concat(Array.from({length:r.data.chunks},(_,i)=>{const chunk=read(s,u.tenant,'ai_media_chunk',id+':'+i);requireAccess(chunk,'generated_media_integrity',409);return Buffer.from(chunk.data.data,'base64')}))
 requireAccess(raw.length===r.data.bytes&&digest(raw)===r.data.sha256,'generated_media_integrity',409)
 return {id,...r.data,data:raw.toString('base64')}
}
export function listMedia(s,u){return list(s,u.tenant,'ai_media',10).filter(r=>r.data.owner===u.id&&r.data.expires>Date.now()).map(r=>({id:r.id,...r.data}))}
export function deleteMedia(s,u,b){requireAccess(b.confirm===true,'confirmation_required',403);return s.tx(()=>{const r=metadata(s,u,b.id);removeAsset(s,u.tenant,r);s.audit(u.tenant,u.id,'generation.deleted',r.data.sha256);return {deleted:true,id:r.id}})}
