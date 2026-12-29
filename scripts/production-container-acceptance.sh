#!/bin/sh
# One Mac command: fresh build, smoke, original ML regressions, rollback and new full scan.
# No cloud, paid service, push, or live database. Retain previous evidence.
set -eu
test "${TITAN_FINAL_CONTAINER_CONFIRM:-}" = YES_DISPOSABLE_LOCAL_ONLY || { echo 'Explicit disposable local confirmation required' >&2; exit 2; }
test "$#" -eq 1 || { echo 'Usage: sh scripts/production-container-acceptance.sh PRIOR_LOCAL_IMAGE' >&2; exit 2; }
command -v docker >/dev/null; command -v trivy >/dev/null
prior=$(docker image inspect --format '{{.Id}}' "$1")
candidate="nexus-titan-acceptance:$(git rev-parse --short HEAD)"
out=evidence/production-security/cve-closeout-image
mkdir -p "$out"
# The old image is needed only for rollback, never deployed.
TITAN_CONTAINER_SCAN=NO sh scripts/test-container.sh > "$out/container.txt" 2>&1 || { cat "$out/container.txt"; exit 1; }
cat "$out/container.txt"
candidate_id=$(docker image inspect --format '{{.Id}}' "$candidate")
test "$prior" != "$candidate_id"
grep -Fx "{\"smokeImageId\":\"$candidate_id\",\"mlRegression\":12,\"uid\":1000,\"gid\":1000}" "$out/container.txt" >/dev/null
rollback=0
TITAN_CONTAINER_ROLLBACK_CONFIRM=YES_DISPOSABLE_VOLUME sh scripts/test-container-rollback.sh "$prior" "$candidate_id" > "$out/container-rollback.txt" 2>&1 || rollback=$?
cat "$out/container-rollback.txt"
scan=0
sh scripts/scan-container.sh "$candidate_id" "$out" || scan=$?
npm run registry
if test "$rollback" -ne 0 || test "$scan" -ne 0; then
  echo "Production container gate BLOCKED (rollback=$rollback scan=$scan). See retained evidence. No promotion." >&2
  exit 1
fi
echo 'Container acceptance passed; independent production security and actual deployment remain separate gates.'
