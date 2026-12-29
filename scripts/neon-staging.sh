#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-}" in
 setup)
  if [[ ! -t 0 ]]; then echo "Run setup in an interactive Terminal."; exit 1; fi
  echo "Dedicated Neon staging only. Paste DIRECT (pooling OFF) URLs from the Neon Connect dialog."
  read -r -s -p "Admin URL (titan_staging_admin): " TITAN_NEON_ADMIN_URL; echo
  read -r -s -p "Runtime URL (titan_runtime_staging): " TITAN_NEON_RUNTIME_URL; echo
  read -r -s -p "New staging engineer password (14+ characters): " TITAN_NEON_TEST_PASSWORD; echo
  export TITAN_NEON_ADMIN_URL TITAN_NEON_RUNTIME_URL TITAN_NEON_TEST_PASSWORD
  TITAN_NEON_SETUP_CONFIRM=YES_SYNTHETIC_DATA_ONLY node scripts/neon-staging.mjs setup
  ;;
 resume)
  if [[ ! -t 0 ]]; then echo "Run resume in an interactive Terminal."; exit 1; fi
  read -r -s -p "Staging engineer password (14+ characters): " TITAN_NEON_TEST_PASSWORD; echo
  export TITAN_NEON_TEST_PASSWORD
  TITAN_NEON_SETUP_CONFIRM=YES_SYNTHETIC_DATA_ONLY node scripts/neon-staging.mjs resume
  ;;
 verify|start) node scripts/neon-staging.mjs "$1";;
 *) echo "Usage: bash scripts/neon-staging.sh setup|resume|verify|start"; exit 1;;
esac
