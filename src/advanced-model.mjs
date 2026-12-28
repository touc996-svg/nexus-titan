import {isAutoMLConfig,isAutoMLArtifact,trainAutoML,predictAutoML} from './automl-lifecycle.mjs'
import {validateQueuedAutoML} from './automl.mjs'
import {spawn,spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {performance} from 'node:perf_hooks'
import {sha} from './store.mjs'
import {requireAccess,ApiError} from './errors.mjs'
import {trainTitanModel,titanPredict,titanPromotionAllowed,validateInput} from './model.ts'
const script=fileURLToPath(new URL('../ml/engine.py',import.meta.url)),python=process.env.TITAN_PYTHON||'python3'
const env={PATH:process.env.PATH||'/usr/bin:/bin',LANG:'C.UTF-8',OPENBLAS_NUM_THREADS:'1',OMP_NUM_THREADS:'1',MKL_NUM_THREADS:'1',PYTHONNOUSERSITE:'1',PYTHONDONTWRITEBYTECODE:'1'}
const optimizeScript=fileURLToPath(new URL('../ml/optimize.py',import.meta.url))
const advanced=x=>x?.engine==='titan.numpy.v2'
const artifactAdvanced=x=>x?.artifact?.format==='titan.numpy.model.v2'
const capped=(raw)=>{const text=JSON.stringify(raw);requireAccess(Buffer.byteLength(text)<12*1024*1024,'model_request_limit',413);return text}
function invoke(raw){
 const p=spawnSync(python,['-I',script],{input:capped(raw),encoding:'utf8',env,timeout:6000,maxBuffer:8*1024*1024,windowsHide:true})
 if(p.error)throw new ApiError('advanced_engine_unavailable',503)
 let response;try{response=JSON.parse(p.stdout.trim().split('\n').at(-1))}catch{throw new ApiError('advanced_engine_failed',503)}
 requireAccess(p.status===0&&response.type==='result',response.type==='error'?response.error:'advanced_engine_failed',400)
 return response.result
}
export function validateAny(input){return isAutoMLConfig(input)?validateQueuedAutoML(input):advanced(input)?invoke({op:'validate',config:input}):validateInput(input)}
export async function trainAny(input,signal,onCheckpoint,resume){
 if(isAutoMLConfig(input))return trainAutoML(input,signal)
 const optimization=input?.engine==='titan.optimization.v1'
 if(!advanced(input)&&!optimization)return trainTitanModel(input,signal)
 requireAccess(!signal?.aborted,'cancelled',409)
 const data=capped(optimization?input:{op:'train',config:input,resume:resume||null})
 return new Promise((resolve,reject)=>{
  const p=spawn(python,['-I',optimization?optimizeScript:script],{env,stdio:['pipe','pipe','ignore'],windowsHide:true})
  let finished=false,line='',result,error
  const clean=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort)}
  const fail=e=>{if(finished)return;finished=true;clean();p.kill('SIGKILL');reject(e)}
  const abort=()=>fail(new ApiError('cancelled',409))
  const timer=setTimeout(()=>fail(new ApiError('advanced_training_timeout',409)),20000)
  signal?.addEventListener('abort',abort,{once:true})
  p.on('error',()=>fail(new ApiError('advanced_engine_unavailable',503)))
  p.stdin.on('error',()=>{})
  p.stdout.setEncoding('utf8')
  p.stdout.on('data',chunk=>{
   if(finished)return;line+=chunk
   if(line.length>12*1024*1024)return fail(new ApiError('checkpoint_limit',413))
   let end
   while((end=line.indexOf('\n'))>=0){const next=line.slice(0,end);line=line.slice(end+1);try{
    const message=JSON.parse(next)
    if(message.type==='checkpoint')onCheckpoint?.(message.checkpoint)
    else if(message.type==='result')result=message.result
    else if(message.type==='error')error=message.error
   }catch(e){return fail(e instanceof ApiError?e:new ApiError('advanced_engine_invalid_output',500))}}
  })
  p.on('close',code=>{if(finished)return;finished=true;clean();if(code!==0||!result)return reject(new ApiError(error||'advanced_training_failed',409));resolve({...result,artifactSha256:sha(result.artifact)})})
  p.stdin.end(data)
 })
}
export function predictAny(result,input,quantized=false){
 if(isAutoMLArtifact(result))return predictAutoML(result,input,quantized)
 if(!artifactAdvanced(result))return titanPredict(result,input,quantized)
 requireAccess(sha(result.artifact)===result.artifactSha256,'artifact_integrity',409)
 const start=performance.now(),r=invoke({op:'predict',artifact:result.artifact,input,quantized})
 return {...r,artifactSha256:result.artifactSha256,totalLatencyMs:performance.now()-start,execution:'local NumPy CPU'}
}
export function promotionAllowed(result){
 if(isAutoMLArtifact(result)){const r=result.manifest.results;return r.holdout.accuracy>=.8&&r.holdout.accuracy>r.baselineAccuracy}
 if(!artifactAdvanced(result))return titanPromotionAllowed(result)
 const r=result.manifest.results,k=result.artifact.architecture.kind
 return k==='transformer'?r.holdout.loss<r.baselineLoss&&r.holdout.loss<r.initialHoldout.loss:r.holdout.accuracy>=.8&&r.holdout.accuracy>r.baselineAccuracy
}

export function inspectAttention(result,prompt){requireAccess(artifactAdvanced(result)&&result.artifact.architecture.kind==='transformer','transformer_required',409);requireAccess(sha(result.artifact)===result.artifactSha256,'artifact_integrity',409);return invoke({op:'attention',artifact:result.artifact,prompt})}
