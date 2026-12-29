# =============================================================================
# HomePulse Frontend — Multi-Stage OCI Containerfile
# Stage 1 (deps):    Install dependencies & copy sources (Node.js)
# Stage 2 (test):    Run TypeScript typecheck and Vitest unit tests
# Stage 3 (builder): Build React + TypeScript + Vite SPA
# Stage 4 (runtime): Serve SPA + Reverse Proxy (/fhem, /ws) via unprivileged NGINX
# Security: Non-root (UID 101), compatible with read-only root filesystem
# =============================================================================

ARG VERSION="0.7.2"
ARG MAINTAINER="Marko Oldenburg"
ARG CONTACT="development@cooltux.net"
ARG PROJECT_URL="https://git.cooltux.net/marko/HomePulse"
ARG SOURCE_URL="https://github.com/CoolTuxNet/HomePulse"

FROM docker.io/library/node:26-alpine AS deps

WORKDIR /app

# Install dependencies with reproducible lockfile support when present
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then \
      npm ci --no-audit --no-fund; \
    else \
      npm install --no-audit --no-fund; \
    fi

# Copy application sources, auth helper, embedded operations manual, and test configuration
COPY index.html tsconfig.json tsconfig.app.json tsconfig.node.json vite.config.ts vitest.config.ts OPERATIONS_MANUAL.md ./
COPY public ./public
COPY server ./server
COPY src ./src

# -----------------------------------------------------------------------------
# Test Stage (invoked by CI via --target test)
# -----------------------------------------------------------------------------
FROM deps AS test
RUN npm run typecheck && npm run test

# -----------------------------------------------------------------------------
# Builder Stage (Production SPA bundle)
# -----------------------------------------------------------------------------
FROM deps AS builder
ARG VERSION
ARG MAINTAINER
ARG CONTACT
ARG PROJECT_URL
ARG SOURCE_URL
ENV VITE_APP_VERSION="${VERSION}" \
    VITE_APP_MAINTAINER="${MAINTAINER}" \
    VITE_APP_CONTACT="${CONTACT}" \
    VITE_APP_URL="${PROJECT_URL}" \
    VITE_APP_SOURCE="${SOURCE_URL}"
RUN npm run build

# -----------------------------------------------------------------------------
# Production Runtime (Unprivileged NGINX — UID 101, Port 8080)
# -----------------------------------------------------------------------------
FROM docker.io/nginx/nginx-unprivileged:1.31-alpine AS runtime

ARG VERSION
ARG MAINTAINER
ARG CONTACT
ARG PROJECT_URL
ARG SOURCE_URL

LABEL org.opencontainers.image.title="HomePulse Frontend" \
      org.opencontainers.image.description="Smart home web frontend for FHEM with NGINX reverse proxy for /fhem and /ws" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.authors="${MAINTAINER} <${CONTACT}>" \
      org.opencontainers.image.vendor="${MAINTAINER}" \
      org.opencontainers.image.url="${PROJECT_URL}" \
      org.opencontainers.image.source="${SOURCE_URL}"

# Default upstream targets (overridden via environment variables at runtime)
ENV HOMEPULSE_VERSION="${VERSION}" \
    HOMEPULSE_MAINTAINER="${MAINTAINER}" \
    HOMEPULSE_CONTACT="${CONTACT}" \
    HOMEPULSE_URL="${PROJECT_URL}" \
    HOMEPULSE_SOURCE="${SOURCE_URL}" \
    FHEM_UPSTREAM="host.containers.internal:8083" \
    FHEM_UPSTREAM_SCHEME="" \
    FHEM_UPSTREAM_TLS_VERIFY="true" \
    FHEM_UPSTREAM_SNI="" \
    FHEM_UPSTREAM_CA_CERT="" \
    MOSQUITTO_UPSTREAM="mosquitto:9001" \
    MOSQUITTO_TCP_UPSTREAM="" \
    HOMEPULSE_MQTT_TOPIC_PREFIX="fhem" \
    HOMEPULSE_MQTT_STATE_SET_STYLE="bare" \
    HOMEPULSE_CACHE_TTL_MS="3600000" \
    HOMEPULSE_MQTT_USERNAME="" \
    HOMEPULSE_DEMO_MODE_ENABLED="true" \
    HOMEPULSE_SESSION_TIMEOUT_HOURS="168" \
    HOMEPULSE_TOTP_REQUIRED="false" \
    HOMEPULSE_TOTP_ISSUER="HomePulse" \
    HOMEPULSE_TOTP_ENCRYPTION_KEY="" \
    HOMEPULSE_DYNSEC_ADMIN_USER="admin" \
    HOMEPULSE_DYNSEC_ADMIN_PASSWORD="" \
    HOMEPULSE_AUTH_MODE="dynamic_security" \
    HOMEPULSE_OIDC_ISSUER="" \
    HOMEPULSE_OIDC_CLIENT_ID="homepulse" \
    HOMEPULSE_OIDC_REDIRECT_URI="" \
    HOMEPULSE_OIDC_SCOPES="openid profile email" \
    HOMEPULSE_OIDC_ADMIN_GROUP="Admin" \
    HOMEPULSE_OIDC_USER_GROUP="User" \
    HOMEPULSE_OIDC_GROUPS_CLAIM="groups" \
    HOMEPULSE_OIDC_AUTH_REQUEST_URL="" \
    HOMEPULSE_ABS_ENABLED="false" \
    HOMEPULSE_ABS_URL="" \
    HOMEPULSE_ABS_CAST_URL="" \
    HOMEPULSE_ABS_USER_TOKENS="" \
    HOMEPULSE_ABS_API_KEY=""

# Switch temporarily to root only to place immutable config & static assets
USER root

# Install CA bundle for HTTPS FHEM upstreams and Node.js runtime for the
# internal loopback self-service password helper (127.0.0.1:8081).
# Remove default NGINX templates so all runtime writes occur exclusively under /tmp.
RUN apk add --no-cache ca-certificates nodejs && rm -rf /etc/nginx/templates /etc/nginx/conf.d/*

COPY --chown=101:101 nginx/nginx.conf /etc/nginx/nginx.conf
COPY --chown=101:101 nginx/default.conf.template /etc/nginx/homepulse/default.conf.template
COPY --chown=101:101 server/auth-helper.mjs /etc/nginx/homepulse/auth-helper.mjs
COPY --chown=101:101 server/totp.mjs /etc/nginx/homepulse/totp.mjs
COPY --chown=101:101 server/audiobookshelf.mjs /etc/nginx/homepulse/audiobookshelf.mjs
COPY --chown=101:101 nginx/40-homepulse-entrypoint.sh /docker-entrypoint.d/40-homepulse-entrypoint.sh
COPY --from=builder --chown=101:101 /app/dist /usr/share/nginx/html

RUN chmod 0755 /docker-entrypoint.d/40-homepulse-entrypoint.sh

# Enforce non-root execution (nginx UID/GID 101)
USER 101:101

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null 2>&1 || exit 1
