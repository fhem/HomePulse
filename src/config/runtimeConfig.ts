import type { AuthMode, OidcRuntimeConfig } from '../types/auth';
import type {
  BlindScaleMode,
  MqttStateSetStyle,
  RuntimeConfig,
} from '../types/fhem';

const DEFAULT_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
export const DEFAULT_SESSION_TIMEOUT_HOURS = 168; // 7 days sliding inactivity timeout
export const MIN_SESSION_TIMEOUT_HOURS = 1;
export const MAX_SESSION_TIMEOUT_HOURS = 720; // 30 days

export function normalizeSessionTimeoutHours(
  input: unknown,
  fallback = DEFAULT_SESSION_TIMEOUT_HOURS
): number {
  const num =
    typeof input === 'number'
      ? input
      : typeof input === 'string' && input.trim()
        ? Number(input.trim())
        : Number.NaN;
  if (!Number.isFinite(num) || num <= 0) {
    return fallback;
  }
  return Math.min(
    MAX_SESSION_TIMEOUT_HOURS,
    Math.max(MIN_SESSION_TIMEOUT_HOURS, Math.round(num))
  );
}

export function normalizeNameList(input: unknown): string[] {
  const rawItems: string[] = Array.isArray(input)
    ? input.filter((v): v is string => typeof v === 'string')
    : typeof input === 'string'
      ? input.split(',')
      : [];

  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of rawItems) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }
  return result;
}

export function normalizeBlindScaleMode(input: unknown): BlindScaleMode {
  if (typeof input !== 'string') return 'auto';
  const normalized = input.trim().toLowerCase();
  if (normalized === '100_open' || normalized === 'open') return '100_open';
  if (normalized === '100_closed' || normalized === 'closed') return '100_closed';
  return 'auto';
}

export function formatVersionBadge(raw?: string): string {
  const clean = (raw || '').trim();
  if (!clean) return 'dev';
  if (/^\d/.test(clean)) return `v${clean}`;
  return clean;
}

export function isSafeHttpUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function formatDisplayUrl(raw?: string): string {
  const clean = (raw || '').trim();
  if (!clean) return '';
  return clean.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}

export function normalizeBooleanFlag(
  input: unknown,
  fallback: boolean
): boolean {
  if (typeof input === 'boolean') return input;
  if (typeof input === 'number') {
    if (input === 0) return false;
    if (input === 1) return true;
    return fallback;
  }
  if (typeof input === 'string') {
    const normalized = input.trim().toLowerCase();
    if (
      normalized === 'false' ||
      normalized === '0' ||
      normalized === 'no' ||
      normalized === 'off'
    ) {
      return false;
    }
    if (
      normalized === 'true' ||
      normalized === '1' ||
      normalized === 'yes' ||
      normalized === 'on'
    ) {
      return true;
    }
  }
  return fallback;
}

export function normalizeAuthMode(input: unknown): AuthMode {
  if (typeof input !== 'string') return 'dynamic_security';
  const normalized = input.trim().toLowerCase();
  if (normalized === 'oidc' || normalized === 'keycloak') return 'oidc';
  return 'dynamic_security';
}

export const DEFAULT_OIDC_CONFIG: OidcRuntimeConfig = {
  issuer: (import.meta.env.VITE_OIDC_ISSUER || '').trim(),
  clientId: (import.meta.env.VITE_OIDC_CLIENT_ID || 'homepulse').trim(),
  redirectUri: (import.meta.env.VITE_OIDC_REDIRECT_URI || '').trim(),
  scopes: (import.meta.env.VITE_OIDC_SCOPES || 'openid profile email').trim(),
  adminGroup: (import.meta.env.VITE_OIDC_ADMIN_GROUP || 'Admin').trim(),
  userGroup: (import.meta.env.VITE_OIDC_USER_GROUP || 'User').trim(),
  groupsClaim: (import.meta.env.VITE_OIDC_GROUPS_CLAIM || 'groups').trim(),
};

export const DEFAULT_RUNTIME_CONFIG: RuntimeConfig = {
  appVersion: (import.meta.env.VITE_APP_VERSION || '').trim() || 'dev',
  appMaintainer: (import.meta.env.VITE_APP_MAINTAINER || '').trim(),
  appContact: (import.meta.env.VITE_APP_CONTACT || '').trim(),
  appUrl: (import.meta.env.VITE_APP_URL || '').trim(),
  appSource: (import.meta.env.VITE_APP_SOURCE || '').trim(),
  fhemBaseUrl: import.meta.env.VITE_FHEM_BASE_URL || '/fhem',
  mqttWsPath: import.meta.env.VITE_MQTT_WS_PATH || '/ws',
  mqttTopicPrefix: import.meta.env.VITE_MQTT_TOPIC_PREFIX || 'fhem',
  mqttStateSetStyle:
    import.meta.env.VITE_MQTT_STATE_SET_STYLE === 'state' ? 'state' : 'bare',
  cacheTtlMs: Number(import.meta.env.VITE_CACHE_TTL_MS) || DEFAULT_CACHE_TTL_MS,
  mqttUsername: import.meta.env.VITE_MQTT_USERNAME || '',
  hiddenRooms: normalizeNameList(import.meta.env.VITE_HIDDEN_ROOMS),
  hiddenDevices: normalizeNameList(import.meta.env.VITE_HIDDEN_DEVICES),
  blindScaleDefault: normalizeBlindScaleMode(
    import.meta.env.VITE_BLIND_100_MODE
  ),
  loginDemoModeEnabled: normalizeBooleanFlag(
    import.meta.env.VITE_DEMO_MODE_ENABLED,
    true
  ),
  sessionTimeoutHours: normalizeSessionTimeoutHours(
    import.meta.env.VITE_SESSION_TIMEOUT_HOURS,
    DEFAULT_SESSION_TIMEOUT_HOURS
  ),
  totpRequiredGlobally: normalizeBooleanFlag(
    import.meta.env.VITE_TOTP_REQUIRED,
    false
  ),
  totpIssuer: (import.meta.env.VITE_TOTP_ISSUER || 'HomePulse').trim() || 'HomePulse',
  audiobookshelfEnabled: normalizeBooleanFlag(
    import.meta.env.VITE_ABS_ENABLED,
    false
  ),
  authMode: normalizeAuthMode(import.meta.env.VITE_AUTH_MODE),
  oidc: DEFAULT_OIDC_CONFIG,
};

let cachedBaseRuntimeConfig: RuntimeConfig | null = null;
let cachedRuntimeConfig: RuntimeConfig | null = null;

export interface PublicRuntimeConfig {
  loginDemoModeEnabled: boolean;
  hasDemoModeOverride: boolean;
  sessionTimeoutHours: number;
  hasSessionTimeoutOverride: boolean;
  totpRequiredGlobally: boolean;
  hasTotpRequiredOverride: boolean;
  audiobookshelfEnabled?: boolean;
  updatedAt: number;
}

export function resetRuntimeConfigCache(): void {
  cachedBaseRuntimeConfig = null;
  cachedRuntimeConfig = null;
}

function isValidStateSetStyle(value: unknown): value is MqttStateSetStyle {
  return value === 'bare' || value === 'state';
}

/**
 * Fetches strictly non-secret global login/session settings from the built-in
 * `/api/public-config` endpoint (backed by Mosquitto retained shared config and
 * Admin-authenticated server cache) so new/incognito browsers honor Admin
 * settings before signing in.
 */
export async function fetchPublicRuntimeConfig(): Promise<PublicRuntimeConfig | null> {
  try {
    const response = await fetch('/api/public-config', {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return null;

    const raw = (await response.json()) as Partial<PublicRuntimeConfig>;
    if (!raw || typeof raw !== 'object') return null;

    return {
      loginDemoModeEnabled: normalizeBooleanFlag(
        raw.loginDemoModeEnabled,
        DEFAULT_RUNTIME_CONFIG.loginDemoModeEnabled
      ),
      hasDemoModeOverride: Boolean(raw.hasDemoModeOverride),
      sessionTimeoutHours: normalizeSessionTimeoutHours(
        raw.sessionTimeoutHours,
        DEFAULT_RUNTIME_CONFIG.sessionTimeoutHours
      ),
      hasSessionTimeoutOverride: Boolean(raw.hasSessionTimeoutOverride),
      totpRequiredGlobally: normalizeBooleanFlag(
        raw.totpRequiredGlobally,
        DEFAULT_RUNTIME_CONFIG.totpRequiredGlobally
      ),
      hasTotpRequiredOverride: Boolean(raw.hasTotpRequiredOverride),
      audiobookshelfEnabled:
        raw.audiobookshelfEnabled !== undefined
          ? normalizeBooleanFlag(
              raw.audiobookshelfEnabled,
              DEFAULT_RUNTIME_CONFIG.audiobookshelfEnabled
            )
          : undefined,
      updatedAt:
        typeof raw.updatedAt === 'number' &&
        Number.isFinite(raw.updatedAt) &&
        raw.updatedAt >= 0
          ? Math.floor(raw.updatedAt)
          : 0,
    };
  } catch {
    return null;
  }
}

/**
 * Best-effort Admin-authenticated sync of global pre-login settings
 * (`loginDemoModeEnabled`, `sessionTimeoutHours`) to `/api/public-config` so
 * brand-new browsers immediately see Admin changes even before logging in.
 */
export async function syncPublicRuntimeConfig(params: {
  username: string;
  password: string;
  loginDemoModeEnabled: boolean;
  hasDemoModeOverride: boolean;
  sessionTimeoutHours: number;
  hasSessionTimeoutOverride: boolean;
  totpRequiredGlobally: boolean;
  hasTotpRequiredOverride: boolean;
  updatedAt: number;
}): Promise<boolean> {
  const cleanUser = params.username.trim();
  if (!cleanUser || !params.password) return false;
  try {
    const response = await fetch('/api/public-config', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      cache: 'no-store',
      body: JSON.stringify({
        username: cleanUser,
        password: params.password,
        loginDemoModeEnabled: params.loginDemoModeEnabled,
        hasDemoModeOverride: params.hasDemoModeOverride,
        sessionTimeoutHours: params.sessionTimeoutHours,
        hasSessionTimeoutOverride: params.hasSessionTimeoutOverride,
        totpRequiredGlobally: params.totpRequiredGlobally,
        hasTotpRequiredOverride: params.hasTotpRequiredOverride,
        updatedAt: params.updatedAt,
      }),
    });
    if (response.ok) {
      cachedRuntimeConfig = null;
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

let helperBootstrapInFlight: Promise<boolean> | null = null;

/**
 * Ensures the container-internal self-service password helper
 * (`/api/auth/change-password`) has server-side Mosquitto Dynamic Security
 * credentials. If a static secret (`HOMEPULSE_DYNSEC_ADMIN_PASSWORD` or mounted
 * secret file) is already configured, returns immediately without sending
 * credentials. Otherwise, uses the Admin's one-time verified credentials to
 * provision a dedicated least-privilege `hp-auth-helper` service client.
 */
export async function ensureAuthHelperBootstrapped(params: {
  username: string;
  password: string;
}): Promise<boolean> {
  const cleanUser = params.username.trim();
  if (!cleanUser || !params.password) return false;
  if (helperBootstrapInFlight) return helperBootstrapInFlight;

  const task = (async () => {
    try {
      const statusRes = await fetch('/api/auth/helper-status', {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!statusRes.ok) return false;
      const contentType = statusRes.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) return false;

      const status = (await statusRes.json()) as {
        configured?: boolean;
        mode?: string;
      };
      if (status.configured || status.mode === 'oidc') {
        return Boolean(status.configured);
      }

      const bootRes = await fetch('/api/auth/bootstrap-helper', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        cache: 'no-store',
        body: JSON.stringify({
          username: cleanUser,
          password: params.password,
        }),
      });
      return bootRes.ok;
    } catch {
      return false;
    } finally {
      helperBootstrapInFlight = null;
    }
  })();

  helperBootstrapInFlight = task;
  return task;
}

/**
 * Loads the immutable container defaults from `/config.json` without applying
 * runtime Admin overrides from `/api/public-config`. Used by Settings "Reset Default".
 */
export async function loadContainerBaseConfig(): Promise<RuntimeConfig> {
  if (cachedBaseRuntimeConfig) return cachedBaseRuntimeConfig;

  try {
    const response = await fetch('/config.json', {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) {
      cachedBaseRuntimeConfig = DEFAULT_RUNTIME_CONFIG;
      return cachedBaseRuntimeConfig;
    }

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      cachedBaseRuntimeConfig = DEFAULT_RUNTIME_CONFIG;
      return cachedBaseRuntimeConfig;
    }

    const raw = (await response.json()) as Partial<RuntimeConfig> & {
      demoModeEnabled?: unknown;
    };
    cachedBaseRuntimeConfig = {
      appVersion:
        typeof raw.appVersion === 'string' && raw.appVersion.trim()
          ? raw.appVersion.trim()
          : DEFAULT_RUNTIME_CONFIG.appVersion,
      appMaintainer:
        typeof raw.appMaintainer === 'string' && raw.appMaintainer.trim()
          ? raw.appMaintainer.trim()
          : DEFAULT_RUNTIME_CONFIG.appMaintainer,
      appContact:
        typeof raw.appContact === 'string' && raw.appContact.trim()
          ? raw.appContact.trim()
          : DEFAULT_RUNTIME_CONFIG.appContact,
      appUrl:
        typeof raw.appUrl === 'string' && raw.appUrl.trim()
          ? raw.appUrl.trim()
          : DEFAULT_RUNTIME_CONFIG.appUrl,
      appSource:
        typeof raw.appSource === 'string' && raw.appSource.trim()
          ? raw.appSource.trim()
          : DEFAULT_RUNTIME_CONFIG.appSource,
      fhemBaseUrl:
        typeof raw.fhemBaseUrl === 'string' && raw.fhemBaseUrl.trim()
          ? raw.fhemBaseUrl.trim()
          : DEFAULT_RUNTIME_CONFIG.fhemBaseUrl,
      mqttWsPath:
        typeof raw.mqttWsPath === 'string' && raw.mqttWsPath.trim()
          ? raw.mqttWsPath.trim()
          : DEFAULT_RUNTIME_CONFIG.mqttWsPath,
      mqttTopicPrefix:
        typeof raw.mqttTopicPrefix === 'string' && raw.mqttTopicPrefix.trim()
          ? raw.mqttTopicPrefix.trim().replace(/^\/+|\/+$/g, '')
          : DEFAULT_RUNTIME_CONFIG.mqttTopicPrefix,
      mqttStateSetStyle: isValidStateSetStyle(raw.mqttStateSetStyle)
        ? raw.mqttStateSetStyle
        : DEFAULT_RUNTIME_CONFIG.mqttStateSetStyle,
      cacheTtlMs:
        typeof raw.cacheTtlMs === 'number' && Number.isFinite(raw.cacheTtlMs) && raw.cacheTtlMs >= 10_000
          ? raw.cacheTtlMs
          : DEFAULT_RUNTIME_CONFIG.cacheTtlMs,
      mqttUsername:
        typeof raw.mqttUsername === 'string'
          ? raw.mqttUsername.trim()
          : DEFAULT_RUNTIME_CONFIG.mqttUsername,
      hiddenRooms:
        raw.hiddenRooms !== undefined
          ? normalizeNameList(raw.hiddenRooms)
          : DEFAULT_RUNTIME_CONFIG.hiddenRooms,
      hiddenDevices:
        raw.hiddenDevices !== undefined
          ? normalizeNameList(raw.hiddenDevices)
          : DEFAULT_RUNTIME_CONFIG.hiddenDevices,
      blindScaleDefault:
        raw.blindScaleDefault !== undefined
          ? normalizeBlindScaleMode(raw.blindScaleDefault)
          : DEFAULT_RUNTIME_CONFIG.blindScaleDefault,
      loginDemoModeEnabled:
        raw.loginDemoModeEnabled !== undefined
          ? normalizeBooleanFlag(
              raw.loginDemoModeEnabled,
              DEFAULT_RUNTIME_CONFIG.loginDemoModeEnabled
            )
          : raw.demoModeEnabled !== undefined
            ? normalizeBooleanFlag(
                raw.demoModeEnabled,
                DEFAULT_RUNTIME_CONFIG.loginDemoModeEnabled
              )
            : DEFAULT_RUNTIME_CONFIG.loginDemoModeEnabled,
      sessionTimeoutHours:
        raw.sessionTimeoutHours !== undefined
          ? normalizeSessionTimeoutHours(
              raw.sessionTimeoutHours,
              DEFAULT_RUNTIME_CONFIG.sessionTimeoutHours
            )
          : DEFAULT_RUNTIME_CONFIG.sessionTimeoutHours,
      totpRequiredGlobally:
        raw.totpRequiredGlobally !== undefined
          ? normalizeBooleanFlag(
              raw.totpRequiredGlobally,
              DEFAULT_RUNTIME_CONFIG.totpRequiredGlobally
            )
          : DEFAULT_RUNTIME_CONFIG.totpRequiredGlobally,
      totpIssuer:
        typeof raw.totpIssuer === 'string' && raw.totpIssuer.trim()
          ? raw.totpIssuer.trim()
          : DEFAULT_RUNTIME_CONFIG.totpIssuer,
      audiobookshelfEnabled:
        raw.audiobookshelfEnabled !== undefined
          ? normalizeBooleanFlag(
              raw.audiobookshelfEnabled,
              DEFAULT_RUNTIME_CONFIG.audiobookshelfEnabled
            )
          : DEFAULT_RUNTIME_CONFIG.audiobookshelfEnabled,
      authMode:
        raw.authMode !== undefined
          ? normalizeAuthMode(raw.authMode)
          : DEFAULT_RUNTIME_CONFIG.authMode,
      oidc: {
        issuer:
          typeof raw.oidc?.issuer === 'string' && raw.oidc.issuer.trim()
            ? raw.oidc.issuer.trim()
            : DEFAULT_OIDC_CONFIG.issuer,
        clientId:
          typeof raw.oidc?.clientId === 'string' && raw.oidc.clientId.trim()
            ? raw.oidc.clientId.trim()
            : DEFAULT_OIDC_CONFIG.clientId,
        redirectUri:
          typeof raw.oidc?.redirectUri === 'string' && raw.oidc.redirectUri.trim()
            ? raw.oidc.redirectUri.trim()
            : DEFAULT_OIDC_CONFIG.redirectUri,
        scopes:
          typeof raw.oidc?.scopes === 'string' && raw.oidc.scopes.trim()
            ? raw.oidc.scopes.trim()
            : DEFAULT_OIDC_CONFIG.scopes,
        adminGroup:
          typeof raw.oidc?.adminGroup === 'string' && raw.oidc.adminGroup.trim()
            ? raw.oidc.adminGroup.trim()
            : DEFAULT_OIDC_CONFIG.adminGroup,
        userGroup:
          typeof raw.oidc?.userGroup === 'string' && raw.oidc.userGroup.trim()
            ? raw.oidc.userGroup.trim()
            : DEFAULT_OIDC_CONFIG.userGroup,
        groupsClaim:
          typeof raw.oidc?.groupsClaim === 'string' && raw.oidc.groupsClaim.trim()
            ? raw.oidc.groupsClaim.trim()
            : DEFAULT_OIDC_CONFIG.groupsClaim,
      },
    };

    return cachedBaseRuntimeConfig;
  } catch {
    cachedBaseRuntimeConfig = DEFAULT_RUNTIME_CONFIG;
    return cachedBaseRuntimeConfig;
  }
}

/**
 * Loads runtime container configuration from `/config.json` and merges live
 * Admin-managed public overrides from `/api/public-config` (e.g. globally
 * disabling Login Screen Demo Mode before authentication).
 */
export async function loadRuntimeConfig(options?: {
  forceRefresh?: boolean;
}): Promise<RuntimeConfig> {
  if (cachedRuntimeConfig && !options?.forceRefresh) {
    return cachedRuntimeConfig;
  }

  const [baseConfig, publicConfig] = await Promise.all([
    loadContainerBaseConfig(),
    fetchPublicRuntimeConfig(),
  ]);

  if (!publicConfig) {
    cachedRuntimeConfig = baseConfig;
    return cachedRuntimeConfig;
  }

  cachedRuntimeConfig = {
    ...baseConfig,
    loginDemoModeEnabled: publicConfig.hasDemoModeOverride
      ? publicConfig.loginDemoModeEnabled
      : baseConfig.loginDemoModeEnabled,
    loginDemoModeOverride: publicConfig.hasDemoModeOverride,
    sessionTimeoutHours: publicConfig.hasSessionTimeoutOverride
      ? publicConfig.sessionTimeoutHours
      : baseConfig.sessionTimeoutHours,
    sessionTimeoutOverride: publicConfig.hasSessionTimeoutOverride,
    totpRequiredGlobally: publicConfig.hasTotpRequiredOverride
      ? publicConfig.totpRequiredGlobally
      : baseConfig.totpRequiredGlobally,
    totpRequiredOverride: publicConfig.hasTotpRequiredOverride,
    audiobookshelfEnabled:
      publicConfig.audiobookshelfEnabled !== undefined
        ? publicConfig.audiobookshelfEnabled
        : baseConfig.audiobookshelfEnabled,
    publicConfigUpdatedAt: publicConfig.updatedAt,
  };

  return cachedRuntimeConfig;
}

/**
 * Resolves a relative WebSocket path (e.g. "/ws") against the browser origin,
 * automatically choosing wss:// on HTTPS pages and ws:// on HTTP pages.
 */
export function resolveMqttWebSocketUrl(mqttWsPathOrUrl: string): string {
  const trimmed = mqttWsPathOrUrl.trim() || '/ws';
  if (/^wss?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (typeof window === 'undefined') {
    return `ws://localhost:8080${trimmed.startsWith('/') ? trimmed : `/${trimmed}`}`;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const normalizedPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return `${protocol}//${window.location.host}${normalizedPath}`;
}
