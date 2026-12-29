import { create } from 'zustand';
import { useAudiobookshelfStore } from './useAudiobookshelfStore';
import {
  DEFAULT_OIDC_CONFIG,
  DEFAULT_RUNTIME_CONFIG,
  DEFAULT_SESSION_TIMEOUT_HOURS,
  normalizeSessionTimeoutHours,
} from '../config/runtimeConfig';
import { getAuthProvider } from '../lib/auth/authProvider';
import {
  createDefaultDemoUsers,
  sanitizeUserProfile,
} from '../lib/auth/dynsec';
import {
  computeSessionExpiry,
  isSessionExpired,
  readPersistedSession,
  writePersistedSession,
} from '../lib/auth/sessionStorage';
import type {
  AuthMode,
  AuthSession,
  OidcRuntimeConfig,
  UpsertUserInput,
  UserAccessProfile,
  UserRole,
} from '../types/auth';
import type { RuntimeConfig } from '../types/fhem';

const DEMO_USERS_STORAGE_KEY = 'homepulse:demo_users:v1';

function readDemoUsers(): UserAccessProfile[] {
  try {
    if (typeof localStorage === 'undefined') return createDefaultDemoUsers();
    const raw = localStorage.getItem(DEMO_USERS_STORAGE_KEY);
    if (!raw) return createDefaultDemoUsers();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return createDefaultDemoUsers();
    const clean = parsed
      .map(sanitizeUserProfile)
      .filter((u): u is UserAccessProfile => u !== null);
    return clean.length > 0 ? clean : createDefaultDemoUsers();
  } catch {
    return createDefaultDemoUsers();
  }
}

function writeDemoUsers(users: readonly UserAccessProfile[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(DEMO_USERS_STORAGE_KEY, JSON.stringify(users));
  } catch {
    // Ignore quota errors
  }
}

export interface AuthState {
  authMode: AuthMode;
  oidcConfig: OidcRuntimeConfig;
  session: AuthSession | null;
  authStatus: 'unauthenticated' | 'authenticating' | 'authenticated' | 'error';
  authError: string | null;

  /** Directory of managed users (synced via Mosquitto retained topic or demo localStorage) */
  users: UserAccessProfile[];
  usersUpdatedAt: number;
  dynSecStatus: 'idle' | 'syncing' | 'synced' | 'error';
  dynSecMessage: string | null;

  applyRuntimeAuthConfig: (config: RuntimeConfig) => void;
  setAuthStatus: (
    status: AuthState['authStatus'],
    error?: string | null
  ) => void;
  setSession: (
    session: AuthSession | null,
    opts?: { mqttPassword?: string; sessionTimeoutHours?: number }
  ) => void;
  loginAsDemoUser: (
    username: string,
    sessionTimeoutHours?: number,
    opts?: { totpSetupRequired?: boolean }
  ) => AuthSession | null;
  establishLiveSession: (params: {
    username: string;
    role: UserRole;
    mode?: AuthMode;
    profileOverride?: UserAccessProfile | null;
    mqttPassword?: string;
    sessionTimeoutHours?: number;
    totpSetupRequired?: boolean;
  }) => AuthSession;
  /**
   * Resets the sliding inactivity timer on user access/activity.
   * Returns `false` and expires the session if the inactivity timeout already elapsed.
   */
  touchSession: (timeoutHours?: number, nowMs?: number) => boolean;
  /** Clears an expired or broker-rejected session with a user-facing notice */
  expireSession: (reason?: string) => void;
  /** Marks the signed-in user's password change complete and clears `mustChangePassword` */
  completeOwnPasswordChange: (opts?: {
    newPassword?: string;
    updatedProfile?: UserAccessProfile | null;
    isDemo?: boolean;
  }) => void;
  /** Updates the signed-in user's 2FA TOTP enrollment status and clears any pending setup gate */
  completeOwnTotpChange: (opts: {
    enabled: boolean;
    enrolledAt?: number;
    updatedProfile?: UserAccessProfile | null;
    isDemo?: boolean;
  }) => void;
  /** Clears a user's TOTP enrollment flag locally (e.g. after Admin Reset 2FA) */
  clearUserTotpLocally: (username: string, persistDemo?: boolean) => void;
  logout: () => void;

  /** Sync incoming retained user directory (Admin) or own profile (User) */
  applyRemoteUsers: (
    users: UserAccessProfile[],
    updatedAt: number,
    isDemo?: boolean
  ) => void;
  applyOwnUserProfile: (profile: UserAccessProfile) => void;
  upsertLocalUser: (input: UpsertUserInput, persistDemo?: boolean) => UserAccessProfile;
  removeLocalUser: (username: string, persistDemo?: boolean) => void;
  setDynSecStatus: (
    status: AuthState['dynSecStatus'],
    message?: string | null
  ) => void;
}

const initialHydrated = readPersistedSession(
  DEFAULT_RUNTIME_CONFIG.sessionTimeoutHours
);

export const useAuthStore = create<AuthState>()((set, get) => ({
  authMode: DEFAULT_RUNTIME_CONFIG.authMode,
  oidcConfig: DEFAULT_OIDC_CONFIG,
  session: initialHydrated.session,
  authStatus: initialHydrated.session ? 'authenticated' : 'unauthenticated',
  authError: initialHydrated.expired
    ? 'Your previous session expired due to inactivity. Please sign in again.'
    : null,

  users: readDemoUsers(),
  usersUpdatedAt: 0,
  dynSecStatus: 'idle',
  dynSecMessage: null,

  applyRuntimeAuthConfig: (config) => {
    set({
      authMode: config.authMode,
      oidcConfig: config.oidc,
    });
  },

  setAuthStatus: (authStatus, authError = null) => {
    set({ authStatus, authError });
  },

  setSession: (session, opts) => {
    if (!session) {
      writePersistedSession(null);
      set({
        session: null,
        authStatus: 'unauthenticated',
        authError: null,
      });
      return;
    }

    const now = Date.now();
    const timeoutHours = normalizeSessionTimeoutHours(
      opts?.sessionTimeoutHours ?? session.sessionTimeoutHours,
      DEFAULT_SESSION_TIMEOUT_HOURS
    );
    const slidingExpiresAt = computeSessionExpiry(now, timeoutHours);
    const normalized: AuthSession = {
      ...session,
      lastAccessedAt: now,
      sessionTimeoutHours: timeoutHours,
      expiresAt:
        session.mode === 'oidc' &&
        typeof session.expiresAt === 'number' &&
        Number.isFinite(session.expiresAt)
          ? Math.min(session.expiresAt, slidingExpiresAt)
          : slidingExpiresAt,
    };

    writePersistedSession(normalized, opts?.mqttPassword);
    set({
      session: normalized,
      authStatus: 'authenticated',
      authError: null,
    });
  },

  loginAsDemoUser: (username, sessionTimeoutHours, opts) => {
    const state = get();
    const clean = username.trim().toLowerCase();
    const matched = state.users.find(
      (u) => u.username.toLowerCase() === clean && u.enabled
    );
    if (!matched) {
      set({
        authStatus: 'error',
        authError: `Demo account "${username}" is unavailable or disabled.`,
      });
      return null;
    }

    const provider = getAuthProvider(state.authMode);
    const baseSession = provider.buildCredentialsSession({
      username: matched.username,
      role: matched.role,
      isDemo: true,
      existingProfile: matched,
      sessionTimeoutHours:
        sessionTimeoutHours ?? DEFAULT_RUNTIME_CONFIG.sessionTimeoutHours,
    });
    const session: AuthSession = opts?.totpSetupRequired
      ? { ...baseSession, totpSetupRequired: true }
      : baseSession;
    writePersistedSession(session, '');
    set({
      session,
      authStatus: 'authenticated',
      authError: null,
    });
    return session;
  },

  establishLiveSession: ({
    username,
    role,
    mode,
    profileOverride,
    mqttPassword,
    sessionTimeoutHours,
    totpSetupRequired,
  }) => {
    const state = get();
    const effectiveMode = mode ?? state.authMode;
    const matched =
      profileOverride ??
      state.users.find(
        (u) => u.username.toLowerCase() === username.trim().toLowerCase()
      ) ??
      null;
    const provider = getAuthProvider(effectiveMode);
    const baseSession = provider.buildCredentialsSession({
      username,
      role,
      isDemo: false,
      existingProfile: matched,
      sessionTimeoutHours:
        sessionTimeoutHours ?? DEFAULT_RUNTIME_CONFIG.sessionTimeoutHours,
    });
    const session: AuthSession = totpSetupRequired
      ? { ...baseSession, totpSetupRequired: true }
      : baseSession;
    writePersistedSession(session, mqttPassword);
    set({
      session,
      authStatus: 'authenticated',
      authError: null,
    });
    return session;
  },

  touchSession: (timeoutHours, nowMs = Date.now()) => {
    const current = get().session;
    if (!current) return false;

    if (isSessionExpired(current, nowMs)) {
      writePersistedSession(null);
      set({
        session: null,
        authStatus: 'unauthenticated',
        authError: 'Session expired due to inactivity. Please sign in again.',
        dynSecStatus: 'idle',
        dynSecMessage: null,
      });
      return false;
    }

    const effectiveHours = normalizeSessionTimeoutHours(
      timeoutHours ?? current.sessionTimeoutHours,
      DEFAULT_SESSION_TIMEOUT_HOURS
    );
    const slidingExpiresAt = computeSessionExpiry(nowMs, effectiveHours);
    const nextExpiresAt =
      current.mode === 'oidc' &&
      !current.isDemo &&
      typeof current.expiresAt === 'number' &&
      Number.isFinite(current.expiresAt)
        ? Math.min(current.expiresAt, slidingExpiresAt)
        : slidingExpiresAt;

    const refreshed: AuthSession = {
      ...current,
      lastAccessedAt: nowMs,
      expiresAt: nextExpiresAt,
      sessionTimeoutHours: effectiveHours,
    };

    writePersistedSession(refreshed);
    set({ session: refreshed });
    return true;
  },

  expireSession: (
    reason = 'Session expired due to inactivity. Please sign in again.'
  ) => {
    writePersistedSession(null);
    useAudiobookshelfStore.getState().clearAllSessions();
    set({
      session: null,
      authStatus: 'unauthenticated',
      authError: reason,
      dynSecStatus: 'idle',
      dynSecMessage: null,
    });
  },

  completeOwnPasswordChange: (opts) => {
    set((state) => {
      if (!state.session) return state;
      const now = Date.now();
      const targetLower = state.session.username.toLowerCase();
      const isDemo = Boolean(opts?.isDemo ?? state.session.isDemo);

      const baseProfile = opts?.updatedProfile ?? state.session.profile;
      const nextProfile: UserAccessProfile = {
        ...baseProfile,
        role:
          state.session.mode === 'dynamic_security' && !state.session.isDemo
            ? state.session.role
            : baseProfile.role,
        mustChangePassword: false,
        passwordChangedAt: now,
        updatedAt: now,
      };

      const nextSession: AuthSession = {
        ...state.session,
        displayName: nextProfile.displayName,
        role: nextProfile.role,
        lastAccessedAt: now,
        expiresAt: computeSessionExpiry(
          now,
          state.session.sessionTimeoutHours ?? DEFAULT_SESSION_TIMEOUT_HOURS
        ),
        profile: nextProfile,
      };

      const hasInUsers = state.users.some(
        (u) => u.username.toLowerCase() === targetLower
      );
      const nextUsers = hasInUsers
        ? state.users.map((u) =>
            u.username.toLowerCase() === targetLower
              ? {
                  ...u,
                  mustChangePassword: false,
                  passwordChangedAt: now,
                  updatedAt: now,
                }
              : u
          )
        : state.users;

      if (isDemo && hasInUsers) {
        writeDemoUsers(nextUsers);
      }

      writePersistedSession(
        nextSession,
        opts?.newPassword !== undefined ? opts.newPassword : undefined
      );

      return {
        session: nextSession,
        users: nextUsers,
        usersUpdatedAt: hasInUsers
          ? Math.max(now, state.usersUpdatedAt + 1)
          : state.usersUpdatedAt,
      };
    });
  },

  completeOwnTotpChange: ({ enabled, enrolledAt, updatedProfile, isDemo }) => {
    set((state) => {
      if (!state.session) return state;
      const now = Date.now();
      const targetLower = state.session.username.toLowerCase();
      const demoFlag = Boolean(isDemo ?? state.session.isDemo);

      const baseProfile = updatedProfile ?? state.session.profile;
      const nextProfile: UserAccessProfile = {
        ...baseProfile,
        role:
          state.session.mode === 'dynamic_security' && !state.session.isDemo
            ? state.session.role
            : baseProfile.role,
        totpEnabled: enabled,
        ...(enabled
          ? { totpEnrolledAt: enrolledAt ?? baseProfile.totpEnrolledAt ?? now }
          : { totpEnrolledAt: undefined }),
        updatedAt: now,
      };
      if (!enabled) {
        delete nextProfile.totpEnrolledAt;
      }

      const nextSession: AuthSession = {
        ...state.session,
        displayName: nextProfile.displayName,
        role: nextProfile.role,
        totpSetupRequired: enabled ? false : state.session.totpSetupRequired,
        lastAccessedAt: now,
        expiresAt: computeSessionExpiry(
          now,
          state.session.sessionTimeoutHours ?? DEFAULT_SESSION_TIMEOUT_HOURS
        ),
        profile: nextProfile,
      };

      const hasInUsers = state.users.some(
        (u) => u.username.toLowerCase() === targetLower
      );
      const nextUsers = hasInUsers
        ? state.users.map((u) => {
            if (u.username.toLowerCase() !== targetLower) return u;
            const patched: UserAccessProfile = {
              ...u,
              totpEnabled: enabled,
              updatedAt: now,
            };
            if (enabled) {
              patched.totpEnrolledAt = enrolledAt ?? u.totpEnrolledAt ?? now;
            } else {
              delete patched.totpEnrolledAt;
            }
            return patched;
          })
        : state.users;

      if (demoFlag && hasInUsers) {
        writeDemoUsers(nextUsers);
      }

      writePersistedSession(nextSession);

      return {
        session: nextSession,
        users: nextUsers,
        usersUpdatedAt: hasInUsers
          ? Math.max(now, state.usersUpdatedAt + 1)
          : state.usersUpdatedAt,
      };
    });
  },

  clearUserTotpLocally: (username, persistDemo = false) => {
    const targetLower = username.trim().toLowerCase();
    const now = Date.now();
    set((state) => {
      const nextUsers = state.users.map((u) => {
        if (u.username.toLowerCase() !== targetLower) return u;
        const patched: UserAccessProfile = {
          ...u,
          totpEnabled: false,
          updatedAt: now,
        };
        delete patched.totpEnrolledAt;
        return patched;
      });
      if (persistDemo) writeDemoUsers(nextUsers);

      let nextSession = state.session;
      if (nextSession && nextSession.username.toLowerCase() === targetLower) {
        const nextProfile: UserAccessProfile = {
          ...nextSession.profile,
          totpEnabled: false,
          updatedAt: now,
        };
        delete nextProfile.totpEnrolledAt;
        nextSession = { ...nextSession, profile: nextProfile };
        writePersistedSession(nextSession);
      }

      return {
        users: nextUsers,
        usersUpdatedAt: Math.max(now, state.usersUpdatedAt + 1),
        session: nextSession,
      };
    });
  },

  logout: () => {
    writePersistedSession(null);
    useAudiobookshelfStore.getState().clearAllSessions();
    set({
      session: null,
      authStatus: 'unauthenticated',
      authError: null,
      dynSecStatus: 'idle',
      dynSecMessage: null,
    });
  },

  applyRemoteUsers: (users, updatedAt, isDemo = false) => {
    set((state) => {
      if (!isDemo && updatedAt > 0 && updatedAt <= state.usersUpdatedAt) {
        return state;
      }
      if (isDemo) writeDemoUsers(users);
      let nextSession = state.session;
      if (nextSession) {
        const refreshed = users.find(
          (u) => u.username.toLowerCase() === nextSession!.username.toLowerCase()
        );
        if (refreshed) {
          nextSession = {
            ...nextSession,
            displayName: refreshed.displayName,
            role:
              nextSession.mode === 'dynamic_security' && !nextSession.isDemo
                ? nextSession.role
                : refreshed.role,
            profile: {
              ...refreshed,
              role:
                nextSession.mode === 'dynamic_security' && !nextSession.isDemo
                  ? nextSession.role
                  : refreshed.role,
            },
          };
          writePersistedSession(nextSession);
        }
      }
      return {
        users,
        usersUpdatedAt: Math.max(updatedAt, state.usersUpdatedAt),
        session: nextSession,
      };
    });
  },

  applyOwnUserProfile: (profile) => {
    set((state) => {
      if (!state.session) return state;
      if (
        state.session.username.toLowerCase() !== profile.username.toLowerCase()
      ) {
        return state;
      }
      const effectiveRole =
        state.session.mode === 'dynamic_security' && !state.session.isDemo
          ? state.session.role
          : profile.role;
      const nextProfile: UserAccessProfile = {
        ...profile,
        role: effectiveRole,
      };
      const nextSession: AuthSession = {
        ...state.session,
        displayName: nextProfile.displayName,
        role: effectiveRole,
        profile: nextProfile,
      };
      writePersistedSession(nextSession);
      return { session: nextSession };
    });
  },

  upsertLocalUser: (input, persistDemo = false) => {
    const targetLower = input.username.trim().toLowerCase();
    const existing = get().users.find(
      (u) => u.username.toLowerCase() === targetLower
    );
    const mustChangePassword =
      input.mustChangePassword !== undefined
        ? Boolean(input.mustChangePassword)
        : existing?.mustChangePassword ?? false;

    const cleanProfile: UserAccessProfile = {
      username: input.username.trim(),
      displayName: input.displayName.trim() || input.username.trim(),
      role: input.role,
      enabled: input.enabled,
      roommateDevice: input.role === 'User' ? input.roommateDevice.trim() : '',
      assignedRooms:
        input.role === 'User'
          ? input.assignedRooms.map((r) => r.trim()).filter(Boolean)
          : [],
      assignedDevices:
        input.role === 'User'
          ? input.assignedDevices.map((d) => d.trim()).filter(Boolean)
          : [],
      allowRoomList: input.role === 'User' && Boolean(input.allowRoomList),
      mustChangePassword,
      ...(existing?.passwordChangedAt !== undefined
        ? { passwordChangedAt: existing.passwordChangedAt }
        : {}),
      ...(existing?.totpEnabled ? { totpEnabled: true } : { totpEnabled: false }),
      ...(existing?.totpEnabled && existing.totpEnrolledAt !== undefined
        ? { totpEnrolledAt: existing.totpEnrolledAt }
        : {}),
      updatedAt: Date.now(),
    };

    set((state) => {
      const target = cleanProfile.username.toLowerCase();
      const exists = state.users.some((u) => u.username.toLowerCase() === target);
      const nextUsers = exists
        ? state.users.map((u) =>
            u.username.toLowerCase() === target ? cleanProfile : u
          )
        : [...state.users, cleanProfile];
      if (persistDemo) writeDemoUsers(nextUsers);

      let nextSession = state.session;
      if (
        nextSession &&
        nextSession.username.toLowerCase() === target
      ) {
        nextSession = {
          ...nextSession,
          displayName: cleanProfile.displayName,
          role: cleanProfile.role,
          profile: cleanProfile,
        };
        writePersistedSession(nextSession);
      }

      return {
        users: nextUsers,
        usersUpdatedAt: Math.max(Date.now(), state.usersUpdatedAt + 1),
        session: nextSession,
      };
    });

    return cleanProfile;
  },

  removeLocalUser: (username, persistDemo = false) => {
    const target = username.trim().toLowerCase();
    set((state) => {
      const nextUsers = state.users.filter(
        (u) => u.username.toLowerCase() !== target
      );
      if (persistDemo) writeDemoUsers(nextUsers);
      return {
        users: nextUsers,
        usersUpdatedAt: Math.max(Date.now(), state.usersUpdatedAt + 1),
      };
    });
  },

  setDynSecStatus: (dynSecStatus, dynSecMessage = null) => {
    set({ dynSecStatus, dynSecMessage });
  },
}));
