#!/bin/sh
# One Mac command after applying the consolidation. No production data, no pushes.
set -eu
test "${TITAN_FINAL_CONTAINER_CONFIRM:-}" = YES_DISPOSABLE_LOCAL_ONLY || { echo 'Explicit disposable local container authorization required' >&2;exit 2; }
test "$#" -eq 1 || { echo 'Usage: sh scripts/final-container-acceptance.sh PRIOR_LOCAL_IMAGE_TAG';exit 2; }
command -v docker >/dev/null; command -v trivy >/dev/null
prior=$1
docker image inspect "$prior" >/dev/null
out=evidence/priority-closeout/final-validation
mkdir -p "$out"
# A failure blocks the receipt promotion. Avoid pipe exit-code masking.
TITAN_CONTAINER_SCAN=YES sh scripts/test-container.sh > "$out/container.txt" 2>&1 || { cat "$out/container.txt";exit 1; }
cat "$out/container.txt"
candidate="nexus-titan-acceptance:$(git rev-parse --short HEAD)"
TITAN_CONTAINER_ROLLBACK_CONFIRM=YES_DISPOSABLE_VOLUME sh scripts/test-container-rollback.sh "$prior" "$candidate" > "$out/container-rollback.txt" 2>&1 || { cat "$out/container-rollback.txt";exit 1; }
cat "$out/container-rollback.txt"
python3 scripts/promote-container-evidence.py
npm run registry
