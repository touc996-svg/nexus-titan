#!/bin/sh
# Requires explicitly selected local image and installed Trivy; no push or cloud calls.
set -eu
test "$#" -eq 2 || { echo 'Usage: sh scripts/scan-container.sh LOCAL_IMAGE OUTPUT_DIRECTORY' >&2; exit 2; }
command -v docker >/dev/null
command -v trivy >/dev/null
image=$1
out=$2
mkdir -p "$out"
# Use immutable local image identity for every command. Keep all findings,
# including unfixed vulnerabilities. Never alter package DB or scan policy.
id=$(docker image inspect --format '{{.Id}}' "$image")
printf '%s\n' "$id" > "$out/image-id.txt"
trivy --version > "$out/trivy-version.txt"
# Remove stale generated outputs, so a failed scan cannot be mistaken for a previous pass.
rm -f "$out/summary.json" "$out/production-gate.json" "$out/trivy-after.json" "$out/image.cdx.json" "$out/runtime-inventory.json"
# --list-all-pkgs is important even for packages with zero detected findings.
trivy image --image-src docker --scanners vuln --ignore-unfixed=false --ignorefile /dev/null --severity UNKNOWN,LOW,MEDIUM,HIGH,CRITICAL --format cyclonedx --output "$out/image.cdx.json" "$id"
trivy image --image-src docker --scanners vuln --ignore-unfixed=false --ignorefile /dev/null --severity UNKNOWN,LOW,MEDIUM,HIGH,CRITICAL --list-all-pkgs --format json --output "$out/trivy-after.json" --exit-code 0 "$id"
test "$(docker image inspect --format '{{.Id}}' "$image")" = "$id"
trivy --version > "$out/trivy-version.txt"
raw_status=0
python3 scripts/vulnerability-gate.py "$out/trivy-after.json" "$id" "$out/summary.json" || raw_status=$?
# Inventory from executing exactly the scanned image, not from build declarations.
docker run --rm --pull never --network none --read-only --cap-drop ALL --security-opt no-new-privileges --entrypoint node "$id" scripts/container-runtime-inventory.mjs > "$out/runtime-inventory.json.tmp"
python3 - "$id" "$out/runtime-inventory.json.tmp" "$out/runtime-inventory.json" <<'PY'
import json,sys
from pathlib import Path
payload=json.loads(Path(sys.argv[2]).read_text())
payload['imageId']=sys.argv[1]
Path(sys.argv[3]).write_text(json.dumps(payload,indent=2)+'\n')
Path(sys.argv[2]).unlink()
PY
strict_status=0
python3 scripts/production-container-gate.py --report "$out/trivy-after.json" --inventory "$out/runtime-inventory.json" --baseline evidence/priority-closeout/security/trivy-after-inventory.json --image-id "$id" --sbom "$out/image.cdx.json" --out "$out/production-gate.json" || strict_status=$?
test "$raw_status" -eq 0 && test "$strict_status" -eq 0
