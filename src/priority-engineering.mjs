import {performance} from 'node:perf_hooks'
import {arch,platform,availableParallelism,totalmem,freemem} from 'node:os'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {requireAccess,ApiError} from './errors.mjs'
import {modelResult} from './runtime.mjs'
import {measuredPredict} from './engineering.mjs'
import {sha} from './store.mjs'
const model=(s,u,id)=>{const row=s.get('SELECT * FROM models WHERE tenant=? AND id=?',u.tenant,id);requireAccess(row,'not_found',404);return {row,result:modelResult(s,row)}}
const role=u=>requireAccess(['manager','engineer'].includes(u.role),'engineering_role_required',403)
export function modelComparison(s,u,b){
 role(u);requireAccess(typeof b.left==='string'&&typeof b.right==='string'&&b.left!==b.right,'comparison_selection')
 const pair=[model(s,u,b.left),model(s,u,b.right)],manifests=pair.map(x=>x.result.manifest)
 requireAccess(manifests[0].datasetFingerprint&&manifests[0].datasetFingerprint===manifests[1].datasetFingerprint,'comparison_dataset_mismatch',409)
 requireAccess(manifests[0].architecture.kind===manifests[1].architecture.kind,'comparison_task_mismatch',409)
 const rows=pair.map(({row,result:{manifest:m}})=>({id:row.id,name:row.name,revision:row.revision,digest:row.digest,parameters:m.parameterCount??null,accuracy:m.results.holdout.accuracy??null,loss:m.results.holdout.loss??null,elapsedMs:m.results.elapsedMs??null,memory:m.results.memory??(m.results.peakRssKiB?{peakRssKiB:m.results.peakRssKiB}:null),hardware:m.hardware,training:m.trainingParameters}))
 const receipt={datasetFingerprint:manifests[0].datasetFingerprint,rows,scope:'Same recorded dataset fingerprint and task family; historical training observations, not an independent benchmark or hardware-normalized speed comparison.'}
 return receipt
}
export function servingMemory(s,u,b){
 role(u);requireAccess(b.confirm===true,'confirmation_required',403);requireAccess(Array.isArray(b.inputs)&&b.inputs.length>=1&&b.inputs.length<=8,'memory_probe_input_limit')
 const {row}=model(s,u,b.id);requireAccess(row.status==='published','published_model_required',409)
 const before=process.memoryUsage(),samples=[before.rss],out=[],start=performance.now()
 for(const input of b.inputs){try{const r=measuredPredict(s,u,row,input,b.quantized===true);out.push({ok:true,digest:r.artifactSha256,latencyMs:r.totalLatencyMs??r.latencyMs})}catch(e){if(!e.status||e.status>=500)throw e;out.push({ok:false,error:e.message})}samples.push(process.memoryUsage.rss())}
 const receipt={modelId:row.id,modelDigest:row.digest,attempted:out.length,succeeded:out.filter(x=>x.ok).length,results:out,rssBeforeBytes:before.rss,rssSamplesBytes:samples,peakSampledRssBytes:Math.max(...samples),rssAfterBytes:samples.at(-1),elapsedMs:performance.now()-start,scope:'Sequential local serving and audit; shared Node RSS samples omit Python child process memory and between-sample peaks. No production capacity or exclusive allocation claim.'}
 s.audit(u.tenant,u.id,'model.serving_memory',sha(receipt));return receipt
}
export function provenance(s,u,id){
 role(u);const {row,result}=model(s,u,id),m=result.manifest
 const receipt={modelId:row.id,revision:row.revision,artifactSha256:row.digest,manifestSha256:sha(m),datasetFingerprint:m.datasetFingerprint??null,checkpoint:m.checkpoint??null,architecture:m.architecture,dependencies:m.dependencies,trainingParameters:m.trainingParameters,hardware:m.hardware,scope:'Verified registry artifact and manifest digest; unsigned lineage receipt, not SLSA attestation or legal certification.'}
 s.audit(u.tenant,u.id,'model.provenance_export',sha(receipt));return {...receipt,receiptSha256:sha(receipt)}
}
let cached=null
export function computeProfile(s,u){
 role(u)
 if(cached&&Date.now()-cached.recordedAt<30000)return cached
 const script=fileURLToPath(new URL('../ml/hardware_probe.py',import.meta.url)),python=process.env.TITAN_PYTHON||'python3'
 const p=spawnSync(python,['-I',script],{env:{PATH:process.env.PATH||'/usr/bin:/bin',PYTHONNOUSERSITE:'1',PYTORCH_ENABLE_MPS_FALLBACK:'0',OPENBLAS_NUM_THREADS:'1',OMP_NUM_THREADS:'1'},encoding:'utf8',timeout:8000,maxBuffer:64000})
 let probe
 try{if(p.error||p.status!==0)throw Error();probe=JSON.parse(p.stdout)}catch{probe={cpu:{available:false,reason:'python_probe_unavailable'},gpu:{cuda:{available:false,reason:'not_probed'},mps:{available:false,reason:'not_probed'}}}}
 cached={recordedAt:Date.now(),architecture:arch(),platform:platform(),logicalCpus:availableParallelism(),totalMemoryBytes:totalmem(),freeMemoryBytes:freemem(),...probe,scope:'Local runtime compatibility; GPU availability is not GPU inference or training certification. No remote worker or cloud provisioning.'}
 return cached
}
