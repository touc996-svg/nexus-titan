# TITAN local PostgreSQL operations and CI

The persistent local PostgreSQL cutover reported a successful actual Mac
migration and startup at port 8083. This adds protected backup, recovery-drill,
health status and opt-in CI tooling; it does not change the database schema or
claim production cloud readiness.

## Actual local backup

Run from the updated TITAN checkout. PostgreSQL must be running in the
dedicated local workspace. This does not connect to the old SQLite database,
another PostgreSQL service, ΩMEGA or a cloud provider.

```sh
export TITAN_PG_BIN="$(brew --prefix postgresql@17)/bin"
node scripts/local-postgres-recovery.mjs backup
node scripts/local-postgres-recovery.mjs verify
TITAN_PG_DRILL_CONFIRM=YES_PRIVATE_DISPOSABLE_RESTORE \
  node scripts/local-postgres-recovery.mjs drill
node scripts/local-postgres-recovery.mjs status
```

`backup` uses a consistent PostgreSQL custom archive, verifies its table-data
catalog and seals it in an authenticated AES-256-GCM envelope. Only encrypted
backup files are written to the private `~/.nexus-titan-postgres/backups`
directory. Archive plaintext includes the original TITAN encryption key
inside the encrypted envelope so restored application records can be opened.
A separately generated owner-only 256-bit `backup-key` lives in
`~/.nexus-titan-postgres`. Keep secure offline copies of both the encrypted
backups and backup key, separately, using trusted storage. Do not put either
key, the backups, database files or recovery diagnostics in Git or chat.
Same-machine permissions/encryption are not a complete off-device
disaster-recovery or full-disk protection solution. The local pilot bounds
each compressed pg_dump archive to 64 MiB, fails if the archive exceeds that
bound, and does not silently truncate. No retention is applied automatically:
monitor local space and preserve verified backups according to the operator's
retention policy.

`verify` authenticates the envelope and checks the real PostgreSQL archive TOC.
`drill` additionally restores the chosen archive in a **fresh separate local
PostgreSQL cluster** with private Unix socket and a newly generated runtime
password, revokes the restored old sessions/recovery tokens, verifies tenant
RLS/startup, encryption sentinel and audit receipts, and reports observed row
counts. It does not replace or write the live database, run queued jobs,
or connect to an external inference provider. A private receipt identifies the
specific archive digest. A failed or interrupted drill can leave a private
scratch cluster; inspect the reported location and stop it safely before
removal. A successful drill removes the scratch cluster. An actual cutover to
a recovered production instance remains a separately authorized operation.

`status` checks the running dedicated cluster and loopback HTTP readiness,
the authentication and age of the latest backup, and whether a drill receipt
exists for that digest. It exits nonzero on unavailable health, missing/invalid
backup or backup older than 36 hours. A new backup has no restore receipt until
tested; a prior receipt is not proof that every future snapshot is valid.

## Optional daily backup on the Mac

Only after the initial backup and drill pass:

```sh
TITAN_BACKUP_SCHEDULE_CONFIRM=YES_LOCAL_ONLY \
  node scripts/local-postgres-recovery.mjs schedule
plutil -lint "$HOME/Library/LaunchAgents/com.nexus.titan.postgres-backup.plist"
launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/com.nexus.titan.postgres-backup.plist"
launchctl print "gui/$(id -u)/com.nexus.titan.postgres-backup"
```

This is a local LaunchAgent at 03:15. It only works while the Mac user session,
required binaries/repository and dedicated cluster are available. It does not
automatically start a stopped cluster or send data anywhere. Inspect
`~/.nexus-titan-postgres/scheduled-backup.log` privately and monitor status.
To disable: `launchctl bootout "gui/$(id -u)/com.nexus.titan.postgres-backup"`.
Scheduling does not delete older backups. The scheduler configuration is not
overwritten if it already exists. Test the scheduled run on the real Mac.

## CI acceptance workflow

The checked-in GitHub Actions workflow is gated by the repository variable
`TITAN_CI_ENABLED=YES`; it allocates no hosted runner by default. On a private
repository, verify the allowance, billing settings and desired cost control
before enabling it. The user can then opt in through repository settings and
push the next change. All fixture secrets are generated locally; no personal
database, Ollama server, cloud provider keys, or real hardware required.
Node/Python/registry suites, actual disposable PostgreSQL integration including
authenticated archive verification and restore, and real Chromium regression
workflows are jobs in the gate. PostgreSQL 16 is used on the Linux runner;
the Mac data cutover was on 17. Native local Ollama/Nomic and physical
microphone/camera still require distinct Mac acceptance. Nothing deploys or
publishes a service. GitHub Actions itself has not been run by this delivery.
The old browser smoke test uses locator assertions rather than eval to retain
the real CSP, consistent with the already validated V2.1 fix.

## Validation limits

The backup codec has actual authenticated round-trip and negative tamper tests
in the Node suite. The extended real PostgreSQL fixture and actual Mac
persistent backup/restore drill must run against PostgreSQL, not a simulated
result. The local PostgreSQL pilot remains loopback-only; moving it remotely
requires additional async runtime/deployment/security engineering.
