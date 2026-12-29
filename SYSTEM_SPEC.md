# SYSTEM_SPEC.md
## HomePulse Architecture

1. **Goal & Stack:**
   - Build a smart home web frontend for FHEM using **React**, **TypeScript**, **Zustand** (with `persist` middleware for `localStorage` caching), and `mqtt.js`.

2. **Communication (Hybrid):**
   - **Discovery:** Initial HTTP GET via `FHEMWEB` (`?cmd=jsonlist2&XHR=1`) to fetch all devices, attributes (`room`, `alias`, `group`), readings, and `PossibleSets`.
   - **Live Data & Control:** Bidirectional **MQTT over WebSockets** (`ws://` / `wss://`) via an external **Eclipse Mosquitto** broker. Connect FHEM using `MQTT2_CLIENT` (`autocreate no`) and `MQTT_GENERIC_BRIDGE`.

3. **Data Model & Performance:**
   - Normalize devices flatly as `Record<string, FhemDevice>`.
   - Incoming MQTT messages update only the affected reading (`updateReading(device, reading, value)`) for granular re-rendering.

4. **Information Architecture (UI):**
   - **Home:** Compact status and exceptions dashboard.
   - **Navigation:** Grouped primarily by FHEM `room`, supplemented by categories/trades and search (visible to `Admin` role only).
   - **Widgets:** Auto-mapped via `possibleSets` and `readings` (switch, dimmer, thermostat, sensor, roommate, weather).

5. **Caching:**
   - Store `jsonlist2` metadata with a timestamp (e.g., 1-hour TTL) in `localStorage` plus a manual sync button (Admins only or strictly scoped).

6. **User Management, Authentication & Authorization (RBAC):**
   - **Pluggable Auth Architecture:** Implement two interchangeable authentication modes behind a unified auth interface:
     - **Default Mode — Mosquitto Dynamic Security Plugin (`dynamic_security`):** Manage users, groups, and ACL roles at runtime via `$CONTROL/dynamic-security/v1` without restarting the broker. Include an Admin UI section to create/edit users and assign rooms, individual devices, and the roommate widget.
     - **Optional Mode — OIDC / Keycloak (`oidc`):** Support external identity providers (e.g., Keycloak via JWT/OIDC) as an alternative, configurable via environment variables. Reverse proxy verifies tokens for `/fhem` and `/ws`; Mosquitto resolves authentication/ACLs via an auth plugin (e.g., `mosquitto-go-auth`).
   - **Groups / Roles:** Support two distinct groups: `Admin` and `User`.
   - **`Admin` Permissions:**
     - Full access to the entire frontend (Home Dashboard, all Room views, Categories/Trades, Search, Settings, and User Management).
     - Allowed to control/switch all devices and modify device properties/configurations (e.g., overriding sensor types, widget mappings, aliases, or room assignments).
   - **`User` Permissions & Restricted View:**
     - **Strict View Restriction:** The frontend MUST display **only** the **Home Dashboard** for the `User` role. Navigation items, routes, and tabs for Rooms, Categories, Search, Settings, and Admin panels MUST be hidden and inaccessible (enforced via route guards and UI rendering).
     - **Dashboard Content for `User`:** Render exclusively the following sections/widgets:
       1. `Indoor Climate` overview widget
       2. `Doors & Windows` overview widget
       3. `Weather` widgets
       4. The specific `roommate` widget assigned to that user
       5. All devices belonging to the rooms explicitly assigned to that user
       6. All individual devices additionally assigned to that user
     - **Action Restrictions:** Users are permitted to **operate/switch** the devices visible on their Home Dashboard (e.g., toggle lights, adjust thermostats). Users are strictly **prohibited from modifying any device properties** (such as changing sensor types, widget mappings, labels, or configurations). Enforce these restrictions in both the frontend UI (no edit controls/menus) and the backend/Mosquitto ACLs.

7. **OCI Containers & Security:**
   - Provide `Containerfile`/`Dockerfile` and `compose.yaml` for both frontend and Mosquitto.
   - **Frontend:** Multi-stage build (Node.js to NGINX/Caddy) with reverse proxy for `/fhem` and `/ws`.
   - **Mosquitto:** Official `eclipse-mosquitto` image with `mosquitto_dynamic_security.so` enabled by default, using mounted volumes (`mosquitto.conf`, `dynamic-security.json`, persistence, and optional auth plugin config for OIDC mode).
   - **Security:** Run as non-root, use read-only root filesystem where possible, and inject secrets via environment variables or mounted files.

8. **Documentation, Feature List & Screenshots:**
   - **Feature List (`FEATURES.md`):** Create and continuously maintain a dedicated `FEATURES.md` file documenting all implemented and planned features. Keep it updated whenever features are added, modified, or removed. Link `FEATURES.md` directly from `README.md`.
   - **Screenshot Overview (`SCREENSHOTS.md`):** Create a dedicated `SCREENSHOTS.md` file containing a maximum of **10 screenshots**, stored under a local directory (e.g., `docs/screenshots/`). Link `SCREENSHOTS.md` directly from `README.md`.
   - **Screenshot Source & Distribution:**
     - Capture all screenshots exclusively from the **demo version** of the application (mock/demo data, no real personal or production device data).
     - Show **2–3 screenshots** in the **`Admin` role** view (e.g., full navigation/room overview, device property editing, or user management).
     - Show the **remaining screenshots** (up to 7–8) in the restricted **`User` role** view (Home Dashboard with `Indoor Climate`, `Doors & Windows`, `Weather` widgets, `roommate` widget, assigned rooms, and individually assigned devices).
   - **Operations Manual (`OPERATIONS_MANUAL.md` / `docs/operations-manual.md`):** Create and maintain a comprehensive operations manual linked from `README.md`, covering the following sections:
     1. **Prerequisites for Operating HomePulse:** Hardware/software requirements, container runtime (Docker/Podman), FHEM version and required modules (`FHEMWEB`, `MQTT2_CLIENT`, `MQTT_GENERIC_BRIDGE`), network/port requirements, and TLS/reverse-proxy considerations.
     2. **Installation & Commissioning:** Step-by-step deployment of the OCI containers (`compose.yaml`), Mosquitto initial setup (`mosquitto.conf`, `dynamic-security.json`, ACLs), optional OIDC/Keycloak integration, and FHEM configuration (`jsonlist2` / CORS and MQTT bridge).
     3. **Initial Administrative Steps:**
        - **Setting up Users & Permissions:** Creating `Admin` and `User` accounts, assigning rooms, individual devices, and the `roommate` widget (via Mosquitto Dynamic Security Admin UI or OIDC role mapping).
        - **Importing & Verifying FHEM Devices:** Running the initial `jsonlist2` discovery/sync, verifying `localStorage` caching, checking MQTT live event flow, and troubleshooting missing or unmapped devices.
     4. **Administrative Device Configuration for HomePulse / Properties:**
        - **Inspect Readings / FHEM Metadata Dialog:** Detailed explanation of the dialog showing raw FHEM readings, `Attributes`, `Internals`, `PossibleSets`, and live MQTT update status, as well as how to use it for diagnostics and property overrides.
        - **Widget Types & Sub-Modes:** Complete reference explaining all supported widget types (e.g., switch, dimmer, thermostat, sensor, `Indoor Climate`, `Doors & Windows`, `Weather`, `roommate`) including all available sub-modes, display variants, and override options.




## Audiobookshelf Integration (`fhempy googlecast`)

### 1. Scope & Architecture

Extend the `Multimedia` widget with an expandable **Audiobookshelf** source browser for `fhempy googlecast` devices, following the established architecture of the **Spotify** and **FHEM `98_MediaList`** integrations.

Communication is strictly separated into two paths:

1. **Control & Metadata Path (`Browser -> NGINX / Loopback Helper -> Audiobookshelf`)**: The frontend never connects to Audiobookshelf directly and never receives any API token. All metadata, cover images, search queries, and progress sync requests pass through `/api/audiobookshelf/*`, where the server resolves the matching Audiobookshelf token for the currently logged-in HomePulse user.

2. **Media Stream Path (`Audiobookshelf -> Google Cast Hardware`)**: Playback is initiated via FHEM (`set <castDevice> play url=<castUrl>`). The Cast hardware fetches the audio stream directly from Audiobookshelf via `HOMEPULSE_ABS_CAST_URL` using the active user's token.

---

### 2. Container, Environment & Secret Configuration

All components must remain compatible with the hardened OCI runtime (`nginx-unprivileged` UID `101:101`, `read_only: true`, `cap_drop: [ALL]`, `no-new-privileges:true`, `tmpfs` scratch mounts).

| Environment Variable             | Required       | Default | Description                                                                                                                                                                                                                                                                       |
| -------------------------------- | -------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HOMEPULSE_ABS_ENABLED`          | No             | `false` | Enables the Audiobookshelf proxy routes, loopback endpoints, and UI feature flag.                                                                                                                                                                                                 |
| `HOMEPULSE_ABS_URL`              | When enabled   | —       | Internal base URL reachable from the HomePulse container (e.g., `http://audiobookshelf:80`).                                                                                                                                                                                      |
| `HOMEPULSE_ABS_CAST_URL`         | When enabled   | —       | Base URL reachable directly from Google Cast devices on the LAN. Must use HTTP or HTTPS with a publicly trusted CA certificate (Cast hardware rejects self-signed certificates).                                                                                                  |
| `HOMEPULSE_ABS_USER_TOKENS`      | When enabled\* | —       | Comma-separated list of per-user Audiobookshelf tokens including the username: `<username>:<token>,<username2>:<token2>` (e.g., `admin:eyJ...,alex:eyJ...`). \*Alternatively mounted as a secret file at `/run/secrets/homepulse_abs_user_tokens` (secret file takes precedence). |
| `HOMEPULSE_ABS_TOKEN_<USERNAME>` | Optional       | —       | Alternative per-user environment variable syntax (e.g., `HOMEPULSE_ABS_TOKEN_ALEX=eyJ...`), where `<USERNAME>` matches the HomePulse/ABS username (case-insensitive lookup). Merged with `HOMEPULSE_ABS_USER_TOKENS` at startup.                                                  |
| `HOMEPULSE_ABS_API_KEY`          | Optional       | —       | Optional fallback API token (or `/run/secrets/homepulse_abs_api_key`) used only if no user-specific token is configured for the active HomePulse user. If unset, users without a mapped token cannot access Audiobookshelf.                                                       |

#### 2.1 User-to-Token Mapping Rules

* **1:1 Username Convention**: HomePulse usernames and Audiobookshelf usernames are identical (e.g., HomePulse user `alex` maps directly to Audiobookshelf user `alex`).
* **Lookup Precedence**:
  1. Exact / case-insensitive match in `HOMEPULSE_ABS_USER_TOKENS` (or `/run/secrets/homepulse_abs_user_tokens`).
  2. Match via `HOMEPULSE_ABS_TOKEN_<USERNAME>`.
  3. Optional fallback to `HOMEPULSE_ABS_API_KEY` (if defined).
* **Public Config Discovery**: Extend `/api/public-config` with `{ "audiobookshelfEnabled": boolean }`. When `false`, the frontend hides all Audiobookshelf UI elements and issues zero `/api/audiobookshelf/*` requests.

---

### 3. Server-Side Proxy & Loopback Helper Endpoints

#### 3.1 Authenticated Proxy (`/api/audiobookshelf/*`)

* Proxies metadata, cover art, search, and session sync/close requests to `${HOMEPULSE_ABS_URL}/*` through the container's loopback helper / NGINX route so dynamic per-user token resolution is performed server-side.
* Strips any incoming client `Authorization` header, resolves the authenticated HomePulse user (verified against the active session or OIDC JWT — never trusting an unverified client header alone), looks up that user's Audiobookshelf token, and injects `Authorization: Bearer <USER_TOKEN>` server-side.
* If no token exists for the authenticated user (and no fallback `HOMEPULSE_ABS_API_KEY` is configured), returns `403 Forbidden` with `{ "error": "ABS_TOKEN_NOT_CONFIGURED", "username": "<user>" }`.
* Access control:
  * `HOMEPULSE_AUTH_MODE=oidc`: Protected via the existing NGINX `auth_request` JWT validation (identical to `/fhem` and `/ws`).
  * `HOMEPULSE_AUTH_MODE=dynamic_security`: Protected via the active HomePulse session verification.

#### 3.2 Playback Dispatch Endpoint (`POST /api/audiobookshelf/play`)

To guarantee that user Audiobookshelf tokens are never exposed to the browser (including inside a `?token=` query string), playback dispatch is executed by the container's loopback helper (following the `/api/auth/change-password` helper pattern):

* **Request Body**: `{ "itemId": string, "castDevice": string, "username": string, "startTime"?: number }`
* **Server-Side Execution**:
  1. Verifies that the authenticated session matches `username` and that the user (`Admin` or `User`) has RBAC access to `castDevice`.
  2. Resolves `<USER_TOKEN>` for `username` using the mapping rules in Section 2.1.
  3. Opens an Audiobookshelf playback session via `POST ${HOMEPULSE_ABS_URL}/api/items/:itemId/play` using `Authorization: Bearer <USER_TOKEN>`:
     * **Single-file items** (`.m4b` or single `.mp3`): Request Direct Play (`forceDirectPlay: false`, `forceTranscode: false`) and select `audioTracks[0].contentUrl`.
     * **Multi-file items** (multiple `.mp3` tracks): Request HLS transcoding (`forceTranscode: true`) to obtain a continuous `.m3u8` stream so `fhempy googlecast` can seek across chapter boundaries without manual queue management.
  4. Builds `<castUrl> = ${HOMEPULSE_ABS_CAST_URL}${contentUrl}?token=${USER_TOKEN}`.
  5. Dispatches `set <castDevice> play url=<castUrl>` through the internal `/fhem` proxy (with automatic `X-FHEM-csrfToken` handling).
  6. Publishes sanitized session metadata (including `username`, strictly omitting any token or signed URL) as retained MQTT JSON to `<prefix>/_homepulse/state/abs/<castDevice>`.
  7. Returns `200 OK` with `{ "sessionId", "itemId", "username", "title", "author", "duration", "currentTime", "chapters", "coverUrl" }`.

---

### 4. Consumed Audiobookshelf REST Endpoints

All endpoints below are executed in the context of the resolved user's Audiobookshelf token so that Continue Listening lists, library permissions, and playback progress are strictly isolated per user:

* `GET /api/audiobookshelf/api/me/items-in-progress` — User-specific Continue Listening list (`progress`, `currentTime`, `duration`).
* `GET /api/audiobookshelf/api/libraries` — Libraries accessible to the mapped Audiobookshelf user.
* `GET /api/audiobookshelf/api/libraries/:id/items?limit=50&sort=addedAt&desc=1` — Library browse list.
* `GET /api/audiobookshelf/api/libraries/:id/search?q=<query>` — Title, author, and series search.
* `GET /api/audiobookshelf/api/items/:id?expanded=1` — Item details, `media.chapters`, and `userMediaProgress`.
* `GET /api/audiobookshelf/api/items/:id/cover?width=300` — Proxied cover image.
* `POST /api/audiobookshelf/api/session/:sessionId/sync` — Progress sync (`{ currentTime, timeListened, duration }`).
* `POST /api/audiobookshelf/api/session/:sessionId/close` — Explicit session termination.

---

### 5. `fhempy googlecast` Playback & Progress Sync Lifecycle

1. **Resume Seek**: After `POST /api/audiobookshelf/play` succeeds, the frontend observes the target `castDevice` MQTT readings. Once the player state transitions to `PLAYING` and `currentTime > 5`, HomePulse dispatches a single `set <castDevice> seek <Math.floor(currentTime)>` command.
2. **Position Extraction**: Reads live playback position from `fhempy googlecast` readings (`current_time` or `media_position`).
3. **Sync Triggers**:
   * Periodic sync every **30 seconds** while `castDevice` is in `PLAYING` state.
   * Immediate sync upon transition to `PAUSED`, `IDLE`, or `STOPPED`.
   * Immediate sync upon manual chapter jump or explicit stop.
   * Calls `POST /api/audiobookshelf/api/session/:sessionId/close` on explicit stop or when playback reaches the end (`currentTime >= duration - 5`) and clears `<prefix>/_homepulse/state/abs/<castDevice>` via the helper.
4. **Cross-Session State Synchronization**: Other connected browsers and wall tablets receive active book metadata, owning `username`, and chapter lists from the retained `<prefix>/_homepulse/state/abs/<castDevice>` MQTT topic.

---

### 6. Frontend State & `Multimedia` Widget Specification

#### 6.1 Zustand Store (`useAudiobookshelfStore`)

```ts
export interface AbsChapter {
  id: number;
  start: number;
  end: number;
  title: string;
}

export interface AbsActiveSession {
  sessionId: string;
  itemId: string;
  username: string;
  title: string;
  author: string;
  duration: number;
  chapters: AbsChapter[];
  lastSyncedTime: number;
  lastSyncedAt: number;
}

// Keyed by FHEM cast device name
activeSessions: Record<string, AbsActiveSession>;
```

#### 6.2 `Multimedia` Widget UI

* **User Context Resolution**: The `Multimedia` widget reads the currently authenticated HomePulse username from the active auth store (`HomePulseAuthProvider`) and passes it with Audiobookshelf playback requests (`POST /api/audiobookshelf/play`) so the backend automatically selects that user's Audiobookshelf token.
* **Drawer Trigger**: Render an expandable **Audiobookshelf** section inside the `Multimedia` widget (alongside Spotify and `98_MediaList`) when `publicConfig.audiobookshelfEnabled === true` and the device is detected as `fhempy googlecast`.
* **Unmapped User State**: If the backend responds with `ABS_TOKEN_NOT_CONFIGURED` for the current user, display a non-blocking informational notice inside the drawer instead of an error crash.
* **Drawer Tabs**:
  1. **Continue Listening**: Compact cards with proxied cover art, title, author, progress bar, remaining time, and 1-click resume for the active HomePulse user.
  2. **Library & Search**: Library selector dropdown, debounced search input (title, author, series), and item list.
  3. **Chapters** (visible while an ABS session is active on this device): Scrollable chapter list highlighting the current chapter; clicking a chapter dispatches `set <castDevice> seek <Math.floor(chapter.start)>` and triggers an immediate progress sync.
* **Transport Controls**: While an Audiobookshelf session is active on the device, provide `-15s` / `+30s` relative seek controls (calculated from the live reading and sent via `set <castDevice> seek <target>`) and previous/next chapter navigation.
* **Error Feedback**: Display non-blocking inline error banners below the player (consistent with Spotify and `98_MediaList`) on Audiobookshelf connection failures, session errors, or Cast dispatch errors.

---

### 7. RBAC, MQTT ACLs & Security Constraints

* **Roles**: Both `Admin` and `User` accounts may browse Audiobookshelf and control playback on any `fhempy googlecast` device within their RBAC scope (Home Dashboard, assigned rooms, or assigned extra devices).
* **Anti-Spoofing**: The server-side helper must always validate the requested `username` against the authenticated HomePulse session/JWT so a user cannot trigger playback or read libraries using another user's Audiobookshelf token.
* **Zero Secret Exposure**: No user token (`HOMEPULSE_ABS_USER_TOKENS`, `HOMEPULSE_ABS_TOKEN_<USERNAME>`, or `HOMEPULSE_ABS_API_KEY`) may ever appear in browser HTTP responses, `localStorage`, Zustand state, MQTT payloads, or DOM attributes.
* **Strict MQTT ACL Preservation**: Standard `User` accounts keep their `DENY` publish ACLs on `<prefix>/_homepulse/#` and `$CONTROL/#`. Retained session state updates under `<prefix>/_homepulse/state/abs/<castDevice>` are published exclusively by the server-side loopback helper; `User` clients only require read/subscribe access to `<prefix>/_homepulse/state/abs/+` (or fetch current state via the helper).

---

### 8. Acceptance Criteria

* [ ] With `HOMEPULSE_ABS_ENABLED=false` (default), `/api/public-config` returns `audiobookshelfEnabled: false` and no Audiobookshelf UI elements or API calls are triggered.
* [ ] With `HOMEPULSE_ABS_ENABLED=true`, the Audiobookshelf drawer is rendered on `fhempy googlecast` widgets.
* [ ] Multiple users can be configured via `HOMEPULSE_ABS_USER_TOKENS` (or `HOMEPULSE_ABS_TOKEN_<USERNAME>`), mapping each HomePulse user 1:1 to their Audiobookshelf account.
* [ ] The `Multimedia` widget reads the logged-in HomePulse user and dispatches playback using that user's resolved Audiobookshelf token (verified server-side against the session).
* [ ] No Audiobookshelf token ever appears in any response body or header returned to the browser.
* [ ] Resuming an in-progress `.m4b` audiobook starts playback on the Cast device and automatically seeks to the saved `currentTime` of that specific user.
* [ ] Starting a multi-file `.mp3` audiobook requests HLS transcoding and supports chapter jumping via `seek`.
* [ ] Pausing or stopping playback syncs the current `googlecast` position back to the active user's Audiobookshelf session within 2 seconds.
* [ ] Both `Admin` and `User` accounts can browse and play audiobooks on their permitted `googlecast` devices without modifying global HomePulse configuration or weakening Mosquitto Dynamic Security ACLs.