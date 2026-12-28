#!/bin/sh
set -eu
: "${TITAN_TEST_POSTGRES_DSN:?Fresh dedicated staging PostgreSQL DSN required}"
[ "${TITAN_PG_IMPORT_CONFIRM:-}" = YES_DISPOSABLE_DATABASE ] || { echo 'Refusing: only disposable staging database allowed' >&2; exit 2; }
[ "$#" -eq 1 ] || { echo 'Usage: pg-import.sh /path/to/export.sql' >&2; exit 2; }
command -v psql >/dev/null || { echo 'psql unavailable; PostgreSQL import NOT RUN' >&2; exit 127; }
# Source must have been produced by pg-export.mjs. SQL includes its own transaction and empty-target checks.
psql -X -v ON_ERROR_STOP=1 "$TITAN_TEST_POSTGRES_DSN" -f "$1"
