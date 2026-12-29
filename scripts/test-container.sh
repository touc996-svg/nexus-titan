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
docker build --pull --no-cache -t "$tag" .
image_id=$(docker image inspect --format '{{.Id}}' "$tag")
# Ephemeral isolated container; no production secrets and no published ports.
key=$(node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))')
container=$(docker run -d --pull never --network none --read-only --cap-drop ALL --security-opt no-new-privileges --memory 1g --cpus 2 --tmpfs /tmp:rw,nosuid,nodev,noexec,size=128m --tmpfs /app/data:rw,nosuid,nodev,noexec,size=128m,uid=1000,gid=1000 -e TITAN_KEY="$key" -e TITAN_REQUIRE_MFA=1 "$image_id")
unset key
n=0
until docker exec "$container" node -e "fetch('http://127.0.0.1:8080/health').then(async r=>{const b=await r.json();if(!r.ok||b.status!=='ok')process.exit(1)}).catch(()=>process.exit(1))" >/dev/null 2>&1; do
 n=$((n+1)); test "$n" -le 40 || { docker logs "$container" >&2; exit 1; }; sleep 1
done
test "$(docker exec "$container" id -u)" = 1000
docker exec "$container" node --input-type=module -e 'import fs from "node:fs";import assert from "node:assert/strict";assert.throws(()=>fs.writeFileSync("/app/forbidden-probe","x"),e=>["EROFS","EACCES"].includes(e.code));fs.writeFileSync("/app/data/acceptance-write","isolated");assert.equal(fs.readFileSync("/app/data/acceptance-write","utf8"),"isolated");fs.unlinkSync("/app/data/acceptance-write")'
printf '{"capabilityId":"TITAN-0252","imageBuilt":true,"health":200}\n'
printf '{"capabilityId":"TITAN-0253","uid":1000,"rootWriteDenied":true,"dataWriteAllowed":true}\n'
test "$(docker inspect --format '{{.HostConfig.ReadonlyRootfs}}' "$container")" = true
test "$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$container")" = none
test "$(docker exec "$container" id -g)" = 1000
# Real runtime privilege check, not only Docker configuration declarations.
docker exec "$container" node --input-type=module -e 'import assert from "node:assert/strict";import {readFileSync} from "node:fs";for(const p of ["/proc/1/status","/proc/self/status"]){const s=readFileSync(p,"utf8");assert.match(s,/^NoNewPrivs:\s+1$/m);for(const k of ["CapInh","CapPrm","CapEff","CapBnd","CapAmb"])assert.match(s,new RegExp("^"+k+":\\s+0+$","m"));}console.log(JSON.stringify({noNewPrivileges:true,allCapabilitySetsZero:true,scope:"actual PID 1 and diagnostic process; not a util-linux library fix"}))'

docker exec "$container" sh /usr/local/share/titan/ubuntu-security-floors.sh
docker exec -e OPENBLAS_NUM_THREADS=1 "$container" /opt/titan-venv/bin/python -m unittest ml.test_engine -v
docker exec "$container" node scripts/container-runtime-inventory.mjs
test "$(docker image inspect --format '{{.Id}}' "$tag")" = "$image_id"
printf '{"smokeImageId":"%s","mlRegression":12,"uid":1000,"gid":1000}\n' "$image_id"
echo 'PASS: real image build and nonroot/network-isolated/read-only runtime health check; not an image vulnerability scan or cluster deployment.'
# The scanner is independently installed/pinned by operator or CI; fail if a requested scan cannot run.
if test "${TITAN_CONTAINER_SCAN:-NO}" = YES; then
 command -v trivy >/dev/null
 sh scripts/scan-container.sh "$tag" evidence/priority-closeout/security/image
fi
