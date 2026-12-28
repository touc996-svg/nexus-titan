# TITAN — integrated local live workspace

This focused improvement builds on V3 Batch 03 (`a99078c`). It does not add speculative capability IDs or change the database schema. Its purpose is to complete an actual end-user interaction: speak or type a question, choose text conversation or a current camera/screen/image frame, explicitly consent to the request, receive the actual configured model output, and optionally hear the response using a local device voice. A visual answer carries the actual frame receipt. Previous visual observations are identified as historical, not current camera input. Clearing or leaving the workspace aborts pending requests and discards their results; changing capture cancels a pending visual turn.

## Mac operation

Keep the existing Ollama server (cloud disabled and local only), with your installed Qwen and Moondream models. The new conversation mode uses the existing `/api/live/vision` endpoint when the current frame is requested. Vision input is normalized and bounded on the existing server. Text history uses at most three recent turns and preserves the full current question.

For microphone transcription, the optional new local speech bridge requires **an already installed whisper.cpp CLI and a compatible downloaded local model file**. It never downloads anything or sends audio to a remote service. Actual speech accuracy, supported languages, and speed depend on the chosen model; Haitian Creole support is not claimed. Do not expose this loopback service or TITAN to the public network.

In a separate terminal, from the updated TITAN repo:
```sh
export TITAN_WHISPER_BIN="$(command -v whisper-cli)"
export TITAN_WHISPER_MODEL_FILE="/absolute/path/to/your/whisper-model.bin"
export TITAN_ASR_MODEL=whisper-local
export TITAN_LOCAL_SPEECH_CONFIRM=YES_LOCAL_MODEL_ONLY
npm run speech:local
```
Replace the model path with the actual locally installed file. If the binary or file is missing, startup fails safely. By default the bridge binds only 127.0.0.1:11436, validates WAV format and size, rejects browser-origin requests, limits concurrent work, and handles each request in a private temporary directory removed after completion. No audio is intentionally retained by the bridge; the operating system and external CLI are outside its retention guarantee. It uses the CLI's standard `-m/-f/-l/-otxt/-of/-nt` argument contract and requires an actual Mac acceptance run.

Before starting TITAN in its own terminal, retain the existing TITAN DB/key and Python path. Add:
```sh
export TITAN_ASR_URL=http://127.0.0.1:11436
export TITAN_ASR_MODEL=whisper-local
export TITAN_ASR_LOCAL_ONLY=YES
```
With Ollama and TITAN already configured, sign in, open Live Multimodal Intelligence, enable camera, choose “Ask about current camera, screen or image,” record a question, review the transcript, authorize the turn and send. Enable “Read each completed reply aloud” to use a matching local device voice. In the absence of a matching local voice, no remote fallback occurs. Typed questions also work without the optional speech bridge.

This is turn-based local interaction, not simultaneous streaming/duplex speech, asynchronous autonomous perception, or verified human-like language performance.

## Acceptance

```sh
npm test
npm run test:ml
npm run registry
npm run test:browser:live
```
The new browser suite uses actual Chromium with **synthetic media and a controlled HTTP fixture** for reproducibility, tests permission/consent behavior, visual routing, subsequent text context, cancellation, mobile layouts and media teardown. It does not prove physical camera or actual Whisper/Qwen/Moondream quality. Actual Mac native endpoint tests from Batch 03 remain available: `TITAN_MAC_LOCAL_CONFIRM=YES_LOCAL_PEERS_ONLY npm run test:native:mac`. The browser suite cannot run in the delivery environment because only a broken Chromium wrapper is installed. Manual native model, physical camera/microphone, language and voice playback validation is still required.

## Remaining release priority

Do not interpret this as an increment toward the 1,000 count: the inventory stays unchanged at 128 evidence-linked specification entries and 872 specified. The user's PostgreSQL 17.12 RLS SQL fixture passed on Mac (GitHub commit b6dd687 before Batch 03); it does not make the live SQLite runtime PostgreSQL-ready. Maintain that evidence in the user's branch. A genuine PostgreSQL runtime, production-grade security and a public demo deployment with approved resources remain separate release gates.
