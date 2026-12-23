#!/bin/sh
set -eu

CONFIG_PATH="/usr/share/nginx/html/config.json"

SUPABASE_URL_VAL="${SUPABASE_URL:-}"
SUPABASE_ANON_KEY_VAL="${SUPABASE_ANON_KEY:-}"
API_BASE_URL_VAL="${API_BASE_URL:-/api}"

cat <<EOF > "${CONFIG_PATH}"
{
  "supabaseUrl": "${SUPABASE_URL_VAL}",
  "supabaseAnonKey": "${SUPABASE_ANON_KEY_VAL}",
  "apiBaseUrl": "${API_BASE_URL_VAL}"
}
EOF
