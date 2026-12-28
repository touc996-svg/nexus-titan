# TITAN — native PostgreSQL runtime (local cutover pilot)

This patch is independent of ΩMEGA and retains the existing SQLite development path. It adds an opt-in **actual application database backend**, not a registry-count change. PostgreSQL access uses node-postgres (`pg`, pinned 8.16.3), a bounded worker-thread bridge preserving the existing synchronous repository contract, and one pinned database session per application process. It is not an asynchronous high-throughput database implementation. Main-thread calls wait for bounded database responses. Do not expose this pilot publicly or run it in production mode. A later asynchronous refactor, load testing, HA, TLS/remote connection handling, deployment and independent security acceptance remain required.

## What this implements

- Opt-in backend selection for startup, worker, bootstrap, MFA and trusted recovery scripts. SQLite remains the default; a failed PostgreSQL startup never silently falls back.
- Immutable `session_user` to tenant mapping via the existing RLS schema. One TITAN application/worker process is scoped to one provisioned tenant. Different tenants use distinct PostgreSQL login roles. The database role is not the provisioning administrator.
- Deny superuser, BYPASSRLS, role/database creation, elevated role membership, table/schema ownership, metadata access, audit mutation privilege and missing/disabled/unenforced RLS at startup. The existing RLS policy and database administrator are trusted. PostgreSQL must be locally provisioned on a private Unix socket.
- Bound SQL parameters, explicit transaction isolation, per-tenant advisory transaction lock preserving the current serialized write model, no nested asynchronous transaction callbacks, bounded wait/timeout and fail-closed connection handling. Original SQLite ciphertext format and audit HMAC format remain unchanged.
- Explicit readiness response for PostgreSQL and an actual backend field in the operational overview.
- A real, opt-in local test creates a disposable isolated PostgreSQL cluster on a private Unix socket with synthetic rows only. It exports genuine SQLite data including a trained artifact, imports and checks row counts, tests RLS/role/key/rollback guards, drives the same HTTP runtime and worker through model training, publication, prediction, mission and agent execution, validates audit receipts, and exercises pg_dump/pg_restore. Test cluster authentication uses local trust on a private directory solely for the synthetic fixture; this is not a production authentication configuration.

## Mac acceptance: run this first

From the updated TITAN repository:
```sh
npm install --include=optional
npm ls pg
export TITAN_PG_BIN="$(brew --prefix postgresql@17)/bin"
TITAN_PG_TEST_CONFIRM=YES_DISPOSABLE_DATABASE npm run test:postgres:runtime
```

The script generates its own key and password in memory, automatically starts and stops a fresh temporary local PostgreSQL cluster, and removes the synthetic files after a clean shutdown. It does **not** use your existing TITAN SQLite file, existing PostgreSQL service, credentials or ΩMEGA. Don't run it as root. The actual PostgreSQL integration and driver are not available in the delivery environment; a real pass on the Mac is required before making a live data cutover claim. Do not commit its temporary SQL export, key or backup.

## Runtime configuration (after demonstrated synthetic acceptance)

Provision a new dedicated database using `postgres/schema-v5.sql` and `postgres/runtime-v5.sql` as an independently authorized administrator, import a verified private SQLite snapshot using the existing offline export/import scripts, and create a least-privileged distinct login role for the imported tenant with the group grant and `titan.tenant_role_map` entry. Supply the original SQLite encryption key separately. Do not connect to an existing ΩMEGA database. Do not point the application at the provisioning role. Do not run the provisioning SQL twice.

Example environment **names** (replace all placeholder values privately), in the TITAN server and worker shells:

```sh
export TITAN_DB_BACKEND=postgresql
export TITAN_PG_LOCAL_CONFIRM=YES_DEDICATED_TITAN_DATABASE
export TITAN_PG_HOST=/absolute/private/postgres/socket
export TITAN_PG_PORT=5432
export TITAN_PG_DATABASE=titan_dedicated
export TITAN_PG_USER=titan_tenant_login
export TITAN_PG_TENANT=titan-demo
# TITAN_KEY and, if required, TITAN_PG_PASSWORD from private configuration.
export TITAN_HOST=127.0.0.1
npm start
```

Under PostgreSQL, tenant provisioning is administrative and separate. Application bootstrap may only create users for the already mapped tenant. The PostgreSQL backend is deliberately blocked when NODE_ENV=production or a public bind is requested. Do not set NODE_ENV=production to try to bypass a local issue. Application backups still have a SQLite-specific command; PostgreSQL backups need an authorized, encrypted pg_dump/pg_restore workflow including session/recovery revocation, integrity checks, retention and access controls. The synthetic test exercises dump/restore but does not certify an operator backup plan.

## Delivery validation

Existing 94 Node + 12 Python tests are retained. Three new local tests cover SQL conversion/binding, configuration and cryptographic-format preservation. No independent production acceptance and no new capability evidence links claimed. The real PostgreSQL runtime integration is provided as a runnable acceptance gate, not reported as passed.
