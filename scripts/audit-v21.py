"""Reconcile baseline evidence references with fresh regression logs; no release validation inferred."""
import json,re,subprocess
from pathlib import Path
prior=json.loads(subprocess.check_output(['git','show','24c18abee293f0c9854650607450b6b1e7adbe66:docs/capabilities.json']))
p=Path('docs/capabilities.json');a=json.loads(p.read_text());node=Path('evidence/v21/node-tests.txt').read_text();py=Path('evidence/v21/python-tests.txt').read_text();demo=Path('evidence/v21/flagship-demo.log').read_text()
# Baseline references are preserved; some assertions only indirectly exercise the capability.
weak={'TITAN-0011':'Architecture inferred from training and parameter count; no separate negative architecture case in T01.',
'TITAN-0020':'T01 asserts two experiments, not independent correctness of selected candidate.',
'TITAN-0029':'T01 checks digest and split reproducibility but not all manifest fields.',
'TITAN-0040':'T01 exercises quantized inference, not full artifact format or portable compatibility.',
'TITAN-0068':'T03 checks revocation-triggered cancellation; direct mission cancellation not asserted.',
'TITAN-0248':'T03 checks schema and key; B04 separately rejects unknown schema.',
'TITAN-0251':'Old demo artifact preserved; new HTTP startup evidence available in V2.1 demo.'}
new={
 'TITAN-0101':('D01','Authorization attestation required; denied false attestation and foreign reads.'),
 'TITAN-0102':('D01','Document content digest persists and appears in search result; duplicate ingestion rejected.'),
 'TITAN-0104':('D01','Query retrieves current version; foreign tenant receives zero results.'),
 'TITAN-0106':('D01','Positive lexical match plus measured feature-hash cosine; not semantic embeddings.'),
 'TITAN-0107':('D01','Source and digest in result match stored document; no external truth verification.'),
 'TITAN-0109':('D01','Foreign tenant direct access denied and no retrieval hits.'),
 'TITAN-0113':('D02','One-hop related citations resolve; cross-tenant link rejected.'),
 'TITAN-0115':('D04','Integer-cent profit, cash and inventory identities asserted; capacity violations rejected.'),
 'TITAN-0195':('D07','Audit receipt verification, manager-only access, append-only update/delete denial.'),
 'TITAN-0232':('D04','Synthetic inventory adjustment after approval only, capacity and stale state denied; no real transaction.'),
 'TITAN-0307':('D06','Non-synthetic pre-partitioned Iris trains and evaluates; copied training example in holdout rejected; split generator recorded.')}
out=[]
for old,c in zip(prior,a):
 if old['release']=='V3':assert c==old;continue
 refs=[]
 for e in old['evidence']:
  test=e['test'];log=py if test.startswith('A') else demo if test=='DEMO' else node
  source=Path(e['source']);historical=Path(e['result'])
  passed=bool(re.search(r'✔\s+'+re.escape(test)+r'\b',log)) if test!='DEMO' and not test.startswith('A') else (test in log if test!='DEMO' else 'HTTP startup' in demo)
  refs.append({'test':test,'source':e['source'],'historicalArtifact':e['result'],'sourcePresent':source.is_file(),'artifactPresent':historical.is_file(),'freshRunReferenced':passed,'scope':e.get('observedCriterion',e.get('scope'))})
 if c['id'] in new:
  test,criterion=new[c['id']];assert re.search(r'✔\s+'+test+r'\b',node)
  c['status']='local_evidence';c['evidence']=[{'test':test,'source':'tests/v21.test.mjs','result':'evidence/v21/node-tests.txt','scope':'Local bounded implementation only. No release acceptance.','observedCriterion':criterion}]
  refs+=c['evidence']
 c['releaseEligibility']='blocked'
 c['acceptanceReview']={'status':'partial_local_evidence' if c['evidence'] else 'no_linked_evidence','limitations':weak.get(c['id'],'Local assertions are not full individual production acceptance; applicable external, browser, PostgreSQL and security gates remain open.' if c['evidence'] else 'No verified implementation/evidence mapping established in this release.')}
 out.append({'id':c['id'],'title':c['title'],'baselineEvidenceCount':len(old['evidence']),'review':c['acceptanceReview'],'references':refs,'releaseEligible':False})
assert len(out)==500 and len([r for r in out if r['baselineEvidenceCount']])==57
p.write_text(json.dumps(a,indent=2,ensure_ascii=False)+'\n')
Path('evidence/v21/capability-audit.json').write_text(json.dumps({'scope':'Reference and regression audit, not independent per-capability acceptance. All 500 release eligibility gates blocked. V3 objects unchanged.','baselineLinked':57,'newLinked':len(new),'totalLinked':sum(bool(c['evidence']) for c in a[:500]),'releaseAccepted':0,'items':out},indent=2,ensure_ascii=False)+'\n')
