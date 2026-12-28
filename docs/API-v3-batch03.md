# Batch 03 API supplement
All routes require authenticated manager or engineer. Body JSON. Explicit consent; manager required for index creation. Local provider URLs/models come only from operator environment, never user input.
| Method & path | Request and response |
|---|---|
| GET /api/live/status | Configured text, vision, embedding and speech names. Configuration, not verified availability. |
| POST /api/live/vision | confirm=true, source camera/screen/file, fresh capturedAt epoch ms, frameId UUID, image base64 PNG/JPEG, prompt, optional maxTokens. Returns bounded local result, normalized frame/input digests, dimensions, timestamps and model digest. |
| POST /api/live/transcribe | confirm=true, language auto or two-letter code, audio base64 canonical mono PCM16 16kHz WAV, 0.2–15s. Returns transcript, audio digest and latency. |
| POST /api/live/chat | confirm=true, prompt, maxTokens <=256. Configured local Qwen-compatible text result. |
| GET /api/nomic/indexes | Tenant-local Nomic artifact metadata. |
| POST /api/nomic/indexes | Manager; confirm=true, optional previous index ID. Returns new version, reused/new chunk counts, digest and model identity. |
| POST /api/nomic/search | confirm=true, indexId, query, topK 1–8, depth 0–3. Returns ranked document chunks and graph paths. |
| POST /api/nomic/answer | Same query fields. Returns model answer, verified evidence quotes and provenance, or fails closed on invalid references. |
| POST /api/agents | Existing config; new tool grounded with immutable indexId, confirm=true, query/topK/depth; explicit grant. |
| POST /api/agents/:id/run | Existing requestId/input contract; grounded workflows require input.localInferenceConsent=true. |
