# Render Free demonstration (synthetic data, no production certification)

Baseline: 36a95f8; 350 local evidence links preserved. This is a separate cloud
demo profile, not a change to the local/private staging guard. Use only the
already dedicated Neon synthetic project `nexus-titan-staging`, not a personal
or production database. The same direct runtime role, strict hostname/CA/TLS
and SCRAM-PLUS checks, forced RLS, least-privilege role checks, encrypted sentinel
and mandatory administrative MFA remain. The demo also requires the exact
Render-provided external hostname, HTTPS proxy header and same-origin POSTs,
keeps CSP, and denies configuration of additional TITAN providers. Never
upload real data. Stop any local 8084 staging worker before running the demo.
The private local 8083 workspace is unrelated and remains untouched.

## 1. Verify $0 billing and start native AMD64 acceptance

GitHub standard hosted runners for private repos use the included account quota.
Check GitHub Billing and licensing: remaining Actions allowance, hard spending
stop ($0 additional), and sufficient artifact quota. Do not enable paid Actions,
larger runners, or paid packages. GHCR container storage/bandwidth is currently
free per GitHub; verify the new package is private. Keep `TITAN_CI_ENABLED`
unset unless separately desired; the existing CI is not needed for this run.

Apply the supplied patch, and use branch `titan-render-demo`. Only after
verifying the free billing conditions, set the repo Actions variable
`TITAN_RENDER_FREE_CI=YES_FREE_QUOTA_ONLY` (Settings > Secrets and variables >
Actions > Variables, or the authenticated GitHub CLI). Push a commit containing
`[free-amd64]` to trigger the workflow on the new branch; no merge required.
The workflow builds the historical rollback image locally only, then uses the
existing complete Rocky acceptance script, which performs host regressions,
runtime isolation, ML regressions, the unfiltered Trivy scan, strict CVE
continuity and rollback. The exact accepted AMD64 image is pushed only after
all gates pass. The workflow pulls the immutable digest back and checks it
matches the accepted local image configuration. An unsuccessful or unavailable
runner means no promotion. Build time varies. Do not retry with relaxed gates.

Use the successful Actions summary or `render-image.txt` artifact for the exact
`ghcr.io/...@sha256:...` image reference. Do not use a floating tag. The Mac
ARM64 acceptance is preserved but is not AMD64 evidence. Disable the opt-in
variable after the one run. Check the actual report; no public deployment happens
as part of this workflow.

## 2. Render dashboard, without new paid resources

[Render dashboard](https://dashboard.render.com/): New > Web Service >
Existing Image. Paste the exact verified digest. For a private GHCR package,
use the owner's GitHub username and a minimally scoped classic PAT with
`read:packages` and access to that package, stored in Render Registry Credentials.
Never paste credentials into chat or Git. Choose the **Free** instance (not a
paid plan), no disk, no worker service, no custom domain. Health Check Path:
`/health`. Use the current Render-assigned port; the server reads `PORT` and binds
`0.0.0.0`. The built-in `RENDER`, `RENDER_EXTERNAL_HOSTNAME` and
`RENDER_EXTERNAL_URL` must match; no custom domain or preview deployment.

Environment variables (values below are deliberately not secrets):
- `TITAN_DB_BACKEND=postgresql-neon-render-demo`
- `TITAN_RENDER_DEMO_CONFIRM=YES_SYNTHETIC_RENDER_DEMO`
- `NODE_ENV=production`
- `TITAN_HOST=0.0.0.0`
- `TITAN_REQUIRE_MFA=1`
- `TITAN_INLINE_WORKER=1`
- `OPENBLAS_NUM_THREADS=1`
- `TITAN_NEON_RUNTIME_PASSWORD`: the existing **synthetic staging** runtime password.
- `TITAN_KEY`: the existing dedicated synthetic Neon staging sentinel key. Never
  use the local workspace root key, admin DB URL or real-data credentials.
  Verify staging via `bash scripts/neon-staging.sh verify` before using its
  runtime configuration. If setup is incomplete, follow docs/NEON-STAGING.md
  first. Do not regenerate the key for an existing sentinel.

For the existing staging state file, use one clipboard command at a time from
your private Mac terminal, paste only into the respective Render secret input,
then clear your clipboard. No secret is printed to Terminal:
```bash
node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(require("os").homedir()+"/.nexus-titan-neon-staging/runtime.json")).key)' | pbcopy
node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(require("os").homedir()+"/.nexus-titan-neon-staging/runtime.json")).password)' | pbcopy
printf '' | pbcopy
```
The environment keeps external AI, media-provider, GPU and connector config
disabled. Do not add extra TITAN variables. No public signup. Use the synthetic
`titan-staging / staging-engineer` account; manager-only operations require a
separately enrolled synthetic manager and MFA and must not be bypassed.

## 3. Cloud acceptance before recording

Only deploy the exact passed digest. Verify the actual public HTTPS /health
shows `{"status":"ok","schema":5,"database":"postgresql"}`, then browser login,
CSP, unauthenticated denial, wrong-password denial, engineer authorization,
model training/inference and persisted model after restart. Do not expose
tokens, credentials or personal data in the video. If an ingress header,
TLS/channel binding, database role, memory limit or health probe fails, stop
the demo instead of relaxing controls. No success claim until observed.
Free Render instances can spin down and filesystem changes are ephemeral;
database-backed artifacts persist in the separate Neon staging project.
The 512 MB free runtime is not suitable for every model/hardware workload.
Local Ollama, physical media and GPU demos remain local. No claim of independent
production or cloud security certification; retire the demo service after the
recording if desired.

Official references: https://render.com/docs/deploying-an-image ,
https://render.com/docs/environment-variables , https://render.com/docs/health-checks ,
https://render.com/docs/free , https://docs.github.com/en/billing/concepts/product-billing/github-actions ,
https://docs.github.com/en/billing/concepts/product-billing/github-packages .

## AMD64 failure 143 — bounded diagnostic retry

The first native runner was terminated with exit 143 (SIGTERM): last visible
SQLite test `without_rowid7.test` at 09:51:05 UTC and termination at 10:28:15
UTC. This does not prove which process was blocked or why the outer job
terminated. SQLite's next alphabetical tests include a deliberate write-crash
regression. Ubuntu's external crash collector can intercept a child even with
a zero core-file limit. The retry sets a zero core-file limit inside the RPM
build and temporarily uses a conventional core filename on the disposable
GitHub-hosted runner, restoring its previous core pattern at step exit.
No application security policy is changed. All original vendor RPM `%check`
tests, application regressions, Trivy and strict historical CVE checks still
must succeed. A 60-second heartbeat records process state, memory and disk
without process arguments or environment secrets so a stall is diagnosable.
This is a proposed environmental mitigation, not proof the first failure was
caused by crash collection. The retry has not been executed locally; the
workspace has no Docker runner. Check the remaining free quota before pushing
a new `[free-amd64]` commit. Do not deploy if any gate fails.

References: https://ubuntu.com/project/docs/contributors/debugging/apport/ ;
https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-cancellation .
