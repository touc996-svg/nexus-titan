# TITAN 0.2.0 — cumulative engineering increment (not accepted V2)

Authoritative base: v1 archive SHA-256 `05647c6685c00cea276f318ba3da17cd18b7add30c8adca4c8ce4dd51f44f139`, Git commit `2656e4332f0a96379e3a90e9088a06c54c3648be`. Git history retained. ΩMEGA not accessed as runtime or modified. V1 artifact and test evidence retained. Migration 002 extends SQLite schema; the existing reopen test now expects version 2, retaining the assertion. Every V3 record is unchanged.

## Runtime architecture
```mermaid
flowchart LR
  UI[Immersive TITAN browser workstation] --> API[Node HTTP API / bearer tenant scope]
  API --> DB[(SQLite v2 encrypted artifact payloads)]
  API --> G[Local-only measured model gateway]
  G --> I[Published model inference]
  API --> Q[Durable training and mission queue]
  Q --> DB
  W[Lease-fenced worker] --> Q
  W --> PY[Bounded Python NumPy child]
  PY --> CP[Encrypted optimizer / RNG checkpoints]
  CP --> DB
  PY --> ART[Checkpoint selected by validation / holdout metrics / weights]
  ART --> DB
  W --> AG[Inference / replay / reporting agents]
  AG --> R[Human-reviewed internal task]
  R --> DB
  API --> P[Explicit manager-confirmed loopback peers]
  P --> MCP[MCP JSON HTTP subset]
  P --> A2A[A2A JSON-RPC subset]
  DB --> UI
```

## Neural architecture and numerical evidence
- MLP: 1–3 configurable hidden layers, ReLU/tanh, multiclass softmax, explicit backpropagation.
- CNN: real small 2D valid convolution with trainable kernels + ReLU + flattened multiclass output.
- Transformer: randomly initialized token and position embeddings, multihead causal self-attention, residual connections, tanh feed-forward network, output projection and next-token cross-entropy. Character tokenizer fits train corpus only. Actual generated text and learned attention are returned.
- Adam updates, gradient clipping, batch shuffle, validation-only checkpoint selection, early stopping, exact normalized cross-split duplicate rejection, training-only token vocabulary. Checkpoint persists optimizer moment tensors, RNG state, best weights and history; exact resumed weights tested. Checkpoints are encrypted in database with model/job/tenant context and digest.
- Classification metrics include accuracy, macro precision/recall/F1, confusion, loss; language model loss, next-token accuracy, perplexity. Peak process RSS, CPU/time, epoch history, step counts and int8 weight derivative recorded. Int8 is dequantized for inference, not an integer kernel.
- Offline experiments also implement low-rank output adaptation with frozen base (rank 2), and teacher-soft-target distillation into 31-parameter MLP against 179-parameter teacher. CLI only; not integrated into queued training or approved production registry. These artifacts are explicitly not published.
- Separately generated audit fixtures are disjoint from all development splits. They are synthetic, not external, and demonstrate CNN degradation under new input position distribution. No claims of independent third-party evaluation or frontier reasoning.
- No PyTorch/TensorFlow/CUDA/Metal was used. CPU NumPy only; GPU and Apple Silicon acceleration unvalidated. No paid model services.

## Spatial/temporal workstation
Original responsive dark/light interface, categorized collapsible nav, keyboard command palette, workspace favorites/recent, paged capability registry, actual current model-to-job topology projected into a 3D Canvas with rotation, zoom, shift-pan, node inspection and 2D list; layout capped and discloses omitted nodes. **Not WebGL**, not a full historical digital twin. Audit timeline replays recorded event order with adjustable speed, not historical infrastructure reconstruction; graph remains current and highlights event targets. The user can load real fixture configurations, reorder MLP layers, edit parameters, inspect layer shapes and parameter estimates, submit actual jobs, cancel them, inspect durable checkpoints and learning curves, review/publish, infer and export trained model. Published Transformer attention inspection shows actual probability matrices, not model explanations. Actual direct inference counters and measured latency come from persistent events; no worker heartbeat/resource-agent metrics are fabricated. Showcase is a privacy-minimizing current-overview presentation mode for synthetic isolated tenants, not a comprehensive PII-redaction guarantee. UI implemented with native modules/Canvas; no external runtime frontend dependencies. Polling every three seconds; no SSE/WebSockets claimed.

## Security / limitations
SQLite tenant filtering is not PostgreSQL forced RLS. PostgreSQL binaries/credentials absent. No PostgreSQL acceptance or migration to a managed database. Password/session RBAC and AES-GCM with AAD remain intact; isolated local development only. Missing production MFA, rotation, distributed rate limiting, TLS deployment, pentest, backup recovery, formal privacy guarantees, and production authorization. Subprocess uses fixed script, constrained input/output/time and redacted environment; not a general sandbox for arbitrary code. No paid external services. MCP/A2A use literal loopback only, administrator configuration, explicit manager confirmation and HTTP JSON; MCP negotiates 2025-03-26 and restricts to read-only annotation + approved tool name and conservative schema subset; peer annotation is not a security guarantee. Tests use local independently listening fixture servers, not external vendor conformance. No stdio/SSE transport, remote OAuth, complete A2A task lifecycle, external model providers or actual commercial transactions. Gateway uses published task family, comparable exact dataset fingerprints for quality, measured successful direct latency for latency, local-only/no external cost. No billing or purchasing. Voice/camera/screen, RAG, enterprise digital twin, media/code generation, cloud topology, K8/Terraform, rollback/drift, developer SDK, federated learning and full AutoML remain unimplemented. No real GPU or remote worker. No cloud deployment; Docker definition updated but Docker executable unavailable. No real Chromium binary; runnable Playwright test and failure log supplied, not accepted visual/keyboard/responsive performance. No screenshot fabricated.

## Release contract
1,000 identifiers stay unique: 300/200/500 increments; all 500 V3 records unchanged. Local evidence associations are not counted as individually validated or release accepted. This increment cannot satisfy V1 300 or V2 cumulative 500 gates. 13 Node tests (6 retained, 7 new) and 12 individual Python tests executed; browser launch blocked. The separately generated fixture audit, artifact outputs, deployment execution receipts, logs and limitations are under evidence/v2.
