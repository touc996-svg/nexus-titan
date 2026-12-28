# Priority 350 — consolidated continuation

Exact input Git bundle commit: `db7fbc1fd9ec6319b3273cedc0cff1c4b950dde7`, branch `v5-priority-completion`. All prior tracked files and history retained, including Mac screenshots and the user-reported 297/297 baseline, PostgreSQL RLS and Chromium results. No production database or paid service was touched.

## Measured acceptance

30 additional distinct priority IDs have passing individual local assertions. The registry now records 320/350 priority specifications with local evidence (91.43%), 30 remaining, 650 backlog and all 1,000 IDs preserved. Independent release-accepted count remains zero. See `evidence/priority-final/capability-receipts.json` and `priority-audit.json` (exact remaining IDs).

- Targeted actual tests: 42/42 including 30 new mapped IDs, one restore quarantine test, and 11 preserved local intelligence tests.
- Full Node regression: 315/316, with one pre-existing environmental WebAuthn import blocker (`@levischuck/tiny-cbor` missing here). 12/12 Python ML. Combined 327/328 here; expected 328 tests on Mac, not claimed passed before Mac execution. No skipping or weakening.
- Registry: 1,000 IDs, same 350/650 partition. Local tracked source scanner: 146 files, zero included-pattern findings, zero missing declared SRI. Not a live vulnerability scan.
- This source's new browser and PostgreSQL validation are blocked in this environment by the missing Chromium binary and optional pg driver. Previous Mac evidence is preserved; not new acceptance. See logs.
- Full test default is sequential to avoid CPU contention and the Mac inference timeout previously observed; no timeout or assertions weakened. `npm run test:acceptance` additionally aggregates Node, Python and registry exit codes; not yet separately acceptance-mapped.

## Implemented workflow details

- Worker: real process startup and persisted heartbeat, drain current operation on SIGTERM without claiming the next, controlled kill and recovery, bounded supervisor restart, multifault chaos drill in disposable SQLite; V8 heap ceiling tested through actual isolated OOM. No native or cluster resource guarantee.
- Budgeted CPU training: actual dense model estimate, configurable workload and active job caps, stable idempotent queue admission, no external provider cost, deny remote GPU. Existing normal queue path retained. No paid GPU support or total-cost forecast.
- Agents: typed feasibility scenario decomposition into actual research nodes and synthesis, separate manager delegation decision executes as requester, explicit owner-only private memory, expiry blocks future reads. Existing encrypted historical output is not retroactively deleted.
- Media: actual HTTP contract fixture (not independent provider or physical hardware), current frame receipts, measured decode/provider timing and phases, final transcript receipt, actor-bound metadata and explicit deletion. No raw frame/audio, prompt or response persisted in metadata records. Peer retention not certified. Actual generated report PNG from measured model metrics, authenticated digest verification and expiry/deletion; **deterministic report, not AI image/video generation**; no secure disk wipe or backup erasure.
- Security: independently trusted private loopback HTTPS with real TLS handshake, hostname/untrusted certificate rejection, mode guard for key, actual injected environment secret tested without logging values. No public TLS or production vault certification.
- MCP mutations: disabled by default, separate opt-in local allowlisted mutating tool, exact arguments persisted, distinct approving manager and fresh session step-up required; requester and peer config rechecked before dispatch. No automatic retry on uncertain result. Restore quarantines pending approvals/dispatching requests. Read-only MCP path remains separate. External commercial side effects and full protocol conformance not certified.
- Source evidence: actual repository/history, initial blank SQLite schema, deterministic CPU repro, tracked evidence digests, integrity verification, known-file unit runner. Evidence inventory is unsigned and should be exported outside the tracked evidence directory to avoid self-reference.
- Frontend: new budgeted work, delegation, verified media artifact, trace and mutation approval controls. Browser script checks navigation, downloads and 3 sizes, but runtime browser acceptance must be performed on Mac.

## New APIs

All existing session, tenant and role checks remain; no destructive migration. Encrypted enterprise records hold new data.

- POST /api/v5/compute-estimate, /api/v5/compute-queue
- POST /api/agents/decompose; GET/POST /api/agents/delegations; GET /api/agents/delegations/detail?id=...; POST /api/agents/delegations/decide
- GET /api/live/trace?id=...; POST /api/live/trace/delete
- POST /api/v5/generated-report/create; GET /api/v5/generated-report?id=...; POST /api/v5/generated-report/delete
- GET/POST /api/integrations/mutations; POST /api/integrations/mutations/decide

Private TLS opt-in: `TITAN_PRIVATE_TLS=YES_LOCAL_TLS`, `TITAN_HOST=127.0.0.1`, `TITAN_TLS_CERT_FILE`, `TITAN_TLS_KEY_FILE` (mode 0600, non-symlink, matching certificate with IP SAN 127.0.0.1). Use explicitly trusted development certificate; never disable certificate verification. Default existing HTTP pilot unchanged.

Local MCP mutation opt-in: `TITAN_MCP_MUTATIONS_ENABLE=YES_LOCAL_APPROVED` and `TITAN_MCP_MUTATION_TOOLS` separate from `TITAN_MCP_READ_TOOLS`. Explicit tenant pin remains mandatory for multi-tenant SQLite and PostgreSQL; no remote peer, paid service or production operation enabled by this patch. Approved mutation must not be automatically retried if uncertain.

## Mac reproduction

Start from clean verified branch and commit; preserve any unrelated screenshot changes without overwriting them. Apply the patch, then install locked optional dependencies and run:

```bash
npm ci --include=optional
source .venv/bin/activate
export TITAN_PYTHON="$PWD/.venv/bin/python"
npm test
npm run test:ml
npm run registry
npm run security:priority
npm run test:browser:priority-final
export TITAN_PG_BIN="$(brew --prefix postgresql@17)/bin"
TITAN_PG_TEST_CONFIRM=YES_DISPOSABLE_DATABASE npm run test:postgres:runtime
npm run reproduce:dense
npm run evidence:inventory -- export > /tmp/titan-evidence-inventory.json
```

No independent production release claim. The exact 30 remaining IDs cover physical browser/media acceptance, true AI generation, passkey and RLS revalidation, Docker, cloud/GPU, independent security and failover. Some have prior Mac-reported results or existing implementation but no newly verified individual evidence. They remain unpromoted.
