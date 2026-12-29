import type {
  BlindScaleMode,
  BlindScaleOverride,
  ButtonDisplayMode,
  DeviceCategory,
  FhemDevice,
  FhemReading,
  MqttStateSetStyle,
  ParsedSetCommand,
  PresenceState,
  SensorKind,
  ThermostatDisplayMode,
  WidgetType,
} from '../../types/fhem';
import { isEnergyDevice } from './energy';
import { isFritzSmartDevice } from './fritzSmart';
import {
  formatMediaDuration,
  getMultimediaMeta,
  isMultimediaDevice,
  type MultimediaDeviceKind,
  type MultimediaFavoriteOption,
  type MultimediaMeta,
  type MultimediaPlaybackState,
  type MultimediaSelectOption,
  type MultimediaSelector,
  type MultimediaSelectorKind,
  type MultimediaSpotifyMeta,
  type SpotifyDeviceOption,
  type SpotifyPlaylist,
  type SpotifySearchItem,
  type SpotifySearchType,
} from './multimedia';

export {
  formatMediaDuration,
  getMultimediaMeta,
  isMultimediaDevice,
  type MultimediaDeviceKind,
  type MultimediaFavoriteOption,
  type MultimediaMeta,
  type MultimediaPlaybackState,
  type MultimediaSelectOption,
  type MultimediaSelector,
  type MultimediaSelectorKind,
  type MultimediaSpotifyMeta,
  type SpotifyDeviceOption,
  type SpotifyPlaylist,
  type SpotifySearchItem,
  type SpotifySearchType,
};

export const PRESENCE_STATES: readonly PresenceState[] = [
  'home',
  'gotosleep',
  'asleep',
  'awoken',
  'absent',
  'gone',
];

export const ALL_WIDGET_TYPES: ReadonlyArray<{
  value: WidgetType;
  label: string;
  description: string;
}> = [
  { value: 'lamp', label: 'Lamp', description: 'On/Off, dimming, color temp & RGB' },
  { value: 'lightScene', label: 'LightScene', description: 'FHEM LightScene presets, cycling & save' },
  { value: 'switch', label: 'Switch', description: 'Binary On/Off toggle & power meter' },
  { value: 'button', label: 'Button', description: 'Momentary push-button & action pad' },
  { value: 'dimmer', label: 'Dimmer', description: 'Generic level / percentage slider' },
  { value: 'blind', label: 'Roller Blind', description: 'Shutter position, up/stop/down & tilt' },
  { value: 'lock', label: 'Door Lock', description: 'Smart lock (Nuki, KeyMatic) lock/unlock/unlatch' },
  { value: 'thermostat', label: 'Thermostat', description: 'Temperature setpoint, valve & mode' },
  { value: 'presence', label: 'Presence', description: 'RESIDENTS / ROOMMATE / GUEST states' },
  { value: 'weather', label: 'Weather', description: 'Atmospheric telemetry & forecast' },
  { value: 'multimedia', label: 'Multimedia', description: 'Media player, smart speaker, Cast, AVR & TV' },
  { value: 'fritzSmart', label: 'FRITZ!Box (FritzSmart)', description: 'AVM FRITZ!Box router, Wi-Fi, DSL/WAN, DECT, TAM, VPN & clients' },
  { value: 'energy', label: 'Energy & Meters', description: 'Minol eMonitoring, DOIF day/month/year counter stats & utility meters' },
  { value: 'asc', label: 'AutoShuttersControl', description: 'ASC summary table & global toggles' },
  { value: 'readingsGroup', label: 'ReadingsGroup', description: 'Composite FHEM readingsGroup table' },
  { value: 'sensor', label: 'Sensor', description: 'Read-only telemetry metrics' },
];

export const ALL_SENSOR_KINDS: ReadonlyArray<{
  value: SensorKind;
  label: string;
  description: string;
}> = [
  {
    value: 'brightness',
    label: 'Brightness Sensor',
    description: 'Illuminance / Lux light level sensor',
  },
  {
    value: 'motion',
    label: 'Motion Detector',
    description: 'PIR motion / occupancy / presence detector',
  },
  {
    value: 'door',
    label: 'Door Contact',
    description: 'Door magnetic / reed contact (open / closed)',
  },
  {
    value: 'window',
    label: 'Window Contact',
    description: 'Window handle / contact (open / tilted / closed)',
  },
  {
    value: 'water',
    label: 'Water Sensor',
    description: 'Water leak / flood detector (dry / damp / water detected)',
  },
  {
    value: 'appliance',
    label: 'Appliance Status',
    description: 'Dishwasher / washing machine status (off / on / dry) & devStateIcon',
  },
  {
    value: 'generic',
    label: 'Generic Sensor',
    description: 'Multi-metric telemetry (climate, CO₂, power, state)',
  },
];

export interface WidgetMqttSubscribeExample {
  command: string | null;
  snippet: string;
  description: string;
}

/**
 * Builds the widget-typical FHEM MQTT_GENERIC_BRIDGE `attr <device> mqttSubscribe`
 * statement matching the active State Command Topic style (`bare` vs `state`).
 */
export function getWidgetMqttSubscribeExample(
  deviceName: string,
  widgetType: WidgetType,
  stateSetStyle: MqttStateSetStyle = 'bare'
): WidgetMqttSubscribeExample {
  const dev = deviceName.trim() || '<DEVICE>';
  const stateStopic =
    stateSetStyle === 'state' ? '{"$base/set/state"}' : '{"$base/set"}';

  switch (widgetType) {
    case 'lamp': {
      const command = `attr ${dev} mqttSubscribe state:stopic=${stateStopic} pct|brightness|ct|rgb|effect:stopic={"$base/set/$name"}`;
      return {
        command,
        snippet: command,
        description:
          'Subscribes to on/off state commands plus dimming, color temperature, RGB, and effects.',
      };
    }
    case 'lightScene': {
      const command = `attr ${dev} mqttSubscribe state:stopic=${stateStopic} scene|save:stopic={"$base/set/$name"}`;
      return {
        command,
        snippet: command,
        description:
          'Subscribes to scene activation (scene), saving current device states (save), and nextScene/previousScene state commands.',
      };
    }
    case 'switch': {
      const command = `attr ${dev} mqttSubscribe state:stopic=${stateStopic}`;
      return {
        command,
        snippet: command,
        description: 'Subscribes to binary on/off/toggle state commands.',
      };
    }
    case 'button': {
      const command = `attr ${dev} mqttSubscribe state:stopic=${stateStopic} scene|preset|action:stopic={"$base/set/$name"}`;
      return {
        command,
        snippet: command,
        description:
          'Subscribes to momentary push-button triggers on state and optional scene/preset/action commands.',
      };
    }
    case 'dimmer': {
      const command = `attr ${dev} mqttSubscribe state:stopic=${stateStopic} pct|dim|brightness|level:stopic={"$base/set/$name"}`;
      return {
        command,
        snippet: command,
        description:
          'Subscribes to on/off state commands and generic level/percentage slider updates.',
      };
    }
    case 'blind': {
      const command = `attr ${dev} mqttSubscribe state:stopic=${stateStopic} position|pct|level|tilt|slat:stopic={"$base/set/$name"}`;
      return {
        command,
        snippet: command,
        description:
          'Subscribes to open/close/stop/my actions plus shutter position and slat tilt commands.',
      };
    }
    case 'lock': {
      const command = `attr ${dev} mqttSubscribe state:stopic=${stateStopic}`;
      return {
        command,
        snippet: command,
        description:
          'Subscribes to lock, unlock, and unlatch commands (Nuki / KeyMatic / smart locks).',
      };
    }
    case 'thermostat': {
      const command = `attr ${dev} mqttSubscribe desired-temp|desiredTemperature|controlMode|mode:stopic={"$base/set/$name"}`;
      return {
        command,
        snippet: command,
        description:
          'Subscribes to target temperature setpoint and heating control mode changes.',
      };
    }
    case 'presence': {
      const command = `attr ${dev} mqttSubscribe state:stopic=${stateStopic}`;
      return {
        command,
        snippet: command,
        description:
          'Subscribes to RESIDENTS / ROOMMATE / GUEST presence state changes (home, asleep, absent, …).',
      };
    }
    case 'asc': {
      const command = `attr ${dev} mqttSubscribe state:stopic=${stateStopic} ascEnable|controlShading|hardLockOut|partyMode|selfDefense|sunriseTimeWeHoliday|shutterASCenableToggle:stopic={"$base/set/$name"}`;
      return {
        command,
        snippet: command,
        description:
          'Subscribes to ASC timer actions plus global and per-shutter AutoShuttersControl toggles.',
      };
    }
    case 'weather': {
      const command = `attr ${dev} mqttSubscribe update:stopic={"$base/set/$name"}`;
      return {
        command,
        snippet: command,
        description:
          'Optional manual refresh trigger via update; weather readings stream automatically via globalPublish.',
      };
    }
    case 'multimedia': {
      const command = `attr ${dev} mqttSubscribe state:stopic=${stateStopic} volume|mute|playFavorite|preset|input|source|station|scene|startApp|transferPlayback|playPlaylistByName|search|speak|seek:stopic={"$base/set/$name"}`;
      return {
        command,
        snippet: command,
        description:
          'Subscribes to playback transport commands (play, pause, stop, prev, next, on, off, standby, volUp/volDown, startSpotify, quitApp) plus volume, mute, favorites/presets, sources/inputs, stations, scenes, apps, Spotify controls, and TTS speak.',
      };
    }
    case 'fritzSmart': {
      const command = `attr ${dev} mqttSubscribe state:stopic=${stateStopic} wlan|guestWlan|wlan2.4|wlan5|dect|macFilter|tam|enableVPNshare|energyMode|dnsFilter:stopic={"$base/set/$name"}`;
      return {
        command,
        snippet: command,
        description:
          'Subscribes to FRITZ!Box actions (update, rescanWLANneighbors, reboot) on state plus WLAN, Guest WLAN, 2.4/5 GHz bands, DECT, MAC filter, answering machine (tam), VPN share, energy mode, and DNS filter controls.',
      };
    }
    case 'energy': {
      const command = `attr ${dev} mqttSubscribe state:stopic=${stateStopic}`;
      return {
        command,
        snippet: command,
        description:
          'Optional manual refresh trigger (reread / update) on state; Minol eMonitoring and DOIF energy counter readings stream automatically via globalPublish.',
      };
    }
    case 'readingsGroup':
      return {
        command: null,
        snippet: `# ${dev} is a composite readingsGroup — no mqttSubscribe needed here.\n# Configure mqttSubscribe on the referenced target devices if using clickable commands.`,
        description:
          'Composite table view; readings stream via globalPublish and clickable commands target the underlying devices.',
      };
    case 'sensor':
      return {
        command: null,
        snippet: `# ${dev} is a read-only sensor — no mqttSubscribe needed.\n# Readings stream automatically via MQTT_GENERIC_BRIDGE globalPublish.`,
        description:
          'Read-only telemetry widget; no incoming mqttSubscribe attribute is required.',
      };
  }
}

export function resolveEffectiveWidgetType(
  device: FhemDevice,
  overrides?: Record<string, WidgetType>
): WidgetType {
  return overrides?.[device.name] ?? device.widgetType;
}

export function resolveButtonDisplayMode(
  deviceName: string,
  defaultMode: ButtonDisplayMode,
  overrides?: Record<string, ButtonDisplayMode>
): ButtonDisplayMode {
  return overrides?.[deviceName] ?? defaultMode;
}

export function resolveThermostatDisplayMode(
  deviceName: string,
  defaultMode: ThermostatDisplayMode,
  overrides?: Record<string, ThermostatDisplayMode>
): ThermostatDisplayMode {
  return overrides?.[deviceName] ?? defaultMode;
}

export const THERMOSTAT_DIAL_START_DEG = 135;
export const THERMOSTAT_DIAL_SWEEP_DEG = 270;

export function thermostatValueToDialAngle(
  value: number,
  min: number,
  max: number
): number {
  const span = max - min;
  if (!Number.isFinite(span) || span <= 0) {
    return THERMOSTAT_DIAL_START_DEG;
  }
  const clamped = Math.min(max, Math.max(min, value));
  const ratio = (clamped - min) / span;
  return THERMOSTAT_DIAL_START_DEG + ratio * THERMOSTAT_DIAL_SWEEP_DEG;
}

/**
 * Converts a pointer offset `(dx, dy)` relative to the circular dial center
 * into a clamped, step-snapped target temperature along the 270° arc.
 */
export function dialOffsetToThermostatValue(
  dx: number,
  dy: number,
  min: number,
  max: number,
  step: number
): number {
  const safeStep = step > 0 && Number.isFinite(step) ? step : 0.5;
  const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  const norm = (deg + 360) % 360;
  let rel = (norm - THERMOSTAT_DIAL_START_DEG + 360) % 360;
  if (rel > THERMOSTAT_DIAL_SWEEP_DEG) {
    // Bottom dead-zone (270..360): snap to whichever end of the arc is closer
    rel = rel < THERMOSTAT_DIAL_SWEEP_DEG + (360 - THERMOSTAT_DIAL_SWEEP_DEG) / 2
      ? THERMOSTAT_DIAL_SWEEP_DEG
      : 0;
  }
  const ratio = rel / THERMOSTAT_DIAL_SWEEP_DEG;
  const raw = min + ratio * (max - min);
  const clamped = Math.min(max, Math.max(min, raw));
  return Number((Math.round(clamped / safeStep) * safeStep).toFixed(1));
}

/**
 * Truncates long FHEM device names for compact widget cards while preserving
 * the full name for tooltips and the Inspect modal.
 */
export function formatShortDeviceName(name: string, maxLength = 24): string {
  const trimmed = name.trim();
  if (maxLength < 2 || trimmed.length <= maxLength) {
    return trimmed;
  }
  return `${trimmed.slice(0, maxLength - 1)}…`;
}

export function categoryForWidgetOverride(
  widgetType: WidgetType,
  fallbackCategory: DeviceCategory,
  sensorKindOverride?: SensorKind
): DeviceCategory {
  switch (widgetType) {
    case 'lamp':
    case 'lightScene':
    case 'dimmer':
      return 'lighting';
    case 'blind':
    case 'asc':
      return 'shading';
    case 'thermostat':
    case 'weather':
      return 'climate';
    case 'presence':
    case 'lock':
      return 'security';
    case 'multimedia':
      return 'media';
    case 'fritzSmart':
      return 'other';
    case 'energy':
    case 'switch':
      return 'power';
    case 'button':
      return fallbackCategory === 'sensors' ? 'other' : fallbackCategory;
    case 'sensor':
      if (
        sensorKindOverride === 'door' ||
        sensorKindOverride === 'window' ||
        sensorKindOverride === 'motion' ||
        sensorKindOverride === 'water'
      ) {
        return 'security';
      }
      return 'sensors';
    case 'readingsGroup':
      return fallbackCategory;
    default:
      return fallbackCategory;
  }
}

const LAMP_FHEM_TYPES = new Set([
  'huedevice',
  'yeelight',
  'wifilight',
  'milightdevice',
  'wled',
  'tradfri',
  'tuya_light',
]);

// FHEM device modules that represent both lights and read-only Zigbee sensors/remotes
const CONTROLLABLE_MIXED_LAMP_TYPES = new Set(['huedevice', 'tradfri']);

const LAMP_BRIGHTNESS_COMMANDS = [
  'pct',
  'brightness',
  'bri',
  'dim',
  'level',
];

const LAMP_CT_COMMANDS = [
  'ct',
  'color_temp',
  'colortemp',
  'kelvin',
];

const LAMP_RGB_COMMANDS = ['rgb', 'color', 'hex'];

const LAMP_EFFECT_COMMANDS = ['effect', 'scene', 'preset'];

const PRESENCE_STATE_SET = new Set<string>(PRESENCE_STATES);
const RESIDENT_FHEM_TYPES = new Set(['residents', 'roommate', 'guest']);
const WEATHER_FHEM_TYPES = new Set([
  'weather',
  'proplanta',
  'dwd_opendata',
  'openweather',
  'openweathermap',
  'weatherstation',
  'ks300',
  'ws3600',
  'hmwds100',
]);
const BLIND_FHEM_TYPES = new Set([
  'rollo',
  'somfy',
  'jarolift',
  'duofern',
  'siro',
  'tahoma',
  'raex',
  'elero',
  'velux',
  'klf200',
]);
const LOCK_FHEM_TYPES = new Set([
  'nukidevice',
  'nuki',
  'danalock',
  'keymatic',
]);

const BLIND_POSITION_COMMANDS = [
  'position',
  'pct',
  'level',
  'pos',
  'LEVEL',
  'dim',
];

const BLIND_TILT_COMMANDS = [
  'tilt',
  'slat',
  'slatLevel',
  'slat_position',
  'angle',
  'lamelle',
  'LEVEL_2',
];

const THERMOSTAT_SET_COMMANDS = [
  'desired-temp',
  'desiredTemperature',
  'target-temp',
  'targetTemperature',
  'occupied_heating_setpoint',
  'current_heating_setpoint',
  'setpoint',
];

const DIMMER_SET_COMMANDS = [
  'pct',
  'dim',
  'brightness',
  'level',
  'position',
  'bri',
];

const TEMP_READINGS = [
  'measured-temp',
  'temperature',
  'temp',
  'local_temperature',
  'ambientTemp',
];

const SETPOINT_READINGS = [
  'desired-temp',
  'desiredTemperature',
  'target-temp',
  'targetTemperature',
  'occupied_heating_setpoint',
  'current_heating_setpoint',
  'setpoint',
];

const VALVE_READINGS = [
  'actuator',
  'valveposition',
  'ValvePosition',
  'pi_heating_demand',
  'position',
];

const MODE_COMMANDS = ['controlMode', 'mode', 'system_mode', 'preset'];

export interface ThermostatMeta {
  setpointCommand: string;
  min: number;
  max: number;
  step: number;
  currentTemp: number | null;
  targetTemp: number | null;
  humidity: number | null;
  valvePercent: number | null;
  modeCommand: string | null;
  modeOptions: string[];
  currentMode: string | null;
  windowOpen: boolean;
}

export type ThermostatDeviationTone =
  | 'cold_strong'
  | 'cold'
  | 'target'
  | 'warm'
  | 'warm_strong'
  | 'unknown';

export interface ThermostatDeviationInfo {
  /** measured - desired (negative = colder than target, positive = warmer than target) */
  delta: number | null;
  tone: ThermostatDeviationTone;
  badgeLabel: string;
  statusLabel: string;
}

export function getThermostatDeviation(
  currentTemp: number | null,
  targetTemp: number | null
): ThermostatDeviationInfo {
  if (
    currentTemp === null ||
    targetTemp === null ||
    !Number.isFinite(currentTemp) ||
    !Number.isFinite(targetTemp)
  ) {
    return {
      delta: null,
      tone: 'unknown',
      badgeLabel: '—',
      statusLabel: 'Temperature deviation unavailable',
    };
  }

  const delta = Math.round((currentTemp - targetTemp) * 10) / 10;
  const absDelta = Math.abs(delta);
  const signedText =
    absDelta < 0.05
      ? '0.0 °C'
      : `${delta > 0 ? '+' : ''}${delta.toFixed(1)} °C`;

  if (absDelta < 0.5) {
    return {
      delta,
      tone: 'target',
      badgeLabel: absDelta < 0.05 ? 'On target' : signedText,
      statusLabel: `On target (${signedText})`,
    };
  }

  if (delta <= -1.5) {
    return {
      delta,
      tone: 'cold_strong',
      badgeLabel: signedText,
      statusLabel: `Significantly below target (${signedText})`,
    };
  }

  if (delta < 0) {
    return {
      delta,
      tone: 'cold',
      badgeLabel: signedText,
      statusLabel: `Below target (${signedText})`,
    };
  }

  if (delta >= 1.5) {
    return {
      delta,
      tone: 'warm_strong',
      badgeLabel: signedText,
      statusLabel: `Significantly above target (${signedText})`,
    };
  }

  return {
    delta,
    tone: 'warm',
    badgeLabel: signedText,
    statusLabel: `Above target (${signedText})`,
  };
}

export interface DimmerMeta {
  command: string;
  min: number;
  max: number;
  step: number;
  rawValue: number;
  percent: number;
  isOn: boolean;
  supportsOnOff: boolean;
  isShading: boolean;
}

export interface LampMeta {
  isOn: boolean;
  onCommand: string;
  offCommand: string;
  supportsOnOff: boolean;
  supportsDimming: boolean;
  brightnessCommand: string | null;
  brightnessMin: number;
  brightnessMax: number;
  brightnessStep: number;
  brightnessRaw: number;
  brightnessPercent: number;
  ctCommand: string | null;
  ctUnit: 'mired' | 'kelvin';
  ctMin: number;
  ctMax: number;
  ctStep: number;
  ctRaw: number | null;
  kelvin: number | null;
  minKelvin: number;
  maxKelvin: number;
  rgbCommand: string | null;
  rgbHex: string | null;
  rgbUsesHash: boolean;
  effectCommand: string | null;
  effectOptions: string[];
  currentEffect: string | null;
  powerWatts: number | null;
  energyKwh: number | null;
  stateValue: string;
}

export type BlindMotionState = 'opening' | 'closing' | 'stopped';

export interface BlindMeta {
  positionCommand: string | null;
  supportsPosition: boolean;
  min: number;
  max: number;
  step: number;
  rawValue: number | null;
  isInverted: boolean;
  openPercent: number;
  closedPercent: number;
  openCommand: string | null;
  closeCommand: string | null;
  stopCommand: string | null;
  favoriteCommand: string | null;
  favoriteLabel: string | null;
  tiltCommand: string | null;
  tiltMin: number;
  tiltMax: number;
  tiltStep: number;
  tiltRawValue: number | null;
  tiltPercent: number | null;
  motion: BlindMotionState;
  powerWatts: number | null;
  lastDrive: string | null;
  lockOut: string | null;
  nextDriveUp: string | null;
  nextDriveDown: string | null;
  isLocked: boolean;
}

export type AscShadingStatus =
  | 'in'
  | 'out'
  | 'in_reserved'
  | 'out_reserved'
  | 'disabled'
  | 'unknown';

export interface AscGlobalToggle {
  key:
    | 'ascEnable'
    | 'controlShading'
    | 'selfDefense'
    | 'hardLockOut'
    | 'partyMode'
    | 'sunriseTimeWeHoliday';
  label: string;
  isOn: boolean;
  controllable: boolean;
}

export interface AscShutterSummary {
  name: string;
  alias: string;
  room: string | null;
  existsInStore: boolean;
  openPercent: number;
  closedPercent: number;
  motion: BlindMotionState;
  ascEnabled: boolean;
  driveUp: string | null;
  driveDown: string | null;
  nextAstroEvent: string | null;
  privacyUp: string | null;
  privacyDown: string | null;
  modeUp: string | null;
  modeDown: string | null;
  shadingStatus: AscShadingStatus;
  shadingRaw: string | null;
  shadingMode: string | null;
  lastDrive: string | null;
  lockOut: string | null;
  isLocked: boolean;
  antiFreeze: string | null;
  windowRec: string | null;
  windowOpen: boolean;
  partyMode: boolean;
  roommate: string | null;
}

export interface AscMeta {
  state: string;
  isEnabled: boolean;
  toggles: AscGlobalToggle[];
  astroModeMorning: string | null;
  astroModeEvening: string | null;
  autoMorning: string | null;
  autoEvening: string | null;
  autoComfort: string | null;
  residentsDev: string | null;
  twilightDevice: string | null;
  tempSensor: string | null;
  rainSensor: string | null;
  windSensor: string | null;
  freezeTemp: string | null;
  supportsRenewTimers: boolean;
  supportsScanShutters: boolean;
  supportsShutterEnableToggle: boolean;
  shutters: AscShutterSummary[];
  totalShutters: number;
  enabledCount: number;
  openCount: number;
  closedCount: number;
  shadingInCount: number;
  lockedCount: number;
  windowOpenCount: number;
}

export interface SwitchMeta {
  isOn: boolean;
  onCommand: string;
  offCommand: string;
  powerWatts: number | null;
  energyKwh: number | null;
  stateValue: string;
}

export interface ButtonAction {
  id: string;
  label: string;
  command: string;
  value: string;
  isActive: boolean;
}

export interface ButtonMeta {
  actions: ButtonAction[];
  stateValue: string;
  lastEventTime: string | null;
  isOn: boolean;
  isBinary: boolean;
  toggleAction: ButtonAction;
  toggleLabel: string;
  pressAction: ButtonAction;
}

export type LockStateKind =
  | 'locked'
  | 'unlocked'
  | 'unlatched'
  | 'locking'
  | 'unlocking'
  | 'unlatching'
  | 'jammed'
  | 'uncalibrated'
  | 'unknown';

export interface LockMeta {
  stateKind: LockStateKind;
  stateLabel: string;
  rawState: string;
  isLocked: boolean;
  isMoving: boolean;
  isJammed: boolean;
  lockCommand: string | null;
  unlockCommand: string | null;
  unlatchCommand: string | null;
  locknGoCommand: string | null;
  batteryPercent: number | null;
  batteryCritical: boolean;
  batteryCharging: boolean;
  keypadBatteryCritical: boolean;
  doorsensorBatteryCritical: boolean;
  doorState: 'open' | 'closed' | null;
  isConnected: boolean | null;
  isServerConnected: boolean | null;
  modeLabel: string | null;
  lastActionLabel: string | null;
  firmware: string | null;
  commandError: boolean;
  commandResponseCode: number | null;
}

export interface PresenceMeta {
  state: string;
  normalizedState: PresenceState | 'unknown';
  isPresent: boolean;
  isGroup: boolean;
  states: string[];
  residentsTotal: number | null;
  residentsPresent: number | null;
  residentsHome: number | null;
  residentsAsleep: number | null;
  residentsAbsent: number | null;
  mood: string | null;
  location: string | null;
  lastState: string | null;
}

export type WeatherConditionKind =
  | 'clear'
  | 'partly_cloudy'
  | 'cloudy'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'storm'
  | 'snow'
  | 'wind'
  | 'unknown';

export interface WeatherForecastDay {
  dayLabel: string;
  condition: string | null;
  conditionKind: WeatherConditionKind;
  tempMin: number | null;
  tempMax: number | null;
  rainChance: number | null;
  rainMm: number | null;
}

export interface WeatherMeta {
  temperature: number | null;
  feelsLike: number | null;
  dewPoint: number | null;
  tempMin: number | null;
  tempMax: number | null;
  condition: string | null;
  conditionKind: WeatherConditionKind;
  isNight: boolean;
  humidity: number | null;
  pressure: number | null;
  pressureTrend: 'up' | 'down' | 'steady' | null;
  windSpeed: number | null;
  windUnit: string;
  windGust: number | null;
  windDirectionDeg: number | null;
  windDirectionText: string | null;
  rainRate: number | null;
  rainToday: number | null;
  rainChance: number | null;
  cloudCover: number | null;
  uvIndex: number | null;
  illuminance: number | null;
  visibilityKm: number | null;
  sunrise: string | null;
  sunset: string | null;
  alertText: string | null;
  forecast: WeatherForecastDay[];
  supportsRefresh: boolean;
}

export type LightSceneTone =
  | 'off'
  | 'warm'
  | 'cinema'
  | 'bright'
  | 'night'
  | 'accent';

export interface LightSceneEntry {
  name: string;
  label: string;
  isActive: boolean;
  tone: LightSceneTone;
}

export interface LightSceneMemberSummary {
  name: string;
  alias: string;
  isOn: boolean | null;
  stateLabel: string;
}

export interface LightSceneMeta {
  scenes: LightSceneEntry[];
  activeScene: string | null;
  activeSceneLabel: string;
  activeSceneIndex: number;
  sceneCommand: string;
  isOffScene: boolean;
  supportsNextPrev: boolean;
  nextCommand: string | null;
  prevCommand: string | null;
  supportsSave: boolean;
  saveCommand: string | null;
  supportsAllOff: boolean;
  allCommand: string | null;
  followDevices: boolean;
  members: LightSceneMemberSummary[];
  membersOnCount: number;
}

export interface SensorMetric {
  key: string;
  label: string;
  sublabel?: string;
  value: string;
  unit?: string;
  tone?: 'default' | 'good' | 'warn' | 'alert' | 'accent';
  kind:
    | 'temperature'
    | 'humidity'
    | 'pressure'
    | 'power'
    | 'energy'
    | 'contact'
    | 'motion'
    | 'water'
    | 'illuminance'
    | 'air'
    | 'generic';
}

export type SensorContactState = 'open' | 'tilted' | 'closed' | 'unknown';

export type SensorWaterState = 'dry' | 'damp' | 'wet' | 'unknown';

export type SensorAppliancePhase = 'on' | 'dry' | 'off' | 'unknown';

export interface SensorMeta {
  kind: SensorKind;
  detectedKind: SensorKind;
  kindLabel: string;
  isTriggered: boolean;
  tone: 'default' | 'good' | 'warn' | 'alert' | 'accent';
  primaryLabel: string;
  primaryValue: string;
  primaryUnit?: string;
  contactState: SensorContactState;
  motionActive: boolean;
  waterState: SensorWaterState;
  waterDetected: boolean;
  appliancePhase: SensorAppliancePhase;
  applianceHasDryState: boolean;
  applianceStateLabel: string | null;
  applianceSubtitle: string | null;
  luxValue: number | null;
  luxLevelLabel: string | null;
  luxBarPercent: number;
  secondaryMetrics: SensorMetric[];
  metrics: SensorMetric[];
}

export function findFirstCommand(
  possibleSets: Record<string, ParsedSetCommand>,
  candidates: string[]
): ParsedSetCommand | null {
  for (const candidate of candidates) {
    if (possibleSets[candidate]) return possibleSets[candidate];
  }
  const lowerMap = new Map<string, ParsedSetCommand>();
  for (const [k, v] of Object.entries(possibleSets)) {
    lowerMap.set(k.toLowerCase(), v);
  }
  for (const candidate of candidates) {
    const found = lowerMap.get(candidate.toLowerCase());
    if (found) return found;
  }
  return null;
}

export function findReadingValue(
  readings: Record<string, FhemReading>,
  candidates: string[]
): { key: string; reading: FhemReading } | null {
  for (const candidate of candidates) {
    if (readings[candidate]) {
      return { key: candidate, reading: readings[candidate] };
    }
  }
  const lowerEntries = Object.entries(readings);
  for (const candidate of candidates) {
    const lower = candidate.toLowerCase();
    const match = lowerEntries.find(([key]) => key.toLowerCase() === lower);
    if (match) {
      return { key: match[0], reading: match[1] };
    }
  }
  return null;
}

export function parseNumericReading(value?: string): number | null {
  if (!value) return null;
  const match = value.replace(',', '.').match(/-?\d+(\.\d+)?/);
  if (!match) return null;
  const num = Number(match[0]);
  return Number.isFinite(num) ? num : null;
}

function isPresenceDevice(
  possibleSets: Record<string, ParsedSetCommand>,
  attributes: Record<string, string>,
  fhemType: string
): boolean {
  const normalizedType = fhemType.trim().toLowerCase();
  if (RESIDENT_FHEM_TYPES.has(normalizedType)) {
    return true;
  }

  const genericType = (attributes.genericDeviceType || '').trim().toLowerCase();
  if (
    genericType === 'presence' ||
    genericType === 'residents' ||
    genericType === 'roommate' ||
    genericType === 'guest'
  ) {
    return true;
  }

  // Detect via state enum options (e.g., state:home,gotosleep,asleep,awoken,absent,gone)
  const stateOptions = possibleSets.state?.options ?? [];
  const stateOptionMatches = stateOptions.filter((opt) =>
    PRESENCE_STATE_SET.has(opt.toLowerCase())
  ).length;
  if (stateOptionMatches >= 2) {
    return true;
  }

  // Detect via direct noArg set commands (e.g., home:noArg absent:noArg asleep:noArg)
  let directCmdMatches = 0;
  for (const key of Object.keys(possibleSets)) {
    if (PRESENCE_STATE_SET.has(key.toLowerCase())) {
      directCmdMatches += 1;
    }
  }
  return directCmdMatches >= 2;
}

function isWeatherDevice(
  readings: Record<string, FhemReading>,
  attributes: Record<string, string>,
  fhemType: string
): boolean {
  const normalizedType = fhemType.trim().toLowerCase();
  if (WEATHER_FHEM_TYPES.has(normalizedType)) {
    return true;
  }

  const genericType = (attributes.genericDeviceType || '').trim().toLowerCase();
  if (genericType === 'weather' || genericType === 'weatherstation') {
    return true;
  }

  const readingKeys = Object.keys(readings);
  const hasForecast = readingKeys.some((k) =>
    /^fc[0-7]_(high_c|low_c|tempMax|tempMin|condition|weatherDay|Tx|Tn|wwd)$/i.test(k)
  );
  if (hasForecast) {
    return true;
  }

  const hasTemp =
    findReadingValue(readings, [...TEMP_READINGS, 'temp_c', 'fc0_temp']) !== null;
  if (!hasTemp) {
    return false;
  }

  const hasCondition =
    findReadingValue(readings, ['condition', 'weather', 'fc0_weatherDay']) !== null;
  const hasWind =
    findReadingValue(readings, [
      'wind_speed',
      'windSpeed',
      'wind',
      'wind_condition',
      'wind_gust',
    ]) !== null;
  const hasRain =
    findReadingValue(readings, [
      'rain',
      'rain_1h',
      'rain_today',
      'rainToday',
      'rain_24h',
      'precipitation',
    ]) !== null;

  if (hasCondition || hasWind || hasRain) {
    return true;
  }

  const metaHaystack = [
    attributes.alias,
    attributes.group,
    attributes.icon,
    attributes.subType,
    fhemType,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (/(weather|wetter|wetterstation|forecast|vorhersage)/.test(metaHaystack)) {
    const hasAtmospheric =
      findReadingValue(readings, [
        'humidity',
        'relHumidity',
        'pressure',
        'pressure_nn',
        'lux',
        'illuminance',
        'uv',
        'uvIndex',
      ]) !== null;
    if (hasAtmospheric) {
      return true;
    }
  }

  return false;
}

function isBlindDevice(
  possibleSets: Record<string, ParsedSetCommand>,
  readings: Record<string, FhemReading>,
  attributes: Record<string, string>,
  fhemType: string
): boolean {
  const normalizedType = fhemType.trim().toLowerCase();
  if (BLIND_FHEM_TYPES.has(normalizedType)) {
    return true;
  }

  const genericType = (attributes.genericDeviceType || '').trim().toLowerCase();
  if (genericType === 'lock' || genericType === 'light' || genericType === 'outlet') {
    return false;
  }
  if (
    [
      'blind',
      'shutter',
      'rollladen',
      'rollo',
      'jalousie',
      'awning',
      'markise',
      'curtain',
      'cover',
      'shade',
      'windowcovering',
    ].includes(genericType)
  ) {
    return true;
  }

  const subType = (attributes.subType || '').trim().toLowerCase();
  if (/(blind|shutter|rollo|jalousie|awning|curtain|cover)/.test(subType)) {
    return true;
  }

  const hasLightingSet = Boolean(
    possibleSets.brightness ||
      possibleSets.bri ||
      possibleSets.ct ||
      possibleSets.rgb ||
      possibleSets.hue ||
      possibleSets.sat
  );
  if (hasLightingSet) {
    return false;
  }

  const hasStop = Boolean(
    findFirstCommand(possibleSets, ['stop', 'STOP', 'halt'])
  );
  const hasOpen = Boolean(findFirstCommand(possibleSets, ['open', 'OPEN']));
  const hasClose = Boolean(
    findFirstCommand(possibleSets, ['close', 'closed', 'CLOSE', 'CLOSED'])
  );
  const hasUp = Boolean(findFirstCommand(possibleSets, ['up', 'UP']));
  const hasDown = Boolean(findFirstCommand(possibleSets, ['down', 'DOWN']));
  const hasPosCmd = Boolean(
    findFirstCommand(possibleSets, ['position', 'pos'])
  );
  const hasAnyPosOrToggle = Boolean(
    hasOpen ||
      hasClose ||
      hasUp ||
      hasDown ||
      hasPosCmd ||
      findFirstCommand(possibleSets, ['pct', 'level', 'LEVEL', 'on', 'off'])
  );

  // Stop paired with any cover/level/on-off command strongly identifies a shutter motor
  if (hasStop && hasAnyPosOrToggle) {
    return true;
  }

  // Dedicated up/down or open/close pairs (excluding locks)
  const metaHaystack = [
    attributes.alias,
    attributes.group,
    attributes.icon,
    attributes.subType,
    attributes.model,
    fhemType,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (!/(lock|schloss)/.test(metaHaystack)) {
    if ((hasUp && hasDown) || (hasOpen && hasClose)) {
      return true;
    }
  }

  // Dedicated position/pos cover command without lighting sets
  if (hasPosCmd) {
    return true;
  }

  // AutoShuttersControl (ASC) managed shutter
  const hasAsc =
    attributes.ASC !== undefined ||
    attributes.ASC_Pos_Reading !== undefined ||
    readings.ASC_ShuttersLastDrive !== undefined;
  if (hasAsc && hasAnyPosOrToggle) {
    return true;
  }

  // pct / level / dim shutter identified via naming/group/icon/model
  if (
    findFirstCommand(possibleSets, ['pct', 'level', 'LEVEL', 'dim']) &&
    /(blind|shutter|rollladen|rollo|jalousie|raffstore|markise|awning|curtain|vorhang|beschattung|cover|shade)/.test(
      metaHaystack
    )
  ) {
    return true;
  }

  return false;
}

const ASC_TOGGLE_DEFS: ReadonlyArray<{
  key: AscGlobalToggle['key'];
  label: string;
}> = [
  { key: 'ascEnable', label: 'ASC Enable' },
  { key: 'controlShading', label: 'Shading' },
  { key: 'selfDefense', label: 'Self-Defense' },
  { key: 'hardLockOut', label: 'Hard Lockout' },
  { key: 'partyMode', label: 'Party Mode' },
  { key: 'sunriseTimeWeHoliday', label: 'WE / Holiday' },
];

function isAscDevice(
  possibleSets: Record<string, ParsedSetCommand>,
  readings: Record<string, FhemReading>,
  attributes: Record<string, string>,
  fhemType: string
): boolean {
  const normalizedType = fhemType.trim().toLowerCase();
  if (normalizedType === 'autoshutterscontrol') {
    return true;
  }

  const genericType = (attributes.genericDeviceType || '').trim().toLowerCase();
  if (genericType === 'autoshutterscontrol' || genericType === 'asc') {
    return true;
  }

  let ascMarkerMatches = 0;
  for (const def of ASC_TOGGLE_DEFS) {
    if (possibleSets[def.key] || readings[def.key]) {
      ascMarkerMatches += 1;
    }
  }
  return ascMarkerMatches >= 2;
}

function isLampDevice(
  possibleSets: Record<string, ParsedSetCommand>,
  attributes: Record<string, string>,
  fhemType: string
): boolean {
  const normalizedType = fhemType.trim().toLowerCase();
  const genericType = (attributes.genericDeviceType || '').trim().toLowerCase();
  if (
    genericType === 'outlet' ||
    genericType === 'switch' ||
    genericType === 'blind' ||
    genericType === 'shutter' ||
    genericType === 'fan' ||
    genericType === 'sensor' ||
    genericType === 'contact' ||
    genericType === 'water' ||
    genericType === 'waterleak' ||
    genericType === 'water_leak' ||
    genericType === 'smoke_detector' ||
    genericType === 'carbon_monoxide_detector' ||
    genericType === 'securitysystem'
  ) {
    return false;
  }

  const hasBinaryControl = Boolean(
    (possibleSets.on || possibleSets.ON) &&
      (possibleSets.off || possibleSets.OFF)
  ) || Boolean(possibleSets.toggle);
  const hasBrightnessCmd = Boolean(
    findFirstCommand(possibleSets, LAMP_BRIGHTNESS_COMMANDS)
  );
  const hasColorControl = Boolean(
    findFirstCommand(possibleSets, [...LAMP_CT_COMMANDS, ...LAMP_RGB_COMMANDS]) ||
      possibleSets.hue ||
      possibleSets.sat
  );

  if (LAMP_FHEM_TYPES.has(normalizedType)) {
    if (CONTROLLABLE_MIXED_LAMP_TYPES.has(normalizedType)) {
      return hasBinaryControl || hasBrightnessCmd || hasColorControl;
    }
    return true;
  }
  const hasDedicatedBrightness = Boolean(
    findFirstCommand(possibleSets, ['brightness', 'bri'])
  );

  // Explicit light/lamp genericDeviceType when controllable
  if (
    (genericType === 'light' || genericType === 'lamp') &&
    (hasBinaryControl || hasBrightnessCmd || hasColorControl)
  ) {
    return true;
  }

  // Color temperature / RGB / dedicated brightness strongly identifies a lamp
  if (hasColorControl || hasDedicatedBrightness) {
    return true;
  }

  if (!hasBinaryControl && !hasBrightnessCmd) {
    return false;
  }

  const metaHaystack = [
    attributes.alias,
    attributes.group,
    attributes.icon,
    attributes.subType,
    attributes.model,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  return /(light|licht|lamp|lampe|leuchte|beleuchtung|bulb|spot|strip|led|decke|stehlampe|nachttisch|wandlicht|spiegellicht|pendel|hue)/.test(
    metaHaystack
  );
}

const NON_BUTTON_ADMIN_SETS = new Set([
  'clear',
  'getconfig',
  'statusrequest',
  'regset',
  'regbulk',
  'raw',
  'pair',
  'unpair',
  'assignhmkey',
  'burstxmit',
  'devicerenamed',
  'inhibit',
  'fwupdate',
  'peerbulk',
  'peerchan',
  'peeriodev',
  'sign',
  'tpldel',
  'tplset',
  'defaults',
  'attrtemplate',
  'get',
  'config',
  'save',
  'rereadcfg',
  'shutdown',
  'update',
  'reset',
  'authcode',
  'refreshtoken',
  'createdefaultconfig',
  'clearcredentials',
  'unregister',
  'register',
  'login',
  'logout',
  'authorize',
  'factoryreset',
  'factory_reset',
  'delete',
  'remove',
  'install',
  'uninstall',
  'upgrade',
  'flash',
]);

// Safe maintenance noArg sets excluded from auto-detecting a device as a button,
// but offered by getButtonMeta() when an Admin explicitly uses the Button widget
// and no primary trigger/enum commands exist (e.g. SIGNALduino `reset:noArg`).
const BUTTON_FALLBACK_NOARG_SETS = new Set([
  'reset',
  'reboot',
  'restart',
  'reconnect',
  'reopen',
  'update',
  'refresh',
  'statusrequest',
  'getconfig',
  'clear',
  'ping',
  'init',
  'save',
  'rereadcfg',
]);

const BUTTON_ENUM_COMMANDS = new Set([
  'scene',
  'preset',
  'action',
  'command',
  'event',
  'program',
  'mode',
]);

function formatButtonLabel(raw: string): string {
  const known: Record<string, string> = {
    press_short: 'Short Press',
    press_long: 'Long Press',
    short: 'Short',
    long: 'Long',
    trigger: 'Trigger',
    press: 'Press',
    push: 'Push',
    toggle: 'Toggle',
    ring: 'Ring',
    on: 'On',
    off: 'Off',
    play: 'Play',
    pause: 'Pause',
    stop: 'Stop',
    start: 'Start',
    reload: 'Reload',
    reboot: 'Reboot',
    restart: 'Restart',
    reset: 'Reset',
    reconnect: 'Reconnect',
    reopen: 'Reopen',
    refresh: 'Refresh',
    update: 'Update',
    statusrequest: 'Status Request',
    getconfig: 'Get Config',
    clear: 'Clear',
    ping: 'Ping',
    init: 'Initialize',
    rereadcfg: 'Reread Config',
    save: 'Save',
    pulse: 'Pulse',
  };
  const hit = known[raw.trim().toLowerCase()];
  if (hit) return hit;

  const spaced = raw
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim();
  if (!spaced) return raw;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function extractButtonActions(
  possibleSets: Record<string, ParsedSetCommand>,
  readings: Record<string, FhemReading>,
  internalsState: string,
  includeFallbackMaintenanceFlags = false
): ButtonAction[] {
  const stateValue = (readings.state?.value || internalsState || '').trim();
  const stateLower = stateValue.toLowerCase();
  const actions: ButtonAction[] = [];
  const seen = new Set<string>();

  const pushAction = (command: string, value: string, activeCompare: string) => {
    const cleanVal = value.trim();
    if (!cleanVal) return;
    const dedupeKey = `${command.toLowerCase()}:${cleanVal.toLowerCase()}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    actions.push({
      id: dedupeKey,
      label: formatButtonLabel(cleanVal),
      command,
      value: cleanVal,
      isActive: activeCompare === cleanVal.toLowerCase(),
    });
  };

  // 1. State enum options (e.g. state:Kino,Entspannen,AllesAus)
  const stateSet = possibleSets.state;
  if (stateSet?.type === 'enum' && stateSet.options && stateSet.options.length > 0) {
    for (const opt of stateSet.options) {
      if (opt.toLowerCase() === 'noarg') continue;
      pushAction('state', opt, stateLower);
    }
  }

  // 2. Action enum commands (e.g. scene:Movie,Relax,AllOff)
  for (const cmd of Object.values(possibleSets)) {
    const key = cmd.name.toLowerCase();
    if (
      cmd.type === 'enum' &&
      cmd.options &&
      cmd.options.length > 0 &&
      BUTTON_ENUM_COMMANDS.has(key)
    ) {
      const currentVal = (readings[cmd.name]?.value || stateValue)
        .trim()
        .toLowerCase();
      for (const opt of cmd.options) {
        if (opt.toLowerCase() === 'noarg') continue;
        pushAction(cmd.name, opt, currentVal);
      }
    }
  }

  // 3. Direct flag (noArg) trigger commands (e.g. trigger:noArg, press_short:noArg, reload:noArg)
  // In FHEM PossibleSets, bare tokens without `:noArg` typically require an argument
  // (e.g. `authcode`, `refreshToken`). When a device defines explicit `:noArg` flags,
  // restrict direct button flags to explicit `:noArg` entries.
  const flagCmds = Object.values(possibleSets).filter((cmd) => cmd.type === 'flag');
  const hasExplicitNoArg = flagCmds.some(
    (cmd) => cmd.rawSpec?.toLowerCase() === 'noarg'
  );
  for (const cmd of flagCmds) {
    const key = cmd.name.toLowerCase();
    const isExplicitNoArg = cmd.rawSpec?.toLowerCase() === 'noarg';
    if (
      (!hasExplicitNoArg || isExplicitNoArg) &&
      !NON_BUTTON_ADMIN_SETS.has(key) &&
      !key.startsWith('x_')
    ) {
      pushAction('state', cmd.name, stateLower);
    }
  }

  // 4. Explicit Button widget fallback: when no primary button actions exist,
  // surface safe noArg maintenance commands (e.g. reset:noArg, update:noArg)
  if (includeFallbackMaintenanceFlags && actions.length === 0) {
    for (const cmd of flagCmds) {
      const key = cmd.name.toLowerCase();
      const isExplicitNoArg = cmd.rawSpec?.toLowerCase() === 'noarg';
      if (
        (!hasExplicitNoArg || isExplicitNoArg) &&
        BUTTON_FALLBACK_NOARG_SETS.has(key)
      ) {
        pushAction('state', cmd.name, stateLower);
      }
    }
  }

  return actions.slice(0, 8);
}

function isExplicitButtonDevice(
  attributes: Record<string, string>
): boolean {
  const genericType = (attributes.genericDeviceType || '').trim().toLowerCase();
  if (
    genericType === 'button' ||
    genericType === 'pushbutton' ||
    genericType === 'trigger' ||
    genericType === 'scene' ||
    genericType === 'remote'
  ) {
    return true;
  }
  const subType = (attributes.subType || '').trim().toLowerCase();
  return /(pushbutton|remote|button)/.test(subType);
}

function isLockDevice(
  possibleSets: Record<string, ParsedSetCommand>,
  readings: Record<string, FhemReading>,
  attributes: Record<string, string>,
  fhemType: string
): boolean {
  const normalizedType = fhemType.trim().toLowerCase();
  if (LOCK_FHEM_TYPES.has(normalizedType)) {
    return true;
  }

  const genericType = (attributes.genericDeviceType || '').trim().toLowerCase();
  if (genericType === 'lock' || genericType === 'smartlock') {
    return true;
  }

  const subType = (attributes.subType || '').trim().toLowerCase();
  if (/(keymatic|doorlock|smartlock)/.test(subType)) {
    return true;
  }

  const hasLock = Boolean(findFirstCommand(possibleSets, ['lock', 'LOCK']));
  const hasUnlock = Boolean(findFirstCommand(possibleSets, ['unlock', 'UNLOCK']));
  const hasUnlatch = Boolean(
    findFirstCommand(possibleSets, ['unlatch', 'UNLATCH'])
  );

  if ((hasLock && hasUnlock) || (hasUnlatch && (hasLock || hasUnlock))) {
    return true;
  }

  // Nuki MQTT API signature readings
  if (
    readings.lockActionEvent !== undefined ||
    (readings.batteryChargeState !== undefined &&
      readings.doorsensorBatteryCritical !== undefined)
  ) {
    return true;
  }

  return false;
}

function isLightSceneDevice(
  possibleSets: Record<string, ParsedSetCommand>,
  attributes: Record<string, string>,
  fhemType: string
): boolean {
  const normalizedType = fhemType.trim().toLowerCase();
  if (normalizedType === 'lightscene') {
    return true;
  }

  const genericType = (attributes.genericDeviceType || '').trim().toLowerCase();
  if (genericType === 'lightscene' || genericType === 'light_scene') {
    return true;
  }

  // Signature of 31_LightScene.pm without hijacking plain `dummy` devices
  // that only define `scene:Movie,Relax`
  const hasSceneEnum = Boolean(
    possibleSets.scene?.type === 'enum' &&
      (possibleSets.scene.options?.length ?? 0) > 0
  );
  if (!hasSceneEnum) {
    return false;
  }

  const hasLightSceneMgmt = Boolean(
    findFirstCommand(possibleSets, ['nextScene', 'previousScene', 'setcmd']) ||
      (possibleSets.save && possibleSets.remove)
  );
  return hasLightSceneMgmt;
}

/**
 * Auto-maps a device to its core widget type based on FHEM TYPE, PossibleSets,
 * Readings, and Attributes: readingsGroup, asc, presence, thermostat, weather, lock, multimedia, lightScene, blind, lamp, button, dimmer, switch, or sensor.
 */
export function classifyWidgetType(
  possibleSets: Record<string, ParsedSetCommand>,
  readings: Record<string, FhemReading>,
  attributes: Record<string, string>,
  fhemType = '',
  internalsType = ''
): WidgetType {
  const genericType = (attributes.genericDeviceType || '').toLowerCase();

  // 0. readingsGroup (FHEM 33_readingsGroup composite table device)
  if (
    fhemType.trim().toLowerCase() === 'readingsgroup' ||
    genericType === 'readingsgroup'
  ) {
    return 'readingsGroup';
  }

  // 1. AutoShuttersControl (FHEM ASC master device)
  if (isAscDevice(possibleSets, readings, attributes, fhemType)) {
    return 'asc';
  }

  // 1b. FRITZ!Box router (FHEM 72_FritzSmart.pm / 72_FRITZBOX.pm)
  if (isFritzSmartDevice(possibleSets, readings, attributes, fhemType)) {
    return 'fritzSmart';
  }

  // 1c. Energy & Utility Meters (Minol eMonitoring JsonMod, DOIF di_counter_new, Electricity/Gas/WaterCalculator)
  if (isEnergyDevice(possibleSets, readings, attributes, fhemType)) {
    return 'energy';
  }

  // 2. Presence (FHEM RESIDENTS, ROOMMATE, GUEST or equivalent state setters)
  if (isPresenceDevice(possibleSets, attributes, fhemType)) {
    return 'presence';
  }

  // 3. Thermostat: has a setpoint setter or explicit thermostat genericDeviceType with temp/setpoint
  const setpointCmd = findFirstCommand(possibleSets, THERMOSTAT_SET_COMMANDS);
  if (setpointCmd) {
    return 'thermostat';
  }
  if (
    genericType === 'thermostat' &&
    (findReadingValue(readings, SETPOINT_READINGS) ||
      findReadingValue(readings, TEMP_READINGS))
  ) {
    return 'thermostat';
  }

  // 4. Weather (FHEM Weather, PROPLANTA, DWD_OpenData, outdoor weather stations)
  if (isWeatherDevice(readings, attributes, fhemType)) {
    return 'weather';
  }

  // 5. Smart Door Lock (Nuki MQTT API, NUKIDevice, KeyMatic, HmIP-DLD, Zigbee/Z-Wave locks)
  if (isLockDevice(possibleSets, readings, attributes, fhemType)) {
    return 'lock';
  }

  // 6. Multimedia (Google Cast / Nest, Sonos, AVR, TV, Kodi, MPD, Spotify, Echo)
  if (
    isMultimediaDevice(
      possibleSets,
      readings,
      attributes,
      fhemType,
      internalsType
    )
  ) {
    return 'multimedia';
  }

  // 7. LightScene (FHEM 31_LightScene.pm lighting scene controller)
  if (isLightSceneDevice(possibleSets, attributes, fhemType)) {
    return 'lightScene';
  }

  // 8. Roller blind / Shutter / Venetian blind / Awning
  if (isBlindDevice(possibleSets, readings, attributes, fhemType)) {
    return 'blind';
  }

  // 6. Explicit Button / Pushbutton / Scene trigger device
  if (isExplicitButtonDevice(attributes)) {
    return 'button';
  }

  // 7. Lamp (binary, dimmable, tunable-white CT, and RGB smart lamps)
  if (isLampDevice(possibleSets, attributes, fhemType)) {
    return 'lamp';
  }

  // 8. Generic Dimmer (non-lamp level/percentage actuators)
  const dimmerCmd = findFirstCommand(possibleSets, DIMMER_SET_COMMANDS);
  if (dimmerCmd) {
    const hasNumericReading =
      findReadingValue(readings, DIMMER_SET_COMMANDS) !== null;
    if (dimmerCmd.type === 'slider' || hasNumericReading) {
      return 'dimmer';
    }
  }

  // 8b. Read-only FHEM status indicator dummies (`TYPE=dummy` with `webCmd: ":"`
  //     and a `devStateIcon` rule, e.g. dishwasher / washing machine operating status)
  if (
    fhemType.trim().toLowerCase() === 'dummy' &&
    (attributes.webCmd || '').trim() === ':' &&
    Boolean(attributes.devStateIcon?.trim())
  ) {
    return 'sensor';
  }

  // 9. Switch: binary on/off control
  const hasOn = Boolean(possibleSets.on || possibleSets.ON);
  const hasOff = Boolean(possibleSets.off || possibleSets.OFF);
  const stateSet = possibleSets.state;
  const stateHasBinary =
    stateSet?.options?.some((o) => o.toLowerCase() === 'on') &&
    stateSet?.options?.some((o) => o.toLowerCase() === 'off');

  if ((hasOn && hasOff) || stateHasBinary) {
    return 'switch';
  }

  // 10. Button: momentary triggers, single-action toggles, or action/scene pads
  if (extractButtonActions(possibleSets, readings, '').length > 0) {
    return 'button';
  }

  // 11. Sensor fallback for telemetry / contacts / read-only devices
  return 'sensor';
}

/**
 * Classifies a device into a supplementary category/trade ("Gewerk") for navigation.
 */
export function classifyCategory(
  widgetType: WidgetType,
  possibleSets: Record<string, ParsedSetCommand>,
  readings: Record<string, FhemReading>,
  attributes: Record<string, string>,
  fhemType: string,
  deviceName = ''
): DeviceCategory {
  const haystack = [
    attributes.genericDeviceType,
    attributes.group,
    attributes.icon,
    attributes.alias,
    deviceName,
    attributes.subType,
    fhemType,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (widgetType === 'thermostat' || widgetType === 'weather') return 'climate';
  if (widgetType === 'presence' || widgetType === 'lock') return 'security';
  if (widgetType === 'blind' || widgetType === 'asc') return 'shading';
  if (widgetType === 'multimedia') return 'media';
  if (widgetType === 'fritzSmart') return 'other';
  if (widgetType === 'energy') return 'power';
  if (widgetType === 'lamp' || widgetType === 'lightScene') return 'lighting';

  // Shading / Blinds / Covers
  if (
    /(blind|shutter|rollladen|rollo|jalousie|markise|cover|awning|shade)/.test(
      haystack
    ) ||
    (possibleSets.position && !possibleSets.brightness && !possibleSets.ct)
  ) {
    return 'shading';
  }

  // Security & Access (contacts, locks, motion, smoke, water)
  if (
    /(contact|window|fenster|door|tuer|tür|lock|schloss|motion|bewegung|occupancy|presence|smoke|rauch|water|wasser|leak|leck|flood|alarm|sicherheit|security)/.test(
      haystack
    ) ||
    Boolean(
      findReadingValue(readings, [
        'contact',
        'window',
        'fenster',
        'door',
        'doorState',
        'door_state',
        'doorsensorState',
        'tuer',
        'tür',
        'motion',
        'occupancy',
        'smoke',
        'water',
        'water_leak',
        'waterLeak',
        'water_detected',
        'waterDetected',
        'leak',
        'leakage',
        'flood',
        'sabotageError',
        'tampered',
      ])
    )
  ) {
    return 'security';
  }

  // Lighting
  if (
    /(light|licht|lamp|lampe|leuchte|beleuchtung|hue|bulb|dimmer|spot|strip|led)/.test(
      haystack
    ) ||
    (widgetType === 'dimmer' &&
      Boolean(
        possibleSets.brightness ||
          possibleSets.pct ||
          possibleSets.dim ||
          possibleSets.ct ||
          possibleSets.rgb
      ))
  ) {
    return 'lighting';
  }

  // Climate sensors (temp/humidity)
  if (
    /(climate|klima|heizung|heating|therm|temp|weather|wetter|humidity|feucht)/.test(
      haystack
    ) ||
    (widgetType === 'sensor' &&
      Boolean(findReadingValue(readings, TEMP_READINGS)))
  ) {
    return 'climate';
  }

  // Power & Outlets
  if (
    widgetType === 'switch' ||
    /(outlet|plug|steckdose|strom|power|energy|energie|relay|switch|schalter)/.test(
      haystack
    ) ||
    Boolean(
      findReadingValue(readings, ['power', 'ENERGY_Power', 'energy', 'ENERGY_Total'])
    )
  ) {
    return 'power';
  }

  if (widgetType === 'sensor' || widgetType === 'readingsGroup') return 'sensors';

  return 'other';
}

export function getThermostatMeta(device: FhemDevice): ThermostatMeta {
  const setpointCmd = findFirstCommand(
    device.possibleSets,
    THERMOSTAT_SET_COMMANDS
  );
  const currentTempReading = findReadingValue(device.readings, TEMP_READINGS);
  const targetTempReading = findReadingValue(device.readings, SETPOINT_READINGS);
  const humidityReading = findReadingValue(device.readings, [
    'humidity',
    'relHumidity',
  ]);
  const valveReading = findReadingValue(device.readings, VALVE_READINGS);
  const modeCmd = findFirstCommand(device.possibleSets, MODE_COMMANDS);
  const modeReading = findReadingValue(device.readings, MODE_COMMANDS);
  const windowReading = findReadingValue(device.readings, [
    'window',
    'windowOpen',
    'open_window',
  ]);

  const min = setpointCmd?.min ?? 5;
  const max = setpointCmd?.max ?? 30;
  const step = setpointCmd?.step ?? 0.5;

  const windowVal = (windowReading?.reading.value || '').toLowerCase();
  const windowOpen =
    windowVal === 'open' || windowVal === 'on' || windowVal === 'true' || windowVal === '1';

  return {
    setpointCommand: setpointCmd?.name || 'desired-temp',
    min,
    max,
    step,
    currentTemp: parseNumericReading(currentTempReading?.reading.value),
    targetTemp: parseNumericReading(targetTempReading?.reading.value),
    humidity: parseNumericReading(humidityReading?.reading.value),
    valvePercent: parseNumericReading(valveReading?.reading.value),
    modeCommand: modeCmd?.name ?? null,
    modeOptions: modeCmd?.options?.slice(0, 4) ?? [],
    currentMode: modeReading?.reading.value ?? null,
    windowOpen,
  };
}

export function getDimmerMeta(device: FhemDevice): DimmerMeta {
  const cmd = findFirstCommand(device.possibleSets, DIMMER_SET_COMMANDS);
  const commandName = cmd?.name || 'pct';
  const min = cmd?.min ?? 0;
  const max = cmd?.max ?? 100;
  const step = cmd?.step ?? 1;

  const levelReading =
    findReadingValue(device.readings, [commandName, ...DIMMER_SET_COMMANDS]) ||
    null;

  const stateVal = (
    device.readings.state?.value ||
    device.internalsState ||
    ''
  ).toLowerCase();

  let rawValue = parseNumericReading(levelReading?.reading.value);
  if (rawValue === null) {
    // Check if state itself is numeric (e.g. "dim 50%" or "75")
    const stateNum = parseNumericReading(stateVal);
    if (stateNum !== null) {
      rawValue = stateNum;
    } else if (stateVal === 'on' || stateVal === 'open') {
      rawValue = max;
    } else {
      rawValue = min;
    }
  }

  const clamped = Math.min(max, Math.max(min, rawValue));
  const span = max - min || 100;
  const percent = Math.round(((clamped - min) / span) * 100);

  const isExplicitlyOff = stateVal === 'off' || stateVal === 'closed';
  const isOn = !isExplicitlyOff && (percent > 0 || stateVal === 'on');

  const supportsOnOff = Boolean(
    (device.possibleSets.on && device.possibleSets.off) ||
      device.possibleSets.toggle
  );

  const isShading = device.category === 'shading' || commandName === 'position';

  return {
    command: commandName,
    min,
    max,
    step,
    rawValue: clamped,
    percent: isExplicitlyOff ? 0 : percent,
    isOn,
    supportsOnOff,
    isShading,
  };
}

function normalizeRgbHex(raw?: string): { hex: string | null; usesHash: boolean } {
  if (!raw) return { hex: null, usesHash: false };
  const trimmed = raw.trim();
  const usesHash = trimmed.startsWith('#');
  const match = trimmed.match(/^(?:#|0x)?([0-9a-f]{6})$/i);
  if (!match) return { hex: null, usesHash };
  return { hex: `#${match[1].toUpperCase()}`, usesHash };
}

/**
 * Converts a Kelvin color temperature (e.g. 2700 K warm .. 6500 K daylight)
 * into the raw numeric value expected by FHEM (`mired` 153..500 or direct `kelvin`).
 */
export function lampKelvinToRawCt(
  meta: Pick<LampMeta, 'ctUnit' | 'ctMin' | 'ctMax' | 'ctStep'>,
  kelvin: number
): number {
  const safeKelvin = Math.max(1000, Math.min(20000, kelvin));
  const raw =
    meta.ctUnit === 'mired' ? Math.round(1_000_000 / safeKelvin) : safeKelvin;
  return roundToStep(raw, meta.ctMin, meta.ctMax, meta.ctStep);
}

export function getLampMeta(device: FhemDevice): LampMeta {
  const r = device.readings;
  const sets = device.possibleSets;

  const stateValue = r.state?.value || device.internalsState || 'off';
  const stateLower = stateValue.trim().toLowerCase();

  const onCommand = sets.ON ? 'ON' : 'on';
  const offCommand = sets.OFF ? 'OFF' : 'off';
  const supportsOnOff = Boolean(
    ((sets.on || sets.ON) && (sets.off || sets.OFF)) || sets.toggle
  );

  // Brightness / dimming
  const briCmd = findFirstCommand(sets, LAMP_BRIGHTNESS_COMMANDS);
  const supportsDimming = Boolean(briCmd);
  const brightnessMin = briCmd?.min ?? 0;
  const brightnessMax = briCmd?.max ?? 100;
  const brightnessStep = briCmd?.step ?? 1;
  const briReading = briCmd
    ? findReadingValue(r, [briCmd.name, ...LAMP_BRIGHTNESS_COMMANDS])
    : null;
  let briRaw = parseNumericReading(briReading?.reading.value);

  const isExplicitlyOff =
    stateLower === 'off' ||
    stateLower === '0' ||
    stateLower === 'false' ||
    stateLower.startsWith('set_off');
  const isExplicitlyOn =
    stateLower === 'on' ||
    stateLower === '1' ||
    stateLower === 'true' ||
    stateLower.startsWith('on ') ||
    stateLower.startsWith('dim ') ||
    stateLower.startsWith('set_on');

  if (briRaw === null) {
    const stateNum = parseNumericReading(stateLower);
    if (supportsDimming && stateNum !== null && !isExplicitlyOff) {
      briRaw = stateNum;
    } else if (isExplicitlyOn) {
      briRaw = brightnessMax;
    } else {
      briRaw = brightnessMin;
    }
  }

  const clampedBri = Math.min(brightnessMax, Math.max(brightnessMin, briRaw));
  const briSpan = brightnessMax - brightnessMin || 100;
  const rawBriPct = Math.round(((clampedBri - brightnessMin) / briSpan) * 100);
  const isOn = supportsDimming
    ? !isExplicitlyOff && (rawBriPct > 0 || isExplicitlyOn)
    : isExplicitlyOn;
  const brightnessPercent = isExplicitlyOff ? 0 : rawBriPct;

  // Color temperature (mireds 153..500 or direct Kelvin 2000..6500)
  const ctCmd = findFirstCommand(sets, LAMP_CT_COMMANDS);
  const ctUnit: 'mired' | 'kelvin' =
    ctCmd &&
    (ctCmd.name.toLowerCase() === 'kelvin' || (ctCmd.max ?? 0) >= 1000)
      ? 'kelvin'
      : 'mired';
  const ctMin = ctCmd?.min ?? (ctUnit === 'kelvin' ? 2000 : 153);
  const ctMax = ctCmd?.max ?? (ctUnit === 'kelvin' ? 6500 : 500);
  const ctStep = ctCmd?.step ?? (ctUnit === 'kelvin' ? 100 : 1);
  const ctReading = ctCmd
    ? findReadingValue(r, [ctCmd.name, ...LAMP_CT_COMMANDS])
    : null;
  const ctParsed = parseNumericReading(ctReading?.reading.value);
  const ctRaw =
    ctParsed !== null ? Math.min(ctMax, Math.max(ctMin, ctParsed)) : null;

  const minKelvin =
    ctUnit === 'kelvin'
      ? Math.round(ctMin)
      : Math.round(1_000_000 / Math.max(1, ctMax));
  const maxKelvin =
    ctUnit === 'kelvin'
      ? Math.round(ctMax)
      : Math.round(1_000_000 / Math.max(1, ctMin));
  const kelvin =
    ctRaw !== null && ctRaw > 0
      ? ctUnit === 'kelvin'
        ? Math.round(ctRaw)
        : Math.round(1_000_000 / ctRaw)
      : null;

  // RGB color
  const rgbCmd = findFirstCommand(sets, LAMP_RGB_COMMANDS);
  const rgbReading = rgbCmd
    ? findReadingValue(r, [rgbCmd.name, ...LAMP_RGB_COMMANDS])
    : null;
  const rgbParsed = normalizeRgbHex(rgbReading?.reading.value);

  // Effects / Scenes
  const effectCmd = findFirstCommand(sets, LAMP_EFFECT_COMMANDS);
  const effectOptions = effectCmd?.options?.slice(0, 12) ?? [];
  const effectReading = effectCmd
    ? findReadingValue(r, [effectCmd.name, ...LAMP_EFFECT_COMMANDS])
    : null;

  // Optional energy telemetry
  const powerWatts = parseNumericReading(
    findReadingValue(r, ['power', 'ENERGY_Power', 'current_power', 'load'])
      ?.reading.value
  );
  const energyKwh = parseNumericReading(
    findReadingValue(r, ['energy', 'ENERGY_Total', 'total_energy'])
      ?.reading.value
  );

  return {
    isOn,
    onCommand,
    offCommand,
    supportsOnOff,
    supportsDimming,
    brightnessCommand: briCmd?.name ?? null,
    brightnessMin,
    brightnessMax,
    brightnessStep,
    brightnessRaw: clampedBri,
    brightnessPercent,
    ctCommand: ctCmd?.name ?? null,
    ctUnit,
    ctMin,
    ctMax,
    ctStep,
    ctRaw,
    kelvin,
    minKelvin,
    maxKelvin,
    rgbCommand: rgbCmd?.name ?? null,
    rgbHex: rgbParsed.hex,
    rgbUsesHash: rgbParsed.usesHash,
    effectCommand: effectCmd?.name ?? null,
    effectOptions,
    currentEffect: cleanOptionalText(effectReading?.reading.value),
    powerWatts,
    energyKwh,
    stateValue,
  };
}

function roundToStep(value: number, min: number, max: number, step: number): number {
  const safeStep = step > 0 ? step : 1;
  const stepped = min + Math.round((value - min) / safeStep) * safeStep;
  const clamped = Math.min(max, Math.max(min, stepped));
  const decimals =
    safeStep < 1 ? Math.min(3, (String(safeStep).split('.')[1] || '').length) : 0;
  return Number(clamped.toFixed(decimals));
}

/**
 * Converts a normalized openness percentage (0 = closed, 100 = open) into the
 * exact raw numeric value expected by the FHEM blind device, accounting for
 * inverted scales (e.g. FHEM ROLLO / SOMFY / ASC_Closed_Pos=100) and step size.
 */
export function blindOpenPercentToRaw(
  meta: Pick<BlindMeta, 'min' | 'max' | 'step' | 'isInverted'>,
  openPercent: number
): number {
  const clampedPct = Math.min(100, Math.max(0, openPercent));
  const span = meta.max - meta.min || 100;
  const normalized = meta.isInverted ? (100 - clampedPct) / 100 : clampedPct / 100;
  return roundToStep(meta.min + normalized * span, meta.min, meta.max, meta.step);
}

function detectBlindInversion(
  device: FhemDevice,
  min: number,
  max: number
): boolean {
  const attrs = device.attributes;
  const ascClosed = parseNumericReading(attrs.ASC_Closed_Pos);
  const ascOpen = parseNumericReading(attrs.ASC_Open_Pos);
  if (ascClosed !== null && ascOpen !== null && ascClosed !== ascOpen) {
    return ascClosed > ascOpen;
  }
  const mid = (min + max) / 2;
  if (ascClosed !== null) {
    return ascClosed >= mid;
  }
  if (ascOpen !== null) {
    return ascOpen < mid;
  }

  if (
    attrs.invertPosition === '1' ||
    attrs.invertPosition?.toLowerCase() === 'true' ||
    attrs.rl_position_inverted === '1'
  ) {
    return true;
  }

  const normalizedType = device.type.trim().toLowerCase();
  if (normalizedType === 'rollo') {
    return (attrs.rl_type || '').trim().toLowerCase() !== 'homekit';
  }
  if (normalizedType === 'somfy') {
    return attrs.positionInverse !== '1';
  }
  if (attrs.positionInverse === '1') {
    return true;
  }

  return false;
}

function detectBlindMotion(
  readings: Record<string, FhemReading>,
  stateVal: string
): BlindMotionState {
  const motorVal = (
    findReadingValue(readings, ['motor', 'direction', 'drive', 'activity'])
      ?.reading.value || ''
  )
    .trim()
    .toLowerCase();

  if (/^(up|opening|moving_up|drive-up|rising)/.test(motorVal)) {
    return 'opening';
  }
  if (/^(down|closing|moving_down|drive-down|lowering)/.test(motorVal)) {
    return 'closing';
  }
  if (/^(stop|none|idle)/.test(motorVal)) {
    return 'stopped';
  }

  if (/^(drive-up|opening|moving_up|up\b)/.test(stateVal)) {
    return 'opening';
  }
  if (/^(drive-down|closing|moving_down|down\b)/.test(stateVal)) {
    return 'closing';
  }
  return 'stopped';
}

export function resolveBlindInversionOverride(
  deviceName: string,
  defaultMode: BlindScaleMode,
  overrides: Record<string, BlindScaleOverride>
): boolean | undefined {
  const perDevice = overrides[deviceName];
  if (perDevice === '100_closed') return true;
  if (perDevice === '100_open') return false;
  if (defaultMode === '100_closed') return true;
  if (defaultMode === '100_open') return false;
  return undefined;
}

export function getBlindMeta(
  device: FhemDevice,
  invertedOverride?: boolean
): BlindMeta {
  const r = device.readings;
  const sets = device.possibleSets;
  const ascPosReading = device.attributes.ASC_Pos_Reading?.trim();

  const positionCandidates = ascPosReading
    ? [ascPosReading, ...BLIND_POSITION_COMMANDS]
    : BLIND_POSITION_COMMANDS;
  const posCmd = findFirstCommand(sets, positionCandidates);

  const supportsPosition = Boolean(posCmd);
  const min = posCmd?.min ?? 0;
  const max = posCmd?.max ?? 100;
  const step = posCmd?.step ?? 1;
  const isInverted =
    invertedOverride !== undefined
      ? invertedOverride
      : detectBlindInversion(device, min, max);

  const stateVal = (r.state?.value || device.internalsState || '')
    .trim()
    .toLowerCase();

  const posReading = findReadingValue(
    r,
    posCmd ? [posCmd.name, ...positionCandidates] : positionCandidates
  );
  let rawValue = parseNumericReading(posReading?.reading.value);

  const span = max - min || 100;
  let openPercent: number;

  if (rawValue !== null) {
    const clamped = Math.min(max, Math.max(min, rawValue));
    rawValue = clamped;
    const pct = ((clamped - min) / span) * 100;
    openPercent = Math.round(isInverted ? 100 - pct : pct);
  } else if (
    stateVal === 'closed' ||
    stateVal === 'close' ||
    stateVal === 'off' ||
    stateVal === 'down'
  ) {
    openPercent = 0;
    rawValue = isInverted ? max : min;
  } else if (
    stateVal === 'open' ||
    stateVal === 'on' ||
    stateVal === 'up'
  ) {
    openPercent = 100;
    rawValue = isInverted ? min : max;
  } else if (stateVal === 'half' || stateVal === 'shade') {
    openPercent = 50;
    rawValue = blindOpenPercentToRaw({ min, max, step, isInverted }, 50);
  } else {
    const stateNum = parseNumericReading(stateVal);
    if (stateNum !== null) {
      const clamped = Math.min(max, Math.max(min, stateNum));
      rawValue = clamped;
      const pct = ((clamped - min) / span) * 100;
      openPercent = Math.round(isInverted ? 100 - pct : pct);
    } else {
      openPercent = 50;
    }
  }

  openPercent = Math.min(100, Math.max(0, openPercent));
  const closedPercent = 100 - openPercent;

  const isCulHm = device.type.trim().toLowerCase() === 'cul_hm';
  const openCmd = findFirstCommand(
    sets,
    isCulHm
      ? ['open', 'OPEN', 'on', 'ON', 'up', 'UP']
      : ['open', 'OPEN', 'up', 'UP', 'on', 'ON']
  );
  const closeCmd = findFirstCommand(
    sets,
    isCulHm
      ? ['close', 'closed', 'CLOSE', 'CLOSED', 'off', 'OFF', 'down', 'DOWN']
      : ['close', 'closed', 'CLOSE', 'CLOSED', 'down', 'DOWN', 'off', 'OFF']
  );
  const stopCmd = findFirstCommand(sets, ['stop', 'STOP', 'halt']);

  const favCmd = findFirstCommand(sets, [
    'my',
    'go-my',
    'fav',
    'favorite',
    'shade',
    'half',
  ]);
  const favKey = favCmd?.name.toLowerCase() || '';
  const favoriteLabel = favCmd
    ? favKey === 'shade'
      ? 'Shade'
      : favKey === 'half'
        ? 'Half'
        : 'My'
    : null;

  const tiltCmd = findFirstCommand(sets, BLIND_TILT_COMMANDS);
  const tiltMin = tiltCmd?.min ?? 0;
  const tiltMax = tiltCmd?.max ?? 100;
  const tiltStep = tiltCmd?.step ?? 5;
  const tiltReading = tiltCmd
    ? findReadingValue(r, [tiltCmd.name, ...BLIND_TILT_COMMANDS])
    : null;
  const tiltRawParsed = parseNumericReading(tiltReading?.reading.value);
  const tiltRawValue =
    tiltRawParsed !== null
      ? Math.min(tiltMax, Math.max(tiltMin, tiltRawParsed))
      : null;
  const tiltSpan = tiltMax - tiltMin || 100;
  const tiltPercent = tiltCmd
    ? tiltRawValue !== null
      ? Math.round(((tiltRawValue - tiltMin) / tiltSpan) * 100)
      : 50
    : null;

  const motion = detectBlindMotion(r, stateVal);
  const powerWatts = parseNumericReading(
    findReadingValue(r, ['power', 'ENERGY_Power', 'current_power', 'load'])
      ?.reading.value
  );

  const lastDrive = cleanOptionalText(
    findReadingValue(r, ['ASC_ShuttersLastDrive', 'last_drive'])?.reading.value
  );
  const lockOut = cleanOptionalText(
    findReadingValue(r, ['ASC_LockOut', 'lockOut'])?.reading.value
  );
  const isLocked =
    Boolean(
      lockOut && !['off', 'none', '0', 'false'].includes(lockOut.toLowerCase())
    ) || stateVal === 'blocked';
  const nextDriveUp = extractClockTime(
    findReadingValue(r, ['ASC_Time_DriveUp'])?.reading.value
  );
  const nextDriveDown = extractClockTime(
    findReadingValue(r, ['ASC_Time_DriveDown'])?.reading.value
  );

  return {
    positionCommand: posCmd?.name ?? null,
    supportsPosition,
    min,
    max,
    step,
    rawValue,
    isInverted,
    openPercent,
    closedPercent,
    openCommand: openCmd?.name ?? null,
    closeCommand: closeCmd?.name ?? null,
    stopCommand: stopCmd?.name ?? null,
    favoriteCommand: favCmd?.name ?? null,
    favoriteLabel,
    tiltCommand: tiltCmd?.name ?? null,
    tiltMin,
    tiltMax,
    tiltStep,
    tiltRawValue,
    tiltPercent,
    motion,
    powerWatts,
    lastDrive,
    lockOut,
    nextDriveUp,
    nextDriveDown,
    isLocked,
  };
}

export function parseAscShadingStatus(raw?: string | null): AscShadingStatus {
  if (!raw) return 'unknown';
  const text = raw.trim().toLowerCase();
  if (!text || text === '-') return 'unknown';
  if (/(deactivated|disabled|\boff\b|none)/.test(text)) return 'disabled';

  // Exact quoted FHEM ASC format: "INFO: current shading status is 'out' - next check in 5m"
  const quoted = text.match(
    /['"](in[\s_-]+reserved|out[\s_-]+reserved|in|out)['"]/
  );
  if (quoted) {
    const token = quoted[1];
    if (token.startsWith('in') && token.includes('reserved')) return 'in_reserved';
    if (token.startsWith('out') && token.includes('reserved')) return 'out_reserved';
    if (token === 'in') return 'in';
    if (token === 'out') return 'out';
  }

  if (/\bin[\s_-]+reserved\b/.test(text)) return 'in_reserved';
  if (/\bout[\s_-]+reserved\b/.test(text)) return 'out_reserved';
  if (text === 'in' || /\b(?:shading|status(?:\s+is)?)\s+in\b/.test(text)) {
    return 'in';
  }
  if (text === 'out' || /\b(?:shading|status(?:\s+is)?)\s+out\b/.test(text)) {
    return 'out';
  }
  return 'unknown';
}

function isWindowRecOpen(
  windowRecAttr: string | null,
  allDevices: Record<string, FhemDevice>
): boolean {
  if (!windowRecAttr) return false;
  // Format: "<deviceName>[:<readingName>]" (or space-separated list in FHEM ASC)
  const entries = windowRecAttr.split(/[\s,]+/).filter(Boolean);
  for (const entry of entries) {
    const [devName, readingHint] = entry.split(':');
    const dev = devName ? allDevices[devName] : undefined;
    if (!dev) continue;
    const targetReading = readingHint
      ? findReadingValue(dev.readings, [readingHint, 'contact', 'window', 'state'])
      : findReadingValue(dev.readings, ['contact', 'window', 'door', 'state']);
    const val = (targetReading?.reading.value || dev.internalsState || '')
      .trim()
      .toLowerCase();
    if (val === 'open' || val === 'tilted' || val === 'true' || val === '1') {
      return true;
    }
  }
  return false;
}

function isAscControlledShutter(device: FhemDevice, ascDeviceName: string): boolean {
  if (device.name === ascDeviceName || device.widgetType === 'asc') {
    return false;
  }
  const ascAttr = (device.attributes.ASC || '').trim();
  if (ascAttr && ascAttr !== '0' && ascAttr.toLowerCase() !== 'off') {
    return true;
  }
  for (const key of Object.keys(device.readings)) {
    if (
      key === 'ASC_ShuttersLastDrive' ||
      key === 'ASC_Time_DriveUp' ||
      key === 'ASC_Time_DriveDown' ||
      key === 'ASC_ShadingMessage' ||
      key === 'ASC_Enable'
    ) {
      return true;
    }
  }
  return false;
}

export interface AscMetaOptions {
  blindScaleDefault?: BlindScaleMode;
  blindScaleOverrides?: Record<string, BlindScaleOverride>;
}

/**
 * Extracts the complete "ASC Configuration and Information Summary" for an FHEM
 * AutoShuttersControl master device by combining its own global readings/attributes
 * with all ASC-managed shutters present in the device dictionary.
 */
export function getAscMeta(
  ascDevice: FhemDevice,
  allDevices: Record<string, FhemDevice>,
  options?: AscMetaOptions
): AscMeta {
  const r = ascDevice.readings;
  const attrs = ascDevice.attributes;
  const sets = ascDevice.possibleSets;

  const state = (r.state?.value || ascDevice.internalsState || 'active').trim();

  const toggles: AscGlobalToggle[] = ASC_TOGGLE_DEFS.map((def) => {
    const readingVal = (r[def.key]?.value || '').trim().toLowerCase();
    const isOn =
      readingVal === 'on' ||
      readingVal === '1' ||
      (def.key === 'ascEnable' && !readingVal && state.toLowerCase() !== 'disabled');
    return {
      key: def.key,
      label: def.label,
      isOn,
      controllable: Boolean(sets[def.key]),
    };
  });

  const isEnabled =
    toggles.find((t) => t.key === 'ascEnable')?.isOn ??
    state.toLowerCase() !== 'disabled';

  // Discover managed shutter names from both store devices and ASC master readings
  const managedNames = new Set<string>();
  const roomFallbackMap = new Map<string, string>();

  for (const dev of Object.values(allDevices)) {
    if (isAscControlledShutter(dev, ascDevice.name)) {
      managedNames.add(dev.name);
    }
  }

  for (const [key, reading] of Object.entries(r)) {
    const posMatch = key.match(/^(.+)_(PosValue|nextAstroTimeEvent)$/);
    if (posMatch && posMatch[1]) {
      managedNames.add(posMatch[1]);
    }
    if (key.startsWith('room_') && reading.value) {
      const roomName = key.slice('room_'.length).replace(/_/g, ' ');
      for (const shutterName of reading.value.split(/[\s,]+/)) {
        const clean = shutterName.trim();
        if (clean) {
          managedNames.add(clean);
          if (!roomFallbackMap.has(clean)) {
            roomFallbackMap.set(clean, roomName);
          }
        }
      }
    }
  }

  const shutters: AscShutterSummary[] = [];

  for (const name of managedNames) {
    const dev = allDevices[name];
    const nextAstroRaw = r[`${name}_nextAstroTimeEvent`]?.value;
    const nextAstroEvent =
      extractClockTime(nextAstroRaw) ?? cleanOptionalText(nextAstroRaw);

    if (dev) {
      const invOverride = resolveBlindInversionOverride(
        dev.name,
        options?.blindScaleDefault ?? 'auto',
        options?.blindScaleOverrides ?? {}
      );
      const blind = getBlindMeta(dev, invOverride);
      const dr = dev.readings;
      const da = dev.attributes;

      const ascEnableRaw = (
        dr.ASC_Enable?.value ||
        da.ASC_Enable ||
        'on'
      )
        .trim()
        .toLowerCase();
      const ascEnabled = ascEnableRaw !== 'off' && ascEnableRaw !== '0';

      const shadingRaw = cleanOptionalText(dr.ASC_ShadingMessage?.value);
      const shadingMode = cleanOptionalText(da.ASC_Shading_Mode);
      const shadingStatus =
        shadingRaw !== null
          ? parseAscShadingStatus(shadingRaw)
          : shadingMode?.toLowerCase() === 'off'
            ? 'disabled'
            : 'unknown';

      const windowRec = cleanOptionalText(da.ASC_WindowRec);
      const lockOutAttr = cleanOptionalText(da.ASC_LockOut || dr.ASC_LockOut?.value);
      const isLocked =
        blind.isLocked ||
        Boolean(
          lockOutAttr &&
            !['off', 'none', '0', 'false'].includes(lockOutAttr.toLowerCase())
        );

      shutters.push({
        name: dev.name,
        alias: dev.alias,
        room: dev.rooms[0] ?? roomFallbackMap.get(name) ?? null,
        existsInStore: true,
        openPercent: blind.openPercent,
        closedPercent: blind.closedPercent,
        motion: blind.motion,
        ascEnabled,
        driveUp: blind.nextDriveUp,
        driveDown: blind.nextDriveDown,
        nextAstroEvent,
        privacyUp: extractClockTime(dr.ASC_Time_PrivacyDriveUp?.value),
        privacyDown: extractClockTime(dr.ASC_Time_PrivacyDriveDown?.value),
        modeUp: cleanOptionalText(da.ASC_Mode_Up),
        modeDown: cleanOptionalText(da.ASC_Mode_Down),
        shadingStatus,
        shadingRaw,
        shadingMode,
        lastDrive: blind.lastDrive,
        lockOut: lockOutAttr,
        isLocked,
        antiFreeze: cleanOptionalText(da.ASC_Antifreeze),
        windowRec,
        windowOpen: isWindowRecOpen(windowRec, allDevices),
        partyMode: (da.ASC_Partymode || '').trim().toLowerCase() === 'on',
        roommate: cleanOptionalText(da.ASC_Roommate_Device),
      });
    } else {
      const posVal = parseNumericReading(r[`${name}_PosValue`]?.value);
      const openPercent =
        posVal !== null ? Math.min(100, Math.max(0, Math.round(posVal))) : 50;
      shutters.push({
        name,
        alias: name,
        room: roomFallbackMap.get(name) ?? null,
        existsInStore: false,
        openPercent,
        closedPercent: 100 - openPercent,
        motion: 'stopped',
        ascEnabled: true,
        driveUp: null,
        driveDown: null,
        nextAstroEvent,
        privacyUp: null,
        privacyDown: null,
        modeUp: null,
        modeDown: null,
        shadingStatus: 'unknown',
        shadingRaw: null,
        shadingMode: null,
        lastDrive: null,
        lockOut: null,
        isLocked: false,
        antiFreeze: null,
        windowRec: null,
        windowOpen: false,
        partyMode: false,
        roommate: null,
      });
    }
  }

  shutters.sort((a, b) => {
    const roomCmp = (a.room || '').localeCompare(b.room || '', undefined, {
      sensitivity: 'base',
    });
    if (roomCmp !== 0) return roomCmp;
    return a.alias.localeCompare(b.alias, undefined, { sensitivity: 'base' });
  });

  const enabledCount = shutters.filter((s) => s.ascEnabled).length;
  const openCount = shutters.filter((s) => s.openPercent >= 95).length;
  const closedCount = shutters.filter((s) => s.openPercent <= 5).length;
  const shadingInCount = shutters.filter(
    (s) => s.shadingStatus === 'in' || s.shadingStatus === 'in_reserved'
  ).length;
  const lockedCount = shutters.filter((s) => s.isLocked).length;
  const windowOpenCount = shutters.filter((s) => s.windowOpen).length;

  return {
    state,
    isEnabled,
    toggles,
    astroModeMorning: cleanOptionalText(attrs.ASC_autoAstroModeMorning),
    astroModeEvening: cleanOptionalText(attrs.ASC_autoAstroModeEvening),
    autoMorning: cleanOptionalText(attrs.ASC_autoShuttersControlMorning),
    autoEvening: cleanOptionalText(attrs.ASC_autoShuttersControlEvening),
    autoComfort: cleanOptionalText(attrs.ASC_autoShuttersControlComfort),
    residentsDev: cleanOptionalText(attrs.ASC_residentsDev),
    twilightDevice: cleanOptionalText(attrs.ASC_twilightDevice),
    tempSensor: cleanOptionalText(attrs.ASC_tempSensor),
    rainSensor: cleanOptionalText(attrs.ASC_rainSensor),
    windSensor: cleanOptionalText(attrs.ASC_windSensor),
    freezeTemp: cleanOptionalText(attrs.ASC_freezeTemp),
    supportsRenewTimers: Boolean(sets.renewAllTimer),
    supportsScanShutters: Boolean(sets.scanForShutters),
    supportsShutterEnableToggle: Boolean(sets.shutterASCenableToggle),
    shutters,
    totalShutters: shutters.length,
    enabledCount,
    openCount,
    closedCount,
    shadingInCount,
    lockedCount,
    windowOpenCount,
  };
}

export function getSwitchMeta(device: FhemDevice): SwitchMeta {
  const stateValue =
    device.readings.state?.value || device.internalsState || 'unknown';
  const normalized = stateValue.trim().toLowerCase();

  const isOn =
    normalized === 'on' ||
    normalized === '1' ||
    normalized === 'true' ||
    normalized === 'open' ||
    normalized.startsWith('on ') ||
    normalized.startsWith('set_on');

  const powerReading = findReadingValue(device.readings, [
    'power',
    'ENERGY_Power',
    'current_power',
    'load',
  ]);
  const energyReading = findReadingValue(device.readings, [
    'energy',
    'ENERGY_Total',
    'total_energy',
  ]);

  return {
    isOn,
    onCommand: device.possibleSets.ON ? 'ON' : 'on',
    offCommand: device.possibleSets.OFF ? 'OFF' : 'off',
    powerWatts: parseNumericReading(powerReading?.reading.value),
    energyKwh: parseNumericReading(energyReading?.reading.value),
    stateValue,
  };
}

export function getButtonMeta(device: FhemDevice): ButtonMeta {
  const stateValue = (
    device.readings.state?.value ||
    device.internalsState ||
    ''
  ).trim();
  const extracted = extractButtonActions(
    device.possibleSets,
    device.readings,
    device.internalsState,
    true
  );

  const actions: ButtonAction[] =
    extracted.length > 0
      ? extracted
      : [
          {
            id: 'state:trigger',
            label: 'Trigger',
            command: 'state',
            value: 'trigger',
            isActive: false,
          },
        ];

  const lastEventTime =
    device.readings.state?.time ||
    Object.values(device.readings)
      .map((r) => r.time)
      .filter(Boolean)
      .sort()
      .pop() ||
    null;

  const stateLower = stateValue.toLowerCase();
  const isOn = [
    'on',
    '1',
    'true',
    'active',
    'open',
    'an',
    'running',
    'playing',
  ].includes(stateLower);

  const onAction = actions.find((a) => a.value.toLowerCase() === 'on');
  const offAction = actions.find((a) => a.value.toLowerCase() === 'off');
  const explicitToggleAction = actions.find(
    (a) => a.value.toLowerCase() === 'toggle'
  );
  const isBinary = Boolean((onAction && offAction) || explicitToggleAction);

  let toggleAction: ButtonAction;
  if (onAction && offAction) {
    toggleAction = isOn ? offAction : onAction;
  } else if (explicitToggleAction) {
    toggleAction = explicitToggleAction;
  } else if (actions.length >= 2) {
    const activeIdx = actions.findIndex((a) => a.isActive);
    toggleAction = actions[(activeIdx + 1) % actions.length];
  } else {
    toggleAction = actions[0];
  }

  const activeAction = actions.find((a) => a.isActive);
  const toggleLabel = isBinary
    ? isOn
      ? 'On'
      : 'Off'
    : activeAction
      ? activeAction.label
      : toggleAction.label;

  // Preferred stateless momentary action for "Simple Press Button" mode (e.g. door buzzer / opener)
  const PRESS_PRIORITY = [
    'press',
    'trigger',
    'push',
    'pulse',
    'open',
    'unlatch',
    'ring',
    'press_short',
    'short',
    'on',
    'toggle',
  ];
  let pressAction: ButtonAction = actions[0];
  for (const candidate of PRESS_PRIORITY) {
    const match = actions.find((a) => a.value.toLowerCase() === candidate);
    if (match) {
      pressAction = match;
      break;
    }
  }

  return {
    actions,
    stateValue,
    lastEventTime,
    isOn,
    isBinary,
    toggleAction,
    toggleLabel,
    pressAction,
  };
}

function parseBoolReading(raw?: string): boolean | null {
  if (raw === undefined || raw === null) return null;
  const val = raw.trim().toLowerCase();
  if (!val) return null;
  if (val === 'true' || val === '1' || val === 'yes' || val === 'on' || val === 'ok') {
    return true;
  }
  if (val === 'false' || val === '0' || val === 'no' || val === 'off') {
    return false;
  }
  return null;
}

export function decodeLockState(raw?: string): {
  kind: LockStateKind;
  label: string;
} {
  const val = (raw || '').trim().toLowerCase();
  if (!val) return { kind: 'unknown', label: 'Unknown' };

  // Official Nuki MQTT API numeric lock states
  switch (val) {
    case '0':
      return { kind: 'uncalibrated', label: 'Uncalibrated' };
    case '1':
      return { kind: 'locked', label: 'Locked' };
    case '2':
      return { kind: 'unlocking', label: 'Unlocking…' };
    case '3':
      return { kind: 'unlocked', label: 'Unlocked' };
    case '4':
      return { kind: 'locking', label: 'Locking…' };
    case '5':
      return { kind: 'unlatched', label: 'Unlatched' };
    case '6':
      return { kind: 'unlocked', label: "Unlocked (Lock 'n' Go)" };
    case '7':
      return { kind: 'unlatching', label: 'Unlatching…' };
    case '253':
      return { kind: 'unlocking', label: 'Boot Run' };
    case '254':
      return { kind: 'jammed', label: 'Motor Blocked' };
    case '255':
      return { kind: 'unknown', label: 'Undefined' };
  }

  // Textual lock states (NUKIDevice, CUL_HM KeyMatic, HmIP-DLD, Zigbee2MQTT)
  if (/(jammed|blocked|motor\s*blocked|error)/.test(val)) {
    return { kind: 'jammed', label: 'Motor Blocked' };
  }
  if (/(unlatching|opening)/.test(val)) {
    return { kind: 'unlatching', label: 'Unlatching…' };
  }
  if (/unlocking/.test(val)) {
    return { kind: 'unlocking', label: 'Unlocking…' };
  }
  if (/locking/.test(val)) {
    return { kind: 'locking', label: 'Locking…' };
  }
  if (/(unlatched|\bopen\b)/.test(val)) {
    return { kind: 'unlatched', label: 'Unlatched' };
  }
  if (/unlocked/.test(val)) {
    return { kind: 'unlocked', label: 'Unlocked' };
  }
  if (/(locked|closed)/.test(val)) {
    return { kind: 'locked', label: 'Locked' };
  }
  if (/uncalibrated/.test(val)) {
    return { kind: 'uncalibrated', label: 'Uncalibrated' };
  }

  return { kind: 'unknown', label: raw?.trim() || 'Unknown' };
}

const NUKI_ACTIONS: Record<string, string> = {
  '1': 'Unlock',
  '2': 'Lock',
  '3': 'Unlatch',
  '4': "Lock 'n' Go",
  '5': "Lock 'n' Go (Unlatch)",
};

const NUKI_TRIGGERS: Record<string, string> = {
  '0': 'Bluetooth',
  '2': 'Button',
  '3': 'Auto-Lock',
  '6': 'Auto-Unlock',
  '171': 'HomeKit',
  '172': 'MQTT',
};

const NUKI_MODES: Record<string, string> = {
  '2': 'Door Mode',
  '3': 'Continuous Mode',
  '4': 'Maintenance',
};

/**
 * Decodes Nuki MQTT API `lockActionEvent` CSV (`<action>,<trigger>,<authId>,<codeId>,<autoUnlock>`),
 * e.g. `"2,172,0,0,0"` -> `"Lock via MQTT"`.
 */
export function parseNukiLockActionEvent(raw?: string): string | null {
  const clean = cleanOptionalText(raw);
  if (!clean) return null;
  const parts = clean.split(',').map((p) => p.trim());
  if (parts.length >= 2 && NUKI_ACTIONS[parts[0]]) {
    const action = NUKI_ACTIONS[parts[0]];
    const trigger = NUKI_TRIGGERS[parts[1]];
    return trigger ? `${action} via ${trigger}` : action;
  }
  return clean;
}

export function getLockMeta(device: FhemDevice): LockMeta {
  const r = device.readings;
  const sets = device.possibleSets;

  const rawState = (
    findReadingValue(r, ['lockState', 'state'])?.reading.value ||
    device.internalsState ||
    ''
  ).trim();
  const decoded = decodeLockState(rawState);

  const lockCmd = findFirstCommand(sets, ['lock', 'LOCK']);
  const unlockCmd = findFirstCommand(sets, ['unlock', 'UNLOCK']);
  const unlatchCmd = findFirstCommand(sets, ['unlatch', 'UNLATCH', 'open', 'OPEN']);
  const locknGoCmd = findFirstCommand(sets, ['locknGo', 'lockAndGo', 'lock_n_go']);

  const batteryPercent = parseNumericReading(
    findReadingValue(r, ['batteryChargeState', 'batteryPercent', 'battery_level'])
      ?.reading.value
  );
  const batteryCritBool = parseBoolReading(
    findReadingValue(r, ['batteryCritical'])?.reading.value
  );
  const batteryText = (
    findReadingValue(r, ['battery', 'batteryState'])?.reading.value || ''
  )
    .trim()
    .toLowerCase();
  const batteryCritical =
    batteryCritBool === true ||
    batteryText === 'low' ||
    batteryText === 'critical' ||
    (batteryPercent !== null && batteryPercent <= 20);

  const batteryCharging =
    parseBoolReading(findReadingValue(r, ['batteryCharging'])?.reading.value) ===
    true;
  const keypadBatteryCritical =
    parseBoolReading(
      findReadingValue(r, ['keypadBatteryCritical'])?.reading.value
    ) === true;
  const doorsensorBatteryCritical =
    parseBoolReading(
      findReadingValue(r, ['doorsensorBatteryCritical'])?.reading.value
    ) === true;

  // Optional door sensor state (Nuki numeric: 2=closed, 3=open; or textual)
  const doorRaw = (
    findReadingValue(r, ['doorsensorState', 'doorState', 'contact', 'door'])
      ?.reading.value || ''
  )
    .trim()
    .toLowerCase();
  let doorState: 'open' | 'closed' | null = null;
  if (doorRaw === '3' || doorRaw === 'open' || doorRaw === 'door opened') {
    doorState = 'open';
  } else if (doorRaw === '2' || doorRaw === 'closed' || doorRaw === 'door closed') {
    doorState = 'closed';
  }

  const isConnected = parseBoolReading(
    findReadingValue(r, ['connected', 'reachable'])?.reading.value
  );
  const isServerConnected = parseBoolReading(
    findReadingValue(r, ['serverConnected'])?.reading.value
  );

  const rawMode = cleanOptionalText(findReadingValue(r, ['mode'])?.reading.value);
  const modeLabel = rawMode ? NUKI_MODES[rawMode] ?? rawMode : null;

  const lastActionLabel = parseNukiLockActionEvent(
    findReadingValue(r, ['lockActionEvent', 'lastAction'])?.reading.value
  );
  const firmware = cleanOptionalText(
    findReadingValue(r, ['firmware', 'firmwareVersion'])?.reading.value
  );

  const cmdRespRaw = findReadingValue(r, ['commandResponse'])?.reading.value;
  const cmdRespNum = parseNumericReading(cmdRespRaw);
  const commandError = cmdRespNum !== null && cmdRespNum !== 0;

  return {
    stateKind: decoded.kind,
    stateLabel: decoded.label,
    rawState,
    isLocked: decoded.kind === 'locked',
    isMoving:
      decoded.kind === 'locking' ||
      decoded.kind === 'unlocking' ||
      decoded.kind === 'unlatching',
    isJammed: decoded.kind === 'jammed',
    lockCommand: lockCmd?.name ?? null,
    unlockCommand: unlockCmd?.name ?? null,
    unlatchCommand: unlatchCmd?.name ?? null,
    locknGoCommand: locknGoCmd?.name ?? null,
    batteryPercent: batteryPercent !== null ? Math.round(batteryPercent) : null,
    batteryCritical,
    batteryCharging,
    keypadBatteryCritical,
    doorsensorBatteryCritical,
    doorState,
    isConnected,
    isServerConnected,
    modeLabel,
    lastActionLabel,
    firmware,
    commandError,
    commandResponseCode: cmdRespNum,
  };
}

function cleanOptionalText(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-' || trimmed.toLowerCase() === 'none') {
    return null;
  }
  return trimmed;
}

export function getPresenceMeta(device: FhemDevice): PresenceMeta {
  const rawState = (
    device.readings.state?.value ||
    device.internalsState ||
    'unknown'
  ).trim();
  const lower = rawState.toLowerCase();
  const normalizedState: PresenceState | 'unknown' = PRESENCE_STATE_SET.has(lower)
    ? (lower as PresenceState)
    : 'unknown';

  const presenceReading = findReadingValue(device.readings, ['presence']);
  const isPresent = presenceReading
    ? presenceReading.reading.value.trim().toLowerCase() === 'present'
    : ['home', 'gotosleep', 'asleep', 'awoken'].includes(lower);

  const isGroup =
    device.type.trim().toLowerCase() === 'residents' ||
    device.readings.residentsTotal !== undefined;

  // Always expose all 6 standard FHEM RESIDENTS/ROOMMATE states in daily-cycle order,
  // plus any custom state enum entries exposed by the device's PossibleSets.
  const states: string[] = [...PRESENCE_STATES];
  const seen = new Set<string>(states);
  for (const opt of device.possibleSets.state?.options ?? []) {
    const clean = opt.trim();
    const key = clean.toLowerCase();
    if (clean && key !== 'noarg' && !seen.has(key)) {
      seen.add(key);
      states.push(clean);
    }
  }

  const residentsTotal = parseNumericReading(
    findReadingValue(device.readings, ['residentsTotal'])?.reading.value
  );
  const residentsPresent = parseNumericReading(
    findReadingValue(device.readings, ['residentsTotalPresent'])?.reading.value
  );
  const residentsHome = parseNumericReading(
    findReadingValue(device.readings, ['residentsHome'])?.reading.value
  );
  const residentsAsleep = parseNumericReading(
    findReadingValue(device.readings, ['residentsAsleep'])?.reading.value
  );
  const residentsAbsent = parseNumericReading(
    findReadingValue(device.readings, ['residentsTotalAbsent', 'residentsAbsent'])
      ?.reading.value
  );

  const mood = cleanOptionalText(
    findReadingValue(device.readings, ['mood'])?.reading.value
  );
  const location = cleanOptionalText(
    findReadingValue(device.readings, ['location'])?.reading.value
  );
  const lastState = cleanOptionalText(
    findReadingValue(device.readings, ['lastState'])?.reading.value
  );

  return {
    state: rawState || 'unknown',
    normalizedState,
    isPresent,
    isGroup,
    states,
    residentsTotal,
    residentsPresent,
    residentsHome,
    residentsAsleep,
    residentsAbsent,
    mood,
    location,
    lastState,
  };
}

const COMPASS_POINTS = [
  'N',
  'NNE',
  'NE',
  'ENE',
  'E',
  'ESE',
  'SE',
  'SSE',
  'S',
  'SSW',
  'SW',
  'WSW',
  'W',
  'WNW',
  'NW',
  'NNW',
];

const COMPASS_TO_DEG: Record<string, number> = {
  n: 0,
  nne: 22.5,
  nno: 22.5,
  ne: 45,
  no: 45,
  ene: 67.5,
  ono: 67.5,
  e: 90,
  o: 90,
  ese: 112.5,
  oso: 112.5,
  se: 135,
  so: 135,
  sse: 157.5,
  sso: 157.5,
  s: 180,
  ssw: 202.5,
  sw: 225,
  wsw: 247.5,
  w: 270,
  wnw: 292.5,
  nw: 315,
  nnw: 337.5,
  north: 0,
  nord: 0,
  northeast: 45,
  nordost: 45,
  east: 90,
  ost: 90,
  southeast: 135,
  südost: 135,
  suedost: 135,
  south: 180,
  süd: 180,
  sued: 180,
  southwest: 225,
  südwest: 225,
  suedwest: 225,
  west: 270,
  northwest: 315,
  nordwest: 315,
};

function degreesToCompass(deg: number): string {
  const normalized = ((deg % 360) + 360) % 360;
  const idx = Math.round(normalized / 22.5) % 16;
  return COMPASS_POINTS[idx] || 'N';
}

export function classifyWeatherCondition(
  conditionText?: string | null,
  iconHint?: string | null
): WeatherConditionKind {
  const text = `${conditionText || ''} ${iconHint || ''}`.trim().toLowerCase();
  if (!text) return 'unknown';

  if (/(thunder|storm|gewitter|unwetter|lightning|\b11[dn]\b|tstorm)/.test(text)) {
    return 'storm';
  }
  if (/(snow|schnee|sleet|graupel|schneeregen|hail|hagel|blizzard|\bice\b|eisregen|glatteis|\bfrost\b|\b13[dn]\b)/.test(text)) {
    return 'snow';
  }
  if (/(drizzle|niesel|sprühregen|spruehregen)/.test(text)) {
    return 'drizzle';
  }
  if (/(rain|regen|shower|schauer|\bwet\b|\b09[dn]\b|\b10[dn]\b)/.test(text)) {
    return 'rain';
  }
  if (/(fog|\bmist\b|haze|nebel|dunst|\b50[dn]\b)/.test(text)) {
    return 'fog';
  }
  if (/(partly|mostly\s+(sunny|clear)|scattered|few\s+clouds|leicht\s+bewölkt|leicht\s+bewoelkt|meist\s+(sonnig|klar)|heiter|wechselhaft|wolkig|\b02[dn]\b|\b03[dn]\b)/.test(text)) {
    return 'partly_cloudy';
  }
  if (/(cloud|overcast|bewölkt|bewoelkt|bedeckt|trüb|trueb|\b04[dn]\b)/.test(text)) {
    return 'cloudy';
  }
  if (/(wind|breez|gale|sturm|böig|boeig)/.test(text)) {
    return 'wind';
  }
  if (/(clear|sunny|\bsun\b|sonnig|klar|wolkenlos|fair|\b01[dn]\b)/.test(text)) {
    return 'clear';
  }

  return 'unknown';
}

function computeDewPoint(tempC: number, humidityPct: number): number | null {
  if (humidityPct <= 0 || humidityPct > 100) return null;
  const a = 17.625;
  const b = 243.04;
  const alpha = Math.log(humidityPct / 100) + (a * tempC) / (b + tempC);
  const dp = (b * alpha) / (a - alpha);
  return Number.isFinite(dp) ? Number(dp.toFixed(1)) : null;
}

function computeFeelsLike(
  tempC: number,
  humidityPct: number | null,
  windKmh: number | null
): number | null {
  // Standard North American / WMO wind chill formula (T <= 10 °C, wind >= 4.8 km/h)
  if (tempC <= 10 && windKmh !== null && windKmh >= 4.8) {
    const vPow = Math.pow(windKmh, 0.16);
    const wc = 13.12 + 0.6215 * tempC - 11.37 * vPow + 0.3965 * tempC * vPow;
    return Number(wc.toFixed(1));
  }
  // Steadman / Rothfusz heat index (T >= 27 °C, RH >= 40%)
  if (tempC >= 27 && humidityPct !== null && humidityPct >= 40) {
    const hi =
      -8.78469475556 +
      1.61139411 * tempC +
      2.33854883889 * humidityPct -
      0.14611605 * tempC * humidityPct -
      0.012308094 * tempC * tempC -
      0.0164248277778 * humidityPct * humidityPct +
      0.002211732 * tempC * tempC * humidityPct +
      0.00072546 * tempC * humidityPct * humidityPct -
      0.000003582 * tempC * tempC * humidityPct * humidityPct;
    return Number(hi.toFixed(1));
  }
  return null;
}

function extractClockTime(raw?: string | null): string | null {
  if (!raw) return null;
  const match = raw.match(/\b(\d{1,2}:\d{2})\b/);
  if (!match) return null;
  const [h, m] = match[1].split(':');
  return `${h.padStart(2, '0')}:${m}`;
}

function parseWindDirection(
  readings: Record<string, FhemReading>
): { deg: number | null; text: string | null } {
  const dirReading = findReadingValue(readings, [
    'wind_direction',
    'windDirection',
    'windDir',
    'wind_dir',
    'wind_bearing',
    'fc0_windDir',
  ]);
  if (dirReading) {
    const raw = dirReading.reading.value.trim();
    const numeric = parseNumericReading(raw);
    if (numeric !== null && /^\s*\d+(\.\d+)?(\s*(°|deg))?\s*$/i.test(raw)) {
      const normalized = ((numeric % 360) + 360) % 360;
      return { deg: Math.round(normalized), text: degreesToCompass(normalized) };
    }
    const key = raw.toLowerCase();
    if (COMPASS_TO_DEG[key] !== undefined) {
      const deg = COMPASS_TO_DEG[key];
      return { deg: Math.round(deg), text: degreesToCompass(deg) };
    }
    if (raw && raw !== '-') {
      return { deg: null, text: raw.toUpperCase().slice(0, 6) };
    }
  }

  // Parse FHEM 59_Weather "Wind: NW 18 km/h" or "Wind: West mit 14 km/h"
  const cond = findReadingValue(readings, ['wind_condition'])?.reading.value;
  if (cond) {
    const stripped = cond.replace(
      /\b\d+(?:[.,]\d+)?\s*(?:km\/h|m\/s|mph|kt|kn|bft)\b/gi,
      ''
    );
    const match = stripped.match(
      /\b(Northeast|Nordost|Southeast|Südost|Suedost|Southwest|Südwest|Suedwest|Northwest|Nordwest|North|Nord|East|Ost|South|Süd|Sued|West|NNE|NNW|NNO|ENE|ONO|ESE|OSO|SSE|SSO|SSW|WSW|WNW|NE|NO|NW|SE|SO|SW|N|E|O|S|W)\b/i
    );
    if (match) {
      const key = match[1].toLowerCase();
      if (COMPASS_TO_DEG[key] !== undefined) {
        const deg = COMPASS_TO_DEG[key];
        return { deg: Math.round(deg), text: degreesToCompass(deg) };
      }
    }
  }

  return { deg: null, text: null };
}

function parsePressureTrend(
  readings: Record<string, FhemReading>
): 'up' | 'down' | 'steady' | null {
  const trendReading = findReadingValue(readings, [
    'pressure_trend_sym',
    'pressure_trend_txt',
    'pressure_trend',
    'pressureTrend',
  ]);
  if (!trendReading) return null;
  const val = trendReading.reading.value.trim().toLowerCase();
  if (val === '+' || val === '1' || /(rising|up|steigend|increase)/.test(val)) {
    return 'up';
  }
  if (val === '-' || val === '-1' || /(falling|down|fallend|decrease)/.test(val)) {
    return 'down';
  }
  if (val === '0' || val === '=' || /(steady|stable|stabil|constant|gleichbleibend)/.test(val)) {
    return 'steady';
  }
  return null;
}

function extractForecastDays(
  readings: Record<string, FhemReading>
): WeatherForecastDay[] {
  const days: WeatherForecastDay[] = [];

  // FHEM Weather uses fc1..fc5 (1-based, fc1 = today/day 1);
  // PROPLANTA & DWD_OpenData use fc0..fc5 (0-based, fc0 = today).
  const hasZeroBased =
    findReadingValue(readings, [
      'fc0_tempMax',
      'fc0_tempMin',
      'fc0_weatherDay',
      'fc0_Tx',
    ]) !== null;
  const startIdx = hasZeroBased ? 0 : 1;

  for (let i = startIdx; i < startIdx + 6; i++) {
    const prefix = `fc${i}_`;
    const dayRaw = findReadingValue(readings, [
      `${prefix}day_of_week`,
      `${prefix}weekday`,
      `${prefix}date`,
    ])?.reading.value.trim();

    const conditionRaw = cleanOptionalText(
      findReadingValue(readings, [
        `${prefix}condition`,
        `${prefix}weatherDay`,
        `${prefix}wwd`,
      ])?.reading.value
    );
    const iconRaw = findReadingValue(readings, [
      `${prefix}icon`,
      `${prefix}weatherDayIcon`,
      `${prefix}code`,
    ])?.reading.value;

    const tempMin = parseNumericReading(
      findReadingValue(readings, [
        `${prefix}low_c`,
        `${prefix}tempMin`,
        `${prefix}Tn`,
        `${prefix}temp_min`,
      ])?.reading.value
    );
    const tempMax = parseNumericReading(
      findReadingValue(readings, [
        `${prefix}high_c`,
        `${prefix}tempMax`,
        `${prefix}Tx`,
        `${prefix}temp_max`,
      ])?.reading.value
    );
    const rainChance = parseNumericReading(
      findReadingValue(readings, [
        `${prefix}pop`,
        `${prefix}chOfRainDay`,
        `${prefix}chOfRain`,
        `${prefix}rainProb`,
        `${prefix}R101`,
      ])?.reading.value
    );
    const rainMm = parseNumericReading(
      findReadingValue(readings, [
        `${prefix}rain`,
        `${prefix}RR1c`,
        `${prefix}precipitation`,
      ])?.reading.value
    );

    if (
      tempMin === null &&
      tempMax === null &&
      !conditionRaw &&
      rainChance === null
    ) {
      continue;
    }

    let dayLabel = dayRaw || (i === startIdx ? 'Today' : `Day ${days.length + 1}`);
    // Shorten ISO/German dates like "2026-12-18" or "18.12.2026" cleanly
    if (/^\d{4}-\d{2}-\d{2}$/.test(dayLabel)) {
      const parsed = new Date(`${dayLabel}T12:00:00`);
      if (!Number.isNaN(parsed.getTime())) {
        dayLabel = parsed.toLocaleDateString(undefined, { weekday: 'short' });
      }
    } else if (/^\d{2}\.\d{2}\.\d{4}$/.test(dayLabel)) {
      const [dd, mm, yyyy] = dayLabel.split('.');
      const parsed = new Date(`${yyyy}-${mm}-${dd}T12:00:00`);
      if (!Number.isNaN(parsed.getTime())) {
        dayLabel = parsed.toLocaleDateString(undefined, { weekday: 'short' });
      }
    } else if (dayLabel.length > 10) {
      dayLabel = dayLabel.slice(0, 3);
    }

    days.push({
      dayLabel,
      condition: conditionRaw,
      conditionKind: classifyWeatherCondition(conditionRaw, iconRaw),
      tempMin,
      tempMax,
      rainChance,
      rainMm,
    });
  }

  return days.slice(0, 5);
}

export function getWeatherMeta(device: FhemDevice): WeatherMeta {
  const r = device.readings;

  const temperature = parseNumericReading(
    findReadingValue(r, [...TEMP_READINGS, 'temp_c', 'fc0_temp'])?.reading.value
  );
  const humidity = parseNumericReading(
    findReadingValue(r, ['humidity', 'relHumidity', 'fc0_humidity'])?.reading.value
  );
  const pressure = parseNumericReading(
    findReadingValue(r, ['pressure', 'pressure_nn', 'fc0_pressure'])?.reading.value
  );
  const pressureTrend = parsePressureTrend(r);

  const windReading = findReadingValue(r, [
    'wind_speed',
    'windSpeed',
    'wind',
    'wind_condition',
    'fc0_wind',
  ]);
  const windRaw = windReading?.reading.value || '';
  const windSpeed = parseNumericReading(windRaw);
  const windUnit = /m\/s/i.test(windRaw) ? 'm/s' : 'km/h';
  const windKmh =
    windSpeed !== null
      ? windUnit === 'm/s'
        ? windSpeed * 3.6
        : windSpeed
      : null;

  const windGust = parseNumericReading(
    findReadingValue(r, ['wind_gust', 'windGust', 'gust'])?.reading.value
  );
  const windDir = parseWindDirection(r);

  const condition = cleanOptionalText(
    findReadingValue(r, ['condition', 'weather', 'fc0_weatherDay', 'fc1_condition'])
      ?.reading.value
  );
  const iconHint =
    findReadingValue(r, ['icon', 'code', 'fc0_weatherDayIcon', 'fc1_icon'])
      ?.reading.value || '';
  const conditionKind = classifyWeatherCondition(condition, iconHint);
  const isNight = /(\b\d{2}n\b|^nt_|night|nacht)/i.test(
    `${iconHint} ${condition || ''}`
  );

  const explicitFeelsLike = parseNumericReading(
    findReadingValue(r, [
      'wind_chill',
      'windchill',
      'feels_like',
      'feelsLike',
      'apparent_temperature',
      'temp_feels',
    ])?.reading.value
  );
  const feelsLike =
    explicitFeelsLike ??
    (temperature !== null
      ? computeFeelsLike(temperature, humidity, windKmh)
      : null);

  const explicitDewPoint = parseNumericReading(
    findReadingValue(r, ['dewPoint', 'dewpoint', 'dew_point', 'taupunkt'])
      ?.reading.value
  );
  const dewPoint =
    explicitDewPoint ??
    (temperature !== null && humidity !== null
      ? computeDewPoint(temperature, humidity)
      : null);

  const rainRate = parseNumericReading(
    findReadingValue(r, ['rain_1h', 'rain', 'precipitation', 'rainRate'])
      ?.reading.value
  );
  const rainToday = parseNumericReading(
    findReadingValue(r, ['rain_today', 'rainToday', 'rain_24h', 'fc0_rain'])
      ?.reading.value
  );
  const rainChance = parseNumericReading(
    findReadingValue(r, [
      'fc0_chOfRainDay',
      'fc1_pop',
      'fc1_chOfRainDay',
      'pop',
      'rainProb',
    ])?.reading.value
  );

  const cloudCover = parseNumericReading(
    findReadingValue(r, ['cloudCover', 'clouds', 'cloudiness', 'fc0_cloud'])
      ?.reading.value
  );
  const uvIndex = parseNumericReading(
    findReadingValue(r, ['uvIndex', 'uv', 'uvi', 'fc0_uv'])?.reading.value
  );
  const illuminance = parseNumericReading(
    findReadingValue(r, ['lux', 'illuminance', 'luminance', 'brightness'])
      ?.reading.value
  );

  const visRaw = findReadingValue(r, ['visibility'])?.reading.value;
  const visNum = parseNumericReading(visRaw);
  const visibilityKm =
    visNum !== null ? (visNum > 100 ? Number((visNum / 1000).toFixed(1)) : visNum) : null;

  const sunrise = extractClockTime(
    findReadingValue(r, ['sunrise', 'sunriseTime', 'sun_rise', 'fc0_sunRise'])
      ?.reading.value
  );
  const sunset = extractClockTime(
    findReadingValue(r, ['sunset', 'sunsetTime', 'sun_set', 'fc0_sunSet'])
      ?.reading.value
  );

  const alertText = cleanOptionalText(
    findReadingValue(r, [
      'a_0_headline',
      'warn_0_headline',
      'weatherWarning',
      'warning',
      'alert',
    ])?.reading.value
  );

  const forecast = extractForecastDays(r);

  const tempMin =
    parseNumericReading(
      findReadingValue(r, ['temp_min', 'fc0_tempMin', 'fc1_low_c'])?.reading.value
    ) ??
    forecast[0]?.tempMin ??
    null;
  const tempMax =
    parseNumericReading(
      findReadingValue(r, ['temp_max', 'fc0_tempMax', 'fc1_high_c'])?.reading.value
    ) ??
    forecast[0]?.tempMax ??
    null;

  const supportsRefresh = Boolean(device.possibleSets.update);

  return {
    temperature,
    feelsLike,
    dewPoint,
    tempMin,
    tempMax,
    condition,
    conditionKind,
    isNight,
    humidity,
    pressure,
    pressureTrend,
    windSpeed,
    windUnit,
    windGust,
    windDirectionDeg: windDir.deg,
    windDirectionText: windDir.text,
    rainRate,
    rainToday,
    rainChance,
    cloudCover,
    uvIndex,
    illuminance,
    visibilityKm,
    sunrise,
    sunset,
    alertText,
    forecast,
    supportsRefresh,
  };
}

export const DEFAULT_SENSOR_ENERGY_READINGS = [
  'energy',
  'ENERGY_Total',
  'total_energy',
] as const;

function formatEnergyReadingValue(
  readingKey: string,
  rawValue: string
): { value: string; unit?: string } {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    return { value: '—' };
  }

  // Match a simple numeric reading with optional explicit unit (e.g. "14.52", "1.84 kWh", "350 Wh", "12.3 m3")
  const simpleMatch = trimmed.match(
    /^(-?\d+(?:[.,]\d+)?)\s*([a-zA-Zµμ°%³²/]+)?$/
  );
  if (!simpleMatch) {
    // Preserve multi-token or pre-formatted text strings (e.g. FHEM statistics strings) verbatim
    return { value: trimmed };
  }

  const num = Number(simpleMatch[1].replace(',', '.'));
  if (!Number.isFinite(num)) {
    return { value: trimmed };
  }

  const rawUnit = (simpleMatch[2] || '').trim();
  let unit: string;
  if (rawUnit) {
    const uLower = rawUnit.toLowerCase();
    if (uLower === 'kwh') unit = 'kWh';
    else if (uLower === 'wh') unit = 'Wh';
    else if (uLower === 'mwh') unit = 'MWh';
    else if (uLower === 'w') unit = 'W';
    else if (uLower === 'm3' || uLower === 'm³' || uLower === 'cbm') unit = 'm³';
    else unit = rawUnit;
  } else {
    const kLower = readingKey.trim().toLowerCase();
    if (/(?:^|[_.-])mwh\b/.test(kLower)) {
      unit = 'MWh';
    } else if (
      /(?:^|[_.-])wh\b/.test(kLower) &&
      !/(?:^|[_.-])[km]wh\b/.test(kLower)
    ) {
      unit = 'Wh';
    } else if (/(?:^|[_.-])(m3|m³|cbm)\b/.test(kLower)) {
      unit = 'm³';
    } else if (/(?:^|[_.-])(watt|power)\b/.test(kLower)) {
      unit = 'W';
    } else {
      unit = 'kWh';
    }
  }

  const formatted =
    unit === 'Wh' || unit === 'W'
      ? Math.abs(num) >= 10
        ? Math.round(num).toString()
        : num.toFixed(1)
      : num.toFixed(2);

  return { value: formatted, unit };
}

function buildStateSensorMetric(
  readings: Record<string, FhemReading>,
  internalsState: string
): SensorMetric {
  const stateVal = readings.state?.value || internalsState || '—';
  const lower = stateVal.trim().toLowerCase();
  let tone: SensorMetric['tone'] = 'default';
  if (['open', 'tilted', 'alarm', 'wet', 'dead', 'dry', 'drying'].includes(lower)) {
    tone = 'warn';
  } else if (['closed', 'ok', 'alive', 'present'].includes(lower)) {
    tone = 'good';
  } else if (['on', 'running', 'active'].includes(lower)) {
    tone = 'accent';
  }
  return {
    key: 'state',
    label: 'State',
    value: stateVal,
    tone,
    kind:
      lower === 'open' || lower === 'closed' || lower === 'tilted'
        ? 'contact'
        : 'generic',
  };
}

export function extractSensorMetrics(
  device: FhemDevice,
  energyReadingOverride?: string
): SensorMetric[] {
  const metrics: SensorMetric[] = [];
  const readings = device.readings;

  // Water / Leak
  const water = findReadingValue(readings, SENSOR_WATER_READINGS);
  if (water) {
    const parsedWater = parseWaterSensorState(water.reading.value);
    if (parsedWater !== 'unknown') {
      metrics.push({
        key: water.key,
        label: 'Water',
        value:
          parsedWater === 'wet'
            ? 'Detected'
            : parsedWater === 'damp'
              ? 'Damp'
              : 'Dry',
        tone:
          parsedWater === 'wet'
            ? 'alert'
            : parsedWater === 'damp'
              ? 'warn'
              : 'good',
        kind: 'water',
      });
    }
  }

  // Contact / Door / Window
  const contact = findReadingValue(readings, ['contact', 'window', 'door']);
  if (contact) {
    const parsedState = parseSensorContactState(contact.reading.value, contact.key);
    const isOpen = parsedState === 'open' || parsedState === 'tilted';
    metrics.push({
      key: contact.key,
      label: contact.key === 'window' ? 'Window' : contact.key === 'door' ? 'Door' : 'Contact',
      value: contact.reading.value,
      tone: isOpen ? 'warn' : parsedState === 'closed' ? 'good' : 'default',
      kind: 'contact',
    });
  }

  // Motion / Occupancy
  const motion = findReadingValue(readings, [
    'motion',
    'occupancy',
    'presence',
    'bewegung',
    'pir',
    'movement',
  ]);
  if (motion) {
    const val = motion.reading.value.trim().toLowerCase();
    const active =
      val === 'motion' ||
      val.startsWith('motion ') ||
      val === 'on' ||
      val === 'true' ||
      val === 'present' ||
      val === 'detected' ||
      val === 'occupied' ||
      val === 'bewegung' ||
      val === '1';
    metrics.push({
      key: motion.key,
      label: motion.key === 'presence' ? 'Presence' : 'Motion',
      value: active ? 'Detected' : 'Clear',
      tone: active ? 'accent' : 'default',
      kind: 'motion',
    });
  }

  // Temperature
  const temp = findReadingValue(readings, TEMP_READINGS);
  if (temp) {
    const num = parseNumericReading(temp.reading.value);
    metrics.push({
      key: temp.key,
      label: 'Temp',
      value: num !== null ? num.toFixed(1) : temp.reading.value,
      unit: '°C',
      tone: num !== null && num < 14 ? 'warn' : 'default',
      kind: 'temperature',
    });
  }

  // Humidity
  const humidity = findReadingValue(readings, ['humidity', 'relHumidity']);
  if (humidity) {
    const num = parseNumericReading(humidity.reading.value);
    metrics.push({
      key: humidity.key,
      label: 'Humidity',
      value: num !== null ? Math.round(num).toString() : humidity.reading.value,
      unit: '%',
      tone: num !== null && num >= 70 ? 'warn' : 'default',
      kind: 'humidity',
    });
  }

  // Pressure
  const pressure = findReadingValue(readings, ['pressure']);
  if (pressure) {
    const num = parseNumericReading(pressure.reading.value);
    metrics.push({
      key: pressure.key,
      label: 'Pressure',
      value: num !== null ? Math.round(num).toString() : pressure.reading.value,
      unit: 'hPa',
      kind: 'pressure',
    });
  }

  // CO2 / Air Quality
  const co2 = findReadingValue(readings, ['co2', 'CO2', 'voc', 'pm25']);
  if (co2) {
    const num = parseNumericReading(co2.reading.value);
    const isCo2 = co2.key.toLowerCase() === 'co2';
    metrics.push({
      key: co2.key,
      label: co2.key.toUpperCase(),
      value: num !== null ? Math.round(num).toString() : co2.reading.value,
      unit: isCo2 ? 'ppm' : 'µg/m³',
      tone: isCo2 && num !== null && num > 1200 ? 'warn' : 'default',
      kind: 'air',
    });
  }

  // Illuminance
  const lux = findReadingValue(readings, [
    'lux',
    'illuminance',
    'illuminance_lux',
    'luminance',
    'brightness',
    'helligkeit',
    'lightlevel',
    'light_level',
  ]);
  if (lux) {
    const num = parseNumericReading(lux.reading.value);
    metrics.push({
      key: lux.key,
      label: 'Light',
      value: num !== null ? Math.round(num).toString() : lux.reading.value,
      unit: 'lx',
      kind: 'illuminance',
    });
  }

  // Power / Energy
  const power = findReadingValue(readings, ['power', 'ENERGY_Power', 'current_power']);
  if (power) {
    const num = parseNumericReading(power.reading.value);
    metrics.push({
      key: power.key,
      label: 'Power',
      value: num !== null ? num.toFixed(num < 10 ? 1 : 0) : power.reading.value,
      unit: 'W',
      tone: num !== null && num > 1500 ? 'warn' : 'accent',
      kind: 'power',
    });
  }

  const customEnergyKey = energyReadingOverride?.trim() || '';
  let customEnergyMetric: SensorMetric | null = null;

  if (customEnergyKey) {
    const customEnergy = findReadingValue(readings, [customEnergyKey]);
    const resolvedKey = customEnergy?.key ?? customEnergyKey;
    const rawVal =
      customEnergy?.reading.value ??
      (customEnergyKey.toLowerCase() === 'state' ? device.internalsState : '');
    const formatted = formatEnergyReadingValue(resolvedKey, rawVal);
    customEnergyMetric = {
      key: resolvedKey,
      label: 'Energy',
      sublabel: resolvedKey,
      value: formatted.value,
      unit: formatted.unit,
      kind: 'energy',
    };
    metrics.push(customEnergyMetric);
  } else {
    const energy = findReadingValue(readings, [...DEFAULT_SENSOR_ENERGY_READINGS]);
    if (energy) {
      const num = parseNumericReading(energy.reading.value);
      metrics.push({
        key: energy.key,
        label: 'Energy',
        value: num !== null ? num.toFixed(2) : energy.reading.value,
        unit: 'kWh',
        kind: 'energy',
      });
    }
  }

  // Active tamper / sabotage alert (only shown when triggered to avoid idle noise)
  const tampered = findReadingValue(readings, ['tampered', 'sabotageError']);
  if (tampered) {
    const tVal = tampered.reading.value.trim().toLowerCase();
    if (['1', 'true', 'yes', 'on', 'alarm', 'tampered', 'detected'].includes(tVal)) {
      metrics.push({
        key: tampered.key,
        label: 'Tamper',
        value: 'Alert',
        tone: 'alert',
        kind: 'generic',
      });
    }
  }

  // When a custom energy reading is configured, include the device's `state` reading
  // alongside the selected energy metric (unless `state` itself was chosen as the energy reading).
  if (
    customEnergyKey &&
    customEnergyKey.toLowerCase() !== 'state' &&
    Boolean((readings.state?.value || device.internalsState || '').trim()) &&
    !metrics.some((m) => m.key === 'state')
  ) {
    metrics.unshift(buildStateSensorMetric(readings, device.internalsState));
  }

  // Fallback to state reading if nothing specific was matched
  if (metrics.length === 0) {
    metrics.push(buildStateSensorMetric(readings, device.internalsState));
  }

  if (metrics.length <= 4) {
    return metrics;
  }

  // Keep user-selected custom energy metric visible even when > 4 readings exist
  const sliced = metrics.slice(0, 4);
  if (
    customEnergyMetric &&
    !sliced.some((m) => m.key === customEnergyMetric!.key)
  ) {
    sliced[sliced.length - 1] = customEnergyMetric;
  }
  return sliced;
}

const SENSOR_LUX_READINGS = [
  'lux',
  'illuminance',
  'illuminance_lux',
  'luminance',
  'brightness',
  'helligkeit',
  'lightlevel',
  'light_level',
];

const SENSOR_MOTION_READINGS = [
  'motion',
  'occupancy',
  'presence',
  'bewegung',
  'pir',
  'movement',
];

export const SENSOR_WATER_READINGS = [
  'water',
  'water_leak',
  'waterLeak',
  'water_detected',
  'waterDetected',
  'leak',
  'leakage',
  'flood',
  'wet',
  'wasser',
];

const SENSOR_CLIMATE_OR_POWER_READINGS = [
  ...TEMP_READINGS,
  'humidity',
  'relHumidity',
  'pressure',
  'co2',
  'CO2',
  'voc',
  'pm25',
  'power',
  'ENERGY_Power',
  'current_power',
  'energy',
  'ENERGY_Total',
  'total_energy',
];

const SENSOR_DOOR_HINT =
  /t[üu]r|tuer|door|haust[üu]r|eingang|terrassent[üu]r|balkont[üu]r|kellert[üu]r|nebeneingang|garagentor|\btor\b|gate|pforte|briefkasten/i;
const SENSOR_WINDOW_HINT =
  /fenster|window|dachfenster|velux|kipp|oberlicht|luke|\bfk\b|hm-sec-rhs|hmip-srh/i;
const SENSOR_MOTION_HINT =
  /bewegung|motion|pr[aä]senz|occupancy|\bpir\b|melder|hm-sec-mdir|hm-sen-mdir|smi55|zllpresence/i;
const SENSOR_NON_MOTION_DETECTOR_HINT = /rauch|smoke|wasser|water|leak|gas|co2|brand|fire/i;
const SENSOR_BRIGHTNESS_HINT =
  /helligkeit|brightness|lichtsensor|illuminance|luminance|\blux\b|d[aä]mmerung|twilight|lightlevel|hm-sen-li|zlllightlevel|bh1750|tsl2561|veml/i;
const SENSOR_CONTACT_MODEL_HINT =
  /hm-sec-sc|hmip-swdo|hm-sec-rhs|hmip-srh|reed|contact|magnet|doorwindow/i;
const SENSOR_WATER_MODEL_HINT =
  /lumi\.sensor_wleak|zhawater|hm-sec-wds|hmip-swd|water[_ -]?leak|wleak|flood[_ -]?sensor|shellyflood|snzb-05|sjcgq11lm|fgfs-101/i;
const SENSOR_WATER_HINT =
  /wassersensor|wassermelder|wasserwarner|water[\s_-]?sensor|water[\s_-]?leak|water[\s_-]?detector|leak[\s_-]?sensor|leak[\s_-]?detector|leckmelder|feuchtigkeitsmelder|hochwasser|flood[\s_-]?sensor/i;
const SENSOR_APPLIANCE_ICON_HINT =
  /scene_dishwasher|scene_washing_machine|scene_laundry|ventilator_wind|dishwasher|washing_machine|waschmaschine|geschirrsp|['"]dry['"]|(?:^|\s)dry\s*:/i;
const SENSOR_APPLIANCE_HINT =
  /geschirrsp[üu]l|sp[üu]lmaschine|dishwasher|waschmasch|washing[\s_-]?machine|w[äa]schetrockner|\btrockner\b|\bdryer\b/i;

const WATER_DRY_TOKENS = new Set([
  '0',
  'false',
  'off',
  'dry',
  'trocken',
  'ok',
  'clear',
  'cleared',
  'none',
  'normal',
  'no',
  'no_leak',
  'noleak',
  'no leak',
  'kein wasser',
  'kein leck',
  'inactive',
  'idle',
]);

const WATER_DAMP_TOKENS = new Set(['damp', 'feucht', 'moisture']);

const WATER_WET_TOKENS = new Set([
  '1',
  'true',
  'on',
  'wet',
  'nass',
  'leak',
  'leakage',
  'water',
  'wasser',
  'flood',
  'flooded',
  'alarm',
  'detected',
  'triggered',
  'yes',
  'water_leak',
  'water leak',
  'wasser erkannt',
  'wasseralarm',
  'leck',
]);

export function parseWaterSensorState(raw?: string): SensorWaterState {
  if (!raw) return 'unknown';
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return 'unknown';

  // Formatted state strings such as FHEM stateFormat "Alarm: 0 Temperatur: 26" or
  // Z-Wave "Water: Event cleared" / "Water: Water Leak detected"
  if (
    /(?:^|[\s,;])(?:water|wasser|leak|flood|alarm)\s*[:=]\s*(?:event\s+cleared|cleared|no[\s_-]?leak|kein[\s_-]?(?:wasser|leck)|dry|trocken|ok|none|normal|clear|off|false|no|0)(?=$|[\s,;])/i.test(
      trimmed
    )
  ) {
    return 'dry';
  }
  if (
    /(?:^|[\s,;])(?:water|wasser|leak|flood|alarm)\s*[:=]\s*(?:damp|feucht|moisture)(?=$|[\s,;])/i.test(
      trimmed
    )
  ) {
    return 'damp';
  }
  if (
    /(?:^|[\s,;])(?:water|wasser|leak|flood|alarm)\s*[:=]\s*(?:water\s+leak|leak\s+detected|wet|nass|leak|leakage|water|wasser|flood|flooded|alarm|detected|triggered|on|true|yes|1)(?=$|[\s,;])/i.test(
      trimmed
    )
  ) {
    return 'wet';
  }

  // Strip Homematic peer suffixes such as "dry (to VCCU)" / "wet (to HMLAN1)"
  const normalized = trimmed.replace(/\s*\(to\s+[^)]+\)\s*$/i, '').trim();
  if (WATER_DRY_TOKENS.has(normalized)) return 'dry';
  if (WATER_DAMP_TOKENS.has(normalized)) return 'damp';
  if (WATER_WET_TOKENS.has(normalized)) return 'wet';
  return 'unknown';
}

function pickLatestWaterReading(
  readings: Record<string, FhemReading>,
  candidates: string[]
): {
  key: string;
  rawValue: string;
  waterState: SensorWaterState;
} | null {
  interface CandidateMatch {
    key: string;
    rawValue: string;
    time: string;
    priority: number;
    waterState: SensorWaterState;
    isDedicated: boolean;
  }

  const seenKeys = new Set<string>();
  const matches: CandidateMatch[] = [];

  for (let i = 0; i < candidates.length; i++) {
    const found = findReadingValue(readings, [candidates[i]]);
    if (!found || seenKeys.has(found.key)) continue;
    seenKeys.add(found.key);

    const rawValue = found.reading.value.trim();
    if (!rawValue) continue;

    const parsed = parseWaterSensorState(rawValue);
    if (parsed !== 'unknown') {
      const lowerKey = found.key.toLowerCase();
      matches.push({
        key: found.key,
        rawValue,
        time: found.reading.time || '',
        priority: i,
        waterState: parsed,
        isDedicated: lowerKey !== 'state' && lowerKey !== 'hmstate',
      });
    }
  }

  if (matches.length === 0) return null;

  matches.sort((a, b) => {
    if (a.time && b.time && a.time !== b.time) {
      return b.time.localeCompare(a.time);
    }
    if (a.isDedicated !== b.isDedicated) {
      return a.isDedicated ? -1 : 1;
    }
    if (a.time && !b.time) return -1;
    if (!a.time && b.time) return 1;
    return a.priority - b.priority;
  });

  const best = matches[0];
  return {
    key: best.key,
    rawValue: best.rawValue,
    waterState: best.waterState,
  };
}

function parseTextualContactState(raw?: string): SensorContactState {
  if (!raw) return 'unknown';
  const val = raw.trim().toLowerCase();
  if (!val) return 'unknown';
  if (
    val === 'tilted' ||
    val === 'gekippt' ||
    val === 'ajar' ||
    val === 'vent' ||
    val.startsWith('tilted') ||
    val.startsWith('gekippt') ||
    val.includes('tilted') ||
    val.includes('gekippt')
  ) {
    return 'tilted';
  }
  if (
    val === 'open' ||
    val === 'offen' ||
    val === 'auf' ||
    val === 'door opened' ||
    val.startsWith('open') ||
    val.startsWith('offen')
  ) {
    return 'open';
  }
  if (
    val === 'closed' ||
    val === 'geschlossen' ||
    val === 'zu' ||
    val === 'door closed' ||
    val.startsWith('closed') ||
    val.startsWith('geschlossen')
  ) {
    return 'closed';
  }
  return 'unknown';
}

function parseSensorContactState(
  raw?: string,
  readingKey?: string
): SensorContactState {
  const textual = parseTextualContactState(raw);
  if (textual !== 'unknown') return textual;
  if (!raw) return 'unknown';
  const val = raw.trim().toLowerCase();
  // Zigbee2MQTT / deCONZ / HomeKit `contact` boolean: true = magnet closed, false = open
  if (readingKey?.toLowerCase() === 'contact') {
    if (val === 'false') return 'open';
    if (val === 'true') return 'closed';
  }
  if (val === 'true' || val === '1' || val === '2' || val === 'on') {
    return 'open';
  }
  if (val === 'false' || val === '0' || val === 'off') {
    return 'closed';
  }
  return 'unknown';
}

/**
 * Selects the most authoritative contact reading across candidate keys.
 * 1. Prefers explicit textual states ("open", "open (to VCCU)", "tilted", "closed",
 *    "offen", "gekippt", ...) over ambiguous boolean/numeric values (e.g. Zigbee2MQTT
 *    `contact: false` alongside `state: open`).
 * 2. Among matching readings, picks the one with the newest timestamp so live MQTT
 *    updates to `state` (or `contact`/`window`/`door`) immediately override stale
 *    readings from an earlier jsonlist2 discovery snapshot.
 */
function pickLatestContactReading(
  readings: Record<string, FhemReading>,
  candidates: string[],
  textualOnly = false
): {
  key: string;
  rawValue: string;
  contactState: SensorContactState;
} | null {
  interface CandidateMatch {
    key: string;
    rawValue: string;
    time: string;
    priority: number;
    contactState: SensorContactState;
    isTextual: boolean;
  }

  const seenKeys = new Set<string>();
  const matches: CandidateMatch[] = [];

  for (let i = 0; i < candidates.length; i++) {
    const found = findReadingValue(readings, [candidates[i]]);
    if (!found || seenKeys.has(found.key)) continue;
    seenKeys.add(found.key);

    const rawValue = found.reading.value.trim();
    if (!rawValue) continue;

    const textual = parseTextualContactState(rawValue);
    if (textual !== 'unknown') {
      matches.push({
        key: found.key,
        rawValue,
        time: found.reading.time || '',
        priority: i,
        contactState: textual,
        isTextual: true,
      });
      continue;
    }

    if (!textualOnly) {
      const parsed = parseSensorContactState(rawValue, found.key);
      if (parsed !== 'unknown') {
        matches.push({
          key: found.key,
          rawValue,
          time: found.reading.time || '',
          priority: i,
          contactState: parsed,
          isTextual: false,
        });
      }
    }
  }

  if (matches.length === 0) return null;

  matches.sort((a, b) => {
    if (a.time && b.time && a.time !== b.time) {
      return b.time.localeCompare(a.time);
    }
    if (a.isTextual !== b.isTextual) {
      return a.isTextual ? -1 : 1;
    }
    if (a.time && !b.time) return -1;
    if (!a.time && b.time) return 1;
    return a.priority - b.priority;
  });

  const best = matches[0];
  return {
    key: best.key,
    rawValue: best.rawValue,
    contactState: best.contactState,
  };
}

function classifyLuxLevel(lux: number | null): {
  label: string | null;
  tone: SensorMeta['tone'];
  barPercent: number;
} {
  if (lux === null) {
    return { label: null, tone: 'default', barPercent: 0 };
  }
  const safeLux = Math.max(0, lux);
  const barPercent =
    safeLux > 0
      ? Math.min(100, Math.round((Math.log10(safeLux + 1) / 5) * 100))
      : 0;
  if (safeLux < 5) {
    return { label: 'Dark', tone: 'default', barPercent };
  }
  if (safeLux < 50) {
    return { label: 'Dim', tone: 'default', barPercent };
  }
  if (safeLux < 300) {
    return { label: 'Ambient', tone: 'accent', barPercent };
  }
  if (safeLux < 1500) {
    return { label: 'Bright', tone: 'warn', barPercent };
  }
  if (safeLux < 10000) {
    return { label: 'Daylight', tone: 'warn', barPercent };
  }
  return { label: 'Direct Sun', tone: 'warn', barPercent };
}

/**
 * Classifies a sensor device into one of the specialized sensor kinds
 * (brightness, motion, door, window, water) or falls back to generic multi-metric sensor.
 */
export function detectSensorKind(device: FhemDevice): SensorKind {
  const r = device.readings;
  const gdt = (device.genericDeviceType || '').trim().toLowerCase();
  const alias = (device.alias || '').trim();
  const name = (device.name || '').trim();
  const icon = (device.icon || '').trim();
  const model = [
    device.attributes.model,
    device.attributes.subType,
    device.internalsModelId,
    device.internalsType,
  ]
    .filter(Boolean)
    .join(' ')
    .trim();
  const combined = `${alias} ${name} ${icon} ${model}`;

  const waterReading = findReadingValue(r, SENSOR_WATER_READINGS);
  const motionReading = findReadingValue(r, SENSOR_MOTION_READINGS);
  const doorReading = findReadingValue(r, ['door', 'doorState', 'door_state', 'tuer', 'tür']);
  const windowReading = findReadingValue(r, ['window', 'fenster']);
  const contactReading = findReadingValue(r, ['contact']);
  const luxReading = findReadingValue(r, SENSOR_LUX_READINGS);
  const climateOrPower = findReadingValue(r, SENSOR_CLIMATE_OR_POWER_READINGS);
  const rawState = (r.state?.value || device.internalsState || '').trim();
  const stateLower = rawState.toLowerCase();

  // 1. Explicit genericDeviceType or dedicated hardware model hints
  if (
    /^(water|waterleak|water_leak|watersensor|water_sensor|leak|flood|moisture_alarm)$/i.test(
      gdt
    ) ||
    SENSOR_WATER_MODEL_HINT.test(model)
  ) {
    return 'water';
  }
  if (
    /^(motion|occupancy|presence|pir)$/i.test(gdt) ||
    /hm-sec-mdir|hm-sen-mdir|smi55|zllpresence/i.test(model)
  ) {
    return 'motion';
  }
  if (
    /^(light|lux|illuminance|luminance|brightness|lightsensor)$/i.test(gdt) ||
    /hm-sen-li|zlllightlevel|bh1750|tsl2561|veml7700/i.test(model)
  ) {
    return 'brightness';
  }
  if (/^(door|doorcontact|garagedoor)$/i.test(gdt)) {
    return 'door';
  }
  if (/^(window|windowcontact|rhs)$/i.test(gdt)) {
    return 'window';
  }
  if (/^(dishwasher|washer|washing_machine|dryer|appliance)$/i.test(gdt)) {
    return 'appliance';
  }

  // 2. Water / Leak sensors (prioritized over generic climate because water sensors
  // such as Aqara lumi.sensor_wleak.aq1 and Shelly Flood also report temperature)
  if (
    waterReading &&
    (parseWaterSensorState(waterReading.reading.value) !== 'unknown' ||
      SENSOR_WATER_HINT.test(combined))
  ) {
    return 'water';
  }
  if (
    SENSOR_WATER_HINT.test(combined) &&
    !contactReading &&
    !doorReading &&
    !windowReading &&
    !motionReading &&
    parseWaterSensorState(rawState) !== 'unknown'
  ) {
    return 'water';
  }

  // 3. Motion detectors (prioritized over brightness because PIR sensors often also report lux)
  if (motionReading) {
    return 'motion';
  }
  if (
    SENSOR_MOTION_HINT.test(combined) &&
    !SENSOR_NON_MOTION_DETECTOR_HINT.test(combined) &&
    !contactReading &&
    !doorReading &&
    !windowReading
  ) {
    const motionLikeState =
      /^(motion|nomotion|no_motion|no motion|clear|detected|occupied|unoccupied|present|absent|on|off|true|false|0|1)$/i.test(
        stateLower
      );
    if (motionLikeState || Boolean(luxReading)) {
      return 'motion';
    }
  }

  // 3. Door & Window contact sensors
  const hmstateVal = findReadingValue(r, ['hmstate'])?.reading.value;
  const stateContact = parseTextualContactState(rawState);
  const hmstateContact = parseTextualContactState(hmstateVal);
  const isContactState =
    stateContact !== 'unknown' || hmstateContact !== 'unknown';

  const isContactSensor =
    Boolean(doorReading) ||
    Boolean(windowReading) ||
    Boolean(contactReading) ||
    gdt === 'contact' ||
    SENSOR_CONTACT_MODEL_HINT.test(model) ||
    isContactState;

  if (isContactSensor) {
    if (doorReading && !windowReading) return 'door';
    if (windowReading && !doorReading) return 'window';

    // Prefer human-assigned alias first (e.g. alias "Terrassentür" over name "wz_Fenster_Terrasse")
    const aliasDoor = SENSOR_DOOR_HINT.test(alias);
    const aliasWindow = SENSOR_WINDOW_HINT.test(alias);
    if (aliasDoor && !aliasWindow) return 'door';
    if (aliasWindow && !aliasDoor) return 'window';

    const metaTarget = `${name} ${icon} ${model}`;
    const metaDoor = SENSOR_DOOR_HINT.test(metaTarget);
    const metaWindow = SENSOR_WINDOW_HINT.test(metaTarget);
    if (metaDoor && !metaWindow) return 'door';
    if (metaWindow && !metaDoor) return 'window';

    const effectiveContact = parseSensorContactState(
      contactReading?.reading.value || rawState
    );
    if (effectiveContact === 'tilted' || stateContact === 'tilted') {
      return 'window';
    }
    if (aliasDoor || metaDoor) return 'door';
    return 'window';
  }

  // 4. Brightness / Illuminance sensors
  if (luxReading) {
    if (!climateOrPower) {
      return 'brightness';
    }
    if (
      SENSOR_BRIGHTNESS_HINT.test(combined) &&
      !/klima|wetter|weather|climate/i.test(combined)
    ) {
      return 'brightness';
    }
  }
  if (
    !climateOrPower &&
    (/\d\s*(lx|lux|klx)\b/i.test(rawState) ||
      (SENSOR_BRIGHTNESS_HINT.test(combined) &&
        !/klima|wetter|weather|climate/i.test(combined) &&
        parseNumericReading(rawState) !== null))
  ) {
    return 'brightness';
  }

  // 5. Appliance operating status indicators (dishwasher, washing machine, dryer, 3-state on/dry/off & devStateIcon)
  const devStateIconAttr = (device.attributes.devStateIcon || '').trim();
  const applianceCombined = [
    combined,
    device.group,
    device.attributes.gassistantName,
    devStateIconAttr,
  ]
    .filter(Boolean)
    .join(' ');
  const isDryStateVal =
    stateLower === 'dry' ||
    stateLower === 'drying' ||
    stateLower === 'trocknen' ||
    stateLower.startsWith('dry ') ||
    stateLower.startsWith('set_dry');
  const isApplianceLikeState =
    isDryStateVal ||
    /^(on|off|running|active|betrieb|ready|standby|idle|finished|fertig|pause|paused|0|1)$/i.test(
      stateLower
    );

  if (
    SENSOR_APPLIANCE_ICON_HINT.test(devStateIconAttr) ||
    isDryStateVal ||
    (SENSOR_APPLIANCE_HINT.test(applianceCombined) &&
      (Boolean(devStateIconAttr) || isApplianceLikeState))
  ) {
    return 'appliance';
  }

  return 'generic';
}

function pickSecondarySensorMetrics(
  metrics: SensorMetric[],
  excludeKind: SensorMetric['kind'] | null,
  customEnergyKey?: string
): SensorMetric[] {
  const customLower = customEnergyKey?.trim().toLowerCase() || '';
  const filtered = metrics.filter((m) => {
    if (m.key === 'state' && m.kind !== 'energy') return false;
    if (excludeKind && m.kind === excludeKind) return false;
    return true;
  });
  if (filtered.length <= 3) return filtered;
  const sliced = filtered.slice(0, 3);
  if (customLower) {
    const customMetric = filtered.find(
      (m) => m.kind === 'energy' && m.key.toLowerCase() === customLower
    );
    if (customMetric && !sliced.some((m) => m.key === customMetric.key)) {
      sliced[sliced.length - 1] = customMetric;
    }
  }
  return sliced;
}

export function getSensorMeta(
  device: FhemDevice,
  kindOverride?: SensorKind,
  energyReadingOverride?: string
): SensorMeta {
  const detectedKind = detectSensorKind(device);
  const kind = kindOverride ?? detectedKind;
  const kindLabel =
    ALL_SENSOR_KINDS.find((entry) => entry.value === kind)?.label ?? 'Sensor';
  const r = device.readings;
  const metrics = extractSensorMetrics(device, energyReadingOverride);

  const luxReading = findReadingValue(r, SENSOR_LUX_READINGS);
  const luxFromReading = parseNumericReading(luxReading?.reading.value);
  const luxFromState =
    kind === 'brightness'
      ? parseNumericReading(r.state?.value || device.internalsState)
      : null;
  const luxValue = luxFromReading ?? luxFromState;
  const luxInfo = classifyLuxLevel(luxValue);

  if (kind === 'brightness') {
    let primaryValue = '—';
    let primaryUnit: string | undefined;
    if (luxValue !== null) {
      if (luxValue >= 10000) {
        primaryValue = (luxValue / 1000).toFixed(1);
        primaryUnit = 'klx';
      } else {
        primaryValue = Math.round(luxValue).toString();
        primaryUnit = 'lx';
      }
    }
    const secondaryMetrics = pickSecondarySensorMetrics(
      metrics,
      'illuminance',
      energyReadingOverride
    );
    return {
      kind,
      detectedKind,
      kindLabel,
      isTriggered: false,
      tone: luxInfo.tone,
      primaryLabel: 'Illuminance',
      primaryValue,
      primaryUnit,
      contactState: 'unknown',
      motionActive: false,
      waterState: 'unknown',
      waterDetected: false,
      appliancePhase: 'unknown',
      applianceHasDryState: false,
      applianceStateLabel: null,
      applianceSubtitle: null,
      luxValue,
      luxLevelLabel: luxInfo.label,
      luxBarPercent: luxInfo.barPercent,
      secondaryMetrics,
      metrics,
    };
  }

  if (kind === 'motion') {
    const motionReading = findReadingValue(r, SENSOR_MOTION_READINGS);
    const rawMotion = (
      motionReading?.reading.value ||
      r.state?.value ||
      device.internalsState ||
      ''
    ).trim();
    const val = rawMotion.toLowerCase();
    const motionActive =
      val === 'motion' ||
      val.startsWith('motion ') ||
      val === 'on' ||
      val === 'true' ||
      val === '1' ||
      val === 'present' ||
      val === 'detected' ||
      val === 'occupied' ||
      val === 'bewegung' ||
      val === 'active' ||
      val === 'yes';
    const isClear =
      val === 'nomotion' ||
      val === 'no_motion' ||
      val === 'no motion' ||
      val === 'off' ||
      val === 'false' ||
      val === '0' ||
      val === 'absent' ||
      val === 'clear' ||
      val === 'unoccupied' ||
      val === 'none' ||
      val === 'idle' ||
      val === 'inactive' ||
      val === 'no';
    const primaryValue = motionActive
      ? 'Motion Detected'
      : isClear || !rawMotion
        ? 'No Motion'
        : rawMotion;
    const secondaryMetrics = pickSecondarySensorMetrics(
      metrics,
      'motion',
      energyReadingOverride
    );

    return {
      kind,
      detectedKind,
      kindLabel,
      isTriggered: motionActive,
      tone: motionActive ? 'accent' : 'default',
      primaryLabel: 'Motion',
      primaryValue,
      contactState: 'unknown',
      motionActive,
      waterState: 'unknown',
      waterDetected: false,
      appliancePhase: 'unknown',
      applianceHasDryState: false,
      applianceStateLabel: null,
      applianceSubtitle: null,
      luxValue,
      luxLevelLabel: luxInfo.label,
      luxBarPercent: luxInfo.barPercent,
      secondaryMetrics,
      metrics,
    };
  }

  if (kind === 'door' || kind === 'window') {
    const contactCandidates =
      kind === 'door'
        ? [
            'door',
            'doorState',
            'door_state',
            'doorsensorState',
            'tuer',
            'tür',
            'contact',
            'hmstate',
            'window',
            'state',
          ]
        : [
            'window',
            'fenster',
            'contact',
            'hmstate',
            'door',
            'state',
          ];
    const picked = pickLatestContactReading(r, contactCandidates);
    const fallbackRaw = (
      findReadingValue(r, contactCandidates)?.reading.value ||
      device.internalsState ||
      ''
    ).trim();
    const rawContact = picked?.rawValue ?? fallbackRaw;
    const contactState =
      picked?.contactState ?? parseSensorContactState(rawContact);
    const isTriggered = contactState === 'open' || contactState === 'tilted';
    const primaryValue =
      contactState === 'open'
        ? 'Open'
        : contactState === 'tilted'
          ? 'Tilted'
          : contactState === 'closed'
            ? 'Closed'
            : rawContact || '—';
    const tone: SensorMeta['tone'] =
      contactState === 'open' || contactState === 'tilted'
        ? 'warn'
        : contactState === 'closed'
          ? 'good'
          : 'default';
    const secondaryMetrics = pickSecondarySensorMetrics(
      metrics,
      'contact',
      energyReadingOverride
    );

    return {
      kind,
      detectedKind,
      kindLabel,
      isTriggered,
      tone,
      primaryLabel: kind === 'door' ? 'Door' : 'Window',
      primaryValue,
      contactState,
      motionActive: false,
      waterState: 'unknown',
      waterDetected: false,
      appliancePhase: 'unknown',
      applianceHasDryState: false,
      applianceStateLabel: null,
      applianceSubtitle: null,
      luxValue,
      luxLevelLabel: luxInfo.label,
      luxBarPercent: luxInfo.barPercent,
      secondaryMetrics,
      metrics,
    };
  }

  if (kind === 'water') {
    const waterCandidates = [...SENSOR_WATER_READINGS, 'hmstate', 'state'];
    const picked = pickLatestWaterReading(r, waterCandidates);
    const fallbackRaw = (
      findReadingValue(r, waterCandidates)?.reading.value ||
      device.internalsState ||
      ''
    ).trim();
    const rawWater = picked?.rawValue ?? fallbackRaw;
    const waterState = picked?.waterState ?? parseWaterSensorState(rawWater);
    const waterDetected = waterState === 'wet' || waterState === 'damp';
    const primaryValue =
      waterState === 'wet'
        ? 'Water Detected'
        : waterState === 'damp'
          ? 'Damp'
          : waterState === 'dry'
            ? 'Dry'
            : rawWater || '—';
    const tone: SensorMeta['tone'] =
      waterState === 'wet'
        ? 'alert'
        : waterState === 'damp'
          ? 'warn'
          : waterState === 'dry'
            ? 'good'
            : 'default';
    const secondaryMetrics = pickSecondarySensorMetrics(
      metrics,
      'water',
      energyReadingOverride
    );

    return {
      kind,
      detectedKind,
      kindLabel,
      isTriggered: waterDetected,
      tone,
      primaryLabel: 'Water',
      primaryValue,
      contactState: 'unknown',
      motionActive: false,
      waterState,
      waterDetected,
      appliancePhase: 'unknown',
      applianceHasDryState: false,
      applianceStateLabel: null,
      applianceSubtitle: null,
      luxValue,
      luxLevelLabel: luxInfo.label,
      luxBarPercent: luxInfo.barPercent,
      secondaryMetrics,
      metrics,
    };
  }

  if (kind === 'appliance') {
    const rawState = (r.state?.value || device.internalsState || '').trim();
    const stateLower = rawState.toLowerCase();
    const isDrying =
      stateLower === 'dry' ||
      stateLower === 'drying' ||
      stateLower === 'trocknen' ||
      stateLower.startsWith('dry ') ||
      stateLower.startsWith('set_dry');
    const isOn =
      !isDrying &&
      (stateLower === 'on' ||
        stateLower === 'running' ||
        stateLower === 'active' ||
        stateLower === 'betrieb' ||
        stateLower === '1' ||
        stateLower === 'true' ||
        stateLower.startsWith('on ') ||
        stateLower.startsWith('set_on'));
    const isOff =
      !isDrying &&
      !isOn &&
      (stateLower === 'off' ||
        stateLower === 'ready' ||
        stateLower === 'standby' ||
        stateLower === 'idle' ||
        stateLower === 'finished' ||
        stateLower === 'fertig' ||
        stateLower === '0' ||
        stateLower === 'false' ||
        stateLower.startsWith('off ') ||
        stateLower.startsWith('set_off'));

    const appliancePhase: SensorAppliancePhase = isDrying
      ? 'dry'
      : isOn
        ? 'on'
        : isOff
          ? 'off'
          : 'unknown';

    const devStateIconAttr = device.attributes.devStateIcon || '';
    const applianceHasDryState =
      isDrying ||
      Boolean(findFirstCommand(device.possibleSets, ['dry', 'DRY'])) ||
      /['"]dry['"]|(?:^|\s)dry\s*:/i.test(devStateIconAttr);

    const applianceStateLabel = isDrying
      ? 'DRY'
      : isOn
        ? 'ON'
        : isOff
          ? 'OFF'
          : rawState
            ? rawState.toUpperCase()
            : null;

    const primaryValue = isDrying
      ? 'Drying'
      : isOn
        ? 'Running'
        : isOff
          ? 'Ready'
          : rawState || '—';

    const applianceContext = [
      device.group,
      device.attributes.gassistantName,
      device.alias,
      device.name,
      devStateIconAttr,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    const deviceRoleLabel =
      applianceContext.includes('dishwasher') ||
      applianceContext.includes('geschirrsp') ||
      applianceContext.includes('spülmaschine') ||
      applianceContext.includes('spuelmaschine')
        ? 'Dishwasher'
        : applianceContext.includes('washing_machine') ||
            applianceContext.includes('washingmachine') ||
            applianceContext.includes('waschmasch') ||
            applianceContext.includes('scene_laundry')
          ? 'Washing Machine'
          : applianceContext.includes('trockner') ||
              applianceContext.includes('dryer')
            ? 'Dryer'
            : kindLabel;

    const applianceSubtitle = isDrying
      ? 'Drying phase'
      : deviceRoleLabel;

    const tone: SensorMeta['tone'] =
      isDrying || isOn ? 'warn' : isOff ? 'good' : 'default';

    const secondaryMetrics = pickSecondarySensorMetrics(
      metrics,
      null,
      energyReadingOverride
    );

    return {
      kind,
      detectedKind,
      kindLabel,
      isTriggered: isOn || isDrying,
      tone,
      primaryLabel: 'Status',
      primaryValue,
      contactState: 'unknown',
      motionActive: false,
      waterState: 'unknown',
      waterDetected: false,
      appliancePhase,
      applianceHasDryState,
      applianceStateLabel,
      applianceSubtitle,
      luxValue,
      luxLevelLabel: luxInfo.label,
      luxBarPercent: luxInfo.barPercent,
      secondaryMetrics,
      metrics,
    };
  }

  // Generic multi-metric sensor
  const first = metrics[0];
  return {
    kind: 'generic',
    detectedKind,
    kindLabel,
    isTriggered: false,
    tone: first?.tone ?? 'default',
    primaryLabel: first?.label ?? 'State',
    primaryValue:
      first?.value ?? (r.state?.value || device.internalsState || '—'),
    primaryUnit: first?.unit,
    contactState: 'unknown',
    motionActive: false,
    waterState: 'unknown',
    waterDetected: false,
    appliancePhase: 'unknown',
    applianceHasDryState: false,
    applianceStateLabel: null,
    applianceSubtitle: null,
    luxValue,
    luxLevelLabel: luxInfo.label,
    luxBarPercent: luxInfo.barPercent,
    secondaryMetrics: metrics.slice(1),
    metrics,
  };
}

export interface OpenContactInfo {
  isContactDevice: boolean;
  contactState: SensorContactState;
  isOpen: boolean;
  reading: string;
  rawValue: string;
}

const EXPLICIT_CONTACT_READINGS = [
  'contact',
  'window',
  'fenster',
  'door',
  'doorState',
  'door_state',
  'doorsensorState',
  'tuer',
  'tür',
];

/**
 * Unified open/tilted door & window contact evaluator shared by the Home
 * Dashboard "Doors & Windows" KPI, the Exceptions panel, and sensor widgets.
 * Respects effective widget overrides, sensor kind overrides, newest reading
 * timestamps, FHEM peer suffixes ("open (to VCCU)"), German states, and smart
 * lock door sensors while excluding roller blinds.
 */
export function getOpenContactInfo(
  device: FhemDevice,
  effectiveWidgetType: WidgetType = device.widgetType,
  sensorKindOverride?: SensorKind
): OpenContactInfo {
  if (effectiveWidgetType === 'blind') {
    return {
      isContactDevice: false,
      contactState: 'unknown',
      isOpen: false,
      reading: '',
      rawValue: '',
    };
  }

  if (effectiveWidgetType === 'lock') {
    const lockMeta = getLockMeta(device);
    if (lockMeta.doorState !== null) {
      const found = findReadingValue(device.readings, [
        'doorsensorState',
        'doorState',
        'contact',
        'door',
      ]);
      return {
        isContactDevice: true,
        contactState: lockMeta.doorState,
        isOpen: lockMeta.doorState === 'open',
        reading: found?.key || 'doorsensorState',
        rawValue: found?.reading.value || lockMeta.doorState,
      };
    }
    return {
      isContactDevice: false,
      contactState: 'unknown',
      isOpen: false,
      reading: '',
      rawValue: '',
    };
  }

  if (effectiveWidgetType === 'sensor') {
    const sensorMeta = getSensorMeta(device, sensorKindOverride);
    if (sensorMeta.kind === 'door' || sensorMeta.kind === 'window') {
      const candidates =
        sensorMeta.kind === 'door'
          ? [
              'door',
              'doorState',
              'door_state',
              'doorsensorState',
              'tuer',
              'tür',
              'contact',
              'hmstate',
              'window',
              'state',
            ]
          : ['window', 'fenster', 'contact', 'hmstate', 'door', 'state'];
      const picked = pickLatestContactReading(device.readings, candidates);
      return {
        isContactDevice: true,
        contactState: sensorMeta.contactState,
        isOpen: sensorMeta.isTriggered,
        reading: picked?.key || 'state',
        rawValue:
          picked?.rawValue ||
          device.readings.state?.value ||
          device.internalsState ||
          '',
      };
    }

    // Generic multi-sensor that also exposes an explicit contact/window/door reading
    const explicit = pickLatestContactReading(
      device.readings,
      EXPLICIT_CONTACT_READINGS,
      true
    );
    if (explicit) {
      return {
        isContactDevice: true,
        contactState: explicit.contactState,
        isOpen:
          explicit.contactState === 'open' || explicit.contactState === 'tilted',
        reading: explicit.key,
        rawValue: explicit.rawValue,
      };
    }

    return {
      isContactDevice: false,
      contactState: 'unknown',
      isOpen: false,
      reading: '',
      rawValue: '',
    };
  }

  // Non-sensor devices (e.g. thermostat reporting `window: open`)
  const explicit = pickLatestContactReading(
    device.readings,
    EXPLICIT_CONTACT_READINGS,
    true
  );
  if (explicit) {
    return {
      isContactDevice: true,
      contactState: explicit.contactState,
      isOpen:
        explicit.contactState === 'open' || explicit.contactState === 'tilted',
      reading: explicit.key,
      rawValue: explicit.rawValue,
    };
  }

  return {
    isContactDevice: false,
    contactState: 'unknown',
    isOpen: false,
    reading: '',
    rawValue: '',
  };
}

const LIGHTSCENE_OFF_RE =
  /^(all[_ -]?off|alles[_ -]?aus|off|aus|dark|dunkel|standby|none|blackout)$/i;
const LIGHTSCENE_CINEMA_RE =
  /(kino|cinema|movie|film|\btv\b|fernseh|gaming|party|disco|club)/i;
const LIGHTSCENE_WARM_RE =
  /(abend|evening|relax|entspann|gem[üu]tlich|cozy|warm|dinner|essen|romant|sunset|sonnenuntergang|kamin|chill|lounge)/i;
const LIGHTSCENE_NIGHT_RE =
  /(nacht|night|sleep|schlaf|bett|bed|mond|moon|dim|gedimmt|low)/i;
const LIGHTSCENE_BRIGHT_RE =
  /(tag|day|hell|bright|all[_ -]?on|alles[_ -]?an|voll|full|work|arbeit|lesen|read|putz|clean|morning|morgen|sunrise|sonnenaufgang|fokus|focus)/i;

export function classifyLightSceneTone(sceneName: string): LightSceneTone {
  const clean = sceneName.trim();
  if (!clean) return 'accent';
  if (LIGHTSCENE_OFF_RE.test(clean)) return 'off';
  if (LIGHTSCENE_CINEMA_RE.test(clean)) return 'cinema';
  if (LIGHTSCENE_WARM_RE.test(clean)) return 'warm';
  if (LIGHTSCENE_NIGHT_RE.test(clean)) return 'night';
  if (LIGHTSCENE_BRIGHT_RE.test(clean)) return 'bright';
  return 'accent';
}

export function formatLightSceneLabel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return raw;
  const spaced = trimmed
    .replace(/([a-zäöüß])([A-ZÄÖÜ])/g, '$1 $2')
    .replace(/([A-ZÄÖÜ]+)([A-ZÄÖÜ][a-zäöüß])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!spaced) return trimmed;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/**
 * Extracts normalized scene presets, active scene state, cycling/save commands,
 * and linked member device statuses for an FHEM `LightScene` (`31_LightScene.pm`) device.
 */
export function getLightSceneMeta(
  device: FhemDevice,
  allDevices?: Record<string, FhemDevice>
): LightSceneMeta {
  const sets = device.possibleSets;
  const r = device.readings;

  let sceneCommand = 'scene';
  let rawScenes: string[] = [];

  if (sets.scene?.type === 'enum' && (sets.scene.options?.length ?? 0) > 0) {
    sceneCommand = sets.scene.name;
    rawScenes = sets.scene.options ?? [];
  } else if (sets.save?.type === 'enum' && (sets.save.options?.length ?? 0) > 0) {
    sceneCommand = 'scene';
    rawScenes = sets.save.options ?? [];
  } else if (sets.state?.type === 'enum' && (sets.state.options?.length ?? 0) > 0) {
    sceneCommand = 'state';
    rawScenes = sets.state.options ?? [];
  }

  const dedupedNames: string[] = [];
  const seenLower = new Set<string>();
  for (const opt of rawScenes) {
    const clean = opt.trim();
    const lower = clean.toLowerCase();
    if (!clean || lower === 'noarg' || clean === '?' || seenLower.has(lower)) {
      continue;
    }
    seenLower.add(lower);
    dedupedNames.push(clean);
  }

  const rawActiveCandidate = (
    r.scene?.value ||
    r.state?.value ||
    device.internalsState ||
    ''
  ).trim();
  const rawActiveLower = rawActiveCandidate.toLowerCase();
  const isPlaceholder =
    !rawActiveCandidate ||
    rawActiveLower === 'initialized' ||
    rawActiveLower === 'defined' ||
    rawActiveLower === '???' ||
    rawActiveLower === 'unknown';

  const matchedSceneName = isPlaceholder
    ? null
    : dedupedNames.find((s) => s.toLowerCase() === rawActiveLower) ??
      rawActiveCandidate;

  // If FHEM reports an active scene not yet listed in PossibleSets, include it
  if (
    matchedSceneName &&
    !seenLower.has(matchedSceneName.toLowerCase()) &&
    dedupedNames.length === 0
  ) {
    dedupedNames.push(matchedSceneName);
  }

  const scenes: LightSceneEntry[] = dedupedNames.slice(0, 16).map((name) => ({
    name,
    label: formatLightSceneLabel(name),
    isActive:
      matchedSceneName !== null &&
      name.toLowerCase() === matchedSceneName.toLowerCase(),
    tone: classifyLightSceneTone(name),
  }));

  const activeSceneIndex = scenes.findIndex((s) => s.isActive);
  const activeScene = matchedSceneName;
  const activeSceneLabel = activeScene
    ? formatLightSceneLabel(activeScene)
    : 'No active scene';
  const isOffScene =
    activeScene !== null && classifyLightSceneTone(activeScene) === 'off';

  const nextCommand =
    findFirstCommand(sets, ['nextScene', 'next'])?.name ?? null;
  const prevCommand =
    findFirstCommand(sets, ['previousScene', 'prevScene', 'prev'])?.name ?? null;
  const supportsNextPrev = Boolean(nextCommand || prevCommand || scenes.length >= 2);

  const saveCommand = findFirstCommand(sets, ['save'])?.name ?? null;
  const supportsSave = Boolean(saveCommand);

  const allCommand = findFirstCommand(sets, ['all'])?.name ?? null;
  const hasExplicitOffScene = scenes.some((s) => s.tone === 'off');
  const supportsAllOff = Boolean(allCommand) && !hasExplicitOffScene;

  const followDevices = ['1', 'true', 'yes', 'on'].includes(
    (device.attributes.followDevices || '').trim().toLowerCase()
  );

  // Resolve linked member devices from Internals.DEF (e.g. "wz_Deckenlampe wz_Stehlampe")
  const members: LightSceneMemberSummary[] = [];
  if (allDevices && device.internalsDef) {
    const lowerMap = new Map<string, FhemDevice>();
    for (const dev of Object.values(allDevices)) {
      lowerMap.set(dev.name.trim().toLowerCase(), dev);
    }

    const addedMembers = new Set<string>();
    const pushMember = (memberDev: FhemDevice) => {
      if (
        memberDev.name === device.name ||
        memberDev.isSystemDevice ||
        addedMembers.has(memberDev.name)
      ) {
        return;
      }
      addedMembers.add(memberDev.name);
      let isOn: boolean | null = null;
      let stateLabel = (
        memberDev.readings.state?.value ||
        memberDev.internalsState ||
        '—'
      ).trim();

      if (memberDev.widgetType === 'lamp') {
        const lm = getLampMeta(memberDev);
        isOn = lm.isOn;
        stateLabel = lm.isOn
          ? lm.supportsDimming
            ? `${lm.brightnessPercent}%`
            : 'On'
          : 'Off';
      } else if (memberDev.widgetType === 'switch') {
        const sm = getSwitchMeta(memberDev);
        isOn = sm.isOn;
        stateLabel = sm.isOn ? 'On' : 'Off';
      } else if (memberDev.widgetType === 'dimmer') {
        const dm = getDimmerMeta(memberDev);
        isOn = dm.isOn;
        stateLabel = dm.isOn ? `${dm.percent}%` : 'Off';
      } else {
        const sl = stateLabel.toLowerCase();
        if (['on', '1', 'true', 'open'].includes(sl)) isOn = true;
        else if (['off', '0', 'false', 'closed'].includes(sl)) isOn = false;
      }

      members.push({
        name: memberDev.name,
        alias: memberDev.alias,
        isOn,
        stateLabel,
      });
    };

    const tokens = device.internalsDef
      .split(/[\s,]+/)
      .map((t) => t.trim())
      .filter(Boolean);

    for (const token of tokens) {
      if (members.length >= 10) break;
      const roomMatch = token.match(/^room=(.+)$/i);
      if (roomMatch) {
        const targetRoom = roomMatch[1].trim().toLowerCase();
        for (const dev of Object.values(allDevices)) {
          if (members.length >= 10) break;
          if (
            dev.rooms.some((rm) => rm.trim().toLowerCase() === targetRoom) &&
            ['lamp', 'switch', 'dimmer', 'blind'].includes(dev.widgetType)
          ) {
            pushMember(dev);
          }
        }
        continue;
      }
      if (token.includes('=') || /[.*[\]?()]/.test(token)) continue;
      const hit = allDevices[token] ?? lowerMap.get(token.toLowerCase());
      if (hit) pushMember(hit);
    }
  }

  const membersOnCount = members.filter((m) => m.isOn === true).length;

  return {
    scenes,
    activeScene,
    activeSceneLabel,
    activeSceneIndex,
    sceneCommand,
    isOffScene,
    supportsNextPrev,
    nextCommand,
    prevCommand,
    supportsSave,
    saveCommand,
    supportsAllOff,
    allCommand,
    followDevices,
    members,
    membersOnCount,
  };
}
