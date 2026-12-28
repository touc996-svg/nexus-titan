# TITAN V5 enterprise consolidation — acceptance report
**Version:** 0.3.0-alpha.7. Base: 5c2b59f31ad69e6b78f3e50a7b6c0c2ca8967fcc (v45-consolidation). V5 is a batch label, not a representation of final commercial release or a new 1,000-ID release family.

## Measured outcome
- Exact bundle head matched; independent baseline rerun: 188 Node + 12 Python = 200 passing.
- Final execution: 213 Node + 12 Python = 225 passing, 0 failed, 0 skipped; 25 additional Node tests. All previous test files and assertions retained.
- 17 new capability-specific evidence links; 226 total local-evidence IDs, 774 specified, 1,000 distinct specifications preserved. V1 145/300, V2 36/200, V3 45/500. These are **partial local evidence**, not 226 fully independently accepted capabilities. No independent release acceptance claimed. At least 274 more evidence links are required merely to reach 500 linked IDs, in addition to closing existing incomplete acceptance criteria.
- See evidence/v5/acceptance-summary.json and capability-audit.json (all 1,000 IDs); original evidence and Mac screenshots retained unchanged.
- 240 authenticated local operations requests, concurrency 8, zero errors. See load.log for exact hardware, throughput and percentiles; not model-serving throughput nor production capacity.
- Actual OTLP HTTP JSON delivery to independent local test listener, not a deployed collector or complete distributed tracing.
- SQLite backup replay, failed encryption migration rollback, two distinct competing worker processes, exact real model execution and actual HTTP auth tested.
- Chromium launch failed (wrapper present but browser executable missing); no new screenshot or browser pass. PostgreSQL integration could not start (pg driver unavailable, PostgreSQL binaries absent). The extended PostgreSQL workflow is supplied for a disposable Mac validation; no claim of new PG acceptance. Existing Mac tests, screenshots and recovery evidence remain historical.
- No Terraform, Kubernetes, Docker runtime or external monitoring stack validated or deployed here. Configuration YAML parsed; JSON parsed. No paid compute/network/cloud call initiated.
- No ΩMEGA/NEXUS AI COMPANY changes.

## Integrated behavior and boundaries
MLOps: actual published dense or AutoML binary models; paired labeled evaluation uses exact disjoint feature hashes from model training/validation/holdout, encrypted dataset/receipt, version/ID binding; synthetic examples are caller-attested and not independent external ground truth. No semantic schema inference or near-duplicate check. Canary uses deterministic SHA-256 bucket per deployment/request UUID (not load balancer). Positive rate drift is a heuristic >=0.25 change with >=10 observations, not feature drift or significance. Shadow calls execute the second artifact; failure denies the whole operation; no hidden fallback. Inference and feedback are persisted, idempotent requesting actor and input fingerprint checked, label immutable, deployment revision pinned. Retirement is immediate and applies to V5 routing only. Legacy direct published model inference remains available. One previous routing state may be rolled back; no automatic rollback or scheduled retirement. New model retraining requires a different authorized dataset, step-up, existing train/review/publish gates and separate deployment review; no automatic drift retraining.

Security: existing AES-GCM, tenant AAD, audit HMAC and MFA remain. Administrative step-up verifies current password + enrolled replay-protected TOTP and expires in five minutes, bound to session. New deployment approval/rollback/retirement/retrain/schedule actions require step-up. Existing V4.5 workflows retain their previous policy. Session listing/revocation limited to owner; no trusted device or passkey support. Step-up rate limiter is process-local; session expiration remains one hour. SQLite offline rekey migrates encrypted fields transactionally to versioned HKDF-derived AES-256-GCM data keys; persistent epoch for new SQLite writes. Root and audit key unchanged; root compromise and old epoch retirement are NOT addressed. Existing backup recovery still uses root; PG rekey not supported. Versioned ciphertext cannot be decrypted by pre-V5 software, so **do not downgrade after rekey** without restoring a verified pre-rekey backup (which loses later writes). No new plaintext secrets.

Agents: manager-approved recurring published existing workflows; max 100 occurrences, 1–10080 minute interval, at most 100 schedules per tenant, no overlapping runs per schedule, no catch-up burst, owner and immutable definition checked at dispatch. Dispatch and schedule increment atomic inside same SQLite/PG transaction. Queue limit retry with delay; revoked owner/definition pauses. Only existing pure local tool DAGs allowed; grounded remote/local network model calls denied for recurrence. Pause/cancel affects future occurrences; use original agent run cancellation for active run. Existing dependency-aware execution remains sequential; arbitrary code, parallel agents, live external MCP/A2A and dynamic hierarchical delegation not newly accepted. Restore quarantines V5 active schedules and old step-up/worker records. Review queued jobs before restoring workers.

Observability: tenant-local stored successful primary/shadow events; HTTP process-local counters, histograms, status classes, per-request IDs and W3C traceparent response header; optional bounded local OTLP/HTTP JSON export without tenant/user, paths, headers or payload. Prometheus text endpoint requires valid manager session. Grafana JSON, Prometheus config and collector config supplied, not deployed. Worker observations persist last completed loop phase, not CPU utilization/active task, stale after 90 seconds, stopped recorded after graceful exit. No telemetry invented. HTTP counts reset on process restart; no persistent distributed metrics.

## API (all paths under /api/v5)
Authenticated engineer/manager; employee denied. JSON POST only; explicit confirm on consequential operations. Error envelope {error: code}; 401 unauthenticated, 403 denied/confirmation/step-up, 404 tenant-hidden missing, 409 conflict/revocation, 429 bounded quota, 503 migration missing. Request ID header on responses.

| Method/path | Key input / behavior |
| --- | --- |
| GET catalog | Evaluations, deployments, proposals, schedules (no schedule input) |
| POST evaluate | championId, challengerId, rows [{x:[...],y:0/1}], source, license, authorized:true, confirm:true; 8–64 examples, both labels |
| POST evaluation/export | id, confirm:true; manager; authorized stored dataset |
| POST propose | name,evaluationId,deploymentId(optional),canaryPercent 0–100,shadow boolean,confirm:true |
| POST stepup | password,totp; enrolled manager |
| GET stepup | active flag for current authenticated session |
| POST decide | id (proposal),decision approve/reject,confirm:true; step-up |
| POST predict | id (deployment),requestId UUID,features numeric array |
| POST feedback | requestId,label 0/1,confirm:true |
| GET monitor?id=UUID | current revision class drift, observed latency, labels, shadow comparisons and timeline |
| POST deployment/change | id,expectedRevision,action rollback/retire,confirm:true; step-up |
| POST retrain | id,name,input (new original model config),confirm:true; step-up |
| POST schedule | definitionId,input,intervalMinutes,maxRuns,confirm:true; step-up |
| POST schedule/change | id,action pause/resume/cancel,confirm:true; step-up |
| GET sessions | caller's active sessions, digest as opaque ID |
| POST sessions/revoke | id,confirm:true, caller's own session only |
| GET operations | HTTP counters, database query, actual worker observations |
| GET metrics | manager; Prometheus text; process-local tenant-only |

## Architecture
```mermaid
flowchart LR
 UI[Existing TITAN UI + V5 centers] --> API[HTTP authorization + step-up]
 API --> E[Paired evaluation & deployment governance]
 E --> M[Existing published original models]
 E --> R[Encrypted enterprise records]
 API --> A[Recurring schedule]
 A --> W[Existing fenced agent worker]
 W --> R
 W --> J[Existing jobs and agent tables]
 API --> O[HTTP counters and optional local OTLP]
 W --> O
 R --> DB[(SQLite or dedicated PostgreSQL)]
 J --> DB
 DB --> B[Encrypted PG backup / SQLite snapshot]
 B --> Q[Isolated restore and schedule quarantine]
```

## Mac installation and validation
From your verified repository, stop TITAN application (not database) with Ctrl+C in its terminal first if you are about to migrate. Do not run reset, clean, prepare, re-import or delete persistent data. Validate on a new Git branch.

```bash
cd ~/Desktop/TITAN/nexus-titan-v3-batch02
git status --short
git switch v45-consolidation
git rev-parse HEAD
# Expected 5c2b59f31ad69e6b78f3e50a7b6c0c2ca8967fcc
git switch -c v5-enterprise
git apply --check ~/Downloads/nexus-titan-v5-enterprise.patch
git am ~/Downloads/nexus-titan-v5-enterprise.patch
npm ci --include=optional
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-dev.txt
export TITAN_PYTHON="$PWD/.venv/bin/python"
python -m playwright install chromium
npm test
npm run test:ml
npm run registry
npm run test:browser:v5
npm run test:load:v5
export TITAN_PG_BIN="$(brew --prefix postgresql@17)/bin"
TITAN_PG_TEST_CONFIRM=YES_DISPOSABLE_DATABASE npm run test:postgres:runtime
```
If the bundle is used rather than patch, clone its v5-enterprise branch with full history; do not replace the existing working .git or database. No pushed branch or deployment assumed. Browser test uses disposable SQLite, all existing browser scripts still available. Do not overwrite original Mac screenshots: new browser evidence directory is evidence/v5/browser.

### Dedicated Mac PostgreSQL upgrade (only after V5 disposable test passes)
Keep application and workers stopped. The existing backup script retains the old key and dump. First make a verified backup and isolated drill; no paid resources. If backup/drill fails, stop. The upgrade is additive and requires explicit confirmation.

```bash
export TITAN_PG_BIN="$(brew --prefix postgresql@17)/bin"
node scripts/local-postgres-recovery.mjs backup &&
TITAN_PG_DRILL_CONFIRM=YES_PRIVATE_DISPOSABLE_RESTORE node scripts/local-postgres-recovery.mjs drill &&
TITAN_V5_MIGRATION_CONFIRM=YES_VERIFIED_BACKUP node scripts/local-postgres-workspace.mjs upgrade-v5
```

Stop on any error; keep backup. Existing core schema remains 5 intentionally; additive extension migration 006 executed automatically for SQLite and explicitly for PG. Existing PG without extension starts core features but V5 endpoints return 503; PG with extension enforces RLS flags and exact policy checks. Never run PG extension SQL against unrelated databases. No changes to original migrations. Restart via:
```bash
node scripts/local-postgres-workspace.mjs start
```
Open http://127.0.0.1:8083. Health remains schema 5. Use the existing admin MFA enrollment tool if not enrolled (see scripts/enroll-admin.mjs; never disclose secrets). First login uses fresh TOTP; wait for next authenticator code if step-up rejects replay.

Rollback: stop V5 workers before switching code; no data-destructive down migration. Existing additive PG records are left intact. If any data-key epoch rotation occurred, do not run old binaries against versioned ciphertext. Restore only to a new verified disposable cluster or offline new SQLite path, compare data, reconcile post-backup writes, revoke sessions, quarantine schedules, test and obtain operator approval before cutover. Recovery scripts use actual backup authentication; no new PG RPO/RTO or PITR test here. V5 schedules are paused on restore; review queued runs before startup.

### Offline SQLite epoch rotation (optional; not PostgreSQL)
Stop every server/worker; drain all queues. Use existing private root key in environment, never print it. Use a NEW private backup destination.
```bash
TITAN_ROTATION_CONFIRM=YES_OFFLINE_SQLITE_BACKUP_AND_ROTATE \
node scripts/rotate-data-keys.mjs /private/path/titan.sqlite /private/path/new-before-rotation.sqlite epoch-2026-12
```
The stored epoch controls new SQLite writes on reopening. Old root key still needed. Old source backup must be kept private (SQLite snapshot itself not whole-file encrypted; encrypted fields retained). If rotation fails it rolls back; do not overwrite backup.

## Production limitations and open gates
- No 500-capability gate or independent acceptance. Registry records exact prior acceptance criteria unchanged.
- No current PostgreSQL/Chromium runtime evidence; Mac rerun needed before persistent DB upgrade.
- No Passkeys/WebAuthn adapter (established library unavailable), full master-key rollover/recovery or distributed session management.
- No actual production cloud/HA, infrastructure canary, PITR/WAL replication, restore RPO/RTO, Terraform apply, Kubernetes orchestration verification, externally verified SBOM/attestation, container scan or security review. Existing dedicated PG remains loopback-only. See infra/README.md.
- No live external provider, paid API, native hardware, voice/camera, external MCP/A2A, or generative media newly validated. Those existing paths are retained. No claim of original model frontier performance.
- No full browser visual acceptance of new interface, no rendered screenshot fabricated. API actions verified via real HTTP, source interface added; Mac Chromium needed.
- No verified cross-tenant PostgreSQL extension isolation yet despite RLS policy and dedicated test supplied. SQLite tenant checks and concurrency were executed locally.
