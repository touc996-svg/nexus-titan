# TITAN Priority 350 — production container remediation
Exact validated baseline: `6707dcd41090a69abcde0dc83dae3437edfa5ba6` (`titan-priority-350-final`). Unchanged 1,000 capability IDs, 350 local evidence links, 650 backlog, source history and prior Mac receipts. No production database, server, AWS resource or paid service modified.

## Measured baseline, not a candidate scan
Actual supplied report: Trivy 0.77.0, Debian 13.8 arm64 image
`sha256:4c9ec533213efab23817f671a0a71bf9e601616192ca797fde3bb4dc793fd5d5`: 78 HIGH, 0 CRITICAL, 26 unique CVEs, all 78 listed without a FixedVersion in this report. All blocking findings came from OS packages. Previous baseline 117 HIGH/2 CRITICAL. These are scanner findings, not observed exploitation. See the original normalized inventory under `evidence/priority-closeout/security` and the ID-by-ID candidate research matrix `evidence/production-security/cve-review.json`. No new image has been built or scanned here. No finding is claimed remediated until real evidence exists.

## Implemented candidate
Ubuntu 24.04 LTS selected over Ubuntu 26.04: Canonical reports patches in Noble's Python 3.12 for CVE-2026-19445 and CVE-2026-19553 that were still open in Resolute's Python 3.14 when reviewed. Node 24 official glibc binary remains; runtime import tests detect ABI failures. Python 3.12 matches the existing CI runtime; pinned NumPy/Pillow versions and locked Node dependencies unchanged. A common upgraded LTS stage provides the same base to Python dependency builder and runtime. No package metadata is removed. The runtime still excludes global npm, pip and setuptools; no install tools copied from the Node builder. Preserve UID/GID 1000, /app/data, Node SQLite, PostgreSQL and WebAuthn imports. Remove SUID/SGID mode bits because TITAN requires no privilege elevation. Use signed distro repositories, fresh uncached build and vendor-specific minimum versions checked at build and actual smoke time:

| Source package | Noble patched floor | Reference |
|---|---|---|
| util-linux | 2.39.3-9ubuntu6.7 | https://ubuntu.com/security/notices/USN-9444-1 |
| expat | 2.6.1-2ubuntu0.8 | https://ubuntu.com/security/notices/USN-9276-1 |
| sqlite3 | 3.45.1-1ubuntu2.12 | https://ubuntu.com/security/notices/USN-9259-2 |
| glibc | 2.39-0ubuntu8.14 | https://ubuntu.com/security/notices/USN-9923-1 |
| Python 3.12 | 3.12.3-1ubuntu0.18 | https://ubuntu.com/security/notices/USN-9293-1 |
| ncurses (if installed) | 6.4+20240113-1ubuntu2.1 | https://ubuntu.com/security/CVE-2025-69720 |
| Perl (if installed) | 5.38.2-3.2ubuntu0.4 | https://ubuntu.com/security/CVE-2026-9538 |
| systemd (if installed) | 255.4-1ubuntu8.17 | https://ubuntu.com/security/CVE-2026-16742 |

Version numbers are distribution-specific backports, not upstream semantic version comparisons. Newer signed packages allowed; older package versions fail build. If the operator's mirror does not yet supply these floors, stop and investigate rather than disable the assertion. The floors do not assert all CVEs fixed.

## Mandatory gate and remaining known blockers
Original Trivy unfiltered HIGH/CRITICAL gate stays intact. The additional gate verifies actual installed package/version coverage (executed dpkg inventory, pg/WebAuthn and NumPy/Pillow), exact image digest, any previously HIGH CVE still reported at any severity, additional vendor severity HIGH/CRITICAL and absence of suppressed/modified findings. Full SBOM and all severities retained, and the gate records SHA-256 of the raw scan, inventory, baseline and nonempty CycloneDX SBOM. Ubuntu Trivy coverage includes unfixed vulnerabilities: https://trivy.dev/docs/v0.75/guide/coverage/os/ubuntu/. Scanner failures, missing packages or missing reports block release. Merely changing distribution or vendor priority cannot certify a finding fixed; comparisons explicitly distinguish reported from not reported/unverified.

Four confirmed Noble holds, as reviewed 2026-12-28:
- https://ubuntu.com/security/CVE-2026-78410 — util-linux vendor fix deferred/ignored; no privileged mounts or SUID programs are required by the runtime.
- https://ubuntu.com/security/CVE-2026-91094 — dpkg still vulnerable; no source-package extraction during serving, immutable nonroot runtime.
- https://ubuntu.com/security/CVE-2026-154739 and https://ubuntu.com/security/CVE-2026-154740 — SQLite vendor status vulnerable; untrusted raw SQL and database files must not be accepted. SQLite libraries (including Node's bundled version) need explicit separate review.

These restrictions reduce exposure, not scan severity or gate criteria. The four additional holds are conservative and block even if a subsequent Trivy report has zero HIGH/CRITICAL. Clear a hold only through a reviewed vendor fix or verified removal of the affected component, with new scanner and functional evidence; no waivers. Remaining inconclusive CVEs in the research matrix require new scan/vendor review. Do not claim zero vulnerabilities. The official Node binary's bundled components and Python wheel-native libraries require their own provenance/advisory reviews; their recorded versions are not automatically scanned as OS packages. No independent security certification.

## Reproduce on the actual Mac
After applying the patch, preserve the prior local image `nexus-titan-acceptance:1a68cd9`. Docker Desktop and Trivy already installed by the operator. Do not run against production data.

```sh
npm test
npm run test:ml
npm run registry
TITAN_FINAL_CONTAINER_CONFIRM=YES_DISPOSABLE_LOCAL_ONLY \
  sh scripts/production-container-acceptance.sh nexus-titan-acceptance:1a68cd9
```

The command builds fresh, runs health/UID/GID/read-only/no-network/12 Python ML tests inside the image, exercises isolated old/candidate/old persisted model/inference/audit/wrong-key rollback, runs actual Trivy and SBOM checks against immutable candidate ID, and combines both gates. It never pushes an image, deploys infrastructure or marks capabilities production accepted. Reports are isolated under `evidence/production-security/image/`: `trivy-after.json`, `image.cdx.json`, `runtime-inventory.json`, `summary.json`, `production-gate.json`, `container.txt` and `container-rollback.txt`. Exit nonzero remains an intentional block if any acceptance check fails. The earlier Mac baseline evidence is preserved. CI uses the same mandatory scanner/gate, unchanged opt-in runner policy, no paid resources activated.

## Other production requirements
Live Center latency, AWS deployment/HA and independent security assessment were not changed; no production performance or readiness claim. This increment targets image security and compatibility only. No Docker/Podman/Trivy executable or daemon available in the executor, so new scan, platform-specific binary/ABI, real candidate rollback and AWS deployment are unverified. The pre-existing Mac PostgreSQL RLS/restore/functional evidence remains unchanged.

Full executor regression rerun: 330 Node tests and 12 Python ML tests passed, zero failures or skips (342 total). Subsequent security-gate wiring checks also passed. Historical 350/350 scoped local links and zero independent production-accepted capabilities unchanged.

## Mac candidate reconciliation — 2026-12-28

Subsequent real Mac arm64 image build and scan supplied by the operator supersede the earlier unexecuted-candidate description above. Candidate digest: `sha256:fe79dcf7352ff2e64dc25a6e4df6f4c2f95de674ae334172b0780d43faf10d72`. Raw Trivy 0.77.0 reports 0 HIGH, 0 CRITICAL, 45 MEDIUM, 5 LOW. Operator reports container health, UID/GID 1000 and 12 in-image Python tests passed. This does not prove all previous vulnerabilities fixed.

The supplied raw scan SHA-256 is `84e3086b24df392ece00dcc27ae841dd301a4d7cb12ca17c49359119dc7cd34c`. The reconstructed operator runtime inventory byte digest matches the operator's recorded digest. Trivy separates Debian epoch, upstream version and release; comparing only Version against full dpkg output falsely rejected 93 packages. The corrected gate reconstructs the exact version, not a name-only match. Actual receipt: 109/109 installed Ubuntu packages match, 2/2 selected Node dependencies and 2/2 Python packages match, no coverage errors. This is not a complete coverage guarantee for native bundled dependencies. The minimized scan projection contains actual gate fields, not full raw scanner metadata; source bytes remain with the operator. The original raw report was separately evaluated; see ubuntu-mac-reconciled.json. The reported 150-component SBOM hash is an operator receipt only, not independent verification of the raw SBOM bytes.

Canonical USN-9815-1 explicitly identifies dpkg CVE-2026-91094 as fixed in Noble 1.22.6ubuntu6.7 (https://ubuntu.com/security/notices/USN-9815-1; https://osv.dev/vulnerability/USN-9815-1). The exact version appears in both inventories and the CVE is absent from the actual scan. This supersedes the earlier dpkg hold only for the reviewed version with complete coverage and no reported CVE. A build-time minimum version is now enforced; unknown newer versions still need explicit review before the hold is cleared. No ignore rules or severity overrides were added.

The stricter gate still returns FAIL: three explicit unresolved holds (CVE-2026-78410, CVE-2026-154739, CVE-2026-154740) and seven additional reported findings (six CVEs: CVE-2026-88647, CVE-2026-95184, CVE-2026-145577, CVE-2026-154739, CVE-2026-154740, CVE-2026-95690). With overlap, seven distinct CVEs remain blockers. Two historical HIGH CVEs remain reported at MEDIUM; the raw scanner's severity count alone is insufficient. No production promotion, AWS deployment or independent security certification. No new Docker build or scan was performed by this reconciliation patch. To replay locally using the original candidate artifacts, use:

```sh
python3 scripts/production-container-gate.py \
  --report evidence/production-security/image/trivy-after.json \
  --inventory evidence/production-security/image/runtime-inventory.json \
  --baseline evidence/priority-closeout/security/trivy-after-inventory.json \
  --sbom evidence/production-security/image/image.cdx.json \
  --image-id "$(cat evidence/production-security/image/image-id.txt)" \
  --out evidence/production-security/image/production-gate.json
```

Exit 1 is expected for the unresolved findings; do not bypass or alter the raw scan. Keep the 350 local evidence links and 650 backlog unchanged.
