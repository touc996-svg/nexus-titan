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
