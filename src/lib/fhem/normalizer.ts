import type {
  DeviceCategory,
  FhemDevice,
  FhemJsonList2Response,
  FhemRawDevice,
  FhemReading,
  NormalizedDiscovery,
} from '../../types/fhem';
import { parsePossibleSets } from './parsePossibleSets';
import { isEnergyReadingsSignature } from './energy';
import { classifyCategory, classifyWidgetType } from './widgetMapper';

const SYSTEM_FHEM_TYPES = new Set([
  'Global',
  'FHEMWEB',
  'FileLog',
  'autocreate',
  'eventTypes',
  'notify',
  'at',
  'DOIF',
  'DOIFtools',
  'MQTT2_CLIENT',
  'MQTT2_SERVER',
  'MQTT_GENERIC_BRIDGE',
  'telnet',
  'DbLog',
  'SVG',
  'weblink',
  'configDB',
  'FHEM2FHEM',
  'HMLAN',
  'HMUARTLGW',
  'CUL',
  'VCCU',
  'ACTIONDETECTOR',
  'allowed',
  'FhemTestUtils',
]);

const ALL_CATEGORIES: DeviceCategory[] = [
  'lighting',
  'climate',
  'power',
  'security',
  'shading',
  'media',
  'sensors',
  'other',
];

export const UNASSIGNED_ROOM = 'Unsorted';

/**
 * Natural, case-insensitive alphabetical comparator for FHEM room names.
 * Always places `Unsorted` at the end of any room list.
 */
export function compareRoomNames(a: string, b: string): number {
  const cleanA = a.trim();
  const cleanB = b.trim();
  if (cleanA === UNASSIGNED_ROOM && cleanB === UNASSIGNED_ROOM) return 0;
  if (cleanA === UNASSIGNED_ROOM) return 1;
  if (cleanB === UNASSIGNED_ROOM) return -1;
  return cleanA.localeCompare(cleanB, undefined, {
    sensitivity: 'base',
    numeric: true,
  });
}

function parseRooms(roomAttr?: string): string[] {
  if (!roomAttr || !roomAttr.trim()) return [];
  return roomAttr
    .split(',')
    .map((r) => r.trim())
    .filter((r) => r.length > 0 && r.toLowerCase() !== 'hidden');
}

function detectSystemDevice(raw: FhemRawDevice, fhemType: string): boolean {
  if (raw.Name === 'global') return true;
  const roomAttr = (raw.Attributes?.room || '').trim().toLowerCase();
  if (roomAttr === 'hidden' || roomAttr === 'system') return true;
  const genericType = (raw.Attributes?.genericDeviceType || '').trim().toLowerCase();
  // Exempt DOIF counter-statistics devices (FHEM Wiki di_counter / di_counter_new)
  // so energy statistics cards appear directly in rooms & categories without toggling system devices.
  if (fhemType === 'DOIF') {
    const rawReadings = raw.Readings ?? {};
    const keys = Object.keys(rawReadings);
    if (
      genericType === 'energy' ||
      genericType === 'meter' ||
      isEnergyReadingsSignature(keys)
    ) {
      return false;
    }
  }
  if (SYSTEM_FHEM_TYPES.has(fhemType)) return true;
  return false;
}

export function normalizeFhemDevice(raw: FhemRawDevice): FhemDevice {
  const attributes = raw.Attributes ?? {};
  const internals = raw.Internals ?? {};
  const fhemType = internals.TYPE || 'Unknown';
  const possibleSetsRaw = raw.PossibleSets || '';
  const possibleSets = parsePossibleSets(possibleSetsRaw);

  const readings: Record<string, FhemReading> = {};
  if (raw.Readings) {
    for (const [key, entry] of Object.entries(raw.Readings)) {
      readings[key] = {
        value: entry?.Value ?? '',
        time: entry?.Time ?? '',
      };
    }
  }

  const internalsType =
    internals.type?.trim() ||
    internals.FHEMPYTYPE?.trim() ||
    internals.PYTHONTYPE?.trim() ||
    undefined;
  const rooms = parseRooms(attributes.room);
  const widgetType = classifyWidgetType(
    possibleSets,
    readings,
    attributes,
    fhemType,
    internalsType
  );
  const category = classifyCategory(
    widgetType,
    possibleSets,
    readings,
    attributes,
    fhemType,
    raw.Name
  );

  return {
    name: raw.Name,
    alias: attributes.alias?.trim() || raw.Name,
    type: fhemType,
    rooms,
    group: attributes.group?.trim() || '',
    icon: attributes.icon?.trim(),
    genericDeviceType: attributes.genericDeviceType?.trim(),
    possibleSetsRaw,
    possibleSets,
    readings,
    attributes,
    internalsState: internals.STATE ?? readings.state?.value ?? '',
    internalsDef: internals.DEF?.trim() || undefined,
    internalsType,
    internalsModelId: internals.modelid?.trim() || undefined,
    internalsModel:
      internals.MODEL?.trim() || internals.model?.trim() || undefined,
    internalsHost: internals.HOST?.trim() || undefined,
    internalsWanType: internals.WAN_ACCESS_TYPE?.trim() || undefined,
    internalsStatus: internals.STATUS?.trim() || undefined,
    widgetType,
    category,
    isSystemDevice: detectSystemDevice(raw, fhemType),
  };
}

/**
 * Normalizes an FHEM jsonlist2 response into a flat Record<string, FhemDevice>
 * along with stable structural indices (rooms, categories) so live MQTT reading
 * updates never force structural re-renders.
 */
export function normalizeJsonList2(
  payload: FhemJsonList2Response
): NormalizedDiscovery {
  const devices: Record<string, FhemDevice> = {};
  const deviceIds: string[] = [];
  const visibleDeviceIds: string[] = [];
  const roomMap = new Map<string, string[]>();
  const categoryIndex: Record<DeviceCategory, string[]> = {
    lighting: [],
    climate: [],
    power: [],
    security: [],
    shading: [],
    media: [],
    sensors: [],
    other: [],
  };

  const results = Array.isArray(payload.Results) ? payload.Results : [];
  const normalizedList = results
    .filter((entry) => entry && typeof entry.Name === 'string' && entry.Name.length > 0)
    .map(normalizeFhemDevice)
    .sort((a, b) =>
      a.alias.localeCompare(b.alias, undefined, {
        sensitivity: 'base',
        numeric: true,
      })
    );

  for (const device of normalizedList) {
    devices[device.name] = device;
    deviceIds.push(device.name);

    if (!device.isSystemDevice) {
      visibleDeviceIds.push(device.name);

      const targetRooms =
        device.rooms.length > 0 ? device.rooms : [UNASSIGNED_ROOM];
      for (const room of targetRooms) {
        const list = roomMap.get(room) ?? [];
        list.push(device.name);
        roomMap.set(room, list);
      }

      categoryIndex[device.category].push(device.name);
    }
  }

  const rooms = Array.from(roomMap.keys()).sort(compareRoomNames);

  const roomIndex: Record<string, string[]> = {};
  for (const room of rooms) {
    roomIndex[room] = roomMap.get(room) ?? [];
  }

  // Ensure all category keys exist
  for (const cat of ALL_CATEGORIES) {
    if (!categoryIndex[cat]) categoryIndex[cat] = [];
  }

  return {
    devices,
    deviceIds,
    visibleDeviceIds,
    rooms,
    roomIndex,
    categoryIndex,
  };
}
