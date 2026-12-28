"""Record scoped functional receipts separately from the unchanged security gate."""
import argparse
import hashlib
import json
import re
import runpy
from pathlib import Path

ROOT = Path('evidence/priority-closeout')
LOGS = ROOT / 'final-validation'
SPECS = {
    'TITAN-0252': ({'imageBuilt': True, 'health': 200}, 'Dockerfile; scripts/test-container.sh'),
    'TITAN-0253': ({'uid': 1000, 'rootWriteDenied': True, 'dataWriteAllowed': True}, 'Dockerfile; scripts/test-container.sh'),
    'TITAN-0254': ({'sameDisposableVolume': True, 'persistedModelAndAudit': True}, 'scripts/test-container-rollback.sh'),
    'TITAN-0256': ({'correctKeyBooted': True, 'wrongKeyDenied': True, 'secretNotLogged': True}, 'scripts/test-container-rollback.sh'),
    'TITAN-0274': ({'oldCandidateOld': True, 'sameArtifact': True, 'verifiedInference': True, 'auditValid': True}, 'scripts/test-container-rollback.sh; scripts/container-rollover-probe.mjs'),
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def receipts(text, ids):
    rows = [json.loads(line) for line in text.splitlines() if line.startswith('{"capabilityId":')]
    for cid in ids:
        matches = [row for row in rows if row.get('capabilityId') == cid]
        require(len(matches) == 1, 'Missing or duplicate receipt: ' + cid)
        for k, v in SPECS[cid][0].items():
            require(type(matches[0].get(k)) is type(v) and matches[0][k] == v, 'Invalid receipt: ' + cid + '/' + k)


def validate_rollback(text, image):
    ids = tuple(SPECS)[2:]
    receipts(text, ids)
    data = [json.loads(line) for line in text.splitlines() if line.startswith('{"phase":') or line.startswith('{"candidateImageId":')]
    identities = [row for row in data if 'candidateImageId' in row]
    require(len(identities) == 1 and identities[0]['candidateImageId'] == image, 'Rollback image mismatch')
    old = identities[0].get('baselineImageId', '')
    require(isinstance(old, str) and re.fullmatch(r'sha256:[0-9a-f]{64}', old) and old != image, 'Invalid baseline identity')
    phases = [row for row in data if 'phase' in row]
    require([r['phase'] for r in phases] == ['seed', 'candidate', 'rollback'], 'Missing chronological rollback phases')
    require(all(r.get('classification') == 1 and r.get('auditInvalid') == 0 and isinstance(r.get('artifact'), str) and re.fullmatch(r'[0-9a-f]{64}', r['artifact']) for r in phases), 'Invalid inference, audit or model digest')
    require(len({r['artifact'] for r in phases}) == 1, 'Model digest changed')
    require('PASS: real local image rollback, same persisted trained model and verified inference/audit; synthetic volume only.' in text, 'Rollback completion absent')


def scan_inventory(report_path, image):
    raw = report_path.read_bytes()
    report = json.loads(raw)
    summary = runpy.run_path('scripts/vulnerability-gate.py')['evaluate'](report, image)
    findings = [
        {k: v.get(k, '') for k in ('VulnerabilityID', 'PkgName', 'InstalledVersion', 'FixedVersion', 'Severity', 'Status', 'PrimaryURL')}
        for r in report['Results'] for v in r.get('Vulnerabilities', []) or [] if v['Severity'] in ('HIGH', 'CRITICAL')
    ]
    return dict(summary=summary, sourceSha256=hashlib.sha256(raw).hexdigest(), artifactName=report['ArtifactName'],
                os=report['Metadata']['OS'], blockingFindings=findings,
                uniqueBlockingCVEs=len({v['VulnerabilityID'] for v in findings}),
                blockingFindingsWithoutReportedFix=sum(not v['FixedVersion'] for v in findings))


def write(path, data, **kwargs):
    path.write_text(json.dumps(data, indent=2, **kwargs) + '\n')


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--report', type=Path, required=True)
    p.add_argument('--image-id', required=True)
    p.add_argument('--build-log', type=Path, default=LOGS/'mac-container-build.txt')
    p.add_argument('--rollback-log', type=Path)
    args = p.parse_args()
    require(re.fullmatch(r'sha256:[0-9a-f]{64}', args.image_id), 'Invalid image ID')
    inv = scan_inventory(args.report, args.image_id)
    build = args.build_log.read_text()
    require('candidateImageId=' + args.image_id in build, 'Smoke receipt image mismatch')
    receipts(build, tuple(SPECS)[:2])
    require('PASS: real image build and nonroot/network-isolated/read-only' in build, 'Smoke completion absent')
    links = {cid: args.build_log for cid in tuple(SPECS)[:2]}
    if args.rollback_log:
        validate_rollback(args.rollback_log.read_text(), args.image_id)
        links.update({cid: args.rollback_log for cid in tuple(SPECS)[2:]})
    # No external paths or raw image metadata in registry. Raw report remains with operator.
    for path in links.values():
        require(path.resolve().is_relative_to(ROOT.resolve()), 'Receipt must be under evidence directory')
    path = Path('docs/capabilities.json')
    rows = json.loads(path.read_text())
    priority = set(json.loads(Path('docs/release-scope.json').read_text())['priorityIds'])
    require(len(rows) == 1000 and len({r['id'] for r in rows}) == 1000 and len(priority) == 350 and set(links) <= priority, 'Registry scope changed')
    audit_path = ROOT/'audit.json'
    audit = json.loads(audit_path.read_text())
    summary = inv['summary']
    gate = 'PASS' if summary['passed'] else 'FAIL'
    for r in rows:
        cid = r['id']
        if cid not in links:
            continue
        if cid in tuple(SPECS)[:2]:
            scope = 'User-reported actual Mac image build/nonroot smoke receipt, image identity matches supplied Trivy report; not independently rerun here.'
        else:
            scope = 'Actual operator-run disposable local Docker old/candidate/old workflow; no production data, AWS or independent acceptance.'
        scope += ' Image security scan: ' + gate + '; release eligibility remains blocked.'
        impl = SPECS[cid][1]
        r.update(status='local_evidence', releaseEligibility='blocked',
                 acceptanceReview={'status':'partial_local_evidence','limitations':scope},
                 evidence=[{'test':cid,'source':impl,'implementation':impl,'result':str(links[cid]),'scope':scope}])
        for item in audit['matrix']:
            if item['id'] == cid:
                item.update(localEvidence=True, limitations=scope)
    count = sum(r['id'] in priority and r['status'] == 'local_evidence' for r in rows)
    require(count <= 350, 'Invalid evidence total')
    audit.update(priorityEvidenceLinked=count, priorityWithoutEvidence=350-count,
                 newEvidenceLinks=count-audit['priorEvidenceLinks'],
                 containerFunctionalEvidence=sum(r['id'] in SPECS and r['status']=='local_evidence' for r in rows),
                 containerLocalAcceptance=False)
    audit['security'].update(afterScan='Actual Mac Trivy report: '+gate, scanGatePassed=summary['passed'],
                             afterHigh=summary['severityCounts'].get('HIGH',0),
                             afterCritical=summary['severityCounts'].get('CRITICAL',0))
    write(ROOT/'security/trivy-after-inventory.json', inv)
    write(path, rows, ensure_ascii=False)
    write(audit_path, audit)
    print(f'{count}/350 priority capabilities with scoped local evidence; image security gate {gate}. No release promotion.')
    return 0 if summary['passed'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
