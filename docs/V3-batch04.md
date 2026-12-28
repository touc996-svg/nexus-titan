# TITAN V3 Batch 04 — bounded verification and governed task ordering

Base: verified Mac Git commit `0336aff45878ca77c60f5f6a6f8ffa5cd3158516`, branch `titan-live-workspace`. Schema 5, existing migrations, recovery scripts, model artifacts, prior browser corrections, security controls and capability IDs retained.

## Actual execution results

- Baseline: 100 Node tests and 12 Python tests passed on the supplied bundle.
- Batch 04: 125 Node and 12 Python tests passed; 137 total, no failures/skips.
- 23 new distinct operation IDs have individual observed outputs, negative input tests, authenticated HTTP authorization tests, repeat digests and tenant-scoped audit assertions. Registry: 151 evidence-linked / 1,000, not 151 independently accepted capabilities. V1: 99/300, V2: 7/200, V3: 45/500. 849 specifications remain without linked local evidence.
- The local model task-ordering integration explicitly remains outside that increment: actual approved research workflow executes, but the model response was supplied by an isolated HTTP contract fixture in the test. A genuine Ollama inference/browser session has not been rerun in this environment.
- Chromium launch attempted with the installed wrapper; its actual renderer executable is missing. No new browser success or screenshots claimed. The new script is included for the Mac.
- PostgreSQL live runtime, RLS, pg_dump/pg_restore, encrypted backup and isolated recovery were reported passed by the operator on Mac at the supplied baseline. New operations use the existing application/audit adapter; no PostgreSQL binary here to rerun the expanded tests. The provided operator log also reports successful activation commands for daily local backup at 03:15, not independent proof of a later scheduled execution.
- No paid services, external providers, production deployment or changes to ΩMEGA.

## Implemented interface and API

Cognitive Reasoning Laboratory: select a capability ID, load an example, execute via authenticated HTTP, inspect real result and optionally export JSON receipt. New IDs 0116–0130, 0134, 0552, 0554, 0556, 0559, 0562, 0571 and 0573. Formal operations are finite bounded declarative computations, no arbitrary executable code or unlimited theorem proving. Scientific methods operate on supplied fixtures, not evidence of independent dataset generalization or certified scientific reporting. Specific limits remain attached to each capability and result.

Agent Workflow Studio: open "Local model-assisted task ordering"; provide an explicit goal and 1–6 candidate research tasks with declared dependencies. Confirm sending the goal, task IDs/titles and required dependency IDs to the operator-configured loopback Ollama provider. Task input values are withheld from the model. A validated exact permutation is converted into a deterministic graph with only supplied research inputs and a synthesis node. Cyclic graphs, invented tasks, unknown IDs, extra output keys, bad ordering and unauthorized requests are rejected. A proposal is not a persisted agent, approval or execution; choose “Use proposal as draft” then use existing authorized agent creation and manager publication. Existing audit, tenant isolation and authorization controls remain in effect. This is bounded task sequencing, not unrestricted autonomy.

`POST /api/agents/plan` (engineering or manager, bearer session) body:
```json
{"goal":"Verify conversion","confirm":true,"tasks":[{"id":"convert","capabilityId":"TITAN-0116","input":{"value":2.5,"from":"km","to":"m"},"requires":[]}]}
```
Returns a proposal-only receipt including validated config, model, digests, latency and scope. If Ollama is unavailable, the operation fails closed. No implicit fallback, payment or execution.

`POST /api/research/run` existing role-protected contract, `{"id":"TITAN-0118","input":{...}}`, catalog available through `GET /api/research`. Source: src/verification.mjs. Tests: tests/research.test.mjs; tests/agent-planner.test.mjs.

## Reproduction

Node 24+, existing Python dependencies and operator-local configuration. Run:
```sh
npm test
npm run test:ml
npm run registry
npm run test:browser:batch04
```
Chromium requires Playwright installed with a functioning browser; set TITAN_CHROMIUM to an existing compatible executable if needed. Browser script uses a disposable SQLite fixture with providers disabled, validates calculation, chart, failure state and layout widths. Run previous independent Mac provider and PostgreSQL validation commands in docs/POSTGRES-RUNTIME.md and docs/V3-batch03.md as appropriate. Do not run recovery drills against a production target without the existing explicit confirmation and disposable target controls.

Evidence files: evidence/v3-batch04/node-tests.log, python-tests.log, research-tests.log, baseline logs, browser.log (failed launch evidence), audit-summary.json and capability-audit.json. `npm run audit:batch04` regenerates the registry evidence using the captured full Node log; replace the log with a fresh passing test run if rerunning audit.
