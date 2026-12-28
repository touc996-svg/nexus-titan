# TITAN V5 — 350-priority consolidation acceptance

This is a working increment on the existing V5 final consolidation, **not** a replacement platform and **not** a 350-capability production acceptance certificate.

## Scope and evidence

- Original registry: 1,000 unique IDs, original 300 V1 / 200 V2 / 500 V3 release labels intact.
- Active delivery scope: exactly 350; backlog: exactly 650. The scope is a separate partition, not an acceptance status or feature disablement.
- Retained evidence-linked capabilities: 226.
- Newly evidence-linked: 16 (eight added enterprise operations and eight independently exercised dense-model operations).
- Total evidence-linked: 242 / 350; 108 priority items without linked local evidence; 650 backlog.
- Independently release-accepted: zero recorded by the registry. All links are scoped local evidence, not production acceptance. The actual receipts, test names and limitations are in `evidence/priority-350/capability-receipts.json`.

The scope selection preserves every old evidence link, and selects 124 further priority specifications aligned to the original enterprise engineering directive and the portfolio priorities. The other specifications remain discoverable through the capability directory filter and global search.

## Implemented operations

| HTTP path under /api/v5 | Method | Operation |
| --- | --- | --- |
| scope | GET | Exact delivery-scope counts; engineering role |
| batches, batch?id=… | GET | Owner or manager, tenant-isolated encrypted batch status/output |
| batch/create | POST | Confirmed published model and expected digest, bounded input and request-ID idempotency |
| batch/change | POST | Owner/manager cancellation; manager step-up for restore-resume |
| deployment-health?id=… | GET | Actual artifact decryption, integrity and published state; no network health assertion |
| dataset-lineage?id=… | GET | Verified parent versions, no raw data output |
| dataset-snapshot?id=… | GET | Digest receipt for existing immutable dataset version |
| storage | GET | Selected encrypted-column storage measurement, not physical disk |
| capacity | POST | Pending work and worker observation, no scale mutation |
| slo/check | POST | Confirmed stored-measurement SLO evaluation and deduplicated incident |
| incidents | GET | Tenant incident list |
| incident/ack | POST | Confirmed manager acknowledgment, recorded audit |

Batch worker processes one item per tenant per iteration. Prediction metering and cursor update occur in one transaction; unauthorized owner or revoked/pinned model terminates remaining work. PostgreSQL transactions are serialized per tenant by the existing advisory lock; new actual PG execution remains unverified here. A restore pauses pending batches, requiring explicit manager step-up and current authorization before resumption. Existing enterprise record storage is used; no schema change, destructive migration, or production data mutation required. Batch quota is 100 records per tenant, 32 rows per batch, 128 bounded numeric features per row and 32 KB inputs. The queue is local numeric-model inference only, not general external or media inference.

UI: Capability Directory priority/backlog/all filtering and global search; MLOps batch queue, model artifact health, data version lineage and snapshot receipt; Cloud & DevOps capacity and ciphertext storage, SLO incident creation and acknowledgment. No simulated telemetry and no cloud mutation. The previous trained models, registry, screenshots, regression files, authentication, RLS policies and deployment configs are preserved. Added PG and Chromium acceptance exercises use isolated synthetic data. They are **not accepted** unless actually run successfully.

## Validation environment and limits

Local Git replay: previous local V5 commit `c4a321d`, then the supplied V5 final patch replayed as `a60341b`. The supplied patch applied without conflicts. The exact latest Mac HEAD is not available locally; do not reset or overwrite your Mac Git history. This change is an incremental patch for the already-installed V5 final consolidation, not a replacement for it. `git apply --check` must succeed against your own branch before installation.

The user-reported Mac baseline is 219 Node and 12 ML tests passed (231 combined), with original Chromium results already preserved. Local baseline: 218/219 Node. Final local execution: 236/237 Node (all 18 newly added cases pass), 12/12 Python ML, zero skips; 248 combined passes out of 249 attempted. The single baseline failure persists unchanged. Exact stdout/stderr reports are included in the evidence directory. The local replay has an optional WebAuthn dependency missing (`@levischuck/tiny-cbor`); baseline and final full-suite failures must not be counted as pass. No tests skipped or security assertions weakened. The environment lacks Chromium browser executable and the optional PostgreSQL driver/binaries. Existing Mac evidence does not validate these specific new code paths. Python ML tests exercised CPU training, not GPU acceleration.

No cloud services have been provisioned and no paid services enabled. Production TLS/HA, GPU/MPS, remote provider and physical microphone/camera evaluation, external MCP/A2A peers, public deployment and independent security acceptance remain unverified for this increment. No claim of production readiness or 350 complete is made.

## Apply on macOS

From the clean **already-installed V5 final consolidation** branch (do not apply the original final patch twice):

```bash
git status --short
git log -1 --oneline
git switch -c v5-priority-350
git apply --check ~/Downloads/nexus-titan-v5-priority-350.patch
git am ~/Downloads/nexus-titan-v5-priority-350.patch
npm ci --include=optional
source .venv/bin/activate
export TITAN_PYTHON="$PWD/.venv/bin/python"
npm run test:priority
npm test
npm run test:ml
npm run registry
npm run test:browser:final
npm run test:browser:live-direct
npm run test:browser:passkey
npm run test:browser:priority
```

If the browser binary is missing, install Chromium locally via the existing Playwright setup (`python -m playwright install chromium`) or use an installed Chromium with `TITAN_CHROMIUM`. To test the actual isolated PostgreSQL suite on the Mac (never point it at your existing live database):

```bash
export TITAN_PG_BIN="$(brew --prefix postgresql@17)/bin"
TITAN_PG_TEST_CONFIRM=YES_DISPOSABLE_DATABASE npm run test:postgres:runtime
```

Review the results before restarting TITAN with your existing, private PostgreSQL configuration and existing startup procedure. No changes to your encryption keys, database, or launch agents are required. The new acceptance script stores screenshots under `evidence/priority-350/browser` only if actual browser execution succeeds. Commit them after review if desired. No screenshots were fabricated.
