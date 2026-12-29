export type AutoRefreshReason =
  | 'boot'
  | 'session'
  | 'visibility'
  | 'pageshow'
  | 'focus'
  | 'resume'
  | 'online'
  | 'mqtt-reconnect'
  | 'clock-jump'
  | 'ttl-expired'
  | 'wake-retry';

/** Minimum spacing between automatic background jsonlist2 refreshes (prevents burst duplicates) */
export const AUTO_REFRESH_COOLDOWN_MS = 5_000;

/** Background/sleep duration after which mobile WebSockets should be proactively recycled */
export const MQTT_SLEEP_RECONNECT_MS = 15_000;

/** Silence threshold (exceeding 30s keepalive + grace) indicating a half-open zombie socket */
export const MQTT_IDLE_ZOMBIE_MS = 45_000;

/** Interval for the lightweight heartbeat detecting OS sleep clock jumps and cache TTL expiry */
export const HEARTBEAT_INTERVAL_MS = 15_000;

/** Elapsed wall-clock gap on a 15s interval indicating the OS suspended the browser/display */
export const CLOCK_JUMP_THRESHOLD_MS = 45_000;

/** Short delayed retry when a wake refresh fails while mobile Wi-Fi is still associating */
export const WAKE_RETRY_DELAY_MS = 2_000;

export interface AutoRefreshDecisionInput {
  reason: AutoRefreshReason;
  isAuthenticated: boolean;
  isDemo: boolean;
  isVisible: boolean;
  isOnline: boolean;
  inFlight: boolean;
  lastAttemptAt: number;
  lastFailed: boolean;
  now: number;
  force?: boolean;
  cooldownMs?: number;
}

/**
 * Pure decision helper determining whether an automatic FHEM `jsonlist2` status
 * refresh should execute right now.
 *
 * Guarantees:
 * - Never fires for logged-out, demo, hidden, or offline sessions.
 * - Deduplicates rapid burst events (`visibilitychange` + `focus` + `pageshow`)
 *   via in-flight checks and a short cooldown.
 * - Immediately retries on `online`, `mqtt-reconnect`, or `wake-retry` if the
 *   previous wake attempt failed transiently while mobile networking came up.
 */
export function shouldTriggerAutoFhemRefresh(
  input: AutoRefreshDecisionInput
): boolean {
  if (!input.isAuthenticated || input.isDemo) return false;
  if (!input.isVisible || !input.isOnline) return false;
  if (input.inFlight) return false;
  if (input.force) return true;

  if (
    input.lastFailed &&
    (input.reason === 'online' ||
      input.reason === 'mqtt-reconnect' ||
      input.reason === 'wake-retry')
  ) {
    return true;
  }

  const cooldown = input.cooldownMs ?? AUTO_REFRESH_COOLDOWN_MS;
  if (input.lastAttemptAt > 0 && input.now - input.lastAttemptAt < cooldown) {
    return false;
  }

  return true;
}

export interface MqttReconnectDecisionInput {
  hasClient: boolean;
  isConnected: boolean;
  isReconnecting: boolean;
  lastActivityAt: number;
  now: number;
  sleptMs?: number;
  force?: boolean;
}

/**
 * Determines whether the MQTT WebSocket should be force-recycled when a tablet
 * or mobile browser wakes from display sleep or regains network connectivity.
 */
export function shouldForceMqttReconnect(
  input: MqttReconnectDecisionInput
): boolean {
  if (input.force) return true;
  if (!input.hasClient) return true;

  const sleptLong = (input.sleptMs ?? 0) >= MQTT_SLEEP_RECONNECT_MS;
  const idleTooLong =
    input.lastActivityAt > 0 &&
    input.now - input.lastActivityAt >= MQTT_IDLE_ZOMBIE_MS;

  if (sleptLong || idleTooLong) {
    return true;
  }

  if (!input.isConnected && !input.isReconnecting) {
    return true;
  }

  return false;
}
