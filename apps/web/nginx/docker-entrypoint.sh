#!/bin/sh
set -eu

CONFIG_PATH="/usr/share/nginx/html/config.json"
PROXY_CONF_PATH="/tmp/api-proxy.conf"

SUPABASE_URL_VAL="${SUPABASE_URL:-}"
SUPABASE_ANON_KEY_VAL="${SUPABASE_ANON_KEY:-}"
API_BASE_URL_VAL="${API_BASE_URL:-/api}"
API_UPSTREAM_VAL="${API_UPSTREAM:-}"

cat <<EOF > "${CONFIG_PATH}"
{
  "supabaseUrl": "${SUPABASE_URL_VAL}",
  "supabaseAnonKey": "${SUPABASE_ANON_KEY_VAL}",
  "apiBaseUrl": "${API_BASE_URL_VAL}"
}
EOF

if [ -n "${API_UPSTREAM_VAL}" ]; then
  API_UPSTREAM_CLEAN="${API_UPSTREAM_VAL%/}"
  cat <<EOF > "${PROXY_CONF_PATH}"
# Reverse proxy API calls to NestJS container without double-compressing .cmpz binaries
location /api/ {
    proxy_pass ${API_UPSTREAM_CLEAN}/api/;
    proxy_http_version 1.1;
    proxy_ssl_server_name on;
    proxy_set_header Host \$proxy_host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;

    proxy_request_buffering off;
    proxy_buffering off;
    proxy_read_timeout 60s;
    proxy_send_timeout 60s;
    gzip off;
}
EOF
else
  cat <<EOF > "${PROXY_CONF_PATH}"
# API_UPSTREAM not set; frontend calls API_BASE_URL directly over HTTPS/CORS.
EOF
fi
