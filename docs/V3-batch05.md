# TITAN Batch 05 — V1/V2 completion increment only

Implementation baseline: local Batch 04 commit 3802d80. Operator reports the same Batch 04 patch applied as Mac commit 3e00740, followed by screenshots-only commit 3a49d64. The latter bundle was not available in this workspace. This incremental patch adds or edits no files under earlier evidence directories; it is intended for the Mac branch including those screenshots. No changes to ΩMEGA, V3 capability specifications/implementations, existing schema migrations or paid resources.

## Actual implementation

- 21 new executable CPU operations in the existing authenticated research catalog: 0005, 0006, 0007, 0008, 0031, 0131, 0133, 0303, 0304, 0306, 0309, 0321–0329, 0459. The ID list is the source of truth, mapped from the operation modules.
- New data preparation: explicit authorization, class coverage, train-only normalization, null handling, strict numeric CSV import, confusion matrices, extraction and numeric fixture scoring, schema/distribution drift, sampling and data quality.
- Original binary logistic regression (full batch L2 gradient descent) and random forest (bootstrapped Gini-split trees with random feature subsets). Actual stratified fold training, feature subset selection, algorithm tournament, bounded fit-budget search, successive halving, calibration comparison and Pareto comparison. Fit standardizer shared by the data preparation UI and logistic training: fitted only on current training split. Artifact and dataset fingerprints, reproducible seeded experiments. Holdout labels cannot affect fitted weights or candidate rankings, and duplicate feature rows across partitions are rejected. Training authorization is an explicit attestation, not independent license verification.
- Knowledge: chunk verification compares stored document digest, exact bounded character offset and length, and SHA-256, identifies historical revisions. Freshness compares actual current corpus to existing semantic index digest. Export requires authenticated manager, consent and tenant-scoped document lookup, logs digest receipt. Existing historical document retrieval independently tested.
- Nine independent V1 security tests: random bearer generation, digest storage, session expiration, login attempt limiting, active user checks, tenant-scoped audit, body size, JSON shape/media type, absent CORS grants. These are preserved behaviors audited with new tests, not nine invented features.
- UI: categorized research operations, AutoML candidate tables/fold metrics/holdout predictions, trained artifact download and technical view. Knowledge search shows verify excerpt, manager-confirmed export, corpus freshness; Nomic search can verify its exact chunks.

## API and reproducible example

All original research operations retain `GET /api/research` and `POST /api/research/run` with `{"id":"TITAN-0323","input":{...}}`. Examples returned by GET include a small authorized synthetic disjoint binary dataset. Complete body contains train, holdout, seed, k, configs, authorized. For training budget search use 0327 with maxFits. Each run returns actual metrics, receipt hash, elapsed CPU operation time and method limits. A configured original model artifact can be downloaded from the UI, but is not yet published in the model registry or integrated into agent inference; no claim of deployment for these new artifact types.

Knowledge routes:
- POST /api/knowledge/verify-chunk {documentId, documentDigest, chunkDigest, offset, length}; engineering role; mismatch returns verified=false, malformed range 400, inaccessible document 404.
- GET /api/knowledge/freshness; engineering role; returned current/stale metadata limited to tenant.
- POST /api/knowledge/export {id,confirm:true}; manager required, single authorized document revision; export digest recorded in tenant audit.

Run `npm run demo:automl` for real CPU training and reproduction manifest in evidence/v3-batch05/automl-artifacts.json. This stores sample original weights/trees, training parameters, dataset fixtures, seed, Node version, hardware configuration, fingerprints, elapsed time, holdout results, evaluation procedure and limitations. No external inference/services.

## Verification

- Baseline: 125 Node + 12 Python = 137 tests pass. Expanded: 160 Node + 12 Python = 172 pass, zero failures/skips.
- Registry: 34 new local evidence links (18 V1, 16 V2); total 185. V1 117/300 (183 remain without evidence), V2 23/200 (177 remain), V3 unchanged 45/500. All 1000 original IDs preserved. 360 V1/V2 IDs still without evidence. No capability independently release-accepted.
- Real Chromium test attempted but runtime executable absent. script browser-batch05.py validates AutoML, artifact download, knowledge operations and layout at 390/820/1440 when Chromium is available. No screenshots manufactured. Prior six Mac Batch 04 browser screenshots remain intact on the Mac branch when applying this patch.
- PostgreSQL not installed in this environment. Operator Mac prior Schema 5 RLS, restore and encrypted backup evidence preserved. New routes are on existing tenant adapter, no new migration; local tests used SQLite. New actual PostgreSQL and browser acceptance still required.
- No Gemini/Ollama or hardware acceleration test in this batch. Original Foundry and live intelligence remain preserved. These small tabular experiments don't establish broad generalization, frontier performance or production readiness.

Commands: npm test; npm run test:ml; npm run registry; npm run demo:automl; npm run test:browser:batch05. Audit script reads captured full passing Node log and updates local evidence entries; retaining 151 prior links without alterations.
