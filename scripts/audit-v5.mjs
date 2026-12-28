import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
const baseline='5c2b59f31ad69e6b78f3e50a7b6c0c2ca8967fcc',logPath='evidence/v5/node-tests.log',path='docs/capabilities.json'
const log=readFileSync(logPath,'utf8'),py=readFileSync('evidence/v5/python-tests.log','utf8')
assert.match(log,/ℹ fail 0/);assert.match(log,/ℹ skipped 0/);assert.match(py,/Ran 12 tests/);assert.match(py,/\nOK\b/)
const prior=JSON.parse(execFileSync('git',['show',baseline+':'+path],{encoding:'utf8'})),current=JSON.parse(readFileSync(path,'utf8'))
assert.equal(prior.length,1000);assert.equal(current.length,1000);assert.equal(prior.filter(x=>x.status==='local_evidence').length,209)
const items=[
 ['0059','Paired evaluation imports and verifies disjoint labeled CSV-compatible examples, persists encrypted data and digest; denies exact feature duplicates, missing rights and other tenants.','Caller-attested synthetic labels; no independent third-party dataset or semantic leakage test.','src/enterprise-v5.mjs'],
 ['0063','Queued original training survives store closure/reopen and is claimed exactly once.','SQLite local process; no distributed PG claim.','src/runtime.mjs'],
 ['0067','Inactive owner after enqueue fails training before artifact creation.','Existing runtime independently exercised; no external provider path.','src/runtime.mjs'],
 ['0083','Recurring approved local DAG runs twice from durable schedule; reopened DB sees state, overlapping run deferred.','No arbitrary external actions or parallel dependency execution.','src/enterprise-v5.mjs; src/agents.mjs; src/worker.mjs'],
 ['0201','Current password plus fresh enrolled TOTP; replay and wrong-role denial; bound to authenticated session.','New V5 governance operations only; no WebAuthn.','src/enterprise-v5.mjs; src/server.mjs'],
 ['0202','List personal sessions and revoke another real token; cross-user and unconfirmed revocation blocked.','Partial: device identity, fingerprints and trusted devices not implemented.','src/enterprise-v5.mjs'],
 ['0204','Offline SQLite migration of versioned AES-GCM subkeys with old backup replay, audit preservation and failed migration rollback.','Partial: root key remains unchanged, old epochs derivable, PostgreSQL rekey not implemented.','src/rotate-data-keys.mjs; src/store-crypto.mjs'],
 ['0208','Two independent processes contend for one scheduled occurrence; one persistent agent run completes.','Local SQLite only; no multi-node PG throughput.','src/enterprise-v5.mjs; src/agents.mjs'],
 ['0260','Real HTTP health responds 200 with live SQLite and 503 after connection closure.','Local HTTP; Kubernetes probes configured but not deployed.','src/server.mjs'],
 ['0330','Propose, step-up approved transition, stale revision rejection and explicit rejection.','Internal tenant deployment policy, not external cloud release.','src/enterprise-v5.mjs'],
 ['0331','Actual published challenger serves 100% configured traffic, idempotency conflict and tenant denial; additional partial-allocation test and revocation fence.','Deterministic request bucket, not load-balancer or Kubernetes canary.','src/enterprise-v5.mjs'],
 ['0332','Actually runs alternate published artifact, stores class agreement and latency.','Binary tabular local models only; shadow errors fail the entire call closed.','src/enterprise-v5.mjs'],
 ['0333','Rollback activates previous routing state with monotonically increasing revision and actual prior model inference.','One previous revision; not infrastructure rollback.','src/enterprise-v5.mjs'],
 ['0338','Actual predicted-class distribution compared with paired evaluation; low sample window returns unknown.','Heuristic class-rate drift, not feature drift or statistical certification.','src/enterprise-v5.mjs'],
 ['0339','Feedback links to stored prediction and updates measured correctness; duplicates and unauthorized tenant rejected.','Human label accuracy not independently established.','src/enterprise-v5.mjs'],
 ['0416','Request IDs and actual tenant HTTP counts, status classes and latency; local OTLP payload delivered in companion test.','No independently deployed collector, distributed trace linkage or persistent HTTP count.','src/server.mjs; src/enterprise-observability.mjs; src/trace-v5.mjs'],
 ['0434','Paired model comparison same labeled rows, actual accuracy, discordant counts and timing.','Small synthetic dataset; no statistical significance or generalization claim.','src/enterprise-v5.mjs']
]
const outputs=new Map(log.split('\n').filter(l=>l.startsWith('{"capabilityId":')).map(l=>{const j=JSON.parse(l);return [j.capabilityId,j.output]}))
const byId=new Map(items.map(i=>['TITAN-'+i[0],i]))
const result=prior.map((r,i)=>{
 const x=current[i];assert.equal(x.id,r.id);assert.equal(x.specification,r.specification);assert.equal(x.title,r.title);assert.equal(x.acceptance,r.acceptance)
 const m=byId.get(r.id);if(!m){assert.deepEqual(x,r);return r}
 assert.equal(r.status,'specified');assert.ok(outputs.has(r.id)&&log.includes('✔ '+r.id+' '))
 const source=['0063','0067','0260'].includes(m[0])?'tests/v5-operations.test.mjs':'tests/enterprise-v5.test.mjs'
 return {...r,status:'local_evidence',releaseEligibility:'blocked',evidence:[{test:r.id,source,implementation:m[3],result:logPath,observedCriterion:m[1],observedOutput:outputs.get(r.id),scope:'Partial local acceptance evidence; not independent release acceptance.'}],acceptanceReview:{status:'partial_local_evidence',limitations:m[2]+' New PostgreSQL and Chromium validation remain blocked.'}}
})
const count=result.filter(r=>r.status==='local_evidence').length,nodePassed=Number(log.match(/ℹ pass (\d+)/)[1])
assert.equal(count,209+items.length);assert.ok(nodePassed>=188)
const summary={baseline,release:'0.3.0-alpha.7',total:1000,baselineEvidenceLinked:209,newEvidenceLinked:items.length,evidenceLinked:count,specified:1000-count,minimumAdditionalEvidenceLinksTo500:500-count,independentReleaseAccepted:0,full500Gate:'NOT_MET',nodePassed,pythonPassed:12,totalPassed:nodePassed+12,byRelease:Object.fromEntries(['V1','V2','V3'].map(k=>[k,{total:result.filter(r=>r.release===k).length,evidenceLinked:result.filter(r=>r.release===k&&r.status==='local_evidence').length}])),scope:'All links are local and may be partial; neither 226 fully validated capabilities nor 500 target achieved.'}
writeFileSync(path,JSON.stringify(result,null,2)+'\n')
writeFileSync('evidence/v5/acceptance-summary.json',JSON.stringify(summary,null,2)+'\n')
writeFileSync('evidence/v5/capability-audit.json',JSON.stringify(result.map(x=>({id:x.id,release:x.release,title:x.title,status:x.status,independentAcceptance:x.releaseEligibility||'blocked',evidence:x.evidence,limitations:x.acceptanceReview?.limitations||'No implementation/individual acceptance evidence established.'})),null,2)+'\n')
console.log(JSON.stringify(summary,null,2))
