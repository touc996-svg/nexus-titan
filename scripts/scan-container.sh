#!/bin/sh
# Requires explicitly selected local image and installed Trivy; no push or cloud calls.
set -eu
test "$#" -eq 2 || { echo 'Usage: sh scripts/scan-container.sh LOCAL_IMAGE OUTPUT_DIRECTORY' >&2; exit 2; }
command -v docker >/dev/null
command -v trivy >/dev/null
image=$1
out=$2
mkdir -p "$out"
# Scan immutable local image identity, not a tag pulled later. No filtering of unfixed vulnerabilities.
id=$(docker image inspect --format '{{.Id}}' "$image")
printf '%s\n' "$id" > "$out/image-id.txt"
trivy --version > "$out/trivy-version.txt"
# Build the full SBOM and report even if a vulnerability gate fails.
trivy image --image-src docker --scanners vuln --ignore-unfixed=false --ignorefile /dev/null --severity UNKNOWN,LOW,MEDIUM,HIGH,CRITICAL --format cyclonedx --output "$out/image.cdx.json" "$image"
trivy image --image-src docker --scanners vuln --ignore-unfixed=false --ignorefile /dev/null --severity UNKNOWN,LOW,MEDIUM,HIGH,CRITICAL --format json --output "$out/trivy-after.json" --exit-code 0 "$image"
test "$(docker image inspect --format '{{.Id}}' "$image")" = "$id"
python3 scripts/vulnerability-gate.py "$out/trivy-after.json" "$id" "$out/summary.json"
