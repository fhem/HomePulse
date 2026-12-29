import type { AuthMode, OidcRuntimeConfig } from './auth';

export interface FhemRawReading {
  Value: string;
  Time: string;
}

export interface FhemRawDevice {
  Name: string;
  PossibleSets?: string;
  PossibleAttrs?: string;
  Internals?: Record<string, string>;
  Readings?: Record<string, FhemRawReading>;
  Attributes?: Record<string, string>;
}

export interface FhemJsonList2Response {
  Arg?: string;
  Results: FhemRawDevice[];
  totalResultsReturned?: number;
}

export interface FhemReading {
  value: string;
  time: string;
}

export interface ParsedSetCommand {
  name: string;
  type: 'flag' | 'slider' | 'enum' | 'colorpicker' | 'text';
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
  rawSpec?: string;
}

export type WidgetType =
  | 'lamp'
  | 'switch'
  | 'button'
  | 'dimmer'
  | 'blind'
  | 'lock'
  | 'asc'
  | 'readingsGroup'
  | 'thermostat'
  | 'presence'
  | 'weather'
  | 'multimedia'
  | 'lightScene'
  | 'fritzSmart'
  | 'energy'
  | 'sensor';

export type SensorKind =
  | 'brightness'
  | 'motion'
  | 'door'
  | 'window'
  | 'water'
  | 'appliance'
  | 'generic';

export type ButtonDisplayMode = 'actions' | 'toggle' | 'press';

export type ThermostatDisplayMode = 'dial' | 'slider';

export type IndoorClimateTempSource = 'thermostats_only' | 'all_indoor_sensors';

export type PresenceState =
  | 'home'
  | 'gotosleep'
  | 'asleep'
  | 'awoken'
  | 'absent'
  | 'gone';

export type DeviceCategory =
  | 'lighting'
  | 'climate'
  | 'power'
  | 'security'
  | 'shading'
  | 'media'
  | 'sensors'
  | 'other';

export interface FhemDevice {
  name: string;
  alias: string;
  type: string;
  rooms: string[];
  group: string;
  icon?: string;
  genericDeviceType?: string;
  possibleSetsRaw: string;
  possibleSets: Record<string, ParsedSetCommand>;
  readings: Record<string, FhemReading>;
  attributes: Record<string, string>;
  internalsState: string;
  internalsDef?: string;
  internalsType?: string;
  internalsModelId?: string;
  internalsModel?: string;
  internalsHost?: string;
  internalsWanType?: string;
  internalsStatus?: string;
  widgetType: WidgetType;
  category: DeviceCategory;
  isSystemDevice: boolean;
}

export interface NormalizedDiscovery {
  devices: Record<string, FhemDevice>;
  deviceIds: string[];
  visibleDeviceIds: string[];
  rooms: string[];
  roomIndex: Record<string, string[]>;
  categoryIndex: Record<DeviceCategory, string[]>;
}

export type ExceptionSeverity = 'critical' | 'warning' | 'info';

export type ExceptionKind =
  | 'alarm'
  | 'offline'
  | 'battery'
  | 'open_contact'
  | 'climate';

export interface HomeException {
  id: string;
  deviceName: string;
  deviceAlias: string;
  rooms: string[];
  severity: ExceptionSeverity;
  kind: ExceptionKind;
  title: string;
  detail: string;
  reading: string;
  value: string;
}

export type MqttConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';

export type DeviceCommandFeedbackStatus =
  | 'sending'
  | 'sent'
  | 'confirmed'
  | 'failed';

export interface DeviceCommandFeedback {
  status: DeviceCommandFeedbackStatus;
  command: string;
  value: string;
  timestamp: number;
  error?: string;
}

export type MqttStateSetStyle = 'bare' | 'state';

export interface MqttLogEntry {
  id: string;
  timestamp: number;
  direction: 'in' | 'out';
  topic: string;
  payload: string;
  device?: string;
  reading?: string;
}

export type BlindScaleOverride = '100_open' | '100_closed';
export type BlindScaleMode = 'auto' | BlindScaleOverride;

export type PlotTimeRangePreset = '1h' | '6h' | '24h' | '7d' | '30d' | '90d';

export type PlotSeriesStyle = 'line' | 'area' | 'step' | 'bar';

export type PlotYAxisSide = 'left' | 'right';

export type PlotCardHeight = 'compact' | 'normal' | 'tall';

export interface PlotSeriesConfig {
  id: string;
  device: string;
  reading: string;
  label?: string;
  color: string;
  style: PlotSeriesStyle;
  yAxis: PlotYAxisSide;
  unit?: string;
}

export interface PlotWidgetConfig {
  id: string;
  title: string;
  /** Optional explicit FHEM 93_DbLog device name; omitted/empty uses global or auto-detected DbLog */
  dbLogDevice?: string;
  range: PlotTimeRangePreset;
  series: PlotSeriesConfig[];
  showOnDashboard: boolean;
  /** Optional FHEM room name where this plot widget is also displayed */
  room?: string;
  height?: PlotCardHeight;
}

export interface DbLogDataPoint {
  timestamp: number;
  value: number;
  rawValue?: string;
}

export interface DbLogSeriesStats {
  count: number;
  min: number | null;
  max: number | null;
  avg: number | null;
  latest: number | null;
  latestRaw?: string;
  latestTimestamp: number | null;
}

export interface DbLogSeriesResult {
  key: string;
  device: string;
  reading: string;
  points: DbLogDataPoint[];
  isDiscrete: boolean;
  stats: DbLogSeriesStats;
}

export interface DbLogDeviceInfo {
  name: string;
  alias: string;
  state: string;
  dbType: string | null;
  isConnected: boolean;
}

export interface DbRepDeviceInfo {
  name: string;
  alias: string;
  state: string;
  linkedDbLog: string | null;
  rollupCount: number;
}

export type EnergySourceRole =
  | 'grid_import'
  | 'pv_yield'
  | 'grid_export'
  | 'consumer';

export type EnergyReadingKind =
  | 'cumulative_kwh'
  | 'cumulative_wh'
  | 'delta_kwh'
  | 'power_w';

export type EnergyDashboardPeriod = 'today' | '7d' | '30d' | '12m';

export interface EnergyMeterSourceConfig {
  id: string;
  label: string;
  device: string;
  reading: string;
  role: EnergySourceRole;
  readingKind: EnergyReadingKind;
  color: string;
  scaleFactor?: number;
}

export interface EnergyDashboardConfig {
  /** Optional explicit 93_DbLog device name (empty = auto-discover / global dbLogDevice) */
  dbLogDevice: string;
  /** Optional 93_DbRep device name when available (not required) */
  dbRepDevice: string;
  /** Electricity grid import tariff per kWh */
  importPricePerKwh: number;
  /** PV feed-in export tariff per kWh */
  exportPricePerKwh: number;
  /** Monthly fixed standing charge / Grundpreis */
  monthlyBaseFee: number;
  /** Currency symbol (e.g. €, CHF, $) */
  currency: string;
  /** Configured meter, PV, and consumer series queried directly from 93_DbLog */
  sources: EnergyMeterSourceConfig[];
}

export interface RuntimeConfig {
  appVersion: string;
  appMaintainer: string;
  appContact: string;
  appUrl: string;
  appSource: string;
  fhemBaseUrl: string;
  mqttWsPath: string;
  mqttTopicPrefix: string;
  mqttStateSetStyle: MqttStateSetStyle;
  cacheTtlMs: number;
  mqttUsername: string;
  hiddenRooms: string[];
  hiddenDevices: string[];
  blindScaleDefault: BlindScaleMode;
  loginDemoModeEnabled: boolean;
  /** True when /api/public-config supplied an Admin global demo-mode override */
  loginDemoModeOverride?: boolean;
  sessionTimeoutHours: number;
  /** True when /api/public-config supplied an Admin global session-timeout override */
  sessionTimeoutOverride?: boolean;
  /** Require TOTP 2FA globally for all users on first login following activation */
  totpRequiredGlobally: boolean;
  /** True when /api/public-config supplied an Admin global 2FA override */
  totpRequiredOverride?: boolean;
  /** Issuer label displayed in authenticator apps */
  totpIssuer: string;
  /** Enables the Audiobookshelf source browser on fhempy googlecast Multimedia widgets */
  audiobookshelfEnabled: boolean;
  /** Monotonic timestamp (ms) of the server-provided global public config */
  publicConfigUpdatedAt?: number;
  authMode: AuthMode;
  oidc: OidcRuntimeConfig;
}
