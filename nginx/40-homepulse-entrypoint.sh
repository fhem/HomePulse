#!/bin/sh
set -eu

# Prepare writable directories inside /tmp (supports read-only root filesystem)
mkdir -p \
  /tmp/nginx/conf.d \
  /tmp/nginx/runtime \
  /tmp/nginx/client_temp \
  /tmp/nginx/proxy_temp \
  /tmp/nginx/fastcgi_temp \
  /tmp/nginx/uwsgi_temp \
  /tmp/nginx/scgi_temp

# Optional server-side FHEMWEB Basic Auth injection (never exposed to browser JS)
FHEM_AUTH_VALUE=""
if [ -r /run/secrets/fhem_basic_auth ]; then
  FHEM_AUTH_VALUE=$(tr -d '\r\n' < /run/secrets/fhem_basic_auth)
elif [ -n "${FHEM_BASIC_AUTH_B64:-}" ]; then
  FHEM_AUTH_VALUE=$(printf '%s' "$FHEM_BASIC_AUTH_B64" | tr -d '\r\n')
fi

if [ -n "$FHEM_AUTH_VALUE" ]; then
  printf 'proxy_set_header Authorization "Basic %s";\n' "$FHEM_AUTH_VALUE" > /tmp/nginx/conf.d/fhem-auth.inc
else
  : > /tmp/nginx/conf.d/fhem-auth.inc
fi

# Reject unsafe characters before interpolating into NGINX directives
assert_safe_nginx_token() {
  case "$2" in
    *[!][A-Za-z0-9._:/-]*)
      printf 'Error: invalid characters in %s\n' "$1" >&2
      exit 1
      ;;
  esac
}

# Resolve FHEM upstream URL (supports bare host:port, http://..., or https://...)
RAW_FHEM_UPSTREAM="${FHEM_UPSTREAM:-host.containers.internal:8083}"
RAW_FHEM_UPSTREAM="${RAW_FHEM_UPSTREAM%/}"
RAW_FHEM_UPSTREAM="${RAW_FHEM_UPSTREAM%/fhem}"

EXPLICIT_SCHEME=$(printf '%s' "${FHEM_UPSTREAM_SCHEME:-}" | tr '[:upper:]' '[:lower:]')
case "$RAW_FHEM_UPSTREAM" in
  https://*)
    RESOLVED_SCHEME="https"
    FHEM_UPSTREAM_TARGET="${RAW_FHEM_UPSTREAM#https://}"
    ;;
  http://*)
    RESOLVED_SCHEME="http"
    FHEM_UPSTREAM_TARGET="${RAW_FHEM_UPSTREAM#http://}"
    ;;
  *)
    FHEM_UPSTREAM_TARGET="$RAW_FHEM_UPSTREAM"
    if [ -n "$EXPLICIT_SCHEME" ]; then
      RESOLVED_SCHEME="$EXPLICIT_SCHEME"
    else
      case "$FHEM_UPSTREAM_TARGET" in
        *:443) RESOLVED_SCHEME="https" ;;
        *)     RESOLVED_SCHEME="http" ;;
      esac
    fi
    ;;
esac

if [ -n "$EXPLICIT_SCHEME" ] && [ "$EXPLICIT_SCHEME" != "http" ] && [ "$EXPLICIT_SCHEME" != "https" ]; then
  printf 'Error: FHEM_UPSTREAM_SCHEME must be "http" or "https" (got "%s")\n' "$EXPLICIT_SCHEME" >&2
  exit 1
fi
if [ -z "$FHEM_UPSTREAM_TARGET" ]; then
  printf 'Error: FHEM_UPSTREAM must not be empty\n' >&2
  exit 1
fi
assert_safe_nginx_token "FHEM_UPSTREAM" "$FHEM_UPSTREAM_TARGET"

is_ip_literal() {
  case "$1" in
    \[*\]) return 0 ;;
    *[!0-9.]*) return 1 ;;
    *.*) return 0 ;;
    *) return 1 ;;
  esac
}

# Split FHEM_UPSTREAM_TARGET into host and optional port so Host header and
# TLS SNI always preserve the exact original hostname (without default :80/:443).
case "$FHEM_UPSTREAM_TARGET" in
  \[*\]:*)
    TARGET_HOST="${FHEM_UPSTREAM_TARGET%]:*}]"
    TARGET_PORT="${FHEM_UPSTREAM_TARGET##*]:}"
    ;;
  \[*\])
    TARGET_HOST="$FHEM_UPSTREAM_TARGET"
    TARGET_PORT=""
    ;;
  *:*)
    TARGET_HOST="${FHEM_UPSTREAM_TARGET%:*}"
    TARGET_PORT="${FHEM_UPSTREAM_TARGET##*:}"
    ;;
  *)
    TARGET_HOST="$FHEM_UPSTREAM_TARGET"
    TARGET_PORT=""
    ;;
esac

FHEM_SNI_VALUE="${FHEM_UPSTREAM_SNI:-}"
EFFECTIVE_SNI=""
if [ -n "$FHEM_SNI_VALUE" ]; then
  assert_safe_nginx_token "FHEM_UPSTREAM_SNI" "$FHEM_SNI_VALUE"
  FHEM_UPSTREAM_HOST_HEADER="$FHEM_SNI_VALUE"
  EFFECTIVE_SNI="$FHEM_SNI_VALUE"
else
  if [ "$RESOLVED_SCHEME" = "https" ] && { [ -z "$TARGET_PORT" ] || [ "$TARGET_PORT" = "443" ]; }; then
    FHEM_UPSTREAM_HOST_HEADER="$TARGET_HOST"
  elif [ "$RESOLVED_SCHEME" = "http" ] && { [ -z "$TARGET_PORT" ] || [ "$TARGET_PORT" = "80" ]; }; then
    FHEM_UPSTREAM_HOST_HEADER="$TARGET_HOST"
  else
    FHEM_UPSTREAM_HOST_HEADER="$FHEM_UPSTREAM_TARGET"
  fi
  if ! is_ip_literal "$TARGET_HOST"; then
    EFFECTIVE_SNI="$TARGET_HOST"
  fi
fi

# Generate TLS directives when proxying to an HTTPS FHEM upstream
if [ "$RESOLVED_SCHEME" = "https" ]; then
  TLS_VERIFY=$(printf '%s' "${FHEM_UPSTREAM_TLS_VERIFY:-true}" | tr '[:upper:]' '[:lower:]')
  {
    printf 'proxy_ssl_server_name on;\n'
    printf 'proxy_ssl_protocols TLSv1.2 TLSv1.3;\n'
    if [ -n "$EFFECTIVE_SNI" ]; then
      printf 'proxy_ssl_name %s;\n' "$EFFECTIVE_SNI"
    fi
    case "$TLS_VERIFY" in
      false|0|no|off)
        printf 'proxy_ssl_verify off;\n'
        ;;
      true|1|yes|on|'')
        CA_CERT_PATH="${FHEM_UPSTREAM_CA_CERT:-}"
        if [ -z "$CA_CERT_PATH" ] && [ -r /run/secrets/fhem_ca.crt ]; then
          CA_CERT_PATH="/run/secrets/fhem_ca.crt"
        elif [ -z "$CA_CERT_PATH" ]; then
          CA_CERT_PATH="/etc/ssl/certs/ca-certificates.crt"
        fi
        assert_safe_nginx_token "FHEM_UPSTREAM_CA_CERT" "$CA_CERT_PATH"
        printf 'proxy_ssl_verify on;\n'
        printf 'proxy_ssl_verify_depth 2;\n'
        printf 'proxy_ssl_trusted_certificate %s;\n' "$CA_CERT_PATH"
        ;;
      *)
        printf 'Error: FHEM_UPSTREAM_TLS_VERIFY must be true or false (got "%s")\n' "$TLS_VERIFY" >&2
        exit 1
        ;;
    esac
  } > /tmp/nginx/conf.d/fhem-ssl.inc
else
  : > /tmp/nginx/conf.d/fhem-ssl.inc
fi

# Render NGINX reverse proxy server config with explicit variable substitution
RAW_AUTH_MODE=$(printf '%s' "${HOMEPULSE_AUTH_MODE:-dynamic_security}" | tr '[:upper:]' '[:lower:]')
case "$RAW_AUTH_MODE" in
  oidc|keycloak) AUTH_MODE="oidc" ;;
  *)             AUTH_MODE="dynamic_security" ;;
esac

CSP_CONNECT_SRC="'self' ws: wss:"
OIDC_ISSUER_RAW="${HOMEPULSE_OIDC_ISSUER:-}"
if [ "$AUTH_MODE" = "oidc" ] && [ -n "$OIDC_ISSUER_RAW" ]; then
  OIDC_ORIGIN=$(printf '%s' "$OIDC_ISSUER_RAW" | sed -E 's|^(https?://[^/]+).*$|\1|')
  case "$OIDC_ORIGIN" in
    http://*|https://*)
      assert_safe_nginx_token "HOMEPULSE_OIDC_ISSUER" "$OIDC_ORIGIN"
      CSP_CONNECT_SRC="'self' ws: wss: ${OIDC_ORIGIN}"
      ;;
  esac
fi

# Optional reverse-proxy JWT/OIDC auth_request verification for /fhem and /ws
OIDC_AUTH_URL="${HOMEPULSE_OIDC_AUTH_REQUEST_URL:-}"
if [ "$AUTH_MODE" = "oidc" ] && [ -n "$OIDC_AUTH_URL" ]; then
  assert_safe_nginx_token "HOMEPULSE_OIDC_AUTH_REQUEST_URL" "$OIDC_AUTH_URL"
  cat > /tmp/nginx/conf.d/oidc-upstream.inc <<OIDCEOF
location = /_auth/verify {
    internal;
    proxy_pass ${OIDC_AUTH_URL};
    proxy_pass_request_body off;
    proxy_set_header Content-Length "";
    proxy_set_header X-Original-URI \$request_uri;
    proxy_set_header Authorization \$http_authorization;
}
OIDCEOF
  printf 'auth_request /_auth/verify;\n' > /tmp/nginx/conf.d/oidc-auth.inc
else
  : > /tmp/nginx/conf.d/oidc-upstream.inc
  : > /tmp/nginx/conf.d/oidc-auth.inc
fi

export FHEM_UPSTREAM_URL="${RESOLVED_SCHEME}://${FHEM_UPSTREAM_TARGET}"
export FHEM_UPSTREAM_HOST_HEADER
export FHEM_UPSTREAM_PROTO="$RESOLVED_SCHEME"
export MOSQUITTO_UPSTREAM="${MOSQUITTO_UPSTREAM:-mosquitto:9001}"
export CSP_CONNECT_SRC
assert_safe_nginx_token "MOSQUITTO_UPSTREAM" "$MOSQUITTO_UPSTREAM"
envsubst '${FHEM_UPSTREAM_URL} ${FHEM_UPSTREAM_HOST_HEADER} ${FHEM_UPSTREAM_PROTO} ${MOSQUITTO_UPSTREAM} ${CSP_CONNECT_SRC}' \
  < /etc/nginx/homepulse/default.conf.template \
  > /tmp/nginx/conf.d/default.conf

# Escape JSON string helper
json_escape() {
  printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'
}

# Convert comma-separated string into a JSON string array without shell globbing
csv_to_json_array() {
  (
    set -f
    RAW_CSV="$1"
    if [ -z "$RAW_CSV" ]; then
      printf '[]'
      exit 0
    fi
    FIRST=1
    printf '['
    IFS=','
    for ITEM in $RAW_CSV; do
      TRIMMED=$(printf '%s' "$ITEM" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')
      if [ -n "$TRIMMED" ]; then
        ESCAPED=$(json_escape "$TRIMMED")
        if [ "$FIRST" -eq 1 ]; then
          printf '"%s"' "$ESCAPED"
          FIRST=0
        else
          printf ', "%s"' "$ESCAPED"
        fi
      fi
    done
    printf ']'
  )
}

APP_VERSION=$(json_escape "${HOMEPULSE_VERSION:-}")
APP_MAINTAINER=$(json_escape "${HOMEPULSE_MAINTAINER:-}")
APP_CONTACT=$(json_escape "${HOMEPULSE_CONTACT:-}")
APP_URL=$(json_escape "${HOMEPULSE_URL:-}")
APP_SOURCE=$(json_escape "${HOMEPULSE_SOURCE:-}")
TOPIC_PREFIX=$(json_escape "${HOMEPULSE_MQTT_TOPIC_PREFIX:-fhem}")
SET_STYLE=$(json_escape "${HOMEPULSE_MQTT_STATE_SET_STYLE:-bare}")
MQTT_USER=$(json_escape "${HOMEPULSE_MQTT_USERNAME:-}")
CACHE_TTL="${HOMEPULSE_CACHE_TTL_MS:-3600000}"
HIDDEN_ROOMS_JSON=$(csv_to_json_array "${HOMEPULSE_HIDDEN_ROOMS:-}")
HIDDEN_DEVICES_JSON=$(csv_to_json_array "${HOMEPULSE_HIDDEN_DEVICES:-}")
RAW_BLIND_MODE=$(printf '%s' "${HOMEPULSE_BLIND_100_MODE:-auto}" | tr '[:upper:]' '[:lower:]')
case "$RAW_BLIND_MODE" in
  open|100_open)     BLIND_SCALE_DEFAULT="100_open" ;;
  closed|100_closed) BLIND_SCALE_DEFAULT="100_closed" ;;
  *)                 BLIND_SCALE_DEFAULT="auto" ;;
esac

RAW_DEMO_MODE=$(printf '%s' "${HOMEPULSE_DEMO_MODE_ENABLED:-true}" | tr '[:upper:]' '[:lower:]')
case "$RAW_DEMO_MODE" in
  false|0|no|off) LOGIN_DEMO_MODE_ENABLED="false" ;;
  *)              LOGIN_DEMO_MODE_ENABLED="true" ;;
esac

SESSION_TIMEOUT_HOURS="${HOMEPULSE_SESSION_TIMEOUT_HOURS:-168}"
case "$SESSION_TIMEOUT_HOURS" in
  ''|*[!0-9]*) SESSION_TIMEOUT_HOURS=168 ;;
esac
if [ "$SESSION_TIMEOUT_HOURS" -lt 1 ]; then
  SESSION_TIMEOUT_HOURS=1
elif [ "$SESSION_TIMEOUT_HOURS" -gt 720 ]; then
  SESSION_TIMEOUT_HOURS=720
fi

RAW_TOTP_REQUIRED=$(printf '%s' "${HOMEPULSE_TOTP_REQUIRED:-false}" | tr '[:upper:]' '[:lower:]')
case "$RAW_TOTP_REQUIRED" in
  true|1|yes|on) TOTP_REQUIRED_GLOBALLY="true" ;;
  *)             TOTP_REQUIRED_GLOBALLY="false" ;;
esac
TOTP_ISSUER_ESC=$(json_escape "${HOMEPULSE_TOTP_ISSUER:-HomePulse}")

RAW_ABS_ENABLED=$(printf '%s' "${HOMEPULSE_ABS_ENABLED:-false}" | tr '[:upper:]' '[:lower:]')
case "$RAW_ABS_ENABLED" in
  true|1|yes|on) ABS_ENABLED="true" ;;
  *)             ABS_ENABLED="false" ;;
esac

if [ "$ABS_ENABLED" = "true" ]; then
  cat > /tmp/nginx/conf.d/audiobookshelf.inc <<'ABSEOF'
location ^~ /api/audiobookshelf/ {
    include /tmp/nginx/conf.d/oidc-auth.inc;
    proxy_pass http://127.0.0.1:8081;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_connect_timeout 5s;
    proxy_read_timeout 30s;
    client_max_body_size 64k;
}
ABSEOF
else
  cat > /tmp/nginx/conf.d/audiobookshelf.inc <<'ABSEOF'
location ^~ /api/audiobookshelf/ {
    default_type application/json;
    add_header Cache-Control "no-store" always;
    return 404 '{"code":"AUDIOBOOKSHELF_DISABLED","error":"Audiobookshelf integration is disabled."}';
}
ABSEOF
fi

if [ "$AUTH_MODE" = "oidc" ]; then
  cat > /tmp/nginx/conf.d/auth-helper.inc <<AUTHEOF
location = /api/auth/helper-status {
    default_type application/json;
    add_header Cache-Control "no-store" always;
    return 200 '{"configured":false,"mode":"oidc"}';
}

location ^~ /api/auth/ {
    default_type application/json;
    add_header Cache-Control "no-store" always;
    return 501 '{"code":"OIDC_MANAGED","error":"Authentication, passwords, and 2FA are managed by your configured OIDC / Keycloak Identity Provider."}';
}

location = /api/public-config {
    default_type application/json;
    add_header Cache-Control "no-store" always;
    return 200 '{"loginDemoModeEnabled":${LOGIN_DEMO_MODE_ENABLED},"hasDemoModeOverride":false,"sessionTimeoutHours":${SESSION_TIMEOUT_HOURS},"hasSessionTimeoutOverride":false,"totpRequiredGlobally":${TOTP_REQUIRED_GLOBALLY},"hasTotpRequiredOverride":false,"audiobookshelfEnabled":${ABS_ENABLED},"updatedAt":0}';
}
AUTHEOF
else
  cat > /tmp/nginx/conf.d/auth-helper.inc <<'AUTHEOF'
location ^~ /api/auth/ {
    proxy_pass http://127.0.0.1:8081;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_connect_timeout 5s;
    proxy_read_timeout 15s;
    client_max_body_size 8k;
    add_header Cache-Control "no-store" always;
}

location = /api/public-config {
    proxy_pass http://127.0.0.1:8081/api/public-config;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_connect_timeout 5s;
    proxy_read_timeout 10s;
    client_max_body_size 8k;
    add_header Cache-Control "no-store" always;
}
AUTHEOF
fi

# Validate numeric TTL
case "$CACHE_TTL" in
  ''|*[!0-9]*) CACHE_TTL=3600000 ;;
esac

# Generate non-secret runtime frontend configuration JSON
OIDC_ISSUER_ESC=$(json_escape "${HOMEPULSE_OIDC_ISSUER:-}")
OIDC_CLIENT_ID_ESC=$(json_escape "${HOMEPULSE_OIDC_CLIENT_ID:-homepulse}")
OIDC_REDIRECT_URI_ESC=$(json_escape "${HOMEPULSE_OIDC_REDIRECT_URI:-}")
OIDC_SCOPES_ESC=$(json_escape "${HOMEPULSE_OIDC_SCOPES:-openid profile email}")
OIDC_ADMIN_GROUP_ESC=$(json_escape "${HOMEPULSE_OIDC_ADMIN_GROUP:-Admin}")
OIDC_USER_GROUP_ESC=$(json_escape "${HOMEPULSE_OIDC_USER_GROUP:-User}")
OIDC_GROUPS_CLAIM_ESC=$(json_escape "${HOMEPULSE_OIDC_GROUPS_CLAIM:-groups}")

cat > /tmp/nginx/runtime/config.json <<EOF
{
  "appVersion": "${APP_VERSION}",
  "appMaintainer": "${APP_MAINTAINER}",
  "appContact": "${APP_CONTACT}",
  "appUrl": "${APP_URL}",
  "appSource": "${APP_SOURCE}",
  "fhemBaseUrl": "/fhem",
  "mqttWsPath": "/ws",
  "mqttTopicPrefix": "${TOPIC_PREFIX}",
  "mqttStateSetStyle": "${SET_STYLE}",
  "cacheTtlMs": ${CACHE_TTL},
  "mqttUsername": "${MQTT_USER}",
  "hiddenRooms": ${HIDDEN_ROOMS_JSON},
  "hiddenDevices": ${HIDDEN_DEVICES_JSON},
  "blindScaleDefault": "${BLIND_SCALE_DEFAULT}",
  "loginDemoModeEnabled": ${LOGIN_DEMO_MODE_ENABLED},
  "sessionTimeoutHours": ${SESSION_TIMEOUT_HOURS},
  "totpRequiredGlobally": ${TOTP_REQUIRED_GLOBALLY},
  "totpIssuer": "${TOTP_ISSUER_ESC}",
  "audiobookshelfEnabled": ${ABS_ENABLED},
  "authMode": "${AUTH_MODE}",
  "oidc": {
    "issuer": "${OIDC_ISSUER_ESC}",
    "clientId": "${OIDC_CLIENT_ID_ESC}",
    "redirectUri": "${OIDC_REDIRECT_URI_ESC}",
    "scopes": "${OIDC_SCOPES_ESC}",
    "adminGroup": "${OIDC_ADMIN_GROUP_ESC}",
    "userGroup": "${OIDC_USER_GROUP_ESC}",
    "groupsClaim": "${OIDC_GROUPS_CLAIM_ESC}"
  }
}
EOF

# Start internal loopback helper (auth/public-config in dynamic_security mode,
# and/or Audiobookshelf authenticated proxy when HOMEPULSE_ABS_ENABLED=true).
# Runs strictly non-root on 127.0.0.1:8081 with bounded V8 heap and zero rootfs writes.
if { [ "$AUTH_MODE" != "oidc" ] || [ "$ABS_ENABLED" = "true" ]; } && [ -r /etc/nginx/homepulse/auth-helper.mjs ] && command -v node >/dev/null 2>&1; then
  HOMEPULSE_INTERNAL_FHEM_URL="${HOMEPULSE_INTERNAL_FHEM_URL:-http://127.0.0.1:8080/_internal/fhem}" \
    node --max-old-space-size=48 /etc/nginx/homepulse/auth-helper.mjs </dev/null &
fi
