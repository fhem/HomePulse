import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  buildOtpAuthUri,
  consumeRecoveryCode,
  decryptTotpRecord,
  encryptTotpRecord,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  TOTP_KEYSTORE_PREFIX,
  TOTP_KEYSTORE_ROLE,
  verifyTotpCode,
} from './totp.mjs';
import {
  createAudiobookshelfHandler,
  isAudiobookshelfEnabled,
} from './audiobookshelf.mjs';

export const USERNAME_PATTERN = /^[A-Za-z0-9._-]{2,48}$/;
export const MIN_PASSWORD_LENGTH = 6;
export const MAX_PASSWORD_LENGTH = 256;
export const MAX_REQUEST_BYTES = 4096;

export const DYNSEC_CONTROL_TOPIC = '$CONTROL/dynamic-security/v1';
export const DYNSEC_RESPONSE_TOPIC = '$CONTROL/dynamic-security/v1/response';

const DEFAULT_HELPER_HOST = '127.0.0.1';
const DEFAULT_HELPER_PORT = 8081;
const DEFAULT_MOSQUITTO_HOST = 'mosquitto';
const DEFAULT_MOSQUITTO_TCP_PORT = 1883;
const DEFAULT_DYNSEC_ADMIN_SECRET_FILE = '/run/secrets/mosquitto_dynsec_admin';
const DEFAULT_DYNSEC_ADMIN_PASSWORD_FILE =
  '/run/secrets/mosquitto_admin_password';
const DEFAULT_PUBLIC_CONFIG_FILE = '/tmp/nginx/runtime/public-config.json';
const DEFAULT_PROVISIONED_HELPER_CRED_FILE =
  '/tmp/nginx/runtime/.auth-helper-cred';
const DEFAULT_TOTP_KEY_FILE = '/run/secrets/homepulse_totp_key';
const PENDING_TOTP_TTL_MS = 10 * 60 * 1000;
export const AUTH_HELPER_SERVICE_USER = 'hp-auth-helper';
export const AUTH_HELPER_SERVICE_ROLE = 'hp-auth-helper-role';
const PUBLIC_CONFIG_CACHE_TTL_MS = 5000;
const DEFAULT_SESSION_TIMEOUT_HOURS = 168;
const MIN_SESSION_TIMEOUT_HOURS = 1;
const MAX_SESSION_TIMEOUT_HOURS = 720;

/**
 * Normalizes the MQTT topic prefix to match `src/lib/mqtt/topics.ts`.
 */
export function normalizeTopicPrefix(prefix) {
  return String(prefix || '')
    .trim()
    .replace(/^\/+|\/+$/g, '') || 'fhem';
}

export function buildSharedConfigTopic(prefix) {
  return `${normalizeTopicPrefix(prefix)}/_homepulse/set/config`;
}

export function buildUserProfilesTopic(prefix) {
  return `${normalizeTopicPrefix(prefix)}/_homepulse/set/users`;
}

export function buildUserProfileTopic(prefix, username) {
  const safeUser = String(username || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '_');
  return `${normalizeTopicPrefix(prefix)}/_homepulse/set/profile/${safeUser}`;
}

export function buildUserTotpTopic(prefix, username) {
  const safeUser = String(username || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '_');
  return `${normalizeTopicPrefix(prefix)}/_homepulse/set/totp/${safeUser}`;
}

/**
 * Parses a `host:port` (including IPv6 `[::1]:port`) string into `{ host, port }`.
 */
export function parseHostPort(raw, defaultPort) {
  const clean = String(raw || '')
    .trim()
    .replace(/^(?:mqtts?|wss?|https?):\/\//i, '')
    .replace(/\/.*$/, '');
  if (!clean) {
    return { host: DEFAULT_MOSQUITTO_HOST, port: defaultPort };
  }

  // IPv6 literal: [::1]:1883 or [::1]
  if (clean.startsWith('[')) {
    const closeIdx = clean.indexOf(']');
    if (closeIdx !== -1) {
      const host = clean.slice(1, closeIdx) || DEFAULT_MOSQUITTO_HOST;
      const rest = clean.slice(closeIdx + 1);
      if (rest.startsWith(':')) {
        const parsedPort = Number.parseInt(rest.slice(1), 10);
        if (Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort <= 65535) {
          return { host, port: parsedPort };
        }
      }
      return { host, port: defaultPort };
    }
  }

  const colonIdx = clean.lastIndexOf(':');
  if (colonIdx > 0) {
    const host = clean.slice(0, colonIdx);
    const parsedPort = Number.parseInt(clean.slice(colonIdx + 1), 10);
    if (Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort <= 65535) {
      return { host, port: parsedPort };
    }
    return { host, port: defaultPort };
  }

  return { host: clean, port: defaultPort };
}

/**
 * Resolves Mosquitto's native TCP MQTT listener (`host:1883`) from
 * `MOSQUITTO_TCP_UPSTREAM` or falls back to the hostname from `MOSQUITTO_UPSTREAM`.
 */
export function resolveMosquittoTcpTarget(env = process.env) {
  const explicit = String(env.MOSQUITTO_TCP_UPSTREAM || '').trim();
  if (explicit) {
    return parseHostPort(explicit, DEFAULT_MOSQUITTO_TCP_PORT);
  }
  const wsUpstream = String(env.MOSQUITTO_UPSTREAM || '').trim();
  if (wsUpstream) {
    const { host } = parseHostPort(wsUpstream, 9001);
    return { host, port: DEFAULT_MOSQUITTO_TCP_PORT };
  }
  return { host: DEFAULT_MOSQUITTO_HOST, port: DEFAULT_MOSQUITTO_TCP_PORT };
}

/**
 * Resolves optional server-side Mosquitto Dynamic Security admin credentials.
 * Supports:
 *   1. Mounted secret file `/run/secrets/mosquitto_dynsec_admin` (`user:password` or JSON)
 *   2. Mounted password file `/run/secrets/mosquitto_admin_password` + `HOMEPULSE_DYNSEC_ADMIN_USER`
 *   3. Environment variables `HOMEPULSE_DYNSEC_ADMIN_USER` + `HOMEPULSE_DYNSEC_ADMIN_PASSWORD`
 */
export function resolveDynSecAdminCredentials(
  env = process.env,
  readSecretFile = (filePath) => {
    try {
      return fs.readFileSync(filePath, 'utf8');
    } catch {
      return null;
    }
  }
) {
  const defaultUser =
    String(env.HOMEPULSE_DYNSEC_ADMIN_USER || '').trim() || 'admin';

  const combinedPath =
    String(env.HOMEPULSE_DYNSEC_ADMIN_SECRET_FILE || '').trim() ||
    DEFAULT_DYNSEC_ADMIN_SECRET_FILE;
  const combinedRaw = readSecretFile(combinedPath);
  if (typeof combinedRaw === 'string' && combinedRaw.trim()) {
    const trimmed = combinedRaw.trim();
    if (trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (
          parsed &&
          typeof parsed.password === 'string' &&
          parsed.password.length > 0
        ) {
          return {
            username:
              typeof parsed.username === 'string' && parsed.username.trim()
                ? parsed.username.trim()
                : defaultUser,
            password: parsed.password,
          };
        }
      } catch {
        // Fall through to line parsing
      }
    }
    const firstLine = trimmed.split(/\r?\n/)[0] || '';
    const sepIdx = firstLine.indexOf(':');
    if (sepIdx > 0) {
      const username = firstLine.slice(0, sepIdx).trim();
      const password = firstLine.slice(sepIdx + 1);
      if (username && password) {
        return { username, password };
      }
    }
  }

  const pwdFilePath =
    String(env.HOMEPULSE_DYNSEC_ADMIN_PASSWORD_FILE || '').trim() ||
    DEFAULT_DYNSEC_ADMIN_PASSWORD_FILE;
  const pwdFileRaw = readSecretFile(pwdFilePath);
  if (typeof pwdFileRaw === 'string') {
    const password = pwdFileRaw.replace(/[\r\n]+$/, '');
    if (password.length > 0) {
      return { username: defaultUser, password };
    }
  }

  const envPassword = String(env.HOMEPULSE_DYNSEC_ADMIN_PASSWORD || '');
  if (envPassword.length > 0) {
    return { username: defaultUser, password: envPassword };
  }

  return null;
}

/**
 * Validates incoming password-change JSON payload.
 */
export function validatePasswordChangePayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_BODY',
      error: 'Request body must be a JSON object.',
    };
  }

  const username =
    typeof body.username === 'string' ? body.username.trim() : '';
  const currentPassword =
    typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword =
    typeof body.newPassword === 'string' ? body.newPassword : '';

  if (!USERNAME_PATTERN.test(username)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_USERNAME',
      error:
        'Username must be 2–48 characters using letters, digits, dots, underscores, or hyphens.',
    };
  }
  if (!currentPassword || currentPassword.length > MAX_PASSWORD_LENGTH) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_CURRENT_PASSWORD',
      error: 'Current password is required.',
    };
  }
  if (
    newPassword.length < MIN_PASSWORD_LENGTH ||
    newPassword.length > MAX_PASSWORD_LENGTH
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_NEW_PASSWORD',
      error: `New password must be between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters.`,
    };
  }
  if (newPassword === currentPassword) {
    return {
      ok: false,
      status: 400,
      code: 'PASSWORD_UNCHANGED',
      error: 'New password must be different from your current password.',
    };
  }

  return { ok: true, username, currentPassword, newPassword };
}

// =============================================================================
// Minimal Zero-Dependency MQTT 3.1.1 Packet Codec (OASIS MQTT 3.1.1)
// =============================================================================

export function encodeRemainingLength(length) {
  if (!Number.isInteger(length) || length < 0 || length > 268_435_455) {
    throw new RangeError(`Invalid MQTT remaining length: ${length}`);
  }
  const out = [];
  let x = length;
  do {
    let encodedByte = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) encodedByte |= 0x80;
    out.push(encodedByte);
  } while (x > 0);
  return Buffer.from(out);
}

export function decodeRemainingLength(buf, offset = 0) {
  let multiplier = 1;
  let value = 0;
  let idx = offset;
  for (let i = 0; i < 4; i++) {
    if (idx >= buf.length) {
      return null; // Need more bytes
    }
    const byte = buf[idx++];
    value += (byte & 0x7f) * multiplier;
    if ((byte & 0x80) === 0) {
      return { length: value, bytesRead: idx - offset };
    }
    multiplier *= 128;
  }
  throw new Error('Malformed MQTT remaining length (exceeded 4 bytes)');
}

export function encodeUtf8(str) {
  const bytes = Buffer.from(String(str), 'utf8');
  if (bytes.length > 65535) {
    throw new RangeError('MQTT UTF-8 string exceeds 65535 bytes');
  }
  const header = Buffer.allocUnsafe(2);
  header.writeUInt16BE(bytes.length, 0);
  return Buffer.concat([header, bytes]);
}

export function encodeMqttConnect({
  clientId,
  username,
  password,
  keepAlive = 30,
}) {
  const hasUser = typeof username === 'string' && username.length > 0;
  const hasPass = typeof password === 'string' && password.length > 0;
  let connectFlags = 0x02; // Clean Session
  if (hasUser) connectFlags |= 0x80;
  if (hasPass) connectFlags |= 0x40;

  const variableHeader = Buffer.concat([
    encodeUtf8('MQTT'),
    Buffer.from([0x04, connectFlags, (keepAlive >> 8) & 0xff, keepAlive & 0xff]),
  ]);

  const payloadParts = [encodeUtf8(clientId)];
  if (hasUser) payloadParts.push(encodeUtf8(username));
  if (hasPass) payloadParts.push(encodeUtf8(password));
  const body = Buffer.concat([variableHeader, ...payloadParts]);

  return Buffer.concat([
    Buffer.from([0x10]),
    encodeRemainingLength(body.length),
    body,
  ]);
}

export function encodeMqttSubscribe({ packetId, subscriptions }) {
  const idBuf = Buffer.allocUnsafe(2);
  idBuf.writeUInt16BE(packetId & 0xffff, 0);
  const parts = [idBuf];
  for (const sub of subscriptions) {
    parts.push(encodeUtf8(sub.topic));
    parts.push(Buffer.from([sub.qos & 0x03]));
  }
  const body = Buffer.concat(parts);
  return Buffer.concat([
    Buffer.from([0x82]),
    encodeRemainingLength(body.length),
    body,
  ]);
}

export function encodeMqttPublish({
  topic,
  payload,
  qos = 0,
  retain = false,
  packetId = 0,
}) {
  const flags = ((qos & 0x03) << 1) | (retain ? 0x01 : 0x00);
  const parts = [encodeUtf8(topic)];
  if (qos > 0) {
    const idBuf = Buffer.allocUnsafe(2);
    idBuf.writeUInt16BE(packetId & 0xffff, 0);
    parts.push(idBuf);
  }
  parts.push(
    Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8')
  );
  const body = Buffer.concat(parts);
  return Buffer.concat([
    Buffer.from([0x30 | flags]),
    encodeRemainingLength(body.length),
    body,
  ]);
}

export function encodeMqttPuback(packetId) {
  const buf = Buffer.allocUnsafe(4);
  buf[0] = 0x40;
  buf[1] = 0x02;
  buf.writeUInt16BE(packetId & 0xffff, 2);
  return buf;
}

export function encodeMqttPingreq() {
  return Buffer.from([0xc0, 0x00]);
}

export function encodeMqttDisconnect() {
  return Buffer.from([0xe0, 0x00]);
}

/**
 * Incrementally decodes zero or more complete MQTT 3.1.1 packets from `buffer`.
 */
export function parseMqttPackets(buffer) {
  const packets = [];
  let offset = 0;

  while (offset + 2 <= buffer.length) {
    const headerByte = buffer[offset];
    const rem = decodeRemainingLength(buffer, offset + 1);
    if (!rem) break;

    const totalLen = 1 + rem.bytesRead + rem.length;
    if (offset + totalLen > buffer.length) break;

    const bodyStart = offset + 1 + rem.bytesRead;
    const body = buffer.subarray(bodyStart, offset + totalLen);
    packets.push({
      type: (headerByte >> 4) & 0x0f,
      flags: headerByte & 0x0f,
      body,
    });
    offset += totalLen;
  }

  return {
    packets,
    remaining: offset === 0 ? buffer : Buffer.from(buffer.subarray(offset)),
  };
}

export function parseMqttConnackPacket(packet) {
  if (!packet || packet.type !== 2 || packet.body.length < 2) return null;
  return {
    sessionPresent: Boolean(packet.body[0] & 0x01),
    returnCode: packet.body[1],
  };
}

export function parseMqttSubackPacket(packet) {
  if (!packet || packet.type !== 9 || packet.body.length < 3) return null;
  const packetId = packet.body.readUInt16BE(0);
  const returnCodes = Array.from(packet.body.subarray(2));
  return { packetId, returnCodes };
}

export function parseMqttPubackPacket(packet) {
  if (!packet || packet.type !== 4 || packet.body.length < 2) return null;
  return { packetId: packet.body.readUInt16BE(0) };
}

export function parseMqttPublishPacket(packet) {
  if (!packet || packet.type !== 3 || packet.body.length < 2) return null;
  const qos = (packet.flags >> 1) & 0x03;
  const retain = Boolean(packet.flags & 0x01);
  const topicLen = packet.body.readUInt16BE(0);
  let pos = 2 + topicLen;
  if (pos > packet.body.length) return null;
  const topic = packet.body.subarray(2, pos).toString('utf8');
  let packetId = null;
  if (qos > 0) {
    if (pos + 2 > packet.body.length) return null;
    packetId = packet.body.readUInt16BE(pos);
    pos += 2;
  }
  const payload = packet.body.subarray(pos).toString('utf8');
  return { topic, payload, qos, retain, packetId };
}

// =============================================================================
// Retained User Profile Update Helpers
// =============================================================================

export function updateProfileAfterPasswordChange(
  rawProfileJson,
  username,
  now = Date.now()
) {
  if (!rawProfileJson || typeof rawProfileJson !== 'string') return null;
  try {
    const parsed = JSON.parse(rawProfileJson);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      Array.isArray(parsed) ||
      typeof parsed.username !== 'string' ||
      parsed.username.trim().toLowerCase() !== username.trim().toLowerCase()
    ) {
      return null;
    }
    const updated = {
      ...parsed,
      mustChangePassword: false,
      passwordChangedAt: now,
      updatedAt: now,
    };
    return { profile: updated, json: JSON.stringify(updated) };
  } catch {
    return null;
  }
}

export function updateUserDirectoryAfterPasswordChange(
  rawDirectoryJson,
  username,
  now = Date.now()
) {
  if (!rawDirectoryJson || typeof rawDirectoryJson !== 'string') return null;
  try {
    const parsed = JSON.parse(rawDirectoryJson);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      Array.isArray(parsed) ||
      !Array.isArray(parsed.users)
    ) {
      return null;
    }
    const target = username.trim().toLowerCase();
    let updatedProfile = null;
    const nextUsers = parsed.users.map((entry) => {
      if (
        entry &&
        typeof entry === 'object' &&
        typeof entry.username === 'string' &&
        entry.username.trim().toLowerCase() === target
      ) {
        updatedProfile = {
          ...entry,
          mustChangePassword: false,
          passwordChangedAt: now,
          updatedAt: now,
        };
        return updatedProfile;
      }
      return entry;
    });
    if (!updatedProfile) return null;

    const prevUpdatedAt =
      typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)
        ? parsed.updatedAt
        : 0;
    const nextPayload = {
      ...parsed,
      version: typeof parsed.version === 'number' ? parsed.version : 1,
      updatedAt: Math.max(now, prevUpdatedAt + 1),
      users: nextUsers,
    };
    return {
      profile: updatedProfile,
      json: JSON.stringify(nextPayload),
    };
  } catch {
    return null;
  }
}

// =============================================================================
// Public Non-Secret Pre-Login Config Helpers (Demo Mode & Session Timeout)
// =============================================================================

export function normalizeBooleanEnv(raw, fallback) {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') {
    if (raw === 0) return false;
    if (raw === 1) return true;
    return fallback;
  }
  if (typeof raw === 'string') {
    const clean = raw.trim().toLowerCase();
    if (clean === 'false' || clean === '0' || clean === 'no' || clean === 'off') {
      return false;
    }
    if (clean === 'true' || clean === '1' || clean === 'yes' || clean === 'on') {
      return true;
    }
  }
  return fallback;
}

export function normalizeTimeoutHours(
  raw,
  fallback = DEFAULT_SESSION_TIMEOUT_HOURS
) {
  const num =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string' && raw.trim()
        ? Number(raw.trim())
        : Number.NaN;
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.min(
    MAX_SESSION_TIMEOUT_HOURS,
    Math.max(MIN_SESSION_TIMEOUT_HOURS, Math.round(num))
  );
}

export function getEnvPublicConfigDefaults(env = process.env) {
  return {
    loginDemoModeEnabled: normalizeBooleanEnv(
      env.HOMEPULSE_DEMO_MODE_ENABLED,
      true
    ),
    hasDemoModeOverride: false,
    sessionTimeoutHours: normalizeTimeoutHours(
      env.HOMEPULSE_SESSION_TIMEOUT_HOURS,
      DEFAULT_SESSION_TIMEOUT_HOURS
    ),
    hasSessionTimeoutOverride: false,
    totpRequiredGlobally: normalizeBooleanEnv(
      env.HOMEPULSE_TOTP_REQUIRED,
      false
    ),
    hasTotpRequiredOverride: false,
    audiobookshelfEnabled: isAudiobookshelfEnabled(env),
    updatedAt: 0,
  };
}

/**
 * Extracts strictly non-secret login/session flags from a retained
 * `<prefix>/_homepulse/set/config` payload or local public-config snapshot.
 */
export function extractPublicConfigFromPayload(rawOrObj, envDefaults) {
  if (!rawOrObj) return null;
  let parsed = rawOrObj;
  if (typeof rawOrObj === 'string') {
    try {
      parsed = JSON.parse(rawOrObj);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  if (parsed.version !== undefined && parsed.version !== 1) {
    return null;
  }

  const hasDemoModeOverride = Boolean(parsed.hasDemoModeOverride);
  const hasSessionTimeoutOverride = Boolean(parsed.hasSessionTimeoutOverride);
  const hasTotpRequiredOverride = Boolean(parsed.hasTotpRequiredOverride);
  const updatedAt =
    typeof parsed.updatedAt === 'number' &&
    Number.isFinite(parsed.updatedAt) &&
    parsed.updatedAt >= 0
      ? Math.floor(parsed.updatedAt)
      : 0;

  return {
    loginDemoModeEnabled: hasDemoModeOverride
      ? parsed.loginDemoModeEnabled !== false
      : envDefaults.loginDemoModeEnabled,
    hasDemoModeOverride,
    sessionTimeoutHours: hasSessionTimeoutOverride
      ? normalizeTimeoutHours(
          parsed.sessionTimeoutHours,
          envDefaults.sessionTimeoutHours
        )
      : envDefaults.sessionTimeoutHours,
    hasSessionTimeoutOverride,
    totpRequiredGlobally: hasTotpRequiredOverride
      ? Boolean(parsed.totpRequiredGlobally)
      : envDefaults.totpRequiredGlobally,
    hasTotpRequiredOverride,
    audiobookshelfEnabled: Boolean(envDefaults.audiobookshelfEnabled),
    updatedAt,
  };
}

function readLocalPublicConfigFile(filePath, envDefaults) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    return extractPublicConfigFromPayload(raw, envDefaults);
  } catch {
    return null;
  }
}

function writeLocalPublicConfigFile(filePath, config) {
  try {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(config), { mode: 0o644 });
    fs.renameSync(tmpPath, filePath);
    return true;
  } catch {
    return false;
  }
}

function readProvisionedHelperCredentials(filePath) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.username === 'string' &&
      parsed.username.trim() &&
      typeof parsed.password === 'string' &&
      parsed.password.length > 0
    ) {
      return {
        username: parsed.username.trim(),
        password: parsed.password,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeProvisionedHelperCredentials(filePath, creds) {
  try {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(creds), { mode: 0o600 });
    fs.renameSync(tmpPath, filePath);
    return true;
  } catch {
    return false;
  }
}

function removeProvisionedHelperCredentials(filePath) {
  try {
    fs.unlinkSync(filePath);
  } catch {
    // Ignore ENOENT / cleanup errors
  }
}

/**
 * Builds the idempotent Mosquitto Dynamic Security command batch that creates
 * or rotates the dedicated least-privilege `hp-auth-helper` service client.
 * Its role grants ONLY `$CONTROL/dynamic-security/#` and `<prefix>/_homepulse/set/#`
 * (zero access to FHEM device readings or device control topics).
 */
export function buildProvisionHelperCommands(topicPrefix, helperPassword) {
  const cleanPrefix = normalizeTopicPrefix(topicPrefix);
  return [
    { command: 'deleteRole', rolename: AUTH_HELPER_SERVICE_ROLE },
    {
      command: 'createRole',
      rolename: AUTH_HELPER_SERVICE_ROLE,
      textname: 'HomePulse Auth Helper Service Role',
      acls: [
        {
          acltype: 'subscribePattern',
          topic: '$CONTROL/dynamic-security/#',
          allow: true,
          priority: 30,
        },
        {
          acltype: 'publishClientReceive',
          topic: '$CONTROL/dynamic-security/#',
          allow: true,
          priority: 30,
        },
        {
          acltype: 'publishClientSend',
          topic: DYNSEC_CONTROL_TOPIC,
          allow: true,
          priority: 30,
        },
        {
          acltype: 'subscribePattern',
          topic: `${cleanPrefix}/_homepulse/set/#`,
          allow: true,
          priority: 20,
        },
        {
          acltype: 'publishClientReceive',
          topic: `${cleanPrefix}/_homepulse/set/#`,
          allow: true,
          priority: 20,
        },
        {
          acltype: 'publishClientSend',
          topic: `${cleanPrefix}/_homepulse/set/#`,
          allow: true,
          priority: 20,
        },
        {
          acltype: 'subscribePattern',
          topic: `${cleanPrefix}/_homepulse/state/abs/#`,
          allow: true,
          priority: 20,
        },
        {
          acltype: 'publishClientReceive',
          topic: `${cleanPrefix}/_homepulse/state/abs/#`,
          allow: true,
          priority: 20,
        },
        {
          acltype: 'publishClientSend',
          topic: `${cleanPrefix}/_homepulse/state/abs/#`,
          allow: true,
          priority: 20,
        },
      ],
    },
    {
      command: 'createClient',
      username: AUTH_HELPER_SERVICE_USER,
      password: helperPassword,
      textname: 'HomePulse Auth Helper',
      textdescription:
        'Internal least-privilege service account for self-service password changes',
      roles: [{ rolename: AUTH_HELPER_SERVICE_ROLE, priority: 1 }],
    },
    {
      command: 'modifyClient',
      username: AUTH_HELPER_SERVICE_USER,
      password: helperPassword,
      textname: 'HomePulse Auth Helper',
      textdescription:
        'Internal least-privilege service account for self-service password changes',
      roles: [{ rolename: AUTH_HELPER_SERVICE_ROLE, priority: 1 }],
    },
    {
      command: 'enableClient',
      username: AUTH_HELPER_SERVICE_USER,
    },
  ];
}

/**
 * Provisions or rotates the dedicated `hp-auth-helper` service account inside
 * Mosquitto Dynamic Security using a one-time verified Admin connection.
 */
export function provisionDynSecHelperClient({
  host,
  port,
  adminUsername,
  adminPassword,
  topicPrefix,
  helperPassword,
  timeoutMs = 10000,
}) {
  const commands = buildProvisionHelperCommands(topicPrefix, helperPassword);

  return new Promise((resolve, reject) => {
    let settled = false;
    let buffer = Buffer.alloc(0);
    let stage = 'connecting';

    const socket = net.createConnection({ host, port });
    const timer = setTimeout(() => {
      finishError(
        Object.assign(
          new Error('Timed out provisioning HomePulse auth helper service client.'),
          { code: 'DYNSEC_TIMEOUT' }
        )
      );
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      socket.removeAllListeners();
      socket.destroy();
    };

    const finishOk = () => {
      if (settled) return;
      settled = true;
      try {
        socket.write(encodeMqttDisconnect());
      } catch {
        // Ignore disconnect write error
      }
      cleanup();
      resolve({ username: AUTH_HELPER_SERVICE_USER, password: helperPassword });
    };

    const finishError = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    socket.on('error', (err) => {
      finishError(
        Object.assign(
          new Error(`Mosquitto provisioning connection error: ${err.message}`),
          { code: 'BROKER_UNREACHABLE' }
        )
      );
    });

    socket.on('close', () => {
      if (!settled) {
        finishError(
          Object.assign(
            new Error('Mosquitto closed the connection during helper provisioning.'),
            { code: 'BROKER_CLOSED' }
          )
        );
      }
    });

    socket.on('connect', () => {
      const clientId = `hp_boot_${crypto.randomBytes(6).toString('hex')}`;
      socket.write(
        encodeMqttConnect({
          clientId,
          username: adminUsername,
          password: adminPassword,
        })
      );
    });

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      let decoded;
      try {
        decoded = parseMqttPackets(buffer);
      } catch (err) {
        finishError(err);
        return;
      }
      buffer = decoded.remaining;

      for (const packet of decoded.packets) {
        if (packet.type === 2 && stage === 'connecting') {
          const connack = parseMqttConnackPacket(packet);
          if (!connack || connack.returnCode !== 0) {
            const isAuthErr =
              connack && (connack.returnCode === 4 || connack.returnCode === 5);
            finishError(
              Object.assign(
                new Error(
                  isAuthErr
                    ? 'Admin credentials were rejected by Mosquitto.'
                    : `Mosquitto rejected connection (code ${connack?.returnCode ?? 'unknown'}).`
                ),
                { code: isAuthErr ? 'ADMIN_AUTH_FAILED' : 'BROKER_CONNACK_ERROR' }
              )
            );
            return;
          }
          stage = 'subscribing';
          socket.write(
            encodeMqttSubscribe({
              packetId: 1,
              subscriptions: [{ topic: DYNSEC_RESPONSE_TOPIC, qos: 1 }],
            })
          );
          continue;
        }

        if (packet.type === 9 && stage === 'subscribing') {
          const suback = parseMqttSubackPacket(packet);
          if (!suback || suback.returnCodes[0] === 0x80) {
            finishError(
              Object.assign(
                new Error(
                  'Account is not authorized to access $CONTROL/dynamic-security/v1.'
                ),
                { code: 'DYNSEC_NOT_AUTHORIZED' }
              )
            );
            return;
          }
          stage = 'waiting_dynsec';
          socket.write(
            encodeMqttPublish({
              topic: DYNSEC_CONTROL_TOPIC,
              payload: JSON.stringify({ commands }),
              qos: 1,
              retain: false,
              packetId: 2,
            })
          );
          continue;
        }

        if (packet.type === 3 && stage === 'waiting_dynsec') {
          const pub = parseMqttPublishPacket(packet);
          if (!pub) continue;
          if (pub.qos === 1 && pub.packetId !== null) {
            socket.write(encodeMqttPuback(pub.packetId));
          }
          if (pub.topic !== DYNSEC_RESPONSE_TOPIC) continue;
          let resp;
          try {
            resp = JSON.parse(pub.payload);
          } catch {
            finishError(
              Object.assign(new Error('Invalid DynSec response JSON.'), {
                code: 'DYNSEC_BAD_RESPONSE',
              })
            );
            return;
          }
          const responses = Array.isArray(resp?.responses) ? resp.responses : [];
          const fatal = [];
          for (const item of responses) {
            if (!item || !item.error) continue;
            const cmd = String(item.command || '');
            const errMsg = String(item.error);
            if (cmd === 'deleteRole' && /not found/i.test(errMsg)) continue;
            if (cmd === 'createRole' && /already exists/i.test(errMsg)) continue;
            if (cmd === 'createClient' && /already exists/i.test(errMsg)) continue;
            fatal.push(cmd ? `${cmd}: ${errMsg}` : errMsg);
          }
          if (fatal.length > 0) {
            const denied = fatal.some((e) =>
              /not authorized|denied|forbidden/i.test(e)
            );
            finishError(
              Object.assign(new Error(fatal.join(' | ')), {
                code: denied ? 'DYNSEC_NOT_AUTHORIZED' : 'DYNSEC_ERROR',
              })
            );
            return;
          }
          finishOk();
          return;
        }
      }
    });
  });
}

export function updateProfileAfterTotpChange(
  rawProfileJson,
  username,
  { totpEnabled, totpEnrolledAt },
  now = Date.now()
) {
  if (!rawProfileJson || typeof rawProfileJson !== 'string') return null;
  try {
    const parsed = JSON.parse(rawProfileJson);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      Array.isArray(parsed) ||
      typeof parsed.username !== 'string' ||
      parsed.username.trim().toLowerCase() !== username.trim().toLowerCase()
    ) {
      return null;
    }
    const updated = {
      ...parsed,
      totpEnabled: Boolean(totpEnabled),
      updatedAt: now,
    };
    if (totpEnabled && totpEnrolledAt) {
      updated.totpEnrolledAt = totpEnrolledAt;
    } else if (!totpEnabled) {
      delete updated.totpEnrolledAt;
    }
    return { profile: updated, json: JSON.stringify(updated) };
  } catch {
    return null;
  }
}

export function updateUserDirectoryAfterTotpChange(
  rawDirectoryJson,
  username,
  { totpEnabled, totpEnrolledAt },
  now = Date.now()
) {
  if (!rawDirectoryJson || typeof rawDirectoryJson !== 'string') return null;
  try {
    const parsed = JSON.parse(rawDirectoryJson);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      Array.isArray(parsed) ||
      !Array.isArray(parsed.users)
    ) {
      return null;
    }
    const target = username.trim().toLowerCase();
    let updatedProfile = null;
    const nextUsers = parsed.users.map((entry) => {
      if (
        entry &&
        typeof entry === 'object' &&
        typeof entry.username === 'string' &&
        entry.username.trim().toLowerCase() === target
      ) {
        updatedProfile = {
          ...entry,
          totpEnabled: Boolean(totpEnabled),
          updatedAt: now,
        };
        if (totpEnabled && totpEnrolledAt) {
          updatedProfile.totpEnrolledAt = totpEnrolledAt;
        } else if (!totpEnabled) {
          delete updatedProfile.totpEnrolledAt;
        }
        return updatedProfile;
      }
      return entry;
    });
    if (!updatedProfile) return null;

    const prevUpdatedAt =
      typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)
        ? parsed.updatedAt
        : 0;
    const nextPayload = {
      ...parsed,
      version: typeof parsed.version === 'number' ? parsed.version : 1,
      updatedAt: Math.max(now, prevUpdatedAt + 1),
      users: nextUsers,
    };
    return { profile: updatedProfile, json: JSON.stringify(nextPayload) };
  } catch {
    return null;
  }
}

export function resolveStaticTotpEncryptionKey(
  env = process.env,
  readSecretFile = (filePath) => {
    try {
      return fs.readFileSync(filePath, 'utf8');
    } catch {
      return null;
    }
  }
) {
  const keyFilePath =
    String(env.HOMEPULSE_TOTP_ENCRYPTION_KEY_FILE || '').trim() ||
    DEFAULT_TOTP_KEY_FILE;
  const fromFile = readSecretFile(keyFilePath);
  if (typeof fromFile === 'string') {
    const clean = fromFile.replace(/[\r\n]+$/, '').trim();
    if (clean.length >= 16) return clean;
  }
  const fromEnv = String(env.HOMEPULSE_TOTP_ENCRYPTION_KEY || '').trim();
  if (fromEnv.length >= 16) return fromEnv;
  return null;
}

/**
 * Ensures a persistent AES-256-GCM master key exists in Mosquitto Dynamic
 * Security's `hp-totp-keystore` role (zero ACLs, readable strictly via
 * `$CONTROL/dynamic-security/v1`) when no static `HOMEPULSE_TOTP_ENCRYPTION_KEY`
 * is provided.
 */
export function ensureBrokerTotpEncryptionKey({
  host,
  port,
  adminUsername,
  adminPassword,
  timeoutMs = 8000,
}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let buffer = Buffer.alloc(0);
    let stage = 'connecting'; // connecting -> subscribing -> getting -> creating
    let generatedKey = null;

    const socket = net.createConnection({ host, port });
    const timer = setTimeout(() => {
      finishError(
        Object.assign(new Error('Timed out resolving TOTP keystore from Mosquitto.'), {
          code: 'DYNSEC_TIMEOUT',
        })
      );
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      socket.removeAllListeners();
      socket.destroy();
    };

    const finishOk = (key) => {
      if (settled) return;
      settled = true;
      try {
        socket.write(encodeMqttDisconnect());
      } catch {
        // Ignore disconnect error
      }
      cleanup();
      resolve(key);
    };

    const finishError = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    socket.on('error', (err) => {
      finishError(
        Object.assign(new Error(`Mosquitto keystore error: ${err.message}`), {
          code: 'BROKER_UNREACHABLE',
        })
      );
    });

    socket.on('close', () => {
      if (!settled) {
        finishError(
          Object.assign(new Error('Mosquitto closed connection during keystore lookup.'), {
            code: 'BROKER_CLOSED',
          })
        );
      }
    });

    socket.on('connect', () => {
      const clientId = `hp_key_${crypto.randomBytes(6).toString('hex')}`;
      socket.write(
        encodeMqttConnect({
          clientId,
          username: adminUsername,
          password: adminPassword,
        })
      );
    });

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      let decoded;
      try {
        decoded = parseMqttPackets(buffer);
      } catch (err) {
        finishError(err);
        return;
      }
      buffer = decoded.remaining;

      for (const packet of decoded.packets) {
        if (packet.type === 2 && stage === 'connecting') {
          const connack = parseMqttConnackPacket(packet);
          if (!connack || connack.returnCode !== 0) {
            const isAuthErr =
              connack && (connack.returnCode === 4 || connack.returnCode === 5);
            finishError(
              Object.assign(new Error('Mosquitto rejected keystore connection.'), {
                code: isAuthErr ? 'ADMIN_AUTH_FAILED' : 'BROKER_CONNACK_ERROR',
              })
            );
            return;
          }
          stage = 'subscribing';
          socket.write(
            encodeMqttSubscribe({
              packetId: 1,
              subscriptions: [{ topic: DYNSEC_RESPONSE_TOPIC, qos: 1 }],
            })
          );
          continue;
        }

        if (packet.type === 9 && stage === 'subscribing') {
          const suback = parseMqttSubackPacket(packet);
          if (!suback || suback.returnCodes[0] === 0x80) {
            finishError(
              Object.assign(new Error('Not authorized to access DynSec keystore.'), {
                code: 'DYNSEC_NOT_AUTHORIZED',
              })
            );
            return;
          }
          stage = 'getting';
          socket.write(
            encodeMqttPublish({
              topic: DYNSEC_CONTROL_TOPIC,
              payload: JSON.stringify({
                commands: [{ command: 'getRole', rolename: TOTP_KEYSTORE_ROLE }],
              }),
              qos: 1,
              retain: false,
              packetId: 2,
            })
          );
          continue;
        }

        if (packet.type === 3) {
          const pub = parseMqttPublishPacket(packet);
          if (!pub) continue;
          if (pub.qos === 1 && pub.packetId !== null) {
            socket.write(encodeMqttPuback(pub.packetId));
          }
          if (pub.topic !== DYNSEC_RESPONSE_TOPIC) continue;
          let resp;
          try {
            resp = JSON.parse(pub.payload);
          } catch {
            finishError(new Error('Invalid DynSec response JSON.'));
            return;
          }
          const responses = Array.isArray(resp?.responses) ? resp.responses : [];
          if (stage === 'getting') {
            const item = responses.find((r) => r && r.command === 'getRole');
            const desc = String(item?.data?.role?.textdescription || '');
            if (desc.startsWith(TOTP_KEYSTORE_PREFIX)) {
              const existingKey = desc.slice(TOTP_KEYSTORE_PREFIX.length).trim();
              if (existingKey.length >= 16) {
                finishOk(existingKey);
                return;
              }
            }
            // Keystore role does not exist yet -> create once with 256-bit random key
            generatedKey = crypto.randomBytes(32).toString('base64url');
            stage = 'creating';
            socket.write(
              encodeMqttPublish({
                topic: DYNSEC_CONTROL_TOPIC,
                payload: JSON.stringify({
                  commands: [
                    {
                      command: 'createRole',
                      rolename: TOTP_KEYSTORE_ROLE,
                      textname: 'HomePulse TOTP Keystore',
                      textdescription: `${TOTP_KEYSTORE_PREFIX}${generatedKey}`,
                      acls: [],
                    },
                  ],
                }),
                qos: 1,
                retain: false,
                packetId: 3,
              })
            );
            continue;
          }
          if (stage === 'creating') {
            const item = responses.find((r) => r && r.command === 'createRole');
            if (item?.error && !/already exists/i.test(String(item.error))) {
              finishError(new Error(`Unable to initialize TOTP keystore: ${item.error}`));
              return;
            }
            finishOk(generatedKey);
            return;
          }
        }
      }
    });
  });
}

/**
 * Reads a single retained MQTT topic over TCP using a SUBACK -> PINGREQ -> PINGRESP barrier.
 */
export function fetchBrokerRetainedTopic({
  host,
  port,
  username,
  password,
  topic,
  timeoutMs = 5000,
}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let buffer = Buffer.alloc(0);
    let stage = 'connecting';
    let graceTimer = null;

    const socket = net.createConnection({ host, port });
    const timer = setTimeout(() => {
      finishError(
        Object.assign(new Error(`Timed out reading retained topic ${topic}.`), {
          code: 'BROKER_TIMEOUT',
        })
      );
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      if (graceTimer) {
        clearTimeout(graceTimer);
        graceTimer = null;
      }
      socket.removeAllListeners();
      socket.destroy();
    };

    const finishOk = (payload) => {
      if (settled) return;
      settled = true;
      try {
        socket.write(encodeMqttDisconnect());
      } catch {
        // Ignore disconnect error
      }
      cleanup();
      resolve(payload);
    };

    const finishError = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    socket.on('error', (err) => {
      finishError(
        Object.assign(new Error(`Mosquitto read error: ${err.message}`), {
          code: 'BROKER_UNREACHABLE',
        })
      );
    });

    socket.on('close', () => {
      if (!settled) finishOk(null);
    });

    socket.on('connect', () => {
      const clientId = `hp_rd_${crypto.randomBytes(6).toString('hex')}`;
      socket.write(encodeMqttConnect({ clientId, username, password }));
    });

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      let decoded;
      try {
        decoded = parseMqttPackets(buffer);
      } catch (err) {
        finishError(err);
        return;
      }
      buffer = decoded.remaining;

      for (const packet of decoded.packets) {
        if (packet.type === 2 && stage === 'connecting') {
          const connack = parseMqttConnackPacket(packet);
          if (!connack || connack.returnCode !== 0) {
            const isAuthErr =
              connack && (connack.returnCode === 4 || connack.returnCode === 5);
            finishError(
              Object.assign(new Error('Mosquitto rejected retained read.'), {
                code: isAuthErr ? 'ADMIN_AUTH_FAILED' : 'BROKER_CONNACK_ERROR',
              })
            );
            return;
          }
          stage = 'subscribing';
          socket.write(
            encodeMqttSubscribe({
              packetId: 1,
              subscriptions: [{ topic, qos: 0 }],
            })
          );
          continue;
        }
        if (packet.type === 9 && stage === 'subscribing') {
          const suback = parseMqttSubackPacket(packet);
          if (!suback || suback.returnCodes[0] === 0x80) {
            finishError(
              Object.assign(new Error('Not authorized to read retained topic.'), {
                code: 'DYNSEC_NOT_AUTHORIZED',
              })
            );
            return;
          }
          stage = 'waiting';
          socket.write(encodeMqttPingreq());
          continue;
        }
        if (packet.type === 3) {
          const pub = parseMqttPublishPacket(packet);
          if (!pub) continue;
          if (pub.qos === 1 && pub.packetId !== null) {
            socket.write(encodeMqttPuback(pub.packetId));
          }
          if (pub.topic === topic) {
            finishOk(pub.payload || null);
            return;
          }
          continue;
        }
        if (packet.type === 13 && stage === 'waiting') {
          if (!graceTimer) {
            graceTimer = setTimeout(() => finishOk(null), 30);
          }
        }
      }
    });
  });
}

/**
 * Publishes a single retained MQTT QoS 1 message over TCP (pass empty string
 * `payload: ''` to clear a retained topic).
 */
export function publishBrokerRetainedTopic({
  host,
  port,
  username,
  password,
  topic,
  payload,
  timeoutMs = 5000,
}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let buffer = Buffer.alloc(0);
    let stage = 'connecting';

    const socket = net.createConnection({ host, port });
    const timer = setTimeout(() => {
      finishError(
        Object.assign(new Error(`Timed out publishing retained topic ${topic}.`), {
          code: 'BROKER_TIMEOUT',
        })
      );
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      socket.removeAllListeners();
      socket.destroy();
    };

    const finishOk = () => {
      if (settled) return;
      settled = true;
      try {
        socket.write(encodeMqttDisconnect());
      } catch {
        // Ignore disconnect error
      }
      cleanup();
      resolve({ ok: true });
    };

    const finishError = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    socket.on('error', (err) => {
      finishError(
        Object.assign(new Error(`Mosquitto publish error: ${err.message}`), {
          code: 'BROKER_UNREACHABLE',
        })
      );
    });

    socket.on('close', () => {
      if (!settled) {
        finishError(
          Object.assign(
            new Error('Mosquitto closed connection before PUBACK.'),
            { code: 'BROKER_CLOSED' }
          )
        );
      }
    });

    socket.on('connect', () => {
      const clientId = `hp_pub_${crypto.randomBytes(6).toString('hex')}`;
      socket.write(encodeMqttConnect({ clientId, username, password }));
    });

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      let decoded;
      try {
        decoded = parseMqttPackets(buffer);
      } catch (err) {
        finishError(err);
        return;
      }
      buffer = decoded.remaining;

      for (const packet of decoded.packets) {
        if (packet.type === 2 && stage === 'connecting') {
          const connack = parseMqttConnackPacket(packet);
          if (!connack || connack.returnCode !== 0) {
            const isAuthErr =
              connack && (connack.returnCode === 4 || connack.returnCode === 5);
            finishError(
              Object.assign(new Error('Mosquitto rejected retained publish.'), {
                code: isAuthErr ? 'ADMIN_AUTH_FAILED' : 'BROKER_CONNACK_ERROR',
              })
            );
            return;
          }
          stage = 'publishing';
          socket.write(
            encodeMqttPublish({
              topic,
              payload: payload == null ? '' : String(payload),
              qos: 1,
              retain: true,
              packetId: 1,
            })
          );
          continue;
        }
        if (packet.type === 4 && stage === 'publishing') {
          const puback = parseMqttPubackPacket(packet);
          if (puback && puback.packetId === 1) {
            finishOk();
            return;
          }
        }
      }
    });
  });
}

/**
 * Atomically publishes (or clears) a user's encrypted retained TOTP record and
 * updates `totpEnabled` / `totpEnrolledAt` on retained profile & directory topics.
 */
export function writeBrokerTotpAndProfiles({
  host,
  port,
  adminUsername,
  adminPassword,
  topicPrefix,
  username,
  encryptedTotpPayload,
  totpEnabled,
  totpEnrolledAt,
  timeoutMs = 10000,
}) {
  const totpTopic = buildUserTotpTopic(topicPrefix, username);
  const profileTopic = buildUserProfileTopic(topicPrefix, username);
  const usersTopic = buildUserProfilesTopic(topicPrefix);

  return new Promise((resolve, reject) => {
    let settled = false;
    let buffer = Buffer.alloc(0);
    let stage = 'connecting'; // connecting -> subscribing -> reading_profiles -> publishing
    let rawProfilePayload = null;
    let rawUsersPayload = null;
    let updatedProfileResult = null;
    let nextPacketId = 1;
    const pendingPubacks = new Set();
    let graceTimer = null;

    const socket = net.createConnection({ host, port });
    const timer = setTimeout(() => {
      finishError(
        Object.assign(new Error('Timed out updating TOTP state in Mosquitto.'), {
          code: 'BROKER_TIMEOUT',
        })
      );
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      if (graceTimer) {
        clearTimeout(graceTimer);
        graceTimer = null;
      }
      socket.removeAllListeners();
      socket.destroy();
    };

    const finishOk = (result) => {
      if (settled) return;
      settled = true;
      try {
        socket.write(encodeMqttDisconnect());
      } catch {
        // Ignore disconnect error
      }
      cleanup();
      resolve(result);
    };

    const finishError = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const commitPublishes = () => {
      if (settled || stage === 'publishing') return;
      stage = 'publishing';

      const now = Date.now();
      const dirUpdate = updateUserDirectoryAfterTotpChange(
        rawUsersPayload,
        username,
        { totpEnabled, totpEnrolledAt },
        now
      );
      let profUpdate = updateProfileAfterTotpChange(
        rawProfilePayload,
        username,
        { totpEnabled, totpEnrolledAt },
        now
      );
      if (!profUpdate && dirUpdate) {
        profUpdate = {
          profile: dirUpdate.profile,
          json: JSON.stringify(dirUpdate.profile),
        };
      }
      updatedProfileResult = profUpdate?.profile ?? dirUpdate?.profile ?? null;

      const publishes = [
        { topic: totpTopic, payload: encryptedTotpPayload || '' },
      ];
      if (profUpdate) {
        publishes.push({ topic: profileTopic, payload: profUpdate.json });
      }
      if (dirUpdate) {
        publishes.push({ topic: usersTopic, payload: dirUpdate.json });
      }

      for (const pub of publishes) {
        const packetId = nextPacketId++;
        pendingPubacks.add(packetId);
        socket.write(
          encodeMqttPublish({
            topic: pub.topic,
            payload: pub.payload,
            qos: 1,
            retain: true,
            packetId,
          })
        );
      }
    };

    socket.on('error', (err) => {
      finishError(
        Object.assign(new Error(`Mosquitto TOTP write error: ${err.message}`), {
          code: 'BROKER_UNREACHABLE',
        })
      );
    });

    socket.on('close', () => {
      if (!settled) {
        finishError(
          Object.assign(new Error('Mosquitto closed connection during TOTP update.'), {
            code: 'BROKER_CLOSED',
          })
        );
      }
    });

    socket.on('connect', () => {
      const clientId = `hp_totp_${crypto.randomBytes(6).toString('hex')}`;
      socket.write(
        encodeMqttConnect({
          clientId,
          username: adminUsername,
          password: adminPassword,
        })
      );
    });

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      let decoded;
      try {
        decoded = parseMqttPackets(buffer);
      } catch (err) {
        finishError(err);
        return;
      }
      buffer = decoded.remaining;

      for (const packet of decoded.packets) {
        if (packet.type === 2 && stage === 'connecting') {
          const connack = parseMqttConnackPacket(packet);
          if (!connack || connack.returnCode !== 0) {
            const isAuthErr =
              connack && (connack.returnCode === 4 || connack.returnCode === 5);
            finishError(
              Object.assign(new Error('Mosquitto rejected TOTP write connection.'), {
                code: isAuthErr ? 'ADMIN_AUTH_FAILED' : 'BROKER_CONNACK_ERROR',
              })
            );
            return;
          }
          stage = 'subscribing';
          const subId = nextPacketId++;
          socket.write(
            encodeMqttSubscribe({
              packetId: subId,
              subscriptions: [
                { topic: profileTopic, qos: 0 },
                { topic: usersTopic, qos: 0 },
              ],
            })
          );
          continue;
        }
        if (packet.type === 9 && stage === 'subscribing') {
          stage = 'reading_profiles';
          socket.write(encodeMqttPingreq());
          continue;
        }
        if (packet.type === 3 && stage === 'reading_profiles') {
          const pub = parseMqttPublishPacket(packet);
          if (!pub) continue;
          if (pub.qos === 1 && pub.packetId !== null) {
            socket.write(encodeMqttPuback(pub.packetId));
          }
          if (pub.topic === profileTopic && pub.payload) {
            rawProfilePayload = pub.payload;
          } else if (pub.topic === usersTopic && pub.payload) {
            rawUsersPayload = pub.payload;
          }
          continue;
        }
        if (packet.type === 13 && stage === 'reading_profiles') {
          if (!graceTimer) {
            graceTimer = setTimeout(commitPublishes, 30);
          }
          continue;
        }
        if (packet.type === 4 && stage === 'publishing') {
          const puback = parseMqttPubackPacket(packet);
          if (puback) {
            pendingPubacks.delete(puback.packetId);
            if (pendingPubacks.size === 0) {
              finishOk({ ok: true, profile: updatedProfileResult });
              return;
            }
          }
        }
      }
    });
  });
}

// =============================================================================
// Direct MQTT TCP Operations against Mosquitto
// =============================================================================

export function verifyMqttCredentials({
  host,
  port,
  username,
  password,
  timeoutMs = 8000,
}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let buffer = Buffer.alloc(0);

    const socket = net.createConnection({ host, port });
    const timer = setTimeout(() => {
      finishError(
        Object.assign(new Error('Timed out contacting Mosquitto broker.'), {
          code: 'BROKER_TIMEOUT',
        })
      );
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      socket.removeAllListeners();
      socket.destroy();
    };

    const finishOk = (result) => {
      if (settled) return;
      settled = true;
      try {
        socket.write(encodeMqttDisconnect());
      } catch {
        // Ignore disconnect write error
      }
      cleanup();
      resolve(result);
    };

    const finishError = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    socket.on('error', (err) => {
      finishError(
        Object.assign(
          new Error(`Unable to reach Mosquitto broker: ${err.message}`),
          { code: 'BROKER_UNREACHABLE' }
        )
      );
    });

    socket.on('close', () => {
      if (!settled) {
        finishError(
          Object.assign(
            new Error('Mosquitto closed the connection before CONNACK.'),
            { code: 'BROKER_CLOSED' }
          )
        );
      }
    });

    socket.on('connect', () => {
      const clientId = `hp_vrfy_${crypto.randomBytes(6).toString('hex')}`;
      socket.write(encodeMqttConnect({ clientId, username, password }));
    });

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      let decoded;
      try {
        decoded = parseMqttPackets(buffer);
      } catch (err) {
        finishError(err);
        return;
      }
      buffer = decoded.remaining;
      for (const packet of decoded.packets) {
        if (packet.type === 2) {
          const connack = parseMqttConnackPacket(packet);
          if (!connack) {
            finishError(new Error('Invalid CONNACK packet from Mosquitto.'));
            return;
          }
          if (connack.returnCode === 0) {
            finishOk({ ok: true });
            return;
          }
          if (connack.returnCode === 4 || connack.returnCode === 5) {
            finishOk({ ok: false, returnCode: connack.returnCode });
            return;
          }
          finishError(
            Object.assign(
              new Error(
                `Mosquitto rejected connection (CONNACK code ${connack.returnCode}).`
              ),
              { code: 'BROKER_CONNACK_ERROR' }
            )
          );
          return;
        }
      }
    });
  });
}

/**
 * Verifies that `(username, password)` authenticates to Mosquitto AND holds
 * `Admin` authority (`Admin` group or `homepulse-admin` / `dynsec-admin` role).
 */
export function verifyMqttAdminRole({
  host,
  port,
  username,
  password,
  timeoutMs = 6000,
}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let buffer = Buffer.alloc(0);
    let stage = 'connecting';

    const socket = net.createConnection({ host, port });
    const timer = setTimeout(() => {
      finishError(
        Object.assign(new Error('Timed out verifying Admin role with Mosquitto.'), {
          code: 'BROKER_TIMEOUT',
        })
      );
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      socket.removeAllListeners();
      socket.destroy();
    };

    const finishOk = (result) => {
      if (settled) return;
      settled = true;
      try {
        socket.write(encodeMqttDisconnect());
      } catch {
        // Ignore disconnect write error
      }
      cleanup();
      resolve(result);
    };

    const finishError = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    socket.on('error', (err) => {
      finishError(
        Object.assign(
          new Error(`Unable to reach Mosquitto broker: ${err.message}`),
          { code: 'BROKER_UNREACHABLE' }
        )
      );
    });

    socket.on('close', () => {
      if (!settled) {
        finishError(
          Object.assign(
            new Error('Mosquitto closed the connection during Admin check.'),
            { code: 'BROKER_CLOSED' }
          )
        );
      }
    });

    socket.on('connect', () => {
      const clientId = `hp_adm_${crypto.randomBytes(6).toString('hex')}`;
      socket.write(encodeMqttConnect({ clientId, username, password }));
    });

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      let decoded;
      try {
        decoded = parseMqttPackets(buffer);
      } catch (err) {
        finishError(err);
        return;
      }
      buffer = decoded.remaining;

      for (const packet of decoded.packets) {
        if (packet.type === 2 && stage === 'connecting') {
          const connack = parseMqttConnackPacket(packet);
          if (!connack) {
            finishError(new Error('Invalid CONNACK packet from Mosquitto.'));
            return;
          }
          if (connack.returnCode === 4 || connack.returnCode === 5) {
            finishOk({ ok: false, reason: 'bad_credentials' });
            return;
          }
          if (connack.returnCode !== 0) {
            finishError(
              Object.assign(
                new Error(
                  `Mosquitto rejected connection (CONNACK code ${connack.returnCode}).`
                ),
                { code: 'BROKER_CONNACK_ERROR' }
              )
            );
            return;
          }
          stage = 'subscribing';
          socket.write(
            encodeMqttSubscribe({
              packetId: 1,
              subscriptions: [{ topic: DYNSEC_RESPONSE_TOPIC, qos: 1 }],
            })
          );
          continue;
        }

        if (packet.type === 9 && stage === 'subscribing') {
          const suback = parseMqttSubackPacket(packet);
          if (!suback || suback.returnCodes[0] === 0x80) {
            finishOk({ ok: false, reason: 'forbidden' });
            return;
          }
          stage = 'checking';
          socket.write(
            encodeMqttPublish({
              topic: DYNSEC_CONTROL_TOPIC,
              payload: JSON.stringify({
                commands: [{ command: 'getClient', username }],
              }),
              qos: 1,
              retain: false,
              packetId: 2,
            })
          );
          continue;
        }

        if (packet.type === 3 && stage === 'checking') {
          const pub = parseMqttPublishPacket(packet);
          if (!pub) continue;
          if (pub.qos === 1 && pub.packetId !== null) {
            socket.write(encodeMqttPuback(pub.packetId));
          }
          if (pub.topic !== DYNSEC_RESPONSE_TOPIC) continue;
          try {
            const resp = JSON.parse(pub.payload);
            const item = Array.isArray(resp?.responses)
              ? resp.responses.find((r) => r && r.command === 'getClient')
              : null;
            if (!item || item.error || !item.data?.client) {
              finishOk({ ok: false, reason: 'forbidden' });
              return;
            }
            const clientObj = item.data.client;
            if (clientObj.disabled) {
              finishOk({ ok: false, reason: 'forbidden' });
              return;
            }
            const groups = (clientObj.groups || []).map((g) =>
              String(g?.groupname || '').toLowerCase()
            );
            const roles = (clientObj.roles || []).map((r) =>
              String(r?.rolename || '').toLowerCase()
            );
            const isAdmin =
              groups.includes('admin') ||
              roles.includes('homepulse-admin') ||
              roles.includes('dynsec-admin') ||
              roles.includes('admin');
            finishOk(
              isAdmin ? { ok: true, isAdmin: true } : { ok: false, reason: 'forbidden' }
            );
            return;
          } catch {
            finishOk({ ok: false, reason: 'forbidden' });
            return;
          }
        }
      }
    });
  });
}

/**
 * Reads the retained `<prefix>/_homepulse/set/config` payload directly from
 * Mosquitto over TCP using a `SUBSCRIBE -> SUBACK -> PINGREQ -> PINGRESP` barrier
 * so missing retained messages settle in ~35ms instead of waiting for timeouts.
 */
export function fetchRetainedSharedConfig({
  host,
  port,
  username,
  password,
  topicPrefix,
  timeoutMs = 4000,
}) {
  const sharedTopic = buildSharedConfigTopic(topicPrefix);

  return new Promise((resolve, reject) => {
    let settled = false;
    let buffer = Buffer.alloc(0);
    let stage = 'connecting';
    let graceTimer = null;

    const socket = net.createConnection({ host, port });
    const timer = setTimeout(() => {
      finishError(
        Object.assign(
          new Error('Timed out reading retained shared config from Mosquitto.'),
          { code: 'BROKER_TIMEOUT' }
        )
      );
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      if (graceTimer) {
        clearTimeout(graceTimer);
        graceTimer = null;
      }
      socket.removeAllListeners();
      socket.destroy();
    };

    const finishOk = (payload) => {
      if (settled) return;
      settled = true;
      try {
        socket.write(encodeMqttDisconnect());
      } catch {
        // Ignore disconnect write error
      }
      cleanup();
      resolve(payload);
    };

    const finishError = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    socket.on('error', (err) => {
      finishError(
        Object.assign(
          new Error(`Mosquitto read error: ${err.message}`),
          { code: 'BROKER_UNREACHABLE' }
        )
      );
    });

    socket.on('close', () => {
      if (!settled) {
        finishOk(null);
      }
    });

    socket.on('connect', () => {
      const clientId = `hp_cfg_${crypto.randomBytes(6).toString('hex')}`;
      socket.write(encodeMqttConnect({ clientId, username, password }));
    });

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      let decoded;
      try {
        decoded = parseMqttPackets(buffer);
      } catch (err) {
        finishError(err);
        return;
      }
      buffer = decoded.remaining;

      for (const packet of decoded.packets) {
        if (packet.type === 2 && stage === 'connecting') {
          const connack = parseMqttConnackPacket(packet);
          if (!connack || connack.returnCode !== 0) {
            finishError(
              Object.assign(
                new Error(
                  `Mosquitto rejected shared-config read (code ${connack?.returnCode ?? 'unknown'}).`
                ),
                { code: 'ADMIN_AUTH_FAILED' }
              )
            );
            return;
          }
          stage = 'subscribing';
          socket.write(
            encodeMqttSubscribe({
              packetId: 1,
              subscriptions: [{ topic: sharedTopic, qos: 0 }],
            })
          );
          continue;
        }

        if (packet.type === 9 && stage === 'subscribing') {
          const suback = parseMqttSubackPacket(packet);
          if (!suback || suback.returnCodes[0] === 0x80) {
            finishOk(null);
            return;
          }
          stage = 'waiting_retained';
          socket.write(encodeMqttPingreq());
          continue;
        }

        if (packet.type === 3) {
          const pub = parseMqttPublishPacket(packet);
          if (!pub) continue;
          if (pub.qos === 1 && pub.packetId !== null) {
            socket.write(encodeMqttPuback(pub.packetId));
          }
          if (pub.topic === sharedTopic) {
            finishOk(pub.payload || null);
            return;
          }
          continue;
        }

        if (packet.type === 13 && stage === 'waiting_retained') {
          // PINGRESP arrived after SUBSCRIBE — allow brief 30ms grace then finish null
          if (!graceTimer) {
            graceTimer = setTimeout(() => finishOk(null), 30);
          }
        }
      }
    });
  });
}

export function applyDynSecPasswordChange({
  host,
  port,
  adminUsername,
  adminPassword,
  topicPrefix,
  username,
  newPassword,
  timeoutMs = 10000,
}) {
  const profileTopic = buildUserProfileTopic(topicPrefix, username);
  const usersTopic = buildUserProfilesTopic(topicPrefix);

  return new Promise((resolve, reject) => {
    let settled = false;
    let buffer = Buffer.alloc(0);
    let stage = 'connecting'; // connecting -> subscribing -> waiting_dynsec -> publishing_profiles
    let rawProfilePayload = null;
    let rawUsersPayload = null;
    let updatedProfileResult = null;
    let nextPacketId = 1;
    const pendingProfilePubacks = new Set();
    let profileSettleTimer = null;

    const socket = net.createConnection({ host, port });
    const timer = setTimeout(() => {
      finishError(
        Object.assign(
          new Error(
            'Timed out waiting for Mosquitto Dynamic Security password update.'
          ),
          { code: 'DYNSEC_TIMEOUT' }
        )
      );
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      if (profileSettleTimer) {
        clearTimeout(profileSettleTimer);
        profileSettleTimer = null;
      }
      socket.removeAllListeners();
      socket.destroy();
    };

    const finishOk = (result) => {
      if (settled) return;
      settled = true;
      try {
        socket.write(encodeMqttDisconnect());
      } catch {
        // Ignore disconnect write error
      }
      cleanup();
      resolve(result);
    };

    const finishError = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const publishUpdatedProfiles = () => {
      if (settled || stage === 'publishing_profiles') return;
      stage = 'publishing_profiles';

      const now = Date.now();
      const dirUpdate = updateUserDirectoryAfterPasswordChange(
        rawUsersPayload,
        username,
        now
      );
      let profUpdate = updateProfileAfterPasswordChange(
        rawProfilePayload,
        username,
        now
      );
      if (!profUpdate && dirUpdate) {
        profUpdate = {
          profile: dirUpdate.profile,
          json: JSON.stringify(dirUpdate.profile),
        };
      }
      updatedProfileResult = profUpdate?.profile ?? dirUpdate?.profile ?? null;

      const publishes = [];
      if (profUpdate) {
        publishes.push({ topic: profileTopic, payload: profUpdate.json });
      }
      if (dirUpdate) {
        publishes.push({ topic: usersTopic, payload: dirUpdate.json });
      }

      if (publishes.length === 0) {
        finishOk({ ok: true, profile: null });
        return;
      }

      for (const pub of publishes) {
        const packetId = nextPacketId++;
        pendingProfilePubacks.add(packetId);
        socket.write(
          encodeMqttPublish({
            topic: pub.topic,
            payload: pub.payload,
            qos: 1,
            retain: true,
            packetId,
          })
        );
      }
    };

    socket.on('error', (err) => {
      finishError(
        Object.assign(
          new Error(`Mosquitto DynSec connection error: ${err.message}`),
          { code: 'BROKER_UNREACHABLE' }
        )
      );
    });

    socket.on('close', () => {
      if (!settled) {
        finishError(
          Object.assign(
            new Error('Mosquitto closed the connection during password update.'),
            { code: 'BROKER_CLOSED' }
          )
        );
      }
    });

    socket.on('connect', () => {
      const clientId = `hp_pw_${crypto.randomBytes(6).toString('hex')}`;
      socket.write(
        encodeMqttConnect({
          clientId,
          username: adminUsername,
          password: adminPassword,
        })
      );
    });

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      let decoded;
      try {
        decoded = parseMqttPackets(buffer);
      } catch (err) {
        finishError(err);
        return;
      }
      buffer = decoded.remaining;

      for (const packet of decoded.packets) {
        if (packet.type === 2 && stage === 'connecting') {
          const connack = parseMqttConnackPacket(packet);
          if (!connack || connack.returnCode !== 0) {
            const isAuthErr =
              connack && (connack.returnCode === 4 || connack.returnCode === 5);
            finishError(
              Object.assign(
                new Error(
                  isAuthErr
                    ? 'Server-side Mosquitto DynSec admin credentials were rejected.'
                    : `Mosquitto rejected admin connection (code ${connack?.returnCode ?? 'unknown'}).`
                ),
                { code: isAuthErr ? 'ADMIN_AUTH_FAILED' : 'BROKER_CONNACK_ERROR' }
              )
            );
            return;
          }

          stage = 'subscribing';
          const subId = nextPacketId++;
          socket.write(
            encodeMqttSubscribe({
              packetId: subId,
              subscriptions: [
                { topic: DYNSEC_RESPONSE_TOPIC, qos: 1 },
                { topic: profileTopic, qos: 0 },
                { topic: usersTopic, qos: 0 },
              ],
            })
          );
          continue;
        }

        if (packet.type === 9 && stage === 'subscribing') {
          const suback = parseMqttSubackPacket(packet);
          if (!suback || suback.returnCodes[0] === 0x80) {
            finishError(
              Object.assign(
                new Error(
                  'Account is not authorized to access $CONTROL/dynamic-security/v1.'
                ),
                { code: 'DYNSEC_NOT_AUTHORIZED' }
              )
            );
            return;
          }

          stage = 'waiting_dynsec';
          const pubId = nextPacketId++;
          const payload = JSON.stringify({
            commands: [
              {
                command: 'setClientPassword',
                username,
                password: newPassword,
              },
            ],
          });
          socket.write(
            encodeMqttPublish({
              topic: DYNSEC_CONTROL_TOPIC,
              payload,
              qos: 1,
              retain: false,
              packetId: pubId,
            })
          );
          continue;
        }

        if (packet.type === 3) {
          const pub = parseMqttPublishPacket(packet);
          if (!pub) continue;
          if (pub.qos === 1 && pub.packetId !== null) {
            socket.write(encodeMqttPuback(pub.packetId));
          }

          if (pub.topic === profileTopic && pub.payload) {
            rawProfilePayload = pub.payload;
          } else if (pub.topic === usersTopic && pub.payload) {
            rawUsersPayload = pub.payload;
          } else if (
            pub.topic === DYNSEC_RESPONSE_TOPIC &&
            stage === 'waiting_dynsec'
          ) {
            let resp;
            try {
              resp = JSON.parse(pub.payload);
            } catch {
              finishError(
                Object.assign(
                  new Error('Invalid JSON response from Mosquitto DynSec.'),
                  { code: 'DYNSEC_BAD_RESPONSE' }
                )
              );
              return;
            }
            const responses = Array.isArray(resp?.responses)
              ? resp.responses
              : [];
            const item = responses.find(
              (r) => r && r.command === 'setClientPassword'
            );
            if (!item) {
              finishError(
                Object.assign(
                  new Error(
                    'Unexpected Mosquitto DynSec response (missing setClientPassword confirmation).'
                  ),
                  { code: 'DYNSEC_BAD_RESPONSE' }
                )
              );
              return;
            }
            if (item.error) {
              const isDenied = /not authorized|denied|forbidden/i.test(
                String(item.error)
              );
              finishError(
                Object.assign(
                  new Error(`Mosquitto DynSec error: ${item.error}`),
                  {
                    code: isDenied ? 'DYNSEC_NOT_AUTHORIZED' : 'DYNSEC_ERROR',
                  }
                )
              );
              return;
            }

            // Retained messages from SUBACK normally arrive before DynSec response;
            // allow a brief 80ms settle window if neither arrived yet.
            if (rawProfilePayload || rawUsersPayload) {
              publishUpdatedProfiles();
            } else {
              profileSettleTimer = setTimeout(publishUpdatedProfiles, 80);
            }
          }
          continue;
        }

        if (packet.type === 4 && stage === 'publishing_profiles') {
          const puback = parseMqttPubackPacket(packet);
          if (puback) {
            pendingProfilePubacks.delete(puback.packetId);
            if (pendingProfilePubacks.size === 0) {
              finishOk({ ok: true, profile: updatedProfileResult });
              return;
            }
          }
        }
      }
    });
  });
}

// =============================================================================
// Simple Rolling-Window Rate Limiter (Failed Password Attempts)
// =============================================================================

export function createRateLimiter({
  maxFailures = 5,
  windowMs = 5 * 60 * 1000,
  maxEntries = 500,
} = {}) {
  const buckets = new Map();

  const prune = (now) => {
    for (const [k, entry] of buckets.entries()) {
      const fresh = entry.filter((ts) => now - ts < windowMs);
      if (fresh.length === 0) {
        buckets.delete(k);
      } else if (fresh.length !== entry.length) {
        buckets.set(k, fresh);
      }
    }
    while (buckets.size > maxEntries) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
  };

  return {
    isBlocked(key, now = Date.now()) {
      const entry = buckets.get(key);
      if (!entry) return { blocked: false, retryAfterSeconds: 0 };
      const fresh = entry.filter((ts) => now - ts < windowMs);
      if (fresh.length === 0) {
        buckets.delete(key);
        return { blocked: false, retryAfterSeconds: 0 };
      }
      buckets.set(key, fresh);
      if (fresh.length >= maxFailures) {
        const retryAfterMs = Math.max(1000, windowMs - (now - fresh[0]));
        return {
          blocked: true,
          retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
        };
      }
      return { blocked: false, retryAfterSeconds: 0 };
    },
    recordFailure(key, now = Date.now()) {
      prune(now);
      const existing = buckets.get(key) || [];
      existing.push(now);
      buckets.set(key, existing);
    },
    reset(key) {
      buckets.delete(key);
    },
  };
}

// =============================================================================
// HTTP Request Handler
// =============================================================================

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = MAX_REQUEST_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      total += chunk.length;
      if (total > maxBytes) {
        aborted = true;
        reject(Object.assign(new Error('Request body too large.'), { code: 'PAYLOAD_TOO_LARGE' }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (aborted) return;
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(Object.assign(new Error('Malformed JSON request body.'), { code: 'INVALID_JSON' }));
      }
    });

    req.on('error', (err) => {
      if (!aborted) reject(err);
    });
  });
}

function getClientKey(req) {
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

export function createAuthHelperHandler({
  env = process.env,
  readSecretFile,
  verifyCredentials = verifyMqttCredentials,
  verifyAdminCredentials = verifyMqttAdminRole,
  applyPasswordChange = applyDynSecPasswordChange,
  provisionHelperClient = provisionDynSecHelperClient,
  fetchSharedConfig = fetchRetainedSharedConfig,
  fetchRetainedTopic = fetchBrokerRetainedTopic,
  publishRetainedTopic = publishBrokerRetainedTopic,
  fetchDeviceRooms,
  verifyOidcToken,
  absFetchImpl = globalThis.fetch,
  totpStore: injectedTotpStore,
  publicConfigFile = env.HOMEPULSE_PUBLIC_CONFIG_FILE ||
    DEFAULT_PUBLIC_CONFIG_FILE,
  provisionedCredFile = env.HOMEPULSE_PROVISIONED_CRED_FILE ||
    DEFAULT_PROVISIONED_HELPER_CRED_FILE,
  publicConfigCacheTtlMs = PUBLIC_CONFIG_CACHE_TTL_MS,
  rateLimiter = createRateLimiter(),
} = {}) {
  const topicPrefix = normalizeTopicPrefix(
    env.HOMEPULSE_MQTT_TOPIC_PREFIX || 'fhem'
  );
  const authMode = String(env.HOMEPULSE_AUTH_MODE || 'dynamic_security')
    .trim()
    .toLowerCase();
  const totpIssuer =
    String(env.HOMEPULSE_TOTP_ISSUER || 'HomePulse').trim() || 'HomePulse';
  const envDefaults = getEnvPublicConfigDefaults(env);

  let cachedBrokerConfig = null;
  let cachedBrokerFetchedAt = 0;
  let provisionedCreds = readProvisionedHelperCredentials(provisionedCredFile);
  let cachedTotpKey = resolveStaticTotpEncryptionKey(env, readSecretFile);

  const pendingTotpSetups = new Map(); // lowerUsername -> { secret, expiresAt }
  const lastAcceptedTotpStep = new Map(); // lowerUsername -> stepNumber

  const audiobookshelf = createAudiobookshelfHandler({
    env,
    readSecretFile,
    topicPrefix,
    authMode,
    resolveMosquittoTarget: () => resolveMosquittoTcpTarget(env),
    getDynSecAdminCredentials: () => getEffectiveDynSecAdminCredentials(),
    verifyCredentials,
    verifyAdminCredentials,
    fetchRetainedTopic,
    publishRetainedTopic,
    fetchDeviceRooms,
    verifyOidcToken,
    fetchImpl: absFetchImpl,
  });

  function prunePendingTotpSetups(now = Date.now()) {
    for (const [key, entry] of pendingTotpSetups.entries()) {
      if (now > entry.expiresAt) {
        pendingTotpSetups.delete(key);
      }
    }
    while (pendingTotpSetups.size > 200) {
      const oldest = pendingTotpSetups.keys().next().value;
      if (oldest === undefined) break;
      pendingTotpSetups.delete(oldest);
    }
  }

  function getEffectiveDynSecAdminCredentials() {
    const staticCreds = resolveDynSecAdminCredentials(env, readSecretFile);
    if (staticCreds) {
      return { creds: staticCreds, mode: 'secret' };
    }
    if (!provisionedCreds) {
      provisionedCreds = readProvisionedHelperCredentials(provisionedCredFile);
    }
    if (provisionedCreds) {
      return { creds: provisionedCreds, mode: 'provisioned' };
    }
    return { creds: null, mode: 'unconfigured' };
  }

  async function withTotpAdminCreds(callerCreds, fn) {
    const { creds: adminCreds, mode } = getEffectiveDynSecAdminCredentials();
    if (adminCreds) {
      try {
        return await fn(adminCreds);
      } catch (err) {
        if (err?.code === 'ADMIN_AUTH_FAILED' && mode === 'provisioned') {
          provisionedCreds = null;
          removeProvisionedHelperCredentials(provisionedCredFile);
        }
        if (
          err?.code === 'ADMIN_AUTH_FAILED' &&
          callerCreds &&
          adminCreds.username.toLowerCase() === callerCreds.username.toLowerCase()
        ) {
          return await fn(callerCreds);
        }
        throw err;
      }
    }
    if (callerCreds) {
      try {
        return await fn(callerCreds);
      } catch (err) {
        if (err?.code === 'DYNSEC_NOT_AUTHORIZED') {
          throw Object.assign(
            new Error(
              'Two-factor authentication storage is not yet initialized. Sign in once as an Admin (auto-provisions the internal helper), or configure HOMEPULSE_DYNSEC_ADMIN_PASSWORD.'
            ),
            { code: 'HELPER_NOT_CONFIGURED' }
          );
        }
        throw err;
      }
    }
    throw Object.assign(
      new Error(
        'Two-factor authentication storage is not yet initialized. Sign in once as an Admin or configure HOMEPULSE_DYNSEC_ADMIN_PASSWORD.'
      ),
      { code: 'HELPER_NOT_CONFIGURED' }
    );
  }

  const totpStore = injectedTotpStore || {
    async readRecord(username, callerCreds) {
      const target = resolveMosquittoTcpTarget(env);
      return withTotpAdminCreds(callerCreds, async (creds) => {
        const raw = await fetchBrokerRetainedTopic({
          host: target.host,
          port: target.port,
          username: creds.username,
          password: creds.password,
          topic: buildUserTotpTopic(topicPrefix, username),
        });
        if (!raw) return null;
        if (!cachedTotpKey) {
          cachedTotpKey = await ensureBrokerTotpEncryptionKey({
            host: target.host,
            port: target.port,
            adminUsername: creds.username,
            adminPassword: creds.password,
          });
        }
        return decryptTotpRecord(raw, cachedTotpKey, username);
      });
    },
    async saveRecord(username, record, callerCreds) {
      const target = resolveMosquittoTcpTarget(env);
      return withTotpAdminCreds(callerCreds, async (creds) => {
        if (!cachedTotpKey) {
          cachedTotpKey = await ensureBrokerTotpEncryptionKey({
            host: target.host,
            port: target.port,
            adminUsername: creds.username,
            adminPassword: creds.password,
          });
        }
        const encrypted = encryptTotpRecord(record, cachedTotpKey, username);
        return writeBrokerTotpAndProfiles({
          host: target.host,
          port: target.port,
          adminUsername: creds.username,
          adminPassword: creds.password,
          topicPrefix,
          username,
          encryptedTotpPayload: encrypted,
          totpEnabled: Boolean(record.enabled),
          totpEnrolledAt: record.enrolledAt,
        });
      });
    },
    async clearRecord(username, callerCreds) {
      const target = resolveMosquittoTcpTarget(env);
      return withTotpAdminCreds(callerCreds, async (creds) =>
        writeBrokerTotpAndProfiles({
          host: target.host,
          port: target.port,
          adminUsername: creds.username,
          adminPassword: creds.password,
          topicPrefix,
          username,
          encryptedTotpPayload: '',
          totpEnabled: false,
          totpEnrolledAt: undefined,
        })
      );
    },
  };

  async function resolveCurrentPublicConfig() {
    const localOverride = readLocalPublicConfigFile(
      publicConfigFile,
      envDefaults
    );
    const { creds: adminCreds } = getEffectiveDynSecAdminCredentials();
    let brokerOverride = cachedBrokerConfig;

    if (adminCreds) {
      const now = Date.now();
      if (
        cachedBrokerFetchedAt === 0 ||
        now - cachedBrokerFetchedAt >= publicConfigCacheTtlMs
      ) {
        try {
          const target = resolveMosquittoTcpTarget(env);
          const raw = await fetchSharedConfig({
            host: target.host,
            port: target.port,
            username: adminCreds.username,
            password: adminCreds.password,
            topicPrefix,
          });
          brokerOverride = extractPublicConfigFromPayload(raw, envDefaults);
          cachedBrokerConfig = brokerOverride;
          cachedBrokerFetchedAt = now;
        } catch {
          // Keep last known cached broker config or local file override on transient error
        }
      }
    }

    if (brokerOverride && localOverride) {
      return localOverride.updatedAt >= brokerOverride.updatedAt
        ? localOverride
        : brokerOverride;
    }
    return brokerOverride || localOverride || envDefaults;
  }

  return async function handleRequest(req, res) {
    const urlPath = String(req.url || '').split('?')[0];

    if (req.method === 'GET' && urlPath === '/healthz') {
      sendJson(res, 200, { ok: true });
      return;
    }

    if (
      urlPath === '/api/audiobookshelf' ||
      urlPath.startsWith('/api/audiobookshelf/')
    ) {
      await audiobookshelf.handleRequest(req, res);
      return;
    }

    if (urlPath === '/api/auth/helper-status') {
      if (req.method !== 'GET') {
        sendJson(
          res,
          405,
          { code: 'METHOD_NOT_ALLOWED', error: 'Use GET for /api/auth/helper-status.' },
          { Allow: 'GET' }
        );
        return;
      }
      if (authMode === 'oidc' || authMode === 'keycloak') {
        sendJson(res, 200, { configured: false, mode: 'oidc' });
        return;
      }
      const { creds, mode } = getEffectiveDynSecAdminCredentials();
      sendJson(res, 200, { configured: Boolean(creds), mode });
      return;
    }

    if (urlPath === '/api/auth/bootstrap-helper') {
      if (req.method !== 'POST') {
        sendJson(
          res,
          405,
          {
            code: 'METHOD_NOT_ALLOWED',
            error: 'Use POST for /api/auth/bootstrap-helper.',
          },
          { Allow: 'POST' }
        );
        return;
      }
      if (authMode === 'oidc' || authMode === 'keycloak') {
        sendJson(res, 501, {
          code: 'OIDC_MANAGED',
          error: 'Auth helper bootstrap is not applicable in OIDC mode.',
        });
        return;
      }

      // If static secret is already configured, nothing to provision
      const staticCreds = resolveDynSecAdminCredentials(env, readSecretFile);
      if (staticCreds) {
        sendJson(res, 200, { ok: true, configured: true, mode: 'secret' });
        return;
      }

      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        sendJson(res, err?.code === 'PAYLOAD_TOO_LARGE' ? 413 : 400, {
          code: err?.code || 'INVALID_JSON',
          error: 'Request body must be valid JSON.',
        });
        return;
      }

      const username =
        typeof body?.username === 'string' ? body.username.trim() : '';
      const password =
        typeof body?.password === 'string' ? body.password : '';
      if (!USERNAME_PATTERN.test(username) || !password) {
        sendJson(res, 400, {
          code: 'INVALID_CREDENTIALS_PAYLOAD',
          error: 'Valid Admin username and password are required.',
        });
        return;
      }

      const ipKey = `ip:${getClientKey(req)}`;
      const userKey = `user:${username.toLowerCase()}`;
      const ipLimit = rateLimiter.isBlocked(ipKey);
      const userLimit = rateLimiter.isBlocked(userKey);
      if (ipLimit.blocked || userLimit.blocked) {
        const retryAfter = Math.max(
          ipLimit.retryAfterSeconds,
          userLimit.retryAfterSeconds
        );
        sendJson(
          res,
          429,
          {
            code: 'RATE_LIMITED',
            error: `Too many failed authentication attempts. Try again in ${retryAfter} seconds.`,
          },
          { 'Retry-After': String(retryAfter) }
        );
        return;
      }

      const target = resolveMosquittoTcpTarget(env);
      let adminCheck;
      try {
        adminCheck = await verifyAdminCredentials({
          host: target.host,
          port: target.port,
          username,
          password,
        });
      } catch (err) {
        sendJson(res, 502, {
          code: err?.code || 'BROKER_ERROR',
          error:
            err instanceof Error
              ? err.message
              : 'Unable to contact Mosquitto broker.',
        });
        return;
      }

      if (!adminCheck.ok) {
        if (adminCheck.reason === 'bad_credentials') {
          rateLimiter.recordFailure(ipKey);
          rateLimiter.recordFailure(userKey);
          sendJson(res, 401, {
            code: 'INVALID_CREDENTIALS',
            error: 'Invalid credentials.',
          });
          return;
        }
        sendJson(res, 403, {
          code: 'FORBIDDEN',
          error: 'Only administrators may bootstrap the self-service auth helper.',
        });
        return;
      }

      rateLimiter.reset(ipKey);
      rateLimiter.reset(userKey);

      const helperPassword = crypto.randomBytes(24).toString('base64url');
      try {
        const provisioned = await provisionHelperClient({
          host: target.host,
          port: target.port,
          adminUsername: username,
          adminPassword: password,
          topicPrefix,
          helperPassword,
        });
        provisionedCreds = provisioned;
        writeProvisionedHelperCredentials(provisionedCredFile, provisioned);
        cachedBrokerFetchedAt = 0;
        sendJson(res, 200, { ok: true, configured: true, mode: 'provisioned' });
      } catch (err) {
        const code = err?.code || 'PROVISION_FAILED';
        sendJson(res, code === 'DYNSEC_NOT_AUTHORIZED' ? 403 : 502, {
          code,
          error:
            err instanceof Error
              ? err.message
              : 'Unable to provision auth helper service account.',
        });
      }
      return;
    }

    if (urlPath === '/api/public-config') {
      if (req.method === 'GET') {
        const config = await resolveCurrentPublicConfig();
        sendJson(res, 200, config);
        return;
      }

      if (req.method === 'POST') {
        if (authMode === 'oidc' || authMode === 'keycloak') {
          sendJson(res, 501, {
            code: 'OIDC_MANAGED',
            error: 'Public config API sync via Mosquitto credentials is unavailable in OIDC mode.',
          });
          return;
        }

        let body;
        try {
          body = await readJsonBody(req);
        } catch (err) {
          sendJson(
            res,
            err?.code === 'PAYLOAD_TOO_LARGE' ? 413 : 400,
            {
              code: err?.code || 'INVALID_JSON',
              error: 'Request body must be valid JSON.',
            }
          );
          return;
        }

        const username =
          typeof body?.username === 'string' ? body.username.trim() : '';
        const password =
          typeof body?.password === 'string' ? body.password : '';
        if (!USERNAME_PATTERN.test(username) || !password) {
          sendJson(res, 400, {
            code: 'INVALID_CREDENTIALS_PAYLOAD',
            error: 'Valid Admin username and password are required.',
          });
          return;
        }

        const ipKey = `ip:${getClientKey(req)}`;
        const userKey = `user:${username.toLowerCase()}`;
        const ipLimit = rateLimiter.isBlocked(ipKey);
        const userLimit = rateLimiter.isBlocked(userKey);
        if (ipLimit.blocked || userLimit.blocked) {
          const retryAfter = Math.max(
            ipLimit.retryAfterSeconds,
            userLimit.retryAfterSeconds
          );
          sendJson(
            res,
            429,
            {
              code: 'RATE_LIMITED',
              error: `Too many failed authentication attempts. Try again in ${retryAfter} seconds.`,
            },
            { 'Retry-After': String(retryAfter) }
          );
          return;
        }

        const target = resolveMosquittoTcpTarget(env);
        let adminCheck;
        try {
          adminCheck = await verifyAdminCredentials({
            host: target.host,
            port: target.port,
            username,
            password,
          });
        } catch (err) {
          sendJson(res, 502, {
            code: err?.code || 'BROKER_ERROR',
            error:
              err instanceof Error
                ? err.message
                : 'Unable to contact Mosquitto broker.',
          });
          return;
        }

        if (!adminCheck.ok) {
          if (adminCheck.reason === 'bad_credentials') {
            rateLimiter.recordFailure(ipKey);
            rateLimiter.recordFailure(userKey);
            sendJson(res, 401, {
              code: 'INVALID_CREDENTIALS',
              error: 'Invalid credentials.',
            });
            return;
          }
          sendJson(res, 403, {
            code: 'FORBIDDEN',
            error: 'Only administrators may update global public settings.',
          });
          return;
        }

        rateLimiter.reset(ipKey);
        rateLimiter.reset(userKey);

        const nextConfig = extractPublicConfigFromPayload(
          {
            loginDemoModeEnabled: body.loginDemoModeEnabled,
            hasDemoModeOverride: body.hasDemoModeOverride,
            sessionTimeoutHours: body.sessionTimeoutHours,
            hasSessionTimeoutOverride: body.hasSessionTimeoutOverride,
            totpRequiredGlobally: body.totpRequiredGlobally,
            hasTotpRequiredOverride: body.hasTotpRequiredOverride,
            updatedAt:
              typeof body.updatedAt === 'number' &&
              Number.isFinite(body.updatedAt) &&
              body.updatedAt > 0
                ? body.updatedAt
                : Date.now(),
          },
          envDefaults
        );

        writeLocalPublicConfigFile(publicConfigFile, nextConfig);
        cachedBrokerConfig = nextConfig;
        cachedBrokerFetchedAt = Date.now();
        sendJson(res, 200, { ok: true, config: nextConfig });
        return;
      }

      sendJson(
        res,
        405,
        { code: 'METHOD_NOT_ALLOWED', error: 'Use GET or POST for /api/public-config.' },
        { Allow: 'GET, POST' }
      );
      return;
    }

    // =========================================================================
    // Two-Factor Authentication (TOTP RFC 6238) Endpoints
    // =========================================================================
    if (urlPath.startsWith('/api/auth/totp/')) {
      if (req.method !== 'POST') {
        sendJson(
          res,
          405,
          { code: 'METHOD_NOT_ALLOWED', error: 'Use POST for TOTP endpoints.' },
          { Allow: 'POST' }
        );
        return;
      }
      if (authMode === 'oidc' || authMode === 'keycloak') {
        sendJson(res, 501, {
          code: 'OIDC_MANAGED',
          error:
            'Two-factor authentication is managed by your configured OIDC / Keycloak Identity Provider.',
        });
        return;
      }

      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        sendJson(res, err?.code === 'PAYLOAD_TOO_LARGE' ? 413 : 400, {
          code: err?.code || 'INVALID_JSON',
          error: 'Request body must be valid JSON.',
        });
        return;
      }

      const ipKey = `ip:${getClientKey(req)}`;

      // Admin-only reset of another user's 2FA enrollment
      if (urlPath === '/api/auth/totp/admin-reset') {
        const adminUsername =
          typeof body?.adminUsername === 'string'
            ? body.adminUsername.trim()
            : '';
        const adminPassword =
          typeof body?.adminPassword === 'string' ? body.adminPassword : '';
        const targetUsername =
          typeof body?.targetUsername === 'string'
            ? body.targetUsername.trim()
            : '';
        if (
          !USERNAME_PATTERN.test(adminUsername) ||
          !adminPassword ||
          !USERNAME_PATTERN.test(targetUsername)
        ) {
          sendJson(res, 400, {
            code: 'INVALID_BODY',
            error: 'Valid admin credentials and targetUsername are required.',
          });
          return;
        }
        const adminUserKey = `user:${adminUsername.toLowerCase()}`;
        const ipLim = rateLimiter.isBlocked(ipKey);
        const userLim = rateLimiter.isBlocked(adminUserKey);
        if (ipLim.blocked || userLim.blocked) {
          const retryAfter = Math.max(
            ipLim.retryAfterSeconds,
            userLim.retryAfterSeconds
          );
          sendJson(
            res,
            429,
            {
              code: 'RATE_LIMITED',
              error: `Too many failed attempts. Try again in ${retryAfter} seconds.`,
            },
            { 'Retry-After': String(retryAfter) }
          );
          return;
        }
        const target = resolveMosquittoTcpTarget(env);
        let adminCheck;
        try {
          adminCheck = await verifyAdminCredentials({
            host: target.host,
            port: target.port,
            username: adminUsername,
            password: adminPassword,
          });
        } catch (err) {
          sendJson(res, 502, {
            code: err?.code || 'BROKER_ERROR',
            error:
              err instanceof Error
                ? err.message
                : 'Unable to contact Mosquitto broker.',
          });
          return;
        }
        if (!adminCheck.ok) {
          if (adminCheck.reason === 'bad_credentials') {
            rateLimiter.recordFailure(ipKey);
            rateLimiter.recordFailure(adminUserKey);
            sendJson(res, 401, {
              code: 'INVALID_CREDENTIALS',
              error: 'Invalid administrator credentials.',
            });
            return;
          }
          sendJson(res, 403, {
            code: 'FORBIDDEN',
            error: 'Only administrators may reset another user’s 2FA.',
          });
          return;
        }
        rateLimiter.reset(ipKey);
        rateLimiter.reset(adminUserKey);
        try {
          const result = await totpStore.clearRecord(targetUsername, {
            username: adminUsername,
            password: adminPassword,
          });
          pendingTotpSetups.delete(targetUsername.toLowerCase());
          lastAcceptedTotpStep.delete(targetUsername.toLowerCase());
          sendJson(res, 200, { ok: true, profile: result?.profile ?? null });
        } catch (err) {
          sendJson(res, err?.code === 'HELPER_NOT_CONFIGURED' ? 503 : 502, {
            code: err?.code || 'TOTP_RESET_FAILED',
            error:
              err instanceof Error
                ? err.message
                : 'Unable to reset user 2FA enrollment.',
          });
        }
        return;
      }

      // All user self-service TOTP routes require verified (username, password)
      const username =
        typeof body?.username === 'string' ? body.username.trim() : '';
      const password = typeof body?.password === 'string' ? body.password : '';
      if (!USERNAME_PATTERN.test(username) || !password) {
        sendJson(res, 400, {
          code: 'INVALID_CREDENTIALS_PAYLOAD',
          error: 'Valid username and password are required.',
        });
        return;
      }

      const lowerUser = username.toLowerCase();
      const userKey = `user:${lowerUser}`;
      const ipLim = rateLimiter.isBlocked(ipKey);
      const userLim = rateLimiter.isBlocked(userKey);
      if (ipLim.blocked || userLim.blocked) {
        const retryAfter = Math.max(
          ipLim.retryAfterSeconds,
          userLim.retryAfterSeconds
        );
        sendJson(
          res,
          429,
          {
            code: 'RATE_LIMITED',
            error: `Too many failed verification attempts. Try again in ${retryAfter} seconds.`,
          },
          { 'Retry-After': String(retryAfter) }
        );
        return;
      }

      const target = resolveMosquittoTcpTarget(env);
      let credCheck;
      try {
        credCheck = await verifyCredentials({
          host: target.host,
          port: target.port,
          username,
          password,
        });
      } catch (err) {
        sendJson(res, 502, {
          code: err?.code || 'BROKER_ERROR',
          error:
            err instanceof Error
              ? err.message
              : 'Unable to contact Mosquitto broker.',
        });
        return;
      }

      if (!credCheck.ok) {
        rateLimiter.recordFailure(ipKey);
        rateLimiter.recordFailure(userKey);
        sendJson(res, 401, {
          code: 'INVALID_CREDENTIALS',
          error: 'Invalid username or password.',
        });
        return;
      }

      const callerCreds = { username, password };

      if (urlPath === '/api/auth/totp/status') {
        rateLimiter.reset(ipKey);
        rateLimiter.reset(userKey);
        const pubCfg = await resolveCurrentPublicConfig();
        try {
          const record = await totpStore.readRecord(username, callerCreds);
          const totpEnabled = Boolean(record?.enabled);
          const totpRequiredGlobally = Boolean(pubCfg.totpRequiredGlobally);
          sendJson(res, 200, {
            ok: true,
            totpEnabled,
            totpEnrolledAt: record?.enrolledAt ?? null,
            remainingRecoveryCodes: Array.isArray(record?.recoveryCodes)
              ? record.recoveryCodes.length
              : 0,
            totpRequiredGlobally,
            requiresVerification: totpEnabled,
            requiresSetup: !totpEnabled && totpRequiredGlobally,
          });
        } catch (err) {
          sendJson(res, err?.code === 'HELPER_NOT_CONFIGURED' ? 503 : 502, {
            code: err?.code || 'TOTP_STATUS_FAILED',
            error:
              err instanceof Error
                ? err.message
                : 'Unable to check 2FA enrollment status.',
          });
        }
        return;
      }

      if (urlPath === '/api/auth/totp/setup') {
        rateLimiter.reset(ipKey);
        rateLimiter.reset(userKey);
        prunePendingTotpSetups();
        const secret = generateTotpSecret(20);
        pendingTotpSetups.set(lowerUser, {
          secret,
          expiresAt: Date.now() + PENDING_TOTP_TTL_MS,
        });
        const otpauthUri = buildOtpAuthUri({
          secret,
          username,
          issuer: totpIssuer,
        });
        sendJson(res, 200, {
          ok: true,
          secret,
          otpauthUri,
          issuer: totpIssuer,
          accountName: username,
        });
        return;
      }

      if (urlPath === '/api/auth/totp/enable') {
        prunePendingTotpSetups();
        const pending = pendingTotpSetups.get(lowerUser);
        if (!pending) {
          sendJson(res, 400, {
            code: 'SETUP_EXPIRED',
            error:
              '2FA setup session has expired. Please generate a new QR code and try again.',
          });
          return;
        }
        const code = typeof body?.code === 'string' ? body.code : '';
        const check = verifyTotpCode(pending.secret, code);
        if (!check.valid) {
          rateLimiter.recordFailure(ipKey);
          rateLimiter.recordFailure(userKey);
          sendJson(res, 400, {
            code: 'INVALID_TOTP_CODE',
            error:
              'Invalid 6-digit authenticator code. Verify your device clock and try again.',
          });
          return;
        }

        rateLimiter.reset(ipKey);
        rateLimiter.reset(userKey);
        const recoveryCodes = generateRecoveryCodes();
        const recoveryHashes = recoveryCodes.map((c) =>
          hashRecoveryCode(username, c)
        );
        const now = Date.now();
        const record = {
          username,
          secret: pending.secret,
          enabled: true,
          enrolledAt: now,
          recoveryCodes: recoveryHashes,
        };

        try {
          const saved = await totpStore.saveRecord(
            username,
            record,
            callerCreds
          );
          pendingTotpSetups.delete(lowerUser);
          if (check.matchedStep !== null) {
            lastAcceptedTotpStep.set(lowerUser, check.matchedStep);
          }
          sendJson(res, 200, {
            ok: true,
            recoveryCodes,
            totpEnrolledAt: now,
            profile: saved?.profile ?? null,
          });
        } catch (err) {
          sendJson(res, err?.code === 'HELPER_NOT_CONFIGURED' ? 503 : 502, {
            code: err?.code || 'TOTP_ENABLE_FAILED',
            error:
              err instanceof Error
                ? err.message
                : 'Unable to save 2FA enrollment.',
          });
        }
        return;
      }

      if (urlPath === '/api/auth/totp/verify') {
        const code = typeof body?.code === 'string' ? body.code : '';
        let record;
        try {
          record = await totpStore.readRecord(username, callerCreds);
        } catch (err) {
          sendJson(res, err?.code === 'HELPER_NOT_CONFIGURED' ? 503 : 502, {
            code: err?.code || 'TOTP_VERIFY_FAILED',
            error:
              err instanceof Error
                ? err.message
                : 'Unable to load 2FA enrollment.',
          });
          return;
        }

        if (!record || !record.enabled) {
          rateLimiter.reset(ipKey);
          rateLimiter.reset(userKey);
          sendJson(res, 200, {
            ok: true,
            totpEnabled: false,
            usedRecoveryCode: false,
            remainingRecoveryCodes: 0,
          });
          return;
        }

        const lastStep = lastAcceptedTotpStep.get(lowerUser) ?? -1;
        const totpCheck = verifyTotpCode(record.secret, code, {
          lastUsedStep: lastStep,
        });
        if (totpCheck.valid) {
          if (totpCheck.matchedStep !== null) {
            lastAcceptedTotpStep.set(lowerUser, totpCheck.matchedStep);
          }
          rateLimiter.reset(ipKey);
          rateLimiter.reset(userKey);
          sendJson(res, 200, {
            ok: true,
            totpEnabled: true,
            usedRecoveryCode: false,
            remainingRecoveryCodes: Array.isArray(record.recoveryCodes)
              ? record.recoveryCodes.length
              : 0,
          });
          return;
        }
        if (totpCheck.replayed) {
          sendJson(res, 401, {
            code: 'TOTP_REPLAYED',
            error:
              'This authenticator code was already used. Please wait for the next 30-second code.',
          });
          return;
        }

        // Fallback: check one-time recovery codes
        const recovery = consumeRecoveryCode(
          username,
          code,
          record.recoveryCodes
        );
        if (recovery.matched) {
          try {
            await totpStore.saveRecord(
              username,
              {
                ...record,
                recoveryCodes: recovery.remainingHashes,
              },
              callerCreds
            );
            rateLimiter.reset(ipKey);
            rateLimiter.reset(userKey);
            sendJson(res, 200, {
              ok: true,
              totpEnabled: true,
              usedRecoveryCode: true,
              remainingRecoveryCodes: recovery.remainingHashes.length,
            });
          } catch (err) {
            sendJson(res, 502, {
              code: err?.code || 'TOTP_RECOVERY_SAVE_FAILED',
              error:
                err instanceof Error
                  ? err.message
                  : 'Unable to update remaining recovery codes.',
            });
          }
          return;
        }

        rateLimiter.recordFailure(ipKey);
        rateLimiter.recordFailure(userKey);
        sendJson(res, 401, {
          code: 'INVALID_TOTP_CODE',
          error: 'Invalid authenticator code or recovery code.',
        });
        return;
      }

      if (urlPath === '/api/auth/totp/disable') {
        const pubCfg = await resolveCurrentPublicConfig();
        if (pubCfg.totpRequiredGlobally) {
          sendJson(res, 403, {
            code: 'TOTP_ENFORCED_GLOBALLY',
            error:
              'Two-factor authentication is enforced globally by an administrator and cannot be disabled.',
          });
          return;
        }

        const code = typeof body?.code === 'string' ? body.code : '';
        let record;
        try {
          record = await totpStore.readRecord(username, callerCreds);
        } catch (err) {
          sendJson(res, err?.code === 'HELPER_NOT_CONFIGURED' ? 503 : 502, {
            code: err?.code || 'TOTP_DISABLE_FAILED',
            error:
              err instanceof Error
                ? err.message
                : 'Unable to read current 2FA status.',
          });
          return;
        }

        if (record && record.enabled) {
          const check = verifyTotpCode(record.secret, code);
          const rec = check.valid
            ? { matched: false }
            : consumeRecoveryCode(username, code, record.recoveryCodes);
          if (!check.valid && !rec.matched) {
            rateLimiter.recordFailure(ipKey);
            rateLimiter.recordFailure(userKey);
            sendJson(res, 401, {
              code: 'INVALID_TOTP_CODE',
              error: 'Enter a valid 6-digit authenticator code (or recovery code) to disable 2FA.',
            });
            return;
          }
        }

        rateLimiter.reset(ipKey);
        rateLimiter.reset(userKey);
        try {
          const cleared = await totpStore.clearRecord(username, callerCreds);
          pendingTotpSetups.delete(lowerUser);
          lastAcceptedTotpStep.delete(lowerUser);
          sendJson(res, 200, { ok: true, profile: cleared?.profile ?? null });
        } catch (err) {
          sendJson(res, 502, {
            code: err?.code || 'TOTP_DISABLE_FAILED',
            error:
              err instanceof Error
                ? err.message
                : 'Unable to disable 2FA.',
          });
        }
        return;
      }

      if (urlPath === '/api/auth/totp/recovery-codes') {
        const code = typeof body?.code === 'string' ? body.code : '';
        let record;
        try {
          record = await totpStore.readRecord(username, callerCreds);
        } catch (err) {
          sendJson(res, err?.code === 'HELPER_NOT_CONFIGURED' ? 503 : 502, {
            code: err?.code || 'TOTP_RECOVERY_FAILED',
            error:
              err instanceof Error
                ? err.message
                : 'Unable to read current 2FA enrollment.',
          });
          return;
        }
        if (!record || !record.enabled) {
          sendJson(res, 400, {
            code: 'TOTP_NOT_ENABLED',
            error: 'Two-factor authentication is not enabled for this account.',
          });
          return;
        }
        const check = verifyTotpCode(record.secret, code);
        if (!check.valid) {
          rateLimiter.recordFailure(ipKey);
          rateLimiter.recordFailure(userKey);
          sendJson(res, 401, {
            code: 'INVALID_TOTP_CODE',
            error: 'Enter a valid 6-digit authenticator code to regenerate recovery codes.',
          });
          return;
        }
        rateLimiter.reset(ipKey);
        rateLimiter.reset(userKey);
        const recoveryCodes = generateRecoveryCodes();
        const recoveryHashes = recoveryCodes.map((c) =>
          hashRecoveryCode(username, c)
        );
        try {
          await totpStore.saveRecord(
            username,
            { ...record, recoveryCodes: recoveryHashes },
            callerCreds
          );
          sendJson(res, 200, { ok: true, recoveryCodes });
        } catch (err) {
          sendJson(res, 502, {
            code: err?.code || 'TOTP_RECOVERY_FAILED',
            error:
              err instanceof Error
                ? err.message
                : 'Unable to save new recovery codes.',
          });
        }
        return;
      }

      sendJson(res, 404, { code: 'NOT_FOUND', error: 'TOTP endpoint not found.' });
      return;
    }

    if (urlPath !== '/api/auth/change-password') {
      sendJson(res, 404, { code: 'NOT_FOUND', error: 'Endpoint not found.' });
      return;
    }

    if (req.method !== 'POST') {
      sendJson(
        res,
        405,
        { code: 'METHOD_NOT_ALLOWED', error: 'Use POST for password changes.' },
        { Allow: 'POST' }
      );
      return;
    }

    if (authMode === 'oidc' || authMode === 'keycloak') {
      sendJson(res, 501, {
        code: 'OIDC_MANAGED',
        error:
          'Password changes are managed by your configured OIDC / Keycloak Identity Provider.',
      });
      return;
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      if (err && err.code === 'PAYLOAD_TOO_LARGE') {
        sendJson(res, 413, {
          code: 'PAYLOAD_TOO_LARGE',
          error: 'Request body exceeds allowed size.',
        });
        return;
      }
      sendJson(res, 400, {
        code: 'INVALID_JSON',
        error: 'Request body must be valid JSON.',
      });
      return;
    }

    const validation = validatePasswordChangePayload(body);
    if (!validation.ok) {
      sendJson(res, validation.status, {
        code: validation.code,
        error: validation.error,
      });
      return;
    }

    const { username, currentPassword, newPassword } = validation;
    const ipKey = `ip:${getClientKey(req)}`;
    const userKey = `user:${username.toLowerCase()}`;

    const ipLimit = rateLimiter.isBlocked(ipKey);
    const userLimit = rateLimiter.isBlocked(userKey);
    if (ipLimit.blocked || userLimit.blocked) {
      const retryAfter = Math.max(
        ipLimit.retryAfterSeconds,
        userLimit.retryAfterSeconds
      );
      sendJson(
        res,
        429,
        {
          code: 'RATE_LIMITED',
          error: `Too many failed password attempts. Try again in ${retryAfter} seconds.`,
        },
        { 'Retry-After': String(retryAfter) }
      );
      return;
    }

    const target = resolveMosquittoTcpTarget(env);

    // Step 1: Verify the caller's existing username + currentPassword directly against Mosquitto
    let verification;
    try {
      verification = await verifyCredentials({
        host: target.host,
        port: target.port,
        username,
        password: currentPassword,
      });
    } catch (err) {
      sendJson(res, 502, {
        code: err?.code || 'BROKER_ERROR',
        error:
          err instanceof Error
            ? err.message
            : 'Unable to contact Mosquitto broker.',
      });
      return;
    }

    if (!verification.ok) {
      rateLimiter.recordFailure(ipKey);
      rateLimiter.recordFailure(userKey);
      sendJson(res, 401, {
        code: 'INVALID_CREDENTIALS',
        error: 'Current password is incorrect.',
      });
      return;
    }

    rateLimiter.reset(ipKey);
    rateLimiter.reset(userKey);

    // Step 2: Apply `setClientPassword` via Mosquitto Dynamic Security and clear `mustChangePassword`
    const { creds: adminCreds, mode: adminCredMode } =
      getEffectiveDynSecAdminCredentials();

    const runAdminUpdate = async (adminUser, adminPass) =>
      applyPasswordChange({
        host: target.host,
        port: target.port,
        adminUsername: adminUser,
        adminPassword: adminPass,
        topicPrefix,
        username,
        newPassword,
      });

    try {
      if (adminCreds) {
        try {
          const result = await runAdminUpdate(
            adminCreds.username,
            adminCreds.password
          );
          audiobookshelf.invalidateUserCache(username);
          sendJson(res, 200, { ok: true, profile: result.profile ?? null });
          return;
        } catch (adminErr) {
          // If an Admin rotated their own password earlier and the configured env secret
          // matches their username with a stale password, allow their verified dynsec-admin
          // credentials to perform the rotation directly.
          if (
            adminErr?.code === 'ADMIN_AUTH_FAILED' &&
            adminCreds.username.toLowerCase() === username.toLowerCase()
          ) {
            const selfResult = await runAdminUpdate(username, currentPassword);
            audiobookshelf.invalidateUserCache(username);
            sendJson(res, 200, {
              ok: true,
              profile: selfResult.profile ?? null,
            });
            return;
          }
          // If an auto-provisioned service credential became stale (e.g. rotated by another replica),
          // purge it so the next Admin connect re-provisions cleanly.
          if (
            adminErr?.code === 'ADMIN_AUTH_FAILED' &&
            adminCredMode === 'provisioned'
          ) {
            provisionedCreds = null;
            removeProvisionedHelperCredentials(provisionedCredFile);
          }
          throw adminErr;
        }
      }

      // No server-side DynSec admin secret configured:
      // still allow verified dynsec-admin users to change their own password directly,
      // while standard Users receive a clear 503 setup hint.
      try {
        const selfResult = await runAdminUpdate(username, currentPassword);
        audiobookshelf.invalidateUserCache(username);
        sendJson(res, 200, { ok: true, profile: selfResult.profile ?? null });
        return;
      } catch (selfErr) {
        if (selfErr?.code === 'DYNSEC_NOT_AUTHORIZED') {
          sendJson(res, 503, {
            code: 'HELPER_NOT_CONFIGURED',
            error:
              'Self-service password change is not yet initialized. Sign in once as an Admin (auto-provisions the internal helper), or configure HOMEPULSE_DYNSEC_ADMIN_PASSWORD / /run/secrets/mosquitto_dynsec_admin on the HomePulse container.',
          });
          return;
        }
        throw selfErr;
      }
    } catch (err) {
      const code = err?.code || 'PASSWORD_CHANGE_FAILED';
      const status =
        code === 'ADMIN_AUTH_FAILED'
          ? 503
          : code === 'DYNSEC_ERROR'
            ? 400
            : 502;
      sendJson(res, status, {
        code,
        error:
          err instanceof Error
            ? err.message
            : 'Unable to update password in Mosquitto Dynamic Security.',
      });
    }
  };
}

export function startAuthHelperServer(env = process.env) {
  const host = String(env.HOMEPULSE_AUTH_HELPER_HOST || DEFAULT_HELPER_HOST);
  const parsedPort = Number.parseInt(
    String(env.HOMEPULSE_AUTH_HELPER_PORT || DEFAULT_HELPER_PORT),
    10
  );
  const port =
    Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort <= 65535
      ? parsedPort
      : DEFAULT_HELPER_PORT;

  const handler = createAuthHelperHandler({ env });
  const server = http.createServer((req, res) => {
    void handler(req, res).catch(() => {
      if (!res.headersSent) {
        sendJson(res, 500, {
          code: 'INTERNAL_ERROR',
          error: 'Unexpected authentication helper error.',
        });
      }
    });
  });

  server.listen(port, host, () => {
    const target = resolveMosquittoTcpTarget(env);
    const hasSecret = Boolean(resolveDynSecAdminCredentials(env));
    process.stdout.write(
      `[homepulse-auth-helper] listening on ${host}:${port} -> mosquitto://${target.host}:${target.port} (dynsec-admin secret: ${hasSecret ? 'configured' : 'not configured'})\n`
    );
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  return server;
}

const isDirectEntry =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectEntry) {
  startAuthHelperServer();
}
