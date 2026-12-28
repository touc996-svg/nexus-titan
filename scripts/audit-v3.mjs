import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {researchCatalog} from '../src/research.mjs'
const registry=JSON.parse(readFileSync('docs/capabilities.json','utf8')),log=readFileSync('evidence/v3/node-tests.log','utf8')
const research=researchCatalog().map(x=>({id:x.id,source:'src/research.mjs',test:'tests/research.test.mjs',criterion:'Numeric reference check, invalid input HTTP 400, unauthenticated HTTP 401, employee HTTP 403, reproducible output digest and tenant-specific receipt; actual result in test log.',limitations:x.limit+' Local HTTP test; new GUI not browser-validated.'}))
const existing=[
 {id:'TITAN-0055',source:'src/providers.mjs',test:'tests/providers.test.mjs',criterion:'Real HTTP contract against controlled Ollama-compatible peer, explicit consent, allowlisted model, role, loopback, response limits and redirect denial.',limitations:'Not tested against a real Ollama model; peer network isolation is operator-attested; no external provider or billing authorization.'},
 {id:'TITAN-0172',source:'src/store.mjs',test:'tests/recovery.test.mjs',criterion:'14 and 128 character passwords accepted; 0, 13, 129 denied.',limitations:'Local password policy test, not external identity/security audit.'},
 {id:'TITAN-0173',source:'src/store.mjs',test:'tests/recovery.test.mjs',criterion:'Salt and digest format, different salts/hashes, valid password accepted and wrong password rejected.',limitations:'Local scrypt verification, not independent security audit.'},
 {id:'TITAN-0205',source:'src/backup.mjs',test:'tests/backup.test.mjs',criterion:'Real SQLite WAL snapshot, file integrity and restore, invalid digest/key denied, no overwrite, sessions and recovery codes revoked, tenant audit receipts verified.',limitations:'Local SQLite backup only, no PostgreSQL or cloud recovery.'}
]
const maps=[...research,...existing]
assert.equal(new Set(maps.map(x=>x.id)).size,maps.length)
for(const m of maps){assert.ok(log.includes('✔ '+m.id+' '),'missing passing test '+m.id);const r=registry.find(x=>x.id===m.id);assert.ok(r);r.status='local_evidence';r.evidence=[{test:m.id,source:m.test,implementation:m.source,result:'evidence/v3/node-tests.log',scope:'Local execution evidence only; not release acceptance.',observedCriterion:m.criterion}];r.releaseEligibility='blocked';r.acceptanceReview={status:'partial_local_evidence',limitations:m.limitations}}
writeFileSync('docs/capabilities.json',JSON.stringify(registry,null,2)+'\n')
const items=registry.map(r=>({id:r.id,release:r.release,title:r.title,implementationStatus:r.status,releaseEligible:false,acceptance:r.acceptance,evidence:r.evidence,limitations:r.acceptanceReview?.limitations??'No verified implementation/evidence mapping established.'}))
const byRelease=Object.fromEntries(['V1','V2','V3'].map(release=>{const rows=items.filter(r=>r.release===release);return [release,{total:rows.length,evidenceLinked:rows.filter(r=>r.evidence.length).length,releaseAccepted:0}]}))
writeFileSync('evidence/v3/capability-audit.json',JSON.stringify({scope:'Local execution/reference audit, not certification or independent acceptance.',total:items.length,newEvidenceLinks:maps.length,releaseAccepted:0,byRelease,items},null,2)+'\n')
console.log(JSON.stringify({newEvidenceLinks:maps.length,byRelease},null,2))
