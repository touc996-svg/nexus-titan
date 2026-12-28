# Priority 350 — macOS compatibility correction

Applies after the Priority Final 320 consolidated patch. No database migration,
model artifact change, dependency change, new capability ID, or test removal.

## Reported macOS run

User-provided output: Node 313/316, Python 12/12; Chromium budgeted workload,
report download/deletion, scenario decomposition and responsive layout passed;
disposable PostgreSQL runtime, RLS, key rotation, encrypted backup and restore
passed. These are user-reported results for the preceding revision, not a new
independent run of this correction.

## Corrections

- TITAN-0265 and TITAN-0275: compare canonical physical Git roots. macOS
  temporary folders can have logical and physical paths that differ (e.g.
  /var and /private/var). The check still rejects non-root and unrelated
  repositories. The test now also exercises a root symlink.
- TITAN-0196: recognize the server entrypoint using decoded canonical filesystem
  paths. Exercise invocation through a symlink containing a space. Explicitly
  allowlist the child environment to avoid inheriting live provider, tracing,
  worker or other settings. Assert the specific missing/wrong key failures
  as well as actual HTTP health and secret non-disclosure. Fail promptly if the
  server exits before opening its listener. The exact reason for the prior Mac
  startup failure is not established by the supplied log.
- Preserve existing test counts and assertions; no timeout increase, security
  relaxation, or fabricated evidence.

Local targeted execution: 7/7 pass, plus TITAN-0196 independently passed with
an invalid inherited OTLP endpoint and inline-worker setting. Python 12/12.
Registry: 320/350 local evidence links, 30 incomplete priorities, 650 backlog,
1,000 IDs; zero independently release-accepted.

## Re-run on macOS

```sh
node --test tests/priority-final-evidence.test.mjs tests/priority-final-tls.test.mjs
npm test
npm run test:ml
npm run registry
npm run test:browser:priority-final
export TITAN_PG_BIN="$(brew --prefix postgresql@17)/bin"
TITAN_PG_TEST_CONFIRM=YES_DISPOSABLE_DATABASE npm run test:postgres:runtime
```

No production deployment or paid resource provisioned.

Full local Linux regression after correction: Node 315/316, 0 skipped.
The sole failure is the pre-existing unavailable optional WebAuthn dependency
`@levischuck/tiny-cbor` (ERR_MODULE_NOT_FOUND); all three Mac-reported failing
tests passed. Combined Node and ML: 327/328. New Mac acceptance is pending.
