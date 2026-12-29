# Isolated CVE closeout candidate (not released)

The production Dockerfile, Ubuntu security gate, application, 350 priority
capabilities and 650 backlog are unchanged. This opt-in candidate does not touch
local PostgreSQL, Neon, AWS or Render. It retains OS package metadata. It does
not edit a scanner finding, use an ignore list or substitute package metadata.

## Rationale (reviewed 2026-12-28)

- `CVE-2026-154739` and `CVE-2026-154740`: Rocky Linux 9 issued
  [RLSA-2026:120656](https://errata.rockylinux.org/RLSA-2026:120656) for
  SQLite 3.34.1-13.el9_9 and
  [RLSA-2026:121970](https://errata.rockylinux.org/RLSA-2026:121970) for
  Node 24.24.0-2.module+el9.9.0+40557+c6f058e9 (Node embeds SQLite).
  Use these exact reviewed source/RPM identities, not just upstream versions.
- `CVE-2026-145577`: the system SQLite SRPM is rebuilt with the
  [upstream authorizer fix](https://github.com/sqlite/sqlite/commit/6ae99493992cd05bcbae9734d6974d2405070593),
  adapting `Column.zCnName` to the 3.34.1 `Column.zName` field. It keeps the
  vendor FTS5 backports and `%check`, and creates a truthful local `.titan1`
  RPM revision (not a vendor-signed binary). The vendor SRPM signature, source
  hash, edited source hashes, helper hash, rebuilt SRPM hash and actual output
  RPM hashes are recorded. Node's embedded SQLite must be >=3.54.0 and pass
  its own raw regression. Both Python interpreters run raw in-memory tests.
- `CVE-2026-95690`: [RLSA-2026:111466](https://errata.rockylinux.org/RLSA-2026:111466)
  lists OpenSSL 1:3.5.10-1.el9_9. Require the RPM and actual shared OpenSSL
  linkage for Python and Node; a statically bundled upstream Node will fail.
- `CVE-2026-78410`: [Red Hat's advisory](https://access.redhat.com/security/cve/CVE-2026-78410)
  identifies RHEL 9 util-linux as not affected because the vulnerable code
  is absent. The candidate additionally verifies the exact installed Rocky
  libmount source RPM signature, 2.37.4 source tree and vendor patches, and
  actual mount/libmount binaries for absence of the owner-hook feature.
  This is a source/binary absence check, not a mount exploit or certification.
- Prior GnuTLS and dpkg closeouts must still pass actual component absence;
  no hidden package records. The full Trivy policy remains untouched: no
  HIGH/CRITICAL findings, no historical HIGH recategorization, no vendor HIGH
  hidden by severity selection, no explicit closeout CVE at any severity,
  exact RPM/Node/Python inventory coverage and actual SBOM.

## Run on the Mac with Docker Desktop and Trivy

```bash
cd ~/Desktop/TITAN/nexus-titan-v3-batch02
TITAN_PYTHON="$PWD/.venv/bin/python" \
TITAN_FINAL_CONTAINER_CONFIRM=YES_DISPOSABLE_LOCAL_ONLY \
bash scripts/cve-rocky-acceptance.sh nexus-titan-acceptance:1a68cd9
```

Supply an existing previously smoke-tested local image if that example
image no longer exists. The old image is read-only for the disposable
old/candidate/old rollback drill. This requires a normal network connection to
Rocky repositories, Docker Hub and Python package indexes, plus local storage
and build time. No new cloud resources are created. Exact package versions can
vanish from mirrors; an unfamiliar version is intentionally denied and needs
review. Evidence is retained under a unique `evidence/production-security/rocky-candidate/`
subdirectory, even if the build or gate fails. No automatic promotion.

The candidate is not built or scanned in the authoring environment: Docker
and Trivy are unavailable there. The patch, raw regressions and gate tests are
locally checked; successful Mac build, actual RPM installation, vendor
repository availability, Trivy results and rollback are still required.
