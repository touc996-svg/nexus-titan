#!/bin/sh
# Isolated streaming replica and fenced promotion drill. No production endpoints or automatic live failover.
set -eu
test "${TITAN_PG_FAILOVER_CONFIRM:-}" = YES_DISPOSABLE_FAILOVER || { echo 'Explicit disposable failover confirmation required' >&2; exit 1; }
test -n "${TITAN_PG_BIN:-}" || { echo 'Set TITAN_PG_BIN' >&2; exit 1; }
export PATH="$TITAN_PG_BIN:$PATH"
for binary in initdb pg_ctl psql pg_basebackup; do command -v "$binary" >/dev/null; done
umask 077
D=$(mktemp -d /tmp/titan-failover.XXXXXX)
cleanup(){
 if test -f "$D/standby/postmaster.pid"; then pg_ctl -D "$D/standby" -m fast -w stop >/dev/null || return; fi
 if test -f "$D/primary/postmaster.pid"; then pg_ctl -D "$D/primary" -m fast -w stop >/dev/null || return; fi
 rm -rf -- "$D"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
mkdir "$D/s"
initdb -D "$D/primary" -U titan_failover_admin --locale=C --auth-local=trust --auth-host=scram-sha-256 >/dev/null
cat >> "$D/primary/postgresql.conf" <<EOF
listen_addresses = ''
port = 55444
unix_socket_directories = '$D/s'
unix_socket_permissions = 0700
wal_level = replica
max_wal_senders = 5
wal_keep_size = '128MB'
EOF
pg_ctl -D "$D/primary" -l "$D/primary.log" -w start >/dev/null
query(){ psql -X -A -t -v ON_ERROR_STOP=1 -h "$D/s" -p "$1" -U titan_failover_admin -d postgres -c "$2"; }
query 55444 "CREATE TABLE failover_markers(value text PRIMARY KEY); INSERT INTO failover_markers VALUES ('before-backup')" >/dev/null
pg_basebackup -h "$D/s" -p 55444 -U titan_failover_admin -D "$D/standby" -X stream -R --checkpoint=fast
cat >> "$D/standby/postgresql.conf" <<EOF
port = 55445
hot_standby = on
EOF
pg_ctl -D "$D/standby" -l "$D/standby.log" -w start >/dev/null
query 55444 "INSERT INTO failover_markers VALUES ('replicated-before-fence')" >/dev/null
n=0
until test "$(query 55445 "SELECT count(*) FROM failover_markers WHERE value='replicated-before-fence'" 2>/dev/null || true)" = 1; do
 n=$((n+1)); test "$n" -le 60 || { echo 'Replication timeout' >&2; exit 1; }; sleep 1
done
test "$(query 55445 'SELECT pg_is_in_recovery()')" = t
test "$(query 55444 "SELECT count(*) FROM pg_stat_replication WHERE state='streaming'")" = 1
# A health-only promotion is insufficient: reject while the original leader accepts SQL.
fenced(){
 status=0
 pg_ctl -D "$D/primary" status >/dev/null 2>&1 || status=$?
 test "$status" = 3 && test ! -e "$D/primary/postmaster.pid" && ! query 55444 'SELECT 1' >/dev/null 2>&1
}
if fenced; then echo 'Fence check incorrectly permitted a running primary' >&2; exit 1; fi
start_ms=$(node -e 'console.log(Date.now())')
# In the disposable fixture only: stop the original leader and verify its process and socket are gone.
pg_ctl -D "$D/primary" -m fast -w stop >/dev/null
status=0
pg_ctl -D "$D/primary" status >/dev/null 2>&1 || status=$?
test "$status" = 3
test ! -e "$D/primary/postmaster.pid"
fenced || { echo "Unsafe leader still available; refusing promotion" >&2; exit 1; }
# Deterministic automated promotion after explicit fencing, not a split-brain-prone health-only algorithm.
pg_ctl -D "$D/standby" -w -t 60 promote >/dev/null
test "$(query 55445 'SELECT pg_is_in_recovery()')" = f
query 55445 "INSERT INTO failover_markers VALUES ('after-promotion')" >/dev/null
test "$(query 55445 'SELECT string_agg(value,'"'|'"' ORDER BY value) FROM failover_markers')" = 'after-promotion|before-backup|replicated-before-fence'
fenced || { echo "Old primary is no longer fenced" >&2; exit 1; }
end_ms=$(node -e 'console.log(Date.now())')
printf '{"failoverElapsedMs":%s,"replicatedMarkersLost":0,"scope":"controlled SQL fence-to-write; not application RTO or production RPO"}\n' "$((end_ms-start_ms))"
echo 'PASS: actual streaming standby, verified leader fencing, automated promotion and post-failover writes. No production cluster, automatic failure detection, client reroute or HA claim.'
