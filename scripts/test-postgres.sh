#!/bin/sh
set -eu
: "${TITAN_TEST_POSTGRES_DSN:?Dedicated disposable PostgreSQL DSN required}"
case "${TITAN_TEST_POSTGRES_CONFIRM:-}" in YES_DISPOSABLE_DATABASE) ;; *) echo 'Refusing: explicitly confirm fresh disposable database' >&2; exit 2;; esac
command -v psql >/dev/null || { echo 'psql unavailable; PostgreSQL tests NOT RUN' >&2; exit 127; }
# Never run on production. Schema setup is not idempotent and deliberately fails on existing objects.
psql -X -v ON_ERROR_STOP=1 "$TITAN_TEST_POSTGRES_DSN" -f postgres/schema-v5.sql
psql -X -v ON_ERROR_STOP=1 "$TITAN_TEST_POSTGRES_DSN" -f postgres/test-rls.sql
