import { normalizeBooleanFlag } from '../../config/runtimeConfig';
import type {
  OidcRuntimeConfig,
  UserAccessProfile,
  UserRole,
} from '../../types/auth';

const OIDC_VERIFIER_KEY = 'homepulse:oidc:pkce_verifier';
const OIDC_STATE_KEY = 'homepulse:oidc:state';

export interface OidcDiscoveryDocument {
  authorization_endpoint: string;
  token_endpoint: string;
  end_session_endpoint?: string;
  userinfo_endpoint?: string;
}

export interface OidcTokenResponse {
  access_token: string;
  id_token?: string;
  expires_in?: number;
  token_type?: string;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function generateRandomBase64Url(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToBase64Url(bytes);
}

export async function computePkceChallenge(verifier: string): Promise<string> {
  if (
    typeof crypto === 'undefined' ||
    !crypto.subtle ||
    typeof crypto.subtle.digest !== 'function'
  ) {
    throw new Error(
      'Web Crypto API (HTTPS or localhost) is required for OIDC PKCE authentication.'
    );
  }
  const encoded = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return bytesToBase64Url(new Uint8Array(digest));
}

export function decodeJwtPayload(
  token: string
): Record<string, unknown> | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length < 2) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const decoded = atob(padded);
    const bytes = new Uint8Array(decoded.length);
    for (let i = 0; i < decoded.length; i++) {
      bytes[i] = decoded.charCodeAt(i);
    }
    const json = new TextDecoder('utf-8').decode(bytes);
    const parsed = JSON.parse(json) as unknown;
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function collectClaimStrings(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .filter((v): v is string => typeof v === 'string')
      .map((s) => s.trim().replace(/^\/+/, ''))
      .filter(Boolean);
  }
  if (typeof value === 'string') {
    return value
      .split(/[,\s]+/)
      .map((s) => s.trim().replace(/^\/+/, ''))
      .filter(Boolean);
  }
  return [];
}

/**
 * Resolves the HomePulse RBAC role (`Admin` vs `User`) from OIDC / Keycloak JWT
 * claims (`groups`, `realm_access.roles`, `resource_access.<client>.roles`, or
 * a configured custom `groupsClaim`).
 */
export function extractRoleFromOidcClaims(
  claims: Record<string, unknown>,
  config: Pick<OidcRuntimeConfig, 'adminGroup' | 'userGroup' | 'groupsClaim' | 'clientId'>
): UserRole {
  const candidates = new Set<string>();
  const claimName = config.groupsClaim?.trim() || 'groups';

  for (const s of collectClaimStrings(claims[claimName])) {
    candidates.add(s.toLowerCase());
  }
  for (const s of collectClaimStrings(claims.groups)) {
    candidates.add(s.toLowerCase());
  }
  for (const s of collectClaimStrings(claims.roles)) {
    candidates.add(s.toLowerCase());
  }

  // Keycloak standard `realm_access.roles`
  const realmAccess = claims.realm_access as Record<string, unknown> | undefined;
  if (realmAccess && typeof realmAccess === 'object') {
    for (const s of collectClaimStrings(realmAccess.roles)) {
      candidates.add(s.toLowerCase());
    }
  }

  // Keycloak client-scoped `resource_access.<clientId>.roles`
  const resourceAccess = claims.resource_access as
    | Record<string, Record<string, unknown>>
    | undefined;
  if (resourceAccess && typeof resourceAccess === 'object' && config.clientId) {
    const clientAccess = resourceAccess[config.clientId];
    if (clientAccess && typeof clientAccess === 'object') {
      for (const s of collectClaimStrings(clientAccess.roles)) {
        candidates.add(s.toLowerCase());
      }
    }
  }

  const adminTarget = (config.adminGroup || 'Admin').trim().replace(/^\/+/, '').toLowerCase();
  if (candidates.has(adminTarget) || candidates.has('admin') || candidates.has('homepulse-admin')) {
    return 'Admin';
  }
  return 'User';
}

/**
 * Builds a HomePulse `UserAccessProfile` from OIDC / Keycloak JWT claims,
 * optionally merging broker-stored profile overrides (roommate, rooms, devices).
 */
export function buildProfileFromOidcClaims(
  claims: Record<string, unknown>,
  config: OidcRuntimeConfig,
  fallbackProfile?: UserAccessProfile | null
): UserAccessProfile {
  const username =
    (typeof claims.preferred_username === 'string' && claims.preferred_username.trim()) ||
    (typeof claims.email === 'string' && claims.email.trim()) ||
    (typeof claims.sub === 'string' && claims.sub.trim()) ||
    'oidc-user';

  const displayName =
    (typeof claims.name === 'string' && claims.name.trim()) ||
    (typeof claims.given_name === 'string' && claims.given_name.trim()) ||
    username;

  const role = extractRoleFromOidcClaims(claims, config);

  const claimRoommate =
    typeof claims.homepulse_roommate === 'string'
      ? claims.homepulse_roommate.trim()
      : '';
  const claimRooms = collectClaimStrings(claims.homepulse_rooms);
  const claimDevices = collectClaimStrings(claims.homepulse_devices);
  const allowRoomList =
    role === 'User' &&
    (claims.homepulse_allow_room_list !== undefined
      ? normalizeBooleanFlag(claims.homepulse_allow_room_list, false)
      : Boolean(fallbackProfile?.allowRoomList));

  return {
    username,
    displayName,
    role,
    enabled: true,
    roommateDevice: claimRoommate || fallbackProfile?.roommateDevice || '',
    assignedRooms:
      claimRooms.length > 0 ? claimRooms : (fallbackProfile?.assignedRooms ?? []),
    assignedDevices:
      claimDevices.length > 0
        ? claimDevices
        : (fallbackProfile?.assignedDevices ?? []),
    allowRoomList,
    mustChangePassword: false,
    updatedAt: Date.now(),
  };
}

export async function discoverOidcEndpoints(
  issuer: string
): Promise<OidcDiscoveryDocument> {
  const cleanIssuer = issuer.trim().replace(/\/+$/, '');
  if (!cleanIssuer) {
    throw new Error('OIDC issuer URL is not configured (HOMEPULSE_OIDC_ISSUER).');
  }

  try {
    const res = await fetch(`${cleanIssuer}/.well-known/openid-configuration`, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const doc = (await res.json()) as Partial<OidcDiscoveryDocument>;
      if (doc.authorization_endpoint && doc.token_endpoint) {
        return {
          authorization_endpoint: doc.authorization_endpoint,
          token_endpoint: doc.token_endpoint,
          end_session_endpoint: doc.end_session_endpoint,
          userinfo_endpoint: doc.userinfo_endpoint,
        };
      }
    }
  } catch {
    // Fall back to standard Keycloak OIDC paths
  }

  return {
    authorization_endpoint: `${cleanIssuer}/protocol/openid-connect/auth`,
    token_endpoint: `${cleanIssuer}/protocol/openid-connect/token`,
    end_session_endpoint: `${cleanIssuer}/protocol/openid-connect/logout`,
    userinfo_endpoint: `${cleanIssuer}/protocol/openid-connect/userinfo`,
  };
}

export function resolveOidcRedirectUri(config: OidcRuntimeConfig): string {
  if (config.redirectUri && config.redirectUri.trim()) {
    return config.redirectUri.trim();
  }
  if (typeof window !== 'undefined') {
    return `${window.location.origin}/`;
  }
  return 'http://localhost:8080/';
}

export async function startOidcPkceRedirect(
  config: OidcRuntimeConfig
): Promise<void> {
  if (!config.issuer.trim() || !config.clientId.trim()) {
    throw new Error(
      'OIDC mode requires HOMEPULSE_OIDC_ISSUER and HOMEPULSE_OIDC_CLIENT_ID.'
    );
  }
  const endpoints = await discoverOidcEndpoints(config.issuer);
  const verifier = generateRandomBase64Url(48);
  const state = generateRandomBase64Url(24);
  const challenge = await computePkceChallenge(verifier);

  try {
    sessionStorage.setItem(OIDC_VERIFIER_KEY, verifier);
    sessionStorage.setItem(OIDC_STATE_KEY, state);
  } catch {
    // Ignore storage errors
  }

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: config.clientId.trim(),
    redirect_uri: resolveOidcRedirectUri(config),
    scope: config.scopes.trim() || 'openid profile email',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });

  window.location.assign(`${endpoints.authorization_endpoint}?${params.toString()}`);
}

export async function exchangeOidcAuthorizationCode(
  config: OidcRuntimeConfig,
  code: string,
  returnedState: string
): Promise<OidcTokenResponse> {
  const expectedState = sessionStorage.getItem(OIDC_STATE_KEY) || '';
  const verifier = sessionStorage.getItem(OIDC_VERIFIER_KEY) || '';
  sessionStorage.removeItem(OIDC_STATE_KEY);
  sessionStorage.removeItem(OIDC_VERIFIER_KEY);

  if (expectedState && returnedState !== expectedState) {
    throw new Error('OIDC state verification failed. Please sign in again.');
  }
  if (!verifier) {
    throw new Error('Missing PKCE verifier in session. Please sign in again.');
  }

  const endpoints = await discoverOidcEndpoints(config.issuer);
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: config.clientId.trim(),
    code,
    redirect_uri: resolveOidcRedirectUri(config),
    code_verifier: verifier,
  });

  const res = await fetch(endpoints.token_endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: body.toString(),
  });

  if (!res.ok) {
    throw new Error(`OIDC token exchange failed (${res.status} ${res.statusText}).`);
  }

  const data = (await res.json()) as Partial<OidcTokenResponse>;
  if (!data.access_token) {
    throw new Error('OIDC token response did not contain an access_token.');
  }
  return {
    access_token: data.access_token,
    id_token: data.id_token,
    expires_in: data.expires_in,
    token_type: data.token_type,
  };
}
