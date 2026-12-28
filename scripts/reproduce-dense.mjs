import {trainTitanModel} from '../src/model.ts'
import {fixture} from '../src/fixture.mjs'
const expected=process.argv[2]
if(expected!==undefined&&!/^[a-f0-9]{64}$/.test(expected))throw Error('expected_digest_invalid')
const a=await trainTitanModel(fixture()),b=await trainTitanModel(fixture())
if(a.artifactSha256!==b.artifactSha256||expected&&a.artifactSha256!==expected)throw Error('artifact_reproduction_mismatch')
console.log(JSON.stringify({artifactSha256:a.artifactSha256,datasetFingerprint:a.manifest.datasetFingerprint,checkpoint:a.manifest.checkpoint,reproduced:true,holdout:a.manifest.results.holdout,hardware:a.manifest.hardware,scope:'Two actual deterministic original dense CPU trainings; no cross-platform bitwise guarantee or independent generalization.'}))
