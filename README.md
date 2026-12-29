# HomePulse — Smart Home Web Frontend for FHEM

HomePulse is a modern, high-performance smart home web frontend for **FHEM**, built with **React**, **TypeScript**, **Zustand** (persisted `localStorage` caching), and **`mqtt.js`** over WebSockets, packaged as hardened non-root OCI containers alongside **Eclipse Mosquitto**.

> **Documentation:** See **[OPERATIONS_MANUAL.md](OPERATIONS_MANUAL.md)** for full prerequisites, installation, RBAC setup, and widget configuration, **[FEATURES.md](FEATURES.md)** for the full list of implemented and planned features, and **[SCREENSHOTS.md](SCREENSHOTS.md)** for demo screenshots of both the `Admin` and restricted `User` views.

## Architecture

- **Hybrid Communication**
  - **Discovery (HTTP GET):** Fetches device metadata, attributes (`room`, `alias`, `group`), initial `Readings`, and `PossibleSets` via FHEMWEB (`GET /fhem?cmd=jsonlist2&XHR=1`) with automatic `X-FHEM-csrfToken` support.
  - **Live Data & Control (MQTT over WebSockets):** Streams real-time readings and sends control commands bidirectionally via `mqtt.js` (`ws://` / `wss://` through `/ws`) backed by an external **Eclipse Mosquitto** broker connected to FHEM via `MQTT2_CLIENT` (`autocreate no`) and `MQTT_GENERIC_BRIDGE`.
  - **Native Interactive Plots (`93_DbLog`):** Queries historical PostgreSQL/SQL time-series data through the existing `/fhem` proxy (`get <DbLog> - - ...`) with LTTB downsampling, dual Y-axes, drag-to-zoom, and live MQTT tail append.
- **Pluggable Authentication & RBAC (`Admin` & `User`)**
  - **Default Mode (`dynamic_security`):** Uses Eclipse Mosquitto's `mosquitto_dynamic_security.so` plugin to manage users, `Admin`/`User` groups, and least-privilege topic ACLs at runtime via `$CONTROL/dynamic-security/v1` (no broker restart) directly from the Admin **User Management** UI.
  - **Optional Mode (`oidc`):** Supports Keycloak / OIDC PKCE + JWT authentication configurable via environment variables (`HOMEPULSE_AUTH_MODE=oidc`), reverse-proxy token verification for `/fhem` and `/ws`, and a `mosquitto-go-auth` broker overlay ([compose.oidc.yaml](compose.oidc.yaml)).
  - **Strict Role Boundaries:**
    - **`Admin`:** Full access to Home Dashboard, Rooms, Categories/Trades, Plots & History, Global Search (`/` / `Ctrl+K`), System & Settings, User Management, manual sync, and device property editing (widget types, sensor types, aliases, room assignments).
    - **`User`:** Strictly locked to the **Home Dashboard** (no Sidebar, Rooms, Categories, Search, Settings, or Admin views). Displays exclusively **Indoor Climate**, **Doors & Windows**, **Weather** widgets, the user's assigned **Roommate** widget, devices in explicitly assigned rooms, and individually assigned devices. Users can operate visible devices but cannot modify device properties (enforced in both UI and Mosquitto ACLs).
- **Normalized State & Granular Re-Rendering**
  - Devices are stored flatly in Zustand as `Record<string, FhemDevice>` alongside stable structural indices (`deviceIds`, `rooms`, `roomIndex`, `categoryIndex`).
  - Incoming MQTT messages invoke `updateReading(device, reading, value)`, replacing only the single affected device/reading while preserving strict object identity for sibling devices.
- **Caching & Cross-Session Sync**
  - Zustand `persist` middleware caches `jsonlist2` metadata in `localStorage` with a configurable TTL (default **1 hour**), paired with an Admin manual **Sync** button.
  - Admin UI configurations (widget types, sensor types, aliases, room overrides, blind scales, hidden items, dashboard pins, and saved DbLog plots) sync across sessions via retained MQTT (`<prefix>/_homepulse/set/config`).

---

## Quick Start (OCI Containers — Podman or Docker)

### 1. Configure environment & Mosquitto Dynamic Security

```sh
cp .env.example .env
# Edit .env to set FHEM_UPSTREAM (e.g., 192.168.178.10:8083 or https://fhem.example.net)

# Initialize Mosquitto Dynamic Security (Admin group, User group, bootstrap admin & fhem client)
./scripts/init-mosquitto-secrets.sh
```

### 2. Configure FHEM (`MQTT2_CLIENT` + `MQTT_GENERIC_BRIDGE`)

Apply [config/fhem/mqtt-bridge.cfg](config/fhem/mqtt-bridge.cfg) to your FHEM server and store the broker password in FHEM's encrypted keystore:

```text
set mqttBroker password <YOUR_FHEM_MQTT_PASSWORD>
```

Key requirements enforced by the snippet:
- `MQTT2_CLIENT` has `attr mqttBroker autocreate no`.
- `MQTT_GENERIC_BRIDGE` globally publishes readings to `fhem/<device>/<reading>` via `globalPublish`, while incoming control subscriptions (`fhem/<device>/set` and `fhem/<device>/set/<cmd>`) are configured per controllable device via `mqttSubscribe`.

### 3. Build and start the OCI stack

```sh
podman compose up -d --build
# or
docker compose up -d --build
```

Open `http://localhost:8080`, sign in with your bootstrap `admin` account, and create restricted `User` accounts with assigned roommate widgets, rooms, and devices under **User Management**.

#### Optional: Starting in OIDC / Keycloak Mode

1. Copy `mosquitto/config/go-auth.conf.example` to `mosquitto/config/go-auth.d/go-auth.conf` and configure your Keycloak issuer and ACL endpoints.
2. Set `HOMEPULSE_AUTH_MODE=oidc`, `HOMEPULSE_OIDC_ISSUER`, and `HOMEPULSE_OIDC_CLIENT_ID` in `.env`.
3. Launch with the OIDC compose overlay:
   ```sh
   podman compose -f compose.yaml -f compose.oidc.yaml up -d --build
   ```

> **SELinux note (Fedora / RHEL Podman hosts):** Append `:Z` to bind mounts in `compose.yaml` if SELinux denies read access to `./mosquitto/config/*`.

---

## Container Security Hardening

Both services in `compose.yaml` follow least-privilege OCI security defaults:

| Control | `frontend` (NGINX Unprivileged) | `mosquitto` (Official `eclipse-mosquitto:2.0`) |
| --- | --- | --- |
| Non-root user | `101:101` (`nginx`) on port `8080` | `1883:1883` (`mosquitto`) |
| Read-only rootfs | `read_only: true` + `tmpfs /tmp` | `read_only: true` + `tmpfs /tmp` + `mosquitto_data` volume |
| Capabilities | `cap_drop: [ALL]`, `no-new-privileges` | `cap_drop: [ALL]`, `no-new-privileges` |
| Network exposure | HTTP `8080` (proxies `/fhem` & `/ws`) | TCP `1883` only; WebSockets (`9001`) internal only |
| Auth & Secrets | Optional FHEM Basic Auth via `/run/secrets/fhem_basic_auth` or OIDC `auth_request` verifier (server-side only) | `mosquitto_dynamic_security.so` (`dynamic-security.json` in `mosquitto_data`) or `mosquitto-go-auth` for OIDC; anonymous disabled |

---

## Local Development & Demo Mode

```sh
npm install
npm run dev          # Starts Vite dev server with /fhem and /ws proxies
npm run test         # Runs Vitest unit tests
npm run build        # Type-checks and builds production bundle
npm run screenshots  # Captures the 10 Demo Mode screenshots into docs/screenshots/
```

Without a live FHEM server, sign in on the start screen using **Admin Demo** (`/?demo=admin`) or **Alex (Restricted User)** (`/?demo=alex`) to explore every widget, RBAC restriction, DbLog plot, and simulated live MQTT update.
