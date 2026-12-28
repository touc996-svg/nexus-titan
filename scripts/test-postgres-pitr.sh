#!/bin/sh
# Actual PostgreSQL PITR drill: disposable local source, archive, base backup and restored cluster.
# Never accepts a DSN or uses existing data; no cloud resources or production restore.
set -eu
test "${TITAN_PG_PITR_CONFIRM:-}" = YES_DISPOSABLE_PITR || { echo 'Explicit disposable PITR confirmation required' >&2; exit 1; }
test -n "${TITAN_PG_BIN:-}" || { echo 'Set TITAN_PG_BIN to PostgreSQL binary directory' >&2; exit 1; }
export PATH="$TITAN_PG_BIN:$PATH"
for binary in initdb pg_ctl psql pg_basebackup; do command -v "$binary" >/dev/null; done
umask 077
D=$(mktemp -d /tmp/titan-pitr.XXXXXX)
cleanup() {
  if test -f "$D/restore/postmaster.pid"; then pg_ctl -D "$D/restore" -m fast -w stop >/dev/null || return; fi
  if test -f "$D/source/postmaster.pid"; then pg_ctl -D "$D/source" -m fast -w stop >/dev/null || return; fi
  rm -rf -- "$D"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
mkdir "$D/socket" "$D/archive"
initdb -D "$D/source" -U titan_pitr_admin --locale=C --auth-local=trust --auth-host=scram-sha-256 >/dev/null
cat >> "$D/source/postgresql.conf" <<EOF
listen_addresses = ''
port = 55442
unix_socket_directories = '$D/socket'
unix_socket_permissions = 0700
wal_level = replica
archive_mode = on
archive_command = 'test ! -f $D/archive/%f && cp %p $D/archive/%f || test -f $D/archive/%f && cmp %p $D/archive/%f'
EOF
pg_ctl -D "$D/source" -l "$D/source.log" -w start >/dev/null
query() { psql -X -A -t -v ON_ERROR_STOP=1 -h "$D/socket" -p "$1" -U titan_pitr_admin -d postgres -c "$2"; }
query 55442 'CREATE TABLE pitr_markers(value text PRIMARY KEY); INSERT INTO pitr_markers VALUES ('"'"'base'"'"');' >/dev/null
pg_basebackup -h "$D/socket" -p 55442 -U titan_pitr_admin -D "$D/restore" -X stream --checkpoint=fast
query 55442 "INSERT INTO pitr_markers VALUES ('before-target')" >/dev/null
segment=$(query 55442 "SELECT pg_walfile_name(pg_create_restore_point('titan_acceptance_target'))")
query 55442 "INSERT INTO pitr_markers VALUES ('after-target')" >/dev/null
query 55442 'SELECT pg_switch_wal()' >/dev/null
n=0
while ! test -s "$D/archive/$segment" || ! test -f "$D/source/pg_wal/archive_status/$segment.done"; do
  n=$((n+1)); test "$n" -le 60 || { echo 'WAL archival timeout' >&2; exit 1; }; sleep 1
done
pg_ctl -D "$D/source" -m fast -w stop >/dev/null
# The base backup is standalone. Recovery reads the archived WAL through restore_command.
cat >> "$D/restore/postgresql.conf" <<EOF
port = 55443
archive_mode = off
restore_command = 'cp $D/archive/%f %p'
recovery_target_name = 'titan_acceptance_target'
recovery_target_action = 'promote'
EOF
touch "$D/restore/recovery.signal"
pg_ctl -D "$D/restore" -l "$D/restore.log" -w -t 60 start >/dev/null
n=0
while test "$(query 55443 'SELECT pg_is_in_recovery()' 2>/dev/null || true)" != f; do
  n=$((n+1)); test "$n" -le 60 || { cat "$D/restore.log" >&2; exit 1; }; sleep 1
done
test "$(query 55443 'SELECT string_agg(value,'"'|'"' ORDER BY value) FROM pitr_markers')" = 'base|before-target'
echo 'PASS: actual WAL archive, physical base backup, named recovery target and promotion; post-target committed marker excluded. Not automatic failover or continuous production PITR.'
