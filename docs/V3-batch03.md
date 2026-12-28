# V3 Alpha 3 / Batch 03 — native local multimodal and GraphRAG integration
## Provenance and acceptance
Continued directly from Batch 02 commit 017b6ca plus the Mac mail patch authored at fad3907515d208af080718bea46fed166b52c14a, applied as local dd3f010 (committer metadata differs). All four provided screenshots, previous browser evidence, original model artifacts, previous source history, 1,000 capability IDs and SQLite Schema 5 are preserved. User reported Qwen 2.5 3B on Apple M2 Metal, 100% GPU, 1.85s response; Moondream image analysis; Nomic 768-dimensional retrieval with two successful tests. Those are user-reported hardware results, not rerun by this environment or proof of new integrated UI validation.

Batch 03 delivers 92 Node + 12 Python passing tests (94 preserved + 10 added). Only three new specification-level local evidence links are claimed, total 128. Full independent cumulative acceptance remains pending. No paid infrastructure, remote model calls, or model pulls occurred.

## Native application configuration (Mac)
The new API uses exact locally installed model names, the Ollama loopback endpoint, list-installed-model digest before/after each operation, bounded requests, output shape validation, no redirect, no cloud/remote model names, explicit per-operation consent and tenant role boundaries. The loopback peer must be trusted and configured to avoid cloud offloading. Use the exact names reported by your existing local Ollama installation. No automatic downloads.

```sh
python -m pip install -r requirements-dev.txt
export TITAN_PYTHON="$PWD/.venv/bin/python"
export TITAN_OLLAMA_URL=http://127.0.0.1:11434
export TITAN_OLLAMA_LOCAL_ONLY=YES
export TITAN_OLLAMA_MODEL=qwen2.5:3b
export TITAN_OLLAMA_VISION_MODEL=moondream:latest
export TITAN_OLLAMA_EMBED_MODEL=nomic-embed-text:latest

# Actual native TITAN endpoint tests, synthetic data, no model pulls:
TITAN_MAC_LOCAL_CONFIRM=YES_LOCAL_PEERS_ONLY npm run test:native:mac
# Browser workflow, actual native peer only:
TITAN_MAC_LOCAL_CONFIRM=YES_LOCAL_PEERS_ONLY npm run test:browser:batch03
```

Optional speech-to-text: configure a separately installed, authorized local OpenAI-compatible transcription endpoint accepting multipart WAV, e.g. an existing local Whisper service. TITAN does not install, start, or download a speech service. Set TITAN_ASR_URL to an exact http://127.0.0.1:PORT/ URL, TITAN_ASR_MODEL to its accepted model name, TITAN_ASR_LOCAL_ONLY=YES. Without this service microphone transcription is disabled; no remote fallback. Browser microphone captures 16-bit mono 16kHz PCM WAV, up to 15 seconds; user stops or the timer ends, local transcription returns an editable transcript. Typed conversation also works. Local device speech synthesis requires a voice advertising localService; interruption cancels playback. This is turn-based, not continuous low-latency duplex or streaming ASR. Media is not persisted by TITAN, only hashes and audit receipts; separate local peers may have their own logging. Full manual camera, microphone, screen-sharing, accessibility and browser validation remain required.

### Workflows
1. Live Multimodal Intelligence → Start camera/Share screen/file upload → question → authorize the selected current frame → Analyze. Result is bound to the frame UUID, timestamp and SHA-256; preview is not claimed to reflect a later frame. Camera and screen capture must be approved in the browser; capture stops on leaving the workspace. The browser limits frames to 640px; server decodes JPEG/PNG with Pillow, validates dimensions and re-encodes stripped of source metadata. No hidden capture.
2. Knowledge Intelligence → ingest authorized documents and explicit graph links → Semantic Research Studio → local Nomic index. Up to 32 overlapping 1,400-character chunks per index, 768 dimensions. New versions reuse exact input-digest matches with identical peer model digest. Corpus changes invalidate stale index queries; raw vectors are encrypted under existing Schema 5 semantic artifact storage. Original randomly trained skip-gram indexes remain separate by artifact format.
3. Search → Nomic hybrid cosine/lexical ranking plus explicit multi-hop paths. Grounded answer → Qwen reads bounded excerpts, returns JSON with evidence IDs and exact quotes; server verifies references and exact quote substrings. Incorrect citation or invalid JSON fails closed. A valid citation is not factual entailment or independent model-quality validation. No automatic entity extraction or generalized graph reasoning claimed.
4. Agent Workflow Studio → Use local GraphRAG workflow → create immutable draft, manager publish → enter question → explicit per-run consent → queue. A read-only local grounded node feeds structured synthesis. Worker does external-to-process inference outside SQLite transactions, monitors lease and cancellation, fences persisted result after return. Abrupt worker crash can repeat a read-only inference if it occurred before receipt commit; no consequential side effects or autonomous external transactions enabled.
5. Running current Mac browser screenshots again requires actual local Chromium, hardware permission and configured model peer. The browser automation tests file and retrieval workflows, not microphone/camera/screen hardware. User can manually verify capture and playback using the controls.

## PostgreSQL staging — not a production cutover
The live runtime is SQLite Schema 5. PostgreSQL binaries, driver and authorized database are unavailable in this environment. The existing PostgreSQL RLS schema and SQL test harness are preserved. New offline export verifies SQLite integrity and Schema 5, exports encrypted values, existing session/password hashes, all rows to owner-only COPY SQL with escaping, locks, explicit empty-target guard, row count checks and sequence reset. Tested on actual SQLite data, not executed against PostgreSQL. The generated SQL is sensitive, must remain local/private, and requires the existing TITAN encryption key separately to decrypt encrypted records. Do not upload or commit it. No production database migration, connection pool adapter, cutover or real PostgreSQL RLS certification is claimed. Use a disposable isolated PostgreSQL cluster/database with provisioning role only; never run against existing ΩMEGA or production databases. Existing sessions can be revoked after staged migration; configure dedicated login-role maps separately.
```sh
# First verify PostgreSQL RLS on an authorized disposable database:
TITAN_TEST_POSTGRES_DSN='<disposable DSN>' TITAN_TEST_POSTGRES_CONFIRM=YES_DISPOSABLE_DATABASE npm run test:postgres
# Export a local Schema 5 SQLite database to a new private file:
TITAN_PG_EXPORT_CONFIRM=YES_SENSITIVE_EXPORT npm run pg:export -- data/titan.sqlite /private/tmp/titan-staging.sql
# On a fresh, empty staging schema installed by prior schema script:
TITAN_TEST_POSTGRES_DSN='<fresh staging DSN>' TITAN_PG_IMPORT_CONFIRM=YES_DISPOSABLE_DATABASE sh scripts/pg-import.sh /private/tmp/titan-staging.sql
```

## Architecture
```mermaid
flowchart TD
 UI[Camera, screen, file, mic, knowledge UI] --> API[Authenticated local TITAN API]
 API --> Validate[Bounded frame / WAV / consent validation]
 Validate --> Peer[Loopback local peer]
 Peer --> Vision[Moondream vision]
 Peer --> Text[Qwen conversation and grounded answer]
 Peer --> Embed[Nomic embeddings]
 Peer --> ASR[Optional local transcription service]
 API --> DB[Schema 5 encrypted artifact, agent and audit store]
 Embed --> DB
 DB --> Agent[Governed read-only agent DAG]
 Agent --> Peer
 DB -. staged offline COPY only .-> PG[PostgreSQL RLS candidate]
```
Remaining blockers: actual integrated Mac model and GPU measurement, full browser verification of new controls, real duplex voice and independent speech evaluation, PostgreSQL runtime and RLS integration against real PostgreSQL, production deployment, provider interoperability and independent acceptance. No external service authorization inferred from the user-reported Mac tests.
