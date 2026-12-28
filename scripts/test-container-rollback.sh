#!/bin/sh
set -eu
test "${TITAN_CONTAINER_ROLLBACK_CONFIRM:-}" = YES_DISPOSABLE_VOLUME || { echo 'Explicit disposable container/volume confirmation required'; exit 2; }
test "$#" -eq 2 || { echo 'Usage: prior-local-tag candidate-local-tag'; exit 2; }
old=$(docker image inspect --format '{{.Id}}' "$1")
new=$(docker image inspect --format '{{.Id}}' "$2")
test "$old" != "$new"
printf '{"candidateImageId":"%s","baselineImageId":"%s"}\n' "$new" "$old"
vol=$(docker volume create)
container=
cleanup(){ if test -n "$container"; then docker rm -f "$container" >/dev/null 2>&1 || true; fi; docker volume rm "$vol" >/dev/null 2>&1 || true; }
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
key=$(node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))')
password=$(node -e 'console.log(require("node:crypto").randomBytes(16).toString("hex"))')
boot(){
 container=$(docker run -d --pull never --network none --read-only --cap-drop ALL --security-opt no-new-privileges --memory 1g --cpus 2 --tmpfs /tmp:rw,nosuid,nodev,noexec,size=128m -v "$vol:/app/data" -e TITAN_KEY="$key" -e TITAN_REQUIRE_MFA=0 "$1")
 n=0
 until docker exec "$container" node -e 'fetch("http://127.0.0.1:8080/health").then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))' >/dev/null 2>&1; do
 n=$((n+1));test "$n" -le 40 || exit 1;sleep 1
 done
 test "$(docker exec "$container" id -u)" = 1000
}
stop(){ docker stop "$container" >/dev/null;docker rm "$container" >/dev/null;container=; }
probe(){ docker exec -e TITAN_ROLLOVER_PASSWORD="$password" -e TITAN_ROLLOVER_MODE="$1" "$container" node --input-type=module -e "$(cat scripts/container-rollover-probe.mjs)"; }
boot "$old"
docker exec -e TITAN_TENANT=rollover -e TITAN_USERNAME=manager -e TITAN_PASSWORD="$password" "$container" node scripts/bootstrap.mjs >/dev/null
first=$(probe seed)
stop
boot "$new"
second=$(probe candidate)
stop
# Same disposable volume, wrong runtime key must fail startup before availability.
wrong=$(node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))')
container=$(docker run -d --pull never --network none --read-only --cap-drop ALL --security-opt no-new-privileges --memory 1g --cpus 2 --tmpfs /tmp:rw,nosuid,nodev,noexec,size=128m -v "$vol:/app/data" -e TITAN_KEY="$wrong" -e TITAN_REQUIRE_MFA=0 "$new")
n=0
while test "$(docker inspect --format '{{.State.Running}}' "$container")" = true; do
 n=$((n+1)); test "$n" -le 20 || { echo 'Wrong runtime key did not fail closed' >&2; exit 1; }; sleep 1
done
test "$(docker inspect --format '{{.State.ExitCode}}' "$container")" != 0
docker logs "$container" 2>&1 | grep -F "wrong_key" >/dev/null || { echo "Expected wrong-key startup rejection not observed" >&2; exit 1; }
# Do not display ephemeral fixture secrets.
if docker logs "$container" 2>&1 | grep -F "$wrong" >/dev/null; then echo 'Secret leaked into logs' >&2; exit 1; fi
docker rm "$container" >/dev/null; container=; unset wrong
printf '{"capabilityId":"TITAN-0256","correctKeyBooted":true,"wrongKeyDenied":true,"secretNotLogged":true}
'
boot "$old"
third=$(probe rollback)
stop
printf '%s\n%s\n%s\n' "$first" "$second" "$third"
printf '%s\n%s\n%s\n' "$first" "$second" "$third" | python3 -c 'import sys,json; rows=[json.loads(x) for x in sys.stdin]; assert len(rows)==3 and len({r["artifact"] for r in rows})==1 and all(r["classification"]==1 and r["auditInvalid"]==0 for r in rows); print("PASS: real local image rollback, same persisted trained model and verified inference/audit; synthetic volume only.")'

printf '{"capabilityId":"TITAN-0254","sameDisposableVolume":true,"persistedModelAndAudit":true}
'
printf '{"capabilityId":"TITAN-0274","oldCandidateOld":true,"sameArtifact":true,"verifiedInference":true,"auditValid":true}
'
