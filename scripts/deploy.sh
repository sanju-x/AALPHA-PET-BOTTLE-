#!/usr/bin/env bash
# One-command backend deploy: migration + Edge Functions + setup token.
# Prerequisites (once): install the Supabase CLI and run `supabase login`.
set -euo pipefail
cd "$(dirname "$0")/.."
REF="${SUPABASE_PROJECT_REF:-kadcbdpezozhcmumyjor}"

command -v supabase >/dev/null || { echo "Install the Supabase CLI first: https://supabase.com/docs/guides/cli"; exit 1; }
supabase link --project-ref "$REF"

echo "==> Applying database migration (safe to re-run; asks for your DATABASE password)"
supabase db push

if [ -z "${SETUP_TOKEN:-}" ]; then
  SETUP_TOKEN="$(openssl rand -hex 24)"
  echo
  echo "==> New one-time SETUP TOKEN (write it down; you need it on /setup/):"
  echo "    $SETUP_TOKEN"
  echo
fi
supabase secrets set SETUP_TOKEN="$SETUP_TOKEN" --project-ref "$REF"

echo "==> Deploying Edge Functions"
for fn in bootstrap-main-admin create-company-admin manage-company-admin; do
  supabase functions deploy "$fn" --project-ref "$REF" --no-verify-jwt
done
echo "Done. Next: open https://YOUR-SITE/setup/ and create the Main Admin."
