#!/usr/bin/env sh
# =============================================================================
# Initializes Eclipse Mosquitto Dynamic Security (`dynamic-security.json`)
# inside the persistent `mosquitto_data` volume with:
#   - Admin user (default: `admin`) in group `Admin` with `homepulse-admin` +
#     `dynsec-admin` roles for full HomePulse & runtime RBAC management
#   - Service user `fhem` with `fhem-bridge` role (readwrite `<prefix>/#`)
#   - Pre-created `Admin` and `User` groups ready for runtime User Management
#
# Self-contained: works from any directory (no host mosquitto.conf mount needed)
# and uses podman or docker with official `eclipse-mosquitto:2.0`.
# =============================================================================
set -eu

DATA_VOLUME="${MOSQUITTO_DATA_VOLUME:-homepulse_mosquitto_data}"
TOPIC_PREFIX="${HOMEPULSE_MQTT_TOPIC_PREFIX:-fhem}"
ADMIN_USER="${HOMEPULSE_ADMIN_USER:-admin}"
ADMIN_PASS="${HOMEPULSE_ADMIN_PASSWORD:-}"
FHEM_PASS="${FHEM_MQTT_PASSWORD:-}"

if command -v podman >/dev/null 2>&1; then
  RUNTIME="podman"
elif command -v docker >/dev/null 2>&1; then
  RUNTIME="docker"
else
  echo "Error: Requires podman or docker to run eclipse-mosquitto:2.0." >&2
  exit 1
fi

if [ -z "$ADMIN_PASS" ]; then
  printf "Enter Mosquitto Dynamic Security password for Admin user '%s': " "$ADMIN_USER"
  stty -echo
  read -r ADMIN_PASS
  stty echo
  printf "\n"
fi

if [ -z "$FHEM_PASS" ]; then
  printf "Enter Mosquitto password for FHEM service user 'fhem': "
  stty -echo
  read -r FHEM_PASS
  stty echo
  printf "\n"
fi

if [ -z "$ADMIN_PASS" ] || [ -z "$FHEM_PASS" ]; then
  echo "Error: Passwords must not be empty." >&2
  exit 1
fi

echo "Initializing Mosquitto Dynamic Security store in volume '${DATA_VOLUME}'..."

"$RUNTIME" volume create "$DATA_VOLUME" >/dev/null 2>&1 || true

# Run initialization + runtime DynSec seeding inside a single ephemeral container
# using an in-container loopback broker config (no host mosquitto.conf mount needed).
"$RUNTIME" run --rm \
  -e ADMIN_USER="$ADMIN_USER" \
  -e ADMIN_PASS="$ADMIN_PASS" \
  -e FHEM_PASS="$FHEM_PASS" \
  -e TOPIC_PREFIX="$TOPIC_PREFIX" \
  -v "${DATA_VOLUME}:/mosquitto/data" \
  docker.io/library/eclipse-mosquitto:2.0 \
  sh -eu -c '
    DYNSEC_FILE="/mosquitto/data/dynamic-security.json"
    if [ -f "$DYNSEC_FILE" ]; then
      mv "$DYNSEC_FILE" "${DYNSEC_FILE}.bak"
    fi

    # 1. Create initial dynamic-security.json with bootstrap Admin user
    mosquitto_ctrl dynsec init "$DYNSEC_FILE" "$ADMIN_USER" "$ADMIN_PASS"
    chown 1883:1883 /mosquitto/data "$DYNSEC_FILE"
    chmod 0600 "$DYNSEC_FILE"

    # 2. Boot a short-lived loopback-only Mosquitto broker to seed groups, roles & fhem user
    cat > /tmp/bootstrap-mosquitto.conf <<EOF
persistence false
allow_anonymous false
listener 1883 127.0.0.1
plugin /usr/lib/mosquitto_dynamic_security.so
plugin_opt_config_file /mosquitto/data/dynamic-security.json
EOF

    mosquitto -c /tmp/bootstrap-mosquitto.conf &
    MOSQ_PID=$!
    cleanup() {
      kill "$MOSQ_PID" 2>/dev/null || true
      wait "$MOSQ_PID" 2>/dev/null || true
    }
    trap cleanup EXIT INT TERM

    READY=0
    for _ in 1 2 3 4 5 6 7 8 9 10; do
      if nc -z 127.0.0.1 1883 >/dev/null 2>&1; then
        READY=1
        break
      fi
      sleep 1
    done
    if [ "$READY" -ne 1 ]; then
      echo "Error: Temporary Mosquitto broker failed to start." >&2
      exit 1
    fi

    dynsec() {
      mosquitto_ctrl -h 127.0.0.1 -p 1883 -u "$ADMIN_USER" -P "$ADMIN_PASS" dynsec "$@"
    }

    json_escape() {
      printf "%s" "$1" | sed "s/\\\\/\\\\\\\\/g; s/\"/\\\\\"/g"
    }

    # Groups: Admin & User
    dynsec createGroup Admin
    dynsec createGroup User

    # Role: dynsec-admin (runtime Dynamic Security management over $CONTROL)
    dynsec createRole dynsec-admin
    dynsec addRoleACL dynsec-admin subscribePattern "\$CONTROL/dynamic-security/#" allow 30
    dynsec addRoleACL dynsec-admin publishClientReceive "\$CONTROL/dynamic-security/#" allow 30
    dynsec addRoleACL dynsec-admin publishClientSend "\$CONTROL/dynamic-security/v1" allow 30

    # Role: homepulse-admin (full FHEM telemetry, control, shared config & DynSec)
    dynsec createRole homepulse-admin
    dynsec addRoleACL homepulse-admin subscribePattern "${TOPIC_PREFIX}/#" allow 10
    dynsec addRoleACL homepulse-admin publishClientReceive "${TOPIC_PREFIX}/#" allow 10
    dynsec addRoleACL homepulse-admin publishClientSend "${TOPIC_PREFIX}/+/set" allow 10
    dynsec addRoleACL homepulse-admin publishClientSend "${TOPIC_PREFIX}/+/set/+" allow 10
    dynsec addRoleACL homepulse-admin publishClientSend "${TOPIC_PREFIX}/_homepulse/set/#" allow 20
    dynsec addRoleACL homepulse-admin subscribePattern "\$CONTROL/dynamic-security/#" allow 30
    dynsec addRoleACL homepulse-admin publishClientReceive "\$CONTROL/dynamic-security/#" allow 30
    dynsec addRoleACL homepulse-admin publishClientSend "\$CONTROL/dynamic-security/v1" allow 30

    # Assign bootstrap Admin to Admin group & roles
    dynsec addGroupClient Admin "$ADMIN_USER" 1
    dynsec addClientRole "$ADMIN_USER" homepulse-admin 1
    dynsec addClientRole "$ADMIN_USER" dynsec-admin 2

    # Role & Client: fhem (FHEM MQTT2_CLIENT + MQTT_GENERIC_BRIDGE)
    dynsec createRole fhem-bridge
    dynsec addRoleACL fhem-bridge subscribePattern "${TOPIC_PREFIX}/#" allow 10
    dynsec addRoleACL fhem-bridge publishClientReceive "${TOPIC_PREFIX}/#" allow 10
    dynsec addRoleACL fhem-bridge publishClientSend "${TOPIC_PREFIX}/#" allow 10

    # Create `fhem` client non-interactively via $CONTROL/dynamic-security/v1
    FHEM_PASS_ESC=$(json_escape "$FHEM_PASS")
    mosquitto_pub -h 127.0.0.1 -p 1883 -q 1 -u "$ADMIN_USER" -P "$ADMIN_PASS" \
      -t "\$CONTROL/dynamic-security/v1" \
      -m "{\"commands\":[{\"command\":\"createClient\",\"username\":\"fhem\",\"password\":\"${FHEM_PASS_ESC}\",\"roles\":[{\"rolename\":\"fhem-bridge\",\"priority\":1}]}]}"

    # Wait briefly for DynSec to commit and verify `fhem` client exists
    sleep 1
    dynsec getClient fhem >/dev/null

    # Graceful shutdown so dynamic-security.json is flushed cleanly
    cleanup
    trap - EXIT INT TERM

    chown 1883:1883 /mosquitto/data "$DYNSEC_FILE"
    chmod 0600 "$DYNSEC_FILE"
  '

echo "Done! Mosquitto Dynamic Security initialized in volume '${DATA_VOLUME}'."
echo "  Admin account : ${ADMIN_USER} (Group: Admin, runtime User Management enabled)"
echo "  FHEM account  : fhem (Role: fhem-bridge)"
echo "Start the stack with: docker compose up -d (or podman compose up -d)"
