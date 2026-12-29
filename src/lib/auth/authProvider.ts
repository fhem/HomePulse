import {
  DEFAULT_SESSION_TIMEOUT_HOURS,
  normalizeSessionTimeoutHours,
} from '../../config/runtimeConfig';
import type {
  AuthMode,
  AuthProviderCapabilities,
  AuthSession,
  OidcRuntimeConfig,
  UserAccessProfile,
  UserRole,
} from '../../types/auth';
import {
  buildProfileFromOidcClaims,
  decodeJwtPayload,
  discoverOidcEndpoints,
  exchangeOidcAuthorizationCode,
  resolveOidcRedirectUri,
  startOidcPkceRedirect,
} from './oidc';

/**
 * Unified pluggable authentication provider interface implemented by:
 *   1. `DynamicSecurityAuthProvider` (default — Eclipse Mosquitto Dynamic Security)
 *   2. `OidcAuthProvider` (optional — Keycloak / OIDC PKCE + JWT)
 */
export interface HomePulseAuthProvider {
  readonly mode: AuthMode;
  readonly capabilities: AuthProviderCapabilities;
  startSsoLogin?: (oidc: OidcRuntimeConfig) => Promise<void>;
  handleSsoCallback?: (
    oidc: OidcRuntimeConfig,
    code: string,
    state: string,
    existingProfiles: readonly UserAccessProfile[]
  ) => Promise<AuthSession>;
  buildCredentialsSession: (params: {
    username: string;
    role: UserRole;
    isDemo: boolean;
    existingProfile?: UserAccessProfile | null;
    sessionTimeoutHours?: number;
  }) => AuthSession;
  endSession?: (
    oidc: OidcRuntimeConfig,
    session: AuthSession | null
  ) => Promise<void>;
}

export const DYNAMIC_SECURITY_PROVIDER: HomePulseAuthProvider = {
  mode: 'dynamic_security',
  capabilities: {
    mode: 'dynamic_security',
    supportsPasswordLogin: true,
    supportsSsoRedirect: false,
    supportsRuntimeAclSync: true,
    supportsPasswordChange: true,
  },
  buildCredentialsSession({
    username,
    role,
    isDemo,
    existingProfile,
    sessionTimeoutHours,
  }) {
    const now = Date.now();
    const timeoutHours = normalizeSessionTimeoutHours(
      sessionTimeoutHours,
      DEFAULT_SESSION_TIMEOUT_HOURS
    );
    const cleanUser = username.trim();
    const profile: UserAccessProfile = existingProfile
      ? { ...existingProfile, role }
      : {
          username: cleanUser,
          displayName: cleanUser,
          role,
          enabled: true,
          roommateDevice: '',
          assignedRooms: [],
          assignedDevices: [],
          allowRoomList: false,
          mustChangePassword: false,
          updatedAt: now,
        };
    return {
      mode: 'dynamic_security',
      username: profile.username,
      displayName: profile.displayName,
      role: profile.role,
      isDemo,
      lastAccessedAt: now,
      expiresAt: now + timeoutHours * 3_600_000,
      sessionTimeoutHours: timeoutHours,
      profile,
    };
  },
};

export const OIDC_AUTH_PROVIDER: HomePulseAuthProvider = {
  mode: 'oidc',
  capabilities: {
    mode: 'oidc',
    supportsPasswordLogin: false,
    supportsSsoRedirect: true,
    supportsRuntimeAclSync: false,
    supportsPasswordChange: false,
  },
  async startSsoLogin(oidc) {
    await startOidcPkceRedirect(oidc);
  },
  async handleSsoCallback(oidc, code, state, existingProfiles) {
    const tokenRes = await exchangeOidcAuthorizationCode(oidc, code, state);
    const idClaims = tokenRes.id_token
      ? decodeJwtPayload(tokenRes.id_token)
      : null;
    const accessClaims = decodeJwtPayload(tokenRes.access_token);
    const mergedClaims: Record<string, unknown> = {
      ...(accessClaims ?? {}),
      ...(idClaims ?? {}),
    };

    const candidateUsername =
      (typeof mergedClaims.preferred_username === 'string' &&
        mergedClaims.preferred_username.trim()) ||
      (typeof mergedClaims.email === 'string' && mergedClaims.email.trim()) ||
      (typeof mergedClaims.sub === 'string' && mergedClaims.sub.trim()) ||
      '';
    const existing = existingProfiles.find(
      (p) => p.username.toLowerCase() === candidateUsername.toLowerCase()
    );
    const profile = buildProfileFromOidcClaims(mergedClaims, oidc, existing);

    const now = Date.now();
    const slidingExpiresAt =
      now + DEFAULT_SESSION_TIMEOUT_HOURS * 3_600_000;
    const tokenExpiresAt = tokenRes.expires_in
      ? now + tokenRes.expires_in * 1000
      : undefined;

    return {
      mode: 'oidc',
      username: profile.username,
      displayName: profile.displayName,
      role: profile.role,
      isDemo: false,
      accessToken: tokenRes.access_token,
      idToken: tokenRes.id_token,
      lastAccessedAt: now,
      expiresAt:
        tokenExpiresAt !== undefined
          ? Math.min(tokenExpiresAt, slidingExpiresAt)
          : slidingExpiresAt,
      sessionTimeoutHours: DEFAULT_SESSION_TIMEOUT_HOURS,
      profile,
    };
  },
  buildCredentialsSession({
    username,
    role,
    isDemo,
    existingProfile,
    sessionTimeoutHours,
  }) {
    return {
      ...DYNAMIC_SECURITY_PROVIDER.buildCredentialsSession({
        username,
        role,
        isDemo,
        existingProfile,
        sessionTimeoutHours,
      }),
      mode: 'oidc',
    };
  },
  async endSession(oidc, session) {
    if (!oidc.issuer.trim() || !session || session.isDemo) return;
    try {
      const endpoints = await discoverOidcEndpoints(oidc.issuer);
      if (endpoints.end_session_endpoint) {
        const params = new URLSearchParams({
          post_logout_redirect_uri: resolveOidcRedirectUri(oidc),
        });
        if (session.idToken) {
          params.set('id_token_hint', session.idToken);
        }
        window.location.assign(
          `${endpoints.end_session_endpoint}?${params.toString()}`
        );
      }
    } catch {
      // Local logout already cleared tokens
    }
  },
};

export function getAuthProvider(mode: AuthMode): HomePulseAuthProvider {
  return mode === 'oidc' ? OIDC_AUTH_PROVIDER : DYNAMIC_SECURITY_PROVIDER;
}
