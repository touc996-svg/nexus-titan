"""Map only actual successful local container receipts after mandatory scan. No independent acceptance."""
import json, hashlib
from pathlib import Path
root=Path('evidence/priority-closeout')
logs=root/'final-validation'
scan=root/'security/image/summary.json'
report=json.loads(scan.read_text())
assert report['passed'] is True and not any(report['severityCounts'].get(x,0) for x in ('HIGH','CRITICAL'))
assert report['imageId']==(root/'security/image/image-id.txt').read_text().strip()
assert (root/'security/image/trivy-after.json').is_file() and (root/'security/image/image.cdx.json').is_file()
# A raw scan pass alone must never promote a new container. The stricter
# gate also validates runtime coverage, historical severity and vendor holds.
strict=json.loads((root/'security/image/production-gate.json').read_text())
assert strict['passed'] is True and strict['originalTrivyGatePassed'] is True
assert strict['imageId']==report['imageId']
assert strict['sourceSha256']['report']==hashlib.sha256((root/'security/image/trivy-after.json').read_bytes()).hexdigest()
assert strict['sourceSha256']['inventory']==hashlib.sha256((root/'security/image/runtime-inventory.json').read_bytes()).hexdigest()
assert strict['sourceSha256']['sbom']==hashlib.sha256((root/'security/image/image.cdx.json').read_bytes()).hexdigest()
assert strict['sourceSha256']['baseline']==hashlib.sha256((root/'security/trivy-after-inventory.json').read_bytes()).hexdigest()

specs={
 '0252':('container.txt',{'imageBuilt':True,'health':200},'Dockerfile; scripts/test-container.sh'),
 '0253':('container.txt',{'uid':1000,'rootWriteDenied':True,'dataWriteAllowed':True},'Dockerfile; scripts/test-container.sh'),
 '0254':('container-rollback.txt',{'sameDisposableVolume':True,'persistedModelAndAudit':True},'scripts/test-container-rollback.sh'),
 '0256':('container-rollback.txt',{'correctKeyBooted':True,'wrongKeyDenied':True,'secretNotLogged':True},'scripts/test-container-rollback.sh'),
 '0274':('container-rollback.txt',{'oldCandidateOld':True,'sameArtifact':True,'verifiedInference':True,'auditValid':True},'scripts/test-container-rollback.sh; scripts/container-rollover-probe.mjs')}
path=Path('docs/capabilities.json');rows=json.loads(path.read_text())
for suffix,(file,expected,impl) in specs.items():
    cid='TITAN-'+suffix
    matches=[json.loads(line) for line in (logs/file).read_text().splitlines() if line.startswith('{"capabilityId":')]
    receipt=next(x for x in matches if x['capabilityId']==cid)
    assert all(receipt[k]==v for k,v in expected.items())
    r=next(x for x in rows if x['id']==cid)
    scope='Actual local Docker disposable container/volume; current Trivy image scan gate passed; no AWS, production deployment or independent acceptance.'
    r.update(status='local_evidence',releaseEligibility='blocked',acceptanceReview={'status':'partial_local_evidence','limitations':scope},evidence=[{'test':cid,'source':impl,'implementation':impl,'result':str(logs/file),'scope':scope}])
assert sum(r['status']=='local_evidence' for r in rows)==350
path.write_text(json.dumps(rows,indent=2,ensure_ascii=False)+'\n')
audit=root/'audit.json';a=json.loads(audit.read_text())
a.update(priorityEvidenceLinked=350,priorityWithoutEvidence=0,newEvidenceLinks=30,containerLocalAcceptance=True)
a['security']['afterScan']='actual passed local image scan; inspect security/image'
for m in a['matrix']:
    if m['id'][6:] in specs:m.update(localEvidence=True,implementation='Actual disposable Docker acceptance',limitations='Local Docker only; independent production acceptance remains open.')
audit.write_text(json.dumps(a,indent=2)+'\n')
print('350 priority capabilities with scoped local evidence. Independent production acceptance remains open.')
