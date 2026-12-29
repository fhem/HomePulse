import {
  DEFAULT_SESSION_TIMEOUT_HOURS,
  normalizeBlindScaleMode,
  normalizeNameList,
  normalizeSessionTimeoutHours,
} from '../../config/runtimeConfig';
import { ALL_SENSOR_KINDS, ALL_WIDGET_TYPES } from '../fhem/widgetMapper';
import {
  energyDashboardConfigEqual,
  hasCustomEnergyDashboardConfig,
  sanitizeEnergyDashboardConfig,
} from '../fhem/energyDashboard';
import type {
  BlindScaleMode,
  BlindScaleOverride,
  ButtonDisplayMode,
  EnergyDashboardConfig,
  IndoorClimateTempSource,
  PlotCardHeight,
  PlotSeriesConfig,
  PlotSeriesStyle,
  PlotTimeRangePreset,
  PlotWidgetConfig,
  PlotYAxisSide,
  SensorKind,
  ThermostatDisplayMode,
  WidgetType,
} from '../../types/fhem';

export const SHARED_CONFIG_SCHEMA_VERSION = 1 as const;
const MAX_SHARED_CONFIG_BYTES = 256 * 1024;

export type SharedConfigSyncStatus =
  | 'local'
  | 'syncing'
  | 'synced'
  | 'pending'
  | 'error';

export interface SharedConfigData {
  widgetTypeOverrides: Record<string, WidgetType>;
  sensorKindOverrides: Record<string, SensorKind>;
  sensorEnergyReadingOverrides: Record<string, string>;
  aliasOverrides: Record<string, string>;
  roomOverrides: Record<string, string[]>;
  blindScaleDefault: BlindScaleMode;
  blindScaleOverrides: Record<string, BlindScaleOverride>;
  buttonModeDefault: ButtonDisplayMode;
  buttonModeOverrides: Record<string, ButtonDisplayMode>;
  thermostatModeDefault: ThermostatDisplayMode;
  thermostatModeOverrides: Record<string, ThermostatDisplayMode>;
  hiddenRooms: string[];
  hiddenDevices: string[];
  hasVisibilityOverrides: boolean;
  hasBlindScaleOverrides: boolean;
  loginDemoModeEnabled: boolean;
  hasDemoModeOverride: boolean;
  sessionTimeoutHours: number;
  hasSessionTimeoutOverride: boolean;
  totpRequiredGlobally: boolean;
  hasTotpRequiredOverride: boolean;
  dashboardDevices: string[];
  dashboardShowResidents: boolean;
  dashboardShowWeatherOutdoor: boolean;
  dashboardShowActive: boolean;
  indoorClimateTempSource: IndoorClimateTempSource;
  climateAlertIgnoredDevices: string[];
  dbLogDevice: string;
  plotWidgets: PlotWidgetConfig[];
  energyDashboardConfig: EnergyDashboardConfig;
}

export interface SharedConfigPayload extends SharedConfigData {
  version: typeof SHARED_CONFIG_SCHEMA_VERSION;
  updatedAt: number;
  clientId: string;
}

export type SharedConfigResolution =
  | 'ack_own'
  | 'apply_remote'
  | 'push_local'
  | 'ignore';

const VALID_WIDGET_TYPES = new Set<string>(
  ALL_WIDGET_TYPES.map((w) => w.value)
);
const VALID_SENSOR_KINDS = new Set<string>(
  ALL_SENSOR_KINDS.map((k) => k.value)
);
const VALID_PLOT_RANGES = new Set<PlotTimeRangePreset>([
  '1h',
  '6h',
  '24h',
  '7d',
  '30d',
  '90d',
]);
const VALID_PLOT_STYLES = new Set<PlotSeriesStyle>([
  'line',
  'area',
  'step',
  'bar',
]);
const VALID_PLOT_HEIGHTS = new Set<PlotCardHeight>([
  'compact',
  'normal',
  'tall',
]);
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const MAX_SAVED_PLOTS = 24;
const MAX_SERIES_PER_PLOT = 6;
const DEFAULT_SERIES_COLORS = [
  '#38bdf8',
  '#f59e0b',
  '#34d399',
  '#f43f5e',
  '#a78bfa',
  '#fb923c',
];

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeWidgetTypeOverrides(
  input: unknown
): Record<string, WidgetType> {
  const result: Record<string, WidgetType> = {};
  if (!isPlainRecord(input)) return result;
  for (const [key, val] of Object.entries(input)) {
    const dev = key.trim();
    if (dev && typeof val === 'string' && VALID_WIDGET_TYPES.has(val)) {
      result[dev] = val as WidgetType;
    }
  }
  return result;
}

function sanitizeSensorKindOverrides(
  input: unknown
): Record<string, SensorKind> {
  const result: Record<string, SensorKind> = {};
  if (!isPlainRecord(input)) return result;
  for (const [key, val] of Object.entries(input)) {
    const dev = key.trim();
    if (dev && typeof val === 'string' && VALID_SENSOR_KINDS.has(val)) {
      result[dev] = val as SensorKind;
    }
  }
  return result;
}

function sanitizeSensorEnergyReadingOverrides(
  input: unknown
): Record<string, string> {
  const result: Record<string, string> = {};
  if (!isPlainRecord(input)) return result;
  for (const [key, val] of Object.entries(input)) {
    const dev = key.trim();
    if (dev && typeof val === 'string' && val.trim()) {
      result[dev] = val.trim().slice(0, 120);
    }
  }
  return result;
}

function sanitizeAliasOverrides(input: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (!isPlainRecord(input)) return result;
  for (const [key, val] of Object.entries(input)) {
    const dev = key.trim();
    if (dev && typeof val === 'string' && val.trim()) {
      result[dev] = val.trim().slice(0, 80);
    }
  }
  return result;
}

function sanitizeRoomOverrides(input: unknown): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  if (!isPlainRecord(input)) return result;
  for (const [key, val] of Object.entries(input)) {
    const dev = key.trim();
    if (!dev) continue;
    const rooms = normalizeNameList(val);
    if (rooms.length > 0) {
      result[dev] = rooms;
    }
  }
  return result;
}

function sanitizeBlindScaleOverrides(
  input: unknown
): Record<string, BlindScaleOverride> {
  const result: Record<string, BlindScaleOverride> = {};
  if (!isPlainRecord(input)) return result;
  for (const [key, val] of Object.entries(input)) {
    const dev = key.trim();
    if (dev && (val === '100_open' || val === '100_closed')) {
      result[dev] = val;
    }
  }
  return result;
}

function normalizeButtonDisplayMode(input: unknown): ButtonDisplayMode {
  if (input === 'toggle' || input === 'press') return input;
  return 'actions';
}

function sanitizeButtonModeOverrides(
  input: unknown
): Record<string, ButtonDisplayMode> {
  const result: Record<string, ButtonDisplayMode> = {};
  if (!isPlainRecord(input)) return result;
  for (const [key, val] of Object.entries(input)) {
    const dev = key.trim();
    if (dev && (val === 'actions' || val === 'toggle' || val === 'press')) {
      result[dev] = val;
    }
  }
  return result;
}

function normalizeThermostatDisplayMode(input: unknown): ThermostatDisplayMode {
  if (input === 'slider') return 'slider';
  return 'dial';
}

function normalizeIndoorClimateTempSource(
  input: unknown
): IndoorClimateTempSource {
  if (input === 'all_indoor_sensors') return 'all_indoor_sensors';
  return 'thermostats_only';
}

function sanitizeThermostatModeOverrides(
  input: unknown
): Record<string, ThermostatDisplayMode> {
  const result: Record<string, ThermostatDisplayMode> = {};
  if (!isPlainRecord(input)) return result;
  for (const [key, val] of Object.entries(input)) {
    const dev = key.trim();
    if (dev && (val === 'dial' || val === 'slider')) {
      result[dev] = val;
    }
  }
  return result;
}

function sanitizeDbLogDevice(input: unknown): string {
  if (typeof input !== 'string') return '';
  const trimmed = input.trim();
  if (!trimmed || trimmed.length > 120 || !/^[A-Za-z0-9._-]+$/.test(trimmed)) {
    return '';
  }
  return trimmed;
}

export function sanitizePlotWidgets(input: unknown): PlotWidgetConfig[] {
  if (!Array.isArray(input)) return [];
  const result: PlotWidgetConfig[] = [];
  const seenIds = new Set<string>();

  for (const raw of input) {
    if (result.length >= MAX_SAVED_PLOTS) break;
    if (!isPlainRecord(raw)) continue;

    const id =
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim().slice(0, 64)
        : '';
    const title =
      typeof raw.title === 'string' && raw.title.trim()
        ? raw.title.trim().slice(0, 80)
        : '';
    if (!id || !title || seenIds.has(id)) continue;

    const rawSeries = Array.isArray(raw.series) ? raw.series : [];
    const series: PlotSeriesConfig[] = [];
    const seenSeriesIds = new Set<string>();

    for (let i = 0; i < rawSeries.length; i++) {
      if (series.length >= MAX_SERIES_PER_PLOT) break;
      const item = rawSeries[i];
      if (!isPlainRecord(item)) continue;
      const device =
        typeof item.device === 'string' ? item.device.trim().slice(0, 120) : '';
      const reading =
        typeof item.reading === 'string' ? item.reading.trim().slice(0, 120) : '';
      if (!device || !reading) continue;

      const sId =
        typeof item.id === 'string' && item.id.trim()
          ? item.id.trim().slice(0, 80)
          : `${device}:${reading}`;
      if (seenSeriesIds.has(sId)) continue;
      seenSeriesIds.add(sId);

      const color =
        typeof item.color === 'string' && HEX_COLOR_PATTERN.test(item.color.trim())
          ? item.color.trim()
          : DEFAULT_SERIES_COLORS[series.length % DEFAULT_SERIES_COLORS.length];
      const style: PlotSeriesStyle =
        typeof item.style === 'string' &&
        VALID_PLOT_STYLES.has(item.style as PlotSeriesStyle)
          ? (item.style as PlotSeriesStyle)
          : 'line';
      const yAxis: PlotYAxisSide = item.yAxis === 'right' ? 'right' : 'left';
      const label =
        typeof item.label === 'string' && item.label.trim()
          ? item.label.trim().slice(0, 60)
          : undefined;
      const unit =
        typeof item.unit === 'string' && item.unit.trim()
          ? item.unit.trim().slice(0, 16)
          : undefined;

      const cleanSeries: PlotSeriesConfig = {
        id: sId,
        device,
        reading,
        color,
        style,
        yAxis,
      };
      if (label) cleanSeries.label = label;
      if (unit) cleanSeries.unit = unit;
      series.push(cleanSeries);
    }

    if (series.length === 0) continue;

    const range: PlotTimeRangePreset =
      typeof raw.range === 'string' &&
      VALID_PLOT_RANGES.has(raw.range as PlotTimeRangePreset)
        ? (raw.range as PlotTimeRangePreset)
        : '24h';
    const dbLogDevice = sanitizeDbLogDevice(raw.dbLogDevice);
    const room =
      typeof raw.room === 'string' && raw.room.trim()
        ? raw.room.trim().slice(0, 80)
        : undefined;
    const height: PlotCardHeight | undefined =
      typeof raw.height === 'string' &&
      VALID_PLOT_HEIGHTS.has(raw.height as PlotCardHeight)
        ? (raw.height as PlotCardHeight)
        : undefined;

    seenIds.add(id);
    const cleanPlot: PlotWidgetConfig = {
      id,
      title,
      range,
      series,
      showOnDashboard: Boolean(raw.showOnDashboard),
    };
    if (dbLogDevice) cleanPlot.dbLogDevice = dbLogDevice;
    if (room) cleanPlot.room = room;
    if (height) cleanPlot.height = height;
    result.push(cleanPlot);
  }

  return result;
}

export function sanitizeSharedConfigData(
  input: Partial<SharedConfigData>
): SharedConfigData {
  return {
    widgetTypeOverrides: sanitizeWidgetTypeOverrides(input.widgetTypeOverrides),
    sensorKindOverrides: sanitizeSensorKindOverrides(input.sensorKindOverrides),
    sensorEnergyReadingOverrides: sanitizeSensorEnergyReadingOverrides(
      input.sensorEnergyReadingOverrides
    ),
    aliasOverrides: sanitizeAliasOverrides(input.aliasOverrides),
    roomOverrides: sanitizeRoomOverrides(input.roomOverrides),
    blindScaleDefault: normalizeBlindScaleMode(input.blindScaleDefault),
    blindScaleOverrides: sanitizeBlindScaleOverrides(input.blindScaleOverrides),
    buttonModeDefault: normalizeButtonDisplayMode(input.buttonModeDefault),
    buttonModeOverrides: sanitizeButtonModeOverrides(input.buttonModeOverrides),
    thermostatModeDefault: normalizeThermostatDisplayMode(
      input.thermostatModeDefault
    ),
    thermostatModeOverrides: sanitizeThermostatModeOverrides(
      input.thermostatModeOverrides
    ),
    hiddenRooms: normalizeNameList(input.hiddenRooms),
    hiddenDevices: normalizeNameList(input.hiddenDevices),
    hasVisibilityOverrides: Boolean(input.hasVisibilityOverrides),
    hasBlindScaleOverrides: Boolean(input.hasBlindScaleOverrides),
    loginDemoModeEnabled: input.loginDemoModeEnabled !== false,
    hasDemoModeOverride: Boolean(input.hasDemoModeOverride),
    sessionTimeoutHours: normalizeSessionTimeoutHours(
      input.sessionTimeoutHours,
      DEFAULT_SESSION_TIMEOUT_HOURS
    ),
    hasSessionTimeoutOverride: Boolean(input.hasSessionTimeoutOverride),
    totpRequiredGlobally: Boolean(input.totpRequiredGlobally),
    hasTotpRequiredOverride: Boolean(input.hasTotpRequiredOverride),
    dashboardDevices: normalizeNameList(input.dashboardDevices),
    dashboardShowResidents: input.dashboardShowResidents !== false,
    dashboardShowWeatherOutdoor: input.dashboardShowWeatherOutdoor !== false,
    dashboardShowActive: input.dashboardShowActive !== false,
    indoorClimateTempSource: normalizeIndoorClimateTempSource(
      input.indoorClimateTempSource
    ),
    climateAlertIgnoredDevices: normalizeNameList(
      input.climateAlertIgnoredDevices
    ),
    dbLogDevice: sanitizeDbLogDevice(input.dbLogDevice),
    plotWidgets: sanitizePlotWidgets(input.plotWidgets),
    energyDashboardConfig: sanitizeEnergyDashboardConfig(
      input.energyDashboardConfig
    ),
  };
}

export function serializeSharedConfig(
  data: SharedConfigData,
  meta: { updatedAt: number; clientId: string }
): string {
  const clean = sanitizeSharedConfigData(data);
  const payload: SharedConfigPayload = {
    version: SHARED_CONFIG_SCHEMA_VERSION,
    updatedAt:
      Number.isFinite(meta.updatedAt) && meta.updatedAt >= 0
        ? Math.floor(meta.updatedAt)
        : Date.now(),
    clientId: meta.clientId.trim() || 'homepulse',
    ...clean,
  };
  return JSON.stringify(payload);
}

export function parseSharedConfigPayload(
  raw: string
): SharedConfigPayload | null {
  if (!raw || raw.length > MAX_SHARED_CONFIG_BYTES) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isPlainRecord(parsed)) return null;
  if (parsed.version !== SHARED_CONFIG_SCHEMA_VERSION) return null;

  const updatedAt = parsed.updatedAt;
  if (
    typeof updatedAt !== 'number' ||
    !Number.isFinite(updatedAt) ||
    updatedAt < 0
  ) {
    return null;
  }

  const clientId =
    typeof parsed.clientId === 'string' && parsed.clientId.trim()
      ? parsed.clientId.trim()
      : 'unknown';

  return {
    version: SHARED_CONFIG_SCHEMA_VERSION,
    updatedAt: Math.floor(updatedAt),
    clientId,
    ...sanitizeSharedConfigData({
      widgetTypeOverrides: parsed.widgetTypeOverrides as Record<
        string,
        WidgetType
      >,
      sensorKindOverrides: parsed.sensorKindOverrides as Record<
        string,
        SensorKind
      >,
      sensorEnergyReadingOverrides:
        parsed.sensorEnergyReadingOverrides as Record<string, string>,
      aliasOverrides: parsed.aliasOverrides as Record<string, string>,
      roomOverrides: parsed.roomOverrides as Record<string, string[]>,
      blindScaleDefault: parsed.blindScaleDefault as BlindScaleMode,
      blindScaleOverrides: parsed.blindScaleOverrides as Record<
        string,
        BlindScaleOverride
      >,
      buttonModeDefault: parsed.buttonModeDefault as ButtonDisplayMode,
      buttonModeOverrides: parsed.buttonModeOverrides as Record<
        string,
        ButtonDisplayMode
      >,
      thermostatModeDefault:
        parsed.thermostatModeDefault as ThermostatDisplayMode,
      thermostatModeOverrides: parsed.thermostatModeOverrides as Record<
        string,
        ThermostatDisplayMode
      >,
      hiddenRooms: parsed.hiddenRooms as string[],
      hiddenDevices: parsed.hiddenDevices as string[],
      hasVisibilityOverrides: Boolean(parsed.hasVisibilityOverrides),
      hasBlindScaleOverrides: Boolean(parsed.hasBlindScaleOverrides),
      loginDemoModeEnabled:
        typeof parsed.loginDemoModeEnabled === 'boolean'
          ? parsed.loginDemoModeEnabled
          : true,
      hasDemoModeOverride: Boolean(parsed.hasDemoModeOverride),
      sessionTimeoutHours: normalizeSessionTimeoutHours(
        parsed.sessionTimeoutHours,
        DEFAULT_SESSION_TIMEOUT_HOURS
      ),
      hasSessionTimeoutOverride: Boolean(parsed.hasSessionTimeoutOverride),
      totpRequiredGlobally: Boolean(parsed.totpRequiredGlobally),
      hasTotpRequiredOverride: Boolean(parsed.hasTotpRequiredOverride),
      dashboardDevices: parsed.dashboardDevices as string[],
      dashboardShowResidents:
        typeof parsed.dashboardShowResidents === 'boolean'
          ? parsed.dashboardShowResidents
          : true,
      dashboardShowWeatherOutdoor:
        typeof parsed.dashboardShowWeatherOutdoor === 'boolean'
          ? parsed.dashboardShowWeatherOutdoor
          : true,
      dashboardShowActive:
        typeof parsed.dashboardShowActive === 'boolean'
          ? parsed.dashboardShowActive
          : true,
      indoorClimateTempSource:
        parsed.indoorClimateTempSource as IndoorClimateTempSource,
      climateAlertIgnoredDevices: parsed.climateAlertIgnoredDevices as string[],
      dbLogDevice: parsed.dbLogDevice as string,
      plotWidgets: parsed.plotWidgets as PlotWidgetConfig[],
      energyDashboardConfig:
        parsed.energyDashboardConfig as EnergyDashboardConfig,
    }),
  };
}

export function hasCustomSharedConfig(data: SharedConfigData): boolean {
  return (
    Object.keys(data.widgetTypeOverrides).length > 0 ||
    Object.keys(data.sensorKindOverrides).length > 0 ||
    Object.keys(data.sensorEnergyReadingOverrides).length > 0 ||
    Object.keys(data.aliasOverrides).length > 0 ||
    Object.keys(data.roomOverrides).length > 0 ||
    Object.keys(data.blindScaleOverrides).length > 0 ||
    data.buttonModeDefault !== 'actions' ||
    Object.keys(data.buttonModeOverrides).length > 0 ||
    data.thermostatModeDefault !== 'dial' ||
    Object.keys(data.thermostatModeOverrides).length > 0 ||
    data.hasVisibilityOverrides ||
    data.hasBlindScaleOverrides ||
    data.hasDemoModeOverride ||
    !data.loginDemoModeEnabled ||
    data.hasSessionTimeoutOverride ||
    data.sessionTimeoutHours !== DEFAULT_SESSION_TIMEOUT_HOURS ||
    data.hasTotpRequiredOverride ||
    data.totpRequiredGlobally ||
    data.dashboardDevices.length > 0 ||
    !data.dashboardShowResidents ||
    !data.dashboardShowWeatherOutdoor ||
    !data.dashboardShowActive ||
    data.indoorClimateTempSource !== 'thermostats_only' ||
    data.climateAlertIgnoredDevices.length > 0 ||
    data.dbLogDevice.length > 0 ||
    data.plotWidgets.length > 0 ||
    hasCustomEnergyDashboardConfig(data.energyDashboardConfig)
  );
}

function recordEqual<T extends string>(
  a: Record<string, T>,
  b: Record<string, T>
): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

function arrayEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function recordArrayEqual(
  a: Record<string, string[]>,
  b: Record<string, string[]>
): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!b[key] || !arrayEqual(a[key], b[key])) return false;
  }
  return true;
}

function plotSeriesEqual(
  a: PlotSeriesConfig[],
  b: PlotSeriesConfig[]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const sa = a[i];
    const sb = b[i];
    if (
      sa.id !== sb.id ||
      sa.device !== sb.device ||
      sa.reading !== sb.reading ||
      (sa.label || '') !== (sb.label || '') ||
      sa.color !== sb.color ||
      sa.style !== sb.style ||
      sa.yAxis !== sb.yAxis ||
      (sa.unit || '') !== (sb.unit || '')
    ) {
      return false;
    }
  }
  return true;
}

function plotWidgetsEqual(
  a: PlotWidgetConfig[],
  b: PlotWidgetConfig[]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const pa = a[i];
    const pb = b[i];
    if (
      pa.id !== pb.id ||
      pa.title !== pb.title ||
      (pa.dbLogDevice || '') !== (pb.dbLogDevice || '') ||
      pa.range !== pb.range ||
      pa.showOnDashboard !== pb.showOnDashboard ||
      (pa.room || '') !== (pb.room || '') ||
      (pa.height || '') !== (pb.height || '') ||
      !plotSeriesEqual(pa.series, pb.series)
    ) {
      return false;
    }
  }
  return true;
}

export function sharedConfigDataEqual(
  a: SharedConfigData,
  b: SharedConfigData
): boolean {
  return (
    a.blindScaleDefault === b.blindScaleDefault &&
    a.buttonModeDefault === b.buttonModeDefault &&
    a.thermostatModeDefault === b.thermostatModeDefault &&
    a.hasVisibilityOverrides === b.hasVisibilityOverrides &&
    a.hasBlindScaleOverrides === b.hasBlindScaleOverrides &&
    a.loginDemoModeEnabled === b.loginDemoModeEnabled &&
    a.hasDemoModeOverride === b.hasDemoModeOverride &&
    a.sessionTimeoutHours === b.sessionTimeoutHours &&
    a.hasSessionTimeoutOverride === b.hasSessionTimeoutOverride &&
    a.totpRequiredGlobally === b.totpRequiredGlobally &&
    a.hasTotpRequiredOverride === b.hasTotpRequiredOverride &&
    a.dashboardShowResidents === b.dashboardShowResidents &&
    a.dashboardShowWeatherOutdoor === b.dashboardShowWeatherOutdoor &&
    a.dashboardShowActive === b.dashboardShowActive &&
    a.indoorClimateTempSource === b.indoorClimateTempSource &&
    recordEqual(a.widgetTypeOverrides, b.widgetTypeOverrides) &&
    recordEqual(a.sensorKindOverrides, b.sensorKindOverrides) &&
    recordEqual(
      a.sensorEnergyReadingOverrides,
      b.sensorEnergyReadingOverrides
    ) &&
    recordEqual(a.aliasOverrides, b.aliasOverrides) &&
    recordArrayEqual(a.roomOverrides, b.roomOverrides) &&
    recordEqual(a.blindScaleOverrides, b.blindScaleOverrides) &&
    recordEqual(a.buttonModeOverrides, b.buttonModeOverrides) &&
    recordEqual(a.thermostatModeOverrides, b.thermostatModeOverrides) &&
    arrayEqual(a.hiddenRooms, b.hiddenRooms) &&
    arrayEqual(a.hiddenDevices, b.hiddenDevices) &&
    arrayEqual(a.dashboardDevices, b.dashboardDevices) &&
    arrayEqual(a.climateAlertIgnoredDevices, b.climateAlertIgnoredDevices) &&
    a.dbLogDevice === b.dbLogDevice &&
    plotWidgetsEqual(a.plotWidgets, b.plotWidgets) &&
    energyDashboardConfigEqual(
      a.energyDashboardConfig,
      b.energyDashboardConfig
    )
  );
}

/**
 * Decides how an incoming MQTT retained/live shared-config message should be
 * reconciled against local state without causing publish echo loops.
 */
export function resolveIncomingSharedConfig(
  incoming: SharedConfigPayload,
  local: {
    data: SharedConfigData;
    updatedAt: number;
    pendingPush: boolean;
    myClientId: string;
  }
): SharedConfigResolution {
  // Own echo back from broker
  if (incoming.clientId === local.myClientId) {
    if (incoming.updatedAt === local.updatedAt) {
      return 'ack_own';
    }
    // Older echo from a superseded rapid edit
    if (incoming.updatedAt < local.updatedAt) {
      return 'ignore';
    }
    return 'apply_remote';
  }

  // Un-pushed local edit that is strictly newer than the broker's retained copy
  if (local.pendingPush && local.updatedAt > incoming.updatedAt) {
    return 'push_local';
  }

  // Newer update authored by another session
  if (incoming.updatedAt > local.updatedAt) {
    return 'apply_remote';
  }

  // Exact timestamp tie
  if (incoming.updatedAt === local.updatedAt) {
    if (sharedConfigDataEqual(incoming, local.data)) {
      return 'ack_own';
    }
    return incoming.clientId > local.myClientId ? 'apply_remote' : 'ignore';
  }

  // Incoming is older than local state (e.g. stale broker state or out-of-order frame)
  return 'ignore';
}

export function summarizeSharedConfig(data: SharedConfigData): string {
  const parts: string[] = [];
  const widgetCount = Object.keys(data.widgetTypeOverrides).length;
  const sensorCount = Object.keys(data.sensorKindOverrides).length;
  const sensorEnergyCount = Object.keys(
    data.sensorEnergyReadingOverrides
  ).length;
  const aliasCount = Object.keys(data.aliasOverrides).length;
  const roomOverrideCount = Object.keys(data.roomOverrides).length;
  const blindCount = Object.keys(data.blindScaleOverrides).length;
  const buttonCount = Object.keys(data.buttonModeOverrides).length;
  const thermostatCount = Object.keys(data.thermostatModeOverrides).length;
  if (widgetCount > 0) parts.push(`${widgetCount} widget`);
  if (sensorCount > 0) parts.push(`${sensorCount} sensor`);
  if (sensorEnergyCount > 0) parts.push(`${sensorEnergyCount} energy-read`);
  if (aliasCount > 0) parts.push(`${aliasCount} alias`);
  if (roomOverrideCount > 0) parts.push(`${roomOverrideCount} room-map`);
  if (blindCount > 0) parts.push(`${blindCount} blind`);
  if (buttonCount > 0 || data.buttonModeDefault !== 'actions') {
    parts.push(
      buttonCount > 0
        ? `${buttonCount} button`
        : `button:${data.buttonModeDefault}`
    );
  }
  if (thermostatCount > 0 || data.thermostatModeDefault !== 'dial') {
    parts.push(
      thermostatCount > 0
        ? `${thermostatCount} thermostat`
        : `thermostat:${data.thermostatModeDefault}`
    );
  }
  if (data.hiddenRooms.length > 0) {
    parts.push(`${data.hiddenRooms.length} hidden room${data.hiddenRooms.length === 1 ? '' : 's'}`);
  }
  if (data.hiddenDevices.length > 0) {
    parts.push(`${data.hiddenDevices.length} hidden dev`);
  }
  if (data.dashboardDevices.length > 0) {
    parts.push(`${data.dashboardDevices.length} pinned`);
  }
  if (data.indoorClimateTempSource !== 'thermostats_only') {
    parts.push('indoor climate: all sensors');
  }
  if (data.climateAlertIgnoredDevices.length > 0) {
    parts.push(`${data.climateAlertIgnoredDevices.length} muted climate`);
  }
  if (data.dbLogDevice) {
    parts.push(`dblog:${data.dbLogDevice}`);
  }
  if (!data.loginDemoModeEnabled) {
    parts.push('login demo off');
  }
  if (
    data.hasSessionTimeoutOverride ||
    data.sessionTimeoutHours !== DEFAULT_SESSION_TIMEOUT_HOURS
  ) {
    parts.push(`session:${data.sessionTimeoutHours}h`);
  }
  if (data.totpRequiredGlobally) {
    parts.push('2fa required');
  }
  if (data.plotWidgets.length > 0) {
    parts.push(
      `${data.plotWidgets.length} plot${data.plotWidgets.length === 1 ? '' : 's'}`
    );
  }
  if (hasCustomEnergyDashboardConfig(data.energyDashboardConfig)) {
    const srcCount = data.energyDashboardConfig.sources.length;
    parts.push(
      srcCount > 0 ? `energy:${srcCount} src` : 'energy-cfg'
    );
  }
  return parts.length > 0 ? `shared config (${parts.join(', ')})` : 'shared config (defaults)';
}
