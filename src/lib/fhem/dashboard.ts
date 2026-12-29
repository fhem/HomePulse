import type {
  FhemDevice,
  IndoorClimateTempSource,
  SensorKind,
  WidgetType,
} from '../../types/fhem';
import {
  detectSensorKind,
  findReadingValue,
  getThermostatMeta,
  parseNumericReading,
  resolveEffectiveWidgetType,
} from './widgetMapper';

const RESIDENT_FHEM_TYPES = new Set(['residents', 'roommate', 'guest']);

const OUTDOOR_ROOM_PATTERN =
  /(garten|garden|outdoor|au[ßs]{1,2}en|aussen|outside|drau[ßs]{1,2}en|draussen|balkon|balcony|terrasse|terrace|patio|carport|einfahrt|driveway|weather|wetter|vorgarten|frontyard|backyard)/i;

const OUTDOOR_META_STRONG_PATTERN =
  /(outdoor|au[ßs]{1,2}en|aussen|outside|drau[ßs]{1,2}en|draussen|wetter|weather|ext(ernal)?[_ -]?temp|out[_ -]?temp|aussentemp|außentemp|garten|garden|vorgarten|carport|nordseite|s(ü|ue)dseite|westseite|ostseite)/i;

const OUTDOOR_META_AREA_PATTERN =
  /(balkon|balcony|terrasse|terrace|patio)(?!n?[\s_-]?(t(ü|ue)r|door|fenster|window|rolll?aden|jalousie|raffstore))/i;

const COOLING_APPLIANCE_PATTERN =
  /(freezer|gefrier|tiefk(ü|ue)hl|k(ü|ue)hlschrank|k(ü|ue)hltruhe|k(ü|ue)hlbox|k(ü|ue)hlfach|fridge|refrigerator|wine[\s_-]?cooler|weink(ü|ue)hl|eisschrank|eistruhe|frostschrank|truhe|(?:^|[\s._/-])tk(?:\d*|[\s._/-]|$))/i;

const NON_ROOM_PROBE_PATTERN =
  /(aquarium|terrarium|pool|teich|pond|zisterne|cistern|warmwasser|boiler|vorlauf|r(ü|ue)cklauf|pufferspeicher|heizkessel|solarkollektor|sauna|backofen|grill|smoker|server[\s_-]?rack)/i;

const OUTDOOR_TEMP_READING_KEYS = [
  'outsideTemp',
  'outdoorTemp',
  'outdoor_temperature',
  'outside_temperature',
  'aussentemperatur',
  'außentemperatur',
  'aussentemp',
  'außentemp',
  'temp_outside',
  'temp_outdoor',
  'tempOutside',
  'tempOutdoor',
];

const TEMPERATURE_READING_KEYS = [
  ...OUTDOOR_TEMP_READING_KEYS,
  'measured-temp',
  'temperature',
  'temp',
  'temp_c',
  'local_temperature',
  'ambientTemp',
];

export interface DashboardSelectionOptions {
  visibleDevices: FhemDevice[];
  visibleDevicesMap: Record<string, FhemDevice>;
  widgetTypeOverrides?: Record<string, WidgetType>;
  sensorKindOverrides?: Record<string, SensorKind>;
  dashboardDevices: string[];
  showResidents: boolean;
  showWeatherOutdoor: boolean;
  showActive: boolean;
  activeCandidateIds: string[];
  maxActiveDevices?: number;
}

export interface DashboardDeviceSelection {
  /** All matched resident/roommate devices (independent of showResidents toggle) */
  matchedResidentIds: string[];
  /** All matched weather & outdoor temperature devices (independent of showWeatherOutdoor toggle) */
  matchedWeatherOutdoorIds: string[];
  /** Resident/roommate devices displayed on the dashboard */
  residentIds: string[];
  /** Weather & outdoor temperature devices displayed on the dashboard */
  weatherOutdoorIds: string[];
  /** Explicitly pinned devices displayed in Pinned Devices (deduplicated against visible auto sections) */
  pinnedIds: string[];
  /** All currently visible explicitly pinned devices in user order */
  resolvedPinnedIds: string[];
  /** Currently active lights/switches (deduplicated against sections above) */
  activeIds: string[];
}

export function isResidentOrRoommateDevice(
  device: FhemDevice,
  widgetTypeOverrides?: Record<string, WidgetType>
): boolean {
  const effectiveType = resolveEffectiveWidgetType(device, widgetTypeOverrides);
  if (effectiveType === 'presence') return true;
  if (widgetTypeOverrides?.[device.name]) return false;
  return RESIDENT_FHEM_TYPES.has(device.type.trim().toLowerCase());
}

export function isOutdoorDevice(device: FhemDevice): boolean {
  if (device.rooms.some((r) => OUTDOOR_ROOM_PATTERN.test(r))) {
    return true;
  }

  if (findReadingValue(device.readings, OUTDOOR_TEMP_READING_KEYS) !== null) {
    return true;
  }

  const meta = [device.name, device.alias, device.group]
    .filter(Boolean)
    .join(' ');
  if (OUTDOOR_META_STRONG_PATTERN.test(meta)) {
    return true;
  }

  return OUTDOOR_META_AREA_PATTERN.test(meta);
}

export function hasTemperatureReading(device: FhemDevice): boolean {
  return findReadingValue(device.readings, TEMPERATURE_READING_KEYS) !== null;
}

export type NonIndoorClimateReason =
  | 'weather'
  | 'outdoor'
  | 'cooling'
  | 'appliance'
  | 'water';

export function isCoolingApplianceDevice(device: FhemDevice): boolean {
  const haystack = [
    device.name,
    device.alias,
    device.group,
    ...device.rooms,
  ]
    .filter(Boolean)
    .join(' ');
  return COOLING_APPLIANCE_PATTERN.test(haystack);
}

/**
 * Returns a non-null reason if a device does not represent ambient indoor
 * living-space climate (e.g. weather stations, outdoor sensors, freezers,
 * refrigerators, water leak sensors, or water/boiler/aquarium probes).
 */
export function getNonIndoorClimateReason(
  device: FhemDevice,
  effectiveWidgetType?: WidgetType,
  sensorKindOverride?: SensorKind
): NonIndoorClimateReason | null {
  const type = effectiveWidgetType ?? device.widgetType;
  if (type === 'weather') {
    return 'weather';
  }
  if (type === 'sensor') {
    const sensorKind = sensorKindOverride ?? detectSensorKind(device);
    if (sensorKind === 'water') {
      return 'water';
    }
    if (sensorKind === 'appliance') {
      return 'appliance';
    }
  }
  if (isCoolingApplianceDevice(device)) {
    return 'cooling';
  }
  if (isOutdoorDevice(device)) {
    return 'outdoor';
  }
  const haystack = [
    device.name,
    device.alias,
    device.group,
    ...device.rooms,
  ]
    .filter(Boolean)
    .join(' ');
  if (NON_ROOM_PROBE_PATTERN.test(haystack)) {
    return 'appliance';
  }
  return null;
}

export function isWeatherOrOutdoorTempDevice(
  device: FhemDevice,
  widgetTypeOverrides?: Record<string, WidgetType>,
  sensorKindOverrides?: Record<string, SensorKind>
): boolean {
  const effectiveType = resolveEffectiveWidgetType(device, widgetTypeOverrides);
  if (effectiveType === 'weather') {
    return true;
  }
  if (effectiveType !== 'sensor') {
    return false;
  }
  const sensorKind =
    sensorKindOverrides?.[device.name] ?? detectSensorKind(device);
  if (
    sensorKind === 'door' ||
    sensorKind === 'window' ||
    sensorKind === 'water' ||
    sensorKind === 'appliance'
  ) {
    return false;
  }
  if (isCoolingApplianceDevice(device)) {
    return false;
  }
  return isOutdoorDevice(device) && hasTemperatureReading(device);
}

function residentSortPriority(device: FhemDevice): number {
  const t = device.type.trim().toLowerCase();
  if (t === 'residents') return 0;
  if (t === 'roommate') return 1;
  if (t === 'guest') return 2;
  return 3;
}

function compareByAlias(a: FhemDevice, b: FhemDevice): number {
  return a.alias.localeCompare(b.alias, undefined, { sensitivity: 'base' });
}

export function selectDashboardDevices(
  options: DashboardSelectionOptions
): DashboardDeviceSelection {
  const {
    visibleDevices,
    visibleDevicesMap,
    widgetTypeOverrides,
    sensorKindOverrides,
    dashboardDevices,
    showResidents,
    showWeatherOutdoor,
    showActive,
    activeCandidateIds,
    maxActiveDevices = 6,
  } = options;

  const matchedResidents: FhemDevice[] = [];
  const matchedWeather: FhemDevice[] = [];
  const matchedOutdoorTemp: FhemDevice[] = [];

  for (const dev of visibleDevices) {
    if (isResidentOrRoommateDevice(dev, widgetTypeOverrides)) {
      matchedResidents.push(dev);
      continue;
    }

    const effectiveType = resolveEffectiveWidgetType(dev, widgetTypeOverrides);
    if (effectiveType === 'weather') {
      matchedWeather.push(dev);
    } else if (
      isWeatherOrOutdoorTempDevice(
        dev,
        widgetTypeOverrides,
        sensorKindOverrides
      )
    ) {
      matchedOutdoorTemp.push(dev);
    }
  }

  matchedResidents.sort((a, b) => {
    const diff = residentSortPriority(a) - residentSortPriority(b);
    return diff !== 0 ? diff : compareByAlias(a, b);
  });
  matchedWeather.sort(compareByAlias);
  matchedOutdoorTemp.sort(compareByAlias);

  const matchedResidentIds = matchedResidents.map((d) => d.name);
  const matchedWeatherOutdoorIds = [
    ...matchedWeather.map((d) => d.name),
    ...matchedOutdoorTemp.map((d) => d.name),
  ];

  const residentIds = showResidents ? matchedResidentIds : [];
  const weatherOutdoorIds = showWeatherOutdoor ? matchedWeatherOutdoorIds : [];

  const shownOnDashboard = new Set<string>([
    ...residentIds,
    ...weatherOutdoorIds,
  ]);

  // Case-insensitive lookup for explicitly pinned dashboard devices
  const lowerToCanonical = new Map<string, string>();
  for (const id of Object.keys(visibleDevicesMap)) {
    lowerToCanonical.set(id.trim().toLowerCase(), id);
  }

  const resolvedPinnedIds: string[] = [];
  const pinnedIds: string[] = [];
  const seenPinned = new Set<string>();

  for (const rawName of dashboardDevices) {
    const canonical = lowerToCanonical.get(rawName.trim().toLowerCase());
    if (!canonical || seenPinned.has(canonical)) continue;
    seenPinned.add(canonical);
    resolvedPinnedIds.push(canonical);
    if (!shownOnDashboard.has(canonical)) {
      pinnedIds.push(canonical);
      shownOnDashboard.add(canonical);
    }
  }

  const activeIds = showActive
    ? activeCandidateIds
        .filter((id) => !shownOnDashboard.has(id))
        .slice(0, maxActiveDevices)
    : [];

  return {
    matchedResidentIds,
    matchedWeatherOutdoorIds,
    residentIds,
    weatherOutdoorIds,
    pinnedIds,
    resolvedPinnedIds,
    activeIds,
  };
}

export interface IndoorClimateOverviewOptions {
  visibleDevices: FhemDevice[];
  widgetTypeOverrides?: Record<string, WidgetType>;
  sensorKindOverrides?: Record<string, SensorKind>;
  climateAlertIgnoredDevices?: string[];
  tempSource?: IndoorClimateTempSource;
}

export interface IndoorClimateOverview {
  avgTemp: number | null;
  tempCount: number;
  heatingCount: number;
}

/**
 * Computes the Indoor Climate KPI overview metrics for the Home Dashboard.
 * Defaults to averaging temperatures measured exclusively by thermostats
 * (`thermostats_only`), and optionally includes all indoor climate sensors
 * when configured to `all_indoor_sensors` by an administrator.
 */
export function computeIndoorClimateOverview(
  options: IndoorClimateOverviewOptions
): IndoorClimateOverview {
  const {
    visibleDevices,
    widgetTypeOverrides,
    sensorKindOverrides,
    climateAlertIgnoredDevices = [],
    tempSource = 'thermostats_only',
  } = options;

  const ignoredClimateSet = new Set(
    climateAlertIgnoredDevices
      .map((name) => name.trim().toLowerCase())
      .filter(Boolean)
  );

  const indoorTemps: number[] = [];
  let heatingCount = 0;

  for (const dev of visibleDevices) {
    const effectiveType = resolveEffectiveWidgetType(dev, widgetTypeOverrides);
    if (effectiveType === 'thermostat') {
      const meta = getThermostatMeta(dev);
      if (
        meta.currentTemp !== null &&
        getNonIndoorClimateReason(dev, effectiveType) === null &&
        !ignoredClimateSet.has(dev.name.trim().toLowerCase())
      ) {
        indoorTemps.push(meta.currentTemp);
      }
      if (meta.valvePercent !== null && meta.valvePercent >= 10) {
        heatingCount += 1;
      }
    } else if (
      tempSource === 'all_indoor_sensors' &&
      effectiveType === 'sensor'
    ) {
      if (
        getNonIndoorClimateReason(
          dev,
          effectiveType,
          sensorKindOverrides?.[dev.name]
        ) === null &&
        !ignoredClimateSet.has(dev.name.trim().toLowerCase())
      ) {
        const t = findReadingValue(dev.readings, [
          'measured-temp',
          'temperature',
        ]);
        const num = parseNumericReading(t?.reading.value);
        if (num !== null) {
          indoorTemps.push(num);
        }
      }
    }
  }

  const avgTemp =
    indoorTemps.length > 0
      ? indoorTemps.reduce((a, b) => a + b, 0) / indoorTemps.length
      : null;

  return {
    avgTemp,
    tempCount: indoorTemps.length,
    heatingCount,
  };
}
