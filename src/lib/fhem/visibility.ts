import type {
  DeviceCategory,
  FhemDevice,
  SensorKind,
  WidgetType,
} from '../../types/fhem';
import { compareRoomNames, UNASSIGNED_ROOM } from './normalizer';
import { categoryForWidgetOverride } from './widgetMapper';

export interface VisibilityFilterOptions {
  hiddenRooms: string[];
  hiddenDevices: string[];
  showSystemDevices?: boolean;
  widgetTypeOverrides?: Record<string, WidgetType>;
  sensorKindOverrides?: Record<string, SensorKind>;
  roomOverrides?: Record<string, string[]>;
}

export interface VisibleInventory {
  visibleRooms: string[];
  visibleRoomIndex: Record<string, string[]>;
  visibleCategoryIndex: Record<DeviceCategory, string[]>;
  visibleDeviceIds: string[];
  allVisibleDeviceIds: string[];
  visibleDevicesMap: Record<string, FhemDevice>;
  hiddenRoomSet: Set<string>;
  hiddenDeviceSet: Set<string>;
  hiddenDeviceCount: number;
  hiddenRoomCount: number;
}

export function buildLowerSet(values: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const v of values) {
    const clean = v.trim().toLowerCase();
    if (clean) out.add(clean);
  }
  return out;
}

export function isRoomHidden(room: string, hiddenRoomSet: Set<string>): boolean {
  return hiddenRoomSet.has(room.trim().toLowerCase());
}

/**
 * A device is hidden if its FHEM name is explicitly listed in `hiddenDevices`
 * OR if every room it belongs to is listed in `hiddenRooms`.
 * Multi-room devices remain visible in any non-hidden room.
 */
export function isDeviceHidden(
  device: FhemDevice,
  hiddenRoomSet: Set<string>,
  hiddenDeviceSet: Set<string>
): boolean {
  if (hiddenDeviceSet.has(device.name.trim().toLowerCase())) {
    return true;
  }
  if (hiddenRoomSet.size === 0) {
    return false;
  }
  const effectiveRooms =
    device.rooms.length > 0 ? device.rooms : [UNASSIGNED_ROOM];
  return effectiveRooms.every((room) => isRoomHidden(room, hiddenRoomSet));
}

export function computeVisibleInventory(
  devices: Record<string, FhemDevice>,
  deviceIds: string[],
  baseVisibleDeviceIds: string[],
  rooms: string[],
  roomIndex: Record<string, string[]>,
  categoryIndex: Record<DeviceCategory, string[]>,
  options: VisibilityFilterOptions
): VisibleInventory {
  const hiddenRoomSet = buildLowerSet(options.hiddenRooms);
  const hiddenDeviceSet = buildLowerSet(options.hiddenDevices);
  const roomOverrides = options.roomOverrides;
  const hasRoomOverrides = Boolean(
    roomOverrides && Object.keys(roomOverrides).length > 0
  );

  const visibleDeviceIds: string[] = [];
  const visibleDevicesMap: Record<string, FhemDevice> = {};

  for (const id of baseVisibleDeviceIds) {
    const dev = devices[id];
    if (!dev) continue;
    const overrideRooms = roomOverrides?.[dev.name];
    const effectiveDev =
      overrideRooms && overrideRooms.length > 0
        ? { ...dev, rooms: overrideRooms }
        : dev;
    if (!isDeviceHidden(effectiveDev, hiddenRoomSet, hiddenDeviceSet)) {
      visibleDeviceIds.push(id);
      visibleDevicesMap[id] = effectiveDev;
    }
  }

  const allVisibleDeviceIds: string[] = options.showSystemDevices
    ? deviceIds.filter((id) => {
        const dev = devices[id];
        if (!dev) return false;
        const overrideRooms = roomOverrides?.[dev.name];
        const effectiveDev =
          overrideRooms && overrideRooms.length > 0
            ? { ...dev, rooms: overrideRooms }
            : dev;
        return !isDeviceHidden(effectiveDev, hiddenRoomSet, hiddenDeviceSet);
      })
    : visibleDeviceIds;

  const visibleRooms: string[] = [];
  const visibleRoomIndex: Record<string, string[]> = {};
  let hiddenRoomCount = 0;

  if (hasRoomOverrides) {
    const rebuiltRoomMap = new Map<string, string[]>();
    for (const id of visibleDeviceIds) {
      const dev = visibleDevicesMap[id];
      if (!dev) continue;
      const targetRooms =
        dev.rooms.length > 0 ? dev.rooms : [UNASSIGNED_ROOM];
      for (const room of targetRooms) {
        if (isRoomHidden(room, hiddenRoomSet)) continue;
        const list = rebuiltRoomMap.get(room) ?? [];
        list.push(id);
        rebuiltRoomMap.set(room, list);
      }
    }
    for (const room of rooms) {
      if (isRoomHidden(room, hiddenRoomSet)) hiddenRoomCount += 1;
    }
    const sortedRooms = Array.from(rebuiltRoomMap.keys()).sort(compareRoomNames);
    for (const room of sortedRooms) {
      visibleRooms.push(room);
      visibleRoomIndex[room] = rebuiltRoomMap.get(room) ?? [];
    }
  } else {
    const sortedInputRooms = [...rooms].sort(compareRoomNames);
    for (const room of sortedInputRooms) {
      if (isRoomHidden(room, hiddenRoomSet)) {
        hiddenRoomCount += 1;
        continue;
      }
      const filteredIds = (roomIndex[room] ?? []).filter((id) => {
        const dev = devices[id];
        return dev ? !hiddenDeviceSet.has(dev.name.trim().toLowerCase()) : false;
      });
      if (filteredIds.length > 0) {
        visibleRooms.push(room);
        visibleRoomIndex[room] = filteredIds;
      }
    }
  }

  const visibleCategoryIndex: Record<DeviceCategory, string[]> = {
    lighting: [],
    climate: [],
    power: [],
    security: [],
    shading: [],
    media: [],
    sensors: [],
    other: [],
  };

  const overrides = options.widgetTypeOverrides;
  const sensorOverrides = options.sensorKindOverrides;
  const hasWidgetOverrides = Boolean(
    overrides && Object.keys(overrides).length > 0
  );
  const hasSensorOverrides = Boolean(
    sensorOverrides && Object.keys(sensorOverrides).length > 0
  );

  if (hasWidgetOverrides || hasSensorOverrides) {
    for (const id of visibleDeviceIds) {
      const dev = visibleDevicesMap[id];
      if (!dev) continue;
      const overrideType = overrides?.[dev.name];
      const sensorOverride = sensorOverrides?.[dev.name];
      const effectiveType = overrideType ?? dev.widgetType;
      let effectiveCategory = overrideType
        ? categoryForWidgetOverride(overrideType, dev.category, sensorOverride)
        : dev.category;
      if (effectiveType === 'sensor' && sensorOverride) {
        if (
          sensorOverride === 'door' ||
          sensorOverride === 'window' ||
          sensorOverride === 'motion' ||
          sensorOverride === 'water'
        ) {
          effectiveCategory = 'security';
        } else if (sensorOverride === 'brightness') {
          effectiveCategory = 'sensors';
        }
      }
      visibleCategoryIndex[effectiveCategory].push(id);
    }
  } else {
    for (const cat of Object.keys(visibleCategoryIndex) as DeviceCategory[]) {
      visibleCategoryIndex[cat] = (categoryIndex[cat] ?? []).filter(
        (id) => Boolean(visibleDevicesMap[id])
      );
    }
  }

  return {
    visibleRooms,
    visibleRoomIndex,
    visibleCategoryIndex,
    visibleDeviceIds,
    allVisibleDeviceIds,
    visibleDevicesMap,
    hiddenRoomSet,
    hiddenDeviceSet,
    hiddenDeviceCount: Math.max(0, baseVisibleDeviceIds.length - visibleDeviceIds.length),
    hiddenRoomCount,
  };
}
