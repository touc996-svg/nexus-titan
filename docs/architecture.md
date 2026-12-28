# Architecture and implementation evidence

```mermaid
flowchart LR
 U[Browser: Engineering / Enterprise] -->|Bearer session; scoped HTTP| API[TITAN web API]
 API --> AUTH[Account + role + tenant guard]
 AUTH --> DB[(Independent SQLite database)]
 API --> J[Durable train / mission queue]
 J --> DB
 W[Separate local CPU worker] -->|Claim + lease fence| DB
 W --> TRAIN[Dense model training]
 TRAIN --> VAL[Validation selection + holdout]
 VAL --> STORE[Encrypted model artifact and manifest]
 STORE --> DB
 API -->|Manager review + publish| DB
 DB --> INFER[Published model inference]
 INFER --> A[Inference agent]
 A --> B[Replay verification agent]
 B --> C[Report agent]
 C --> TASK[Internal review task]
 TASK -->|Explicit manager decision| DB
```

Trust boundary: users cannot set arbitrary tenant identity on protected operations; scope comes from the session. Worker is trusted server infrastructure with access to the encrypted store. All payloads use record-scoped GCM AAD. SQLite isolation is application-enforced, not RLS. Production PostgreSQL RLS, MFA, TLS, secret rotation, distributed admission controls, and independent security review remain release blockers.

## Evidence paths

- `evidence/tests.log` — six executed local tests including real HTTP, tenant/role denials, artifact digest mismatch, encryption context binding, lease recovery, reopen and cancel.
- `evidence/flagship-run.json` — local HTTP startup with separate worker process, observed model metrics, inference, actual persisted specialized agent results, approval and audit.
- `evidence/trained-synthetic-model.json` — actual float checkpoint, int8 derivative, architecture, parameters, seeds, split hashes, evaluation, hardware, and limitations.
- `evidence/offline-inference.json` — actual CPU inference from the portable artifact.
- `evidence/registry-check.json` — exact inventory validation and scoped local evidence status counts.

The following release contract remains binding: V1 300 (60/40/35/35/40/35/30/25); V2 500 cumulative; V3 1,000 cumulative. Independent release usability, actual interfaces and services, authorization, acceptance/regression, reproducible deploy, measured performance, limitations and execution evidence must all be proven before any release is accepted. Capability records cannot be counted as validated solely because they exist. Preserving previous accepted capabilities is mandatory. The present sprint is an initial V1 increment; missing essential V1 functions (live voice/camera, external model use, MCP/A2A, cloud and broader enterprise execution) remain mandatory in V1, not deferred to V2.
