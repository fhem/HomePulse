import { describe, expect, it } from 'vitest';
import { DEFAULT_RUNTIME_CONFIG } from '../../config/runtimeConfig';
import { useSettingsStore } from '../../store/useSettingsStore';
import {
  hasCustomSharedConfig,
  parseSharedConfigPayload,
  resolveIncomingSharedConfig,
  serializeSharedConfig,
  SHARED_CONFIG_SCHEMA_VERSION,
  sharedConfigDataEqual,
  summarizeSharedConfig,
  type SharedConfigData,
} from './sharedConfig';

const SAMPLE_DATA: SharedConfigData = {
  widgetTypeOverrides: { wz_Rollladen: 'dimmer', ku_Arbeitslicht: 'switch' },
  sensorKindOverrides: { wz_Fenster_Terrasse: 'door', wz_Helligkeit: 'brightness' },
  sensorEnergyReadingOverrides: { hm_Pwr_Spuelmaschine: 'energy_kWh' },
  aliasOverrides: { wz_Thermostat: 'Wohnzimmer Heizung' },
  roomOverrides: { wz_Deckenlampe: ['Wohnzimmer', 'Galerie'] },
  blindScaleDefault: '100_closed',
  blindScaleOverrides: { sz_Raffstore: '100_open' },
  buttonModeDefault: 'toggle',
  buttonModeOverrides: { wz_Szenen: 'actions', ga_Garagentor: 'press' },
  thermostatModeDefault: 'slider',
  thermostatModeOverrides: { wz_Thermostat: 'dial' },
  hiddenRooms: ['Garten'],
  hiddenDevices: ['ga_Gartenpumpe'],
  hasVisibilityOverrides: true,
  hasBlindScaleOverrides: true,
  loginDemoModeEnabled: false,
  hasDemoModeOverride: true,
  sessionTimeoutHours: 72,
  hasSessionTimeoutOverride: true,
  totpRequiredGlobally: true,
  hasTotpRequiredOverride: true,
  dashboardDevices: ['Nuki_Haustuer', 'wz_Thermostat'],
  dashboardShowResidents: true,
  dashboardShowWeatherOutdoor: true,
  dashboardShowActive: false,
  indoorClimateTempSource: 'all_indoor_sensors',
  climateAlertIgnoredDevices: ['LaCrosse_04'],
  dbLogDevice: 'myDbLog',
  plotWidgets: [
    {
      id: 'plot_living_climate',
      title: 'Living Room Climate',
      range: '24h',
      series: [
        {
          id: 'wz_Thermostat:measured-temp',
          device: 'wz_Thermostat',
          reading: 'measured-temp',
          label: 'Measured',
          color: '#38bdf8',
          style: 'area',
          yAxis: 'left',
          unit: '°C',
        },
      ],
      showOnDashboard: true,
      room: 'Wohnzimmer',
      height: 'normal',
    },
  ],
  energyDashboardConfig: {
    dbLogDevice: 'myDbLog',
    dbRepDevice: '',
    importPricePerKwh: 0.34,
    exportPricePerKwh: 0.082,
    monthlyBaseFee: 14.5,
    currency: '€',
    sources: [
      {
        id: 'grid_import:Strom:total_in',
        label: 'Hausanschluss',
        device: 'Strom',
        reading: 'total_in',
        role: 'grid_import',
        readingKind: 'cumulative_kwh',
        color: '#f59e0b',
      },
    ],
  },
};

const EMPTY_DATA: SharedConfigData = {
  widgetTypeOverrides: {},
  sensorKindOverrides: {},
  sensorEnergyReadingOverrides: {},
  aliasOverrides: {},
  roomOverrides: {},
  blindScaleDefault: 'auto',
  blindScaleOverrides: {},
  buttonModeDefault: 'actions',
  buttonModeOverrides: {},
  thermostatModeDefault: 'dial',
  thermostatModeOverrides: {},
  hiddenRooms: [],
  hiddenDevices: [],
  hasVisibilityOverrides: false,
  hasBlindScaleOverrides: false,
  loginDemoModeEnabled: true,
  hasDemoModeOverride: false,
  sessionTimeoutHours: 168,
  hasSessionTimeoutOverride: false,
  totpRequiredGlobally: false,
  hasTotpRequiredOverride: false,
  dashboardDevices: [],
  dashboardShowResidents: true,
  dashboardShowWeatherOutdoor: true,
  dashboardShowActive: true,
  indoorClimateTempSource: 'thermostats_only',
  climateAlertIgnoredDevices: [],
  dbLogDevice: '',
  plotWidgets: [],
  energyDashboardConfig: {
    dbLogDevice: '',
    dbRepDevice: '',
    importPricePerKwh: 0.32,
    exportPricePerKwh: 0.082,
    monthlyBaseFee: 12.5,
    currency: '€',
    sources: [],
  },
};

describe('sharedConfig MQTT payload codec & reconciliation', () => {
  it('round-trips shared configuration and strips invalid override values', () => {
    const raw = serializeSharedConfig(SAMPLE_DATA, {
      updatedAt: 1766000000123,
      clientId: 'hp_desktop',
    });
    const parsed = parseSharedConfigPayload(raw);

    expect(parsed).toEqual({
      version: SHARED_CONFIG_SCHEMA_VERSION,
      updatedAt: 1766000000123,
      clientId: 'hp_desktop',
      ...SAMPLE_DATA,
    });
    expect(hasCustomSharedConfig(SAMPLE_DATA)).toBe(true);
    expect(hasCustomSharedConfig(EMPTY_DATA)).toBe(false);
    expect(sharedConfigDataEqual(parsed!, SAMPLE_DATA)).toBe(true);
    expect(summarizeSharedConfig(SAMPLE_DATA)).toContain('2 widget');
    expect(summarizeSharedConfig(SAMPLE_DATA)).toContain('2 sensor');
    expect(summarizeSharedConfig(SAMPLE_DATA)).toContain('1 energy-read');
    expect(summarizeSharedConfig(SAMPLE_DATA)).toContain('1 alias');
    expect(summarizeSharedConfig(SAMPLE_DATA)).toContain('1 room-map');
    expect(summarizeSharedConfig(SAMPLE_DATA)).toContain('2 pinned');
    expect(summarizeSharedConfig(SAMPLE_DATA)).toContain('indoor climate: all sensors');
    expect(summarizeSharedConfig(SAMPLE_DATA)).toContain('1 muted climate');
    expect(summarizeSharedConfig(SAMPLE_DATA)).toContain('dblog:myDbLog');
    expect(summarizeSharedConfig(SAMPLE_DATA)).toContain('login demo off');
    expect(summarizeSharedConfig(SAMPLE_DATA)).toContain('session:72h');
    expect(summarizeSharedConfig(SAMPLE_DATA)).toContain('2fa required');
    expect(summarizeSharedConfig(SAMPLE_DATA)).toContain('1 plot');
    expect(summarizeSharedConfig(SAMPLE_DATA)).toContain('energy:1 src');

    // Invalid enum entries are sanitized while valid entries survive
    const tampered = JSON.stringify({
      version: 1,
      updatedAt: 1766000000999,
      clientId: 'hp_peer',
      widgetTypeOverrides: {
        wz_Rollladen: 'dimmer',
        bad_Dev: 'not_a_widget',
      },
      sensorKindOverrides: {
        wz_Fenster_Terrasse: 'window',
        bad_Sensor: 'radiation',
      },
      sensorEnergyReadingOverrides: {
        hm_Pwr_Spuelmaschine: '  statEnergyDay  ',
        empty_Reading: '   ',
      },
      blindScaleDefault: 'invalid_mode',
      indoorClimateTempSource: 'invalid_temp_source',
      blindScaleOverrides: {
        sz_Raffstore: '100_closed',
        bad_Blind: '50_half',
      },
      hiddenRooms: ['Garten', 'garten', '  '],
      hiddenDevices: ['devA'],
      hasVisibilityOverrides: true,
      hasBlindScaleOverrides: false,
    });
    const sanitized = parseSharedConfigPayload(tampered);
    expect(sanitized).toMatchObject({
      widgetTypeOverrides: { wz_Rollladen: 'dimmer' },
      sensorKindOverrides: { wz_Fenster_Terrasse: 'window' },
      sensorEnergyReadingOverrides: { hm_Pwr_Spuelmaschine: 'statEnergyDay' },
      aliasOverrides: {},
      roomOverrides: {},
      blindScaleDefault: 'auto',
      blindScaleOverrides: { sz_Raffstore: '100_closed' },
      buttonModeDefault: 'actions',
      buttonModeOverrides: {},
      thermostatModeDefault: 'dial',
      thermostatModeOverrides: {},
      hiddenRooms: ['Garten'],
      hiddenDevices: ['devA'],
      loginDemoModeEnabled: true,
      hasDemoModeOverride: false,
      sessionTimeoutHours: 168,
      hasSessionTimeoutOverride: false,
      totpRequiredGlobally: false,
      hasTotpRequiredOverride: false,
      dashboardDevices: [],
      dashboardShowResidents: true,
      dashboardShowWeatherOutdoor: true,
      dashboardShowActive: true,
      indoorClimateTempSource: 'thermostats_only',
      climateAlertIgnoredDevices: [],
      dbLogDevice: '',
      plotWidgets: [],
    });

    // Rejects malformed JSON, unsupported schema versions, and invalid timestamps
    expect(parseSharedConfigPayload('')).toBeNull();
    expect(parseSharedConfigPayload('{not json')).toBeNull();
    expect(parseSharedConfigPayload(JSON.stringify({ version: 2, updatedAt: 1 }))).toBeNull();
    expect(parseSharedConfigPayload(JSON.stringify({ version: 1, updatedAt: -5 }))).toBeNull();
  });

  it('reconciles own echoes, newer remote edits, and offline local edits without loops', () => {
    const incomingFromPeer = {
      version: SHARED_CONFIG_SCHEMA_VERSION,
      updatedAt: 2000,
      clientId: 'hp_peer',
      ...SAMPLE_DATA,
    };

    // 1. Fresh browser session applies retained broker config
    expect(
      resolveIncomingSharedConfig(incomingFromPeer, {
        data: EMPTY_DATA,
        updatedAt: 0,
        pendingPush: false,
        myClientId: 'hp_tablet',
      })
    ).toBe('apply_remote');

    // 2. Own matching echo acknowledges retained write
    expect(
      resolveIncomingSharedConfig(
        { ...incomingFromPeer, clientId: 'hp_tablet' },
        {
          data: SAMPLE_DATA,
          updatedAt: 2000,
          pendingPush: true,
          myClientId: 'hp_tablet',
        }
      )
    ).toBe('ack_own');

    // 3. Superseded own echo from rapid edits is ignored
    expect(
      resolveIncomingSharedConfig(
        { ...incomingFromPeer, clientId: 'hp_tablet', updatedAt: 1999 },
        {
          data: SAMPLE_DATA,
          updatedAt: 2001,
          pendingPush: true,
          myClientId: 'hp_tablet',
        }
      )
    ).toBe('ignore');

    // 4. Newer un-pushed offline edit triggers push_local
    expect(
      resolveIncomingSharedConfig(incomingFromPeer, {
        data: EMPTY_DATA,
        updatedAt: 2500,
        pendingPush: true,
        myClientId: 'hp_tablet',
      })
    ).toBe('push_local');

    // 5. Identical config on exact same timestamp acknowledges cleanly
    expect(
      resolveIncomingSharedConfig(incomingFromPeer, {
        data: SAMPLE_DATA,
        updatedAt: 2000,
        pendingPush: false,
        myClientId: 'hp_tablet',
      })
    ).toBe('ack_own');

    // 6. Older remote message is ignored
    expect(
      resolveIncomingSharedConfig(
        { ...incomingFromPeer, updatedAt: 1500 },
        {
          data: SAMPLE_DATA,
          updatedAt: 2000,
          pendingPush: false,
          myClientId: 'hp_tablet',
        }
      )
    ).toBe('ignore');
  });

  it('maintains monotonic timestamps in useSettingsStore even with skewed peer clocks', () => {
    const futurePeerTs = Date.now() + 60 * 60 * 1000;
    useSettingsStore.getState().applyRemoteSharedConfig({
      version: SHARED_CONFIG_SCHEMA_VERSION,
      updatedAt: futurePeerTs,
      clientId: 'hp_fast_clock',
      ...SAMPLE_DATA,
    });

    let state = useSettingsStore.getState();
    expect(state.widgetTypeOverrides).toEqual(SAMPLE_DATA.widgetTypeOverrides);
    expect(state.sensorKindOverrides).toEqual(SAMPLE_DATA.sensorKindOverrides);
    expect(state.sensorEnergyReadingOverrides).toEqual(
      SAMPLE_DATA.sensorEnergyReadingOverrides
    );
    expect(state.sharedConfigUpdatedAt).toBe(futurePeerTs);
    expect(state.sharedConfigPendingPush).toBe(false);
    expect(state.sharedConfigSyncStatus).toBe('synced');

    // Subsequent local change must advance strictly past the remote future timestamp
    useSettingsStore.getState().setWidgetTypeOverride('wz_Rollladen', 'blind');
    state = useSettingsStore.getState();
    expect(state.widgetTypeOverrides.wz_Rollladen).toBe('blind');
    expect(state.sharedConfigUpdatedAt).toBe(futurePeerTs + 1);
    expect(state.sharedConfigPendingPush).toBe(true);

    // Dashboard pin, reorder, section toggles, and reset advance shared config cleanly
    useSettingsStore.getState().toggleDashboardDevice('rg_Klima');
    state = useSettingsStore.getState();
    expect(state.dashboardDevices).toEqual([
      'Nuki_Haustuer',
      'wz_Thermostat',
      'rg_Klima',
    ]);
    useSettingsStore.getState().moveDashboardDevice('rg_Klima', 'up');
    expect(useSettingsStore.getState().dashboardDevices).toEqual([
      'Nuki_Haustuer',
      'rg_Klima',
      'wz_Thermostat',
    ]);
    useSettingsStore
      .getState()
      .setDashboardSectionVisibility({ dashboardShowResidents: false });
    expect(useSettingsStore.getState().dashboardShowResidents).toBe(false);
    useSettingsStore.getState().resetDashboardDefaults();
    expect(useSettingsStore.getState().dashboardDevices).toEqual([]);
    expect(useSettingsStore.getState().dashboardShowResidents).toBe(true);
    expect(useSettingsStore.getState().dashboardShowWeatherOutdoor).toBe(true);
    expect(useSettingsStore.getState().dashboardShowActive).toBe(true);

    // Indoor Climate overview widget temperature source setting
    expect(useSettingsStore.getState().indoorClimateTempSource).toBe(
      'all_indoor_sensors'
    );
    useSettingsStore.getState().setIndoorClimateTempSource('thermostats_only');
    expect(useSettingsStore.getState().indoorClimateTempSource).toBe(
      'thermostats_only'
    );
    useSettingsStore.getState().setIndoorClimateTempSource('all_indoor_sensors');
    expect(useSettingsStore.getState().indoorClimateTempSource).toBe(
      'all_indoor_sensors'
    );

    // Per-device indoor climate alert mute toggle & clear
    useSettingsStore.getState().toggleClimateAlertIgnoredDevice('LaCrosse_09');
    expect(useSettingsStore.getState().climateAlertIgnoredDevices).toEqual([
      'LaCrosse_04',
      'LaCrosse_09',
    ]);
    useSettingsStore.getState().toggleClimateAlertIgnoredDevice('lacrosse_04');
    expect(useSettingsStore.getState().climateAlertIgnoredDevices).toEqual([
      'LaCrosse_09',
    ]);
    useSettingsStore.getState().clearClimateAlertIgnoredDevices();
    expect(useSettingsStore.getState().climateAlertIgnoredDevices).toEqual([]);

    // Thermostat display mode global default & per-device override
    useSettingsStore.getState().setThermostatModeDefault('dial');
    expect(useSettingsStore.getState().thermostatModeDefault).toBe('dial');
    useSettingsStore.getState().setThermostatModeOverride('bad_Thermostat', 'slider');
    expect(useSettingsStore.getState().thermostatModeOverrides).toEqual({
      wz_Thermostat: 'dial',
      bad_Thermostat: 'slider',
    });
    useSettingsStore.getState().clearThermostatModeOverrides();
    expect(useSettingsStore.getState().thermostatModeOverrides).toEqual({});

    // DbLog device & Plot Widgets actions
    useSettingsStore.getState().setDbLogDevice('pgDbLog');
    expect(useSettingsStore.getState().dbLogDevice).toBe('pgDbLog');
    useSettingsStore.getState().savePlotWidget({
      id: 'plot_outdoor',
      title: 'Outdoor Temp',
      range: '7d',
      series: [
        {
          id: 'Wetter_Zuhause:temperature',
          device: 'Wetter_Zuhause',
          reading: 'temperature',
          label: 'Outdoor',
          color: '#34d399',
          style: 'line',
          yAxis: 'left',
          unit: '°C',
        },
      ],
      showOnDashboard: false,
    });
    expect(useSettingsStore.getState().plotWidgets.map((p) => p.id)).toEqual([
      'plot_living_climate',
      'plot_outdoor',
    ]);
    useSettingsStore.getState().togglePlotOnDashboard('plot_outdoor');
    expect(
      useSettingsStore
        .getState()
        .plotWidgets.find((p) => p.id === 'plot_outdoor')?.showOnDashboard
    ).toBe(true);
    useSettingsStore.getState().movePlotWidget('plot_outdoor', 'up');
    expect(useSettingsStore.getState().plotWidgets.map((p) => p.id)).toEqual([
      'plot_outdoor',
      'plot_living_climate',
    ]);
    useSettingsStore.getState().deletePlotWidget('plot_outdoor');
    expect(useSettingsStore.getState().plotWidgets.map((p) => p.id)).toEqual([
      'plot_living_climate',
    ]);
    useSettingsStore.getState().clearPlotWidgets();
    expect(useSettingsStore.getState().plotWidgets).toEqual([]);

    // Login screen demo mode toggle, default reset, and legacy remote preservation
    expect(useSettingsStore.getState().loginDemoModeEnabled).toBe(false);
    expect(useSettingsStore.getState().hasDemoModeOverride).toBe(true);
    useSettingsStore.getState().setLoginDemoModeEnabled(true);
    expect(useSettingsStore.getState().loginDemoModeEnabled).toBe(true);
    expect(useSettingsStore.getState().hasDemoModeOverride).toBe(true);
    useSettingsStore.getState().resetLoginDemoModeDefault({
      ...DEFAULT_RUNTIME_CONFIG,
      loginDemoModeEnabled: false,
    });
    expect(useSettingsStore.getState().loginDemoModeEnabled).toBe(false);
    expect(useSettingsStore.getState().hasDemoModeOverride).toBe(false);

    // Legacy retained MQTT payload without demo or session timeout override must not clobber container defaults
    useSettingsStore.getState().setSessionTimeoutHours(24);
    expect(useSettingsStore.getState().sessionTimeoutHours).toBe(24);
    expect(useSettingsStore.getState().hasSessionTimeoutOverride).toBe(true);
    useSettingsStore.getState().resetSessionTimeoutDefault({
      ...DEFAULT_RUNTIME_CONFIG,
      sessionTimeoutHours: 48,
    });
    expect(useSettingsStore.getState().sessionTimeoutHours).toBe(48);
    expect(useSettingsStore.getState().hasSessionTimeoutOverride).toBe(false);

    useSettingsStore.getState().setTotpRequiredGlobally(true);
    expect(useSettingsStore.getState().totpRequiredGlobally).toBe(true);
    expect(useSettingsStore.getState().hasTotpRequiredOverride).toBe(true);
    useSettingsStore.getState().resetTotpRequiredDefault({
      ...DEFAULT_RUNTIME_CONFIG,
      totpRequiredGlobally: false,
    });
    expect(useSettingsStore.getState().totpRequiredGlobally).toBe(false);
    expect(useSettingsStore.getState().hasTotpRequiredOverride).toBe(false);

    useSettingsStore.getState().applyRemoteSharedConfig({
      version: SHARED_CONFIG_SCHEMA_VERSION,
      updatedAt: futurePeerTs + 100,
      clientId: 'hp_legacy',
      ...EMPTY_DATA,
    });
    expect(useSettingsStore.getState().loginDemoModeEnabled).toBe(false);
    expect(useSettingsStore.getState().hasDemoModeOverride).toBe(false);
    expect(useSettingsStore.getState().sessionTimeoutHours).toBe(48);
    expect(useSettingsStore.getState().hasSessionTimeoutOverride).toBe(false);
    expect(useSettingsStore.getState().totpRequiredGlobally).toBe(false);
    expect(useSettingsStore.getState().hasTotpRequiredOverride).toBe(false);
  });
});
