import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import {performance} from 'node:perf_hooks'
import {sha} from './store.mjs'
import {ApiError,requireAccess} from './errors.mjs'
import {automlOperations,validateQueuedAutoML} from './automl.mjs'
export const isAutoMLConfig=x=>x?.engine==='titan.automl.v1'
export const isAutoMLArtifact=x=>x?.artifact?.format==='titan.automl.model.v1'
const check=(b,e='invalid_automl_artifact',status=400)=>requireAccess(b,e,status)
const finite=x=>typeof x==='number'&&Number.isFinite(x)
const probability=x=>finite(x)&&x>=0&&x<=1
function inspectArtifact(a){
 check(a?.format==='titan.automl.model.v1')
 const {architecture:k,model:m}=a,d=k?.inputs
 check(Number.isInteger(d)&&d>=1&&d<=8&&['logistic','random-forest'].includes(k.kind)&&m?.kind===k.kind)
 const f=m.features
 check(Array.isArray(f)&&f.length>=1&&f.length<=d&&f.every(i=>Number.isInteger(i)&&i>=0&&i<d)&&new Set(f).size===f.length)
 let parameters=0
 if(m.kind==='logistic'){
  check([m.weights,m.means,m.scales].every(x=>Array.isArray(x)&&x.length===f.length&&x.every(finite))&&m.scales.every(x=>x>0)&&finite(m.bias))
  parameters=f.length+1
 }else{
  check(Array.isArray(m.trees)&&m.trees.length>=3&&m.trees.length<=15&&Number.isInteger(m.depth)&&m.depth>=1&&m.depth<=4)
  function visit(n,level){check(n&&typeof n==='object'&&!Array.isArray(n)&&level<=m.depth);parameters++;if(Object.hasOwn(n,'probability')){check(probability(n.probability));return}check(level<m.depth&&f.includes(n.feature)&&finite(n.threshold));visit(n.left,level+1);visit(n.right,level+1)}
  m.trees.forEach(t=>visit(t,0))
 }
 return {dimensions:d,parameters}
}
export function predictAutoML(result,x,quantized=false){
 check(!quantized,'automl_quantization_unsupported',409)
 check(result&&sha(result.artifact)===result.artifactSha256,'artifact_integrity',409)
 const start=performance.now(),a=result.artifact,{dimensions}=inspectArtifact(a),m=a.model
 check(Array.isArray(x)&&x.length===dimensions&&x.every(v=>finite(v)&&Math.abs(v)<=10000),'automl_feature_shape')
 const vote=n=>Object.hasOwn(n,'probability')?n.probability:vote(x[n.feature]<=n.threshold?n.left:n.right)
 let p
 if(m.kind==='logistic'){const z=m.bias+m.weights.reduce((s,w,i)=>s+w*(x[m.features[i]]-m.means[i])/m.scales[i],0);p=1/(1+Math.exp(-Math.max(-40,Math.min(40,z))))}
 else p=m.trees.reduce((s,t)=>s+vote(t),0)/m.trees.length
 check(probability(p),'nonfinite_inference',409)
 return {artifactSha256:result.artifactSha256,probability:p,class:Number(p>=.5),quantized:false,latencyMs:performance.now()-start,execution:'local original AutoML CPU model'}
}
function fit(input){
 const meta=validateQueuedAutoML(input),start=performance.now(),cpu=process.cpuUsage()
 const o=automlOperations.find(x=>x.id===input.operation).run(input.dataset)
 const a={format:'titan.automl.model.v1',architecture:{kind:o.artifact.kind,inputs:meta.dimensions},model:o.artifact}
 const {parameters}=inspectArtifact(a),labels=input.dataset.train.map(r=>r.y),majority=Number(labels.filter(x=>x===1).length>labels.length/2)
 const baselineAccuracy=input.dataset.holdout.filter(r=>r.y===majority).length/meta.holdoutCount
 const result={artifact:a,artifactSha256:sha(a),manifest:{datasetFingerprint:o.datasetFingerprint,parameterCount:a.model.kind==='logistic'?parameters:null,treeNodes:a.model.kind==='random-forest'?parameters:null,operation:input.operation,seed:input.dataset.seed,fitCount:o.fitCount,selection:o.winner??null,results:{holdout:{...o.holdout,n:meta.holdoutCount},baselineAccuracy,quantizedHoldout:null,elapsedMs:performance.now()-start,cpuMicros:process.cpuUsage(cpu),peakRssKiB:null},limitations:['Small binary classification; caller-attested rights and holdout independence.','No quantized AutoML artifact or independent production validation.','CPU counters may include concurrent process work; forest nodes are not neural parameters.']}}
 for(let i=0;i<meta.holdoutCount;i++)check(predictAutoML(result,input.dataset.holdout[i].x).probability===o.holdout.predictions[i].probability,'artifact_replay_mismatch',409)
 return result
}
export function trainAutoML(input,signal){
 validateQueuedAutoML(input);check(!signal?.aborted,'cancelled',409)
 return new Promise((resolve,reject)=>{
  const worker=new Worker(new URL(import.meta.url),{workerData:input,execArgv:[],resourceLimits:{maxOldGenerationSizeMb:64,maxYoungGenerationSizeMb:16}})
  let done=false
  const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);worker.terminate().catch(()=>{});error?reject(error):resolve(value)}
  const abort=()=>finish(new ApiError('cancelled',409)),timer=setTimeout(()=>finish(new ApiError('automl_training_timeout',409)),20000)
  signal?.addEventListener('abort',abort,{once:true})
  worker.on('message',m=>m.result?finish(null,m.result):finish(new ApiError(m.error||'automl_training_failed',409)))
  worker.on('error',()=>finish(new ApiError('automl_worker_failed',409)))
  worker.on('exit',()=>finish(new ApiError('automl_worker_exit',409)))
  if(signal?.aborted)abort()
 })
}
if(!isMainThread&&parentPort&&workerData?.engine==='titan.automl.v1'){
 try{parentPort.postMessage({result:fit(workerData)})}catch(e){parentPort.postMessage({error:e.status?e.message:'automl_training_failed'})}
}
