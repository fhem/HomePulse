import type {
  DynSecAclRule,
  DynSecCommand,
  DynSecResponsePayload,
  UpsertUserInput,
  UserAccessProfile,
  UserRole,
} from '../../types/auth';
import { normalizeNameList } from '../../config/runtimeConfig';

export const DYNSEC_CONTROL_TOPIC = '$CONTROL/dynamic-security/v1';
export const DYNSEC_RESPONSE_TOPIC = '$CONTROL/dynamic-security/v1/response';

export const DYNSEC_GROUP_ADMIN = 'Admin';
export const DYNSEC_GROUP_USER = 'User';
export const DYNSEC_ROLE_ADMIN = 'homepulse-admin';
export const DYNSEC_ROLE_DYNSEC_ADMIN = 'dynsec-admin';
export const DYNSEC_SERVICE_CLIENT_AUTH_HELPER = 'hp-auth-helper';

export const USER_PROFILES_SCHEMA_VERSION = 1 as const;
const MAX_PROFILES_BYTES = 256 * 1024;
const USERNAME_PATTERN = /^[a-zA-Z0-9._-]{2,48}$/;

export function isValidUsername(username: string): boolean {
  return USERNAME_PATTERN.test(username.trim());
}

export function getDynSecUserRoleName(username: string): string {
  const safe = username
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '_');
  return `hp-user-${safe}`;
}

export function createDefaultDemoUsers(): UserAccessProfile[] {
  const now = Date.now();
  return [
    {
      username: 'admin',
      displayName: 'Home Admin',
      role: 'Admin',
      enabled: true,
      roommateDevice: '',
      assignedRooms: [],
      assignedDevices: [],
      allowRoomList: false,
      mustChangePassword: false,
      updatedAt: now,
    },
    {
      username: 'alex',
      displayName: 'Alex',
      role: 'User',
      enabled: true,
      roommateDevice: 'rr_Alex',
      assignedRooms: ['Wohnzimmer', 'Küche'],
      assignedDevices: ['Nuki_Haustuer', 'sz_Thermostat'],
      allowRoomList: false,
      mustChangePassword: false,
      updatedAt: now,
    },
    {
      username: 'guest',
      displayName: 'Guest',
      role: 'User',
      enabled: true,
      roommateDevice: 'rgr_Residents',
      assignedRooms: ['Wohnzimmer'],
      assignedDevices: [],
      allowRoomList: false,
      mustChangePassword: false,
      updatedAt: now,
    },
  ];
}

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function sanitizeUserProfile(input: unknown): UserAccessProfile | null {
  if (!isPlainRecord(input)) return null;
  const username =
    typeof input.username === 'string' ? input.username.trim() : '';
  if (!isValidUsername(username)) return null;

  const displayName =
    typeof input.displayName === 'string' && input.displayName.trim()
      ? input.displayName.trim().slice(0, 64)
      : username;

  const role: UserRole = input.role === 'Admin' ? 'Admin' : 'User';
  const enabled = input.enabled !== false;
  const roommateDevice =
    typeof input.roommateDevice === 'string'
      ? input.roommateDevice.trim().slice(0, 120)
      : '';
  const assignedRooms = normalizeNameList(input.assignedRooms);
  const assignedDevices = normalizeNameList(input.assignedDevices);
  const allowRoomList = role === 'User' && input.allowRoomList === true;
  const mustChangePassword = input.mustChangePassword === true;
  const passwordChangedAt =
    typeof input.passwordChangedAt === 'number' &&
    Number.isFinite(input.passwordChangedAt) &&
    input.passwordChangedAt > 0
      ? Math.floor(input.passwordChangedAt)
      : undefined;
  const totpEnabled = input.totpEnabled === true;
  const totpEnrolledAt =
    totpEnabled &&
    typeof input.totpEnrolledAt === 'number' &&
    Number.isFinite(input.totpEnrolledAt) &&
    input.totpEnrolledAt > 0
      ? Math.floor(input.totpEnrolledAt)
      : undefined;
  const updatedAt =
    typeof input.updatedAt === 'number' && Number.isFinite(input.updatedAt)
      ? Math.floor(input.updatedAt)
      : Date.now();

  const clean: UserAccessProfile = {
    username,
    displayName,
    role,
    enabled,
    roommateDevice,
    assignedRooms,
    assignedDevices,
    allowRoomList,
    mustChangePassword,
    totpEnabled,
    updatedAt,
  };
  if (passwordChangedAt !== undefined) {
    clean.passwordChangedAt = passwordChangedAt;
  }
  if (totpEnrolledAt !== undefined) {
    clean.totpEnrolledAt = totpEnrolledAt;
  }
  return clean;
}

export interface UserProfilesPayload {
  version: typeof USER_PROFILES_SCHEMA_VERSION;
  updatedAt: number;
  users: UserAccessProfile[];
}

export function serializeUserProfilesPayload(
  users: readonly UserAccessProfile[],
  updatedAt = Date.now()
): string {
  const cleanUsers: UserAccessProfile[] = [];
  const seen = new Set<string>();
  for (const u of users) {
    const clean = sanitizeUserProfile(u);
    if (!clean) continue;
    const key = clean.username.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleanUsers.push(clean);
  }
  const payload: UserProfilesPayload = {
    version: USER_PROFILES_SCHEMA_VERSION,
    updatedAt: Math.floor(updatedAt),
    users: cleanUsers,
  };
  return JSON.stringify(payload);
}

export function parseUserProfilesPayload(
  raw: string
): UserProfilesPayload | null {
  if (!raw || raw.length > MAX_PROFILES_BYTES) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isPlainRecord(parsed)) return null;
  if (parsed.version !== USER_PROFILES_SCHEMA_VERSION) return null;
  const updatedAt =
    typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)
      ? Math.floor(parsed.updatedAt)
      : 0;
  const rawUsers = Array.isArray(parsed.users) ? parsed.users : [];
  const users: UserAccessProfile[] = [];
  const seen = new Set<string>();
  for (const item of rawUsers) {
    const clean = sanitizeUserProfile(item);
    if (!clean) continue;
    const key = clean.username.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    users.push(clean);
  }
  return {
    version: USER_PROFILES_SCHEMA_VERSION,
    updatedAt,
    users,
  };
}

export function serializeSingleUserProfile(profile: UserAccessProfile): string {
  return JSON.stringify(sanitizeUserProfile(profile));
}

export function parseSingleUserProfile(raw: string): UserAccessProfile | null {
  if (!raw || raw.length > 32 * 1024) return null;
  try {
    return sanitizeUserProfile(JSON.parse(raw));
  } catch {
    return null;
  }
}

/**
 * Builds the `$CONTROL/dynamic-security/v1` JSON command batch to create or
 * update a Mosquitto Dynamic Security client, its group membership (`Admin` or
 * `User`), and its least-privilege ACL role at runtime (zero broker restart).
 */
export function buildDynSecUpsertUserCommands(options: {
  input: UpsertUserInput;
  isNew: boolean;
  acls: readonly DynSecAclRule[];
}): DynSecCommand[] {
  const { input, isNew, acls } = options;
  const username = input.username.trim();
  const roleName =
    input.role === 'Admin'
      ? DYNSEC_ROLE_ADMIN
      : getDynSecUserRoleName(username);
  const targetGroup =
    input.role === 'Admin' ? DYNSEC_GROUP_ADMIN : DYNSEC_GROUP_USER;
  const otherGroup =
    input.role === 'Admin' ? DYNSEC_GROUP_USER : DYNSEC_GROUP_ADMIN;

  const commands: DynSecCommand[] = [];

  // Ensure Admin & User groups exist on the broker
  commands.push(
    { command: 'createGroup', groupname: DYNSEC_GROUP_ADMIN },
    { command: 'createGroup', groupname: DYNSEC_GROUP_USER }
  );

  // Create or replace the role's ACLs cleanly
  if (input.role === 'User') {
    commands.push(
      { command: 'deleteRole', rolename: roleName },
      {
        command: 'createRole',
        rolename: roleName,
        textname: `HomePulse User (${username})`,
        acls: acls.map((r) => ({
          acltype: r.acltype,
          topic: r.topic,
          allow: r.allow,
          ...(r.priority !== undefined ? { priority: r.priority } : {}),
        })),
      }
    );
  } else {
    commands.push(
      {
        command: 'createRole',
        rolename: DYNSEC_ROLE_ADMIN,
        textname: 'HomePulse Administrator',
        acls: acls.map((r) => ({
          acltype: r.acltype,
          topic: r.topic,
          allow: r.allow,
          ...(r.priority !== undefined ? { priority: r.priority } : {}),
        })),
      },
      {
        command: 'createRole',
        rolename: DYNSEC_ROLE_DYNSEC_ADMIN,
        textname: 'Mosquitto Dynamic Security Admin',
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
            topic: '$CONTROL/dynamic-security/v1',
            allow: true,
            priority: 30,
          },
        ],
      }
    );
  }

  if (isNew) {
    commands.push({
      command: 'createClient',
      username,
      password: input.password || '',
      textname: input.displayName.trim() || username,
      textdescription: `HomePulse ${input.role}`,
      groups: [{ groupname: targetGroup, priority: 1 }],
      roles:
        input.role === 'Admin'
          ? [
              { rolename: DYNSEC_ROLE_ADMIN, priority: 1 },
              { rolename: DYNSEC_ROLE_DYNSEC_ADMIN, priority: 2 },
            ]
          : [{ rolename: roleName, priority: 1 }],
    });
  } else {
    const modifyCmd: DynSecCommand = {
      command: 'modifyClient',
      username,
      textname: input.displayName.trim() || username,
      textdescription: `HomePulse ${input.role}`,
      roles:
        input.role === 'Admin'
          ? [
              { rolename: DYNSEC_ROLE_ADMIN, priority: 1 },
              { rolename: DYNSEC_ROLE_DYNSEC_ADMIN, priority: 2 },
            ]
          : [{ rolename: roleName, priority: 1 }],
    };
    if (input.password && input.password.length > 0) {
      modifyCmd.password = input.password;
    }
    commands.push(modifyCmd);
    commands.push(
      { command: 'removeGroupClient', groupname: otherGroup, username },
      { command: 'addGroupClient', groupname: targetGroup, username, priority: 1 }
    );
  }

  commands.push({
    command: input.enabled ? 'enableClient' : 'disableClient',
    username,
  });

  return commands;
}

export function buildDynSecDeleteUserCommands(username: string): DynSecCommand[] {
  const clean = username.trim();
  return [
    { command: 'deleteClient', username: clean },
    { command: 'deleteRole', rolename: getDynSecUserRoleName(clean) },
  ];
}

export function buildDynSecSetPasswordCommands(
  username: string,
  newPassword: string
): DynSecCommand[] {
  return [
    {
      command: 'setClientPassword',
      username: username.trim(),
      password: newPassword,
    },
  ];
}

export function buildDynSecListClientsCommands(): DynSecCommand[] {
  return [{ command: 'listClients', verbose: true }];
}

export function serializeDynSecRequest(commands: readonly DynSecCommand[]): string {
  return JSON.stringify({ commands });
}

export function parseDynSecResponse(raw: string): DynSecResponsePayload | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isPlainRecord(parsed) || !Array.isArray(parsed.responses)) {
      return null;
    }
    return {
      responses: parsed.responses.filter(isPlainRecord).map((r) => ({
        command: typeof r.command === 'string' ? r.command : undefined,
        data: isPlainRecord(r.data) ? r.data : undefined,
        error: typeof r.error === 'string' ? r.error : undefined,
      })),
    };
  } catch {
    return null;
  }
}

const BENIGN_DYNSEC_ERRORS_BY_COMMAND = new Map<string, RegExp>([
  ['createGroup', /already exists/i],
  ['createRole', /already exists/i],
  ['deleteRole', /not found/i],
  [
    'removeGroupClient',
    /(not (?:a )?member|not in (?:this )?group|not found in (?:this )?group)/i,
  ],
  [
    'addGroupClient',
    /(already in (?:this )?group|already (?:a )?member|already exists)/i,
  ],
]);

/**
 * Extracts fatal errors from a DynSec batch response while ignoring benign
 * per-command idempotency notices (e.g. "Group already exists", "Role already
 * exists", "Role not found" during delete-before-recreate, or "Client is
 * already in this group" / "Client is not in this group" during idempotent
 * group membership sync).
 */
export function extractFatalDynSecErrors(
  payload: DynSecResponsePayload
): string[] {
  const errors: string[] = [];
  for (const item of payload.responses) {
    if (!item.error) continue;
    const benignPattern = item.command
      ? BENIGN_DYNSEC_ERRORS_BY_COMMAND.get(item.command)
      : undefined;
    if (benignPattern && benignPattern.test(item.error)) {
      continue;
    }
    errors.push(
      item.command ? `${item.command}: ${item.error}` : item.error
    );
  }
  return errors;
}
