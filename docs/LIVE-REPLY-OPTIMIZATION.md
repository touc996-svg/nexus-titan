# Focused Live Center latency and capture change

Apply after both commits of `nexus-titan-priority-350-final.patch` (Mac closeout branch). The pre-change files were reconstructed from the GitHub blobs of f0f4d6227614779a5d9d0d5f925d5b352de924cc and the two closeout diffs; no registry, database schema, Dockerfile, infrastructure or capability counts are changed.

## Enable locally

Set `TITAN_LIVE_STREAM_REPLY=YES_LOCAL_STREAM` in the existing TITAN server terminal/environment along with the already configured loopback Ollama and speech endpoints. Restart the TITAN HTTP process only. Default remains the previous JSON API when the flag is absent. Use the established local PostgreSQL workspace script; no database migration or new provider/model installation is required.

- The conversation panel streams native Ollama NDJSON incrementally: text is provisional until complete and the configured model digest is rechecked. Model requests use a bounded 20-second stream, existing per-tenant limits, no remote redirect, and a 10-minute keep-alive request. Interactive token caps are 128 for vision and 192 for text; the UI identifies a length-limited completion. Actual model latency remains hardware/workload dependent.
- The new server checks the authenticated engineering session before forwarding events and before final audit/receipt. Aborted/incomplete/model-mismatched replies do not become completed UI turns. No camera frames/audio or partial model text are stored by the new code. Existing peer-side retention is outside TITAN's guarantee.
- The existing energy-based automatic endpoint control defaults on in fast mode. Each microphone turn and direct-send authorization remains explicit. No continuously recording microphone or unattended frame capture.
- In fast mode a camera/screen turn checks the live video track and waits for a new presented frame where the API is supported. Near-black camera images are rejected locally. The local still preview shows the captured image before JPEG encoding; it is cleared when the source is reset. No claim of general camera accuracy.
- If the operator enables both read-aloud and the separately labeled provisional-voice checkbox, complete sentences can be queued on a matching native local voice before final verification. A later failure cancels remaining playback; speech already heard cannot be recalled. Leave that checkbox off to speak only verified completed replies. No network TTS fallback or automatic restart of listening. This is improved turn-based interaction, not full duplex.

## Test

```sh
source .venv/bin/activate
export TITAN_PYTHON="$PWD/.venv/bin/python"
node --test tests/live-reply-optimization.test.mjs
```

New focused tests passed in Node 24.24.0: actual local fixture HTTP/NDJSON, early text before completion, legacy JSON, changed model digest, incomplete/invalid streams, visual receipt and consent, browser stream parser, sentence segmentation, frame wait/cancellation/near-black detection, HTTP revocation and client disconnect. These use controlled provider output, not actual Ollama or physical devices; the full TITAN server and browser regressions must be rerun on Mac. Run the existing project regression and browser checks in their legacy configuration (without the opt-in variable) as usual.

Manual check after enabling: open Live Center, choose English, authorize a new microphone turn and direct send, and observe the automatically ended recording and incremental output. If desired enable early native voice separately. For vision, verify the captured still actually shows the object, compare response on a known uploaded image and camera, and record actual first-text and total latency. If Moondream still makes mistakes, do not characterize the capture change as a model-accuracy fix.
