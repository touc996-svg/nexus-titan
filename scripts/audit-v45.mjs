import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const path='evidence/v45/node-tests.log',log=readFileSync(path,'utf8')
const python=readFileSync('evidence/v45/python-tests.log','utf8')
assert.match(log,/ℹ fail 0/);assert.match(log,/ℹ skipped 0/);assert.match(python,/Ran 12 tests/);assert.match(python,/\nOK\b/)
const registry=JSON.parse(readFileSync('docs/capabilities.json','utf8'))
const source='tests/v45-consolidation.test.mjs'
const mappings=[
 ['0034','Published accepted AutoML; intentionally reversed holdout labels and denied promotion.','Caller-supplied binary holdout and fixed demonstration threshold.', 'src/advanced-model.mjs; src/runtime.mjs'],
 ['0035','Trained new revision with recorded parent; foreign parent rejected.','Model ancestry; does not certify source ownership or license.', 'src/runtime.mjs'],
 ['0042','Actual measured model inference latency and persisted tenant event; invalid shape records failure.','Local observed CPU calls only.', 'src/engineering.mjs; src/automl-lifecycle.mjs'],
 ['0043','Manager-confirmed actual model export and separate offline CLI inference.','Portable JSON, no edge deployment or authenticity certification.', 'src/operations.mjs; scripts/infer-offline.mjs'],
 ['0044','Imported portable JSON for offline inference, altered weights rejected when digest mismatched.','Digest check is not a signature; no untrusted artifact registry installation.', 'src/automl-lifecycle.mjs; scripts/infer-offline.mjs'],
 ['0046','Actual positive fit wall-time recorded in artifact manifest.','Fit time excludes queue and worker startup.', 'src/automl-lifecycle.mjs'],
 ['0047','Actual process CPU usage delta during fit.','Process usage may include concurrent work, not isolated hardware billing.', 'src/automl-lifecycle.mjs'],
 ['0048','Host architecture, CPU concurrency and memory snapshot; engineering lacks host details; employee and anonymous denied.','Host snapshot, not tenant resource attribution or GPU inventory.', 'src/operations.mjs'],
 ['0051','Confirmed artifact export with tenant scope and audit; unauthorized/unconfirmed requests rejected.','Audited export endpoint only; existing authorized model detail API exposes model result.', 'src/operations.mjs; src/server.mjs'],
 ['0056','Draft/revoked inference denied, engineer publication denied, employee/foreign access denied.','Local role, tenant and state policy; no external audit.', 'src/runtime.mjs; src/server.mjs'],
 ['0073','Actual inference, verification and report steps persisted and checked in order.','Existing bounded mission, deterministic replay is not independent evaluation.', 'src/runtime.mjs'],
 ['0076','Manager rejection persisted; engineer/foreign and second decision denied.','Internal review only.', 'src/server.mjs'],
 ['0078','Tenant mission queue and completion events verified; foreign visibility denied; HMAC checked.','Recorded mission audit only; no external log anchor.', 'src/runtime.mjs; src/store-crypto.mjs'],
 ['0186','Actually stored model input ciphertext opens only under original tenant/model/purpose.','Synthetic local fixture, not whole-system cryptographic audit.', 'src/runtime.mjs; src/store-crypto.mjs'],
 ['0187','Actual model result ciphertext rejects altered GCM tag and model substitution.','Synthetic local fixture.', 'src/runtime.mjs; src/store-crypto.mjs'],
 ['0188','Actual encrypted job result rejects wrong tenant and job context.','Synthetic local fixture.', 'src/runtime.mjs; src/store-crypto.mjs'],
 ['0218','Completed-job mean duration matches recorded creation and completion timestamps; foreign window empty.','Includes queue wait, not execution-only labor.', 'src/operations.mjs'],
 ['0219','Review-required rate matches completed missions with review records; empty tenant not applicable.','Review-required rate, not reviewer labor or approval fraction.', 'src/operations.mjs'],
 ['0220','Recorded success/failure counts and actual error rate; zero traffic has null rate.','Inference events, not all HTTP requests.', 'src/operations.mjs'],
 ['0334','Pinned exact artifact digest and revision; mismatch denied before execution; foreign denied.','Existing version IDs; no automatic traffic shifting.', 'src/operations.mjs; src/server.mjs'],
 ['0336','Actual sequential local inference probe with two valid and one invalid call; ceiling and consent enforced.','Bounded sequential throughput; not concurrent load capacity.', 'src/operations.mjs'],
 ['0411','Latency buckets match stored measured inference event rows.','Inference events only, not all HTTP routes.', 'src/operations.mjs'],
 ['0414','Actual database query readiness confirmed and unsupported dependency states explicit.','SQLite test only; worker/provider availability not probed.', 'src/operations.mjs'],
 ['0417','Selected SLO target and remaining error budget calculated from actual successes and failures; empty window unknown.','Local inference SLO metric, not production SLA.', 'src/operations.mjs']
]
const receipts=new Map(log.split('\n').filter(x=>x.startsWith('{"capabilityId":')).map(x=>{const r=JSON.parse(x);return [r.capabilityId,r]}))
for(const [n,criterion,limits,implementation] of mappings){
 const id='TITAN-'+n,r=registry.find(x=>x.id===id),receipt=receipts.get(id)
 assert.ok(r&&['V1','V2'].includes(r.release)&&receipt&&log.includes('✔ '+id+' '))
 assert.ok(r.status==='specified'||r.evidence.some(e=>e.result===path))
 r.status='local_evidence';r.releaseEligibility='blocked';r.evidence=[{test:id,source,implementation,result:path,scope:'Local execution evidence only; no independent release acceptance.',observedCriterion:criterion,observedOutput:receipt.output}]
 r.acceptanceReview={status:'partial_local_evidence',limitations:limits+' New browser/PostgreSQL acceptance pending where applicable.'}
}
const byRelease=Object.fromEntries(['V1','V2','V3'].map(k=>{const a=registry.filter(r=>r.release===k);return [k,{total:a.length,evidenceLinked:a.filter(r=>r.status==='local_evidence').length}]}))
const summary={total:registry.length,priorEvidenceLinked:185,newEvidenceLinks:mappings.length,byRelease,evidenceLinked:registry.filter(r=>r.status==='local_evidence').length,releaseAccepted:0,nodePassed:Number(log.match(/ℹ pass (\d+)/)[1]),pythonPassed:12,scope:'V1/V2 only; local evidence, independent release acceptance remains blocked.'}
assert.equal(summary.evidenceLinked,185+mappings.length);assert.equal(byRelease.V3.evidenceLinked,45)
writeFileSync('docs/capabilities.json',JSON.stringify(registry,null,2)+'\n')
writeFileSync('evidence/v45/audit-summary.json',JSON.stringify(summary,null,2)+'\n')
console.log(JSON.stringify(summary,null,2))
