export type AuthMode = 'dynamic_security' | 'oidc';

export type UserRole = 'Admin' | 'User';

export interface OidcRuntimeConfig {
  issuer: string;
  clientId: string;
  redirectUri: string;
  scopes: string;
  adminGroup: string;
  userGroup: string;
  groupsClaim: string;
}

export interface UserAccessProfile {
  username: string;
  displayName: string;
  role: UserRole;
  enabled: boolean;
  /** Assigned FHEM ROOMMATE / RESIDENTS / GUEST device name (for User dashboard) */
  roommateDevice: string;
  /** FHEM room names explicitly assigned to this user */
  assignedRooms: string[];
  /** Individual FHEM device names additionally assigned to this user */
  assignedDevices: string[];
  /** Allow standard User to access a room navigation list of their assigned rooms */
  allowRoomList: boolean;
  /** Require the user to change their password on their next login */
  mustChangePassword: boolean;
  /** Epoch timestamp (ms) of the user's most recent self-service password change */
  passwordChangedAt?: number;
  /** Whether TOTP two-factor authentication is currently active for this account */
  totpEnabled?: boolean;
  /** Epoch timestamp (ms) when TOTP 2FA was enrolled */
  totpEnrolledAt?: number;
  updatedAt: number;
}

export interface UpsertUserInput {
  username: string;
  displayName: string;
  password?: string;
  role: UserRole;
  enabled: boolean;
  roommateDevice: string;
  assignedRooms: string[];
  assignedDevices: string[];
  allowRoomList?: boolean;
  mustChangePassword?: boolean;
}

export interface AuthSession {
  mode: AuthMode;
  username: string;
  displayName: string;
  role: UserRole;
  isDemo: boolean;
  accessToken?: string;
  idToken?: string;
  /** Epoch timestamp (ms) of the most recent user access/activity */
  lastAccessedAt: number;
  /** Sliding inactivity expiration timestamp (ms) */
  expiresAt?: number;
  /** Sliding inactivity timeout window (hours) applied to this session */
  sessionTimeoutHours?: number;
  /** True when global 2FA was active at login and user must enroll TOTP before accessing dashboard */
  totpSetupRequired?: boolean;
  profile: UserAccessProfile;
}

export interface DynSecAclRule {
  acltype:
    | 'publishClientSend'
    | 'publishClientReceive'
    | 'subscribeLiteral'
    | 'subscribePattern'
    | 'unsubscribeLiteral'
    | 'unsubscribePattern';
  topic: string;
  allow: boolean;
  priority?: number;
}

export interface DynSecCommand {
  command: string;
  [key: string]: unknown;
}

export interface DynSecResponseItem {
  command?: string;
  data?: Record<string, unknown>;
  error?: string;
}

export interface DynSecResponsePayload {
  responses: DynSecResponseItem[];
}

export interface AuthProviderCapabilities {
  mode: AuthMode;
  supportsPasswordLogin: boolean;
  supportsSsoRedirect: boolean;
  supportsRuntimeAclSync: boolean;
  supportsPasswordChange: boolean;
}
