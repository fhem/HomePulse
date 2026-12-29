import type { NavView } from '../../components/Layout/Sidebar';
import type {
  DynSecAclRule,
  UserAccessProfile,
  UserRole,
} from '../../types/auth';
import type {
  FhemDevice,
  MqttStateSetStyle,
  SensorKind,
  WidgetType,
} from '../../types/fhem';
import { getNonIndoorClimateReason } from '../fhem/dashboard';
import { compareRoomNames } from '../fhem/normalizer';
import { buildLowerSet, isDeviceHidden } from '../fhem/visibility';
import {
  findReadingValue,
  getOpenContactInfo,
  resolveEffectiveWidgetType,
} from '../fhem/widgetMapper';
import {
  buildAbsStateWildcardTopic,
  buildSharedConfigTopic,
  buildUserProfileTopic,
  normalizeTopicPrefix,
} from '../mqtt/topics';

export function isAdminRole(role: UserRole | null | undefined): boolean {
  return role === 'Admin';
}

export function canUserViewRoomList(
  role: UserRole | null | undefined,
  profile?: Pick<UserAccessProfile, 'allowRoomList'> | null
): boolean {
  return role === 'User' && Boolean(profile?.allowRoomList);
}

export function canAccessNavView(
  view: NavView,
  role: UserRole | null | undefined,
  profile?: Pick<UserAccessProfile, 'allowRoomList' | 'assignedRooms'> | null
): boolean {
  if (role === 'Admin') return true;
  if (view.kind === 'home' || view.kind === 'energy') return true;
  if (
    view.kind === 'room' &&
    role === 'User' &&
    profile?.allowRoomList
  ) {
    const target = view.room.trim().toLowerCase();
    return (
      target.length > 0 &&
      profile.assignedRooms.some((r) => r.trim().toLowerCase() === target)
    );
  }
  return false;
}

/**
 * Route guard enforcing strict RBAC view boundaries:
 * `User` role has access to `{ kind: 'home' }`, read-only `{ kind: 'energy' }`,
 * plus explicitly assigned `{ kind: 'room', room }` views when `profile.allowRoomList` is enabled.
 */
export function guardNavView(
  view: NavView,
  role: UserRole | null | undefined,
  profile?: Pick<UserAccessProfile, 'allowRoomList' | 'assignedRooms'> | null
): NavView {
  return canAccessNavView(view, role, profile) ? view : { kind: 'home' };
}

export function canModifyDeviceProperties(
  role: UserRole | null | undefined
): boolean {
  return role === 'Admin';
}

export function canSearchDevices(role: UserRole | null | undefined): boolean {
  return role === 'Admin';
}

export function canManualSync(role: UserRole | null | undefined): boolean {
  return role === 'Admin';
}

export function canManageUsers(role: UserRole | null | undefined): boolean {
  return role === 'Admin';
}

export interface UserRoomGroup {
  room: string;
  deviceIds: string[];
}

export interface ResolvedUserScope {
  /** Weather widgets displayed on the User Home Dashboard */
  weatherDeviceIds: string[];
  /** Assigned roommate/presence widget device (if discovered & visible) */
  roommateDeviceId: string | null;
  /** Devices grouped by each explicitly assigned room (deduplicated against Home Dashboard weather/roommate) */
  assignedRoomGroups: UserRoomGroup[];
  /** Deduplicated list of all non-hidden rooms assigned to this user (for room list navigation) */
  assignedRoomNames: string[];
  /** All visible devices located within each assigned room (keyed by room name in assignedRoomNames) */
  assignedRoomDevices: Record<string, string[]>;
  /** Individually assigned devices not already present in weather, roommate, or assigned rooms */
  extraDeviceIds: string[];
  /** Complete set of device names the User is allowed to view and operate */
  controllableDeviceIds: string[];
  controllableDeviceSet: Set<string>;
  /** Devices contributing to the User's Indoor Climate & Doors/Windows summary cards */
  overviewSensorDeviceIds: string[];
  /** Complete set of FHEM device names whose MQTT readings the User needs to subscribe to */
  mqttReadableDeviceIds: string[];
}

function getEffectiveRooms(
  device: FhemDevice,
  roomOverrides?: Record<string, string[]>
): string[] {
  const override = roomOverrides?.[device.name];
  if (override && override.length > 0) return override;
  return device.rooms;
}

/**
 * Resolves the exact device visibility & control scope for a `User` role
 * strictly following SYSTEM_SPEC.md Section 6:
 *   1. Indoor Climate overview widget (read-only aggregate)
 *   2. Doors & Windows overview widget (read-only aggregate)
 *   3. Weather widgets (all visible weather widgets)
 *   4. Assigned roommate widget (interactive)
 *   5. All devices in explicitly assigned rooms (interactive, deduplicated)
 *   6. All additionally assigned individual devices (interactive, deduplicated)
 */
export function resolveUserAllowedDevices(options: {
  profile: UserAccessProfile;
  devices: Record<string, FhemDevice>;
  visibleDeviceIds: readonly string[];
  hiddenRooms?: readonly string[];
  hiddenDevices?: readonly string[];
  widgetTypeOverrides?: Record<string, WidgetType>;
  sensorKindOverrides?: Record<string, SensorKind>;
  roomOverrides?: Record<string, string[]>;
  aliasOverrides?: Record<string, string>;
}): ResolvedUserScope {
  const {
    profile,
    devices,
    visibleDeviceIds,
    hiddenRooms = [],
    hiddenDevices = [],
    widgetTypeOverrides,
    sensorKindOverrides,
    roomOverrides,
    aliasOverrides,
  } = options;

  const hiddenRoomSet = buildLowerSet(hiddenRooms);
  const hiddenDeviceSet = buildLowerSet(hiddenDevices);

  const visibleDevices: FhemDevice[] = [];
  const lowerToDevice = new Map<string, FhemDevice>();
  for (const id of visibleDeviceIds) {
    const dev = devices[id];
    if (!dev) continue;
    const effRooms = getEffectiveRooms(dev, roomOverrides);
    const effectiveDev =
      effRooms === dev.rooms ? dev : { ...dev, rooms: effRooms };
    if (isDeviceHidden(effectiveDev, hiddenRoomSet, hiddenDeviceSet)) {
      continue;
    }
    visibleDevices.push(effectiveDev);
    lowerToDevice.set(dev.name.trim().toLowerCase(), effectiveDev);
  }

  // 1. Assigned roommate widget (allow resolving even if its room was hidden globally)
  let roommateDeviceId: string | null = null;
  const targetRoommate = profile.roommateDevice.trim().toLowerCase();
  if (targetRoommate) {
    const direct =
      lowerToDevice.get(targetRoommate) ??
      Object.values(devices).find(
        (d) => !d.isSystemDevice && d.name.trim().toLowerCase() === targetRoommate
      );
    if (direct) {
      roommateDeviceId = direct.name;
    }
  }

  const seenControllable = new Set<string>();
  const controllableDeviceIds: string[] = [];
  const addControllable = (name: string) => {
    const key = name.trim().toLowerCase();
    if (seenControllable.has(key)) return;
    seenControllable.add(key);
    controllableDeviceIds.push(name);
  };

  if (roommateDeviceId) {
    addControllable(roommateDeviceId);
  }

  // 2. Visible Weather widgets (SYSTEM_SPEC.md Section 6 item 3)
  const weatherDevices = visibleDevices
    .filter((dev) => {
      if (dev.name === roommateDeviceId) return false;
      return resolveEffectiveWidgetType(dev, widgetTypeOverrides) === 'weather';
    })
    .sort((a, b) => {
      const labelA = aliasOverrides?.[a.name] || a.alias;
      const labelB = aliasOverrides?.[b.name] || b.alias;
      return labelA.localeCompare(labelB, undefined, { sensitivity: 'base' });
    });

  const weatherDeviceIds = weatherDevices.map((d) => d.name);
  const weatherDeviceSet = new Set(
    weatherDeviceIds.map((name) => name.trim().toLowerCase())
  );
  // Allow operating weather widgets that expose safe commands (e.g. `update` refresh)
  for (const dev of weatherDevices) {
    if (Object.keys(dev.possibleSets).length > 0) {
      addControllable(dev.name);
    }
  }

  // 3. Devices belonging to explicitly assigned rooms
  const canonicalRoomByLower = new Map<string, string>();
  for (const dev of visibleDevices) {
    for (const r of dev.rooms) {
      const clean = r.trim();
      if (!clean) continue;
      const lower = clean.toLowerCase();
      if (!canonicalRoomByLower.has(lower)) {
        canonicalRoomByLower.set(lower, clean);
      }
    }
  }

  const assignedRoomGroups: UserRoomGroup[] = [];
  const assignedRoomNames: string[] = [];
  const assignedRoomDevices: Record<string, string[]> = {};
  const seenRoomNames = new Set<string>();

  const sortByEffectiveAlias = (ids: string[]): string[] =>
    [...ids].sort((idA, idB) => {
      const labelA = aliasOverrides?.[idA] || devices[idA]?.alias || idA;
      const labelB = aliasOverrides?.[idB] || devices[idB]?.alias || idB;
      return labelA.localeCompare(labelB, undefined, {
        sensitivity: 'base',
        numeric: true,
      });
    });

  for (const rawRoom of profile.assignedRooms) {
    const cleanRoom = rawRoom.trim();
    if (!cleanRoom) continue;
    const roomLower = cleanRoom.toLowerCase();
    if (seenRoomNames.has(roomLower)) continue;
    seenRoomNames.add(roomLower);

    if (hiddenRoomSet.has(roomLower)) continue;

    const canonicalRoom = canonicalRoomByLower.get(roomLower) ?? cleanRoom;
    assignedRoomNames.push(canonicalRoom);

    const matchedRoomViewIds: string[] = [];
    const matchedDashboardIds: string[] = [];
    for (const dev of visibleDevices) {
      if (!dev.rooms.some((r) => r.trim().toLowerCase() === roomLower)) {
        continue;
      }
      matchedRoomViewIds.push(dev.name);

      if (
        dev.name === roommateDeviceId ||
        weatherDeviceSet.has(dev.name.trim().toLowerCase())
      ) {
        continue;
      }
      matchedDashboardIds.push(dev.name);
      addControllable(dev.name);
    }

    assignedRoomDevices[canonicalRoom] = sortByEffectiveAlias(matchedRoomViewIds);

    if (matchedDashboardIds.length > 0) {
      assignedRoomGroups.push({
        room: canonicalRoom,
        deviceIds: sortByEffectiveAlias(matchedDashboardIds),
      });
    }
  }

  assignedRoomNames.sort(compareRoomNames);
  assignedRoomGroups.sort((a, b) => compareRoomNames(a.room, b.room));

  // 4. Individually assigned devices (deduplicated against weather, roommate & assigned rooms)
  const extraDeviceIds: string[] = [];
  for (const rawDevice of profile.assignedDevices) {
    const key = rawDevice.trim().toLowerCase();
    if (!key || seenControllable.has(key) || weatherDeviceSet.has(key)) continue;
    const matched =
      lowerToDevice.get(key) ??
      Object.values(devices).find(
        (d) => !d.isSystemDevice && d.name.trim().toLowerCase() === key
      );
    if (matched) {
      extraDeviceIds.push(matched.name);
      addControllable(matched.name);
    }
  }
  const sortedExtraDeviceIds = sortByEffectiveAlias(extraDeviceIds);
  extraDeviceIds.splice(0, extraDeviceIds.length, ...sortedExtraDeviceIds);

  // 5b. If the user has any controllable multimedia player, allow operating linked 98_MediaList collections
  const hasControllableMultimedia = controllableDeviceIds.some((id) => {
    const dev = devices[id];
    return (
      Boolean(dev) &&
      resolveEffectiveWidgetType(dev, widgetTypeOverrides) === 'multimedia'
    );
  });
  if (hasControllableMultimedia) {
    for (const dev of Object.values(devices)) {
      if (dev.type.trim().toLowerCase() === 'medialist') {
        addControllable(dev.name);
      }
    }
  }

  // 5. Read-only sensors needed for Indoor Climate & Doors & Windows overview widgets
  const overviewSensorDeviceIds: string[] = [];
  for (const dev of visibleDevices) {
    const effType = resolveEffectiveWidgetType(dev, widgetTypeOverrides);
    const hasTemp =
      (effType === 'thermostat' || effType === 'sensor') &&
      getNonIndoorClimateReason(dev, effType, sensorKindOverrides?.[dev.name]) ===
        null &&
      findReadingValue(dev.readings, ['measured-temp', 'temperature']) !== null;
    const contactInfo = getOpenContactInfo(
      dev,
      effType,
      sensorKindOverrides?.[dev.name]
    );
    const isContact =
      contactInfo.contactState !== 'unknown' ||
      sensorKindOverrides?.[dev.name] === 'door' ||
      sensorKindOverrides?.[dev.name] === 'window';

    if (hasTemp || isContact) {
      overviewSensorDeviceIds.push(dev.name);
    }
  }

  // 5c. Read-only Energy widgets visible on the shared Energy & Cost Dashboard
  //     regardless of which FHEM room they are located in (read-only MQTT telemetry only).
  const energyWidgetDeviceIds: string[] = [];
  for (const dev of Object.values(devices)) {
    if (resolveEffectiveWidgetType(dev, widgetTypeOverrides) === 'energy') {
      energyWidgetDeviceIds.push(dev.name);
    }
  }

  const mqttReadableSet = new Set<string>([
    ...weatherDeviceIds,
    ...controllableDeviceIds,
    ...overviewSensorDeviceIds,
    ...energyWidgetDeviceIds,
  ]);

  return {
    weatherDeviceIds,
    roommateDeviceId,
    assignedRoomGroups,
    assignedRoomNames,
    assignedRoomDevices,
    extraDeviceIds,
    controllableDeviceIds,
    controllableDeviceSet: new Set(
      controllableDeviceIds.map((d) => d.trim().toLowerCase())
    ),
    overviewSensorDeviceIds,
    mqttReadableDeviceIds: Array.from(mqttReadableSet),
  };
}

export function canOperateDevice(
  deviceName: string,
  role: UserRole | null | undefined,
  allowedControllableSet?: ReadonlySet<string>
): boolean {
  if (role === 'Admin') return true;
  if (role !== 'User' || !allowedControllableSet) return false;
  return allowedControllableSet.has(deviceName.trim().toLowerCase());
}

/**
 * Generates least-privilege Eclipse Mosquitto Dynamic Security ACL rules for
 * a user profile (`Admin` or `User`).
 *
 * For `User`:
 * - Explicitly denies writes to `<prefix>/_homepulse/set/#` and `$CONTROL/#`
 *   so Users can NEVER alter shared device configs, widget mappings, aliases,
 *   room assignments, or user accounts at the broker layer.
 * - Grants read-only subscribe/receive on shared config, own profile, weather
 *   widgets, and relevant climate/contact overview sensors.
 * - Grants command publish (`publishClientSend`) ONLY on `/set` and `/set/+`
 *   of operable visible devices (weather refresh where supported, assigned
 *   roommate, assigned rooms' devices, and individual devices).
 */
export function buildDynamicSecurityRoleAcls(options: {
  profile: UserAccessProfile;
  topicPrefix: string;
  stateSetStyle?: MqttStateSetStyle;
  controllableDeviceNames: readonly string[];
  readableDeviceNames: readonly string[];
}): DynSecAclRule[] {
  const prefix = normalizeTopicPrefix(options.topicPrefix);
  const { profile, controllableDeviceNames, readableDeviceNames } = options;

  if (profile.role === 'Admin') {
    return [
      { acltype: 'subscribePattern', topic: `${prefix}/#`, allow: true, priority: 10 },
      { acltype: 'publishClientReceive', topic: `${prefix}/#`, allow: true, priority: 10 },
      { acltype: 'publishClientSend', topic: `${prefix}/+/set`, allow: true, priority: 10 },
      { acltype: 'publishClientSend', topic: `${prefix}/+/set/+`, allow: true, priority: 10 },
      {
        acltype: 'publishClientSend',
        topic: `${prefix}/_homepulse/set/#`,
        allow: true,
        priority: 20,
      },
      {
        acltype: 'publishClientSend',
        topic: `${prefix}/_homepulse/state/abs/#`,
        allow: true,
        priority: 20,
      },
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
    ];
  }

  // Strictly scoped least-privilege ACLs for `User` role
  const sharedConfigTopic = buildSharedConfigTopic(prefix);
  const ownProfileTopic = buildUserProfileTopic(prefix, profile.username);
  const absStateWildcardTopic = buildAbsStateWildcardTopic(prefix);

  const rules: DynSecAclRule[] = [
    // Explicit high-priority denies on admin/config namespaces
    {
      acltype: 'publishClientSend',
      topic: `${prefix}/_homepulse/#`,
      allow: false,
      priority: 100,
    },
    {
      acltype: 'publishClientSend',
      topic: '$CONTROL/#',
      allow: false,
      priority: 100,
    },
    {
      acltype: 'subscribePattern',
      topic: '$CONTROL/#',
      allow: false,
      priority: 100,
    },
    // Read-only access to shared UI config, own user access profile, and retained ABS Cast state
    {
      acltype: 'subscribeLiteral',
      topic: sharedConfigTopic,
      allow: true,
      priority: 20,
    },
    {
      acltype: 'publishClientReceive',
      topic: sharedConfigTopic,
      allow: true,
      priority: 20,
    },
    {
      acltype: 'subscribeLiteral',
      topic: ownProfileTopic,
      allow: true,
      priority: 20,
    },
    {
      acltype: 'publishClientReceive',
      topic: ownProfileTopic,
      allow: true,
      priority: 20,
    },
    {
      acltype: 'subscribePattern',
      topic: absStateWildcardTopic,
      allow: true,
      priority: 20,
    },
    {
      acltype: 'publishClientReceive',
      topic: absStateWildcardTopic,
      allow: true,
      priority: 20,
    },
  ];

  const uniqueRead = Array.from(
    new Set(readableDeviceNames.map((d) => d.trim()).filter(Boolean))
  );
  for (const dev of uniqueRead) {
    rules.push(
      {
        acltype: 'subscribePattern',
        topic: `${prefix}/${dev}/+`,
        allow: true,
        priority: 10,
      },
      {
        acltype: 'publishClientReceive',
        topic: `${prefix}/${dev}/+`,
        allow: true,
        priority: 10,
      }
    );
  }

  const uniqueControl = Array.from(
    new Set(controllableDeviceNames.map((d) => d.trim()).filter(Boolean))
  );
  for (const dev of uniqueControl) {
    // Allow both bare `<prefix>/<dev>/set` and parameterized `<prefix>/<dev>/set/+`
    rules.push(
      {
        acltype: 'publishClientSend',
        topic: `${prefix}/${dev}/set`,
        allow: true,
        priority: 15,
      },
      {
        acltype: 'publishClientSend',
        topic: `${prefix}/${dev}/set/+`,
        allow: true,
        priority: 15,
      }
    );
  }

  return rules;
}
