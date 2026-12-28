# TITAN V5 engineering consolidation — 2026-12-28

Apply this single increment to the user-validated Mac baseline `94bb622ce9dd2bdfb607b6a39b98dbcca6afa3d3` (branch `v5-enterprise`, version `0.3.0-alpha.7`). The changed pre-existing file blobs were compared with that exact GitHub commit. This patch is additive and touches no existing evidence PNG, historical model artifact, dataset, migration or stored database. Core schema remains 5. It does not create a V6 release, provision external infrastructure, or claim release certification. 1,000 unique specifications and the prior 226 local-evidence links are unchanged; the new tests do not automatically change capability statuses.

## Engineering release acceptance

| Area | New implementation | Scope / remaining gate |
| --- | --- | --- |
| MLOps | Revision-pinned, manager step-up one-shot automation; KS feature-distance monitoring; actual labeled challenger accuracy; champion traffic restoration; separately authorized retraining and draft checkpoint; no duplicate dispatch; restore quarantine | Real SQLite test. Small bounded binary model samples; feature drift is not causal evidence of accuracy degradation; no automatic publication. PostgreSQL automation acceptance remains separate. |
| Agent workflows | Parallel isolated worker threads for pure numerical tools (2–4), bounded calls/deadline, approved conditional DAG branches, persisted steps, audited synthesis, cancellation fence | Real SQLite execution and Chromium workflow. Not autonomous LLM re-planning, unrestricted delegation or distributed workers. |
| Passkeys | Local WebAuthn administrative step-up, ES256 verification via pinned SimpleWebAuthn 13.3.3, UV required, RP/origin/session-bound single-use challenge, encrypted credentials, revocation | Real signed software-authenticator tests and actual Chromium virtual authenticator. Localhost only; first enrollment requires existing password/TOTP step-up; not passwordless login, public-domain enrollment or physical hardware verification. |
| Security / roots | Copy-only SQLite root rekey; old root cannot open new data; v2 audit receipts signed with new root; historical HMAC keys retained in an authenticated sentinel; sessions revoked, automation paused | Tested on isolated SQLite copies across two successive root changes. Not PostgreSQL master-root rotation, HSM/KMS rotation or independent pentest. Prior backups and historical verification keys remain sensitive. |
| PostgreSQL encryption | Offline, tenant-scoped data-key epoch migration with persisted epoch, abort on queued/running jobs, source audit verification, new backup and drill gate, checks for no runtime connections | New real-PostgreSQL tests are provided. Local server startup was blocked by Unix-socket sandbox permission; run on Mac before considering any persistent-key operation. Epoch subkeys share root. |
| Live center | Explicit per-turn microphone → transcript → selected text/vision model, optional local read-aloud; source/mode changes and consent reset; responsive mobile header | Chromium synthetic media + controlled HTTP provider passed. Existing real local Qwen/Moondream/Nomic evidence remains untouched. Actual mic, camera, screen sharing, whisper.cpp, local voice and full conversation on physical device still pending. Turn-based, not full-duplex. |
| GPU | Explicit PyTorch MPS/CUDA original MLP training, training-only fitting, validation checkpoint selection, held-out evaluation, portable NumPy-model export, GPU/CPU probability parity check | Optional script, no actual GPU present. No CPU fallback, no registry publication, no advanced multimodal generation. |
| DevSecOps | Opt-in CI expanded to include regressions, WebAuthn, Live Center, PostgreSQL drills, container build/runtime smoke; restricted nonroot, read-only, cap-drop and no-network smoke; optional Trivy high/critical gate; Terraform/Kubernetes validation helper | Existing CI opt-in remains; no remote CI runner, container daemon, scanner, Terraform provider, Kubernetes cluster or cluster load validation run here. |
| Cloud | Strict opt-in private PostgreSQL TLS configuration using explicit DNS, approved CA, hostname/chain verification, MFA/loopback staging restriction, RLS runtime checks; no connection-string SSL bypass | Configuration unit test only; actual TLS peer and AWS staging deployment pending. No public endpoint, autoscaling, HA, load balancer, RDS provisioning, or live production change. |
| Recovery | Dedicated physical base-backup + archived WAL named PITR drill; isolated streaming-standby verified primary fencing and automated promotion drill | Scripts syntax checked; missing complete PostgreSQL CLI and Unix socket sandbox. No continuous production WAL archive, automatic HA failover, DNS/client rerouting or RPO/RTO certification. |

### Mac acceptance on the exact baseline

Stop the TITAN application server and all workers using the terminal where they run (Ctrl-C); leave original database and backups untouched. Prefer running in a disposable worktree with its own fixtures. Never apply to ΩMEGA or the Nexus Company repo. User may choose the branch name; do not overwrite prior Git history.

```bash
cd ~/Desktop/TITAN/nexus-titan-v3-batch02
git switch v5-enterprise
test "$(git rev-parse --short HEAD)" = 94bb622
test -z "$(git status --porcelain)"
git switch -c v5-final-consolidation
git apply --check ~/Downloads/nexus-titan-v5-final-consolidation.patch
git am ~/Downloads/nexus-titan-v5-final-consolidation.patch
source .venv/bin/activate
export TITAN_PYTHON="$PWD/.venv/bin/python"
npm ci --include=optional
python -m pip install -r requirements-dev.txt
node --test --test-concurrency=1 tests/*.test.mjs
npm run test:ml
npm run registry
npm audit --audit-level=low
npm run test:browser:final
npm run test:browser:live-direct
npm run test:browser:passkey
```

The three new browser suites write only `evidence/v5-final/browser/`. The old V5 browser suite intentionally writes its original path, so rerun it on a worktree if preserving its previous screenshot bytes is required. New screenshots use synthetic fixture content and are not production data. If a test fails, stop rather than weaken an assertion or disable CSP or TLS.

### PostgreSQL 17 — isolated tests only

```bash
export TITAN_PG_BIN="$(brew --prefix postgresql@17)/bin"
TITAN_PG_TEST_CONFIRM=YES_DISPOSABLE_DATABASE npm run test:postgres:runtime
TITAN_PG_TEST_CONFIRM=YES_DISPOSABLE_DATABASE npm run test:postgres:key-rotation
TITAN_PG_PITR_CONFIRM=YES_DISPOSABLE_PITR npm run test:postgres:pitr
TITAN_PG_FAILOVER_CONFIRM=YES_DISPOSABLE_FAILOVER npm run test:postgres:failover
```

Do not run these under a production DSN. They create private disposable clusters and use dedicated sockets/ports. The failover script promotes only after fencing its own primary; production HA requires a correctly designed quorum/fencing system or a managed multi-AZ database with real failover testing. The persistent rotation command is not part of normal acceptance. Only run it after independently validating all isolated tests, stopping every writer and verifying a fresh authenticated backup and drill (latest <=1h). It rekeys one tenant's encrypted fields, not the cluster root. Never change or delete the source key to force recovery.

### Live Center actual Mac test after isolated tests

Follow existing `docs/LIVE-WORKSPACE.md` to configure the local whisper.cpp adapter with an approved installed binary and model. Keep Ollama cloud disabled. Use `TITAN_ASR_URL=http://127.0.0.1:11436`, `TITAN_ASR_MODEL=whisper-local` and `TITAN_ASR_LOCAL_ONLY=YES` in TITAN's terminal. On a validated fixture, enable camera, select visual conversation and check both microphone and one-turn direct-send consent, speak a known question, stop, observe actual transcription and answer, optionally listen to local voice. Repeat with a screen share (choose a non-sensitive test window), text follow-up, cancel while processing, and leave the center. Check that capture ends and no audio/frame persists. Physical-device support and transcription accuracy must be recorded separately; do not film private accounts, secret keys, or real tenant data. For local passkeys, opt in with `TITAN_PASSKEY_ENABLE=YES_LOCAL_WEBAUTHN`, `TITAN_PASSKEY_ORIGIN=http://localhost:8083`, and sign in via **localhost**, not 127.0.0.1. First verify the enrollment in the fixture.

### Optional actual GPU acceptance

Inside a separate local Python environment with NumPy and a compatible installed PyTorch version (no package/model download is performed by the script):

```bash
TITAN_GPU_TRAIN_CONFIRM=YES_LOCAL_GPU_ONLY PYTORCH_ENABLE_MPS_FALLBACK=0 \
python -m ml.gpu_train --config datasets/mlp.json --device mps \
  --out "$HOME/Desktop/titan-original-gpu-mlp.json"
```

Use `cuda` only on actual supported NVIDIA hardware. The output must be a new path. The manifest identifies the device, PyTorch version, dataset/checkpoint digests, real optimization steps, validation and holdout metrics and exported inference parity. Do not count a failed dependency/GPU check as successful model training. This training is an offline MLP only.

### Infrastructure acceptance (no paid resources)

```bash
# Existing local Docker installation and separately installed vulnerability scanner:
TITAN_CONTAINER_SCAN=YES sh scripts/test-container.sh
# Existing Terraform and kubectl installations. Explicitly no plan/apply:
TITAN_INFRA_VALIDATE_CONFIRM=YES_VALIDATE_ONLY sh scripts/validate-infra.sh
```

The container smoke creates only a temporary local app and synthetic key, with no published ports. Docker/Trivy/Terraform may download dependencies or advisories. The repository CI remains disabled unless its owner sets `TITAN_CI_ENABLED=YES` after checking runner allocation/cost. Private TLS staging is deliberately separate from public deployment: specify the approved dedicated tenant database's DNS host/port, explicit database/user/password, tenant, absolute CA PEM file, `TITAN_DB_BACKEND=postgresql-tls`, `TITAN_PG_TLS_CONFIRM=YES_PRIVATE_TLS_STAGING`, `TITAN_REQUIRE_MFA=1`, loopback host, and non-production mode. Certificate/role/RLS failure prevents startup. This does NOT provision AWS. Public deployment, load balancing, autoscaling, high availability, external security review, and AWS cost approval are separate release gates.

### Demonstration guidance

Show the real test output and actual workflows, then explain the scope: policy-triggered retraining/rollback, parallel conditional agents, authenticated PostgreSQL baseline, and audit-backed security. Show the local Live Center with real hardware only after hardware acceptance. Do not claim the 1,000 registry items are fully implemented or that AWS/production is already deployed. No tenant key or backup belongs in Git. Existing demo and screenshot evidence is preserved.
