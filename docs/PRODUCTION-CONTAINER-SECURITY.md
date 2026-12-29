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

## Seven-CVE closeout candidate — 2026-12-28

Review of the exact seven remaining blockers, with evidence frozen from the actual Mac Ubuntu scan. Candidate source does not alter registry counts, suppress findings, or recategorize severities. **No new Docker scan has been performed by the executor.** The prior 0 HIGH/CRITICAL scan remains valid only for its recorded image digest. This candidate is not a production release.

| CVE | Reviewed source / current status | Actual change or remaining blocker |
|---|---|---|
| CVE-2026-88647 | https://ubuntu.com/security/CVE-2026-88647 — still vulnerable/deferred; dispute is not used as a waiver | Remove unused OS GnuTLS via package purge; new runtime receipt and scan required |
| CVE-2026-95184 | https://ubuntu.com/security/CVE-2026-95184 — deferred on Noble | Same actual component-removal path; no TLS verification disabled |
| CVE-2026-78410 | https://ubuntu.com/security/CVE-2026-78410 — Noble fix ignored as too intrusive | Remains blocked. Nonroot, no SUID/SGID and no added privileges reduce exposure; not a fix |
| CVE-2026-145577 | https://ubuntu.com/security/CVE-2026-145577 — Noble fix work in progress, no released fixed binary verified | SQLite authorizer bypass issue; hardened ordinary-table application connections; remains blocked |
| CVE-2026-154739 | https://ubuntu.com/security/CVE-2026-154739 — Noble vulnerable | FTS5 virtual-table exposure reduced at application boundary; remains blocked including embedded SQLite review |
| CVE-2026-154740 | https://ubuntu.com/security/CVE-2026-154740 — Noble vulnerable | Same boundary hardening, not a library fix |
| CVE-2026-95690 | https://ubuntu.com/security/CVE-2026-95690 — Noble fix deferred. OpenSSL's Dec 22 advisory (https://www.openwall.com/lists/oss-security/2026/12/22/22) describes public-source fixes with releases scheduled for Jan 26 2027 | DTLS-specific issue; not a reason to waive the gate. Remains blocked pending trusted patched package and native runtime review |

### Implemented removal, not a scanner workaround
Ubuntu lists GnuTLS as an apt dependency (https://packages.ubuntu.com/noble/apt). The earlier exact inventory contains apt, libapt-pkg6.0t64, unminimize and libgnutls30t64; TITAN uses Node/Python and does not run apt in the serving container. The final stage performs a normal dpkg purge of these unused packages, including optional unminimize. Dependency checks are not forced; any incompatible reverse dependency or incomplete purge aborts the build. Builders retain apt for signed package installations. Keep /var/lib/dpkg, all remaining packages and their metadata. Refresh linker cache, assert a clean dpkg audit, and validate package database, executable absence, named GnuTLS library files and linker cache. Run those assertions again from the actual scanned container. The removal receipt cannot be accepted if either scanner or runtime still contains GnuTLS, if their OS package inventories differ, if the SBOM contradicts removal, or if the CVE is still reported. No claim is made about unenumerated statically linked code. Actual image build/scan remains required.

### Implemented SQLite defense in depth
All application SQLite open paths (serving, backup/restore, root-key copy, PostgreSQL staging and migration source inspection) share a connection initializer. It explicitly enables defensive mode, disables extension loading and trusted schema, rejects unexpected pre-existing virtual/shadow tables before application reads, and rejects CREATE/DROP VIRTUAL TABLE, unsafe PRAGMA changes and load_extension through the actual SQLite authorizer. The app uses ordinary tables. Backup's trusted VACUUM INTO remains operational. Node >=24.14.0 is required; maintain current 24 LTS update. No runtime SQLite version is disguised. A hostile database file is not proven safe by these checks: accept only authorized, authenticated backups, never arbitrary externally supplied SQL or untrusted database files. The original SQLite CVEs remain real open gate items until official fixes are verified for the OS and embedded Node/Python runtimes.

### Reproduce on Mac (new image required)
The previous report directory is retained; this invocation writes to evidence/production-security/cve-closeout-image. It builds using the existing mandatory no-bypass scripts and performs the actual in-container ML/health/UID checks, isolated synthetic model rollback and all-severity vulnerability/SBOM scan. No existing production volume is touched.

```sh
npm test
npm run test:ml
npm run registry
TITAN_FINAL_CONTAINER_CONFIRM=YES_DISPOSABLE_LOCAL_ONLY \
  sh scripts/production-container-acceptance.sh \
  sha256:fe79dcf7352ff2e64dc25a6e4df6f4c2f95de674ae334172b0780d43faf10d72
```

If the build or removal is rejected, do not force package removal or edit the scan. If the new scan proves removal of the two GnuTLS OS findings, the five remaining issues are still explicit blockers even if a scanner no longer lists them; a later reviewed fix is required. The original strict gate is strengthened, not relaxed. No paid infrastructure, production or independent assessor acceptance.

## Five-CVE containment and verified removal checkpoint

The operator's subsequent Mac report identifies actual candidate
`sha256:e5a319c1575e163caa2c8028b24f495a67af0b8fb4817003eaa0dde2983eb73b`,
with 12 in-container ML tests, nonroot smoke success, 146 SBOM components,
and verified removal of CVE-2026-88647/CVE-2026-95184 (affected OS package
absent from both inventories, native-file/linker checks passed, no findings).
Operator-reported raw report SHA-256
`69df542c680c8013efcfdc6ea17f51d5dd6f3e047f5d009bffa7a9961acc5036`,
inventory SHA-256 `22385caf85077119ac20315257f2855e2ae737abab73d750dfc912a9fd5e8644`,
SBOM SHA-256 `77144506b16be33cf0e5c32f215a4e018d7ceb82bfd0c88236dc9dcc7114ef3e`.
These are operator report excerpts, not independently verified raw bytes.
The five remaining distinct blockers are unchanged; no new image scan is
claimed for this patch.

Official status reviewed again:
- https://ubuntu.com/security/CVE-2026-78410: Noble backport ignored as too intrusive.
- https://ubuntu.com/security/CVE-2026-145577: Noble 3.45.1-1ubuntu2.13~surge1 is work in progress, not a released fixed package. Upstream fix is in SQLite 3.54.0; the system Python still loads Noble's older SQLite.
- https://ubuntu.com/security/CVE-2026-154739 and https://ubuntu.com/security/CVE-2026-154740: Canonical notes the Dec 16 upstream fixes are trunk-only, not in a release. Node's 3.54.1 SQLite also requires independent review.
- https://ubuntu.com/security/CVE-2026-95690: Noble deferred. OpenSSL's Dec 22 advisory announces source fixes and a release scheduled Jan 26, 2027 (https://www.openwall.com/lists/oss-security/2026/12/22/22). No released fixed Noble binary verified.

Do not exchange the supported base image for an unreviewed distro, fake a
package version, remove scanner metadata, or suppress a reported CVE.
No vetted binary upgrades resolving these five were found. The strict gate
and its exact seven-CVE continuity list are unchanged.

Actual additional containment in this increment: ordinary SQL cannot attach
another database (including direct VACUUM INTO), or detach databases. An
explicit internal synchronous backup operation permits only the single
SQLite internal ATTACH to its newly generated private snapshot path; the
permission is revoked even on failure. Restore reads a pinned regular-file
descriptor with bounded reads, rejecting symlinks, changes during reading
and pre-existing destination sidecars. The digest-checked byte buffer is
verified in a private staging file instead of reopening the original path.
The restored TITAN file still needs the correct existing root key;
restore creates audit receipts and revokes sessions. A digest is not a signature: supply only operator-authorized
trusted backups and a trusted destination directory. This does not
certify arbitrary hostile SQLite files safe. The native SQLite CVEs remain
blocked pending package and embedded runtime fixes.

The real container smoke now also checks Linux PID 1 and the diagnostic
process for NoNewPrivs and zero inheritable, permitted, effective, bounding
and ambient capability sets. The runtime requires no privileged mount
operations. This is exposure reduction, not a util-linux package fix. The
existing TCP-only infrastructure rules and strict gate remain intact.

Apply this incremental patch; run the complete regression suite. No
immediate Docker rebuild is required merely to discover whether these
vendor packages have been fixed: the reviewed status is unchanged. When
an actual reviewed fix becomes available, run a fresh image build,
full rollback and all-severity scan using the prior candidate above as
rollback baseline. Any new image must independently pass the privilege
checks. The five remaining CVEs stay open, and independent production
acceptance is not claimed. No AWS infrastructure or paid resources used.
