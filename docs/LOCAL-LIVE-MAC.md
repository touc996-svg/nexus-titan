# Local Live Center lifecycle on macOS

This small operator launcher is independent from Docker, cloud infrastructure, the capacity registry, the database migration and the application security gates. It assumes the previously prepared dedicated PostgreSQL workspace, a working project `.venv`, Node 24+, Homebrew PostgreSQL 17, the existing local Whisper CLI and `~/.nexus-models/ggml-base.bin`, and the already downloaded `qwen3-vl:2b-instruct` model. It does not install dependencies, initialize a database, download models, disable MFA, start cloud resources or enable automatic login startup.

```sh
node scripts/local-live-mac.mjs start
node scripts/local-live-mac.mjs status
```

The start command detects the existing local providers; it starts only missing services, refuses an occupied but unhealthy port, waits for typed health responses and preloads the installed vision model. New managed processes run detached and write logs in `~/.nexus-titan-live-launcher/` (private permissions). Existing healthy processes are not stopped or reconfigured. For an old TITAN process started manually, stop that old instance from its own terminal before launching; the unauthenticated health route does not reveal the current model configuration. Newly launched TITAN uses the same Qwen3-VL instruct model for text and vision to avoid switching between two model weight sets during the demo. Nomic remains separate. This is an operator profile, not a new model or evidence of lower latency. Existing launched Ollama is reused; only a newly launched one receives the explicit cloud-disabled environment. TITAN still sends requests only to its configured loopback peer.

Open `http://127.0.0.1:8083`, check Qwen3-VL is shown, and authorize a camera turn. The previous streaming and per-turn consent requirements are unchanged. A successful health check is not a hardware, model-quality or production-security result. The launcher is not a crash-restarting supervisor; running `start` again will check and recover missing services. Reported latency still requires actual physical camera/microphone tests.

`node scripts/local-live-mac.mjs stop` requests termination only of detached process groups previously created by this launcher, after checking their PID, repository and process identity. It never deliberately stops an independently launched service or runs database recovery/rotation/stop commands. A group stop may terminate its own children. PostgreSQL persistent data is retained. If the launcher operation was interrupted and its private lock remains, inspect the processes before removing the stale lock. Private logs may contain sensitive operational information; do not publish them wholesale.

Validation: four focused tests run without Mac hardware, including a real loopback health endpoint and simulated start/warmup failures. macOS process launch, persistence, physical device latency and full project regression must be exercised by the operator. No registry changes or production acceptance claim.
