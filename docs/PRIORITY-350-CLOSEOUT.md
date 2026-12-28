# Priority 350 engineering consolidation — measured acceptance
Baseline: f0f4d6227614779a5d9d0d5f925d5b352de924cc. Existing history and 320 links preserved. All 1,000 IDs and exact 350/650 selection unchanged. New local links: 27. Total 347/350 (99.14%), including two user-reported Mac container receipts. Three priorities remain without adequate functional local evidence; the image security gate failed. Independent production acceptance: 0. This is not a completed 350/350 or production release.

Actual rerun results are under evidence/priority-closeout/final-validation. Original 337 passing tests preserved; full rerun 327 Node + 12 ML = 339 passing, zero failed, zero skipped. Real Chromium 158 headless shell succeeded at desktop/tablet/mobile with generated canvas/WebAudio tracks and real CDP browser permission changes. The native WebRTC device run failed (Not supported); no physical device validation. Actual PostgreSQL 17.12 RLS and streaming replica/fenced promotion passed with private loopback SCRAM direct SQL (Unix socket creation is unavailable in executor; application guard unchanged). Original Mac evidence retained. Local eSpeak waveform playback and interruption, original synthetic shape media and narrow learned speech command model passed. Independent penetration assessment, actual physical devices, general model accuracy, production PITR and AWS acceptance remain separate. The initial executor lacked Docker; the subsequent operator Mac build and scan are recorded below.

## Individual closeout matrix

| Capability | Operation | Evidence status | Limitation |
|---|---|---|---|
| TITAN-0100 | Agent mission status UI | Local evidence | Real Chromium mission filter/open, completed persisted job, 3 steps and downloaded receipt. |
| TITAN-0136 | Microphone permission control | Local evidence | Real Chromium permission API denied/granted and unavailable state; generated WebAudio track positive fixture. Physical device not tested. |
| TITAN-0137 | Camera permission control | Local evidence | Real Chromium permission API denied/granted and unavailable state; generated canvas track positive fixture. Physical device not tested. |
| TITAN-0138 | Audio stream start | Local evidence | Actual browser WebAudio MediaStreamTrack started; generated-track fixture, not physical microphone. |
| TITAN-0139 | Audio stream stop | Local evidence | Actual browser WebAudio MediaStreamTrack ended; generated-track fixture, not physical microphone. |
| TITAN-0141 | Speech endpoint detection | Local evidence | Generated PCM endpoint, initial silence, duration cap and invalid samples. No physical microphone accuracy. |
| TITAN-0142 | Streaming speech recognition | Local evidence | Real narrow three-command learned acoustic recognizer, 9 training examples, 3/3 held-out synthesized speeds, 7 nonempty partials and silence rejected through real HTTP chunks. No human microphone or general Vosk accuracy. |
| TITAN-0145 | Speech synthesis playback | Local evidence | Actual offline eSpeak NG waveform decoded and played by Chromium; physical speaker not auditioned. |
| TITAN-0146 | Playback interruption | Local evidence | Actual playing Chromium audio paused, interrupt control disabled; no physical speaker claim. |
| TITAN-0147 | Echo cancellation configuration | Local evidence | Actual browser UI forwards echo cancellation true/false to generated-track fixture; physical echo suppression not tested. |
| TITAN-0148 | Voice session turn memory | Local evidence | Actual browser second text request carries bounded prior visual context; controlled local provider response, not natural conversation quality. |
| TITAN-0150 | Voice session recovery | Local evidence | Actual browser reset retains completed turns and requires fresh consent; generated-track fixture. |
| TITAN-0152 | Camera frame capture | Local evidence | Actual generated canvas video track current frame captured and sent by Chromium; physical camera/screen sharing not accepted. |
| TITAN-0162 | Image generation authorization | Local evidence | Real 128-example trained original conditional latent image model, decoded PNG, seed variation, step-up/consent, tenant denial and deletion. Synthetic circle/square only, Diffusers unverified. |
| TITAN-0164 | Video generation authorization | Local evidence | Real 128-example trained original conditional latent video model, decoded 8-frame MP4, seed variation, step-up/consent, tenant denial and deletion. Synthetic circle/square only, Diffusers unverified. |
| TITAN-0198 | Passkey enrollment | Local evidence | Existing actual software ES256 enrollment and signed authentication rerun; challenge replay, bad origin and revocation denied. No physical passkey or browser rerun. |
| TITAN-0203 | Database row-level security | Local evidence | Actual PostgreSQL 17.12 RLS original SQL plus separate SCRAM tenant connections, cross-tenant reads/writes and spoof denied. Unix-socket app guard preserved; current runtime via direct SQL only. |
| TITAN-0252 | Container build definition | Local evidence | Operator Mac build and HTTP 200; image scan failed. |
| TITAN-0253 | Container nonroot user | Local evidence | Operator Mac UID 1000, root write denied, data write allowed; image scan failed. |
| TITAN-0254 | Persistent volume configuration | Open | Docker volume rollback persistence not executed. |
| TITAN-0256 | Runtime secret configuration | Open | Actual container and AWS runtime secret transport not validated. |
| TITAN-0259 | Regression test runner | Local evidence | Actual three subprocess stages and deliberate failed stage; full project suites separately passed. |
| TITAN-0268 | Remote GPU authorization | Local evidence | Actual one-shot encrypted permit, cost ceiling, different approver, denial and restore quarantine. No remote dispatch, GPU training or measured costs. |
| TITAN-0274 | Deployment rollback verification | Open | Real local Docker image rollback unexecuted; ECS rollback unvalidated. |
| TITAN-0371 | GPU capability negotiation | Local evidence | User-supplied Mac MPS training: 40 epochs, 6.171 s, 100% holdout; all four digests match tracked dataset/config and artifact, CPU replay 30/30, tampered artifact and unsupported GPU device denied. Not independent GPU attestation or CUDA acceptance. |
| TITAN-0781 | Dependency vulnerability inventory | Local evidence | Actual before/after Mac Trivy reports reconciled, 119 to 78 blocking findings; fail-closed gate tested. Remediation incomplete. |
| TITAN-0789 | Security incident playbook | Local evidence | Actual HTTP containment revokes session, disables account, cancels queued job and verifies audit; tenant and role denial; isolated SQLite only. |
| TITAN-0790 | Penetration test evidence | Local evidence | Nine actual isolated HTTP adversarial assertions matched expected results; self-assessment only, independent penetration assessment remains mandatory. |
| TITAN-0833 | Database failover rehearsal | Local evidence | Actual PostgreSQL 17.12 streaming replica, cold consistent copy, committed record replicated, fenced promotion, new SQL tenant connection and write; observed 229ms SQL fence-to-write; not production HA, PITR or application reconnection. |
| TITAN-0834 | Split brain prevention check | Local evidence | Actual PostgreSQL 17.12 running primary fence rejected, stopped primary fenced and old primary unreachable after promotion; local process/socket checks, no distributed fencing. |

## DevSecOps remediation
The supplied Trivy 0.77.0 report identifies 117 HIGH and 2 CRITICAL findings on the baseline Debian 12.15 image. These are findings, not distinct exploited CVEs. A normalized before inventory with source SHA-256 and per-finding identifiers/versions/advisories is in evidence/priority-closeout/security. The original supplied report remains authoritative. The candidate uses Debian trixie slim as runtime, patches packages during build, enforces minimum SQLite package lineage, separates Node/Python builders, excludes global npm (tar, promzard), removes pip/setuptools/wheel from the runtime venv, uses root-owned source and nonroot UID/GID 1000. Preserves ML and PostgreSQL driver imports. The subsequent operator-reported candidate image build and actual supplied scan now allow a before/after comparison; independent release acceptance remains open.

| Reported component | Before | Candidate correction / residual risk |
|---|---|---|
| tar | 7.5.22; 22 HIGH | Global npm and bundled tar excluded rather than adding unused runtime dependencies. Scanner-reported fixes include 8.0.2; builder separately still needs patch review, no verified after scan. Archive parsing is an input-dependent risk. |
| promzard | 3.0.1; 1 HIGH; no fix given | Exclude npm's global package tree; do not invoke npm in production. |
| setuptools | 66.1.1; 2 HIGH | Remove from runtime venv after installing wheels; report identifies 70.0.0 and 78.1.1. Python runtime imports verified at build time, not yet executed here. Risk concerns package processing/build paths. |
| SQLite | 3.40.1-2+deb12u2; 1 CRITICAL, 7 HIGH | Switch to trixie; enforce at least 3.46.1-7+deb13u2 for system library. Node bundled SQLite is a separate component, requires new scan and actual runtime validation. DB input and file parsing remain relevant. |
| zlib | 1:1.2.13.dfsg-1+deb12u1; 1 CRITICAL | Newer Debian distribution and apt upgrades; verify actual installed version and app-bundled copies. No fixed version was listed in supplied report. |
| Other OS findings | Kerberos, glibc, dpkg, Python 3.11, ncurses, systemd/udev, etc. | Minimal runtime and upgraded base; inspect all remaining findings, including unfixed vulnerabilities. Nonroot/no-new-privileges/read-only filesystem reduce exposure, not severity or gate requirements. |

The local npm lockfile audit returned zero advisories; this is **not** an image vulnerability scan. npm CycloneDX SBOM (37 components) and unsigned source inventory were generated. The operator has since executed the candidate scan and generated an image SBOM; the actual report comparison is below. Trivy scans all severities including unfixed findings, without ignore file, and rejects every HIGH/CRITICAL report; scanner failure or identity mismatch also blocks the gate. CI preserves scan reports even on gate failure. Existing opt-in CI variable is retained, no paid runner activated. Configure required status checks when authorized; no branch policy certified. The supplied inventory identifies potentially exploitable packages but no exploit reachability or production certification is asserted.

## Reproduce on Mac (isolated test fixtures; do not run against live data)
From the verified repository and clean new branch, apply the consolidated patch using git am. Use Node 24 and the existing Python venv.
```sh
brew install ffmpeg  # if not already installed; local video acceptance uses it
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

## Additional final validation (actual local receipts)
- Browser: `evidence/priority-closeout/final-validation/browser.txt` and three real screenshots; native virtual-device test remains preferred on Mac. The headless fallback is explicitly test-only and creates actual generated MediaStreamTracks; no fake provider activity presented as hardware.
- PostgreSQL: `TITAN_PG_CLOSEOUT_CONFIRM=YES_DISPOSABLE_CLOSEOUT TITAN_PG_BIN="$(brew --prefix postgresql@17)/bin" node scripts/test-postgres-closeout.mjs` uses private disposable Unix sockets on Mac. Optional `TITAN_PG_CLOSEOUT_TCP=YES_PRIVATE_LOOPBACK_FIXTURE` uses direct SCRAM SQL only when Unix socket unavailable; never changes app connection security. Existing PITR and full app runtime scripts retained.
- Optional offline eSpeak NG WASM: install the separately licensed package outside TITAN (GPL-3.0-or-later, not bundled), e.g. `mkdir -p /tmp/titan-espeak && npm install --prefix /tmp/titan-espeak --ignore-scripts espeak-ng@1.0.2`. Set `TITAN_TTS_ENABLE=YES_LOCAL_ESPEAK` and `TITAN_TTS_ESPEAK_ENTRY=/tmp/titan-espeak/node_modules/espeak-ng/dist/espeak-ng.js`. Browser uses native local voice first, optional eSpeak when none matches. No paid API. The browser test accepts this path to verify actual local playback and interruption.
- Actual learned command recognition: `TITAN_TTS_ESPEAK_ENTRY=/tmp/titan-espeak/node_modules/espeak-ng/dist/espeak-ng.js node scripts/test-command-asr.mjs`; original acoustic templates trained on nine synthetic speech examples, three independent synthesis-speed holdouts. Not a general-purpose ASR. Existing Vosk mode unchanged; optional `YES_LOCAL_COMMAND_ASR` mode is explicitly distinct, not a claim of Vosk quality.
- Original media: `python -m ml.synthetic_media train NEW_MODEL_DIRECTORY`; configure `TITAN_MEDIA_ENGINE=synthetic-gaussian`, `TITAN_MEDIA_ENABLE=YES_LOCAL_MODELS`, `TITAN_MEDIA_DEVICE=cpu` and the existing model directories. Accepts exactly circle or square, trained Gaussian latent model; not photorealistic generation. Diffusers default remains unchanged. FFmpeg is required for video encoding and decoding. Actual two authorized workflows exercised in the new media test.
- Local authorized adversarial assessment produced nine positive/negative outcomes; independent penetration assessor remains unvalidated.
- At initial executor closeout, five local-evidence gaps were TITAN-0252, 0253, 0254, 0256, 0274. No Docker daemon or Trivy executable available here; the subsequent Mac receipts close 0252 and 0253. On the Mac execute the real image smoke and scan, plus isolated rollback using prior and candidate tags, and validate runtime secret transport. No security gate suppression or production readiness assertion.

### One remaining local Mac acceptance command
Apply this consolidated patch; keep the previous built baseline image available by its local tag (e.g. `nexus-titan-acceptance:f0f4d62`). Run:
```sh
TITAN_FINAL_CONTAINER_CONFIRM=YES_DISPOSABLE_LOCAL_ONLY sh scripts/final-container-acceptance.sh nexus-titan-acceptance:f0f4d62
```
This builds and tests the current candidate, enforces Trivy HIGH/CRITICAL gate, verifies actual nonroot and root write denial, tests fresh disposable volume persistence/rollback, wrong runtime key denial and secret log absence. Only if every stage passes does it attach the five actual receipts and set local evidence count to 350. It does not certify production or independent acceptance. If any step fails, the registry is not promoted. The command was not executable here (exit 127).

## Subsequent Mac container closeout evidence

Operator-reported build and nonroot smoke receipts are preserved in `final-validation/mac-container-build.txt`. The attached actual Trivy report is reconciled in `security/trivy-after-inventory.json` (full raw report retained by operator, source SHA-256 recorded). Candidate image SHA-256: `4c9ec533213efab23817f671a0a71bf9e601616192ca797fde3bb4dc793fd5d5`. Candidate Debian 13.8 arm64: **78 HIGH, 0 CRITICAL** versus previous **117 HIGH, 2 CRITICAL**. These are counts of reported findings, not exploited vulnerabilities. No HIGH/CRITICAL findings reported for the Node or Python package inventories; all 78 remaining HIGH findings are OS packages, 26 distinct CVEs, none with a reported fixed version in this snapshot (not a promise that no fix will become available). This shows progress but **the mandatory release gate remains failed**. The raw SBOM and raw scanner report should stay with the operator. No suppression or change to the scanner, CI policy, or full acceptance script.

If the two specific local images and matching report remain available, the following independent diagnostic exercises the other three functional requirements without building or pulling any image:

```sh
TITAN_FINAL_CONTAINER_CONFIRM=YES_DISPOSABLE_LOCAL_ONLY \
  sh scripts/final-container-functional.sh nexus-titan-acceptance:f0f4d62 nexus-titan-acceptance:1a68cd9
```

The isolated old/candidate/old test checks one freshly created and automatically removed volume, a real trained artifact, prediction, audit, wrong-key startup denial and log confidentiality. The evidence collector checks both image IDs, three chronological phase receipts, unchanged digest and actual scan identity. Only actual matching receipts can add the final three links. This diagnostic does not promote the release or change the original mandatory acceptance path. If the functional checks pass on Mac, the registry can show 350/350 scoped local evidence; the command still returns nonzero when the scan gate fails. If the old image is missing, use a verified prior compatible local image, not a duplicate tag of the candidate. Do not use production data. No external hardware/cloud/independent security acceptance follows from this test. This executor has no Docker runtime and has not executed this three-capability test.

The receipt validator adds one regression test (positive parser fixture, wrong identity, missing phase, digest mismatch, false and duplicate receipt rejection, and unchanged HIGH scan failure). Full executor suite rerun: 328 Node + 12 Python ML = 340 passing, zero failed/skipped. This is a test count, not a capability count.
