#!/bin/sh
# No registry push or cloud service; consumes local build capacity and pulls base dependencies.
set -eu
command -v docker >/dev/null
tag="nexus-titan-acceptance:$(git rev-parse --short HEAD)"
container=
cleanup() { if test -n "$container"; then docker rm -f "$container" >/dev/null 2>&1 || true; fi; }
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
docker build --pull -t "$tag" .
# Ephemeral isolated container; no production secrets and no published ports.
key=$(node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))')
container=$(docker run -d --network none --read-only --cap-drop ALL --security-opt no-new-privileges --memory 1g --cpus 2 --tmpfs /tmp:rw,nosuid,nodev,noexec,size=128m --tmpfs /app/data:rw,nosuid,nodev,noexec,size=128m,uid=1000,gid=1000 -e TITAN_KEY="$key" -e TITAN_REQUIRE_MFA=1 "$tag")
unset key
n=0
until docker exec "$container" node -e "fetch('http://127.0.0.1:8080/health').then(async r=>{const b=await r.json();if(!r.ok||b.status!=='ok')process.exit(1)}).catch(()=>process.exit(1))" >/dev/null 2>&1; do
 n=$((n+1)); test "$n" -le 40 || { docker logs "$container" >&2; exit 1; }; sleep 1
done
test "$(docker exec "$container" id -u)" != 0
test "$(docker inspect --format '{{.HostConfig.ReadonlyRootfs}}' "$container")" = true
test "$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$container")" = none
echo 'PASS: real image build and nonroot/network-isolated/read-only runtime health check; not an image vulnerability scan or cluster deployment.'
# The scanner is independently installed/pinned by operator or CI; fail if a requested scan cannot run.
if test "${TITAN_CONTAINER_SCAN:-NO}" = YES; then
 command -v trivy >/dev/null
 sh scripts/scan-container.sh "$tag" evidence/priority-closeout/security/image
fi
