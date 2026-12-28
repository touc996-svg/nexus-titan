import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {verificationOperations} from '../src/verification.mjs'
const path='evidence/v3-batch04/node-tests.log'
const log=readFileSync(path,'utf8')
assert.match(log,/ℹ fail 0/)
const registry=JSON.parse(readFileSync('docs/capabilities.json','utf8'))
const receipts=new Map(log.split('\n').filter(x=>x.startsWith('{"capabilityId":')).map(x=>{const r=JSON.parse(x);return [r.capabilityId,r]}))
for(const op of verificationOperations){
 const r=registry.find(x=>x.id===op.id),receipt=receipts.get(op.id)
 assert.ok(r&&receipt&&log.includes('✔ '+op.id+' '))
 assert.ok(r.status==='specified'||r.evidence.some(x=>x.result===path))
 assert.equal(receipt.negative,'HTTP 400');assert.equal(receipt.unauthenticated,'HTTP 401');assert.equal(receipt.employee,'HTTP 403')
 r.status='local_evidence';r.releaseEligibility='blocked'
 r.evidence=[{test:op.id+' positive numerical reference, invalid input, authorization and reproducibility',source:'tests/research.test.mjs',implementation:'src/verification.mjs; src/research.mjs; src/server.mjs',result:path,scope:'Local SQLite and real authenticated HTTP; independent release acceptance not established.',observedCriterion:'Individual expected output asserted; malformed input rejected; unauthorized/employee requests denied; audit tenant scoped; repeat output digest matches.',observedOutput:receipt.output,outputDigest:receipt.outputDigest,durationMs:receipt.durationMs}]
 r.acceptanceReview={status:'partial_local_evidence',limitations:op.limit+' New PostgreSQL and independent application-domain acceptance pending.'}
}
writeFileSync('docs/capabilities.json',JSON.stringify(registry,null,2)+'\n')
const items=registry.map(r=>({id:r.id,release:r.release,title:r.title,implementationStatus:r.status,releaseEligible:false,acceptance:r.acceptance,evidence:r.evidence,limitations:r.acceptanceReview?.limitations??'No verified evidence mapping.'}))
const byRelease=Object.fromEntries(['V1','V2','V3'].map(release=>{const rows=items.filter(x=>x.release===release);return [release,{total:rows.length,evidenceLinked:rows.filter(x=>x.evidence.length).length,releaseAccepted:0}]}))
const summary={scope:'Local execution evidence; not independent release acceptance.',total:1000,priorEvidenceLinked:128,newEvidenceLinks:verificationOperations.length,evidenceLinked:items.filter(x=>x.evidence.length).length,releaseAccepted:0,byRelease}
assert.equal(summary.evidenceLinked,128+verificationOperations.length)
writeFileSync('evidence/v3-batch04/capability-audit.json',JSON.stringify({...summary,items},null,2)+'\n')
writeFileSync('evidence/v3-batch04/audit-summary.json',JSON.stringify(summary,null,2)+'\n')
console.log(JSON.stringify(summary,null,2))
