import type { MqttStateSetStyle } from '../../types/fhem';

export interface ParsedReadingTopic {
  device: string;
  reading: string;
}

export const SHARED_CONFIG_NAMESPACE = '_homepulse';
export const SHARED_CONFIG_KEY = 'config';
export const USER_PROFILES_KEY = 'users';
export const USER_PROFILE_PREFIX = 'profile';
export const ABS_STATE_SUBPATH = 'state/abs';

export function normalizeTopicPrefix(prefix: string): string {
  return prefix.trim().replace(/^\/+|\/+$/g, '') || 'fhem';
}

/**
 * Builds the retained MQTT topic used to synchronize shared HomePulse UI
 * overrides (widget types, sensor types, blind scale, hidden rooms/devices)
 * across all browser sessions via Mosquitto.
 *
 * Uses `<prefix>/_homepulse/set/config` so it works out-of-the-box with the
 * least-privilege Mosquitto ACL (`read <prefix>/#`, `write <prefix>/+/set/+`)
 * while never colliding with real FHEM device readings.
 */
export function buildSharedConfigTopic(prefix: string): string {
  return `${normalizeTopicPrefix(prefix)}/${SHARED_CONFIG_NAMESPACE}/set/${SHARED_CONFIG_KEY}`;
}

export function isSharedConfigTopic(topic: string, prefix: string): boolean {
  return topic === buildSharedConfigTopic(prefix);
}

/**
 * Retained MQTT topic holding the Admin-managed list of HomePulse user profiles
 * (roles, roommate assignments, room & device assignments). Writable by Admins only.
 */
export function buildUserProfilesTopic(prefix: string): string {
  return `${normalizeTopicPrefix(prefix)}/${SHARED_CONFIG_NAMESPACE}/set/${USER_PROFILES_KEY}`;
}

export function isUserProfilesTopic(topic: string, prefix: string): boolean {
  return topic === buildUserProfilesTopic(prefix);
}

/**
 * Per-user retained MQTT topic so a restricted `User` only needs read ACL
 * permission on their own access profile (`<prefix>/_homepulse/set/profile/<username>`).
 */
export function buildUserProfileTopic(prefix: string, username: string): string {
  const safeUser = username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '_');
  return `${normalizeTopicPrefix(prefix)}/${SHARED_CONFIG_NAMESPACE}/set/${USER_PROFILE_PREFIX}/${safeUser}`;
}

export function isUserProfileTopic(
  topic: string,
  prefix: string,
  username: string
): boolean {
  return topic === buildUserProfileTopic(prefix, username);
}

/**
 * Retained MQTT topic published exclusively by the container loopback helper
 * carrying sanitized Audiobookshelf playback metadata for a Cast device:
 *   <prefix>/_homepulse/state/abs/<castDevice>
 */
export function buildAbsStateTopic(prefix: string, castDevice: string): string {
  const cleanDev = castDevice.trim();
  return `${normalizeTopicPrefix(prefix)}/${SHARED_CONFIG_NAMESPACE}/${ABS_STATE_SUBPATH}/${cleanDev}`;
}

export function buildAbsStateWildcardTopic(prefix: string): string {
  return `${normalizeTopicPrefix(prefix)}/${SHARED_CONFIG_NAMESPACE}/${ABS_STATE_SUBPATH}/+`;
}

/**
 * Extracts `<castDevice>` from an incoming `<prefix>/_homepulse/state/abs/<castDevice>` topic.
 */
export function parseAbsStateTopic(topic: string, prefix: string): string | null {
  const expectedStart = `${normalizeTopicPrefix(prefix)}/${SHARED_CONFIG_NAMESPACE}/${ABS_STATE_SUBPATH}/`;
  if (!topic.startsWith(expectedStart)) return null;
  const castDevice = topic.slice(expectedStart.length).trim();
  if (!castDevice || castDevice.includes('/')) return null;
  return castDevice;
}

/**
 * Builds the MQTT wildcard subscription topic for FHEM MQTT_GENERIC_BRIDGE
 * published readings (e.g., "fhem/#").
 */
export function buildSubscribeWildcard(prefix: string): string {
  return `${normalizeTopicPrefix(prefix)}/#`;
}

/**
 * Parses an incoming MQTT topic from FHEM MQTT_GENERIC_BRIDGE:
 *   <prefix>/<device>/<reading>
 *
 * Ignores outbound command topics (<prefix>/<device>/set and <prefix>/<device>/set/*)
 * and bridge metadata topics (<prefix>/bridge/*) so commands never pollute readings.
 */
export function parseFhemReadingTopic(
  topic: string,
  prefix: string
): ParsedReadingTopic | null {
  const cleanPrefix = normalizeTopicPrefix(prefix);
  const expectedStart = `${cleanPrefix}/`;
  if (!topic.startsWith(expectedStart)) return null;

  const rest = topic.slice(expectedStart.length);
  const segments = rest.split('/').filter((s) => s.length > 0);
  if (segments.length < 2) return null;

  const [device, second, ...tail] = segments;
  if (
    !device ||
    device === 'bridge' ||
    device === SHARED_CONFIG_NAMESPACE ||
    device.startsWith('$')
  ) {
    return null;
  }

  // Ignore command topics echoed by broker
  if (second === 'set' || second === 'cmnd') return null;

  const reading = tail.length > 0 ? [second, ...tail].join('/') : second;
  if (!reading) return null;

  return { device, reading };
}

/**
 * Builds an outbound MQTT command topic targeting FHEM MQTT_GENERIC_BRIDGE:
 * - For "state" with style="bare":  <prefix>/<device>/set        (payload: "on" / "off")
 * - For "state" with style="state": <prefix>/<device>/set/state  (payload: "on" / "off")
 * - For parameterized commands:     <prefix>/<device>/set/<cmd>  (payload: e.g. "75", "21.5")
 */
export function buildFhemCommandTopic(
  device: string,
  command: string,
  prefix: string,
  stateSetStyle: MqttStateSetStyle = 'bare'
): string {
  const cleanPrefix = normalizeTopicPrefix(prefix);
  if (command === 'state' && stateSetStyle === 'bare') {
    return `${cleanPrefix}/${device}/set`;
  }
  return `${cleanPrefix}/${device}/set/${command}`;
}
