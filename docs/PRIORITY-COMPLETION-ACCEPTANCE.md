# Priority 350 — consolidated engineering increment

Baseline: `v5-priority-350`, exact commit `08c60b89512a669aa5fc2cfd7e69fba4847107ff` from the supplied validated Git bundle. This increment preserves existing source history, 1,000 distinct specification IDs, the 350/650 partition, and previous Mac evidence. No production service or persistent customer database was modified. No paid service was used.

## Acceptance ledger

| Measure | Baseline (Mac report) | This increment |
|---|---:|---:|
| Priority specifications | 350 | 350 |
| Backlog specifications | 650 | 650 |
| Priority specifications with local evidence | 242 | 290 |
| Priority specifications without linked evidence | 108 | 60 |
| Independently release-accepted priority specifications | 0 | 0 |
| Node regression tests included | 237 | 285 |
| Python ML regression tests included | 12 | 12 |

48 additional specification IDs are linked to individual passing assertions and JSON receipts; several are newly implemented operations, others are stronger acceptance tests for existing functionality. They are **not** 48 independent production certifications. See `evidence/priority-completion/capability-receipts.json` for test, source, observed result, scope and limitations; `priority-audit.json` enumerates each of the 60 remaining IDs. No historical acceptance has been promoted or removed.

## Working increment

- Model engineering: deterministic initial weights and shuffle, momentum and finite checks, actual validation checkpoint selection, training RSS sampling, model comparison on matching dataset and task, API parameter counts, actual bounded serving probe, manifest/artifact digest export, local NumPy CPU probe and GPU runtime detection. NumPy gradient clipping and epoch LR schedule are applied during actual training; exact checkpoint resume is tested. The analogous GPU path is untested on GPU.
- Agents: persisted per-run output-token reservations, absolute bounded deadline handling and late-output denial; tests for cancellation fencing, parallel local scheduling, failure propagation and agent plan revisions. These do not establish distributed queue correctness or provider billing controls.
- MCP/A2A: bounded JSON and streamable SSE, strict fixed version negotiation and supported scalar object schemas, approved read-only discovery, digest audit receipts, bearer-authenticated loopback A2A message and task status, tenant-bound peer, durable reservation/replay detection and fail-closed uncertain delivery. The test peer is an isolated local contract fixture, not an independent provider. No claim of full protocol compliance, remote-side cancellation, or distributed exactly-once.
- Security and governance: locally executable redacted secret pattern scan, lockfile SHA-512 declarations and byte integrity fixture, public X.509 expiry inspection, TOTP replay/expiry, review and job status, authorization matrix and escalation/adversarial tenant cases. WER measures supplied reference versus supplied observed transcript; this is not a physical speech or independent ASR accuracy evaluation.
- Recovery: disposable SQLite backup, restore digest denial, post-snapshot record exclusion, actual authenticated HTTP model inference and audit after restore, measured restore-to-service time. This is not a production RPO/RTO or PostgreSQL failover result.
- Interfaces: new comparison, compute, serving memory, provenance, MCP discovery/A2A task status, certificate, secret scan and transcript evaluation actions in existing centers. Browser scripts are included; the new UI is **not yet Chromium accepted in this environment**.

## API and operations

Existing authentication and route protections are unchanged. New endpoints use the existing session and role guards. JSON request bodies use existing input bounds, and confirmation is required for sensitive checks.

| Endpoint | Method | Authorized role and input |
|---|---|---|
| /api/v5/experiment-compare | POST | Manager/engineer; left, right model IDs |
| /api/v5/provenance?id=... | GET | Manager/engineer; model ID |
| /api/v5/compute-profile | GET | Manager; local runtime probe |
| /api/v5/serving-memory | POST | Manager/engineer; id, inputs (1–8), confirm=true |
| /api/v5/secret-scan | POST | Manager; text, confirm=true; synthetic/authorized source only |
| /api/v5/certificate-expiry | POST | Manager; public pem, warningDays, confirm=true |
| /api/v5/speech-wer | POST | Manager/engineer; reference, hypothesis, confirm=true |
| /api/integrations/mcp/discover | POST | Manager; confirm=true, configured peer |
| /api/integrations/mcp | POST | Manager; tool, args, confirm=true, configured peer |
| /api/integrations/a2a | POST | Manager; text, confirm=true, stable UUID requestId |
| /api/integrations/a2a/exchanges | GET | Manager; own exchange metadata |
| /api/integrations/a2a/status | POST | Manager; id (receipt UUID), confirm=true |

MCP/A2A use the existing loopback-only URL allowlist. Set `TITAN_INTEGRATION_TENANT` explicitly to the authorized tenant for PostgreSQL and multi-tenant SQLite, and configure the existing `TITAN_MCP_PEER_URL`, `TITAN_MCP_READ_TOOLS`, `TITAN_A2A_PEER_URL`; if required, inject `TITAN_A2A_PEER_TOKEN` through deployment secret management. Do not print credentials. Multi-tenant requests without a pin are denied. The integration peer is not a tenant-aware external service. An uncertain A2A reservation must not be automatically retried; investigate the peer's actual delivery before any deliberate new request. Existing encrypted enterprise records store reservations; no destructive migration is needed. Restoring an old backup cannot certify external exactly-once delivery.

Optional advanced model configuration keys: `training.gradientClipNorm` and `training.lrDecay`. Existing default behavior is unchanged. Unsupported optimization paths reject these settings rather than pretending to apply them.

Protocol engineering references: [MCP 2025-03-26 transport](https://modelcontextprotocol.io/specification/2025-03-26/basic/transports), [A2A specification](https://a2a-protocol.org/latest/specification/). The code is intentionally a bounded local subset, not a replacement for a compliant SDK.

## Validation and blockers

- Baseline independently rerun here: 236/237 Node pass; the existing WebAuthn test failed because the locked optional dependency `@levischuck/tiny-cbor` was not installed in this environment. The user's prior Mac report was 237/237 Node and 12/12 Python. No existing test was skipped, removed or weakened.
- After change: 284/285 Node passed including all 48 new assertions; the same dependency failure remains. 12/12 Python ML passed. Thus 296/297 combined locally, not 297/297.
- Registry accepts exact 1,000 IDs and 350/650 partition. Local pattern scan reported no matches in scanned source subset; no live advisory query or independent audit is claimed.
- Browser attempt found an installed wrapper but no Chromium executable. Existing Mac screenshots are preserved; no new screenshots or browser acceptance results are fabricated.
- PostgreSQL runtime attempt blocked by unavailable optional `pg` driver and local PostgreSQL binaries. The prior Mac PostgreSQL evidence remains historical. New encrypted enterprise record paths need real Mac PostgreSQL validation.
- No independent peer, microphone/camera or GPU hardware acceptance was performed. No cloud deployment, live vulnerability scan, commercial availability or production acceptance is claimed.
- CI additions remain opt-in under existing `TITAN_CI_ENABLED`; CI has not been executed here.

## Reproduce on the verified Mac baseline

Apply the consolidated patch only from the exact commit in a clean working tree. Use the existing isolated development/test environment, never a production database.

```bash
git status --short
git log -1 --oneline
git switch -c v5-priority-completion
git apply --check ~/Downloads/nexus-titan-v5-priority-350-completion.patch
git am ~/Downloads/nexus-titan-v5-priority-350-completion.patch
npm ci --include=optional
source .venv/bin/activate
python -m pip install -r requirements-dev.txt
export TITAN_PYTHON="$PWD/.venv/bin/python"
npm test
npm run test:ml
npm run registry
npm run security:priority
npm run test:browser:priority
npm run test:browser:completion
export TITAN_PG_BIN="$(brew --prefix postgresql@17)/bin"
TITAN_PG_TEST_CONFIRM=YES_DISPOSABLE_DATABASE npm run test:postgres:runtime
TITAN_SYNTHETIC_DRILL_CONFIRM=YES_DISPOSABLE_SQLITE npm run drill:priority
```

For browser validation, install the locked development requirements and Playwright Chromium if not already present. If existing Playwright Chromium is missing, use `python -m playwright install chromium` before testing. Do not bypass browser security, MFA or database isolation. Startup continues to use the existing Mac operational service configuration; no migration or production restart is required by this patch. Prior Mac configuration and database must not be overwritten.

## Release decision

This is a consolidated engineering increment, not a completed 350-capability release. The current 60 unlinked specifications and all applicable independent acceptance gates remain open. Original 650 backlog entries are not disabled and remain discoverable. Exact scope, evidence and remaining IDs are in the preserved registry and new audit.
