# V4.5 consolidation (0.3.0-alpha.6)

Original AutoML models now use the governed model and agent lifecycle. Added authenticated Cloud & DevOps measurement and portable model export. See [V4.5 consolidation](docs/V4.5-CONSOLIDATION.md) for actual test scope and open gates; this is not release acceptance.

# NEXUS TITAN — V3 Alpha 3 (Batch 03)

Current increment: [Native local multimodal integration, Mac validation and PostgreSQL staging](docs/V3-batch03.md), [API supplement](docs/API-v3-batch03.md), [individual capability audit](evidence/v3-batch03/capability-audit.json). Schema 5 retained. Full release acceptance remains pending.

# NEXUS TITAN — V3 Alpha 2 (Batch 02)

Current increment: [Batch 02 implementation, validation and blockers](docs/V3-batch02.md), [API supplement](docs/API-v3-batch02.md), [individual capability audit](evidence/v3-batch02/capability-audit.json). Schema 5; full release acceptance remains pending. Historical instructions retained below.

# NEXUS TITAN — V2 enterprise engineering increment (0.2.0)

Built directly from the original V1 archive/Git bundle, preserving its full history, artifacts and six tests. **Neither V1 nor V2 cumulative release acceptance has been achieved.** This package contains functional local model engineering, CPU inference, local protocol adapters, scoped operational metrics, persistent agents and a new spatial/temporal interface. See docs/V2-implementation.md for scope and blockers; docs/API-v2.md for routes and docs/acceptance-v2.md for test evidence.

## Quick reproducible run (V2)

Node.js 24 and Python 3.12 with NumPy 2.3.5 tested. On your Mac or other compatible machine, create a Python virtual environment and install requirements. No external AI provider or compute needed.

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
export TITAN_PYTHON="$PWD/.venv/bin/python"
npm test
OPENBLAS_NUM_THREADS=1 npm run test:ml
npm run registry
npm run demo:v2
OPENBLAS_NUM_THREADS=1 npm run audit:unseen
OPENBLAS_NUM_THREADS=1 npm run demo:adapt
node scripts/infer-offline.mjs evidence/v2/transformer-trained-model.json '{"prompt":"a x a","maxNewTokens":12}' quantized
```

For the UI, follow the V1 bootstrap commands below with the V2 source and environment. A Python dependency is required by advanced training. Run `TITAN_INLINE_WORKER=1 npm start`, then open http://127.0.0.1:8080. Use a disposable synthetic tenant for Showcase. Load MLP/CNN/Transformer, queue training, inspect actual checkpoints, review, publish, infer, and create a mission. Protocol peers are optional local administrator-configured fixtures. Browser test: `pip install -r requirements-dev.txt`, install Playwright Chromium if permitted (`python -m playwright install chromium`), then `npm run test:browser`. No browser executable was present in the delivered environment; this suite is supplied for retesting, not certified.

## Historical V1 documentation (retained; V2 additions supersede its feature-limit descriptions)

# NEXUS TITAN — Engineering Foundation increment 0.1.0

Independent source, data store, configuration and runnable service. **This is not TITAN V1 release acceptance.** No ΩMEGA repository, database or deployed service is required or modified. The dense classifier adapts the bounded CPU implementation prepared during the preceding work; it does not use an external LLM.

## Reproduce locally

Requirements: Node 24 (tested 24.24.0), Bash for examples. Zero external runtime npm dependencies. No paid compute or external provider required.

```sh
npm test
npm run registry
npm run demo
node scripts/infer-offline.mjs evidence/trained-synthetic-model.json '[1,0.1]' quantized
```

The demo actually starts an HTTP server and a separate durable worker against an isolated temporary database, creates a temporary tenant, trains a model, reviews and publishes it, serves inference, executes three worker agents, approves an internal review task and writes observed artifacts to `evidence/`. Credentials are generated in memory and never printed.

## Interactive local application

Set a strong password privately, keep the random encryption key safe (loss of key means loss of encrypted content), and reuse the same key for subsequent restarts. Do not place it in source control.

```sh
export TITAN_KEY="$(node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))')"
export TITAN_DB="$PWD/data/titan.sqlite"
export TITAN_TENANT=my-company TITAN_USERNAME=manager
read -rs -p 'TITAN password (14+ characters): ' TITAN_PASSWORD; echo
export TITAN_PASSWORD
npm run bootstrap
unset TITAN_PASSWORD
TITAN_INLINE_WORKER=1 npm start
```

Open http://127.0.0.1:8080. Sign in; use Engineering Mode → load synthetic dataset → queue training → Refresh until draft → Review → Publish → Run inference → Queue agent mission. Enterprise Mode shows durable execution, review tasks and audit. For separately controlled worker deployment, omit `TITAN_INLINE_WORKER=1` and run `npm run worker` with the same database/key in another terminal. Stop gracefully before backup.

## Release policy

`docs/capabilities.json` has exactly 1,000 unique specification IDs (300 V1, 200 V2 additions, 500 V3 additions). The distribution is checked automatically. Locally tested specifications have evidence pointers; all other entries are specifications, not implemented or validated claims. A specification inventory is not a substitute for detailed acceptance design and independent acceptance. The supplied final consolidated directive takes precedence over the previous ΩMEGA architecture; the separate prior Genesis X master document was not available, so exact reconciliation with any unseen requirements remains pending.

## Scope and constraints

- Original from-scratch trainable, configurable dense binary classifiers using standard neural-network building blocks, with BCE, SGD or momentum, seeded training, learning-rate trials, early stopping, validation checkpoint selection, held-out evaluation and an int8 weight derivative. Not novel frontier architectures. Dataset rights and label independence rely on caller attestation; no real customer data used.
- CPU-only; portable JSON and offline inference. No GPU, paid compute, external AI, network connector, MCP/A2A, voice, camera, federated privacy, commercial payment, or cloud activation is implemented in this increment.
- Three deterministic specialized execution agents are orchestrated through persistent ordered steps. They are not autonomous LLM agents. Verification is deterministic replay, not independent scientific validation. Enterprise action is an internal human-reviewed task only.
- Authenticated AES-GCM encrypted sensitive artifact payloads, key sentinel, salted scrypt passwords, revocable one-hour bearer tokens, explicit role/tenant checks, bounded JSON and audit events. SQLite has no PostgreSQL RLS, metadata is not encrypted, and no administrative MFA/passkeys, encryption rotation, distributed rate limiting, external pentest, or high-availability guarantee is implemented. Do not expose the development deployment to the public internet or production data. A production release must supply those gates.
- UI assets served and tested for basic HTTP and headers; Chromium executable was unavailable, so no visual browser acceptance, camera/mic or responsive device verification is claimed.
- No cloud deployment or paid resource was activated. Main service defaults to loopback, Dockerfile supports isolated container testing with persistent volume, but container runtime was unavailable here. Render remains a target only after security and persistence review.

## V2.1 engineering increment
See [V2.1 release status and limitations](docs/V2.1-RELEASE-STATUS.md), [dataset attribution](docs/IRIS-DATASET.md), and the fresh execution evidence in `evidence/v21/`. This is not V2 completion or production-ready certification; V3 remains frozen.

## V3 engineering batch 01 (0.3.0-alpha.1)
The user-supplied Mac validation patch is applied. See [V3 batch status](docs/V3-BATCH-01-STATUS.md) for the 30 new research operations, localized gateway, password reset, backup, evidence and open release gates. This is not a complete V3 release.

## V3 Batch 04

See [Batch 04 implementation and evidence](docs/V3-batch04.md). Bounded verification and task-order proposals; no complete-release claim.

## Batch 05 — V1/V2 backlog only

See [implemented operations, test evidence and limits](docs/V3-batch05.md).
