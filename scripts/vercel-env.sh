#!/usr/bin/env bash
# Copies Ledger's settings into the Vercel project's Production environment.
# Secrets are read from .env.local and piped to the Vercel CLI, never printed.
# Same AUTH_SECRET and ENCRYPTION_KEY as this Mac, so the copied database (and
# the RevenueCat key stored encrypted in it) works online. Run from the repo:
#   bash scripts/vercel-env.sh https://ledger.example.com
set -euo pipefail
cd "$(dirname "$0")/.."

URL="${1:?Usage: bash scripts/vercel-env.sh https://ledger.example.com}"

get() { grep -E "^$1=" .env.local | head -1 | sed -E "s/^$1=//; s/[[:space:]]+#.*$//; s/[[:space:]]+$//"; }
put() {
  local name=$1 value=$2
  if [ -z "$value" ]; then echo "skip  $name (empty in .env.local)"; return; fi
  vercel env rm "$name" production --yes >/dev/null 2>&1 || true
  printf "%s" "$value" | vercel env add "$name" production >/dev/null
  echo "set   $name"
}

put APP_URL "$URL"
put PUBLIC_WEBHOOK_URL "$URL"
put RUN_JOBS false
put ALLOW_STRIPE_TEST_MODE false
for name in AUTH_SECRET ENCRYPTION_KEY CRON_SECRET; do put "$name" "$(get "$name")"; done

echo
echo "Still yours, in Vercel → ledger → Settings → Environment Variables (Production):"
echo "  SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, EMAIL_FROM  (sign-in emails)"
echo "  DATABASE_URL, DATABASE_URL_UNPOOLED                         (set by adding Neon under Storage)"
