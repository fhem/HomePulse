import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import {
  DEFAULT_RUNTIME_CONFIG,
  normalizeBlindScaleMode,
  normalizeNameList,
  normalizeSessionTimeoutHours,
} from '../config/runtimeConfig';
import { readPersistedMqttCredential } from '../lib/auth/sessionStorage';
import {
  DEFAULT_ENERGY_DASHBOARD_CONFIG,
  sanitizeEnergyDashboardConfig,
} from '../lib/fhem/energyDashboard';
import {
  sanitizePlotWidgets,
  sanitizeSharedConfigData,
  type SharedConfigData,
  type SharedConfigPayload,
  type SharedConfigSyncStatus,
} from '../lib/mqtt/sharedConfig';
import type {
  BlindScaleMode,
  BlindScaleOverride,
  ButtonDisplayMode,
  EnergyDashboardConfig,
  IndoorClimateTempSource,
  MqttStateSetStyle,
  PlotWidgetConfig,
  RuntimeConfig,
  SensorKind,
  ThermostatDisplayMode,
  WidgetType,
} from '../types/fhem';

const SESSION_PWD_KEY = 'homepulse:mqtt_pwd_session';

function readSessionPassword(): string {
  const persisted = readPersistedMqttCredential();
  if (persisted) return persisted;
  try {
    return typeof sessionStorage !== 'undefined'
      ? sessionStorage.getItem(SESSION_PWD_KEY) || ''
      : '';
  } catch {
    return '';
  }
}

function writeSessionPassword(value: string): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    if (value) {
      sessionStorage.setItem(SESSION_PWD_KEY, value);
    } else {
      sessionStorage.removeItem(SESSION_PWD_KEY);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export interface SettingsState {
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
  mqttPassword: string; // Stored only in memory/sessionStorage, never localStorage
  showSystemDevices: boolean;
  hiddenRooms: string[];
  hiddenDevices: string[];
  dashboardDevices: string[];
  dashboardShowResidents: boolean;
  dashboardShowWeatherOutdoor: boolean;
  dashboardShowActive: boolean;
  indoorClimateTempSource: IndoorClimateTempSource;
  climateAlertIgnoredDevices: string[];
  dbLogDevice: string;
  plotWidgets: PlotWidgetConfig[];
  energyDashboardConfig: EnergyDashboardConfig;
  blindScaleDefault: BlindScaleMode;
  blindScaleOverrides: Record<string, BlindScaleOverride>;
  buttonModeDefault: ButtonDisplayMode;
  buttonModeOverrides: Record<string, ButtonDisplayMode>;
  thermostatModeDefault: ThermostatDisplayMode;
  thermostatModeOverrides: Record<string, ThermostatDisplayMode>;
  widgetTypeOverrides: Record<string, WidgetType>;
  sensorKindOverrides: Record<string, SensorKind>;
  sensorEnergyReadingOverrides: Record<string, string>;
  aliasOverrides: Record<string, string>;
  roomOverrides: Record<string, string[]>;
  kioskKeepAwake: boolean;
  theme: 'dark' | 'light';
  hasUserOverrides: boolean;
  hasVisibilityOverrides: boolean;
  hasBlindScaleOverrides: boolean;
  loginDemoModeEnabled: boolean;
  hasDemoModeOverride: boolean;
  sessionTimeoutHours: number;
  hasSessionTimeoutOverride: boolean;
  totpRequiredGlobally: boolean;
  hasTotpRequiredOverride: boolean;
  totpIssuer: string;
  /** Runtime feature flag from container /api/public-config & /config.json (never persisted) */
  audiobookshelfEnabled: boolean;
  /** True once initial runtime /config.json lookup has completed */
  runtimeConfigLoaded: boolean;
  /** Monotonic timestamp (ms) of the latest shared config state (persisted) */
  sharedConfigUpdatedAt: number;
  /** True when local shared config edits have not yet been confirmed by MQTT broker */
  sharedConfigPendingPush: boolean;
  /** Transient runtime status of centralized MQTT shared-config sync */
  sharedConfigSyncStatus: SharedConfigSyncStatus;
  sharedConfigSyncError: string | null;
  sharedConfigLastSyncedAt: number | null;

  applyRuntimeDefaults: (config: RuntimeConfig) => void;
  updateSettings: (
    patch: Partial<
      Pick<
        SettingsState,
        | 'fhemBaseUrl'
        | 'mqttWsPath'
        | 'mqttTopicPrefix'
        | 'mqttStateSetStyle'
        | 'cacheTtlMs'
        | 'mqttUsername'
        | 'mqttPassword'
        | 'showSystemDevices'
        | 'kioskKeepAwake'
        | 'theme'
      >
    >
  ) => void;
  toggleHiddenRoom: (room: string) => void;
  toggleHiddenDevice: (deviceName: string) => void;
  setHiddenRooms: (rooms: string[]) => void;
  setHiddenDevices: (devices: string[]) => void;
  clearHiddenItems: () => void;
  resetVisibilityDefaults: (config: RuntimeConfig) => void;
  setLoginDemoModeEnabled: (enabled: boolean) => void;
  resetLoginDemoModeDefault: (config: RuntimeConfig) => void;
  setSessionTimeoutHours: (hours: number) => void;
  resetSessionTimeoutDefault: (config: RuntimeConfig) => void;
  setTotpRequiredGlobally: (required: boolean) => void;
  resetTotpRequiredDefault: (config: RuntimeConfig) => void;
  toggleDashboardDevice: (deviceName: string) => void;
  setDashboardDevices: (devices: string[]) => void;
  moveDashboardDevice: (deviceName: string, direction: 'up' | 'down') => void;
  clearDashboardDevices: () => void;
  setDashboardSectionVisibility: (
    patch: Partial<
      Pick<
        SettingsState,
        | 'dashboardShowResidents'
        | 'dashboardShowWeatherOutdoor'
        | 'dashboardShowActive'
      >
    >
  ) => void;
  resetDashboardDefaults: () => void;
  setIndoorClimateTempSource: (source: IndoorClimateTempSource) => void;
  toggleClimateAlertIgnoredDevice: (deviceName: string) => void;
  clearClimateAlertIgnoredDevices: () => void;
  setDbLogDevice: (dbLogDevice: string) => void;
  savePlotWidget: (plot: PlotWidgetConfig) => void;
  deletePlotWidget: (plotId: string) => void;
  movePlotWidget: (plotId: string, direction: 'up' | 'down') => void;
  togglePlotOnDashboard: (plotId: string) => void;
  clearPlotWidgets: () => void;
  setBlindScaleDefault: (mode: BlindScaleMode) => void;
  setBlindScaleOverride: (
    deviceName: string,
    mode: BlindScaleOverride | null
  ) => void;
  clearBlindScaleOverrides: () => void;
  setButtonModeDefault: (mode: ButtonDisplayMode) => void;
  setButtonModeOverride: (
    deviceName: string,
    mode: ButtonDisplayMode | null
  ) => void;
  clearButtonModeOverrides: () => void;
  setThermostatModeDefault: (mode: ThermostatDisplayMode) => void;
  setThermostatModeOverride: (
    deviceName: string,
    mode: ThermostatDisplayMode | null
  ) => void;
  clearThermostatModeOverrides: () => void;
  setWidgetTypeOverride: (
    deviceName: string,
    widgetType: WidgetType | null
  ) => void;
  clearWidgetTypeOverrides: () => void;
  setSensorKindOverride: (
    deviceName: string,
    sensorKind: SensorKind | null
  ) => void;
  clearSensorKindOverrides: () => void;
  setSensorEnergyReadingOverride: (
    deviceName: string,
    readingName: string | null
  ) => void;
  clearSensorEnergyReadingOverrides: () => void;
  updateEnergyDashboardConfig: (
    patch: Partial<EnergyDashboardConfig>
  ) => void;
  resetEnergyDashboardConfig: () => void;
  setAliasOverride: (deviceName: string, alias: string | null) => void;
  clearAliasOverrides: () => void;
  setRoomOverride: (deviceName: string, rooms: string[] | null) => void;
  clearRoomOverrides: () => void;
  applyRemoteSharedConfig: (
    payload: SharedConfigPayload,
    source?: 'mqtt' | 'storage'
  ) => void;
  setSharedConfigSyncState: (
    status: SharedConfigSyncStatus,
    error?: string | null,
    opts?: { clearPending?: boolean; syncedAt?: number | null }
  ) => void;
  bumpSharedConfigForPush: () => number;
  toggleTheme: () => void;
  resetConnectionDefaults: (config: RuntimeConfig) => void;
}

export function extractSharedConfigData(
  state: Pick<
    SettingsState,
    | 'widgetTypeOverrides'
    | 'sensorKindOverrides'
    | 'sensorEnergyReadingOverrides'
    | 'aliasOverrides'
    | 'roomOverrides'
    | 'blindScaleDefault'
    | 'blindScaleOverrides'
    | 'buttonModeDefault'
    | 'buttonModeOverrides'
    | 'thermostatModeDefault'
    | 'thermostatModeOverrides'
    | 'hiddenRooms'
    | 'hiddenDevices'
    | 'hasVisibilityOverrides'
    | 'hasBlindScaleOverrides'
    | 'loginDemoModeEnabled'
    | 'hasDemoModeOverride'
    | 'sessionTimeoutHours'
    | 'hasSessionTimeoutOverride'
    | 'totpRequiredGlobally'
    | 'hasTotpRequiredOverride'
    | 'dashboardDevices'
    | 'dashboardShowResidents'
    | 'dashboardShowWeatherOutdoor'
    | 'dashboardShowActive'
    | 'indoorClimateTempSource'
    | 'climateAlertIgnoredDevices'
    | 'dbLogDevice'
    | 'plotWidgets'
    | 'energyDashboardConfig'
  >
): SharedConfigData {
  return sanitizeSharedConfigData({
    widgetTypeOverrides: state.widgetTypeOverrides,
    sensorKindOverrides: state.sensorKindOverrides,
    sensorEnergyReadingOverrides: state.sensorEnergyReadingOverrides,
    aliasOverrides: state.aliasOverrides,
    roomOverrides: state.roomOverrides,
    blindScaleDefault: state.blindScaleDefault,
    blindScaleOverrides: state.blindScaleOverrides,
    buttonModeDefault: state.buttonModeDefault,
    buttonModeOverrides: state.buttonModeOverrides,
    thermostatModeDefault: state.thermostatModeDefault,
    thermostatModeOverrides: state.thermostatModeOverrides,
    hiddenRooms: state.hiddenRooms,
    hiddenDevices: state.hiddenDevices,
    hasVisibilityOverrides: state.hasVisibilityOverrides,
    hasBlindScaleOverrides: state.hasBlindScaleOverrides,
    loginDemoModeEnabled: state.loginDemoModeEnabled,
    hasDemoModeOverride: state.hasDemoModeOverride,
    sessionTimeoutHours: state.sessionTimeoutHours,
    hasSessionTimeoutOverride: state.hasSessionTimeoutOverride,
    totpRequiredGlobally: state.totpRequiredGlobally,
    hasTotpRequiredOverride: state.hasTotpRequiredOverride,
    dashboardDevices: state.dashboardDevices,
    dashboardShowResidents: state.dashboardShowResidents,
    dashboardShowWeatherOutdoor: state.dashboardShowWeatherOutdoor,
    dashboardShowActive: state.dashboardShowActive,
    indoorClimateTempSource: state.indoorClimateTempSource,
    climateAlertIgnoredDevices: state.climateAlertIgnoredDevices,
    dbLogDevice: state.dbLogDevice,
    plotWidgets: state.plotWidgets,
    energyDashboardConfig: state.energyDashboardConfig,
  });
}

function nextSharedMutationMeta(state: SettingsState): {
  sharedConfigUpdatedAt: number;
  sharedConfigPendingPush: boolean;
} {
  return {
    sharedConfigUpdatedAt: Math.max(Date.now(), state.sharedConfigUpdatedAt + 1),
    sharedConfigPendingPush: true,
  };
}

function toggleNameInList(list: string[], value: string): string[] {
  const trimmed = value.trim();
  if (!trimmed) return list;
  const target = trimmed.toLowerCase();
  const exists = list.some((item) => item.toLowerCase() === target);
  if (exists) {
    return list.filter((item) => item.toLowerCase() !== target);
  }
  return [...list, trimmed];
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      appVersion: DEFAULT_RUNTIME_CONFIG.appVersion,
      appMaintainer: DEFAULT_RUNTIME_CONFIG.appMaintainer,
      appContact: DEFAULT_RUNTIME_CONFIG.appContact,
      appUrl: DEFAULT_RUNTIME_CONFIG.appUrl,
      appSource: DEFAULT_RUNTIME_CONFIG.appSource,
      fhemBaseUrl: DEFAULT_RUNTIME_CONFIG.fhemBaseUrl,
      mqttWsPath: DEFAULT_RUNTIME_CONFIG.mqttWsPath,
      mqttTopicPrefix: DEFAULT_RUNTIME_CONFIG.mqttTopicPrefix,
      mqttStateSetStyle: DEFAULT_RUNTIME_CONFIG.mqttStateSetStyle,
      cacheTtlMs: DEFAULT_RUNTIME_CONFIG.cacheTtlMs,
      mqttUsername: DEFAULT_RUNTIME_CONFIG.mqttUsername,
      mqttPassword: readSessionPassword(),
      showSystemDevices: false,
      hiddenRooms: DEFAULT_RUNTIME_CONFIG.hiddenRooms,
      hiddenDevices: DEFAULT_RUNTIME_CONFIG.hiddenDevices,
      dashboardDevices: [],
      dashboardShowResidents: true,
      dashboardShowWeatherOutdoor: true,
      dashboardShowActive: true,
      indoorClimateTempSource: 'thermostats_only',
      climateAlertIgnoredDevices: [],
      dbLogDevice: '',
      plotWidgets: [],
      energyDashboardConfig: { ...DEFAULT_ENERGY_DASHBOARD_CONFIG, sources: [] },
      blindScaleDefault: DEFAULT_RUNTIME_CONFIG.blindScaleDefault,
      blindScaleOverrides: {},
      buttonModeDefault: 'actions',
      buttonModeOverrides: {},
      thermostatModeDefault: 'dial',
      thermostatModeOverrides: {},
      widgetTypeOverrides: {},
      sensorKindOverrides: {},
      sensorEnergyReadingOverrides: {},
      aliasOverrides: {},
      roomOverrides: {},
      kioskKeepAwake: true,
      theme: 'dark',
      hasUserOverrides: false,
      hasVisibilityOverrides: false,
      hasBlindScaleOverrides: false,
      loginDemoModeEnabled: DEFAULT_RUNTIME_CONFIG.loginDemoModeEnabled,
      hasDemoModeOverride: false,
      sessionTimeoutHours: DEFAULT_RUNTIME_CONFIG.sessionTimeoutHours,
      hasSessionTimeoutOverride: false,
      totpRequiredGlobally: DEFAULT_RUNTIME_CONFIG.totpRequiredGlobally,
      hasTotpRequiredOverride: false,
      totpIssuer: DEFAULT_RUNTIME_CONFIG.totpIssuer,
      audiobookshelfEnabled: DEFAULT_RUNTIME_CONFIG.audiobookshelfEnabled,
      runtimeConfigLoaded: false,
      sharedConfigUpdatedAt: 0,
      sharedConfigPendingPush: false,
      sharedConfigSyncStatus: 'local',
      sharedConfigSyncError: null,
      sharedConfigLastSyncedAt: null,

      applyRuntimeDefaults: (config) => {
        set((state) => {
          const next: Partial<SettingsState> = {};
          if (config.appVersion && config.appVersion !== state.appVersion) {
            next.appVersion = config.appVersion;
          }
          if (config.appMaintainer && config.appMaintainer !== state.appMaintainer) {
            next.appMaintainer = config.appMaintainer;
          }
          if (config.appContact && config.appContact !== state.appContact) {
            next.appContact = config.appContact;
          }
          if (config.appUrl && config.appUrl !== state.appUrl) {
            next.appUrl = config.appUrl;
          }
          if (config.appSource && config.appSource !== state.appSource) {
            next.appSource = config.appSource;
          }
          if (!state.hasUserOverrides) {
            next.fhemBaseUrl = config.fhemBaseUrl;
            next.mqttWsPath = config.mqttWsPath;
            next.mqttTopicPrefix = config.mqttTopicPrefix;
            next.mqttStateSetStyle = config.mqttStateSetStyle;
            next.cacheTtlMs = config.cacheTtlMs;
            next.mqttUsername = config.mqttUsername || state.mqttUsername;
          }
          if (!state.hasVisibilityOverrides) {
            next.hiddenRooms = normalizeNameList(config.hiddenRooms);
            next.hiddenDevices = normalizeNameList(config.hiddenDevices);
          }
          if (!state.hasBlindScaleOverrides) {
            next.blindScaleDefault = normalizeBlindScaleMode(
              config.blindScaleDefault
            );
          }
          const serverPublicTs = config.publicConfigUpdatedAt ?? 0;
          const canApplyServerPublic =
            !state.sharedConfigPendingPush &&
            (state.sharedConfigUpdatedAt === 0 ||
              serverPublicTs >= state.sharedConfigUpdatedAt);

          if (config.loginDemoModeOverride === true && canApplyServerPublic) {
            next.loginDemoModeEnabled = config.loginDemoModeEnabled;
            next.hasDemoModeOverride = true;
          } else if (
            config.loginDemoModeOverride === false &&
            !state.sharedConfigPendingPush &&
            serverPublicTs > state.sharedConfigUpdatedAt
          ) {
            next.loginDemoModeEnabled = config.loginDemoModeEnabled;
            next.hasDemoModeOverride = false;
          } else if (!state.hasDemoModeOverride) {
            next.loginDemoModeEnabled = config.loginDemoModeEnabled;
          }

          if (config.sessionTimeoutOverride === true && canApplyServerPublic) {
            next.sessionTimeoutHours = normalizeSessionTimeoutHours(
              config.sessionTimeoutHours,
              DEFAULT_RUNTIME_CONFIG.sessionTimeoutHours
            );
            next.hasSessionTimeoutOverride = true;
          } else if (
            config.sessionTimeoutOverride === false &&
            !state.sharedConfigPendingPush &&
            serverPublicTs > state.sharedConfigUpdatedAt
          ) {
            next.sessionTimeoutHours = normalizeSessionTimeoutHours(
              config.sessionTimeoutHours,
              DEFAULT_RUNTIME_CONFIG.sessionTimeoutHours
            );
            next.hasSessionTimeoutOverride = false;
          } else if (!state.hasSessionTimeoutOverride) {
            next.sessionTimeoutHours = normalizeSessionTimeoutHours(
              config.sessionTimeoutHours,
              DEFAULT_RUNTIME_CONFIG.sessionTimeoutHours
            );
          }
          if (config.totpIssuer && config.totpIssuer !== state.totpIssuer) {
            next.totpIssuer = config.totpIssuer;
          }
          if (Boolean(config.audiobookshelfEnabled) !== state.audiobookshelfEnabled) {
            next.audiobookshelfEnabled = Boolean(config.audiobookshelfEnabled);
          }
          if (config.totpRequiredOverride === true && canApplyServerPublic) {
            next.totpRequiredGlobally = config.totpRequiredGlobally;
            next.hasTotpRequiredOverride = true;
          } else if (
            config.totpRequiredOverride === false &&
            !state.sharedConfigPendingPush &&
            serverPublicTs > state.sharedConfigUpdatedAt
          ) {
            next.totpRequiredGlobally = config.totpRequiredGlobally;
            next.hasTotpRequiredOverride = false;
          } else if (!state.hasTotpRequiredOverride) {
            next.totpRequiredGlobally = config.totpRequiredGlobally;
          }
          if (!state.runtimeConfigLoaded) {
            next.runtimeConfigLoaded = true;
          }
          return Object.keys(next).length > 0 ? next : state;
        });
      },

      updateSettings: (patch) => {
        if (patch.mqttPassword !== undefined) {
          writeSessionPassword(patch.mqttPassword);
        }
        set((state) => ({
          ...state,
          ...patch,
          hasUserOverrides:
            state.hasUserOverrides ||
            patch.fhemBaseUrl !== undefined ||
            patch.mqttWsPath !== undefined ||
            patch.mqttTopicPrefix !== undefined ||
            patch.mqttStateSetStyle !== undefined ||
            patch.cacheTtlMs !== undefined ||
            patch.mqttUsername !== undefined,
        }));
      },

      toggleHiddenRoom: (room) => {
        set((state) => ({
          hiddenRooms: toggleNameInList(state.hiddenRooms, room),
          hasVisibilityOverrides: true,
          ...nextSharedMutationMeta(state),
        }));
      },

      toggleHiddenDevice: (deviceName) => {
        set((state) => ({
          hiddenDevices: toggleNameInList(state.hiddenDevices, deviceName),
          hasVisibilityOverrides: true,
          ...nextSharedMutationMeta(state),
        }));
      },

      setHiddenRooms: (rooms) => {
        set((state) => ({
          hiddenRooms: normalizeNameList(rooms),
          hasVisibilityOverrides: true,
          ...nextSharedMutationMeta(state),
        }));
      },

      setHiddenDevices: (devices) => {
        set((state) => ({
          hiddenDevices: normalizeNameList(devices),
          hasVisibilityOverrides: true,
          ...nextSharedMutationMeta(state),
        }));
      },

      clearHiddenItems: () => {
        set((state) => ({
          hiddenRooms: [],
          hiddenDevices: [],
          hasVisibilityOverrides: true,
          ...nextSharedMutationMeta(state),
        }));
      },

      resetVisibilityDefaults: (config) => {
        set((state) => ({
          hiddenRooms: normalizeNameList(config.hiddenRooms),
          hiddenDevices: normalizeNameList(config.hiddenDevices),
          hasVisibilityOverrides: false,
          ...nextSharedMutationMeta(state),
        }));
      },

      setLoginDemoModeEnabled: (enabled) => {
        set((state) => ({
          loginDemoModeEnabled: Boolean(enabled),
          hasDemoModeOverride: true,
          ...nextSharedMutationMeta(state),
        }));
      },

      resetLoginDemoModeDefault: (config) => {
        set((state) => ({
          loginDemoModeEnabled: config.loginDemoModeEnabled,
          hasDemoModeOverride: false,
          ...nextSharedMutationMeta(state),
        }));
      },

      setSessionTimeoutHours: (hours) => {
        set((state) => ({
          sessionTimeoutHours: normalizeSessionTimeoutHours(
            hours,
            state.sessionTimeoutHours
          ),
          hasSessionTimeoutOverride: true,
          ...nextSharedMutationMeta(state),
        }));
      },

      resetSessionTimeoutDefault: (config) => {
        set((state) => ({
          sessionTimeoutHours: normalizeSessionTimeoutHours(
            config.sessionTimeoutHours,
            DEFAULT_RUNTIME_CONFIG.sessionTimeoutHours
          ),
          hasSessionTimeoutOverride: false,
          ...nextSharedMutationMeta(state),
        }));
      },

      setTotpRequiredGlobally: (required) => {
        set((state) => ({
          totpRequiredGlobally: Boolean(required),
          hasTotpRequiredOverride: true,
          ...nextSharedMutationMeta(state),
        }));
      },

      resetTotpRequiredDefault: (config) => {
        set((state) => ({
          totpRequiredGlobally: Boolean(config.totpRequiredGlobally),
          hasTotpRequiredOverride: false,
          ...nextSharedMutationMeta(state),
        }));
      },

      toggleDashboardDevice: (deviceName) => {
        set((state) => ({
          dashboardDevices: toggleNameInList(state.dashboardDevices, deviceName),
          ...nextSharedMutationMeta(state),
        }));
      },

      setDashboardDevices: (devices) => {
        set((state) => ({
          dashboardDevices: normalizeNameList(devices),
          ...nextSharedMutationMeta(state),
        }));
      },

      moveDashboardDevice: (deviceName, direction) => {
        set((state) => {
          const target = deviceName.trim().toLowerCase();
          const idx = state.dashboardDevices.findIndex(
            (item) => item.toLowerCase() === target
          );
          if (idx === -1) return state;
          const nextIdx = direction === 'up' ? idx - 1 : idx + 1;
          if (nextIdx < 0 || nextIdx >= state.dashboardDevices.length) {
            return state;
          }
          const copy = [...state.dashboardDevices];
          const [moved] = copy.splice(idx, 1);
          copy.splice(nextIdx, 0, moved);
          return {
            dashboardDevices: copy,
            ...nextSharedMutationMeta(state),
          };
        });
      },

      clearDashboardDevices: () => {
        set((state) => ({
          dashboardDevices: [],
          ...nextSharedMutationMeta(state),
        }));
      },

      setDashboardSectionVisibility: (patch) => {
        set((state) => ({
          ...patch,
          ...nextSharedMutationMeta(state),
        }));
      },

      resetDashboardDefaults: () => {
        set((state) => ({
          dashboardDevices: [],
          dashboardShowResidents: true,
          dashboardShowWeatherOutdoor: true,
          dashboardShowActive: true,
          ...nextSharedMutationMeta(state),
        }));
      },

      setIndoorClimateTempSource: (source) => {
        set((state) => ({
          indoorClimateTempSource:
            source === 'all_indoor_sensors'
              ? 'all_indoor_sensors'
              : 'thermostats_only',
          ...nextSharedMutationMeta(state),
        }));
      },

      toggleClimateAlertIgnoredDevice: (deviceName) => {
        set((state) => ({
          climateAlertIgnoredDevices: toggleNameInList(
            state.climateAlertIgnoredDevices,
            deviceName
          ),
          ...nextSharedMutationMeta(state),
        }));
      },

      clearClimateAlertIgnoredDevices: () => {
        set((state) => ({
          climateAlertIgnoredDevices: [],
          ...nextSharedMutationMeta(state),
        }));
      },

      setDbLogDevice: (dbLogDevice) => {
        const clean = dbLogDevice.trim();
        set((state) => ({
          dbLogDevice: /^[A-Za-z0-9._-]+$/.test(clean) ? clean : '',
          ...nextSharedMutationMeta(state),
        }));
      },

      savePlotWidget: (plot) => {
        set((state) => {
          const exists = state.plotWidgets.some((p) => p.id === plot.id);
          const merged = exists
            ? state.plotWidgets.map((p) => (p.id === plot.id ? plot : p))
            : [...state.plotWidgets, plot];
          return {
            plotWidgets: sanitizePlotWidgets(merged),
            ...nextSharedMutationMeta(state),
          };
        });
      },

      deletePlotWidget: (plotId) => {
        set((state) => ({
          plotWidgets: state.plotWidgets.filter((p) => p.id !== plotId),
          ...nextSharedMutationMeta(state),
        }));
      },

      movePlotWidget: (plotId, direction) => {
        set((state) => {
          const idx = state.plotWidgets.findIndex((p) => p.id === plotId);
          if (idx === -1) return state;
          const nextIdx = direction === 'up' ? idx - 1 : idx + 1;
          if (nextIdx < 0 || nextIdx >= state.plotWidgets.length) return state;
          const copy = [...state.plotWidgets];
          const [moved] = copy.splice(idx, 1);
          copy.splice(nextIdx, 0, moved);
          return {
            plotWidgets: copy,
            ...nextSharedMutationMeta(state),
          };
        });
      },

      togglePlotOnDashboard: (plotId) => {
        set((state) => ({
          plotWidgets: state.plotWidgets.map((p) =>
            p.id === plotId ? { ...p, showOnDashboard: !p.showOnDashboard } : p
          ),
          ...nextSharedMutationMeta(state),
        }));
      },

      clearPlotWidgets: () => {
        set((state) => ({
          plotWidgets: [],
          ...nextSharedMutationMeta(state),
        }));
      },

      setBlindScaleDefault: (mode) => {
        set((state) => ({
          blindScaleDefault: mode,
          hasBlindScaleOverrides: true,
          ...nextSharedMutationMeta(state),
        }));
      },

      setBlindScaleOverride: (deviceName, mode) => {
        set((state) => {
          const next = { ...state.blindScaleOverrides };
          if (mode === null) {
            delete next[deviceName];
          } else {
            next[deviceName] = mode;
          }
          return {
            blindScaleOverrides: next,
            hasBlindScaleOverrides: true,
            ...nextSharedMutationMeta(state),
          };
        });
      },

      clearBlindScaleOverrides: () => {
        set((state) => ({
          blindScaleOverrides: {},
          hasBlindScaleOverrides: true,
          ...nextSharedMutationMeta(state),
        }));
      },

      setButtonModeDefault: (mode) => {
        set((state) => ({
          buttonModeDefault: mode,
          ...nextSharedMutationMeta(state),
        }));
      },

      setButtonModeOverride: (deviceName, mode) => {
        set((state) => {
          const next = { ...state.buttonModeOverrides };
          if (mode === null) {
            delete next[deviceName];
          } else {
            next[deviceName] = mode;
          }
          return {
            buttonModeOverrides: next,
            ...nextSharedMutationMeta(state),
          };
        });
      },

      clearButtonModeOverrides: () => {
        set((state) => ({
          buttonModeOverrides: {},
          ...nextSharedMutationMeta(state),
        }));
      },

      setThermostatModeDefault: (mode) => {
        set((state) => ({
          thermostatModeDefault: mode,
          ...nextSharedMutationMeta(state),
        }));
      },

      setThermostatModeOverride: (deviceName, mode) => {
        set((state) => {
          const next = { ...state.thermostatModeOverrides };
          if (mode === null) {
            delete next[deviceName];
          } else {
            next[deviceName] = mode;
          }
          return {
            thermostatModeOverrides: next,
            ...nextSharedMutationMeta(state),
          };
        });
      },

      clearThermostatModeOverrides: () => {
        set((state) => ({
          thermostatModeOverrides: {},
          ...nextSharedMutationMeta(state),
        }));
      },

      setWidgetTypeOverride: (deviceName, widgetType) => {
        set((state) => {
          const next = { ...state.widgetTypeOverrides };
          if (widgetType === null) {
            delete next[deviceName];
          } else {
            next[deviceName] = widgetType;
          }
          return {
            widgetTypeOverrides: next,
            ...nextSharedMutationMeta(state),
          };
        });
      },

      clearWidgetTypeOverrides: () => {
        set((state) => ({
          widgetTypeOverrides: {},
          ...nextSharedMutationMeta(state),
        }));
      },

      setSensorKindOverride: (deviceName, sensorKind) => {
        set((state) => {
          const next = { ...state.sensorKindOverrides };
          if (sensorKind === null) {
            delete next[deviceName];
          } else {
            next[deviceName] = sensorKind;
          }
          return {
            sensorKindOverrides: next,
            ...nextSharedMutationMeta(state),
          };
        });
      },

      clearSensorKindOverrides: () => {
        set((state) => ({
          sensorKindOverrides: {},
          ...nextSharedMutationMeta(state),
        }));
      },

      setSensorEnergyReadingOverride: (deviceName, readingName) => {
        set((state) => {
          const next = { ...state.sensorEnergyReadingOverrides };
          const clean = readingName ? readingName.trim().slice(0, 120) : '';
          if (!clean) {
            delete next[deviceName];
          } else {
            next[deviceName] = clean;
          }
          return {
            sensorEnergyReadingOverrides: next,
            ...nextSharedMutationMeta(state),
          };
        });
      },

      clearSensorEnergyReadingOverrides: () => {
        set((state) => ({
          sensorEnergyReadingOverrides: {},
          ...nextSharedMutationMeta(state),
        }));
      },

      updateEnergyDashboardConfig: (patch) => {
        set((state) => ({
          energyDashboardConfig: sanitizeEnergyDashboardConfig({
            ...state.energyDashboardConfig,
            ...patch,
          }),
          ...nextSharedMutationMeta(state),
        }));
      },

      resetEnergyDashboardConfig: () => {
        set((state) => ({
          energyDashboardConfig: {
            ...DEFAULT_ENERGY_DASHBOARD_CONFIG,
            sources: [],
          },
          ...nextSharedMutationMeta(state),
        }));
      },

      setAliasOverride: (deviceName, alias) => {
        set((state) => {
          const next = { ...state.aliasOverrides };
          const clean = alias ? alias.trim().slice(0, 80) : '';
          if (!clean) {
            delete next[deviceName];
          } else {
            next[deviceName] = clean;
          }
          return {
            aliasOverrides: next,
            ...nextSharedMutationMeta(state),
          };
        });
      },

      clearAliasOverrides: () => {
        set((state) => ({
          aliasOverrides: {},
          ...nextSharedMutationMeta(state),
        }));
      },

      setRoomOverride: (deviceName, rooms) => {
        set((state) => {
          const next = { ...state.roomOverrides };
          const clean = rooms ? normalizeNameList(rooms) : [];
          if (clean.length === 0) {
            delete next[deviceName];
          } else {
            next[deviceName] = clean;
          }
          return {
            roomOverrides: next,
            ...nextSharedMutationMeta(state),
          };
        });
      },

      clearRoomOverrides: () => {
        set((state) => ({
          roomOverrides: {},
          ...nextSharedMutationMeta(state),
        }));
      },

      applyRemoteSharedConfig: (payload, source = 'mqtt') => {
        const clean = sanitizeSharedConfigData(payload);
        set((state) => ({
          widgetTypeOverrides: clean.widgetTypeOverrides,
          sensorKindOverrides: clean.sensorKindOverrides,
          sensorEnergyReadingOverrides: clean.sensorEnergyReadingOverrides,
          aliasOverrides: clean.aliasOverrides,
          roomOverrides: clean.roomOverrides,
          blindScaleDefault: clean.blindScaleDefault,
          blindScaleOverrides: clean.blindScaleOverrides,
          buttonModeDefault: clean.buttonModeDefault,
          buttonModeOverrides: clean.buttonModeOverrides,
          thermostatModeDefault: clean.thermostatModeDefault,
          thermostatModeOverrides: clean.thermostatModeOverrides,
          hiddenRooms: clean.hiddenRooms,
          hiddenDevices: clean.hiddenDevices,
          hasVisibilityOverrides: clean.hasVisibilityOverrides,
          hasBlindScaleOverrides: clean.hasBlindScaleOverrides,
          loginDemoModeEnabled:
            clean.hasDemoModeOverride || state.hasDemoModeOverride
              ? clean.loginDemoModeEnabled
              : state.loginDemoModeEnabled,
          hasDemoModeOverride: clean.hasDemoModeOverride,
          sessionTimeoutHours:
            clean.hasSessionTimeoutOverride || state.hasSessionTimeoutOverride
              ? clean.sessionTimeoutHours
              : state.sessionTimeoutHours,
          hasSessionTimeoutOverride: clean.hasSessionTimeoutOverride,
          totpRequiredGlobally:
            clean.hasTotpRequiredOverride || state.hasTotpRequiredOverride
              ? clean.totpRequiredGlobally
              : state.totpRequiredGlobally,
          hasTotpRequiredOverride: clean.hasTotpRequiredOverride,
          dashboardDevices: clean.dashboardDevices,
          dashboardShowResidents: clean.dashboardShowResidents,
          dashboardShowWeatherOutdoor: clean.dashboardShowWeatherOutdoor,
          dashboardShowActive: clean.dashboardShowActive,
          indoorClimateTempSource: clean.indoorClimateTempSource,
          climateAlertIgnoredDevices: clean.climateAlertIgnoredDevices,
          dbLogDevice: clean.dbLogDevice,
          plotWidgets: clean.plotWidgets,
          energyDashboardConfig: clean.energyDashboardConfig,
          sharedConfigUpdatedAt: payload.updatedAt,
          sharedConfigPendingPush: false,
          sharedConfigSyncStatus:
            source === 'mqtt' ? 'synced' : state.sharedConfigSyncStatus,
          sharedConfigSyncError:
            source === 'mqtt' ? null : state.sharedConfigSyncError,
          sharedConfigLastSyncedAt:
            source === 'mqtt' ? Date.now() : state.sharedConfigLastSyncedAt,
        }));
      },

      setSharedConfigSyncState: (status, error = null, opts) => {
        set((state) => ({
          sharedConfigSyncStatus: status,
          sharedConfigSyncError: error,
          sharedConfigPendingPush: opts?.clearPending
            ? false
            : state.sharedConfigPendingPush,
          sharedConfigLastSyncedAt:
            opts?.syncedAt !== undefined
              ? opts.syncedAt
              : state.sharedConfigLastSyncedAt,
        }));
      },

      bumpSharedConfigForPush: () => {
        let nextTs = Date.now();
        set((state) => {
          nextTs = Math.max(Date.now(), state.sharedConfigUpdatedAt + 1);
          return {
            sharedConfigUpdatedAt: nextTs,
            sharedConfigPendingPush: true,
          };
        });
        return nextTs;
      },

      toggleTheme: () => {
        set((state) => ({
          theme: state.theme === 'dark' ? 'light' : 'dark',
        }));
      },

      resetConnectionDefaults: (config) => {
        writeSessionPassword('');
        set({
          fhemBaseUrl: config.fhemBaseUrl,
          mqttWsPath: config.mqttWsPath,
          mqttTopicPrefix: config.mqttTopicPrefix,
          mqttStateSetStyle: config.mqttStateSetStyle,
          cacheTtlMs: config.cacheTtlMs,
          mqttUsername: config.mqttUsername,
          mqttPassword: '',
          hasUserOverrides: false,
        });
      },
    }),
    {
      name: 'homepulse:settings:v1',
      storage: createJSONStorage(() => localStorage),
      // Never persist mqttPassword into localStorage
      partialize: (state) => ({
        fhemBaseUrl: state.fhemBaseUrl,
        mqttWsPath: state.mqttWsPath,
        mqttTopicPrefix: state.mqttTopicPrefix,
        mqttStateSetStyle: state.mqttStateSetStyle,
        cacheTtlMs: state.cacheTtlMs,
        mqttUsername: state.mqttUsername,
        showSystemDevices: state.showSystemDevices,
        hiddenRooms: state.hiddenRooms,
        hiddenDevices: state.hiddenDevices,
        dashboardDevices: state.dashboardDevices,
        dashboardShowResidents: state.dashboardShowResidents,
        dashboardShowWeatherOutdoor: state.dashboardShowWeatherOutdoor,
        dashboardShowActive: state.dashboardShowActive,
        indoorClimateTempSource: state.indoorClimateTempSource,
        climateAlertIgnoredDevices: state.climateAlertIgnoredDevices,
        dbLogDevice: state.dbLogDevice,
        plotWidgets: state.plotWidgets,
        energyDashboardConfig: state.energyDashboardConfig,
        blindScaleDefault: state.blindScaleDefault,
        blindScaleOverrides: state.blindScaleOverrides,
        buttonModeDefault: state.buttonModeDefault,
        buttonModeOverrides: state.buttonModeOverrides,
        thermostatModeDefault: state.thermostatModeDefault,
        thermostatModeOverrides: state.thermostatModeOverrides,
        widgetTypeOverrides: state.widgetTypeOverrides,
        sensorKindOverrides: state.sensorKindOverrides,
        sensorEnergyReadingOverrides: state.sensorEnergyReadingOverrides,
        aliasOverrides: state.aliasOverrides,
        roomOverrides: state.roomOverrides,
        kioskKeepAwake: state.kioskKeepAwake,
        theme: state.theme,
        hasUserOverrides: state.hasUserOverrides,
        hasVisibilityOverrides: state.hasVisibilityOverrides,
        hasBlindScaleOverrides: state.hasBlindScaleOverrides,
        loginDemoModeEnabled: state.loginDemoModeEnabled,
        hasDemoModeOverride: state.hasDemoModeOverride,
        sessionTimeoutHours: state.sessionTimeoutHours,
        hasSessionTimeoutOverride: state.hasSessionTimeoutOverride,
        totpRequiredGlobally: state.totpRequiredGlobally,
        hasTotpRequiredOverride: state.hasTotpRequiredOverride,
        sharedConfigUpdatedAt: state.sharedConfigUpdatedAt,
        sharedConfigPendingPush: state.sharedConfigPendingPush,
      }),
    }
  )
);
