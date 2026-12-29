# HomePulse — Operations Manual

> Comprehensive operational guide for deploying, commissioning, administering, and configuring **HomePulse** (Smart Home Web Frontend for FHEM).
> This manual is also built directly into the HomePulse web application and is accessible at all times — including before sign-in — via the **Operations Manual** button (Sign-In screen, Top Bar, Sidebar, Kiosk Bar, Footer, About dialog, or `/?manual=1`).
> See also **[README.md](README.md)**, **[FEATURES.md](FEATURES.md)**, **[SCREENSHOTS.md](SCREENSHOTS.md)**, and the **[Kubernetes Helm Chart Guide](deploy/kubernetes/charts/homepulse/README.md)**.

---

## Table of Contents

1. [Prerequisites for Operating HomePulse](#1-prerequisites-for-operating-homepulse)
   - [1.1 Hardware & Client Software Requirements](#11-hardware--client-software-requirements)
   - [1.2 Container Runtime & Orchestration](#12-container-runtime--orchestration)
   - [1.3 FHEM Version & Required Modules](#13-fhem-version--required-modules)
   - [1.4 Network & Port Requirements](#14-network--port-requirements)
   - [1.5 TLS & Reverse-Proxy Considerations](#15-tls--reverse-proxy-considerations)
2. [Installation & Commissioning](#2-installation--commissioning)
   - [2.1 Preparing Environment Variables (`.env`)](#21-preparing-environment-variables-env)
   - [2.2 Eclipse Mosquitto Initial Setup (`mosquitto.conf`, `dynamic-security.json`, ACLs)](#22-eclipse-mosquitto-initial-setup-mosquittoconf-dynamic-securityjson-acls)
   - [2.3 Deploying the OCI Containers (`compose.yaml`)](#23-deploying-the-oci-containers-composeyaml)
   - [2.4 Optional: OIDC / Keycloak Integration](#24-optional-oidc--keycloak-integration)
   - [2.5 FHEM Configuration (`jsonlist2`, CORS, CSRF & MQTT Bridge)](#25-fhem-configuration-jsonlist2-cors-csrf--mqtt-bridge)
   - [2.6 Alternative: Kubernetes / Helm Deployment](#26-alternative-kubernetes--helm-deployment)
3. [Initial Administrative Steps](#3-initial-administrative-steps)
   - [3.1 First Sign-In & Verification](#31-first-sign-in--verification)
   - [3.2 Setting Up Users & Permissions (RBAC)](#32-setting-up-users--permissions-rbac)
   - [3.3 Importing & Verifying FHEM Devices](#33-importing--verifying-fhem-devices)
   - [3.4 Troubleshooting Discovery, Caching & MQTT Event Flow](#34-troubleshooting-discovery-caching--mqtt-event-flow)
4. [Administrative Device Configuration for HomePulse / Properties](#4-administrative-device-configuration-for-homepulse--properties)
   - [4.1 Inspect Readings & FHEM Metadata Dialog](#41-inspect-readings--fhem-metadata-dialog)
   - [4.2 Global Defaults, Visibility & Cross-Session Sync](#42-global-defaults-visibility--cross-session-sync)
   - [4.3 Widget Types & Sub-Modes Reference](#43-widget-types--sub-modes-reference)

---

## 1. Prerequisites for Operating HomePulse

HomePulse uses a **hybrid communication architecture** packaged as hardened, non-root OCI containers:

```text
Browser (React SPA + Zustand + mqtt.js)
  ├── HTTP(S) GET  /fhem?cmd=jsonlist2&XHR=1  ──▶ NGINX Reverse Proxy (:8080) ──▶ FHEMWEB (:8083 / :443)
  └── WS(S)        /ws (MQTT over WebSockets) ──▶ NGINX Reverse Proxy (:8080) ──▶ Mosquitto (:9001 internal)
                                                                                        ▲
                                                                           TCP :1883    │
                                                                         FHEM (MQTT2_CLIENT +
                                                                          MQTT_GENERIC_BRIDGE)
```

### 1.1 Hardware & Client Software Requirements

| Component | Minimum Specification | Recommended Specification | Notes |
| --- | --- | --- | --- |
| **Container Host** | 1 vCPU, 256 MiB free RAM, 500 MiB disk | 2 vCPUs, 512 MiB+ free RAM, 1 GiB persistent storage | Runs smoothly on Raspberry Pi 4/5, NAS, Linux VM, or Kubernetes (`linux/amd64` and `linux/arm64`). |
| **`frontend` Container** | 25m CPU, 32 MiB RAM | 200m CPU, 128 MiB RAM | Stateless unprivileged NGINX (`nginxinc/nginx-unprivileged:1.27-alpine`) + static SPA bundle. |
| **`mosquitto` Container** | 25m CPU, 32 MiB RAM, 100 MiB volume | 200m CPU, 128 MiB RAM, 1 GiB persistent volume | Stores `mosquitto.db` (retained configs/profiles) and `dynamic-security.json`. |
| **Client Browser** | Modern Chromium 110+, Firefox 110+, Safari 16+ | Latest Chrome / Edge / Firefox / Safari | Requires WebSockets and `localStorage`. **HTTPS** (or `localhost`) is required for OIDC PKCE (`crypto.subtle`), PWA installation, and Screen Wake Lock in Kiosk Mode. |

### 1.2 Container Runtime & Orchestration

Choose one of the supported runtimes:

- **Podman (Recommended for rootless Linux hosts):** Podman 4.x+ with `podman compose` (`podman-compose` or `docker-compose` backend).
- **Docker:** Docker Engine 24+ with Docker Compose v2 (`docker compose`).
- **Kubernetes (Optional):** Kubernetes 1.24+ (compliant with the `restricted` Pod Security Standard) and Helm 3.8+ using the bundled chart in [`deploy/kubernetes/charts/homepulse/`](deploy/kubernetes/charts/homepulse/README.md).

> **Note for Fedora / RHEL / SELinux Hosts:** When using Podman with SELinux in enforcing mode, append `:Z` to host bind mounts in `compose.yaml` if Mosquitto reports permission denied when reading `./mosquitto/config/mosquitto.conf`.

### 1.3 FHEM Version & Required Modules

HomePulse requires a working **FHEM** installation (current FHEM release running Perl 5.24+ with standard `JSON` support for `jsonlist2`) with the following modules:

| FHEM Module | Requirement | Purpose |
| --- | --- | --- |
| **`FHEMWEB`** (`01_FHEMWEB.pm`) | **Required** | Serves device metadata, `Attributes`, `Readings`, `Internals`, and `PossibleSets` via `GET /fhem?cmd=jsonlist2&XHR=1`. Automatic `X-FHEM-csrfToken` handling is built into HomePulse. |
| **`MQTT2_CLIENT`** (`00_MQTT2_CLIENT.pm`) | **Required** | Connects FHEM to the external Eclipse Mosquitto broker over TCP `1883`. **Must set `attr <broker> autocreate no`** to prevent FHEM from auto-creating dummy devices for outbound commands or HomePulse's retained `_homepulse` topics. |
| **`MQTT_GENERIC_BRIDGE`** (`10_MQTT_GENERIC_BRIDGE.pm`) | **Required** | Globally publishes FHEM device readings to `<prefix>/<device>/<reading>` via `globalPublish` and routes inbound control topics (`<prefix>/<device>/set` and `<prefix>/<device>/set/<cmd>`) via per-device `mqttSubscribe` attributes. |
| **`93_DbLog`** (`93_DbLog.pm`) | Optional | Enables native interactive time-series plots (PostgreSQL, MariaDB, or SQLite) queried through the existing `/fhem` proxy. Index `history (device, reading, timestamp)` for fast chart loads. |
| **`RESIDENTS` / `ROOMMATE` / `GUEST`** | Optional | Enables interactive household presence cards and assignable per-user `roommate` widgets. |
| **`AutoShuttersControl`** (`73_AutoShuttersControl.pm`) | Optional | Enables the full-width ASC shutter automation dashboard and per-shutter enable toggles. |
| **`readingsGroup`** (`33_readingsGroup.pm`) | Optional | Enables native composite FHEM tables with safe Perl `valueFormat`/`valueIcon`/`valueStyle`/`commands` rendering. |

### 1.4 Network & Port Requirements

| Port / Protocol | Service | Exposure | Purpose |
| --- | --- | --- | --- |
| **`8080/tcp`** (`HOMEPULSE_HTTP_PORT`) | `frontend` (NGINX) | Host / Upstream Reverse Proxy | Serves the HomePulse React SPA, `/config.json`, `/healthz`, `/fhem` HTTP proxy, and `/ws` WebSocket proxy. |
| **`1883/tcp`** (`MOSQUITTO_TCP_PORT`) | `mosquitto` | `127.0.0.1` (default) or LAN IP | Native MQTT TCP listener exclusively for FHEM `MQTT2_CLIENT`. Restrict via bind address or firewall to your FHEM server's IP. |
| **`9001/tcp`** | `mosquitto` | **Internal container network only** | MQTT over WebSockets listener. Never publish port `9001` directly to the host; browsers connect strictly via `frontend` NGINX `/ws`. |
| **`8083/tcp`** (or `443/tcp`) | External FHEM server | Reachable from `frontend` container | Upstream `FHEMWEB` endpoint (`FHEM_UPSTREAM`). For FHEM on the container host itself, `compose.yaml` maps `host.containers.internal:host-gateway`. |
| **`443/tcp` (outbound)** | External OIDC / Keycloak IdP | Optional (`oidc` mode only) | Needed by browsers (OIDC redirect/token exchange) and optionally by NGINX `auth_request` / `mosquitto-go-auth`. |

### 1.5 TLS & Reverse-Proxy Considerations

#### 1.5.1 External HTTPS Termination (Browser → HomePulse)

The `frontend` container intentionally listens on unprivileged plain HTTP port `8080` so TLS certificates are managed centrally by your edge reverse proxy (NGINX, Caddy, Traefik, HAProxy, or Kubernetes Ingress / Gateway API).

Terminate **HTTPS (`https://` and `wss://`)** in front of HomePulse for production deployments:
- Protects Dynamic Security passwords and OIDC JWT tokens in transit.
- Enables the browser **Web Crypto API** (strictly required for OIDC PKCE `S256`), **PWA installation**, and **Screen Wake Lock** in tablet kiosk mode.
- **WebSocket Timeout & Upgrade Requirement:** Your outer reverse proxy **must** forward `Upgrade` / `Connection` headers on `/ws` and set read/send timeouts to at least `3600s` (or `86400s`). Default 60-second proxy timeouts will disconnect live MQTT sessions every minute.

Example external NGINX TLS server block:

```nginx
server {
    listen 443 ssl http2;
    server_name homepulse.example.net;

    ssl_certificate     /etc/letsencrypt/live/homepulse.example.net/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/homepulse.example.net/privkey.pem;

    location /ws {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto https;
        proxy_read_timeout 86400s;
        proxy_send_timeout 86400s;
        proxy_buffering off;
    }

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }
}
```

#### 1.5.2 Upstream HTTPS & Authentication (HomePulse → FHEMWEB)

The `frontend` container entrypoint ([`nginx/40-homepulse-entrypoint.sh`](nginx/40-homepulse-entrypoint.sh)) natively supports TLS and server-side HTTP Basic Auth to upstream FHEMWEB:
- **HTTPS Detection:** Prefix `FHEM_UPSTREAM` with `https://` (or use port `:443`, or set `FHEM_UPSTREAM_SCHEME=https` for native FHEM HTTPS on `:8083`).
- **Certificate Verification:** `FHEM_UPSTREAM_TLS_VERIFY=true` by default (TLSv1.2 / TLSv1.3 with SNI). Supply a private CA via `FHEM_UPSTREAM_CA_CERT` or mount `/run/secrets/fhem_ca.crt`. Only set `FHEM_UPSTREAM_TLS_VERIFY=false` on a trusted isolated LAN with a self-signed FHEM certificate.
- **IP + Virtual Host SNI:** If connecting to FHEM by LAN IP (`https://192.168.178.10:443`), set `FHEM_UPSTREAM_SNI=fhem.example.net` so both the TLS SNI extension and HTTP `Host` header match the certificate.
- **Server-Side Basic Auth:** Mount a secret file at `/run/secrets/fhem_basic_auth` (preferred) or set `FHEM_BASIC_AUTH_B64` containing `base64("user:password")`. NGINX injects the `Authorization: Basic ...` header strictly server-side on `/fhem` and `/fhem/` — credentials are never exposed to the browser.
- **Built-in Security Headers:** HomePulse's NGINX configuration enforces `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Permissions-Policy`. In OIDC mode, `HOMEPULSE_OIDC_ISSUER`'s origin is automatically added to `CSP connect-src`.

---

## 2. Installation & Commissioning

### 2.1 Preparing Environment Variables (`.env`)

Copy the example environment file from `deploy/docker/.env.example` into the repository root (so relative paths in `compose.yaml` align cleanly):

```sh
cp deploy/docker/.env.example .env
```

Edit `.env` to match your environment. All `HOMEPULSE_*` runtime defaults are injected at container startup into `/config.json` without rebuilding the image.

| Variable | Default | Description |
| --- | --- | --- |
| `HOMEPULSE_HTTP_PORT` | `8080` | Published host port for the HomePulse NGINX frontend. |
| `FHEM_UPSTREAM` | `host.containers.internal:8083` | Upstream FHEMWEB target (`host:port`, `http://...`, or `https://...`, without `/fhem`). |
| `FHEM_UPSTREAM_SCHEME` | *(auto)* | Force `http` or `https` when `FHEM_UPSTREAM` omits a scheme (e.g., FHEM HTTPS on `:8083`). |
| `FHEM_UPSTREAM_TLS_VERIFY` | `true` | Verify upstream FHEM TLS certificates (`true` / `false`). |
| `FHEM_UPSTREAM_SNI` | *(empty)* | Optional TLS SNI & `Host` header override when connecting by IP. |
| `FHEM_UPSTREAM_CA_CERT` | *(empty)* | Path to custom CA PEM bundle inside container (or mount `/run/secrets/fhem_ca.crt`). |
| `FHEM_BASIC_AUTH_B64` | *(empty)* | Optional `printf '%s' 'user:pass' \| base64 -w0` for server-side FHEMWEB Basic Auth (prefer `/run/secrets/fhem_basic_auth`). |
| `MOSQUITTO_UPSTREAM` | `mosquitto:9001` | Internal Mosquitto WebSocket upstream used by NGINX `/ws`. |
| `MOSQUITTO_UPSTREAM` | `mosquitto:9001` | Internal Mosquitto WebSocket listener reverse-proxied at `/ws`. |
| `MOSQUITTO_TCP_UPSTREAM` | `mosquitto:1883` | Internal Mosquitto native TCP MQTT listener used by the loopback self-service password helper (`127.0.0.1:8081`). Defaults to the host from `MOSQUITTO_UPSTREAM` on port `1883`. |
| `MOSQUITTO_TCP_BIND` | `127.0.0.1` | Host interface for Mosquitto TCP `1883` (`127.0.0.1` if FHEM is local; host LAN IP if remote). |
| `MOSQUITTO_TCP_PORT` | `1883` | Host TCP port exposed to FHEM `MQTT2_CLIENT`. |
| `HOMEPULSE_MQTT_TOPIC_PREFIX` | `fhem` | Root MQTT topic prefix matching FHEM `MQTT_GENERIC_BRIDGE` (`base={"fhem/$device"}`). |
| `HOMEPULSE_MQTT_STATE_SET_STYLE` | `bare` | State command topic style: `bare` (`<prefix>/<dev>/set`) or `state` (`<prefix>/<dev>/set/state`). |
| `HOMEPULSE_CACHE_TTL_MS` | `3600000` | `jsonlist2` metadata `localStorage` cache TTL in milliseconds (default: 1 hour). |
| `HOMEPULSE_MQTT_USERNAME` | *(empty)* | Optional pre-filled username on the sign-in screen (leave blank for multi-user setups). |
| `HOMEPULSE_HIDDEN_ROOMS` | *(empty)* | Comma-separated FHEM rooms hidden by default (e.g., `Unsorted,Keller`). |
| `HOMEPULSE_HIDDEN_DEVICES` | *(empty)* | Comma-separated FHEM device names hidden by default. |
| `HOMEPULSE_BLIND_100_MODE` | `auto` | Default roller-blind 100% scale: `auto`, `open` (`100_open`), or `closed` (`100_closed`). |
| `HOMEPULSE_DEMO_MODE_ENABLED` | `true` | Default visibility of **Interactive Demo Mode (No FHEM Required)** on the sign-in screen (`true` default, or `false` to disable). Toggling this setting in **System & Settings** takes effect globally—including for brand-new/incognito browsers before login—via retained MQTT shared config and `/api/public-config`. |
| `HOMEPULSE_SESSION_TIMEOUT_HOURS` | `168` | Sliding session inactivity timeout in hours (default: `168` = 7 days; range `1`–`720`). Each access or interaction resets the timer; also configurable by Admins in **System & Settings**. |
| `HOMEPULSE_TOTP_REQUIRED` | `false` | Enforce 2FA (TOTP) globally for all users on first login following activation (`false` default, or `true`; also toggleable globally by Admins in **System & Settings**). |
| `HOMEPULSE_TOTP_ISSUER` | `HomePulse` | Issuer name displayed inside TOTP authenticator apps when scanning the QR code. |
| `HOMEPULSE_TOTP_ENCRYPTION_KEY` | *(empty)* | Optional static encryption key (min. 16 chars; or mount `/run/secrets/homepulse_totp_key`) for AES-256-GCM encryption of TOTP secrets at rest in Mosquitto. If omitted, a persistent 256-bit key is generated automatically inside Mosquitto DynSec (`hp-totp-keystore`). |
| `HOMEPULSE_DYNSEC_ADMIN_USER` | `admin` | Server-side Mosquitto `dynsec-admin` username used exclusively inside the container by `/api/auth/change-password` so standard `User` accounts can change their own password without relaxing Mosquitto ACLs. |
| `HOMEPULSE_DYNSEC_ADMIN_PASSWORD` | *(empty)* | Server-side Mosquitto `dynsec-admin` password for `/api/auth/change-password` (never exposed to browser JS; prefer mounting `/run/secrets/mosquitto_dynsec_admin` in Docker/Podman; auto-wired from the bundled `eclipse-mosquitto` Secret in Helm). |
| `HOMEPULSE_ABS_ENABLED` | `false` | Enables the optional **Audiobookshelf** integration for `fhempy googlecast` Multimedia widgets (exposes `/api/audiobookshelf/*` and `audiobookshelfEnabled` in `/api/public-config`). |
| `HOMEPULSE_ABS_URL` | *(empty)* | Internal Audiobookshelf base URL reachable from the HomePulse container (e.g., `http://audiobookshelf:80`). Required when `HOMEPULSE_ABS_ENABLED=true`. |
| `HOMEPULSE_ABS_CAST_URL` | *(empty)* | LAN-reachable Audiobookshelf base URL fetched directly by Google Cast hardware (HTTP or HTTPS with a publicly trusted CA certificate). Required when `HOMEPULSE_ABS_ENABLED=true`. |
| `HOMEPULSE_ABS_USER_TOKENS` | *(empty)* | Comma-separated 1:1 per-user Audiobookshelf tokens (`<username>:<token>,<username2>:<token2>`); alternatively mount `/run/secrets/homepulse_abs_user_tokens` (secret file takes precedence; never exposed to browser JS). |
| `HOMEPULSE_ABS_TOKEN_<USERNAME>` | *(empty)* | Optional per-user env var syntax (e.g., `HOMEPULSE_ABS_TOKEN_ALEX=eyJ...`, case-insensitive lookup), merged with `HOMEPULSE_ABS_USER_TOKENS`. |
| `HOMEPULSE_ABS_API_KEY` | *(empty)* | Optional fallback Audiobookshelf token (or `/run/secrets/homepulse_abs_api_key`) used only if no user-specific token matches the authenticated HomePulse user. |
| `HOMEPULSE_AUTH_MODE` | `dynamic_security` | Pluggable authentication mode: `dynamic_security` (default) or `oidc`. |

> **Security Reminder:** Never commit `.env` or secret files (`secrets/fhem_basic_auth`, `mosquitto/config/passwd`) to version control.

### 2.2 Eclipse Mosquitto Initial Setup (`mosquitto.conf`, `dynamic-security.json`, ACLs)

#### Broker Configuration (`mosquitto/config/mosquitto.conf`)

In the default `dynamic_security` mode, [`mosquitto/config/mosquitto.conf`](mosquitto/config/mosquitto.conf) configures Eclipse Mosquitto 2.x with:
- `allow_anonymous false` — unauthenticated clients are strictly rejected.
- `plugin /usr/lib/mosquitto_dynamic_security.so` and `plugin_opt_config_file /mosquitto/data/dynamic-security.json` — stores runtime users, groups, roles, and ACLs inside the writable persistent volume (`/mosquitto/data`) so the container root filesystem stays strictly read-only.
- `persistence true` (`persistence_location /mosquitto/data/`, `autosave_interval 300`) — persists retained shared UI configuration (`<prefix>/_homepulse/set/config`) and user access profiles across broker restarts.
- `log_dest stdout` — structured container logging without writing log files to rootfs.
- Two listeners: `1883` (`protocol mqtt`) for FHEM `MQTT2_CLIENT` and `9001` (`protocol websockets`) for internal NGINX `/ws` proxying.

#### Bootstrapping `dynamic-security.json`

Run the included bootstrap script before starting the Compose stack for the first time:

```sh
./scripts/init-mosquitto-secrets.sh
```

You will be prompted securely (with echo disabled) for:
1. The bootstrap **`admin`** password (used to sign in to HomePulse as Administrator).
2. The **`fhem`** service account password (used by FHEM's `MQTT2_CLIENT`).

Optional environment variables accepted by `scripts/init-mosquitto-secrets.sh`:
- `MOSQUITTO_DATA_VOLUME` (default: `homepulse_mosquitto_data` — must match the Compose volume name `<project>_mosquitto_data`; check with `podman volume ls` or `docker volume ls` if your project directory is not named `homepulse`).
- `HOMEPULSE_MQTT_TOPIC_PREFIX` (default: `fhem` — must match `.env`).
- `HOMEPULSE_ADMIN_USER` (default: `admin`).
- `HOMEPULSE_ADMIN_PASSWORD` / `FHEM_MQTT_PASSWORD` (for non-interactive automation).

What the script initializes inside `/mosquitto/data/dynamic-security.json` (with `0600` ownership `1883:1883`):

| Entity | Type | Permissions / ACLs Seeded |
| --- | --- | --- |
| **`Admin`**, **`User`** | Groups | Base RBAC groups referenced by HomePulse's runtime User Management. |
| **`dynsec-admin`** | Role | `subscribePattern` & `publishClientReceive` on `$CONTROL/dynamic-security/#`, `publishClientSend` on `$CONTROL/dynamic-security/v1` (priority 30). |
| **`homepulse-admin`** | Role | Read `<prefix>/#` (prio 10), write `<prefix>/+/set` & `<prefix>/+/set/+` (prio 10), write `<prefix>/_homepulse/set/#` (prio 20), plus `$CONTROL/dynamic-security` management (prio 30). |
| **`fhem-bridge`** | Role | Full `subscribePattern`, `publishClientReceive`, and `publishClientSend` on `<prefix>/#` (prio 10). |
| **`admin`** | Client | Member of group `Admin`; assigned roles `homepulse-admin` and `dynsec-admin`. |
| **`fhem`** | Client | Dedicated FHEM service client; assigned role `fhem-bridge`. |

When an Administrator later creates restricted `User` accounts in HomePulse, the UI automatically generates a dedicated per-user role (`hp-user-<username>`) in Mosquitto at runtime via `$CONTROL/dynamic-security/v1` with:
- **Explicit high-priority `DENY` (priority 100):** `publishClientSend` on `<prefix>/_homepulse/#`, plus `publishClientSend` and `subscribePattern` on `$CONTROL/#`.
- **Read-only access (priority 20):** `subscribeLiteral` & `publishClientReceive` on `<prefix>/_homepulse/set/config` and `<prefix>/_homepulse/set/profile/<username>`.
- **Scoped telemetry reads (priority 10):** `subscribePattern` & `publishClientReceive` on `<prefix>/<device>/+` strictly for weather widgets, indoor climate/contact overview sensors, assigned roommate widget, assigned rooms' devices, and individually assigned devices.
- **Scoped device control (priority 15):** `publishClientSend` on `<prefix>/<device>/set` and `<prefix>/<device>/set/+` strictly for operable devices visible on that user's Home Dashboard.

#### Self-Service Password Changes & Mandatory First-Login Change

- **First-Login Enforcement:** Newly created users default to **Require password change on first login** (`mustChangePassword: true`). Upon signing in for the first time (or after an Admin resets their password), HomePulse presents a non-dismissible **Change Your Password** screen until the user sets their own personal password.
- **Top-Right Account Menu:** Every signed-in user (`Admin` or `User`) can click their username in the top-right corner to view their sliding session status and open **Change Password**.
- **How Standard Users Change Passwords Safely:** Because standard `User` accounts have high-priority `DENY` ACLs on `$CONTROL/#`, HomePulse runs a zero-dependency loopback helper inside the frontend container (`127.0.0.1:8081`, proxied by NGINX at `POST /api/auth/change-password`). It verifies the caller's existing `(username, currentPassword)` directly against Mosquitto, applies `setClientPassword` using server-side credentials, and clears `mustChangePassword: false` on retained profiles.
  - **Zero-Config Automatic Provisioning:** If neither `HOMEPULSE_DYNSEC_ADMIN_PASSWORD` nor `/run/secrets/mosquitto_dynsec_admin` is configured, HomePulse automatically provisions a dedicated least-privilege Mosquitto service client (`hp-auth-helper` with role `hp-auth-helper-role`, limited strictly to `$CONTROL/dynamic-security/#` and `<prefix>/_homepulse/set/#` with a randomly generated 24-byte secret kept exclusively inside the container) the first time an `Admin` connects.
  - **Static Secret (Survives Cold Restarts Before Admin Connects):** In Kubernetes Helm deployments with the bundled `eclipse-mosquitto` subchart enabled, credentials are wired automatically from the Mosquitto Secret (`authHelper.autoWireBundledMosquitto: true`). In Docker/Podman Compose, you may also optionally set `HOMEPULSE_DYNSEC_ADMIN_PASSWORD` or mount `/run/secrets/mosquitto_dynsec_admin` so self-service password changes work immediately after a cold container restart even before an Admin reconnects.

#### Two-Factor Authentication (2FA TOTP)

- **User Opt-In:** Any user (`Admin` or `User`) can open the top-right **Account Menu → Two-Factor Auth (2FA)** to enroll an RFC 6238 authenticator app (Google Authenticator, Authy, 1Password, Bitwarden, FreeOTP, KeepassXC, Aegis) using an offline-rendered SVG QR code or Base32 setup key. Upon verification, 8 single-use recovery codes are displayed once.
- **Global Enforcement & First-Login Setup:** Administrators can enable **Enforce 2FA (TOTP) globally for all users** in **System & Settings** (or set `HOMEPULSE_TOTP_REQUIRED=true`). Once active, any user who has not yet enrolled 2FA is guided through a mandatory 2FA setup screen on their first sign-in following activation before accessing the dashboard, and self-service 2FA disabling is blocked.
- **Storage, Security & Admin Reset:** Per-user TOTP secrets and SHA-256-hashed recovery codes are encrypted server-side with AES-256-GCM (`AAD`-bound to each username) before persisting on retained Mosquitto topic `<prefix>/_homepulse/set/totp/<username>`. Verification includes ±30 s clock-skew tolerance, single-step replay protection, and brute-force rate limiting. If a user loses their authenticator device and recovery codes, an Administrator can click **Reset 2FA** on that user's card in **User Management**.

#### Sliding Session Inactivity Timeout

- Active sessions persist in `localStorage` across mobile/tablet browser sleep and tab suspension with a sliding inactivity window (default **7 days / 168 hours**).
- Every page load, display wake, interaction, or device command automatically resets the session expiration timer.
- If a session is not accessed for longer than the configured timeframe—or if the user's credentials are changed/revoked on Mosquitto—the stored session and credentials are purged automatically and the user is returned to the sign-in screen.
- Administrators can adjust the timeout (`1h` to `30d`) in **System & Settings → Session Inactivity Timeout** (synced via MQTT shared config) or set the container default via `HOMEPULSE_SESSION_TIMEOUT_HOURS`.

*(Note: [`mosquitto/config/acl.conf`](mosquitto/config/acl.conf) is retained only as a static reference template; in default mode, all ACLs are enforced dynamically by `mosquitto_dynamic_security.so`.)*

### 2.3 Deploying the OCI Containers (`compose.yaml`)

Because `compose.yaml` resides under `deploy/docker/` and references `./mosquitto/config/mosquitto.conf`, launch it from the **repository root** with `--project-directory .` and an explicit project name (`-p homepulse` so it attaches to the `homepulse_mosquitto_data` volume initialized in Section 2.2):

```sh
# Podman Compose
podman compose -p homepulse --project-directory . -f deploy/docker/compose.yaml up -d

# Docker Compose
docker compose -p homepulse --project-directory . -f deploy/docker/compose.yaml up -d
```

To build the frontend container locally from [`Containerfile`](Containerfile) instead of pulling the prebuilt image:

```sh
podman build -f Containerfile -t git.cooltux.net/marko/homepulse:dev-0.5.0 .
# or: docker build -f Containerfile -t git.cooltux.net/marko/homepulse:dev-0.5.0 .
```

#### Post-Startup Verification

1. **Check container health:**
   ```sh
   podman compose -p homepulse --project-directory . -f deploy/docker/compose.yaml ps
   # Both homepulse-mosquitto and homepulse-frontend should report "healthy"
   ```
2. **Verify frontend health endpoint & rendered runtime config:**
   ```sh
   curl -fsS http://127.0.0.1:8080/healthz
   # Expected: ok

   curl -fsS http://127.0.0.1:8080/config.json
   # Verify fhemBaseUrl, mqttWsPath, mqttTopicPrefix, authMode, etc.
   ```
3. **Verify container hardening defaults:**
   Both services run non-root (`frontend`: `101:101`, `mosquitto`: `1883:1883`), with `read_only: true`, `cap_drop: [ALL]`, `no-new-privileges:true`, and ephemeral `tmpfs` `/tmp` mounts. Do not weaken these settings in production.

### 2.4 Optional: OIDC / Keycloak Integration

HomePulse supports external SSO via **Keycloak** or any standards-compliant OpenID Connect provider using **Authorization Code Flow with PKCE (`S256`)**.

#### Step 1 — Configure Keycloak / OIDC Client

1. Create a public OIDC client (e.g., Client ID `homepulse`) in your realm:
   - **Standard Flow (Authorization Code):** Enabled
   - **PKCE Code Challenge Method:** `S256`
   - **Valid Redirect URIs:** `https://homepulse.example.net/*` (matching `HOMEPULSE_OIDC_REDIRECT_URI`)
   - **Web Origins:** `https://homepulse.example.net` (required for browser CORS token exchange)
2. Create RBAC groups or roles named `Admin` and `User` (or custom names configured via `HOMEPULSE_OIDC_ADMIN_GROUP` / `HOMEPULSE_OIDC_USER_GROUP`). HomePulse automatically inspects:
   - The configured `HOMEPULSE_OIDC_GROUPS_CLAIM` (default: `groups`)
   - `groups`, `roles`
   - Keycloak `realm_access.roles`
   - Keycloak client-scoped `resource_access.<clientId>.roles`
3. *(Optional)* Add custom JWT token protocol mappers for automatic user dashboard scoping:
   - `homepulse_roommate` — FHEM roommate device name (string, e.g., `rr_Alex`)
   - `homepulse_rooms` — assigned FHEM rooms (JSON array or comma-separated string)
   - `homepulse_devices` — additional individual FHEM devices (JSON array or comma-separated string)

#### Step 2 — Configure `.env` for OIDC Mode

```dotenv
HOMEPULSE_AUTH_MODE=oidc
HOMEPULSE_OIDC_ISSUER=https://keycloak.example.net/realms/smarthome
HOMEPULSE_OIDC_CLIENT_ID=homepulse
HOMEPULSE_OIDC_REDIRECT_URI=https://homepulse.example.net/
HOMEPULSE_OIDC_SCOPES=openid profile email
HOMEPULSE_OIDC_ADMIN_GROUP=Admin
HOMEPULSE_OIDC_USER_GROUP=User
HOMEPULSE_OIDC_GROUPS_CLAIM=groups
# Optional server-side NGINX auth_request JWT verifier protecting /fhem and /ws:
HOMEPULSE_OIDC_AUTH_REQUEST_URL=http://oauth2-proxy:4180/oauth2/auth
```

When `HOMEPULSE_OIDC_AUTH_REQUEST_URL` is set, HomePulse's NGINX entrypoint injects an internal `/_auth/verify` subrequest (`auth_request /_auth/verify;`) on `/fhem`, `/fhem/`, and `/ws`, forwarding the incoming `Authorization` header and `X-Original-URI` for server-side token validation.

#### Step 3 — Configure `mosquitto-go-auth`

1. Copy the template config and create the drop-in directory:
   ```sh
   mkdir -p mosquitto/config/go-auth.d
   cp mosquitto/config/go-auth.conf.example mosquitto/config/go-auth.d/go-auth.conf
   ```
2. Edit `mosquitto/config/go-auth.d/go-auth.conf` to point `auth_opt_jwt_host`, `auth_opt_jwt_getuser_uri`, `auth_opt_jwt_superuser_uri`, and `auth_opt_jwt_aclcheck_uri` to your Keycloak / ACL resolver service.
3. Create static credentials for the `fhem` TCP client (`mosquitto/config/fhem.passwd` via `mosquitto_passwd` and `mosquitto/config/fhem.acl` granting `topic readwrite fhem/#` to `user fhem`) so FHEM continues to authenticate via the `files` backend on TCP `1883`.

#### Step 4 — Start with the OIDC Compose Overlay

```sh
podman compose -p homepulse --project-directory . \
  -f deploy/docker/compose.yaml \
  -f deploy/docker/compose.oidc.yaml \
  up -d
```

The overlay ([`deploy/docker/compose.oidc.yaml`](deploy/docker/compose.oidc.yaml)) swaps Mosquitto to a `mosquitto-go-auth`-enabled image (`MOSQUITTO_GO_AUTH_IMAGE`), mounts `mosquitto-oidc.conf` and `go-auth.d`, and locks `frontend` into `HOMEPULSE_AUTH_MODE=oidc` while preserving all non-root, read-only rootfs, and capability-drop hardening.

### 2.5 FHEM Configuration (`jsonlist2`, CORS, CSRF & MQTT Bridge)

#### 2.5.1 FHEMWEB (`jsonlist2`, CORS & CSRF)

- **Same-Origin Proxy (No CORS Required):** Because HomePulse's NGINX container proxies `/fhem` on the same origin as the SPA, browser CORS headers on FHEMWEB are **not** needed in container deployments. Only set `attr WEB CORS 1` if you explicitly connect a local dev browser directly to a cross-origin FHEMWEB URL without a reverse proxy.
- **CSRF Protection (`X-FHEM-csrfToken`):** Keep FHEMWEB's default CSRF protection (`attr WEB csrfToken random`) enabled. HomePulse automatically detects `400`/`403` CSRF challenges, reads `X-FHEM-csrfToken`, and retries with `fwcsrf=<token>`.
- **Dedicated FHEMWEB / HTTP Basic Auth (Recommended):** If FHEMWEB is protected with an `allowed` device (`basicAuth`), encode `user:password` with Base64 and mount it into the `frontend` container at `/run/secrets/fhem_basic_auth` (or set `FHEM_BASIC_AUTH_B64` in `.env`).
- **Verify FHEM Discovery via the HomePulse Proxy:**
  ```sh
  curl -fsS "http://127.0.0.1:8080/fhem?cmd=jsonlist2&XHR=1" | head -c 300
  # Expected: {"Arg":"jsonlist2","Results":[ ...
  ```

#### 2.5.2 FHEM `MQTT2_CLIENT` & `MQTT_GENERIC_BRIDGE`

Apply the definitions from [`config/fhem/mqtt-bridge.cfg`](config/fhem/mqtt-bridge.cfg) in FHEM (replace `127.0.0.1` with your Mosquitto host LAN IP if FHEM runs on a different machine):

```text
# 1. Connect FHEM to Eclipse Mosquitto (TCP 1883)
define mqttBroker MQTT2_CLIENT 127.0.0.1:1883
attr mqttBroker autocreate no
attr mqttBroker username fhem
attr mqttBroker keepaliveTimeout 60
attr mqttBroker subscriptions fhem/+/set fhem/+/set/+
attr mqttBroker clientOrder MQTT_GENERIC_BRIDGE MQTT2_DEVICE
attr mqttBroker room System

# 2. Publish all FHEM readings -> fhem/<device>/<reading>
define mqttGeneric MQTT_GENERIC_BRIDGE mqtt
attr mqttGeneric IODev mqttBroker
attr mqttGeneric globalDefaults base={"fhem/$device"} pub:qos=0 pub:retain=0 sub:qos=1
attr mqttGeneric globalPublish *:topic={"$base/$name"}
attr mqttGeneric room System
```

> **Important (Avoid FHEM Restart Subscription Race):** Use explicit command topic subscriptions (`attr mqttBroker subscriptions fhem/+/set fhem/+/set/+` — replacing `fhem` with your `HOMEPULSE_MQTT_TOPIC_PREFIX` if customized, and appending extra prefixes if the broker is shared with other `MQTT2_DEVICE`s) together with `clientOrder MQTT_GENERIC_BRIDGE MQTT2_DEVICE`. Relying on `subscriptions setByTheProgram` can fail after a FHEM restart due to an initialization race between `MQTT2_CLIENT` and `MQTT_GENERIC_BRIDGE`, leaving switching commands ignored until an `mqttSubscribe` attribute is re-applied. Also ensure `mqttBroker` and `mqttGeneric` are defined **before** your controllable devices in `fhem.cfg` so `globalDefaults` (`base={"fhem/$device"}`) is available during boot.

Then store the `fhem` Mosquitto password securely in FHEM's encrypted keystore and save the FHEM configuration:

```text
set mqttBroker password <YOUR_FHEM_MQTT_PASSWORD>
save
```

Verify in FHEM that `mqttBroker` shows `STATE = opened` and `mqttGeneric` shows `IODev = mqttBroker`.

#### 2.5.3 Configuring Per-Device Control (`mqttSubscribe`)

> **Important:** `MQTT_GENERIC_BRIDGE` intentionally does **not** provide a `globalSubscribe` attribute. While `globalPublish` streams readings from *all* FHEM devices automatically, **every controllable device** you want to operate from HomePulse requires an explicit `attr <device> mqttSubscribe ...` attribute in FHEM.

Example `mqttSubscribe` patterns (for default `HOMEPULSE_MQTT_STATE_SET_STYLE=bare`, i.e., `fhem/<device>/set`):

```text
# Switch / Outlet / Smart Lock / Presence (RESIDENTS, ROOMMATE, GUEST)
attr <DEVICE> mqttSubscribe state:stopic={"$base/set"}

# Lamp (on/off + brightness, color temp, RGB, effects)
attr <LAMP> mqttSubscribe state:stopic={"$base/set"} pct|brightness|ct|rgb|effect:stopic={"$base/set/$name"}

# LightScene (scene presets, saving states, nextScene/previousScene)
attr <LIGHTSCENE> mqttSubscribe state:stopic={"$base/set"} scene|save:stopic={"$base/set/$name"}

# Multimedia (transport, volume, mute, favorites, inputs, TTS speak)
attr <MEDIA> mqttSubscribe state:stopic={"$base/set"} volume|mute|playFavorite|input|source|speak|seek:stopic={"$base/set/$name"}

# Dimmer
attr <DIMMER> mqttSubscribe state:stopic={"$base/set"} pct|dim|brightness|level:stopic={"$base/set/$name"}

# Roller Blind / Shutter / Raffstore
attr <BLIND> mqttSubscribe state:stopic={"$base/set"} position|pct|level|tilt|slat:stopic={"$base/set/$name"}

# Thermostat
attr <THERMOSTAT> mqttSubscribe desired-temp|desiredTemperature|controlMode|mode:stopic={"$base/set/$name"}

# Button / Scene Pad
attr <BUTTON> mqttSubscribe state:stopic={"$base/set"} scene|preset|action:stopic={"$base/set/$name"}

# AutoShuttersControl (ASC)
attr <ASC> mqttSubscribe state:stopic={"$base/set"} ascEnable|controlShading|hardLockOut|partyMode|selfDefense|sunriseTimeWeHoliday|shutterASCenableToggle:stopic={"$base/set/$name"}

# Weather (optional manual refresh button)
attr <WEATHER> mqttSubscribe update:stopic={"$base/set/$name"}
```

If you configure `HOMEPULSE_MQTT_STATE_SET_STYLE=state`, change `state:stopic={"$base/set"}` to `state:stopic={"$base/set/state"}`. You can also copy the exact pre-filled `attr <device> mqttSubscribe ...` command for any discovered device directly from HomePulse's **Device Inspector** dialog (see [Section 4.1](#41-inspect-readings--fhem-metadata-dialog)).

### 2.6 Alternative: Kubernetes / Helm Deployment

For Kubernetes clusters, use the security-hardened Helm chart under [`deploy/kubernetes/charts/homepulse/`](deploy/kubernetes/charts/homepulse/README.md). It complies with the Kubernetes `restricted` Pod Security Standard, optionally deploys the bundled `eclipse-mosquitto` subchart with an idempotent `init-dynamic-security` initContainer, supports Ingress / Gateway API (`HTTPRoute` and `TCPRoute` for MQTT TCP `1883`), and integrates with External Secrets Operator. Refer to [`deploy/kubernetes/charts/homepulse/README.md`](deploy/kubernetes/charts/homepulse/README.md) for the complete Helm parameter reference.

---

## 3. Initial Administrative Steps

### 3.1 First Sign-In & Verification

1. Open HomePulse in your browser (`http://localhost:8080` or your HTTPS URL).
2. Sign in:
   - **`dynamic_security` mode:** Enter your bootstrap `admin` username and password created by `scripts/init-mosquitto-secrets.sh`. HomePulse authenticates directly against Mosquitto over `/ws` and queries `$CONTROL/dynamic-security/v1` (`getClient`) to confirm `Admin` authority.
   - **`oidc` mode:** Click **Sign in with Keycloak / OIDC**, authenticate at your Identity Provider, and confirm your account is in the configured `Admin` group.
3. Verify the **Admin Workspace**:
   - **Sidebar:** Displays `Home Dashboard`, `All Devices`, `Plots & History`, `Rooms`, `Categories / Trades`, `User Management`, `System & Settings`, and `About`.
   - **Top Bar:** Displays global search (`/` or `Ctrl+K`), green **`MQTT Live`** status badge, cache age / TTL indicator, manual **`Sync`** button, role pill, Kiosk Mode button (`Shift+K`), Theme toggle, and Sign Out button.

> **Tip — Safe Testing in Demo Mode:** Before touching production devices, you can explore every widget and RBAC role without a live FHEM server by selecting **Admin Demo** (`/?demo=admin`), **Alex (Restricted User)** (`/?demo=alex`), or **Guest** (`/?demo=guest`) on the sign-in screen.

### 3.2 Setting Up Users & Permissions (RBAC)

HomePulse enforces a strict two-group RBAC model across **both** the frontend UI (route guards + component rendering) and the MQTT broker (least-privilege Mosquitto ACLs):

| Capability | `Admin` Group | `User` Group (Restricted) |
| --- | --- | --- |
| **Navigation & Routes** | Home Dashboard, All Devices, Rooms, Categories/Trades, Plots & History, Search, User Management, System & Settings | **Home Dashboard only** by default; optionally **Home Dashboard + assigned Rooms list** when enabled by an Admin (all unassigned rooms and Admin routes remain hidden & blocked by `guardNavView`) |
| **Visible Dashboard Content** | 4 KPI cards, Exceptions Panel, Residents, Weather & Outdoor, Pinned Plots, Pinned Devices, Room Quick-Jump, Active Lights | **Default:** (1) **Indoor Climate**, (2) **Doors & Windows**, (3) **Exceptions & Attention** (read-only), (4) **Weather** widgets, (5) assigned **Roommate** widget, (6) devices in assigned **Rooms**, (7) **Additional Assigned Devices**. **With Room List enabled:** Home Dashboard adds **Active Lights & Switches** and **System Health** KPI cards alongside **Indoor Climate**, **Doors & Windows**, **Exceptions & Attention**, **Weather**, and assigned **Roommate**, while assigned room devices are accessed via the room list. |
| **Operating Devices** | All devices | Only operable devices visible on their Home Dashboard or assigned rooms |
| **Modifying Device Properties / Config** | Full access (Inspect modal, aliases, rooms, widget/sensor types, pins, hidden items, shared config, `Sync`) | **Strictly prohibited** (no Inspect/Pin/Edit buttons in UI; broker `DENY` on `<prefix>/_homepulse/#` and `$CONTROL/#`) |

#### Creating & Editing Users (`dynamic_security` Mode)

1. Open **User Management** from the Sidebar.
2. *(Optional)* Click **Sync Broker** to import any accounts already present in Mosquitto Dynamic Security (the `fhem` bridge service account is automatically excluded from UI management).
3. Click **New User** (or **Edit Access** on an existing user card):
   - **Username:** 2–48 characters (`a-z`, `A-Z`, `0-9`, `.`, `_`, `-`). Cannot be renamed after creation.
   - **Display Name:** Friendly name displayed in the Top Bar and greeting (up to 64 characters).
   - **RBAC Group / Role:** Choose `User (Restricted Home Dashboard only)` or `Admin (Full access & configuration)`.
   - **Mosquitto Password:** Required (minimum 6 characters) for new accounts; leave empty when editing to keep the current password, or enter a new password to reset it at runtime.
   - **Account enabled:** Uncheck to immediately disable the client in Mosquitto (`disableClient`) without deleting their profile.
4. For **`User`** accounts, configure their Home Dashboard & navigation scope:
   - **Allow room list navigation:** Optional checkbox (off by default). When enabled, the user sees a room list (in the Sidebar and Kiosk bar) containing all rooms assigned to them and can open each room to view and operate its devices. Their **Home Dashboard** then displays **Active Lights & Switches**, **Indoor Climate**, **Doors & Windows**, **System Health**, **Exceptions & Attention**, **Weather**, and their assigned **Roommate** widget.
   - **Assigned Roommate Widget:** Select the user's FHEM `ROOMMATE`, `RESIDENTS`, or `GUEST` device (or any device overridden to `presence`). Shown in the **My Presence** section on their dashboard.
   - **Assigned Rooms:** Click room chips to grant access to all non-hidden devices in those rooms (shown in the room list when enabled, or grouped by room on the user's dashboard).
   - **Additional Individual Devices:** Use the filter box and checkboxes to grant individual devices outside the user's assigned rooms (e.g., front door smart lock or a single thermostat). Automatically deduplicated against weather, roommate, and assigned rooms.
5. *(Recommended)* Expand **Preview generated Mosquitto Dynamic Security ACLs** to verify the exact `ALLOW`/`DENY` topic rules that will be pushed to Mosquitto.
6. Click **Create User & Sync ACLs** (or **Save & Sync ACLs**). HomePulse executes the batch against `$CONTROL/dynamic-security/v1` with **zero broker restart** and publishes the retained profile directory to `<prefix>/_homepulse/set/users` and `<prefix>/_homepulse/set/profile/<username>`.

> **Operational Best Practice — Re-Syncing ACLs After Adding FHEM Devices:** Because Mosquitto Dynamic Security grants `User` accounts explicit per-device topic rules (`<prefix>/<device>/+` and `<prefix>/<device>/set`), whenever you add new FHEM devices to a room already assigned to a `User` (or reassign a device's room in Inspect), open that user in **User Management** and click **Save & Sync ACLs** to refresh their broker ACL role (`hp-user-<username>`).

**Safety Guardrails:** HomePulse prevents deleting your currently active Admin session account or deleting the last remaining enabled `Admin` account.

#### Role & Scope Mapping (`oidc` Mode)

In OIDC mode, passwords and `Admin`/`User` role membership are controlled by Keycloak / your Identity Provider:
- **Role Resolution:** Any user carrying the configured `HOMEPULSE_OIDC_ADMIN_GROUP` (default `Admin`), `admin`, or `homepulse-admin` in their JWT claims receives `Admin` access; all other authenticated users receive the restricted `User` role.
- **Dashboard Scoping (`roommate`, rooms, extra devices, room list):** Configure assignments either directly as JWT claims (`homepulse_roommate`, `homepulse_rooms`, `homepulse_devices`, `homepulse_allow_room_list`) **or** by creating a matching username profile in **User Management** (stored as retained MQTT profile metadata). When JWT claims are present on the token, they take precedence over broker-stored fallback assignments.

### 3.3 Importing & Verifying FHEM Devices

#### 1. Initial `jsonlist2` Discovery & Manual Sync

- On first live sign-in (or whenever the browser cache is empty or past its TTL), HomePulse automatically runs `GET /fhem?cmd=jsonlist2&XHR=1` via `/fhem`.
- To trigger a fresh import at any time (for example, right after adding devices or changing FHEM attributes), click **Sync** in the Top Bar or **Sync jsonlist2 Now** under **System & Settings → localStorage Cache & Source**.
- **Normalization Rules:**
  - Devices are stored flatly in Zustand as `Record<string, FhemDevice>` with stable room and category indices.
  - Display labels use FHEM `Attributes.alias` (falling back to `Name`).
  - Devices without an FHEM `room` attribute are placed in the **`Unsorted`** room.
  - Infrastructure FHEM device types (`Global`, `FHEMWEB`, `FileLog`, `autocreate`, `eventTypes`, `notify`, `at`, `DOIF`, `DOIFtools`, `MQTT2_CLIENT`, `MQTT2_SERVER`, `MQTT_GENERIC_BRIDGE`, `telnet`, `DbLog`, `SVG`, `weblink`, `configDB`, `FHEM2FHEM`, `HMLAN`, `HMUARTLGW`, `CUL`, `VCCU`, `ACTIONDETECTOR`, `allowed`, `FhemTestUtils`) and devices in `room=hidden` or `room=system` are classified as **system devices** and hidden by default — with an automatic exemption for FHEM Wiki energy counter-statistics `DOIF` devices (`di_counter` / `di_counter_new`) outside `room=hidden`/`system` so they appear directly in rooms and Power & Energy views. Enable **Show system devices** in **System & Settings** if you need to inspect other infrastructure devices.

#### 2. Verifying `localStorage` Caching

Open **System & Settings → localStorage Cache & Source** to inspect:
- **Cached devices:** Count of visible devices vs total discovered devices (including system devices).
- **Last `jsonlist2` sync:** Timestamp and relative age of the last structural sync.
- **Cache TTL status:** Remaining time before automatic re-discovery (default **60 minutes**, configurable from `1` to `1440` minutes in **Metadata Cache TTL**).
- **Clear Cache:** Removes cached device metadata from `localStorage` (`homepulse:devices:v1`); follow with **Sync `jsonlist2` Now** to perform a clean re-import.

Browser storage separation (for auditing & troubleshooting):

| Storage Key | Backend | Purpose |
| --- | --- | --- |
| `homepulse:devices:v1` | `localStorage` | Persisted `jsonlist2` normalized devices, structural indices, and `lastSyncedAt` timestamp. |
| `homepulse:settings:v1` | `localStorage` | Connection endpoints, theme, TTL, and synced Admin UI overrides. |
| `homepulse:auth_session:v1` | `sessionStorage` | Active authenticated session metadata (cleared on browser close). |
| `homepulse:mqtt_pwd_session` | `sessionStorage` | Active session MQTT password (never written to `localStorage`). |

#### 3. Checking Live MQTT Event Flow

1. Verify the Top Bar badge displays **`MQTT Live`** (green).
2. Open **System & Settings → Live MQTT Stream** (displays the latest 60 MQTT frames with direction, topic, payload, and timestamp):
   - **`SUB` rows** confirm incoming readings published by FHEM `MQTT_GENERIC_BRIDGE` on `<prefix>/<device>/<reading>`. Each message calls `updateReading(device, reading, value)` and re-renders only that single device card.
   - **`PUB` rows** confirm outbound control commands sent by HomePulse on `<prefix>/<device>/set` or `<prefix>/<device>/set/<cmd>`.
3. Operate a test switch or light and confirm:
   - A `PUB` frame appears in **Live MQTT Stream**.
   - FHEM executes the command and publishes the updated state back as a `SUB` frame.
   - The device card transitions from `syncing` / `Sending…` to its updated live state (`Confirmed`).

### 3.4 Troubleshooting Discovery, Caching & MQTT Event Flow

| Symptom | Likely Cause | Resolution |
| --- | --- | --- |
| **`FHEMWEB discovery failed` or `non-JSON response`** | Wrong `FHEM_UPSTREAM`, FHEMWEB requires Basic Auth, or HTTPS certificate verification failed. | Test `curl http://127.0.0.1:8080/fhem?cmd=jsonlist2&XHR=1`. Check container logs (`podman logs homepulse-frontend`), verify `FHEM_UPSTREAM`, `/run/secrets/fhem_basic_auth`, and `FHEM_UPSTREAM_TLS_VERIFY` / `FHEM_UPSTREAM_CA_CERT`. |
| **Newly added FHEM devices do not appear** | `localStorage` cache is still within its 1-hour TTL, device is in `room=hidden`/`system`, or room/device is hidden in HomePulse. | Click **Sync** in the Top Bar. Check **System & Settings → Hidden Rooms & Devices** and **Show system devices**. |
| **Devices appear in `Unsorted`** | Device has no `room` attribute in FHEM. | Set `attr <device> room <RoomName>` in FHEM and click **Sync**, or assign a room override in HomePulse's **Device Inspector**. |
| **Device mapped to wrong widget or sensor type** | Missing `genericDeviceType` or non-standard `PossibleSets` in FHEM. | Open the device's **Inspect** dialog (`i`) and override **Widget Type** (and **Sensor Type** if `sensor`). |
| **`MQTT Live` is connected, but readings never update** | FHEM `MQTT2_CLIENT` is disconnected, `MQTT_GENERIC_BRIDGE` `globalPublish` is missing, or `HOMEPULSE_MQTT_TOPIC_PREFIX` mismatches FHEM's `base={"fhem/$device"}`. | Check `mqttBroker` `STATE` in FHEM (`opened`), verify `globalPublish *:topic={"$base/$name"}`, and confirm prefix alignment in **System & Settings**. For `User` accounts, click **Save & Sync ACLs** in **User Management**. |
| **Clicking a widget does nothing in FHEM** | Target FHEM device lacks `attr <device> mqttSubscribe ...`, or `State Command Topic` (`bare` vs `state`) mismatches `stopic`. | Open the device's **Inspect** dialog, copy the generated **FHEM `mqttSubscribe`** command, apply it in FHEM, and verify `PUB` frames in **Live MQTT Stream**. |
| **Switching stops working after a FHEM restart (until `mqttSubscribe` is re-applied to one device)** | `MQTT2_CLIENT` uses `attr mqttBroker subscriptions setByTheProgram` (initialization race with `MQTT_GENERIC_BRIDGE` on startup/reconnect), or `mqttGeneric` is defined *after* controllable devices in `fhem.cfg`. | Replace `setByTheProgram` with static command subscriptions (`attr mqttBroker subscriptions fhem/+/set fhem/+/set/+`) and set `attr mqttBroker clientOrder MQTT_GENERIC_BRIDGE MQTT2_DEVICE`, then `save`. Also ensure `mqttBroker` and `mqttGeneric` appear before controllable devices in `fhem.cfg`, and verify with `get mqttGeneric devinfo` after restart. |
| **`ACL denied subscription` in `User` session** | New device was added to an assigned room after the user's ACL role was last generated. | Sign in as `Admin`, open **User Management → Edit Access** for that user, and click **Save & Sync ACLs**. |
| **WebSocket drops every ~60 seconds** | External reverse proxy (NGINX / Ingress / Traefik) has a 60s idle proxy read timeout on `/ws`. | Increase `proxy_read_timeout` and `proxy_send_timeout` to `3600s`–`86400s` on `/ws` (see [Section 1.5.1](#151-external-https-termination-browser--homepulse)). |

---

## 4. Administrative Device Configuration for HomePulse / Properties

All administrative device overrides are stored in HomePulse and synchronized automatically across all browser sessions and wall tablets via retained MQTT on **`<prefix>/_homepulse/set/config`** — meaning you can tailor labels, rooms, widget types, and display modes without altering your underlying FHEM configuration unless you choose to.

### 4.1 Inspect Readings & FHEM Metadata Dialog

> **RBAC Restriction:** The **Inspect Readings & FHEM Metadata** dialog (`DeviceDetailModal`) is available **exclusively to the `Admin` role**. Restricted `User` accounts have no Inspect (`i`), Pin, or History Plot buttons on device cards.

To open the dialog:
- Click the **`i`** (*Inspect readings & FHEM metadata*) icon or click directly on the device title/alias on any device card.
- Click the **chart icon** (*View `93_DbLog` history plot*) on a card to open the dialog directly on the **History Plot (DbLog)** tab.
- Press `Esc` or click `×` to close.

#### Dialog Header & Quick Actions

- **Identity Line:** Shows the effective display alias, raw FHEM device `Name`, FHEM `TYPE`, effective widget type (plus `(auto: <detected>)` when overridden), effective sensor sub-type (when applicable), and effective Category/Trade.
- **Pin to Dashboard / Unpin:** Pins or unpins the device in the **Pinned Devices** section of the Admin Home Dashboard.
- **Hide Device / Show Device:** Toggles visibility across Home Overview, Sidebar, Rooms, Categories, Search, and Exceptions (shows a **`Hidden via room`** warning pill if hidden through its room).

#### Tab 1 — `Overview & Config`

The **Overview & Config** tab is organized into four diagnostic and configuration sections:

1. **Widget Configuration (Property Overrides & Shared Sync Status)**
   A status pill in the section header indicates real-time cross-session sync state (`Synced across sessions`, `Syncing across sessions…`, `Pending MQTT sync`, `Sync error`, or `Local session only`). Available controls:
   - **Custom Alias:** Override the FHEM `alias` (up to 80 characters) and click **Apply**; click **`FHEM`** to revert to the FHEM attribute.
   - **Room Assignment:** Enter one or more comma-separated room names and click **Apply** to reassign the device inside HomePulse (immediately updates Sidebar room counts, room views, and `User` room-based access); click **`FHEM`** to revert.
   - **Widget Type:** Override the auto-detected widget (`Auto (<detected>)` or any of the 16 supported widget types). Automatically updates the device's Category/Trade grouping. Click **`Auto`** to revert.
   - **Sensor Type** *(visible when effective widget is `sensor`)*: Override auto-detection (`Auto`, `Brightness Sensor`, `Motion Detector`, `Door Contact`, `Window Contact`, `Water Sensor`, `Appliance Status`, or `Generic Sensor`).
   - **Energy Reading** *(visible when effective widget is `sensor`)*: Select any reading from that device (e.g., `energy_kWh`, `statEnergyDay`, `ENERGY_Today`, `Verbrauch_Zyklus`) to render as its **Energy** metric alongside the device's `state` reading (with automatic unit preservation/inference and cross-session MQTT sync). Click **`Auto`** to revert to default detection (`energy` / `ENERGY_Total` / `total_energy`).
   - **Button Display Mode** *(visible when effective widget is `button`)*: Override the global default (`Default`, `actions`, `toggle`, or `press`).
   - **Thermostat Display Mode** *(visible when effective widget is `thermostat`)*: Override the global default (`Default`, `dial`, or `slider`).
   - **100% Position Meaning** *(visible when effective widget is `blind`)*: Override global/auto semantics (`Default`, `100_open`, or `100_closed`).
   - **Indoor Climate Alerts** *(visible for thermostats and temperature/humidity sensors)*: Shows whether the sensor was **Auto-excluded** (`Freezer / Cooling Appliance`, `Outdoor Sensor`, `Weather Device`, `Water / Leak Sensor`, or `Appliance / Non-Room Probe`), or lets you check **Ignore indoor temperature & humidity alerts** to exclude sensors in garages/fridges/storage from indoor temperature averages and climate anomaly alerts (battery and offline alerts remain active).
   - **FHEM `mqttSubscribe`:** Displays a ready-to-use `attr <device> mqttSubscribe ...` snippet tailored to the device's effective widget type and your active `State Command Topic` style (`bare` vs `state`), complete with a one-click **Copy** button.

2. **Live Readings (`N`)**
   An alphabetically sorted live table showing every FHEM reading key, its current value, and its FHEM timestamp (`YYYY-MM-DD HH:MM:SS`). Because this table subscribes directly to the device's Zustand slice, **incoming MQTT reading updates appear instantaneously** without closing or refreshing the modal — making it ideal for verifying live MQTT telemetry flow and checking exact reading keys for `93_DbLog` plots or troubleshooting.

3. **MQTT Topic Mapping**
   Displays the exact resolved topics HomePulse expects for this device:
   - `Read:` `<prefix>/<device>/<reading>`
   - `Write:` `<prefix>/<device>/set` (or `<prefix>/<device>/set/state` when `state` style is active)
   - `Param:` `<prefix>/<device>/set/<command>`

4. **FHEM Attributes & Internals**
   Displays the raw FHEM metadata captured from `jsonlist2`:
   - `room` — FHEM `Attributes.room` list
   - `group` — FHEM `Attributes.group`
   - `genericDeviceType` — FHEM `Attributes.genericDeviceType` (used as a high-priority classification hint)
   - `DEF` — FHEM `Internals.DEF` (shown when present, e.g., `readingsGroup` definitions or hardware addresses)
   - `PossibleSets` — Parsed FHEM `PossibleSets` list, including parsed numeric slider bounds and step sizes (e.g., `desired-temp(5..30, step 0.5)`) or `Read-only (none)`.

#### Tab 2 — `History Plot (DbLog)`

- Automatically discovers plottable numeric and binary readings on the device and pre-selects up to 3 default series (selectable up to **6 series** via color-coded reading chips).
- Renders an interactive SVG chart querying FHEM `93_DbLog` (`get <DbLog> - - <from> <to> <device>:<reading> ...`) with range presets (`1h`, `6h`, `24h`, `7d`, `30d`, `90d`), custom date range, dual Y-axes (auto-assigned when units differ), drag-to-zoom, hover/touch crosshair tooltip, live MQTT tail append, and CSV export.
- Click **Save as Plot** to persist the configured chart under **Plots & History** and embed it inside the device's primary room (synced across sessions via retained MQTT).

### 4.2 Global Defaults, Visibility & Cross-Session Sync

In addition to per-device overrides inside the Inspect dialog, Admins can manage global defaults under **System & Settings**:

- **Global Widget Display Defaults:** Set system-wide defaults (and bulk-reset all per-device overrides) for:
  - **Roller blind 100% scale** (`Auto-detect from FHEM`, `100% = Open`, `100% = Closed`)
  - **Thermostat display mode** (`Circular Dial`, `Classic Linear Slider`)
  - **Button display mode** (`On / Off & Action Buttons`, `Single Toggle Button`, `Simple Press Button`)
  - **Indoor Climate widget** (`Thermostats only (Default)` or `All indoor sensors (Thermostats & Sensors)`, synced via MQTT to both Admin and User Home Dashboards)
- **Bulk Reset Counters:** Whenever custom widget types, sensor types, aliases, room assignments, or muted climate alerts exist, dedicated **Reset All** buttons appear in **System & Settings → localStorage Cache & Source**.
- **Hidden Rooms & Devices:** Click room chips or individual device **Hide / Show** buttons (or add manual rules by exact name) to hide rooms/devices globally; container defaults can be pre-seeded via `HOMEPULSE_HIDDEN_ROOMS` and `HOMEPULSE_HIDDEN_DEVICES`.
- **Shared Config Sync:** Click **Push Now** to force-republish the full shared configuration payload to retained Mosquitto topic `<prefix>/_homepulse/set/config` for all connected browsers and tablets.
- **Automated Energy & Cost Dashboard (`Energy & Costs` view, `/?view=energy`):** Standalone analytics view accessible to **all signed-in users** (via Sidebar, TopBar view switcher, or KioskBar — full configuration for `Admin`, strictly read-only viewing for `User` accounts with no Configure, Inspect, Pin, History, or FHEM refresh write actions). Aggregates hourly (`Today`), daily (`7 Days` / `30 Days`), and monthly (`12 Months`) kWh consumption, PV yield, grid import/export, autarky %, self-consumption %, import cost, feed-in revenue, PV savings, prorated standing charge, and month-end cost projections directly from `93_DbLog` (with optional `93_DbRep` discovery & pre-computed rollup display), and **always displays all Energy Widgets** (Minol eMonitoring, DOIF counter statistics, utility calculators & smart meters) regardless of which FHEM room they reside in (including hidden rooms, `room=hidden`, `room=system`, `Unsorted`, or unassigned rooms). Requires **no dedicated FHEM helper device** (`DOIF`, `ElectricityCalculator`, or `dummy`) — Admins can pick from auto-detected readings or enter any raw `<device>:<reading>` series logged in `93_DbLog` (cumulative `kWh` / `Wh`, daily delta `kWh`, or instantaneous `W` integrated to `kWh`), configure tariffs & currency, export UTF-8 CSV, and sync the configuration across all sessions via MQTT shared config.

---

### 4.3 Widget Types & Sub-Modes Reference

#### 4.3.1 Home Dashboard Overview Widgets (Aggregate Status Cards)

These composite overview widgets are computed automatically across all visible devices and are rendered on **both** the `Admin` Home Overview and the restricted `User` Home Dashboard:

| Overview Widget | Metrics & Behavior | Exclusion / Override Options |
| --- | --- | --- |
| **`Indoor Climate`** | Computes the live average indoor temperature (`°C`) across visible **thermostats only** (`measured-temp` / `temperature`) by default — or across thermostats and all indoor climate sensors when configured by an Admin — plus the number of actively heating thermostats (`valve >= 10%`, or `All valves idle`). On `Admin` views, clicking jumps to the `Climate` category; on `User` views, it is a static read-only card. | Configurable globally under **System & Settings → Indoor Climate widget** (and **Home Overview → Customize**) between **`Thermostats only (Default)`** and **`All indoor sensors`**. Automatically excludes `weather` devices, outdoor sensors (by room, name/alias/group, or outdoor temp reading keys), cooling appliances (`freezer`, `fridge`, `Kühlschrank`, `Gefrier*`, `TK*`), water leak sensors, and non-room probes (`aquarium`, `pool`, `boiler`, `vorlauf`/`rücklauf`, `sauna`, `server_rack`). Any additional device can be excluded via **Ignore indoor temperature & humidity alerts** in its Inspect dialog. |
| **`Doors & Windows`** | Aggregates every visible door and window contact (`sensor` kinds `door` and `window`, plus devices reporting contact/door/window readings). Displays **`All Closed`** (`Perimeter secured`) or **`<N> Open`** with up to two open/tilted contact names (marking tilted windows as `(tilted)`). On `Admin` views, open contacts in rooms with active heating are escalated to warning-level exceptions. | Controlled via each contact sensor's **Sensor Type** (`door` vs `window`) in the Inspect dialog and global room/device visibility rules. |
| **`Active Lights & Switches`** *(Admin only)* | Displays `<active> / <total>` illuminated lamps, active switches, and non-shading dimmers plus summed live wattage (`W`). Clicking jumps to `Lighting`. | Controlled by `widgetType` classification and visibility rules. |
| **`System Health` & Exceptions Panel** *(Admin only)* | Displays `Healthy` or `<N> Offline` plus total flagged exceptions (critical alarms / jammed smart locks, unreachable/dead devices, low/critical batteries, open windows while heating, indoor humidity ≥ 70%/80% or indoor temp < 14 °C). | Individual climate anomaly alerts can be muted directly from the Exceptions Panel or via the device's Inspect dialog. |

#### 4.3.2 Auto-Mapping Precedence (16 Device Widget Types)

When HomePulse normalizes `jsonlist2`, `classifyWidgetType()` evaluates each device in strict priority order (unless overridden manually in **Inspect → Widget Type**):

1. `readingsGroup` (`TYPE=readingsGroup` or `genericDeviceType=readingsGroup`)
2. `asc` (FHEM `AutoShuttersControl` master device)
3. `fritzSmart` (FHEM `72_FritzSmart.pm` / `72_FRITZBOX.pm` router devices)
4. `energy` (Minol eMonitoring `JsonMod`, FHEM Wiki DOIF counter statistics `di_counter_new`, `ElectricityCalculator` / `GasCalculator` / `WaterCalculator`, `OBIS` / `SMLUSB` / `VzLogger` / `EMONITOR`, or `genericDeviceType=energy`/`meter`)
5. `presence` (`RESIDENTS`, `ROOMMATE`, `GUEST`, or presence state setters)
6. `thermostat` (setpoint setters such as `desired-temp` / `desiredTemperature` / `target-temp` / `occupied_heating_setpoint`, or `genericDeviceType=thermostat`)
7. `weather` (`Weather`, `PROPLANTA`, `DWD_OpenData`, `OpenWeatherMap`, `KS300`, `WS3600`, `HMWDS100`, etc.)
8. `lock` (`NUKIDevice`, `Nuki`, `KeyMatic`, `Danalock`, HmIP-DLD, smart locks)
9. `multimedia` (`SONOS`/`SONOSPLAYER`, `DENON_AVR`, `YAMAHA_AVR`, `ONKYO_AVR`, `PIONEERAVR`, `KODI`, `SB_PLAYER`/`LMS`, `MPD`, `HEOSPLAYER`, `MUSICCAST`, `CHROMECAST`/`fhempy googlecast`, `PLEX`, `ECHODEVICE`, `SPOTIFY`, `LGTV`/`WEBOSTV`, `SAMSUNGAV`, `SONY_BRAVIA`, `PANASONIC`/`VIERA`, `ENIGMA2`, `HARMONY`, `BOSEST`, or any device with playback readings such as `transportState` or `currentTitle`)
10. `lightScene` (FHEM `31_LightScene.pm` devices)
11. `blind` (`ROLLO`, `SOMFY`, `Jarolift`, `DUOFERN`, `Siro`, `Tahoma`, `Velux`, shutter/blind setters)
12. Explicit `button` (`genericDeviceType=button` / pushbutton hints)
13. `lamp` (`HUEDevice`, `Yeelight`, `WifiLight`, `MilightDevice`, `WLED`, `Tradfri`, `Tuya_Light`, or light attributes/color setters)
14. `dimmer` (generic non-lamp `pct`/`dim`/`brightness`/`level`/`position`/`bri` slider actuators)
15. `switch` (binary `on`/`off` controls)
16. Fallback `button` (momentary triggers, single-action devices, or scene/action pads)
17. `sensor` (read-only telemetry, contacts, motion, brightness, water leak fallback)

#### 4.3.3 Detailed Reference of All 16 Widget Types & Sub-Modes

##### 1. `switch` — Binary Switch & Power Plug
- **Controls & Display:** `ON`/`OFF` status pill, accessible toggle switch (`on`/`off` via `state`), live power consumption readout (`W`), and cumulative energy footer (`kWh`) when readings exist.
- **Sub-Modes / Overrides:** None (override to `lamp` for lighting visuals or `button` for momentary triggers).
- **FHEM Control:** `attr <dev> mqttSubscribe state:stopic={"$base/set"}`

##### 2. `lamp` — Smart Lamp (On/Off, Dimmer, Tunable White & RGB)
- **Controls & Display:** Illuminated bulb icon button (tinted dynamically by active RGB color or Kelvin warmth) and power toggle switch. Sub-controls appear automatically based on `PossibleSets`:
  - **Brightness:** Range slider (`0–100%`) + quick preset chips (`25%`, `50%`, `75%`, `100%`) mapped to `pct`, `brightness`, `bri`, `dim`, or `level`.
  - **Color Temperature:** Gradient slider + `Warm` (`2700 K`), `Neutral` (`4000 K`), `Daylight` (`6000 K`) presets; automatically converts between Mireds and Kelvin (`ct`, `color_temp`, `colortemp`, `kelvin`).
  - **RGB Color:** 7 curated swatches (`Warm Amber`, `Coral`, `Rose`, `Violet`, `Sky Blue`, `Mint`, `Soft White`) plus native custom color picker (`+`), respecting `#RRGGBB` vs bare `RRGGBB` formats (`rgb`, `color`, `hex`).
  - **Effects / Scenes:** Dropdown selector when `effect`, `scene`, or `preset` options exist.
  - **Telemetry:** Optional live wattage (`W`) and cumulative energy (`kWh`).
- **FHEM Control:** `attr <dev> mqttSubscribe state:stopic={"$base/set"} pct|brightness|ct|rgb|effect:stopic={"$base/set/$name"}`

##### 3. `dimmer` — Generic Level / Percentage Dimmer
- **Controls & Display:** Percentage readout (`0–100%`), power toggle button, continuous range slider, and quick presets (`Off`/`Closed`, `25%`, `50%`, `100%`). Automatically adapts icon and label (`brightness` vs `open`) if categorized under shading.
- **Sub-Modes / Overrides:** Override to `lamp` for color/CT lighting features or `blind` for shutter transport buttons and slat visuals.
- **FHEM Control:** `attr <dev> mqttSubscribe state:stopic={"$base/set"} pct|dim|brightness|level:stopic={"$base/set/$name"}`

##### 4. `button` — Push-Button, Trigger & Action Pad (3 Sub-Modes)
- **Controls & Display:** Momentary trigger controls with live MQTT delivery feedback states (`Sending…` → `Sent` / `Sent to broker` → `Confirmed` / `FHEM confirmed`, or `Failed` / `Not connected`).
- **Sub-Modes** *(global default in Settings; per-device override in Inspect → Button Display Mode)*:
  - **`actions` (`On / Off & Action Buttons`, default):** Renders a single full-width hero trigger button if only one action exists, or a responsive multi-button action pad grid (switches to compact dense grid for 5+ actions) plus a `Last state` readout line.
  - **`toggle` (`Single Toggle Button`):** Renders a single large toggle button showing current binary `On`/`Off` highlight and an action hint (`Tap to turn off` / `Tap to turn on` / `Next: <action>`).
  - **`press` (`Simple Press Button`):** Clean, stateless `"Press"` button without persistent state readout — ideal for door openers/buzzers, garage impulses, or doorbell triggers.
- **FHEM Control:** `attr <dev> mqttSubscribe state:stopic={"$base/set"} scene|preset|action:stopic={"$base/set/$name"}`

##### 5. `thermostat` — Heating & Climate Thermostat (2 Display Modes + 5 Deviation Tones)
- **Controls & Display:** Current measured temperature, target setpoint control (`min`/`max`/`step` parsed from `PossibleSets`), valve opening pill (`Valve <N>%`), relative humidity `%`, `Window open` indicator, and heating mode selector chips (`controlMode`, `mode`, `system_mode`, `preset`).
- **Display Sub-Modes** *(global default in Settings; per-device override in Inspect → Thermostat Display Mode)*:
  - **`dial` (`Circular Dial`, default):** Interactive 270° SVG arc gauge (`135°` to `405°`) with draggable knob, scale tick marks, keyboard support (`ArrowUp`/`Down`/`Left`/`Right`, `Home`/`End`), and `−`/`+` step buttons.
  - **`slider` (`Classic Linear Slider`):** Compact numeric `−`/`+` stepper beside current temperature, paired with a full-width horizontal range slider.
- **5-Step Temperature Deviation Color Coding (`measured − desired`):**
  - `cold_strong` (`≤ −1.5 °C`): Significantly below target (cool blue accent)
  - `cold` (`−1.5 °C` to `−0.5 °C`): Below target (light blue accent)
  - `target` (`−0.5 °C` to `+0.5 °C`): On target (green/emerald accent with check badge)
  - `warm` (`+0.5 °C` to `+1.5 °C`): Above target (amber accent)
  - `warm_strong` (`≥ +1.5 °C`): Significantly above target (warm orange/red accent)
- **FHEM Control:** `attr <dev> mqttSubscribe desired-temp|desiredTemperature|controlMode|mode:stopic={"$base/set/$name"}`

##### 6. `blind` — Roller Blind, Shutter & Venetian Raffstore (3 Scale Modes)
- **Controls & Display:** Animated window/slat curtain graphic showing real-time openness and motion arrows, `Open` / `Stop` / `Close` transport buttons, position slider (`0–100% open`), preset chips (`Closed`, `25%`, `50%`, `75%`, `Open`), optional favorite button (`my`), optional **Slat Tilt** slider (`tilt`, `slat`, `slatLevel`, `slat_position`, `angle`, `lamelle`, `LEVEL_2`), lockout warning pill, motor power (`W`), and ASC next `Drive Up` / `Drive Down` schedule hints.
- **Scale Sub-Modes** *(configured via `HOMEPULSE_BLIND_100_MODE`, global default in Settings, per-device override in Inspect → 100% Position Meaning, or the inline **`100% = Open` / `100% = Closed`** toggle button in the widget footer)*:
  - **`auto` (`Auto-detect from FHEM`, default):** Infers inversion automatically from FHEM module conventions and attributes.
  - **`100_open` (`100% = Open`):** `100%` represents fully open and `0%` fully closed.
  - **`100_closed` (`100% = Closed`):** `100%` represents fully closed and `0%` fully open (inverted scale normalized visually so HomePulse always displays intuitive openness).
- **FHEM Control:** `attr <dev> mqttSubscribe state:stopic={"$base/set"} position|pct|level|tilt|slat:stopic={"$base/set/$name"}`

##### 7. `lock` — Smart Door Lock (Nuki, KeyMatic, Danalock, HmIP-DLD)
- **Controls & Display:** Hero state badge (`Locked`, `Unlocked`, `Unlatched`, `Locking`, `Unlocking`, `Unlatching`, `Motor blocked / Jammed`, `Uncalibrated`), primary action buttons (`Lock`, `Unlock`, `Unlatch`, and optional `Lock 'n' Go`), door sensor chip (`Door open` / `Door closed`), battery percentage pill (with charging icon and critical/low colors), lock mode & last-action metadata, cloud vs local connection badge, and firmware version.
- **Safety & Alerting Features:**
  - **Two-Tap Unlatch Guard:** Clicking `Unlatch` switches the button to **`Tap again`** for 4 seconds before transmitting the door-opening command, preventing accidental unlatching.
  - **Inline & Dashboard Warnings:** Surfaces alerts for jammed/blocked motors (critical exception), lock disconnected, failed command codes, and low keypad or door-sensor accessory batteries.
- **FHEM Control:** `attr <dev> mqttSubscribe state:stopic={"$base/set"}`

##### 8. `presence` — Household & Roommate Presence (`RESIDENTS` / `ROOMMATE` / `GUEST`)
- **Controls & Display:** Current presence pill + interactive 6-state button grid:
  - `home` (*Home*), `gotosleep` (*Go to sleep*), `asleep` (*Asleep*), `awoken` (*Awoken*), `absent` (*Absent*), `gone` (*Gone*).
- **Variants:**
  - **Group (`RESIDENTS`):** Displays `<present>/<total> present` counter and breakdown footnote (`Home`, `Asleep`, `Absent`).
  - **Individual (`ROOMMATE` / `GUEST`):** Displays optional `location` pill and `Mood` footnote; assignable per `User` account under **User Management → Assigned Roommate Widget** so users can update their own status from their restricted Home Dashboard.
- **FHEM Control:** `attr <dev> mqttSubscribe state:stopic={"$base/set"}`

##### 9. `weather` — Weather Station & Multi-Day Forecast
- **Controls & Display:** Condition-colored hero icon (with day/night icon variants), current temperature, condition text, feels-like temperature, daily `H`/`L`, UV index pill (green `< 3`, amber `3–7.9`, critical `≥ 8`), sunrise/sunset times, active weather alert banner (when present), optional manual refresh button (`update`), live telemetry tiles (`Humidity` + dew point, `Wind` speed + compass arrow + gust, `Pressure` + rising/falling/steady trend, `Rain` chance/mm, `Clouds` %, `Light` lx/klx, `Visibility` km), and a multi-day forecast with normalized min/max temperature range bars.
- **Layout Variant:** Automatically expands to a wide card (`is-weather-wide`) when multi-day forecast data is present. Always shown in the **Weather** section of restricted `User` Home Dashboards.
- **FHEM Control:** Optional `attr <dev> mqttSubscribe update:stopic={"$base/set/$name"}` (all weather readings stream read-only via `globalPublish`).

##### 10. `sensor` — Read-Only Telemetry, Contacts & Appliance Status (7 Sub-Modes)
- **Sub-Modes** *(auto-detected by `detectSensorKind()`, overridable per device in Inspect → Sensor Type)*:
  1. **`brightness` (`Brightness Sensor`):** Illuminance hero (`lx` / `klx`), sun/moon icon, qualitative level badge, logarithmic brightness meter (`0`, `100`, `1k`, `10k+ lx`), and secondary metric chips.
  2. **`motion` (`Motion Detector`):** Active vs idle PIR motion/occupancy indicator badge (accent card highlight while motion is active) plus secondary metrics (e.g., integrated lux or temperature).
  3. **`door` (`Door Contact`):** Open/closed door icon with alert card styling when open; feeds the **Doors & Windows** overview widget and **Exceptions** panel.
  4. **`window` (`Window Contact`):** Custom 3-state SVG window graphic (**`closed`**, **`tilted`**, **`open`**) with distinct color tones; feeds the **Doors & Windows** overview widget and heating-room open-window alerts.
  5. **`water` (`Water Sensor`):** Water leak / flood detector (`Dry`, `Damp`, `Water Detected`) for Zigbee/Phoscon (`HUEDevice` / `ZHAWater` / Aqara `lumi.sensor_wleak`), Zigbee2MQTT (`water_leak`), Homematic (`HM-Sec-WDS` / `HmIP-SWD`), and Shelly Flood sensors; highlights triggered cards with warning/critical alert styling, surfaces secondary readings (such as internal temperature or active tamper alerts), raises critical leak alarms in **Exceptions & Attention**, and auto-excludes internal chip temperature from indoor room climate averages.
  6. **`appliance` (`Appliance Status`):** Read-only operating status indicator for appliances such as dishwashers and washing machines (`TYPE=dummy` with `webCmd: ":"` and `devStateIcon`, or any device overridden to `sensor` / `Appliance Status`). Automatically evaluates FHEM `devStateIcon` rules (both Perl `{ ReadingsVal($name, 'state', 0) ... }` blocks and static `<regex>:<icon>@<color>` mappings) to render themed vector icons (`scene_dishwasher`, `scene_washing_machine`, animated `Ventilator_wind`), `Running` (`ON`) / `Drying` (`DRY`) / `Ready` (`OFF`) hero statuses, card-level amber (running) and gold (drying) highlights, a read-only 3-phase `Off` / `On` / `Dry` bar for appliances supporting a drying phase, and optional secondary telemetry chips (such as wattage or energy).
  7. **`generic` (`Generic Sensor`):** Responsive multi-metric telemetry grid displaying climate, CO₂, air quality, power, energy, voltage, signal, or raw state readings with semantic value coloring. When a custom **Energy Reading** is configured in **Inspect**, both the device's `state` reading and the selected energy reading are displayed side-by-side (and specialized sensors surface the selected energy reading as a secondary metric chip beneath their state hero).
- **FHEM Control:** Read-only — no `mqttSubscribe` attribute required (streams via `globalPublish`).

##### 11. `asc` — AutoShuttersControl Master Dashboard
- **Controls & Display:** Always renders in wide format (`is-asc-wide`). Includes:
  - Header KPI chips (`ASC Active`/`Disabled`, shutter count & enabled count, active shading count, open windows, lockouts) and master action buttons (`Renew Timers` → `renewAllTimer`, `Scan` → `scanForShutters`).
  - Global feature toggles: `ascEnable`, `controlShading`, `selfDefense`, `hardLockOut`, `partyMode`, `sunriseTimeWeHoliday`.
  - Global config strip showing astro modes, twilight/temperature/wind/rain sensors, freeze threshold, comfort mode, and linked `RESIDENTS` device.
  - Per-shutter summary table with live position bar, `Drive Up`/`Drive Down` schedules & privacy times, shading status badge (`Shading In`, `Out`, reserved, `Off`), `Last Drive`, status flags (window open, lockout, party, anti-freeze), clickable shutter names (opens shutter Inspect modal for Admins), and per-shutter **`On`/`Off`** toggle (`shutterASCenableToggle`).
- **Responsive Layout Variant:** On mobile viewports (`≤ 640px`), automatically renders stacked cards with a footer **`Table` / `Cards`** toggle button to switch between card view and horizontal scrollable table view.
- **FHEM Control:** `attr <dev> mqttSubscribe state:stopic={"$base/set"} ascEnable|controlShading|hardLockOut|partyMode|selfDefense|sunriseTimeWeHoliday|shutterASCenableToggle:stopic={"$base/set/$name"}`

##### 12. `readingsGroup` — Native FHEM `33_readingsGroup` Composite Table
- **Controls & Display:** Evaluates FHEM `readingsGroup` `DEF` specs and attributes (`valueFormat`, `valueIcon`, `valueStyle`, `valueSuffix`, `mapping`, `commands`) using a safe, zero-`eval` parser. Includes specialized visual renderers for Homematic radiator valves (progressive 4-fin valve icons) and temperature deviations, clickable device links (Admin inspect), and clickable interactive commands dispatched to the underlying target FHEM devices.
- **Layout Variants:** Automatically switches between wide (`is-rg-wide`, `< 4` columns) and full-width (`is-rg-full`, `≥ 4` columns), and includes a mobile **`Table` / `Cards`** layout toggle.
- **FHEM Control:** No `mqttSubscribe` required on the `readingsGroup` itself; configure `mqttSubscribe` on the underlying target devices if using clickable `commands`.

##### 13. `multimedia` — Smart Speakers, AVRs, TVs, Bose SoundTouch, Spotify & `98_MediaList`
- **Auto-Detection:** Matches **Sonos** (`SONOS`, `SONOSPLAYER`), **Denon / Yamaha / Onkyo / Pioneer / Marantz** AVRs, **Kodi / XBMC**, **Squeezebox / LMS** (`SB_PLAYER`), **MPD / Mopidy**, **HEOS**, **MusicCast**, **Chromecast / Google Cast** (`fhempy googlecast`), **Plex / Jellyfin**, **Echo / Alexa** (`ECHODEVICE`), **Spotify**, TV modules (**LG WebOS**, **Samsung**, **Sony Bravia**, **Panasonic Viera**, **Enigma2 / VU+ / VDR**), **Harmony**, **Bose SoundTouch (`BOSEST`)**, `genericDeviceType` media hints, and any generic device reporting playback readings such as `transportState`, `currentTitle`, `playStatus`, or `mediaPlayerState`. Grouped under the **Multimedia** category (`media`).
- **Display & Bose SoundTouch (`BOSEST`):** Renders cover art thumbnails (`art`, `coverUrl`, `albumArt`, etc., with safe URL validation and graceful fallback), title, artist, album, station badge (`stationName`, `currentRadio`, `currentStation`), progress bar, and animated playing equalizer. For **Bose SoundTouch**, `PLAY_STATE` / `PAUSE_STATE` / `BUFFERING_STATE` / `STOP_STATE` are mapped accurately and standby mode (`source=STANDBY`, `state=standby`, or `standby=1`) is always reported as **Off**.
- **Playback, Audio & 5-Category Selection:** Transport controls (`prev`, `play`/`playpause`, `pause`, `stop`, `next`), power `On`/`Off`, volume slider + `−`/`+` steppers + mute, and dynamic selectors for **Source/Input**, **Station**, **Favorites/Presets**, **Scenes/Sound Modes**, and **Apps** — automatically falling back to an inline manual-entry input whenever an FHEM command provides no predefined option list.
- **Spotify Integration:** Expandable **Spotify** drawer with personal playlists (filter + 1-click play), multi-category search (**Tracks**, **Albums**, **Artists**, **Playlists**), playback redirection (`transferPlayback`) to another Spotify Connect device, and prominent error banners (`lastError` / `error` / expired token states).
- **Music Collection via FHEM `98_MediaList` (version 2026):** Whenever a `TYPE=MediaList` device exists in FHEM, every multimedia tile gains a **Collection** drawer whose playback commands always target **that tile's specific player** (so multi-room Bose/Sonos setups play on the selected tile):
  - **Playlists:** Saved playlists with track counts and **Protected** badges, instant filtering, and 1-click playback.
  - **Artists:** Fuzzy search (tolerating imprecise spelling and diacritics) with **Random** album, **Latest** album, **All** albums, and **Folder** actions.
  - **Folders:** Directory navigation (`..` + subfolders), in-folder search, tracks with artist/album/duration, **Play Folder**, and strict enforcement that **individual tracks** can only be played via the MediaList's dedicated player (`MediaList_PlayerDevice`).
  - **Feedback:** Notifications and warnings from `MediaList` (e.g., missing `MediaList_PlayerStartCommand`) are rendered directly below the player.
- **Audiobookshelf Integration (`fhempy googlecast`, opt-in via `HOMEPULSE_ABS_ENABLED=true`):** Adds an expandable **Audiobookshelf** drawer on `fhempy googlecast` devices (available to both `Admin` and `User` accounts within their RBAC device scope):
  - **Strict Server-Side Token Isolation:** All metadata, proxied cover art, library search, session sync/close (`/api/audiobookshelf/*`), and Cast dispatch (`POST /api/audiobookshelf/play`) authenticate the active HomePulse user server-side (Mosquitto Dynamic Security or OIDC JWT), map the username 1:1 to their Audiobookshelf token (`HOMEPULSE_ABS_USER_TOKENS` / `/run/secrets/homepulse_abs_user_tokens`, `HOMEPULSE_ABS_TOKEN_<USERNAME>`, or optional `HOMEPULSE_ABS_API_KEY`), and dispatch `set <castDevice> play url=<castUrl>` internally via `/fhem` (with automatic `X-FHEM-csrfToken` handling) so no Audiobookshelf token ever reaches the browser or MQTT payloads.
  - **Direct Play & Multi-File HLS:** Single-file items (`.m4b` / single `.mp3`) start via Direct Play with automatic one-shot resume seeking once the Cast player enters `PLAYING`; multi-file `.mp3` audiobooks request HLS transcoding (`.m3u8`) for seamless chapter jumping.
  - **Tabs, Controls & Cross-Session Sync:** Includes **Continue Listening**, **Library & Search** (with debounced search), and **Chapters** tabs, `-15s` / `+30s` relative seek and prev/next chapter buttons, automatic progress sync every 30s while playing and immediately on pause/stop/chapter jump/completion, and retained cross-session metadata on `<prefix>/_homepulse/state/abs/<castDevice>` (read-only subscribe/receive ACL for `User`, preserving `DENY` publish on `<prefix>/_homepulse/#` and `$CONTROL/#`).
- **FHEM Control:** `attr <dev> mqttSubscribe state:stopic={"$base/set"} volume|mute|playFavorite|preset|input|source|station|scene|startApp|transferPlayback|playPlaylistByName|search|speak|seek:stopic={"$base/set/$name"}`

##### 14. `lightScene` — Native FHEM `31_LightScene.pm` Scene Controller
- **Auto-Detection:** Matches `TYPE=LightScene`, `genericDeviceType=lightScene`, or devices with a `scene:` enum alongside `nextScene` / `previousScene` / `setcmd` / `save`+`remove`. Grouped under **Lighting** (`lighting`).
- **Controls & Display:** Active-scene hero with semantic tone coloring & icons (`warm`, `bright`, `cinema`, `night`, `off`, `accent`), previous/next scene cycling (`previousScene` / `nextScene`), responsive scene preset grid with live MQTT command feedback, live member light status chips resolved from `Internals.DEF` (clickable to inspect for Admins), optional **All Off** action, and an Admin-only expandable **Save Scene** (`save`) form.
- **FHEM Control:** `attr <dev> mqttSubscribe state:stopic={"$base/set"} scene|save:stopic={"$base/set/$name"}`

##### 15. `fritzSmart` — Native FHEM `72_FritzSmart.pm` / `FRITZBOX` Router Control
- **Auto-Detection:** Matches `TYPE=FritzSmart` or `TYPE=FRITZBOX` (or `genericDeviceType=router`/`network` with `box_*` readings). Renders in wide 2-column format (`is-fritz-wide`) under **Other**.
- **Controls & Display:**
  - **Router Hero & WAN Status:** Model (`Internals.MODEL`), FRITZ!OS version (`box_fwVersion`), firmware update badge (`box_fwUpdate`), mesh role (`box_meshRole`), local IP (`Internals.HOST`), WAN status pill (`Connected` / `Disconnected` + `WAN_ACCESS_TYPE`), immediate readout refresh (`update`), and an Admin-only two-step confirmed **Reboot** (`reboot`) action.
  - **Telemetry Strip:** DSL/WAN sync speeds (`box_dsl_downStream` / `box_dsl_upStream`), live traffic rates (`box_rateDown` / `box_rateUp`), external IPv4/IPv6 + WAN uptime + IPv6/DoT chips, system load (`box_powerRate`), optional CPU temperature (`box_cpuTemp`), and router uptime (`box_uptime`).
  - **Wireless, Radio & Service Controls:** 1-click toggles for **WLAN** (`wlan`), **Guest WLAN** (`guestWlan`), **2.4 GHz** (`wlan2.4`), **5 GHz** (`wlan5`), **6 GHz** (`wlan6`), **DECT** (`dect`), **MAC Filter** (`macFilter`), answering machines (`tam <idx> on|off` with unread voicemail badges), and VPN tunnels (`enableVPNshare <idx> on|off`).
  - **Collapsible Detail Drawers:** Filterable & searchable **Clients** table (parsed from `mac_*` readings with WLAN/LAN port, link speed, color-coded RSSI, and static IP), **Phone** list (DECT handsets & TAM message counts), **VPN** tunnel list, and Admin-only **Tools** (`rescanWLANneighbors`, `energyMode`, `dnsFilter`).
- **FHEM Control:** `attr <dev> mqttSubscribe state:stopic={"$base/set"} wlan|guestWlan|wlan2.4|wlan5|dect|macFilter|tam|enableVPNshare|energyMode|dnsFilter:stopic={"$base/set/$name"}`

##### 16. `energy` — Energy Analytics, Minol eMonitoring & DOIF Counter Statistics
- **Auto-Detection:** Matches **Minol eMonitoring** `JsonMod` devices (`data.dashboard.dashboard.*` / `data.heizung.chart.*`), **FHEM Wiki DOIF counter-statistics** devices (`di_counter` / `di_counter_new` with `<dev>.<reading>.day`, `.last_day`, `.month`, `.last_month`, `.year`, `.last_year`, `.counter`, automatically exempted from hidden `DOIF` system devices), FHEM utility calculators (`ElectricityCalculator`, `GasCalculator`, `WaterCalculator`), smart meter modules (`OBIS`, `SMLUSB`, `VzLogger`, `EMONITOR`), or `genericDeviceType=energy`/`meter`. Grouped under **Power & Energy** (`power`).
- **Minol eMonitoring Mode (`is-energy-full`):**
  - **Dashboard Tab:** Renders 3-column comparison rows for **Heizung (`kWh`)**, **Warmwasser (`kWh`)**, and **Kaltwasser (`m³`, auto-normalized from Minol's `unitText` quirk)** showing `Aktuelle zu Vorperiode` SVG bars, `Anteil am Gesamtverbrauch` dual NE/LG donut gauges, and `Pro m²` bars against the stepped benchmark reference line, plus the derived living area badge (`~m²`) and manual `reread` trigger.
  - **Medium Detail Tabs (`Heizung`, `Warmwasser`, `Kaltwasser`):** Toggle between **`Gesamt`** (12-month SVG bar chart + stepped `REF` benchmark line + interactive hover readout) and **`Je Raum`** (smooth monotone cubic spline multi-room curves with clickable room filter pills), paired with the complete per-meter readings table (`Raum`, `Geräte-Nr.`, `Ablesung`, `− Anfang`, `= Verbrauch`, `* Bewertung`, `≙ kWh/m³`, `Summe`).
- **DOIF Counter & Smart Meter Mode (`is-energy-wide` / `is-energy-full`):**
  - Displays a multi-counter grid with medium filter pills (`Alle`, `Strom`, `PV`, `Gas`, `Wasser`, `Heizung`), live `Zählerstand`, optional current wattage (`W`), and proportional current-vs-previous bars for **Hour**, **Today**, **Month**, and **Year** with optional cost chips (`€`) and PV-aware delta pills (positive solar yield delta highlighted green; consumption reductions highlighted green).
- **FHEM Control:** Optional `attr <dev> mqttSubscribe state:stopic={"$base/set"}` (for `reread` / `update` refresh); all telemetry streams automatically via `globalPublish`.

#### 4.3.4 Quick Reference Matrix

| Widget Type | Sub-Modes / Variants | Global Default | Per-Device Override | `mqttSubscribe` Needed |
| --- | --- | --- | --- | --- |
| `switch` | Binary toggle + optional power/energy | — | Widget Type | Yes (`state`) |
| `lamp` | Binary / Dimmer / CT (Kelvin/Mired) / RGB / Effects (auto by `PossibleSets`) | — | Widget Type | Yes (`state` + params) |
| `lightScene` | Scene preset grid, prev/next cycling, member pills & Admin `save` | — | Widget Type | Yes (`state`, `scene`, `save`) |
| `dimmer` | Lighting vs Shading label/icon | — | Widget Type | Yes (`state` + level) |
| `button` | `actions` (default), `toggle`, `press` | Settings | Inspect | Yes (`state` + optional scene) |
| `thermostat` | `dial` (default), `slider`; 5-step deviation colors | Settings | Inspect | Yes (`desired-temp`, `mode`) |
| `blind` | `auto`, `100_open`, `100_closed`; optional slat tilt & favorite | Env + Settings | Inspect + Inline button | Yes (`state`, `position`, `tilt`) |
| `lock` | Lock / Unlock / 2-tap Unlatch / Lock 'n' Go + accessory alerts | — | Widget Type | Yes (`state`) |
| `presence` | Group (`RESIDENTS`) vs Individual (`ROOMMATE`/`GUEST`), 6 states | — | Widget Type + User Assignment | Yes (`state`) |
| `weather` | Compact vs Wide (with multi-day forecast) | — | Widget Type | Optional (`update`) |
| `multimedia` | Speaker / Cast / AVR / TV + transport, volume, favorites, inputs & TTS | — | Widget Type | Yes (`state` + `volume`, `playFavorite`, …) |
| `fritzSmart` | Wide FRITZ!Box router card + WAN/DSL, WLAN/Guest/DECT/TAM/VPN toggles & client drawers | — | Widget Type | Yes (`state` + `wlan`, `guestWlan`, `dect`, `tam`, `enableVPNshare`, …) |
| `energy` | Minol eMonitoring (Dashboard, Monthly+REF, Per-Room Splines, Meter Table) & DOIF/Calculator/OBIS counter stats | — | Widget Type | Optional (`state` for `reread`/`update`) |
| `sensor` | `brightness`, `motion`, `door`, `window`, `water`, `appliance`, `generic` | — | Inspect (`Sensor Type`, `Energy Reading` + Climate Mute) | No (read-only) |
| `asc` | Wide table + Mobile `Cards`/`Table` toggle | — | Widget Type | Yes (`state` + ASC toggles) |
| `readingsGroup` | Wide (`<4` cols) vs Full (`≥4` cols) + Mobile `Cards`/`Table` toggle | — | Widget Type | On target devices only |
