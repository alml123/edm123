#!/usr/bin/env bash
# Run all Klaviyo → Ermes imports for AlphaMens Lab AU.
# Requires: KLAVIYO_PRIVATE_API_KEY (AU account), DATABASE_URL, ERMES_STORE_ID.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export ERMES_STORE_ID="${ERMES_STORE_ID:-store_9ed8cf180f344320b8366d1f5a4dfb46}"
export KLAVIYO_REVISION="${KLAVIYO_REVISION:-2024-10-15}"

if [[ -z "${KLAVIYO_PRIVATE_API_KEY:-}" ]]; then
  echo "Missing KLAVIYO_PRIVATE_API_KEY (AU private key pk_…)" >&2
  exit 1
fi
if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "Missing DATABASE_URL" >&2
  exit 1
fi

echo "=== AU store: $ERMES_STORE_ID ==="
echo "=== 1/5 lists ==="
node "$ROOT/scripts/import-klaviyo-lists.mjs"
echo "=== 2/5 segments ==="
node "$ROOT/scripts/import-klaviyo-segments.mjs"
echo "=== 3/5 templates ==="
node "$ROOT/scripts/import-klaviyo-templates.mjs"
echo "=== 4/5 campaigns ==="
node "$ROOT/scripts/import-klaviyo-campaigns.mjs"
echo "=== 5/5 flows ==="
node "$ROOT/scripts/import-klaviyo-flows.mjs"
echo "=== AU Klaviyo import finished ==="
