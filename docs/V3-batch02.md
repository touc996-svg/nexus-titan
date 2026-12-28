# V3 Alpha 2 / Batch 02 — engineering increment, not release acceptance

Baseline: local Git commit 1c5491e plus the supplied macOS mail patch authored at 2db86b6034aa8ca223d8cf5d6a22ae08ad74ed88. Its contents applied cleanly as local commit 256a0ca; committer metadata differs. Mac Chromium screenshots at 390/820/1440, selector correction, prior CSP and shutdown guard are preserved. No direct GitHub access or push was performed. The repository remains independent from ΩMEGA. No paid infrastructure or external AI calls were activated.

## Executable additions
- Additive SQLite schema 5: encrypted tenant-scoped semantic indexes, immutable-by-API agent configurations, persistent run and step records. Existing schema 1–4 migrate automatically. Backup before upgrade.
- Original CPU full-softmax skip-gram embeddings trained with seeded random initialization on authorized latest document revisions. Exportable weights, training loss, corpus fingerprint; hybrid scoring and bounded explicit citation paths. Stale index refusal and out-of-vocabulary rejection. The included CC0 synthetic corpus, artifact, and manifest reproduce a small 336-parameter model; training loss is not independent generalization evidence.
- Persistent governed agent DAG: create version, validate tool manifest, manager publish/revoke, dependency validation, bounded tool calls, tenant-specific concurrency, durable lease, step digests, idempotent queue, recovery, cancellation, synthesis. Internal published models, research calculations, authorized lexical/semantic search; deterministic handoff, not autonomous human-equivalent cognition. Per-step work is synchronous and timeout is checked between calls. External actions are not supported.
- Eight distinct bounded V3 computations: two-variable LP, small integer enumeration, dual upper bound, FCFS discrete event, M/M/1 equilibrium, stock balance, seasonal decomposition, empirical quantiles. Tests use actual HTTP, numerical fixtures, authorization, invalid input and deterministic output digests.
- Gemini adapter guarded by operator authorization, manager prompt transmission and potential-charge confirmation. Fixed HTTPS host, no redirects or retries, max 256 output tokens, persistent global daily request reservations including failures. No external requests were made. Injected provider-response fixture exercised the outbound contract; live Gemini inference, provider billing, health, token accounting and generalization are NOT validated. Request limits are not a dollar cap. Credentials remain environment-only.
- PostgreSQL fresh database schema candidate with FORCE RLS, dedicated tenant login mapping, tenant-parent foreign keys, append-only audit, SQL isolation fixture. No PostgreSQL binaries or authorized DSN available here; this is not a deployed PostgreSQL adapter, migration or production isolation certification. Run only against a disposable dedicated DB and cluster role namespace.
- New Agent Workflow and Semantic Research workspaces; real API actions, human-readable receipts, export and configuration editor. Gemini control remains disabled unless operator configured and user is manager. Prior WebGL/2D interface remains intact. New UI browser test authored; Playwright Chromium executable missing, so no new screenshots or UI acceptance claims.

## Reproduce
```sh
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
export TITAN_PYTHON="$PWD/.venv/bin/python"
npm test
npm run test:ml
npm run registry
npm run demo:semantic
# Optional in an authorized browser-equipped environment:
pip install -r requirements-dev.txt
python -m playwright install chromium
npm run test:browser:batch02
# Use verified Chromium Mac binary via TITAN_CHROMIUM if necessary.
```

For the interactive application, use the README bootstrap steps; start with TITAN_INLINE_WORKER=1, or run the separate worker. Open Knowledge Intelligence, ingest two or more authorized documents, then Semantic Research Studio → train index → search. In Agent Workflow Studio, choose Runnable example, create draft, approve as manager, queue then refresh to inspect execution receipts. Use synthetic data only for public demonstrations.

PostgreSQL test invocation (requires provisioning superuser in disposable database, no existing titan schema or cluster roles):
```sh
TITAN_TEST_POSTGRES_DSN='<disposable DSN>' TITAN_TEST_POSTGRES_CONFIRM=YES_DISPOSABLE_DATABASE npm run test:postgres
```

Gemini is disabled by default. Only with real authorization and a configured account, set TITAN_GEMINI_EXTERNAL_AUTHORIZED=YES, TITAN_GEMINI_API_KEY, TITAN_GEMINI_MODEL, TITAN_GEMINI_DAILY_REQUESTS (1–100). Never place key in source, browser input or logs. A manager must additionally consent on every call. Neither a real external request nor an actual Ollama model was verified; existing Ollama HTTP fixture remains passing.

## Architecture and boundaries
```mermaid
flowchart TD
 UI[Workstation] --> API[Tenant authenticated HTTP API]
 API --> DB[SQLite schema 5]
 API --> Trainer[Bounded NumPy skip-gram subprocess]
 Trainer --> DB
 API --> Q[Approved agent workflow queue]
 Q --> W[Lease fenced worker]
 W --> DB
 W --> R[Research, internal model and retrieval tools]
 API --> G[Optional explicit Gemini gateway]
 G --> P[Fixed external HTTPS provider]
 R --> DB
 DB -. candidate only .-> PG[Separate PostgreSQL RLS schema and SQL tests]
```

## Remaining release blockers
Real PostgreSQL runtime and independent RLS; real external Gemini and Ollama inference; independent MCP/A2A implementation interoperability; real conversational voice, camera and screen sharing; independent held-out semantic evaluation; GPU and Apple Silicon; actual generative image/video; browser validation of new routes and actions; end-to-end production deployment and recovery; independent security review and 1000 individual release gates. No completed-release claim. All 1000 specifications and original identifiers preserved. See evidence/v3-batch02/audit-summary.json for exact local evidence counts and capability-audit.json for individual mappings.
