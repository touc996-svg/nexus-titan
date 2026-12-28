#!/bin/sh
# Diagnostic only: no build, pull, production volume, or security promotion.
set -eu
test "${TITAN_FINAL_CONTAINER_CONFIRM:-}" = YES_DISPOSABLE_LOCAL_ONLY || { echo 'Explicit disposable local container authorization required' >&2; exit 2; }
test "$#" -eq 2 || { echo 'Usage: sh scripts/final-container-functional.sh PRIOR_LOCAL_IMAGE CANDIDATE_LOCAL_IMAGE' >&2; exit 2; }
command -v docker >/dev/null
root=evidence/priority-closeout
report="$root/security/image/trivy-after.json"
out="$root/final-validation"
prior=$(docker image inspect --format '{{.Id}}' "$1")
candidate=$(docker image inspect --format '{{.Id}}' "$2")
test "$prior" != "$candidate"
test "$candidate" = "$(cat "$root/security/image/image-id.txt")"
# Validate the actual scan identity and existing smoke receipt before running any container.
python3 - "$report" "$candidate" <<'PY'
import runpy,sys,json
from pathlib import Path
m=runpy.run_path('scripts/record-container-functional-evidence.py')
m['scan_inventory'](Path(sys.argv[1]),sys.argv[2])
text=(m['LOGS']/'mac-container-build.txt').read_text()
m['require']('candidateImageId='+sys.argv[2] in text,'Smoke image mismatch')
m['receipts'](text,tuple(m['SPECS'])[:2])
PY
TITAN_CONTAINER_ROLLBACK_CONFIRM=YES_DISPOSABLE_VOLUME sh scripts/test-container-rollback.sh "$prior" "$candidate" > "$out/container-rollback.txt" 2>&1 || { cat "$out/container-rollback.txt"; exit 1; }
cat "$out/container-rollback.txt"
gate=0
python3 scripts/record-container-functional-evidence.py --report "$report" --image-id "$candidate" --rollback-log "$out/container-rollback.txt" || gate=$?
npm run registry
if test "$gate" -ne 0; then
  echo 'Release remains blocked: see scan inventory and errors above. Functional receipts are not security clearance.' >&2
  exit "$gate"
fi
