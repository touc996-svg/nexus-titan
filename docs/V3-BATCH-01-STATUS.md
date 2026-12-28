# V3 engineering batch 01 — alpha.1, NOT complete platform acceptance

This delivery retains the requested master archive filename for continuity. It is an engineering increment, **not** a finished V3 release. None of the 1,000 capabilities has passed all independent production gates.

## Provenance
- V2.1 baseline: ba845b7852b3b7354552af53ac5f447f8c157890.
- Applied the user-supplied Mac validation patch with git am after a clean git apply --check. Imported commit: 68f93535eccf5b52ceda4fe523441ad11ba890f0.
- Preserved the source patch's desktop (1440×1768), tablet (820×2743) and mobile (390×2826) image blobs unchanged; verified by Git and SHA-256. They are user-supplied V2.1 Mac screenshots, not screenshots of new V3 features or independently rerun tests in this Linux environment.
- All baseline tests passed immediately after patch: 21 Node and 12 Python.
- All 1,000 identifiers, names, group assignments, specification and acceptance texts preserved. All previous model artifacts, datasets, migrations, tests and evidence retained. Tests asserting schema version changed from 3 to 4 only, reflecting an additive password recovery migration.
- TITAN source is isolated from ΩMEGA. No paid resources, deployment, new GitHub repository, external credentials or provider operations activated.

## Final execution results

59 Node tests + 12 Python model tests = 71 passed, 0 failed, 0 skipped. 38 tests added (32 research tests including 30 individually mapped operations plus 2 controls; 1 local provider HTTP test; 4 recovery/password tests; 1 backup test). Logs: evidence/v3/node-tests.log and python-tests.log.

Registry: V1 68/300, V2 4/200, V3 30/500 locally evidence-linked, 102/1,000 total. Previous count 68; new links 34 (30 V3 research and 4 V1 tests/operations). 898 specifications have no mapped local evidence. These are **not** individually release-validated counts. Zero accepted under the complete independent production policy.

## Research and reasoning laboratory

Actual bounded algorithms implemented under src/research.mjs and exposed through authenticated manager/engineer HTTP:
- Scientific numerical: sparse multiplication, adaptive Simpson integration, RK4, backward Euler, heat finite differences, bisection, symmetric power iteration, infinity-norm condition analysis, sum error bound, convergence refinement.
- Statistics: bootstrap, permutation test, Beta posterior sampler, classical split-Rhat, Kaplan–Meier, MAD outlier detector, missingness sensitivity.
- Optimization/simulation: constant Hessian convexity classification, Pareto frontier, feasibility check, antithetic Monte Carlo.
- Forecast/temporal/spatial: exponential smoothing, autoregression, coverage, rolling-origin backtest, event ordering, DFT, autocorrelation, directed shortest path, spherical distance matrix.
Each ID has positive reference assertions, invalid input, no-token, and employee-role denial; replay output digest checked and audit receipts tenant-scoped. Negative findings for nonconvex, infeasible and unreachable examples separately verified. Computation is CPU deterministic (seeded stochastic algorithms), not LLM output. User data are not stored in audit; input and output digests are returned with reproducible JSON exports. Numeric limits and assumptions in catalog and registry. No arbitrary executable equations, general optimization solver or medical-use assurance. New GUI has operation selection, editable JSON examples, structured results tables, plots, export, and provider panel. Its source/HTTP integration is tested; real V3 browser UI is **not** verified.

## Local intelligence gateway
Set TITAN_OLLAMA_URL to a literal HTTP 127.0.0.1 origin with explicit port, TITAN_OLLAMA_MODEL to a preinstalled operator-approved local model, TITAN_OLLAMA_LOCAL_ONLY=YES only after confirming the peer does not relay to any cloud service. The operator must enforce peer network isolation; model pull is not supported. Provider requests require per-call confirmation and model allowlist, bounded prompt/output, timeout, response byte cap, max 256 generated tokens, 10 attempts/minute/tenant, at most one in flight per tenant, four globally per process. No direct external requests by TITAN. Peer billing cannot be independently verified. No Gemini API invocation implemented in this batch. Test uses actual HTTP against a controlled protocol fixture: not real Ollama execution. No model is auto downloaded.

## Password recovery and backup
Offline operator must verify ownership out of band before issuing a recovery secret. With TITAN_DB, TITAN_KEY, TITAN_TENANT, TITAN_USERNAME and TITAN_RECOVERY_OWNERSHIP_VERIFIED=YES, run `node scripts/issue-recovery.mjs` and securely transmit the returned code privately. Code is 256 random bits; digest-only DB storage, expiry 15 minutes, one active code per user; previous code invalidated. POST recovery/reset or login recovery form resets password only; active sessions revoked and enrolled administrative TOTP still required. No email delivery, passkey, lost-authenticator override or remote operator identity proof. Avoid recording secrets in logs/shell history. The UI wiring is not yet browser validated.
Backup: use `node scripts/backup.mjs backup /path/to/source.sqlite /private/new-snapshot.sqlite` (TITAN_KEY required). Before restore, stop destination service, retain backup SHA-256 separately in trusted storage, and use `node scripts/backup.mjs restore /private/snapshot.sqlite /private/new-restored.sqlite SHA256`. New destination only, source retained, SQLite integrity/FK checks, key sentinel, invalid digest/key rejection, no overwrite, session and recovery code revocation. Snapshot is not full-file encrypted; protected columns remain encrypted, metadata is not. Store snapshot on encrypted storage with restrictive access. Maximum 64 MiB checked after snapshot generation. Restoration of external providers, worker hosts and PostgreSQL is not tested. This is not a production disaster recovery service.

## How to run
Requires Node 24+, Python 3 and NumPy. Use original README bootstrap/settings. Schema 4 is additive; take a copy before migration. For source continuity, use the included complete Git bundle.
```sh
npm test
npm run test:ml
npm run registry
node scripts/audit-v3.mjs
python3 scripts/browser-v3.py
```
Browser test requires installed Playwright Chromium. Both rerun of imported V2.1 browser script and new V3 script failed at browser launch on this environment (executable absent); no new screenshot fabricated. Inspect evidence/v3/browser-attempt.log and browser-v3-attempt.log. The Mac-provided PNG files are preserved in evidence/v21.

## API changes
- GET /api/research — operation catalog; POST /api/research/run — {id,input}. Authenticated engineer/manager. Output includes duration, output/input digest and limitations.
- GET /api/providers — operator configuration status, not health; POST /api/providers/infer — {provider:"ollama",model,prompt,maxTokens,confirm:true}. Authenticated engineer/manager; only operator local peer, no network redirects.
- POST /api/recovery/reset — {tenant,username,code,password,totp?}. Preissued high entropy token and existing manager MFA where enrolled/required; rate limited with login IP bucket. No session issuance.
- Offline backup/recovery CLI; no public backup endpoint.

## Mandatory gates still open
PostgreSQL runtime adapter and verified enforced RLS, independent provider interoperability, external Gemini, live conversational media, learned retrieval embeddings/advanced GraphRAG, custom autonomous agent builder, genuine image/video/audio/document generative workflows, GPU/Apple acceleration hardware tests, cloud deployment/production recovery, complete accessibility/browser checks, independent security evaluation and model generalization, and remaining capability implementations. No new public repository pushed; full Git history is bundled. Neither SQLite tenant tests nor local evidence counts substitute for production release.
