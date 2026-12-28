import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
test('TITAN-0371 supplied Mac MPS receipt integrity, portable holdout replay and unsupported device denial',()=>{
 const path='evidence/priority-closeout/mac-gpu-training.json'
 const run=p=>spawnSync(process.env.TITAN_PYTHON||'python3',['-m','ml.verify_gpu_receipt',p,'datasets/mlp.json'],{encoding:'utf8'})
 const r=run(path);assert.equal(r.status,0,r.stderr)
 const observed=JSON.parse(r.stdout);assert.equal(observed.reportedMacDevice,'mps');assert.equal(observed.observedCpuHoldoutAccuracy,1);assert.equal(observed.examples,30);assert.equal(observed.unsupportedDeviceDenied,true)
 const d=mkdtempSync(join(tmpdir(),'titan-gpu-receipt-'))
 try{const file=join(d,'tampered.json'),receipt=JSON.parse(readFileSync(path,'utf8'));receipt.artifact.weights.b0[0]+=1;writeFileSync(file,JSON.stringify(receipt));const bad=run(file);assert.notEqual(bad.status,0);assert.match(bad.stderr,/artifact_digest_mismatch/)}finally{rmSync(d,{recursive:true,force:true})}
 console.log(JSON.stringify({...observed,tamperedWeightsDenied:true}))
})
