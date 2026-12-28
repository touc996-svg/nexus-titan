import {createHash} from 'node:crypto'
import {arch,platform,cpus,totalmem} from 'node:os'
import {performance} from 'node:perf_hooks'
import {setImmediate as yieldTurn} from 'node:timers/promises'
import {requireAccess} from './errors.mjs'

const sha=(x:unknown)=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
type Sample={x:number[];y:0|1}
type Architecture={inputs:number;hidden:number;activation:'tanh'|'relu';optimizer:'sgd'|'momentum';loss:'binary-cross-entropy'}
type Run={dataset:{provenance:string;license:string;authorizedForTraining:true;synthetic:boolean;train:Sample[];validation:Sample[];holdout:Sample[]};architecture:Architecture;parameters:{seed:number;epochs:number;learningRates:number[];patience:number}}
const keys=(v:unknown,names:string[])=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===names.length&&names.every(k=>Object.hasOwn(v,k))
const integer=(v:unknown,min:number,max:number)=>Number.isInteger(v)&&Number(v)>=min&&Number(v)<=max
const num=(v:unknown,min:number,max:number)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max
const str=(v:unknown,min:number,max:number)=>typeof v==='string'&&v.trim().length>=min&&v.length<=max
const features=(x:unknown):x is number[]=>Array.isArray(x)&&x.length>=1&&x.length<=8&&x.every(v=>num(v,-10,10))
export function validateInput(raw:unknown):Run{
 const r=raw as Run
 requireAccess(keys(r,['dataset','architecture','parameters']),'titan_invalid_training_input')
 const {dataset:d,architecture:a,parameters:p}=r
 requireAccess(keys(d,['provenance','license','authorizedForTraining','synthetic','train','validation','holdout'])&&str(d.provenance,4,240)&&str(d.license,2,160)&&d.authorizedForTraining===true&&typeof d.synthetic==='boolean','titan_dataset_authorization')
 requireAccess(keys(a,['inputs','hidden','activation','optimizer','loss'])&&integer(a.inputs,1,8)&&integer(a.hidden,0,12)&&['tanh','relu'].includes(a.activation)&&['sgd','momentum'].includes(a.optimizer)&&a.loss==='binary-cross-entropy','titan_architecture_invalid')
 requireAccess(keys(p,['seed','epochs','learningRates','patience'])&&integer(p.seed,1,2147483647)&&integer(p.epochs,5,160)&&integer(p.patience,3,40)&&Array.isArray(p.learningRates)&&p.learningRates.length>=1&&p.learningRates.length<=3&&p.learningRates.every(v=>num(v,.001,.2)),'titan_parameters_invalid')
 for(const [data,min,max] of [[d.train,12,128],[d.validation,6,64],[d.holdout,6,64]] as const)requireAccess(Array.isArray(data)&&data.length>=min&&data.length<=max&&data.every(r=>keys(r,['x','y'])&&features(r.x)&&(r.y===0||r.y===1)),'titan_dataset_invalid')
 return r
}
type Weights={hidden:number[][];output:number[]}
export const rng=(seed:number)=>{requireAccess(integer(seed,1,4294967295),'titan_seed_invalid');return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}}
export function seededEpochOrder(length:number,random:()=>number){
 requireAccess(integer(length,1,128),'titan_shuffle_length')
 const order=Array.from({length},(_,i)=>i)
 for(let i=order.length-1;i>0;i--){const j=Math.floor(random()*(i+1));requireAccess(integer(j,0,i),'titan_shuffle_rng');[order[i],order[j]]=[order[j],order[i]]}
 return order
}
export function momentumUpdate(weight:number,velocity:number,gradient:number,rate:number,momentum:number){
 requireAccess([weight,velocity,gradient].every(Number.isFinite)&&num(rate,.001,.2)&&num(momentum,0,.99),'titan_nonfinite_training',409)
 const nextVelocity=momentum*velocity+gradient,nextWeight=weight-rate*nextVelocity
 requireAccess(Number.isFinite(nextVelocity)&&Number.isFinite(nextWeight),'titan_nonfinite_training',409)
 return [nextWeight,nextVelocity]
}
export function finiteTraining(weights:Weights,loss:number){
 requireAccess(Number.isFinite(loss)&&[...weights.hidden,weights.output].flat().every(Number.isFinite),'titan_nonfinite_training',409)
}
const activate=(a:Architecture,n:number)=>a.activation==='tanh'?Math.tanh(n):Math.max(0,n)
const deriv=(a:Architecture,v:number)=>a.activation==='tanh'?1-v*v:Number(v>0)
const sigmoid=(v:number)=>1/(1+Math.exp(-Math.max(-40,Math.min(40,v))))
const dot=(w:number[],x:number[])=>w.reduce((s,v,i)=>s+v*(i===x.length?1:x[i]),0)
const forward=(a:Architecture,w:Weights,x:number[])=>{
 const h=a.hidden?w.hidden.map(row=>activate(a,dot(row,x))):x
 return {h,p:sigmoid(dot(w.output,h))}
}
function metrics(a:Architecture,w:Weights,data:Sample[]){
 let correct=0,loss=0,tp=0,tn=0,fp=0,fn=0
 for(const {x,y} of data){const p=forward(a,w,x).p,pred=Number(p>=.5);correct+=Number(pred===y);loss-=y*Math.log(Math.max(1e-12,p))+(1-y)*Math.log(Math.max(1e-12,1-p));if(y)pred?tp++:fn++;else pred?fp++:tn++}
 return {examples:data.length,accuracy:correct/data.length,loss:loss/data.length,confusion:{tp,tn,fp,fn}}
}
export function weights(a:Architecture,seed:number):Weights{
 requireAccess(integer(a.inputs,1,8)&&integer(a.hidden,0,12),'titan_architecture_invalid')
 const r=rng(seed),init=(n:number)=>Array.from({length:n},()=> (r()-.5)*.5)
 return {hidden:Array.from({length:a.hidden},()=>init(a.inputs+1)),output:init((a.hidden||a.inputs)+1)}
}
function copy(w:Weights):Weights{return {hidden:w.hidden.map(row=>[...row]),output:[...w.output]}}
const parameters=(a:Architecture)=>a.hidden*(a.inputs+1)+(a.hidden||a.inputs)+1
function validate(input:Run){
 const seen=new Set<string>()
 for(const split of [input.dataset.train,input.dataset.validation,input.dataset.holdout]){
  requireAccess(new Set(split.map(r=>r.y)).size===2,'titan_both_classes_required',400)
  for(const r of split){requireAccess(r.x.length===input.architecture.inputs,'titan_tensor_shape',400);const key=sha(r.x);requireAccess(!seen.has(key),'titan_duplicate_feature_vector',400);seen.add(key)}
 }
 requireAccess(new Set(input.parameters.learningRates).size===input.parameters.learningRates.length,'titan_duplicate_learning_rate',400)
}
function quantize(w:Weights){
 const rows=[...w.hidden,w.output],max=Math.max(...rows.flat().map(Math.abs)),scale=max?max/127:1
 return {scale,hidden:w.hidden.map(row=>row.map(v=>Math.round(v/scale))),output:w.output.map(v=>Math.round(v/scale))}
}
function dequantize(w:ReturnType<typeof quantize>):Weights{return {hidden:w.hidden.map(row=>row.map(v=>v*w.scale)),output:w.output.map(v=>v*w.scale)}}
let active=0
/** Bounded CPU-only experiment. Validation selects checkpoints/rates; holdout does not participate in optimization. */
export async function trainTitanModel(raw:unknown,signal?:AbortSignal){
 const input=validateInput(raw)
 validate(input);requireAccess(active<2,'titan_cpu_busy',429);active++
 const started=performance.now(),cpuStart=process.cpuUsage()
 try{
  const {architecture:a,dataset:d,parameters:p}=input
  const check=()=>{requireAccess(!signal?.aborted,'cancelled',409);requireAccess(performance.now()-started<8000,'titan_training_timeout',409)}
  let chosen:{weights:Weights;epoch:number;rate:number;validation:ReturnType<typeof metrics>}|undefined
  const experiments=[];const startRss=process.memoryUsage.rss();let peakSampledRss=startRss
  for(const rate of p.learningRates){
   const w=weights(a,p.seed),velocity={hidden:w.hidden.map(row=>row.map(()=>0)),output:w.output.map(()=>0)},random=rng(p.seed+1)
   let best:{weights:Weights;epoch:number;rate:number;validation:ReturnType<typeof metrics>}|undefined
   let stale=0,epochsRun=0;const history=[];const initialWeightsSha256=sha(w)
   const update=(row:number[],v:number[],i:number,g:number)=>{[row[i],v[i]]=momentumUpdate(row[i],v[i],g,rate,a.optimizer==='momentum'?.9:0)}
   for(let epoch=1;epoch<=p.epochs;epoch++){
    check()
    const order=seededEpochOrder(d.train.length,random)
    for(const i of order){
     const {x,y}=d.train[i],{h,p:prediction}=forward(a,w,x),error=prediction-y
     const delta=a.hidden?h.map((v,j)=>error*w.output[j]*deriv(a,v)):[]
     for(let j=0;j<w.output.length;j++)update(w.output,velocity.output,j,error*(j===h.length?1:h[j]))
     for(let j=0;j<a.hidden;j++)for(let k=0;k<=a.inputs;k++)update(w.hidden[j],velocity.hidden[j],k,delta[j]*(k===x.length?1:x[k]))
    }
    epochsRun=epoch
    const validation=metrics(a,w,d.validation)
    finiteTraining(w,validation.loss);history.push({epoch,loss:validation.loss});peakSampledRss=Math.max(peakSampledRss,process.memoryUsage.rss())
    if(!best||validation.loss<best.validation.loss-1e-9){best={weights:copy(w),epoch,rate,validation};stale=0}else stale++
    if(stale>=p.patience)break
    await yieldTurn()
   }
   check();requireAccess(best,'titan_no_checkpoint',409)
   experiments.push({learningRate:rate,epochsRun,bestEpoch:best.epoch,validation:best.validation,checkpointSha256:sha(best.weights),initialWeightsSha256,history})
   if(!chosen||best.validation.loss<chosen.validation.loss)chosen=best
  }
  requireAccess(chosen,'titan_no_checkpoint',409);check()
  const checkpoint=chosen.weights,quantized=quantize(checkpoint)
  const evaluation=metrics(a,checkpoint,d.holdout),edgeEvaluation=metrics(a,dequantize(quantized),d.holdout)
  const majority=Number(d.train.filter(r=>r.y===1).length>=d.train.length/2)
  const baselineAccuracy=d.holdout.filter(r=>r.y===majority).length/d.holdout.length
  const artifact={format:'nexus.titan.dense-binary.v1' as const,architecture:a,checkpoint,quantized}
  const artifactSha256=sha(artifact)
  const cpu=process.cpuUsage(cpuStart)
  return {artifact,artifactSha256,manifest:{
    datasetFingerprint:sha(d),splitFingerprints:{train:sha(d.train),validation:sha(d.validation),holdout:sha(d.holdout)},provenance:d.provenance,license:d.license,synthetic:d.synthetic,authorization:'Manager attestation; rights independently unverified',
    architecture:a,parameterCount:parameters(a),trainingParameters:p,randomSeeds:{initialization:p.seed,shuffle:p.seed+1},dependencies:{node:process.version,engine:'nexus.titan.dense-binary.v1'},hardware:{platform:platform(),arch:arch(),cpu:cpus()[0]?.model||'unknown',logicalCpus:cpus().length,totalMemoryBytes:totalmem()},checkpoint:{sha256:sha(checkpoint),epoch:chosen.epoch,selectedLearningRate:chosen.rate},
    methodology:'Separately supplied labeled splits; exact feature-vector duplicates rejected across all splits. Validation BCE selects checkpoint and learning rate; holdout evaluated after selection. Baseline: majority class from training split. No cross-validation or external validation.',
    results:{experiments,train:metrics(a,checkpoint,d.train),validation:chosen.validation,holdout:evaluation,baselineAccuracy,quantizedHoldout:edgeEvaluation,artifactBytes:Buffer.byteLength(JSON.stringify(artifact)),elapsedMs:performance.now()-started,processCpuMicroseconds:cpu,memory:{startRssBytes:startRss,peakSampledRssBytes:peakSampledRss,endRssBytes:process.memoryUsage.rss(),scope:'Shared Node process RSS sampled at epochs, not model-exclusive peak allocation.'},externalComputeInvocations:0},
    limitations:['Small binary tabular classifier; no frontier capability, privacy, generalization or external superiority claim.','Synthetic fixtures are not representative of production. Holdout labels are caller-supplied and independence is not externally verified.','Quantized weights are dequantized to JS numbers at inference; no integer-kernel speedup claim. Process CPU measurement may include concurrent work.']
   }}
 }finally{active--}
}
export function titanPredict(result:Awaited<ReturnType<typeof trainTitanModel>>,x:unknown,quantized=false){
 requireAccess(features(x),'titan_invalid_features',400);const p={data:x as number[]}
 const {artifact,artifactSha256}=result;requireAccess(sha(artifact)===artifactSha256,'titan_artifact_integrity',409)
 requireAccess(p.data.length===artifact.architecture.inputs,'titan_tensor_shape',400)
 const start=performance.now(),probability=forward(artifact.architecture,quantized?dequantize(artifact.quantized):artifact.checkpoint,p.data).p
 return {artifactSha256,probability,class:Number(probability>=.5),quantized,latencyMs:performance.now()-start,execution:'local CPU; no external model'}
}
export function titanPromotionAllowed(r:Awaited<ReturnType<typeof trainTitanModel>>){
 const m=r.manifest.results
 // Fixed bounded demonstration acceptance rule, not a general model certification.
 return m.holdout.accuracy>=.8&&m.holdout.accuracy>m.baselineAccuracy
}
