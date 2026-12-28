# Batch 02 API supplement
Bearer session required; only manager and engineer unless noted. JSON body required for POST. Tenant always derived from authenticated session, never caller-supplied. Existing API routes remain available.
| Method and path | Input / response |
|---|---|
| GET /api/semantic/indexes | Tenant immutable revision metadata |
| POST /api/semantic/indexes | Manager only: confirm=true, seed 0..2^32-1, dimensions 4..32, epochs 2..30. Returns training metrics and digest. |
| GET /api/semantic/indexes/:id | Export tenant weights and corpus fingerprint. |
| POST /api/semantic/search | indexId, query, topK 1..12, depth 0..3. Hybrid results and explicit citation paths. 409 for stale or unknown-vocabulary query. |
| GET /api/agents | Tools, versions and latest runs. |
| POST /api/agents | name, optional previous version ID, config with nodes, grants, maxCalls, timeoutMs. Creates draft. |
| GET /api/agents/:id | Version and config. |
| POST /api/agents/:id/publish, /revoke | Manager only. Empty JSON; published version may run, revoked version cancels pending runs. |
| POST /api/agents/:id/run | requestId UUID and input object; queued 202, idempotent same input. |
| GET /api/agent-runs/:id | Persisted status, ordered steps, content digests and final result. |
| POST /api/agent-runs/:id/cancel | Owner or manager; 409 if terminal. |
| GET /api/providers | Configuration status, not live health check. |
| POST /api/providers/infer | Gemini: manager, provider=gemini, exact configured model, prompt up to 4000 chars, maxTokens 1..256, confirm=true and acceptPotentialCharges=true. Disabled by default. |
| GET /api/research | Actual runnable operation catalog with example and limitations. |
| POST /api/research/run | id and input; returns output, digest, measured duration and method limitations. |
