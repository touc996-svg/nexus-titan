import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture} from '../src/fixture.mjs'
import {trainTitanModel,titanPredict} from '../src/model.ts'
import {sha} from '../src/store.mjs'
const emit=(id,output)=>console.log(JSON.stringify({capabilityId:'TITAN-'+id,output}))
const fixtureSmall=()=>{const x=fixture();x.parameters.epochs=12;return x}
test('TITAN-0013 actual tanh and ReLU training; unsupported activation rejected',async()=>{
 const a=fixtureSmall(),b=structuredClone(a);b.architecture.activation='relu'
 const x=await trainTitanModel(a),y=await trainTitanModel(b)
 assert.equal(x.artifact.architecture.activation,'tanh');assert.equal(y.artifact.architecture.activation,'relu')
 assert.notEqual(x.artifactSha256,y.artifactSha256)
 const manual=(model,row)=>{const {architecture,checkpoint}=model.artifact;const dot=(w,f)=>w.reduce((n,v,i)=>n+v*(f[i]??1),0);const hidden=checkpoint.hidden.map(w=>architecture.activation==='relu'?Math.max(0,dot(w,row)):Math.tanh(dot(w,row)));return 1/(1+Math.exp(-dot(checkpoint.output,hidden)))}
 for(const m of [x,y])assert.ok(Math.abs(titanPredict(m,[.3,.2]).probability-manual(m,[.3,.2]))<1e-12)
 b.architecture.activation='unknown';await assert.rejects(trainTitanModel(b),/architecture_invalid/)
 emit('0013',{activations:['tanh','relu'],actualIndependentForwardComparison:true,unsupportedRejected:true})
})
test('TITAN-0014 SGD and momentum optimize actual weights; invalid optimizer rejected',async()=>{
 const a=fixtureSmall(),b=structuredClone(a);a.architecture.optimizer='sgd';b.architecture.optimizer='momentum'
 const x=await trainTitanModel(a),y=await trainTitanModel(b);assert.notEqual(sha(x.artifact.checkpoint),sha(y.artifact.checkpoint))
 assert.equal(x.manifest.architecture.optimizer,'sgd');assert.equal(y.manifest.architecture.optimizer,'momentum')
 b.architecture.optimizer='unknown';await assert.rejects(trainTitanModel(b),/architecture_invalid/)
 emit('0014',{sgdLoss:x.manifest.results.validation.loss,momentumLoss:y.manifest.results.validation.loss,distinctWeights:true,unsupportedRejected:true})
})
test('TITAN-0015 binary cross entropy matches independent holdout calculation; invalid loss rejected',async()=>{
 const f=fixtureSmall(),r=await trainTitanModel(f)
 const expected=f.dataset.holdout.reduce((s,{x,y})=>{const p=titanPredict(r,x).probability;return s-(y*Math.log(Math.max(1e-12,p))+(1-y)*Math.log(Math.max(1e-12,1-p)))},0)/f.dataset.holdout.length
 assert.ok(Math.abs(expected-r.manifest.results.holdout.loss)<1e-12)
 f.architecture.loss='mse';await assert.rejects(trainTitanModel(f),/architecture_invalid/)
 emit('0015',{expected,observed:r.manifest.results.holdout.loss,unsupportedRejected:true})
})
test('TITAN-0022 patience actually stops non-improving validation; invalid patience rejected',async()=>{
 const f=fixture();f.parameters={seed:42,epochs:70,learningRates:[.08],patience:3}
 f.dataset.validation=f.dataset.validation.map(r=>({...r,y:1-r.y}))
 const r=await trainTitanModel(f),e=r.manifest.results.experiments[0]
 assert.ok(e.epochsRun<f.parameters.epochs);assert.equal(e.epochsRun-e.bestEpoch,f.parameters.patience)
 f.parameters.patience=0;await assert.rejects(trainTitanModel(f),/parameters_invalid/)
 emit('0022',{configuredEpochs:70,epochsRun:e.epochsRun,bestEpoch:e.bestEpoch,patience:3,invalidRejected:true})
})
test('TITAN-0028 recorded checkpoint digest verified against actual weights; tampered artifact rejected',async()=>{
 const r=await trainTitanModel(fixtureSmall())
 assert.equal(r.manifest.checkpoint.sha256,sha(r.artifact.checkpoint))
 const altered=structuredClone(r);altered.artifact.checkpoint.output[0]+=.01
 assert.throws(()=>titanPredict(altered,[.3,.2]),/artifact_integrity/)
 emit('0028',{observedDigest:r.manifest.checkpoint.sha256,manualDigest:sha(r.artifact.checkpoint),tamperRejected:true})
})
test('TITAN-0033 validation loss ranks learning-rate candidates independently of holdout labels',async()=>{
 const f=fixtureSmall(),r=await trainTitanModel(f),e=[...r.manifest.results.experiments].sort((a,b)=>a.validation.loss-b.validation.loss)
 assert.equal(r.manifest.checkpoint.selectedLearningRate,e[0].learningRate);assert.equal(r.manifest.results.validation.loss,e[0].validation.loss)
 const altered=structuredClone(f);altered.dataset.holdout=altered.dataset.holdout.map(x=>({...x,y:1-x.y}));const s=await trainTitanModel(altered)
 assert.equal(s.manifest.checkpoint.sha256,r.manifest.checkpoint.sha256);assert.notEqual(s.manifest.results.holdout.accuracy,r.manifest.results.holdout.accuracy)
 f.parameters.learningRates=[.08,.08];await assert.rejects(trainTitanModel(f),/duplicate_learning_rate/)
 emit('0033',{ranked:e.map(x=>({rate:x.learningRate,loss:x.validation.loss})),holdoutLabelChangeDidNotAffectSelection:true,duplicateRateRejected:true})
})
test('TITAN-0057 model provenance and licensing metadata from authorized input; blank license and denied rights rejected',async()=>{
 const f=fixtureSmall(),r=await trainTitanModel(f)
 assert.equal(r.manifest.license,f.dataset.license);assert.equal(r.manifest.provenance,f.dataset.provenance);assert.match(r.manifest.authorization,/unverified/)
 f.dataset.license='';await assert.rejects(trainTitanModel(f),/dataset_authorization/)
 f.dataset.license='CC0';f.dataset.authorizedForTraining=false;await assert.rejects(trainTitanModel(f),/dataset_authorization/)
 emit('0057',{license:r.manifest.license,provenance:r.manifest.provenance,blankLicenseRejected:true,deniedRightsRejected:true,scope:r.manifest.authorization})
})
test('TITAN-0024 concurrent CPU training is bounded; third actual run denied; cancellation releases slot',async()=>{
 const a=new AbortController(),b=new AbortController()
 const first=trainTitanModel(fixture(),a.signal),second=trainTitanModel(fixture(),b.signal)
 const settled=Promise.allSettled([first,second])
 await assert.rejects(trainTitanModel(fixture()),/cpu_busy/)
 a.abort();b.abort();const done=await settled;assert.ok(done.every(x=>x.status==='rejected'&&/cancelled/.test(x.reason.message)))
 const r=await trainTitanModel(fixtureSmall());assert.ok(r.artifactSha256)
 emit('0024',{concurrentLimit:2,thirdRejected:true,cancelled:2,slotReused:true,scope:'Process-local CPU concurrency ceiling, not distributed scheduling.'})
})
