# Priority 350 engineering consolidation — measured acceptance
Baseline: f0f4d6227614779a5d9d0d5f925d5b352de924cc. Existing history and 320 links preserved. All 1,000 IDs and exact 350/650 selection unchanged. New local links: 7. Total 327/350 (93.43%). 23 priorities remain without adequate local evidence. Independent production acceptance: 0. This is not a completed 350/350 or production release.

Actual local full regression: 324 Node tests passed in the complete suite, plus one new individually executed GPU receipt test. 12 Python ML tests passed, none failed. Linux x64, Node 24.24.0; see evidence/priority-closeout. Existing Mac screenshots were not changed. New browser attempt failed because Chromium executable was missing; PostgreSQL test reached SQLite export but initdb was absent. No new Docker scan, cloud deployment, GPU training performed by this executor, physical device tests or independent penetration test. A supplied Mac MPS receipt was separately checked and CPU-replayed.

## Individual closeout matrix

| Capability | Operation | Evidence status | Limitation |
|---|---|---|---|
| TITAN-0100 | Agent mission status UI | Open | Actual Chromium mission controls and persisted receipt acceptance pending. |
| TITAN-0136 | Microphone permission control | Open | Grant/denial in actual Chromium and physical microphone pending. |
| TITAN-0137 | Camera permission control | Open | Grant/denial in actual Chromium and physical camera pending. |
| TITAN-0138 | Audio stream start | Open | Actual media track start on browser/physical device pending. |
| TITAN-0139 | Audio stream stop | Open | Actual media track release on browser/physical device pending. |
| TITAN-0141 | Speech endpoint detection | Local evidence | Generated PCM endpoint, initial silence, duration cap and invalid samples. No physical microphone accuracy. |
| TITAN-0142 | Streaming speech recognition | Open | Real Vosk model recognition of incremental speech and physical audio not executed. |
| TITAN-0145 | Speech synthesis playback | Open | Actual playback through physical speakers, browser acceptance pending. |
| TITAN-0146 | Playback interruption | Open | Physical playback interruption and late callback browser acceptance pending. |
| TITAN-0147 | Echo cancellation configuration | Open | Actual supported microphone echo cancellation tests pending. |
| TITAN-0148 | Voice session turn memory | Open | Multi-turn human conversation and browser persistence acceptance pending. |
| TITAN-0150 | Voice session recovery | Open | Browser/device failure and recovery acceptance pending. |
| TITAN-0152 | Camera frame capture | Open | Browser virtual camera, actual physical camera and screen acceptance pending. |
| TITAN-0162 | Image generation authorization | Open | Authorization passed; no real image model installed or generated artifact accepted. |
| TITAN-0164 | Video generation authorization | Open | Authorization passed; no real video model installed or generated artifact accepted. |
| TITAN-0198 | Passkey enrollment | Local evidence | Existing actual software ES256 enrollment and signed authentication rerun; challenge replay, bad origin and revocation denied. No physical passkey or browser rerun. |
| TITAN-0203 | Database row-level security | Open | Prior Mac acceptance retained; current run blocked by missing initdb. New paths require real PostgreSQL tests. |
| TITAN-0252 | Container build definition | Open | Image build and scan not executed here. |
| TITAN-0253 | Container nonroot user | Open | Actual runtime UID and write-denial validation pending. |
| TITAN-0254 | Persistent volume configuration | Open | Docker volume rollback persistence not executed. |
| TITAN-0256 | Runtime secret configuration | Open | Actual container and AWS runtime secret transport not validated. |
| TITAN-0259 | Regression test runner | Local evidence | Actual three subprocess stages and deliberate failed stage; full project suites separately passed. |
| TITAN-0268 | Remote GPU authorization | Local evidence | Actual one-shot encrypted permit, cost ceiling, different approver, denial and restore quarantine. No remote dispatch, GPU training or measured costs. |
| TITAN-0274 | Deployment rollback verification | Open | Real local Docker image rollback unexecuted; ECS rollback unvalidated. |
| TITAN-0371 | GPU capability negotiation | Local evidence | User-supplied Mac MPS training: 40 epochs, 6.171 s, 100% holdout; all four digests match tracked dataset/config and artifact, CPU replay 30/30, tampered artifact and unsupported GPU device denied. Not independent GPU attestation or CUDA acceptance. |
| TITAN-0781 | Dependency vulnerability inventory | Local evidence | Actual supplied Mac Trivy report reconciled, blocking 119 findings; fail-closed gate tested. No new container scan; remediation remains unverified. |
| TITAN-0789 | Security incident playbook | Local evidence | Actual HTTP containment revokes session, disables account, cancels queued job and verifies audit; tenant and role denial; isolated SQLite only. |
| TITAN-0790 | Penetration test evidence | Open | Independent penetration assessor not available; no independent penetration test. |
| TITAN-0833 | Database failover rehearsal | Open | No PostgreSQL executable; current replica/promotion, PITR and application failover unexecuted. |
| TITAN-0834 | Split brain prevention check | Open | Actual isolated replica/fence execution unvalidated; no production fencing system. |

## DevSecOps remediation
The supplied Trivy 0.77.0 report identifies 117 HIGH and 2 CRITICAL findings on the baseline Debian 12.15 image. These are findings, not distinct exploited CVEs. A normalized before inventory with source SHA-256 and per-finding identifiers/versions/advisories is in evidence/priority-closeout/security. The original supplied report remains authoritative. The candidate uses Debian trixie slim as runtime, patches packages during build, enforces minimum SQLite package lineage, separates Node/Python builders, excludes global npm (tar, promzard), removes pip/setuptools/wheel from the runtime venv, uses root-owned source and nonroot UID/GID 1000. Preserves ML and PostgreSQL driver imports. No vulnerable package has been independently verified as removed until a candidate image is built and scanned.

| Reported component | Before | Candidate correction / residual risk |
|---|---|---|
| tar | 7.5.22; 22 HIGH | Global npm and bundled tar excluded rather than adding unused runtime dependencies. Scanner-reported fixes include 8.0.2; builder separately still needs patch review, no verified after scan. Archive parsing is an input-dependent risk. |
| promzard | 3.0.1; 1 HIGH; no fix given | Exclude npm's global package tree; do not invoke npm in production. |
| setuptools | 66.1.1; 2 HIGH | Remove from runtime venv after installing wheels; report identifies 70.0.0 and 78.1.1. Python runtime imports verified at build time, not yet executed here. Risk concerns package processing/build paths. |
| SQLite | 3.40.1-2+deb12u2; 1 CRITICAL, 7 HIGH | Switch to trixie; enforce at least 3.46.1-7+deb13u2 for system library. Node bundled SQLite is a separate component, requires new scan and actual runtime validation. DB input and file parsing remain relevant. |
| zlib | 1:1.2.13.dfsg-1+deb12u1; 1 CRITICAL | Newer Debian distribution and apt upgrades; verify actual installed version and app-bundled copies. No fixed version was listed in supplied report. |
| Other OS findings | Kerberos, glibc, dpkg, Python 3.11, ncurses, systemd/udev, etc. | Minimal runtime and upgraded base; inspect all remaining findings, including unfixed vulnerabilities. Nonroot/no-new-privileges/read-only filesystem reduce exposure, not severity or gate requirements. |

The local npm lockfile audit returned zero advisories; this is **not** an image vulnerability scan. npm CycloneDX SBOM (37 components) and unsigned source inventory were generated. Image SBOM and before/after comparison stay pending until the new image scan. Trivy scans all severities including unfixed findings, without ignore file, and rejects every HIGH/CRITICAL report; scanner failure or identity mismatch also blocks the gate. CI preserves scan reports even on gate failure. Existing opt-in CI variable is retained, no paid runner activated. Configure required status checks when authorized; no branch policy certified. The supplied inventory identifies potentially exploitable packages but no exploit reachability or production certification is asserted.

## Reproduce on Mac (isolated test fixtures; do not run against live data)
From the verified repository and clean new branch, apply the consolidated patch using git am. Use Node 24 and the existing Python venv.
```sh
npm ci --include=optional
source .venv/bin/activate
python -m pip install -r requirements-dev.txt
export TITAN_PYTHON="$PWD/.venv/bin/python"
npm test
npm run test:ml
npm run registry
python -m playwright install chromium
python scripts/browser-priority-closeout.py
npm run test:browser:passkey
export TITAN_PG_BIN="$(brew --prefix postgresql@17)/bin"
TITAN_PG_TEST_CONFIRM=YES_DISPOSABLE_DATABASE npm run test:postgres:runtime
TITAN_PG_PITR_CONFIRM=YES_DISPOSABLE_PITR npm run test:postgres:pitr
TITAN_PG_FAILOVER_CONFIRM=YES_DISPOSABLE_FAILOVER npm run test:postgres:failover
TITAN_CONTAINER_SCAN=YES sh scripts/test-container.sh
```
For local rollback, use two previously built local tags, never a production volume:
```sh
TITAN_CONTAINER_ROLLBACK_CONFIRM=YES_DISPOSABLE_VOLUME sh scripts/test-container-rollback.sh PRIOR_LOCAL_TAG CANDIDATE_LOCAL_TAG
```
The scan outputs image.cdx.json, trivy-after.json, summary.json and immutable image ID under evidence/priority-closeout/security/image. Do not ignore failing security gates. Preserve old screenshot files unchanged; new screenshots only when test completes.

### Local media
Set TITAN_STREAM_ASR_ENABLE=YES_LOCAL_VOSK, TITAN_STREAM_ASR_MODEL to the same local model name in both processes, TITAN_VOSK_MODEL to an authorized existing model directory; install Vosk in an isolated media environment and start `python -m ml.stream_asr`. Server requires TITAN_STREAM_ASR_URL=http://127.0.0.1:11437. Streaming sends bounded PCM chunks, maintains partials and final text; turn-based mode remains available and explicit. No model download or external calls are initiated by these adapters. Physical microphones, speakers, camera, screen share, interruption, endpoint quality and real local speech latency must be measured separately. The virtual Chromium fixture is not actual device or provider evidence.

For AI generation, preinstall approved torch, diffusers, imageio/ffmpeg and compatible model weights in an isolated environment; set TITAN_MEDIA_ENABLE=YES_LOCAL_MODELS, TITAN_IMAGE_MODEL_DIR / TITAN_VIDEO_MODEL_DIR to absolute authorized paths, TITAN_MEDIA_DEVICE=cpu/mps/cuda. Local manager step-up, confirmation, zero provider cost, limits, preview and encrypted artifact lifecycle are enforced. Do not confuse authorization tests with successful inference/generation. No auto-download. No remote GPU job is launched: permits are separate, digest-bound, cost-bounded and single-use, require separate approval, and are quarantined on restore. A production dispatch worker and independent cost verification are not certified.
```sh
PYTORCH_ENABLE_MPS_FALLBACK=0 python -m ml.hardware_probe
npm run train:gpu -- --help
```

### Security incident procedures
Manager step-up required. Use authenticated existing API client: GET /api/v5/security-incidents; POST /api/v5/security-incidents/open with userId, category (account_compromise), confirm true; POST /contain with incident id, confirm true; POST /verify with same id and confirmation. This is a consequential account-disable operation: do not use against production as a drill. Verify affected sessions revoked, queued work canceled and audit valid. Investigate already dispatched external calls, rotate affected secrets through existing workflow and involve designated operator for recovery. Preserve logs, do not auto-reenable account. Dedicated API, no new incident management UI validated. Penetration evidence requires separate independent assessor.

## Infrastructure and recovery
AWS candidate is deliberately private ECS Fargate instead of EKS to minimize control-plane work; existing Kubernetes manifests preserved. See infra/aws. Terraform is modular and not provisioned; it configures dual-AZ isolated network, internal HTTPS ALB, RDS encryption/PITR, private endpoints, immutable ECR, scoped task execution, CloudWatch and controlled rollback. Single active tenant/task maximum prevents unsupported multi-replica claims. RDS data role/schema migration requires existing TITAN tools, matching secret and certificate, scoped RLS validation. TLS ends at internal ALB; task ingress is scoped to ALB, database TLS remains enforced. No production HA, PITR, failover application routing or cloud certification. The improved disposable PostgreSQL fence drill measures controlled SQL fence-to-write duration, not end-to-end service RTO. Real production leader fencing needs orchestration and independent test.

Run local Terraform syntax/dependency validation (provider download only; no AWS API mutation):
```sh
terraform -chdir=infra/aws fmt -recursive
terraform -chdir=infra/aws init -backend=false
terraform -chdir=infra/aws validate
```
Never run terraform apply without explicit authorization, even with service disabled (RDS, endpoints, networking can cost money). Terraform and real AWS deployment remain unvalidated in this environment.

## Official references used for design
- Docker multi-stage builds: https://docs.docker.com/build/building/multi-stage/
- Debian SQLite tracker: https://security-tracker.debian.org/tracker/source-package/sqlite3
- Debian zlib tracker: https://security-tracker.debian.org/tracker/source-package/zlib
- Trivy image scan: https://trivy.dev/latest/docs/target/container_image/
- AWS ECS deployment circuit breaker: https://docs.aws.amazon.com/AmazonECS/latest/developerguide/deployment-circuit-breaker.html
- Amazon RDS automated backups: https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_WorkingWithAutomatedBackups.html
- PostgreSQL failover: https://www.postgresql.org/docs/current/warm-standby-failover.html
- MDN media device constraints: https://developer.mozilla.org/en-US/docs/Web/API/MediaTrackConstraints
