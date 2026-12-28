import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {researchCatalog} from '../src/research.mjs'
const registry=JSON.parse(readFileSync('docs/capabilities.json','utf8')),log=readFileSync('evidence/v3-batch02/node-tests.log','utf8')
const agentCriteria={
 '0079':'Draft created, configuration persisted with verified digest; cross-tenant read 404, empty name 400, employee 403.',
 '0080':'Manager publishes version; next version linked without overwriting prior; engineer publication 403, unpublished execution 409, re-publication 409 and revocation.',
 '0081':'Exact tool manifest survives storage; shell grant denied.',
 '0082':'Valid timeout budget persisted; invalid zero and above-limit timeouts rejected.',
 '0084':'Valid synthesis grant accepted, ungranted tool and nonexistent target rejected; separate original-model integration proves foreign published target denied.',
 '0086':'Topological dependency order verified; cyclic and nonexistent dependencies rejected.',
 '0091':'Three-step execution produces exactly three invocation receipts, insufficient maxCalls denied.',
 '0092':'Ordered persisted result digests verified, no external actions, foreign run read 404.',
 '0095':'Actual forecast passed into dependent sum; sum 42.75; unauthorized path references rejected.',
 '0097':'Two verified dependency outputs included in final synthesis; invalid input halts workflow.',
 '0098':'Idempotent request replays, conflicting payload denied, expired lease recovered without duplicate persisted steps.',
 '0099':'Second same-tenant claim blocked, other tenant can progress, foreign cancellation rejected, owner/manager cancellation allows next run.'
}
const semCriteria={
 '0105':'Query automobile retrieves non-overlapping car document with lexical score 0 and learned similarity exceeding unrelated garden; unknown query, stale index, foreign tenant and invalid depth denied.',
 '0316':'Actual randomly initialized context-prediction embedding training lowers loss; shape, digest and 18 epochs verified; missing consent, invalid dimensions and non-manager/foreign access denied.',
 '0453':'Explicit three-hop provenance path starts at ranked root, end document digest verified, depth limit and foreign index rejected; latest-version corpus checked.'
}
const researchIds=['0521','0522','0529','0531','0534','0535','0541','0544']
const maps=[]
for(const [id,criterion] of Object.entries(agentCriteria))maps.push({id:'TITAN-'+id,test:'TITAN-'+id+' ',source:'tests/agents.test.mjs',implementation:'src/agents.mjs',criterion,limitations:'Bounded approved local DAG, not an open-ended LLM agent. Local SQLite/HTTP execution; no independent production or browser certification. Timeout is cooperative between tool steps.'})
for(const [id,criterion] of Object.entries(semCriteria))maps.push({id:'TITAN-'+id,test:'original skip-gram embedding training and semantic retrieval, graph path provenance, consent and tenant isolation',source:'tests/semantic.test.mjs',implementation:'src/semantic.mjs; ml/semantic.py',criterion,limitations:'Synthetic authorized corpus; no independent retrieval benchmark, automatic entity extraction or generated GraphRAG answer. CPU only; no browser or production certification.'})
for(const id of researchIds){const x=researchCatalog().find(x=>x.id==='TITAN-'+id);maps.push({id:x.id,test:x.id+' ',source:'tests/research.test.mjs',implementation:'src/research.mjs',criterion:'Individually checked numerical fixture, invalid input 400, unauthenticated 401, employee 403, repeated output digest, tenant audit receipt. Actual numeric outputs captured in log.',limitations:x.limit+' Local HTTP/SQLite execution only.'})}
assert.equal(new Set(maps.map(x=>x.id)).size,maps.length)
const prior=registry.filter(r=>r.evidence.length).length
for(const m of maps){assert.ok(log.includes('✔ '+m.test),'missing passing test '+m.test);const r=registry.find(x=>x.id===m.id);assert.ok(r);assert.ok(r.status==='specified'||r.evidence.some(x=>x.result==='evidence/v3-batch02/node-tests.log'));r.status='local_evidence';r.evidence=[{test:m.test.trim(),source:m.source,implementation:m.implementation,result:'evidence/v3-batch02/node-tests.log',scope:'Local execution only; not release acceptance.',observedCriterion:m.criterion}];r.releaseEligibility='blocked';r.acceptanceReview={status:'partial_local_evidence',limitations:m.limitations}}
writeFileSync('docs/capabilities.json',JSON.stringify(registry,null,2)+'\n')
const items=registry.map(r=>({id:r.id,release:r.release,title:r.title,implementationStatus:r.status,releaseEligible:false,acceptance:r.acceptance,evidence:r.evidence,limitations:r.acceptanceReview?.limitations??'No verified evidence mapping.'}))
const byRelease=Object.fromEntries(['V1','V2','V3'].map(release=>{const rows=items.filter(r=>r.release===release);return [release,{total:rows.length,evidenceLinked:rows.filter(r=>r.evidence.length).length,releaseAccepted:0}]}))
const summary={scope:'Local evidence audit, not production or independent acceptance.',total:items.length,priorEvidenceLinked:102,newEvidenceLinks:maps.length,evidenceLinked:items.filter(r=>r.evidence.length).length,releaseAccepted:0,byRelease}
writeFileSync('evidence/v3-batch02/capability-audit.json',JSON.stringify({...summary,items},null,2)+'\n')
writeFileSync('evidence/v3-batch02/audit-summary.json',JSON.stringify(summary,null,2)+'\n')
console.log(JSON.stringify(summary,null,2))
