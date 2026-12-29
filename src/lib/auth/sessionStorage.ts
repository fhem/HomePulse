import {
  DEFAULT_SESSION_TIMEOUT_HOURS,
  normalizeSessionTimeoutHours,
} from '../../config/runtimeConfig';
import type { AuthSession } from '../../types/auth';
import { sanitizeUserProfile } from './dynsec';

export const AUTH_SESSION_STORAGE_KEY = 'homepulse:auth_session:v2';
export const LEGACY_AUTH_SESSION_STORAGE_KEY = 'homepulse:auth_session:v1';
export const LEGACY_MQTT_PWD_STORAGE_KEY = 'homepulse:mqtt_pwd_session';
export const DEMO_PASSWORDS_STORAGE_KEY = 'homepulse:demo_passwords:v1';
export const DEFAULT_DEMO_PASSWORD = 'demo';

const HOUR_MS = 60 * 60 * 1000;

interface StoredSessionEnvelope {
  version: 2;
  session: AuthSession;
  /**
   * Stored strictly inside the expiring sliding session envelope for live
   * `dynamic_security` sessions so mobile/tablet browsers can resume seamlessly
   * across background suspension within the configured inactivity window.
   * Purged immediately on logout, expiry, or broker auth rejection.
   */
  mqttCredential?: string;
}

export interface HydratedSessionResult {
  session: AuthSession | null;
  mqttCredential: string;
  expired: boolean;
}

export function computeSessionExpiry(
  nowMs: number,
  timeoutHours: number
): number {
  const hours = normalizeSessionTimeoutHours(
    timeoutHours,
    DEFAULT_SESSION_TIMEOUT_HOURS
  );
  return nowMs + hours * HOUR_MS;
}

export function isSessionExpired(
  session: Pick<AuthSession, 'expiresAt'> | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!session) return false;
  if (
    typeof session.expiresAt === 'number' &&
    Number.isFinite(session.expiresAt) &&
    session.expiresAt > 0
  ) {
    return nowMs > session.expiresAt;
  }
  return false;
}

export function formatSessionRemaining(
  expiresAt: number | undefined,
  nowMs = Date.now()
): string {
  if (
    typeof expiresAt !== 'number' ||
    !Number.isFinite(expiresAt) ||
    expiresAt <= 0
  ) {
    return 'Active';
  }
  const remainingMs = expiresAt - nowMs;
  if (remainingMs <= 0) return 'Expired';
  const totalMinutes = Math.floor(remainingMs / 60_000);
  if (totalMinutes < 1) return '< 1m';
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  return `${minutes}m`;
}

export function clearAllPersistedSessions(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(LEGACY_AUTH_SESSION_STORAGE_KEY);
      sessionStorage.removeItem(LEGACY_MQTT_PWD_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function readRawEnvelope(): {
  session: Partial<AuthSession> | null;
  mqttCredential: string;
  migratedFromLegacy: boolean;
} {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(AUTH_SESSION_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredSessionEnvelope>;
        if (parsed && typeof parsed === 'object' && parsed.session) {
          return {
            session: parsed.session,
            mqttCredential:
              typeof parsed.mqttCredential === 'string'
                ? parsed.mqttCredential
                : '',
            migratedFromLegacy: false,
          };
        }
      }
    }
  } catch {
    // Ignore parse errors
  }

  // Migrate legacy v1 sessionStorage session if present
  try {
    if (typeof sessionStorage !== 'undefined') {
      const legacyRaw = sessionStorage.getItem(LEGACY_AUTH_SESSION_STORAGE_KEY);
      if (legacyRaw) {
        const parsed = JSON.parse(legacyRaw) as Partial<AuthSession>;
        const legacyPwd =
          sessionStorage.getItem(LEGACY_MQTT_PWD_STORAGE_KEY) || '';
        return {
          session: parsed,
          mqttCredential: legacyPwd,
          migratedFromLegacy: true,
        };
      }
    }
  } catch {
    // Ignore parse errors
  }

  return { session: null, mqttCredential: '', migratedFromLegacy: false };
}

export function writePersistedSession(
  session: AuthSession | null,
  mqttCredential?: string
): void {
  if (!session) {
    clearAllPersistedSessions();
    return;
  }

  let effectiveCredential = mqttCredential;
  if (effectiveCredential === undefined) {
    // Preserve existing stored credential for live dynamic_security sessions
    const existing = readRawEnvelope();
    effectiveCredential = existing.mqttCredential;
  }

  const envelope: StoredSessionEnvelope = {
    version: 2,
    session,
  };
  if (
    !session.isDemo &&
    session.mode === 'dynamic_security' &&
    effectiveCredential
  ) {
    envelope.mqttCredential = effectiveCredential;
  }

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(AUTH_SESSION_STORAGE_KEY, JSON.stringify(envelope));
    }
  } catch {
    // Ignore quota / privacy mode errors
  }

  // Clean legacy keys once migrated to v2
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(LEGACY_AUTH_SESSION_STORAGE_KEY);
      sessionStorage.removeItem(LEGACY_MQTT_PWD_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Reads and validates the persisted sliding session on boot/access.
 * If the session has exceeded its sliding inactivity timeout (`nowMs > expiresAt`),
 * it is immediately purged and `{ session: null, mqttCredential: '', expired: true }`
 * is returned. Otherwise the sliding inactivity window is reset from `nowMs`.
 */
export function readPersistedSession(
  defaultTimeoutHours = DEFAULT_SESSION_TIMEOUT_HOURS,
  nowMs = Date.now()
): HydratedSessionResult {
  const { session: raw, mqttCredential, migratedFromLegacy } = readRawEnvelope();
  if (!raw || typeof raw !== 'object' || !raw.username || !raw.profile) {
    return { session: null, mqttCredential: '', expired: false };
  }

  const cleanProfile = sanitizeUserProfile(raw.profile);
  if (!cleanProfile) {
    clearAllPersistedSessions();
    return { session: null, mqttCredential: '', expired: false };
  }

  const timeoutHours = normalizeSessionTimeoutHours(
    raw.sessionTimeoutHours,
    defaultTimeoutHours
  );

  // Enforce existing expiration strictly before sliding the window forward
  if (
    typeof raw.expiresAt === 'number' &&
    Number.isFinite(raw.expiresAt) &&
    raw.expiresAt > 0 &&
    nowMs > raw.expiresAt
  ) {
    clearAllPersistedSessions();
    return { session: null, mqttCredential: '', expired: true };
  }

  const mode = raw.mode === 'oidc' ? 'oidc' : 'dynamic_security';
  const isDemo = Boolean(raw.isDemo);
  const nextExpiresAt = computeSessionExpiry(nowMs, timeoutHours);

  const hydrated: AuthSession = {
    mode,
    username: cleanProfile.username,
    displayName: cleanProfile.displayName,
    role: cleanProfile.role,
    isDemo,
    accessToken: typeof raw.accessToken === 'string' ? raw.accessToken : undefined,
    idToken: typeof raw.idToken === 'string' ? raw.idToken : undefined,
    lastAccessedAt: nowMs,
    expiresAt:
      mode === 'oidc' &&
      typeof raw.expiresAt === 'number' &&
      Number.isFinite(raw.expiresAt)
        ? Math.min(raw.expiresAt, nextExpiresAt)
        : nextExpiresAt,
    sessionTimeoutHours: timeoutHours,
    ...(raw.totpSetupRequired ? { totpSetupRequired: true } : {}),
    profile: cleanProfile,
  };

  // Persist refreshed sliding expiry right on access (and complete v1 -> v2 migration)
  if (migratedFromLegacy || hydrated.expiresAt !== raw.expiresAt) {
    writePersistedSession(hydrated, mqttCredential);
  }

  return {
    session: hydrated,
    mqttCredential:
      !isDemo && mode === 'dynamic_security' ? mqttCredential : '',
    expired: false,
  };
}

/**
 * Reads the stored live MQTT credential strictly when an unexpired sliding
 * `dynamic_security` session exists (never falls back to stale credentials).
 */
export function readPersistedMqttCredential(nowMs = Date.now()): string {
  const { session: raw, mqttCredential } = readRawEnvelope();
  if (!raw || raw.isDemo || raw.mode === 'oidc') return '';
  if (
    typeof raw.expiresAt === 'number' &&
    Number.isFinite(raw.expiresAt) &&
    raw.expiresAt > 0 &&
    nowMs > raw.expiresAt
  ) {
    return '';
  }
  return mqttCredential;
}

// =============================================================================
// Local Demo Mode Password Helpers (for interactive demo testing only)
// =============================================================================

function readDemoPasswords(): Record<string, string> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(DEMO_PASSWORDS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string') {
        out[k.toLowerCase()] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function getExpectedDemoPassword(username: string): string {
  const map = readDemoPasswords();
  return map[username.trim().toLowerCase()] ?? DEFAULT_DEMO_PASSWORD;
}

export function verifyDemoPassword(
  username: string,
  candidatePassword: string
): boolean {
  return candidatePassword === getExpectedDemoPassword(username);
}

export function setDemoPassword(username: string, newPassword: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const map = readDemoPasswords();
    map[username.trim().toLowerCase()] = newPassword;
    localStorage.setItem(DEMO_PASSWORDS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}
