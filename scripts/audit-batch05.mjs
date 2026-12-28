import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {dataLabOperations} from '../src/data-lab.mjs'
import {automlOperations} from '../src/automl.mjs'
const path='evidence/v3-batch05/node-tests.log',log=readFileSync(path,'utf8')
assert.match(log,/ℹ fail 0/)
const registry=JSON.parse(readFileSync('docs/capabilities.json','utf8'))
const receipts=new Map(log.split('\n').filter(x=>x.startsWith('{"capabilityId":')).map(x=>{const r=JSON.parse(x);return [r.capabilityId,r]}))
const mappings=[...dataLabOperations.map(op=>({id:op.id,source:'tests/research.test.mjs',implementation:'src/data-lab.mjs; src/research.mjs; src/server.mjs',limitations:op.limit,criterion:'Individual expected output, malformed input, 401, 403, same digest on replay and tenant-scoped audit assertions.'})),...automlOperations.map(op=>({id:op.id,source:'tests/research.test.mjs',implementation:'src/automl.mjs; src/data-lab.mjs; src/research.mjs; src/server.mjs',limitations:op.limit+' In-memory original binary training on small authorized user/synthetic fixtures; no published-model lifecycle for these artifacts.',criterion:'Actual model fit on input fixture, algorithm-specific reference assertions, invalid input, 401/403, repeat output digest, tenant audit. Separate holdout-label mutation and contaminated-input denial assertions.'}))]
const knowledge=[
 ['0103','Actual retrieved exact excerpt verified against stored digest and offsets; tamper false, invalid offset/length rejected, historical revision identified, cross-tenant denied.','src/knowledge-evidence.mjs; src/knowledge.mjs; src/server.mjs','Exact text integrity, not factual accuracy.'],
 ['0114','Actually trained original skip-gram index initially current, new document changes corpus digest and flags index stale; foreign tenant sees own empty corpus.','src/knowledge-evidence.mjs; src/semantic.mjs; src/server.mjs','Stored index/corpus freshness only, not external freshness or asynchronous alerts.'],
 ['0458','Original and revised persisted document read independently, original content and digest retained, foreign and unknown revision denied.','src/knowledge.mjs; src/server.mjs','Existing historical revision API independently tested; no deleted-document semantics.'],
 ['0460','Manager-confirmed single document export digest verified, unconfirmed, engineer, employee, unauthenticated and cross-tenant export denied; audit receipt checked.','src/knowledge-evidence.mjs; src/server.mjs','Single stored revision, not rights certification or full corpus export.']
]
for(const [id,criterion,implementation,limitations] of knowledge)mappings.push({id:'TITAN-'+id,source:'tests/knowledge-evidence.test.mjs',criterion,implementation,limitations})
const security=[
 ['0174','Six distinct 32-byte random tokens, each authenticates; malformed and unissued tokens rejected.','Sample uniqueness; not statistical entropy certification.'],
 ['0175','Stored SHA-256 digest equals token hash, raw token absent from session row, digest cannot authenticate.','Session table scoped observation; not whole-system secret scanning.'],
 ['0176','Expires within one hour; injected persisted expiration denies request; newly issued session works.','Injected expiry boundary, no real one-hour wait.'],
 ['0178','Ten login attempts denied; next correct login blocked by per-IP ceiling.','Single process in-memory limiter, not distributed.'],
 ['0179','Active session valid; deactivate row then old session and correct password login both denied.','Direct fixture deactivation, not administrative UI.'],
 ['0185','Tenant A/B each see their own audit fixture only; employee and anonymous denial.','Local tenant-specific queries; not production PostgreSQL RLS.'],
 ['0191','Valid JSON operation accepted; oversized ordinary request rejected with HTTP 413.','Ordinary endpoint cap; separate live payload limits.'],
 ['0192','Valid JSON accepted; four invalid root types and malformed JSON denied; incorrect media type denied.','HTTP API request root and media type only.'],
 ['0194','Cross-origin preflight denied, no CORS grant and unauthorized origin request denied.','Not network firewall or browser runtime proof.']
]
for(const [id,criterion,limitations] of security)mappings.push({id:'TITAN-'+id,source:'tests/security-acceptance.test.mjs',criterion,implementation:'src/server.mjs; src/store.mjs',limitations:'Preserved V1 implementation with new separate acceptance test. '+limitations})
assert.equal(new Set(mappings.map(m=>m.id)).size,mappings.length)
for(const m of mappings){const r=registry.find(x=>x.id===m.id),receipt=receipts.get(m.id)
 assert.ok(r&&['V1','V2'].includes(r.release)&&receipt&&log.includes('✔ '+m.id+' '))
 assert.ok(r.status==='specified'||r.evidence.some(e=>e.result===path))
 r.status='local_evidence';r.releaseEligibility='blocked'
 r.evidence=[{test:m.id,source:m.source,implementation:m.implementation,result:path,scope:'Local execution evidence only; no independent release acceptance.',observedCriterion:m.criterion,observedOutput:receipt.output,...(receipt.outputDigest?{outputDigest:receipt.outputDigest,durationMs:receipt.durationMs}:{})}]
 r.acceptanceReview={status:'partial_local_evidence',limitations:m.limitations+' New Chromium/production PostgreSQL acceptance pending where applicable.'}
}
writeFileSync('docs/capabilities.json',JSON.stringify(registry,null,2)+'\n')
const items=registry.map(r=>({id:r.id,release:r.release,title:r.title,implementationStatus:r.status,releaseEligible:false,acceptance:r.acceptance,evidence:r.evidence,limitations:r.acceptanceReview?.limitations??'No verified evidence mapping.'}))
const byRelease=Object.fromEntries(['V1','V2','V3'].map(release=>{const rows=items.filter(x=>x.release===release);return [release,{total:rows.length,evidenceLinked:rows.filter(x=>x.evidence.length).length,releaseAccepted:0}]}))
const summary={scope:'Local execution evidence only; V1/V2 scope; no V3 additions.',total:1000,priorEvidenceLinked:151,newEvidenceLinks:mappings.length,evidenceLinked:items.filter(x=>x.evidence.length).length,releaseAccepted:0,byRelease}
assert.equal(summary.evidenceLinked,151+mappings.length)
assert.equal(byRelease.V3.evidenceLinked,45)
writeFileSync('evidence/v3-batch05/capability-audit.json',JSON.stringify({...summary,items},null,2)+'\n')
writeFileSync('evidence/v3-batch05/audit-summary.json',JSON.stringify(summary,null,2)+'\n')
console.log(JSON.stringify(summary,null,2))
