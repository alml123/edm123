#!/usr/bin/env bash
# Mailchimp → Ermes import for The Matchá NZ.
# Requires: MAILCHIMP_API_KEY (or MAILCHIMP_MATCHA_API_KEY), DATABASE_URL
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export ERMES_STORE_ID="${ERMES_STORE_ID:-store_56c01479c0c8482c947876cabd0f4350}"
export MAILCHIMP_API_KEY="${MAILCHIMP_API_KEY:-${MAILCHIMP_MATCHA_API_KEY:-}}"

if [[ -z "${MAILCHIMP_API_KEY}" ]]; then
  echo "Missing MAILCHIMP_API_KEY / MAILCHIMP_MATCHA_API_KEY" >&2
  exit 1
fi
if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "Missing DATABASE_URL" >&2
  exit 1
fi

echo "=== Matchá store: $ERMES_STORE_ID ==="
echo "=== 1/4 lists + members ==="
node "$ROOT/scripts/import-mailchimp-lists.mjs"
echo "=== 2/4 templates ==="
node "$ROOT/scripts/import-mailchimp-templates.mjs"
echo "=== 3/4 campaigns (draft) ==="
node "$ROOT/scripts/import-mailchimp-campaigns.mjs"
echo "=== 4/4 journeys → flows (draft) ==="
node "$ROOT/scripts/import-mailchimp-flows.mjs"
echo "=== Matchá Mailchimp import finished ==="
