import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_OIDC_CONFIG } from '../../config/runtimeConfig';
import { useAuthStore } from '../../store/useAuthStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import { createDemoJsonList2 } from '../fhem/demoData';
import { normalizeJsonList2 } from '../fhem/normalizer';
import {
  buildDynSecDeleteUserCommands,
  buildDynSecSetPasswordCommands,
  buildDynSecUpsertUserCommands,
  createDefaultDemoUsers,
  extractFatalDynSecErrors,
  getDynSecUserRoleName,
  parseDynSecResponse,
  parseUserProfilesPayload,
  serializeUserProfilesPayload,
} from './dynsec';
import {
  buildProfileFromOidcClaims,
  decodeJwtPayload,
  extractRoleFromOidcClaims,
} from './oidc';
import {
  changeOwnPassword,
  validateNewPasswordInput,
} from './passwordService';
import {
  AUTH_SESSION_STORAGE_KEY,
  clearAllPersistedSessions,
  DEFAULT_DEMO_PASSWORD,
  formatSessionRemaining,
  isSessionExpired,
  readPersistedMqttCredential,
  readPersistedSession,
  verifyDemoPassword,
} from './sessionStorage';
import {
  buildDynamicSecurityRoleAcls,
  canAccessNavView,
  canManageUsers,
  canManualSync,
  canModifyDeviceProperties,
  canOperateDevice,
  canSearchDevices,
  canUserViewRoomList,
  guardNavView,
  resolveUserAllowedDevices,
} from './rbac';

function makeFakeJwt(payload: Record<string, unknown>): string {
  const encode = (obj: Record<string, unknown>) =>
    btoa(JSON.stringify(obj))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  return `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode(payload)}.signature`;
}

describe('RBAC route guards, User scope resolution, and Mosquitto ACL generation', () => {
  it('strictly restricts User role to Home Dashboard and forbids property edits, search, sync, and admin', () => {
    // Admin has unrestricted access
    expect(canAccessNavView({ kind: 'home' }, 'Admin')).toBe(true);
    expect(canAccessNavView({ kind: 'room', room: 'Wohnzimmer' }, 'Admin')).toBe(true);
    expect(canAccessNavView({ kind: 'category', category: 'lighting' }, 'Admin')).toBe(true);
    expect(canAccessNavView({ kind: 'all' }, 'Admin')).toBe(true);
    expect(canAccessNavView({ kind: 'plots' }, 'Admin')).toBe(true);
    expect(canAccessNavView({ kind: 'energy' }, 'Admin')).toBe(true);
    expect(canAccessNavView({ kind: 'users' }, 'Admin')).toBe(true);
    expect(canAccessNavView({ kind: 'settings' }, 'Admin')).toBe(true);
    expect(canModifyDeviceProperties('Admin')).toBe(true);
    expect(canSearchDevices('Admin')).toBe(true);
    expect(canManualSync('Admin')).toBe(true);
    expect(canManageUsers('Admin')).toBe(true);

    // User can access Home Dashboard and read-only Energy & Cost Dashboard; all admin/other views remain forbidden
    expect(canAccessNavView({ kind: 'home' }, 'User')).toBe(true);
    expect(canAccessNavView({ kind: 'energy' }, 'User')).toBe(true);
    expect(canAccessNavView({ kind: 'room', room: 'Wohnzimmer' }, 'User')).toBe(false);
    expect(canAccessNavView({ kind: 'category', category: 'climate' }, 'User')).toBe(false);
    expect(canAccessNavView({ kind: 'all' }, 'User')).toBe(false);
    expect(canAccessNavView({ kind: 'plots' }, 'User')).toBe(false);
    expect(canAccessNavView({ kind: 'users' }, 'User')).toBe(false);
    expect(canAccessNavView({ kind: 'settings' }, 'User')).toBe(false);

    expect(guardNavView({ kind: 'energy' }, 'User')).toEqual({ kind: 'energy' });

    expect(guardNavView({ kind: 'room', room: 'Wohnzimmer' }, 'User')).toEqual({
      kind: 'home',
    });
    expect(guardNavView({ kind: 'settings' }, 'User')).toEqual({ kind: 'home' });
    expect(guardNavView({ kind: 'users' }, 'User')).toEqual({ kind: 'home' });
    expect(canModifyDeviceProperties('User')).toBe(false);
    expect(canSearchDevices('User')).toBe(false);
    expect(canManualSync('User')).toBe(false);
    expect(canManageUsers('User')).toBe(false);

    // Optional room list navigation for standard User: allows ONLY assigned rooms
    const roomListProfile = {
      allowRoomList: true,
      assignedRooms: ['Wohnzimmer', 'Küche'],
    };
    expect(canUserViewRoomList('User', roomListProfile)).toBe(true);
    expect(canUserViewRoomList('User', { allowRoomList: false })).toBe(false);
    expect(canUserViewRoomList('Admin', roomListProfile)).toBe(false);

    expect(
      canAccessNavView({ kind: 'room', room: 'Wohnzimmer' }, 'User', roomListProfile)
    ).toBe(true);
    expect(
      canAccessNavView({ kind: 'room', room: 'küche' }, 'User', roomListProfile)
    ).toBe(true);
    expect(
      canAccessNavView({ kind: 'room', room: 'Garten' }, 'User', roomListProfile)
    ).toBe(false);
    expect(
      canAccessNavView({ kind: 'all' }, 'User', roomListProfile)
    ).toBe(false);
    expect(
      canAccessNavView({ kind: 'plots' }, 'User', roomListProfile)
    ).toBe(false);
    expect(
      canAccessNavView({ kind: 'category', category: 'lighting' }, 'User', roomListProfile)
    ).toBe(false);
    expect(
      canAccessNavView({ kind: 'settings' }, 'User', roomListProfile)
    ).toBe(false);
    expect(
      canAccessNavView({ kind: 'users' }, 'User', roomListProfile)
    ).toBe(false);

    expect(
      guardNavView({ kind: 'room', room: 'Wohnzimmer' }, 'User', roomListProfile)
    ).toEqual({ kind: 'room', room: 'Wohnzimmer' });
    expect(
      guardNavView({ kind: 'room', room: 'Garten' }, 'User', roomListProfile)
    ).toEqual({ kind: 'home' });
    expect(
      guardNavView(
        { kind: 'room', room: 'Wohnzimmer' },
        'User',
        { allowRoomList: false, assignedRooms: ['Wohnzimmer'] }
      )
    ).toEqual({ kind: 'home' });
  });

  it('resolves User dashboard scope (weather, roommate, assigned rooms, deduplicated extra devices) and enforces control checks', () => {
    const normalized = normalizeJsonList2(createDemoJsonList2());
    const alex = createDefaultDemoUsers().find((u) => u.username === 'alex')!;

    const scope = resolveUserAllowedDevices({
      profile: {
        ...alex,
        // Include wz_Deckenlampe (in Wohnzimmer) & Wetter_Zuhause (weather widget) to test deduplication
        assignedDevices: ['Nuki_Haustuer', 'wz_Deckenlampe', 'Wetter_Zuhause'],
      },
      devices: normalized.devices,
      visibleDeviceIds: normalized.visibleDeviceIds,
    });

    // Weather widgets are always resolved for User dashboard (even from unassigned room Garten)
    expect(scope.weatherDeviceIds).toEqual(['Wetter_Zuhause', 'ga_Wetterstation']);
    expect(scope.mqttReadableDeviceIds).toContain('Wetter_Zuhause');
    expect(scope.mqttReadableDeviceIds).toContain('ga_Wetterstation');

    // Energy widgets (even from unassigned room Büro) are MQTT-readable for the shared Energy & Cost Dashboard,
    // but strictly read-only (never controllable) for standard Users
    expect(scope.mqttReadableDeviceIds).toContain('MinolVerbrauch');
    expect(scope.mqttReadableDeviceIds).toContain('di_counter_energy');
    expect(canOperateDevice('MinolVerbrauch', 'User', scope.controllableDeviceSet)).toBe(false);
    expect(canOperateDevice('di_counter_energy', 'User', scope.controllableDeviceSet)).toBe(false);

    expect(scope.roommateDeviceId).toBe('rr_Alex');
    expect(scope.assignedRoomNames).toEqual(['Küche', 'Wohnzimmer']);
    expect(scope.assignedRoomGroups.map((g) => g.room)).toEqual([
      'Küche',
      'Wohnzimmer',
    ]);
    // Unsorted multi-room assignments are always returned sorted alphabetically
    const unsortedScope = resolveUserAllowedDevices({
      profile: {
        ...alex,
        assignedRooms: ['Wohnzimmer', 'Garten', 'Küche', 'Schlafzimmer'],
      },
      devices: normalized.devices,
      visibleDeviceIds: normalized.visibleDeviceIds,
    });
    expect(unsortedScope.assignedRoomNames).toEqual([
      'Garten',
      'Küche',
      'Schlafzimmer',
      'Wohnzimmer',
    ]);
    expect(unsortedScope.assignedRoomGroups.map((g) => g.room)).toEqual([
      'Garten',
      'Küche',
      'Schlafzimmer',
      'Wohnzimmer',
    ]);
    // wz_Deckenlampe is in Wohnzimmer and Wetter_Zuhause is in Weather -> only Nuki_Haustuer stays in extraDeviceIds
    expect(scope.extraDeviceIds).toEqual(['Nuki_Haustuer']);

    // Allowed to operate own roommate, devices in assigned rooms, extra devices, and refreshable weather widget
    expect(canOperateDevice('Wetter_Zuhause', 'User', scope.controllableDeviceSet)).toBe(true);
    // Passive weather station without PossibleSets stays read-only (readable via MQTT, not controllable)
    expect(canOperateDevice('ga_Wetterstation', 'User', scope.controllableDeviceSet)).toBe(false);
    expect(canOperateDevice('rr_Alex', 'User', scope.controllableDeviceSet)).toBe(true);
    expect(canOperateDevice('wz_Deckenlampe', 'User', scope.controllableDeviceSet)).toBe(true);
    expect(canOperateDevice('Nuki_Haustuer', 'User', scope.controllableDeviceSet)).toBe(true);

    // Non-weather devices in unassigned room Garten remain forbidden
    expect(canOperateDevice('ga_Gartenpumpe', 'User', scope.controllableDeviceSet)).toBe(false);
    expect(canOperateDevice('ga_Gartenpumpe', 'Admin', scope.controllableDeviceSet)).toBe(true);

    // Deduplicates Weather widgets out of assigned rooms when Garten IS assigned,
    // respects widgetTypeOverrides (keeping read-only weather devices non-controllable),
    // and respects hiddenDevices.
    const customScope = resolveUserAllowedDevices({
      profile: {
        ...alex,
        assignedRooms: ['Garten'],
        assignedDevices: [],
      },
      devices: normalized.devices,
      visibleDeviceIds: normalized.visibleDeviceIds,
      widgetTypeOverrides: { ku_KlimaSensor: 'weather' },
      hiddenDevices: ['Wetter_Zuhause'],
    });
    expect(customScope.weatherDeviceIds).toEqual([
      'ku_KlimaSensor',
      'ga_Wetterstation',
    ]);
    expect(customScope.mqttReadableDeviceIds).toContain('ku_KlimaSensor');
    expect(customScope.mqttReadableDeviceIds).toContain('ga_Wetterstation');
    // Neither weather sensor has PossibleSets -> read-only, not in controllableDeviceSet
    expect(canOperateDevice('ku_KlimaSensor', 'User', customScope.controllableDeviceSet)).toBe(false);
    expect(canOperateDevice('ga_Wetterstation', 'User', customScope.controllableDeviceSet)).toBe(false);
    const gartenGroup = customScope.assignedRoomGroups.find((g) => g.room === 'Garten');
    expect(gartenGroup?.deviceIds).not.toContain('ga_Wetterstation');
    expect(gartenGroup?.deviceIds).not.toContain('Wetter_Zuhause');

    // Room list view resolves all assigned rooms and all visible devices located in each room
    expect(customScope.assignedRoomNames).toEqual(['Garten']);
    expect(customScope.assignedRoomDevices.Garten).toContain('ga_Gartenpumpe');
    expect(customScope.assignedRoomDevices.Garten).toContain('ga_Wetterstation');
    expect(customScope.assignedRoomDevices.Garten).not.toContain('Wetter_Zuhause');
  });

  it('generates least-privilege Mosquitto Dynamic Security ACLs denying User access to _homepulse and $CONTROL', () => {
    const alex = createDefaultDemoUsers().find((u) => u.username === 'alex')!;
    const acls = buildDynamicSecurityRoleAcls({
      profile: alex,
      topicPrefix: 'fhem',
      controllableDeviceNames: ['rr_Alex', 'wz_Deckenlampe'],
      readableDeviceNames: ['rr_Alex', 'wz_Deckenlampe', 'wz_Thermostat'],
    });

    // Must explicitly DENY config modification and $CONTROL administration
    expect(acls).toContainEqual(
      expect.objectContaining({
        acltype: 'publishClientSend',
        topic: 'fhem/_homepulse/#',
        allow: false,
      })
    );
    expect(acls).toContainEqual(
      expect.objectContaining({
        acltype: 'publishClientSend',
        topic: '$CONTROL/#',
        allow: false,
      })
    );
    // Grants read-only subscribe/receive on retained Audiobookshelf Cast session state
    expect(acls).toContainEqual(
      expect.objectContaining({
        acltype: 'subscribePattern',
        topic: 'fhem/_homepulse/state/abs/+',
        allow: true,
      })
    );
    expect(acls).toContainEqual(
      expect.objectContaining({
        acltype: 'publishClientReceive',
        topic: 'fhem/_homepulse/state/abs/+',
        allow: true,
      })
    );

    // Must allow controlling assigned devices
    expect(acls).toContainEqual(
      expect.objectContaining({
        acltype: 'publishClientSend',
        topic: 'fhem/wz_Deckenlampe/set',
        allow: true,
      })
    );
    expect(acls).toContainEqual(
      expect.objectContaining({
        acltype: 'publishClientSend',
        topic: 'fhem/rr_Alex/set',
        allow: true,
      })
    );

    // Must NOT grant control publish on read-only overview sensors outside assigned set
    expect(
      acls.some(
        (r) =>
          r.acltype === 'publishClientSend' &&
          r.topic.startsWith('fhem/wz_Thermostat/set') &&
          r.allow
      )
    ).toBe(false);
  });

  it('builds valid Mosquitto Dynamic Security JSON commands, parses responses, and round-trips user profiles', () => {
    const alex = createDefaultDemoUsers().find((u) => u.username === 'alex')!;
    const acls = buildDynamicSecurityRoleAcls({
      profile: alex,
      topicPrefix: 'fhem',
      controllableDeviceNames: ['rr_Alex'],
      readableDeviceNames: ['rr_Alex'],
    });

    const cmds = buildDynSecUpsertUserCommands({
      input: { ...alex, password: 'secret-password' },
      isNew: true,
      acls,
    });
    expect(cmds.some((c) => c.command === 'createClient' && c.username === 'alex')).toBe(true);
    expect(
      cmds.some(
        (c) =>
          c.command === 'createRole' &&
          c.rolename === getDynSecUserRoleName('alex')
      )
    ).toBe(true);

    const delCmds = buildDynSecDeleteUserCommands('alex');
    expect(delCmds).toEqual([
      { command: 'deleteClient', username: 'alex' },
      { command: 'deleteRole', rolename: 'hp-user-alex' },
    ]);

    const parsedResp = parseDynSecResponse(
      JSON.stringify({
        responses: [
          { command: 'createGroup', error: 'Group already exists' },
          { command: 'createClient' },
        ],
      })
    );
    expect(parsedResp).not.toBeNull();
    expect(extractFatalDynSecErrors(parsedResp!)).toEqual([]);

    // Updating an existing user's permissions sends modifyClient + idempotent group sync
    const updateCmds = buildDynSecUpsertUserCommands({
      input: { ...alex, assignedRooms: ['Wohnzimmer', 'Küche', 'Bad'] },
      isNew: false,
      acls,
    });
    expect(
      updateCmds.some((c) => c.command === 'modifyClient' && c.username === 'alex')
    ).toBe(true);
    expect(
      updateCmds.some(
        (c) =>
          c.command === 'addGroupClient' &&
          c.groupname === 'User' &&
          c.username === 'alex'
      )
    ).toBe(true);

    // Benign idempotency notices when editing an existing user staying in the same group
    const benignEditResp = parseDynSecResponse(
      JSON.stringify({
        responses: [
          { command: 'createGroup', error: 'Group already exists' },
          { command: 'createGroup', error: 'Group already exists' },
          { command: 'deleteRole' },
          { command: 'createRole' },
          { command: 'modifyClient' },
          { command: 'removeGroupClient', error: 'Client is not in this group' },
          { command: 'addGroupClient', error: 'Client is already in this group' },
          { command: 'enableClient' },
        ],
      })
    );
    expect(benignEditResp).not.toBeNull();
    expect(extractFatalDynSecErrors(benignEditResp!)).toEqual([]);

    // Genuine failures on addGroupClient / removeGroupClient / modifyClient must remain fatal
    const fatalResp = parseDynSecResponse(
      JSON.stringify({
        responses: [
          { command: 'addGroupClient', error: 'Client not found' },
          { command: 'addGroupClient', error: 'Group not found' },
          { command: 'removeGroupClient', error: 'Client not found' },
          { command: 'modifyClient', error: 'Client not found' },
          { command: 'createClient', error: 'Client already exists' },
        ],
      })
    );
    expect(fatalResp).not.toBeNull();
    expect(extractFatalDynSecErrors(fatalResp!)).toEqual([
      'addGroupClient: Client not found',
      'addGroupClient: Group not found',
      'removeGroupClient: Client not found',
      'modifyClient: Client not found',
      'createClient: Client already exists',
    ]);

    const rawProfiles = serializeUserProfilesPayload(
      [{ ...alex, allowRoomList: true }],
      1766100000000
    );
    const decodedProfiles = parseUserProfilesPayload(rawProfiles);
    expect(decodedProfiles?.users).toHaveLength(1);
    expect(decodedProfiles?.users[0].username).toBe('alex');
    expect(decodedProfiles?.users[0].roommateDevice).toBe('rr_Alex');
    expect(decodedProfiles?.users[0].allowRoomList).toBe(true);
  });

  it('decodes OIDC / Keycloak JWT claims and resolves Admin vs User roles accurately', () => {
    const adminJwt = makeFakeJwt({
      preferred_username: 'marko',
      name: 'Marko Admin',
      realm_access: { roles: ['Admin', 'offline_access'] },
    });
    const adminClaims = decodeJwtPayload(adminJwt);
    expect(adminClaims).not.toBeNull();
    expect(extractRoleFromOidcClaims(adminClaims!, DEFAULT_OIDC_CONFIG)).toBe('Admin');

    const userJwt = makeFakeJwt({
      preferred_username: 'lisa',
      name: 'Lisa',
      groups: ['/User'],
      homepulse_roommate: 'rr_Lisa',
      homepulse_rooms: ['Wohnzimmer', 'Bad'],
      homepulse_devices: ['Nuki_Haustuer'],
      homepulse_allow_room_list: true,
    });
    const userClaims = decodeJwtPayload(userJwt);
    expect(userClaims).not.toBeNull();
    expect(extractRoleFromOidcClaims(userClaims!, DEFAULT_OIDC_CONFIG)).toBe('User');

    const profile = buildProfileFromOidcClaims(userClaims!, DEFAULT_OIDC_CONFIG);
    expect(profile).toMatchObject({
      username: 'lisa',
      displayName: 'Lisa',
      role: 'User',
      roommateDevice: 'rr_Lisa',
      assignedRooms: ['Wohnzimmer', 'Bad'],
      assignedDevices: ['Nuki_Haustuer'],
      allowRoomList: true,
    });
  });

  it('manages demo login, user CRUD, and logout cleanly in useAuthStore', () => {
    const store = useAuthStore.getState();
    const adminSession = store.loginAsDemoUser('admin');
    expect(adminSession?.role).toBe('Admin');
    expect(useAuthStore.getState().session?.username).toBe('admin');

    store.upsertLocalUser(
      {
        username: 'mia',
        displayName: 'Mia',
        role: 'User',
        enabled: true,
        roommateDevice: 'rr_Alex',
        assignedRooms: ['Wohnzimmer'],
        assignedDevices: [],
        allowRoomList: true,
      },
      false
    );
    expect(
      useAuthStore.getState().users.some((u) => u.username === 'mia')
    ).toBe(true);

    const userSession = useAuthStore.getState().loginAsDemoUser('mia');
    expect(userSession?.role).toBe('User');
    expect(userSession?.profile.assignedRooms).toEqual(['Wohnzimmer']);
    expect(userSession?.profile.allowRoomList).toBe(true);

    useAuthStore.getState().removeLocalUser('mia', false);
    useAuthStore.getState().logout();
    expect(useAuthStore.getState().session).toBeNull();
  });

  it('persists sliding sessions in localStorage, resets timer on access, and expires cleanly after inactivity', () => {
    clearAllPersistedSessions();
    useAuthStore.getState().logout();

    const t0 = 1_770_000_000_000;
    vi.spyOn(Date, 'now').mockReturnValue(t0);

    try {
      const live = useAuthStore.getState().establishLiveSession({
        username: 'mike',
        role: 'User',
        mode: 'dynamic_security',
        mqttPassword: 'initial-password',
        sessionTimeoutHours: 24,
      });

      expect(live.lastAccessedAt).toBe(t0);
      expect(live.expiresAt).toBe(t0 + 24 * 3_600_000);
      expect(localStorage.getItem(AUTH_SESSION_STORAGE_KEY)).not.toBeNull();
      expect(readPersistedMqttCredential(t0 + 1000)).toBe('initial-password');
      expect(formatSessionRemaining(live.expiresAt, t0 + 3_600_000)).toBe('23h');

      // Accessing after 20 hours (within 24h window) resets sliding timer forward by another 24h
      const t1 = t0 + 20 * 3_600_000;
      expect(useAuthStore.getState().touchSession(24, t1)).toBe(true);
      const touched = useAuthStore.getState().session;
      expect(touched?.lastAccessedAt).toBe(t1);
      expect(touched?.expiresAt).toBe(t1 + 24 * 3_600_000);

      // Rehydrating on a new page load 10 hours later succeeds and slides expiry forward again
      const t2 = t1 + 10 * 3_600_000;
      const hydrated = readPersistedSession(24, t2);
      expect(hydrated.expired).toBe(false);
      expect(hydrated.session?.username).toBe('mike');
      expect(hydrated.session?.lastAccessedAt).toBe(t2);
      expect(hydrated.session?.expiresAt).toBe(t2 + 24 * 3_600_000);
      expect(hydrated.mqttCredential).toBe('initial-password');

      // Accessing after 25 hours of inactivity (> 24h) expires and purges stored credentials
      const tExpired = t2 + 25 * 3_600_000;
      expect(isSessionExpired(hydrated.session, tExpired)).toBe(true);
      const afterExpiry = readPersistedSession(24, tExpired);
      expect(afterExpiry.expired).toBe(true);
      expect(afterExpiry.session).toBeNull();
      expect(afterExpiry.mqttCredential).toBe('');
      expect(localStorage.getItem(AUTH_SESSION_STORAGE_KEY)).toBeNull();
      expect(readPersistedMqttCredential(tExpired)).toBe('');
    } finally {
      vi.restoreAllMocks();
      useAuthStore.getState().logout();
    }
  });

  it('enforces mustChangePassword on first login and supports self-service password updates', async () => {
    localStorage.clear();
    useAuthStore.getState().logout();
    useAuthStore.setState({ users: createDefaultDemoUsers() });

    expect(buildDynSecSetPasswordCommands('mike', 'newSecret123')).toEqual([
      { command: 'setClientPassword', username: 'mike', password: 'newSecret123' },
    ]);

    expect(
      validateNewPasswordInput({
        currentPassword: 'demo',
        newPassword: 'short',
        confirmPassword: 'short',
      })
    ).toContain('at least 6');
    expect(
      validateNewPasswordInput({
        currentPassword: 'demo',
        newPassword: 'newpassword1',
        confirmPassword: 'newpassword2',
      })
    ).toContain('do not match');
    expect(
      validateNewPasswordInput({
        currentPassword: 'samepassword',
        newPassword: 'samepassword',
        confirmPassword: 'samepassword',
      })
    ).toContain('different');
    expect(
      validateNewPasswordInput({
        currentPassword: 'demo',
        newPassword: 'newpassword1',
        confirmPassword: 'newpassword1',
      })
    ).toBeNull();

    // Create a new user requiring a first-login password change
    const created = useAuthStore.getState().upsertLocalUser(
      {
        username: 'newbie',
        displayName: 'New User',
        role: 'User',
        enabled: true,
        roommateDevice: '',
        assignedRooms: ['Wohnzimmer'],
        assignedDevices: [],
        allowRoomList: false,
        mustChangePassword: true,
      },
      true
    );
    expect(created.mustChangePassword).toBe(true);

    // Round-trip via retained MQTT profile payload preserves mustChangePassword
    const encoded = serializeUserProfilesPayload([created], 1766200000000);
    const decoded = parseUserProfilesPayload(encoded);
    expect(decoded?.users[0].mustChangePassword).toBe(true);

    // Demo login inherits mustChangePassword = true until user changes password
    const sess = useAuthStore.getState().loginAsDemoUser('newbie');
    expect(sess?.profile.mustChangePassword).toBe(true);

    await expect(
      changeOwnPassword({
        username: 'newbie',
        currentPassword: 'wrong',
        newPassword: 'myNewPassword99',
        role: 'User',
        isDemo: true,
        wsPathOrUrl: '/ws',
        topicPrefix: 'fhem',
      })
    ).rejects.toThrow(/incorrect/i);

    const demoResult = await changeOwnPassword({
      username: 'newbie',
      currentPassword: DEFAULT_DEMO_PASSWORD,
      newPassword: 'myNewPassword99',
      role: 'User',
      isDemo: true,
      wsPathOrUrl: '/ws',
      topicPrefix: 'fhem',
    });
    expect(demoResult.via).toBe('demo');
    expect(useAuthStore.getState().session?.profile.mustChangePassword).toBe(false);
    expect(verifyDemoPassword('newbie', 'myNewPassword99')).toBe(true);

    // Live dynamic_security mode delegates to /api/auth/change-password and refreshes stored credential
    useAuthStore.getState().establishLiveSession({
      username: 'mike',
      role: 'User',
      mode: 'dynamic_security',
      profileOverride: {
        ...created,
        username: 'mike',
        displayName: 'Mike',
        mustChangePassword: true,
      },
      mqttPassword: 'oldPassword1',
      sessionTimeoutHours: 168,
    });

    const fetchStub = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          profile: {
            ...created,
            username: 'mike',
            displayName: 'Mike',
            mustChangePassword: false,
            passwordChangedAt: Date.now(),
          },
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }
      )
    );
    vi.stubGlobal('fetch', fetchStub);

    try {
      const liveRes = await changeOwnPassword({
        username: 'mike',
        currentPassword: 'oldPassword1',
        newPassword: 'freshPassword2',
        role: 'User',
        isDemo: false,
        wsPathOrUrl: '/ws',
        topicPrefix: 'fhem',
      });
      expect(liveRes.via).toBe('helper');
      expect(fetchStub).toHaveBeenCalledWith(
        '/api/auth/change-password',
        expect.objectContaining({ method: 'POST' })
      );
      expect(useAuthStore.getState().session?.profile.mustChangePassword).toBe(false);
      expect(useSettingsStore.getState().mqttPassword).toBe('freshPassword2');
      expect(readPersistedMqttCredential()).toBe('freshPassword2');
    } finally {
      vi.unstubAllGlobals();
      useAuthStore.getState().removeLocalUser('newbie', true);
      useAuthStore.getState().logout();
    }
  });
});
