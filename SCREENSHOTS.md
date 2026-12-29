# HomePulse — Screenshot Overview

> All screenshots in this overview are captured exclusively from **Demo Mode** using simulated FHEM devices and mock user profiles — no personal or production data is included.
> See [README.md](README.md) for quick start, [OPERATIONS_MANUAL.md](OPERATIONS_MANUAL.md) for full operations & configuration documentation, and [FEATURES.md](FEATURES.md) for the full feature list.

To regenerate all 10 demo screenshots locally into `docs/screenshots/`:

```sh
npm run screenshots
```

---

## `Admin` Role Views (3 Screenshots)

The `Admin` group has unrestricted access to the entire frontend, including full Sidebar navigation (Rooms, Categories/Trades, Plots & History, User Management, System & Settings), global search (`/`), manual FHEM sync, and per-device property configuration.

### 1. Admin Home Dashboard & Full Navigation
![Admin Home Dashboard](docs/screenshots/01-admin-dashboard.png)

*Full `Admin` overview featuring the 4-KPI status strip, live Exceptions & Attention panel, Residents & Roommates, Weather & Outdoor, Room Quick-Jump cards, full Sidebar navigation, and instant global search.*

---

### 2. Admin Device Property & Configuration Inspector
![Admin Device Property Editor](docs/screenshots/02-admin-device-config.png)

*`Admin`-only Device Inspector modal allowing live overrides for custom alias, room assignments, widget type, sensor type, thermostat display mode, blind scale, climate alerts, and the integrated `93_DbLog` History Plot tab.*

---

### 3. Admin User Management & Mosquitto Dynamic Security RBAC
![Admin User Management](docs/screenshots/03-admin-user-management.png)

*Runtime User Management panel backed by Eclipse Mosquitto `$CONTROL/dynamic-security/v1`. Admins can create/edit `Admin` and `User` accounts, assign roommate widgets, rooms, and extra devices, and preview/apply least-privilege broker ACLs without restarting Mosquitto.*

---

## Restricted `User` Role Views (7 Screenshots)

The `User` group is strictly restricted (via route guards, UI rendering, and Mosquitto Dynamic Security ACLs) to the **Home Dashboard only**. Sidebar navigation, Rooms, Categories, Search, Settings, Admin panels, and all device property editors are completely hidden and inaccessible.

### 4. User Home Dashboard — Status Overview & Weather
![User Home Dashboard Top](docs/screenshots/04-user-home-overview.png)

*Top of the restricted `User` Home Dashboard (`Alex`): displays exclusively the read-only **Indoor Climate** and **Doors & Windows** overview widgets alongside the **Weather** widget (`Wetter Zuhause`) — with zero Sidebar, Search, or Settings controls.*

---

### 5. User Roommate Presence Control
![User Roommate Presence Widget](docs/screenshots/05-user-roommate-presence.png)

*Interactive `ROOMMATE` widget allowing the user to update their own presence state (`home`, `gotosleep`, `asleep`, `awoken`, `absent`, `gone`) over MQTT while preventing edits to widget configuration.*

---

### 6. User Assigned Room — Wohnzimmer
![User Assigned Room Wohnzimmer](docs/screenshots/06-user-assigned-room-living.png)

*Devices belonging to the user's explicitly assigned room (`Wohnzimmer`): interactive lamps, circular dial thermostat, roller blind, and climate sensors — fully operable with no Inspect, Pin, or Property Edit icons.*

---

### 7. User Thermostat Operation (Circular Dial)
![User Thermostat Operation](docs/screenshots/07-user-thermostat-control.png)

*Operating a thermostat directly from the restricted `User` dashboard using the interactive 270° circular dial with measured-vs-target temperature deviation coloring.*

---

### 8. User Assigned Room — Küche
![User Assigned Room Kueche](docs/screenshots/08-user-assigned-room-kitchen.png)

*Second explicitly assigned room (`Küche`) rendered directly on the `User` Home Dashboard with live controls for kitchen lighting, power-metered plugs, and climate telemetry.*

---

### 9. User Additional Individually Assigned Devices
![User Additional Assigned Devices](docs/screenshots/09-user-additional-devices.png)

*Individual devices additionally granted to the user outside their assigned rooms (e.g., front door `Nuki` smart lock and bedroom thermostat), deduplicated cleanly against assigned rooms.*

---

### 10. User Home Dashboard — Light Theme & Tablet Layout
![User Light Mode Tablet](docs/screenshots/10-user-light-mode-tablet.png)

*Restricted `User` Home Dashboard rendered in Light Mode at tablet viewport dimensions, showing clean responsive layout with strictly scoped controls.*
