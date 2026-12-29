import { useMemo, useState, type FormEvent } from 'react';
import {
  Database,
  Download,
  Eye,
  EyeOff,
  Maximize2,
  Play,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
} from 'lucide-react';
import {
  loadContainerBaseConfig,
  loadRuntimeConfig,
  resolveMqttWebSocketUrl,
} from '../../config/runtimeConfig';
import { formatRelativeAge, formatTtlRemaining, useNowTick } from '../../hooks/useRelativeTime';
import {
  buildLowerSet,
  isDeviceHidden,
  isRoomHidden,
} from '../../lib/fhem/visibility';
import { discoverDbLogDevices } from '../../lib/fhem/dblog';
import { compareRoomNames } from '../../lib/fhem/normalizer';
import { mqttService } from '../../lib/mqtt/mqttService';
import { buildSharedConfigTopic } from '../../lib/mqtt/topics';
import { useAuthStore } from '../../store/useAuthStore';
import { useDeviceStore } from '../../store/useDeviceStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type {
  BlindScaleMode,
  ButtonDisplayMode,
  IndoorClimateTempSource,
  MqttStateSetStyle,
  ThermostatDisplayMode,
} from '../../types/fhem';

interface SettingsViewProps {
  onManualSync: () => void;
  onLoadDemo: () => void;
  onSwitchToLive: () => void;
  onEnterKiosk: () => void;
  fullscreenSupported: boolean;
  wakeLockSupported: boolean;
  isStandalone: boolean;
  canInstallApp: boolean;
  isSecureContext: boolean;
  onInstallApp: () => void;
}

const FHEM_BRIDGE_SNIPPET = `# FHEM MQTT2_CLIENT + MQTT_GENERIC_BRIDGE (autocreate disabled)
define mqttBroker MQTT2_CLIENT <MOSQUITTO_HOST>:1883
attr mqttBroker autocreate no
attr mqttBroker username fhem
attr mqttBroker keepaliveTimeout 60
attr mqttBroker subscriptions fhem/+/set fhem/+/set/+
attr mqttBroker clientOrder MQTT_GENERIC_BRIDGE MQTT2_DEVICE

define mqttGeneric MQTT_GENERIC_BRIDGE mqtt
attr mqttGeneric IODev mqttBroker
attr mqttGeneric globalDefaults base={"fhem/$device"} pub:qos=0 sub:qos=1
attr mqttGeneric globalPublish *:topic={"$base/$name"}

# MQTT_GENERIC_BRIDGE has no globalSubscribe — set mqttSubscribe per controllable device:
# attr <LAMP>          mqttSubscribe state:stopic={"$base/set"} pct|brightness|ct|rgb|effect:stopic={"$base/set/$name"}
# attr <LIGHTSCENE>    mqttSubscribe state:stopic={"$base/set"} scene|save:stopic={"$base/set/$name"}
# attr <SWITCH>        mqttSubscribe state:stopic={"$base/set"}
# attr <BUTTON>        mqttSubscribe state:stopic={"$base/set"} scene|preset|action:stopic={"$base/set/$name"}
# attr <DIMMER>        mqttSubscribe state:stopic={"$base/set"} pct|dim|brightness|level:stopic={"$base/set/$name"}
# attr <BLIND>         mqttSubscribe state:stopic={"$base/set"} position|pct|level|tilt|slat:stopic={"$base/set/$name"}
# attr <LOCK>          mqttSubscribe state:stopic={"$base/set"}
# attr <THERMOSTAT>    mqttSubscribe desired-temp|desiredTemperature|controlMode|mode:stopic={"$base/set/$name"}
# attr <PRESENCE>      mqttSubscribe state:stopic={"$base/set"}
# attr <MULTIMEDIA>    mqttSubscribe state:stopic={"$base/set"} volume|mute|playFavorite|input|source|speak|seek:stopic={"$base/set/$name"}
# attr <ASC>           mqttSubscribe state:stopic={"$base/set"} ascEnable|controlShading|hardLockOut|partyMode|selfDefense|sunriseTimeWeHoliday|shutterASCenableToggle:stopic={"$base/set/$name"}
# attr <WEATHER>       mqttSubscribe update:stopic={"$base/set/$name"}
# <SENSOR>             read-only (no mqttSubscribe needed — readings stream via globalPublish)
# <READINGSGROUP>      composite view (set mqttSubscribe on target devices if using commands)`;

export function SettingsView({
  onManualSync,
  onLoadDemo,
  onSwitchToLive,
  onEnterKiosk,
  fullscreenSupported,
  wakeLockSupported,
  isStandalone,
  canInstallApp,
  isSecureContext,
  onInstallApp,
}: SettingsViewProps) {
  const now = useNowTick(15000);

  const settings = useSettingsStore();
  const authMode = useAuthStore((s) => s.authMode);
  const session = useAuthStore((s) => s.session);
  const deviceIds = useDeviceStore((s) => s.deviceIds);
  const visibleDeviceIds = useDeviceStore((s) => s.visibleDeviceIds);
  const rooms = useDeviceStore((s) => s.rooms);
  const roomIndex = useDeviceStore((s) => s.roomIndex);
  const lastSyncedAt = useDeviceStore((s) => s.lastSyncedAt);
  const dataSourceMode = useDeviceStore((s) => s.dataSourceMode);
  const mqttStatus = useDeviceStore((s) => s.mqttStatus);
  const mqttError = useDeviceStore((s) => s.mqttError);
  const syncStatus = useDeviceStore((s) => s.syncStatus);
  const syncError = useDeviceStore((s) => s.syncError);
  const mqttLogs = useDeviceStore((s) => s.mqttLogs);
  const clearCache = useDeviceStore((s) => s.clearCache);
  const clearMqttLogs = useDeviceStore((s) => s.clearMqttLogs);

  const [fhemBaseUrl, setFhemBaseUrl] = useState(settings.fhemBaseUrl);
  const [mqttWsPath, setMqttWsPath] = useState(settings.mqttWsPath);
  const [mqttTopicPrefix, setMqttTopicPrefix] = useState(settings.mqttTopicPrefix);
  const [mqttStateSetStyle, setMqttStateSetStyle] = useState<MqttStateSetStyle>(
    settings.mqttStateSetStyle
  );
  const [cacheTtlMinutes, setCacheTtlMinutes] = useState(
    Math.round(settings.cacheTtlMs / 60000)
  );
  const [mqttUsername, setMqttUsername] = useState(settings.mqttUsername);
  const [mqttPassword, setMqttPassword] = useState(settings.mqttPassword);
  const [savedNotice, setSavedNotice] = useState(false);

  const [deviceFilter, setDeviceFilter] = useState('');
  const [showHiddenOnly, setShowHiddenOnly] = useState(false);
  const [customRoomInput, setCustomRoomInput] = useState('');
  const [customDeviceInput, setCustomDeviceInput] = useState('');
  const [customDbLogInput, setCustomDbLogInput] = useState(settings.dbLogDevice);

  const discoveredDbLogs = useMemo(
    () => discoverDbLogDevices(useDeviceStore.getState().devices),
    [deviceIds]
  );

  const hiddenRoomSet = useMemo(
    () => buildLowerSet(settings.hiddenRooms),
    [settings.hiddenRooms]
  );
  const hiddenDeviceSet = useMemo(
    () => buildLowerSet(settings.hiddenDevices),
    [settings.hiddenDevices]
  );

  // Merge discovered rooms with any custom pre-configured hidden rooms
  const allManagedRooms = useMemo(() => {
    const knownLower = new Set(rooms.map((r) => r.toLowerCase()));
    const extra = settings.hiddenRooms.filter(
      (r) => !knownLower.has(r.toLowerCase())
    );
    return [...rooms, ...extra].sort(compareRoomNames);
  }, [rooms, settings.hiddenRooms]);

  // Filterable device list for individual hide/show toggles
  const filteredDevices = useMemo(() => {
    const devicesMap = useDeviceStore.getState().devices;
    const pool = settings.showSystemDevices ? deviceIds : visibleDeviceIds;
    const q = deviceFilter.trim().toLowerCase();

    return pool
      .map((id) => devicesMap[id])
      .filter((dev): dev is NonNullable<typeof dev> => {
        if (!dev) return false;
        const hiddenNow = isDeviceHidden(dev, hiddenRoomSet, hiddenDeviceSet);
        if (showHiddenOnly && !hiddenNow) return false;
        if (!q) return true;
        return (
          dev.alias.toLowerCase().includes(q) ||
          dev.name.toLowerCase().includes(q) ||
          dev.type.toLowerCase().includes(q) ||
          dev.rooms.some((r) => r.toLowerCase().includes(q))
        );
      });
  }, [
    deviceIds,
    visibleDeviceIds,
    settings.showSystemDevices,
    deviceFilter,
    showHiddenOnly,
    hiddenRoomSet,
    hiddenDeviceSet,
  ]);

  // Manually configured hidden device names not currently present in cache
  const uncachedHiddenDevices = useMemo(() => {
    const devicesMap = useDeviceStore.getState().devices;
    const knownLower = new Set(
      Object.keys(devicesMap).map((k) => k.toLowerCase())
    );
    return settings.hiddenDevices.filter(
      (name) => !knownLower.has(name.toLowerCase())
    );
  }, [deviceIds, settings.hiddenDevices]);

  const handleAddCustomRoom = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = customRoomInput.trim();
    if (!trimmed) return;
    if (!isRoomHidden(trimmed, hiddenRoomSet)) {
      settings.toggleHiddenRoom(trimmed);
    }
    setCustomRoomInput('');
  };

  const handleAddCustomDevice = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = customDeviceInput.trim();
    if (!trimmed) return;
    if (!hiddenDeviceSet.has(trimmed.toLowerCase())) {
      settings.toggleHiddenDevice(trimmed);
    }
    setCustomDeviceInput('');
  };

  const handleResetVisibility = () => {
    void loadRuntimeConfig().then((cfg) => {
      settings.resetVisibilityDefaults(cfg);
    });
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    const clampedMinutes = Math.max(1, Math.min(1440, Number(cacheTtlMinutes) || 60));
    const cleanWsPath = mqttWsPath.trim() || '/ws';
    const cleanTopicPrefix =
      mqttTopicPrefix.trim().replace(/^\/+|\/+$/g, '') || 'fhem';
    const cleanUsername = mqttUsername.trim();

    settings.updateSettings({
      fhemBaseUrl: fhemBaseUrl.trim() || '/fhem',
      mqttWsPath: cleanWsPath,
      mqttTopicPrefix: cleanTopicPrefix,
      mqttStateSetStyle,
      cacheTtlMs: clampedMinutes * 60000,
      mqttUsername: cleanUsername,
      mqttPassword,
    });

    if (dataSourceMode === 'live') {
      const authState = useAuthStore.getState();
      mqttService.connect({
        wsPathOrUrl: cleanWsPath,
        topicPrefix: cleanTopicPrefix,
        stateSetStyle: mqttStateSetStyle,
        username: cleanUsername,
        password: mqttPassword,
        role: authState.session?.role ?? 'Admin',
        authMode: authState.authMode,
        force: true,
      });
    }

    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2500);
  };

  const handleReset = () => {
    void loadRuntimeConfig().then((cfg) => {
      settings.resetConnectionDefaults(cfg);
      setFhemBaseUrl(cfg.fhemBaseUrl);
      setMqttWsPath(cfg.mqttWsPath);
      setMqttTopicPrefix(cfg.mqttTopicPrefix);
      setMqttStateSetStyle(cfg.mqttStateSetStyle);
      setCacheTtlMinutes(Math.round(cfg.cacheTtlMs / 60000));
      setMqttUsername(cfg.mqttUsername);
      setMqttPassword('');
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">System &amp; Settings</h1>
          <p className="page-subtitle">
            Hybrid FHEMWEB discovery, Mosquitto WebSocket connection, localStorage cache TTL &amp; diagnostics
          </p>
        </div>
      </div>

      <div className="settings-grid">
        {/* Connection Configuration */}
        <section className="panel">
          <div className="panel-header">
            <h2 className="panel-title">
              <Radio size={16} color="var(--accent-sky)" />
              FHEM &amp; Mosquitto Connection
            </h2>
            <span className={`pill ${mqttStatus === 'connected' ? 'pill-good' : 'pill-warn'}`}>
              {mqttStatus}
            </span>
          </div>

          <form onSubmit={handleSave}>
            <div className="field-group">
              <label className="field-label" htmlFor="fhem-url">
                FHEMWEB Discovery Endpoint (proxied via NGINX)
              </label>
              <input
                id="fhem-url"
                className="field-input mono"
                value={fhemBaseUrl}
                onChange={(e) => setFhemBaseUrl(e.target.value)}
                placeholder="/fhem"
              />
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="mqtt-ws">
                Mosquitto WebSocket Path or URL (resolved:{' '}
                <span className="mono">{resolveMqttWebSocketUrl(mqttWsPath)}</span>)
              </label>
              <input
                id="mqtt-ws"
                className="field-input mono"
                value={mqttWsPath}
                onChange={(e) => setMqttWsPath(e.target.value)}
                placeholder="/ws"
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div className="field-group">
                <label className="field-label" htmlFor="mqtt-prefix">
                  MQTT Topic Prefix
                </label>
                <input
                  id="mqtt-prefix"
                  className="field-input mono"
                  value={mqttTopicPrefix}
                  onChange={(e) => setMqttTopicPrefix(e.target.value)}
                  placeholder="fhem"
                />
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="set-style">
                  State Command Topic
                </label>
                <select
                  id="set-style"
                  className="field-select mono"
                  value={mqttStateSetStyle}
                  onChange={(e) =>
                    setMqttStateSetStyle(e.target.value as MqttStateSetStyle)
                  }
                >
                  <option value="bare">&lt;prefix&gt;/&lt;dev&gt;/set</option>
                  <option value="state">&lt;prefix&gt;/&lt;dev&gt;/set/state</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div className="field-group">
                <label className="field-label" htmlFor="mqtt-user">
                  MQTT Username
                </label>
                <input
                  id="mqtt-user"
                  className="field-input"
                  autoComplete="off"
                  value={mqttUsername}
                  onChange={(e) => setMqttUsername(e.target.value)}
                  placeholder="homepulse"
                />
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="mqtt-pass">
                  MQTT Password (session only)
                </label>
                <input
                  id="mqtt-pass"
                  type="password"
                  className="field-input"
                  autoComplete="new-password"
                  value={mqttPassword}
                  onChange={(e) => setMqttPassword(e.target.value)}
                  placeholder="Stored in session only"
                />
              </div>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="cache-ttl">
                Metadata Cache TTL (minutes)
              </label>
              <input
                id="cache-ttl"
                type="number"
                min={1}
                max={1440}
                className="field-input tabular"
                value={cacheTtlMinutes}
                onChange={(e) => setCacheTtlMinutes(Number(e.target.value))}
              />
            </div>

            {mqttError && (
              <div style={{ fontSize: 12.5, color: 'var(--accent-rose)', marginBottom: 10 }}>
                MQTT error: {mqttError}
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
              <button type="submit" className="btn btn-primary">
                <Save size={14} />
                {savedNotice ? 'Saved & Reconnected' : 'Save & Apply'}
              </button>
              <button type="button" className="btn" onClick={handleReset}>
                <RotateCcw size={14} />
                Reset Defaults
              </button>
            </div>
          </form>
        </section>

        {/* Cache & Data Source */}
        <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="panel-header" style={{ marginBottom: 0 }}>
            <h2 className="panel-title">
              <Database size={16} color="var(--accent-emerald)" />
              localStorage Cache &amp; Source
            </h2>
            <span className={`pill ${dataSourceMode === 'demo' ? 'pill-accent' : 'pill-good'}`}>
              {dataSourceMode === 'demo' ? 'Demo Simulation' : 'Live FHEM'}
            </span>
          </div>

          <table className="kv-table">
            <tbody>
              <tr>
                <th>Cached devices</th>
                <td className="tabular">
                  {visibleDeviceIds.length} visible ({deviceIds.length} total incl. system)
                </td>
              </tr>
              <tr>
                <th>Last jsonlist2 sync</th>
                <td className="tabular">
                  {lastSyncedAt
                    ? `${new Date(lastSyncedAt).toLocaleTimeString()} (${formatRelativeAge(lastSyncedAt, now)})`
                    : 'Never'}
                </td>
              </tr>
              <tr>
                <th>Cache TTL status</th>
                <td className="tabular">
                  {formatTtlRemaining(lastSyncedAt, settings.cacheTtlMs, now)}
                </td>
              </tr>
              <tr>
                <th>Show system devices</th>
                <td>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={settings.showSystemDevices}
                      onChange={(e) =>
                        settings.updateSettings({ showSystemDevices: e.target.checked })
                      }
                    />
                    Include FHEM infrastructure (MQTT2_CLIENT, Global, etc.)
                  </label>
                </td>
              </tr>
              <tr>
                <th>Roller blind 100% scale</th>
                <td>
                  <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <select
                      className="field-select"
                      style={{ height: 30, fontSize: 12, maxWidth: 230 }}
                      value={settings.blindScaleDefault}
                      onChange={(e) =>
                        settings.setBlindScaleDefault(
                          e.target.value as BlindScaleMode
                        )
                      }
                    >
                      <option value="auto">Auto-detect from FHEM</option>
                      <option value="100_open">100% = Open (0% = Closed)</option>
                      <option value="100_closed">100% = Closed (0% = Open)</option>
                    </select>
                    {Object.keys(settings.blindScaleOverrides).length > 0 && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={settings.clearBlindScaleOverrides}
                        title="Reset all per-blind scale overrides back to the default above"
                      >
                        Reset {Object.keys(settings.blindScaleOverrides).length} override
                        {Object.keys(settings.blindScaleOverrides).length === 1 ? '' : 's'}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
              <tr>
                <th>Thermostat display mode</th>
                <td>
                  <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <select
                      className="field-select"
                      aria-label="Default thermostat display mode"
                      style={{ height: 30, fontSize: 12, maxWidth: 230 }}
                      value={settings.thermostatModeDefault}
                      onChange={(e) =>
                        settings.setThermostatModeDefault(
                          e.target.value as ThermostatDisplayMode
                        )
                      }
                    >
                      <option value="dial">Circular Dial (Default)</option>
                      <option value="slider">Classic Linear Slider</option>
                    </select>
                    {Object.keys(settings.thermostatModeOverrides).length > 0 && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={settings.clearThermostatModeOverrides}
                        title="Reset all per-thermostat display mode overrides back to the global default"
                      >
                        Reset {Object.keys(settings.thermostatModeOverrides).length} override
                        {Object.keys(settings.thermostatModeOverrides).length === 1 ? '' : 's'}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
              <tr>
                <th>Button display mode</th>
                <td>
                  <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <select
                      className="field-select"
                      aria-label="Default button display mode"
                      style={{ height: 30, fontSize: 12, maxWidth: 230 }}
                      value={settings.buttonModeDefault}
                      onChange={(e) =>
                        settings.setButtonModeDefault(
                          e.target.value as ButtonDisplayMode
                        )
                      }
                    >
                      <option value="actions">On / Off &amp; Action Buttons</option>
                      <option value="toggle">Single Toggle Button</option>
                      <option value="press">Simple Press Button</option>
                    </select>
                    {Object.keys(settings.buttonModeOverrides).length > 0 && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={settings.clearButtonModeOverrides}
                        title="Reset all per-button display mode overrides back to the global default"
                      >
                        Reset {Object.keys(settings.buttonModeOverrides).length} override
                        {Object.keys(settings.buttonModeOverrides).length === 1 ? '' : 's'}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
              {Object.keys(settings.widgetTypeOverrides).length > 0 && (
                <tr>
                  <th>Custom widget types</th>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <span className="tabular">
                        {Object.keys(settings.widgetTypeOverrides).length} device
                        {Object.keys(settings.widgetTypeOverrides).length === 1 ? '' : 's'} overridden via Inspect
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={settings.clearWidgetTypeOverrides}
                      >
                        <RotateCcw size={12} />
                        Reset All
                      </button>
                    </div>
                  </td>
                </tr>
              )}
              {Object.keys(settings.sensorKindOverrides).length > 0 && (
                <tr>
                  <th>Custom sensor types</th>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <span className="tabular">
                        {Object.keys(settings.sensorKindOverrides).length} sensor
                        {Object.keys(settings.sensorKindOverrides).length === 1 ? '' : 's'} overridden via Inspect
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={settings.clearSensorKindOverrides}
                      >
                        <RotateCcw size={12} />
                        Reset All
                      </button>
                    </div>
                  </td>
                </tr>
              )}
              {Object.keys(settings.sensorEnergyReadingOverrides).length > 0 && (
                <tr>
                  <th>Custom energy readings</th>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <span className="tabular">
                        {Object.keys(settings.sensorEnergyReadingOverrides).length} sensor
                        {Object.keys(settings.sensorEnergyReadingOverrides).length === 1 ? '' : 's'} using custom energy reading
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={settings.clearSensorEnergyReadingOverrides}
                      >
                        <RotateCcw size={12} />
                        Reset All
                      </button>
                    </div>
                  </td>
                </tr>
              )}
              {Object.keys(settings.aliasOverrides).length > 0 && (
                <tr>
                  <th>Custom device aliases</th>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <span className="tabular">
                        {Object.keys(settings.aliasOverrides).length} alias
                        {Object.keys(settings.aliasOverrides).length === 1 ? '' : 'es'} overridden via Inspect
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={settings.clearAliasOverrides}
                      >
                        <RotateCcw size={12} />
                        Reset All
                      </button>
                    </div>
                  </td>
                </tr>
              )}
              {Object.keys(settings.roomOverrides).length > 0 && (
                <tr>
                  <th>Custom room assignments</th>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <span className="tabular">
                        {Object.keys(settings.roomOverrides).length} device
                        {Object.keys(settings.roomOverrides).length === 1 ? '' : 's'} reassigned via Inspect
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={settings.clearRoomOverrides}
                      >
                        <RotateCcw size={12} />
                        Reset All
                      </button>
                    </div>
                  </td>
                </tr>
              )}
              {settings.climateAlertIgnoredDevices.length > 0 && (
                <tr>
                  <th>Ignored climate alerts</th>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <span className="tabular">
                        {settings.climateAlertIgnoredDevices.length} sensor
                        {settings.climateAlertIgnoredDevices.length === 1 ? '' : 's'} excluded from indoor temperature/humidity alerts
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={settings.clearClimateAlertIgnoredDevices}
                      >
                        <RotateCcw size={12} />
                        Reset All
                      </button>
                    </div>
                  </td>
                </tr>
              )}
              <tr>
                <th>DbLog History &amp; Plots</th>
                <td>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      {discoveredDbLogs.length > 0 ? (
                        <select
                          className="field-select mono"
                          aria-label="Default 93_DbLog device"
                          style={{ height: 30, fontSize: 12, maxWidth: 260 }}
                          value={settings.dbLogDevice}
                          onChange={(e) => {
                            settings.setDbLogDevice(e.target.value);
                            setCustomDbLogInput(e.target.value);
                          }}
                        >
                          <option value="">
                            Auto ({discoveredDbLogs[0].name}
                            {discoveredDbLogs[0].dbType
                              ? ` · ${discoveredDbLogs[0].dbType}`
                              : ''}
                            )
                          </option>
                          {discoveredDbLogs.map((db) => (
                            <option key={db.name} value={db.name}>
                              {db.name}
                              {db.dbType ? ` (${db.dbType})` : ''} · {db.state}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <input
                            type="text"
                            className="field-input mono"
                            aria-label="FHEM 93_DbLog device name"
                            style={{ height: 30, fontSize: 12, width: 190 }}
                            placeholder="Auto-detect (e.g. myDbLog)"
                            value={customDbLogInput}
                            onChange={(e) => setCustomDbLogInput(e.target.value)}
                          />
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => settings.setDbLogDevice(customDbLogInput)}
                          >
                            Apply
                          </button>
                        </div>
                      )}
                      {settings.dbLogDevice && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            settings.setDbLogDevice('');
                            setCustomDbLogInput('');
                          }}
                          title="Reset to automatic 93_DbLog discovery"
                        >
                          <RotateCcw size={12} />
                          Auto
                        </button>
                      )}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <span className="tabular" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        {settings.plotWidgets.length === 0
                          ? 'No saved plot widgets'
                          : `${settings.plotWidgets.length} saved plot widget${
                              settings.plotWidgets.length === 1 ? '' : 's'
                            } (synced via MQTT)`}
                      </span>
                      {settings.plotWidgets.length > 0 && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={settings.clearPlotWidgets}
                        >
                          <Trash2 size={12} />
                          Clear Plots
                        </button>
                      )}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      Queries PostgreSQL/SQL history via FHEM{' '}
                      <code className="mono">get &lt;DbLog&gt; - - &lt;from&gt; &lt;to&gt; &lt;dev&gt;:&lt;reading&gt;</code>.
                      Index <code className="mono">history (device, reading, timestamp)</code> for sub-50ms plots.
                    </div>
                  </div>
                </td>
              </tr>
              <tr>
                <th>Home Dashboard</th>
                <td>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 12.5 }}>
                        <input
                          type="checkbox"
                          checked={settings.dashboardShowResidents}
                          onChange={(e) =>
                            settings.setDashboardSectionVisibility({
                              dashboardShowResidents: e.target.checked,
                            })
                          }
                        />
                        Residents &amp; Roommates
                      </label>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 12.5 }}>
                        <input
                          type="checkbox"
                          checked={settings.dashboardShowWeatherOutdoor}
                          onChange={(e) =>
                            settings.setDashboardSectionVisibility({
                              dashboardShowWeatherOutdoor: e.target.checked,
                            })
                          }
                        />
                        Weather &amp; Outdoor
                      </label>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 12.5 }}>
                        <input
                          type="checkbox"
                          checked={settings.dashboardShowActive}
                          onChange={(e) =>
                            settings.setDashboardSectionVisibility({
                              dashboardShowActive: e.target.checked,
                            })
                          }
                        />
                        Active Lights
                      </label>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <span className="tabular" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        {settings.dashboardDevices.length === 0
                          ? 'No explicitly pinned devices'
                          : `${settings.dashboardDevices.length} device${
                              settings.dashboardDevices.length === 1 ? '' : 's'
                            } explicitly pinned`}
                      </span>
                      {(settings.dashboardDevices.length > 0 ||
                        !settings.dashboardShowResidents ||
                        !settings.dashboardShowWeatherOutdoor ||
                        !settings.dashboardShowActive) && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={settings.resetDashboardDefaults}
                        >
                          <RotateCcw size={12} />
                          Reset Dashboard
                        </button>
                      )}
                    </div>
                  </div>
                </td>
              </tr>
              <tr>
                <th>Indoor Climate widget</th>
                <td>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <select
                        className="field-select"
                        aria-label="Indoor Climate temperature source"
                        style={{ height: 30, fontSize: 12, maxWidth: 290 }}
                        value={settings.indoorClimateTempSource}
                        onChange={(e) =>
                          settings.setIndoorClimateTempSource(
                            e.target.value as IndoorClimateTempSource
                          )
                        }
                      >
                        <option value="thermostats_only">
                          Thermostats only (Default)
                        </option>
                        <option value="all_indoor_sensors">
                          All indoor sensors (Thermostats &amp; Sensors)
                        </option>
                      </select>
                      {settings.indoorClimateTempSource !== 'thermostats_only' && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() =>
                            settings.setIndoorClimateTempSource('thermostats_only')
                          }
                          title="Reset Indoor Climate widget temperature source back to Thermostats only"
                        >
                          <RotateCcw size={12} />
                          Default
                        </button>
                      )}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      Controls which temperature readings are averaged in the{' '}
                      <strong>Indoor Climate</strong> overview widget on Home Dashboard
                      for all users (synced via MQTT).
                    </div>
                  </div>
                </td>
              </tr>
              <tr>
                <th>Shared Config Sync</th>
                <td>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <span
                        className={`pill ${
                          settings.sharedConfigSyncStatus === 'synced'
                            ? 'pill-good'
                            : settings.sharedConfigSyncStatus === 'syncing'
                              ? 'pill-accent'
                              : settings.sharedConfigSyncStatus === 'pending'
                                ? 'pill-warn'
                                : settings.sharedConfigSyncStatus === 'error'
                                  ? 'pill-critical'
                                  : ''
                        }`}
                        style={{ padding: '2px 8px', fontSize: 11 }}
                      >
                        {settings.sharedConfigSyncStatus === 'synced'
                          ? 'Synced'
                          : settings.sharedConfigSyncStatus === 'syncing'
                            ? 'Syncing…'
                            : settings.sharedConfigSyncStatus === 'pending'
                              ? 'Pending push'
                              : settings.sharedConfigSyncStatus === 'error'
                                ? 'Sync error'
                                : 'Local only'}
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={dataSourceMode !== 'live' || mqttStatus !== 'connected'}
                        onClick={() => mqttService.publishSharedConfig({ force: true })}
                        title="Publish current widget types, sensor types, blind scales, button modes, dashboard pins, and hidden rooms/devices to Mosquitto for all sessions"
                      >
                        <RefreshCw
                          size={12}
                          className={
                            settings.sharedConfigSyncStatus === 'syncing' ? 'spin' : ''
                          }
                        />
                        Push Now
                      </button>
                      {settings.sharedConfigLastSyncedAt && (
                        <span className="tabular" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                          {formatRelativeAge(settings.sharedConfigLastSyncedAt, now)}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      Retained on Mosquitto:{' '}
                      <code className="mono">
                        {buildSharedConfigTopic(settings.mqttTopicPrefix)}
                      </code>
                    </div>
                    {settings.sharedConfigSyncError && (
                      <div style={{ fontSize: 11.5, color: 'var(--accent-rose)' }}>
                        {settings.sharedConfigSyncError}
                      </div>
                    )}
                  </div>
                </td>
              </tr>
              <tr>
                <th>Login Screen Demo Mode</th>
                <td>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <label
                        htmlFor="settings-login-demo-mode"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
                      >
                        <input
                          id="settings-login-demo-mode"
                          type="checkbox"
                          checked={settings.loginDemoModeEnabled}
                          onChange={(e) =>
                            settings.setLoginDemoModeEnabled(e.target.checked)
                          }
                        />
                        Show &ldquo;Interactive Demo Mode (No FHEM Required)&rdquo; on the login screen
                      </label>
                      <span
                        className={`pill ${settings.loginDemoModeEnabled ? 'pill-good' : 'pill-warn'}`}
                        style={{ padding: '2px 8px', fontSize: 11 }}
                      >
                        {settings.loginDemoModeEnabled ? 'Active' : 'Disabled'}
                      </span>
                      {settings.hasDemoModeOverride && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            void loadContainerBaseConfig().then((cfg) =>
                              settings.resetLoginDemoModeDefault(cfg)
                            );
                          }}
                          title="Reset login screen demo mode setting back to the container default"
                        >
                          <RotateCcw size={12} />
                          Reset Default
                        </button>
                      )}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      Applies globally across all browsers—including new or incognito visitors before first sign-in—via MQTT shared config and{' '}
                      <code className="mono">/api/public-config</code> (container default:{' '}
                      <code className="mono">HOMEPULSE_DEMO_MODE_ENABLED</code>).
                    </div>
                  </div>
                </td>
              </tr>
              <tr>
                <th>Session Inactivity Timeout</th>
                <td>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <select
                        id="settings-session-timeout"
                        className="field-select"
                        aria-label="Sliding session inactivity timeout"
                        style={{ height: 30, fontSize: 12, maxWidth: 250 }}
                        value={settings.sessionTimeoutHours}
                        onChange={(e) =>
                          settings.setSessionTimeoutHours(Number(e.target.value))
                        }
                      >
                        {![1, 12, 24, 72, 168, 336, 720].includes(
                          settings.sessionTimeoutHours
                        ) && (
                          <option value={settings.sessionTimeoutHours}>
                            {settings.sessionTimeoutHours} hours (custom)
                          </option>
                        )}
                        <option value={1}>1 hour</option>
                        <option value={12}>12 hours</option>
                        <option value={24}>24 hours (1 day)</option>
                        <option value={72}>3 days (72 hours)</option>
                        <option value={168}>7 days (168 hours · Default)</option>
                        <option value={336}>14 days (336 hours)</option>
                        <option value={720}>30 days (720 hours)</option>
                      </select>
                      {settings.hasSessionTimeoutOverride && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            void loadContainerBaseConfig().then((cfg) =>
                              settings.resetSessionTimeoutDefault(cfg)
                            );
                          }}
                          title="Reset session inactivity timeout back to container default"
                        >
                          <RotateCcw size={12} />
                          Reset Default
                        </button>
                      )}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      Sliding inactivity window: sessions stay active as long as accessed within this timeframe, and every access or interaction resets the timer. Synced via MQTT shared config (container default:{' '}
                      <code className="mono">HOMEPULSE_SESSION_TIMEOUT_HOURS</code>).
                    </div>
                  </div>
                </td>
              </tr>
              <tr>
                <th>Two-Factor Auth (2FA)</th>
                <td>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <label
                        htmlFor="settings-totp-required"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
                      >
                        <input
                          id="settings-totp-required"
                          type="checkbox"
                          disabled={authMode === 'oidc'}
                          checked={settings.totpRequiredGlobally}
                          onChange={(e) =>
                            settings.setTotpRequiredGlobally(e.target.checked)
                          }
                        />
                        Enforce 2FA (TOTP) globally for all users
                      </label>
                      <span
                        className={`pill ${settings.totpRequiredGlobally ? 'pill-accent' : ''}`}
                        style={{ padding: '2px 8px', fontSize: 11 }}
                      >
                        {settings.totpRequiredGlobally
                          ? 'Enforced Globally'
                          : 'Optional (User Choice)'}
                      </span>
                      {settings.hasTotpRequiredOverride && authMode !== 'oidc' && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            void loadContainerBaseConfig().then((cfg) =>
                              settings.resetTotpRequiredDefault(cfg)
                            );
                          }}
                          title="Reset global 2FA policy back to the container default"
                        >
                          <RotateCcw size={12} />
                          Reset Default
                        </button>
                      )}
                    </div>
                    {settings.totpRequiredGlobally &&
                      authMode !== 'oidc' &&
                      !session?.profile.totpEnabled && (
                        <div style={{ fontSize: 11.5, color: 'var(--accent-amber)' }}>
                          Your Admin account does not have 2FA enabled yet. Set it up via the top-right Account Menu → Two-Factor Auth (2FA), or you will be prompted on your next sign-in.
                        </div>
                      )}
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      {authMode === 'oidc' ? (
                        <>
                          In OIDC / Keycloak mode, 2FA enforcement is configured directly in your Identity Provider.
                        </>
                      ) : (
                        <>
                          When enforced globally, users without 2FA must configure a TOTP authenticator app upon their first sign-in following activation. Synced globally via MQTT shared config and{' '}
                          <code className="mono">/api/public-config</code> (container default:{' '}
                          <code className="mono">HOMEPULSE_TOTP_REQUIRED</code>).
                        </>
                      )}
                    </div>
                  </div>
                </td>
              </tr>
              <tr>
                <th>Tablet Kiosk Mode</th>
                <td>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={settings.kioskKeepAwake}
                        onChange={(e) =>
                          settings.updateSettings({ kioskKeepAwake: e.target.checked })
                        }
                      />
                      Keep screen awake via native Wake Lock API
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={onEnterKiosk}
                      >
                        <Maximize2 size={12} />
                        Enter Kiosk Mode
                      </button>
                      <span className={`pill ${fullscreenSupported || isStandalone ? 'pill-good' : ''}`} style={{ padding: '2px 7px', fontSize: 11 }}>
                        {isStandalone
                          ? 'Standalone App'
                          : fullscreenSupported
                            ? 'Fullscreen API'
                            : 'Add to Home Screen'}
                      </span>
                      <span className={`pill ${wakeLockSupported ? 'pill-good' : ''}`} style={{ padding: '2px 7px', fontSize: 11 }}>
                        Wake Lock: {wakeLockSupported ? 'Supported' : 'Unavailable'}
                      </span>
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      Direct tablet URL: <code className="mono">/?kiosk=1</code> (optional:{' '}
                      <code className="mono">&amp;room=Wohnzimmer</code>) or install via &ldquo;Add to Home Screen&rdquo;.
                    </div>
                  </div>
                </td>
              </tr>
              <tr>
                <th>App Installation (PWA)</th>
                <td>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                      {canInstallApp && !isStandalone && (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={onInstallApp}
                        >
                          <Download size={12} />
                          Install HomePulse
                        </button>
                      )}
                      <span
                        className={`pill ${
                          isStandalone || canInstallApp
                            ? 'pill-good'
                            : !isSecureContext
                              ? 'pill-warn'
                              : ''
                        }`}
                        style={{ padding: '2px 7px', fontSize: 11 }}
                      >
                        {isStandalone
                          ? 'Installed (Standalone)'
                          : canInstallApp
                            ? 'Ready to Install'
                            : !isSecureContext
                              ? 'HTTPS Required for Chrome Install'
                              : 'Install via Browser Menu'}
                      </span>
                    </div>
                    {!isSecureContext && !isStandalone && (
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        Chrome requires <code className="mono">https://</code> (or{' '}
                        <code className="mono">localhost</code>) to install web apps. For plain HTTP on a LAN IP, either put HomePulse behind an HTTPS reverse proxy or add this origin to{' '}
                        <code className="mono">
                          chrome://flags/#unsafely-treat-insecure-origin-as-secure
                        </code>
                        .
                      </div>
                    )}
                  </div>
                </td>
              </tr>
            </tbody>
          </table>

          {syncError && (
            <div style={{ fontSize: 12.5, color: 'var(--accent-rose)' }}>
              Last discovery error: {syncError}
            </div>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={onManualSync}
              disabled={syncStatus === 'syncing'}
            >
              <RefreshCw size={14} className={syncStatus === 'syncing' ? 'spin' : ''} />
              Sync jsonlist2 Now
            </button>

            {dataSourceMode === 'live' ? (
              <button type="button" className="btn" onClick={onLoadDemo}>
                <Play size={14} />
                Load Demo Home
              </button>
            ) : (
              <button type="button" className="btn" onClick={onSwitchToLive}>
                <Radio size={14} />
                Switch to Live FHEM
              </button>
            )}

            <button type="button" className="btn" onClick={clearCache}>
              <Trash2 size={14} />
              Clear Cache
            </button>
          </div>

          <div style={{ marginTop: 4 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6, color: 'var(--text-secondary)' }}>
              Recommended FHEM Bridge Config (<span className="mono">config/fhem/mqtt-bridge.cfg</span>)
            </div>
            <pre className="code-block">{FHEM_BRIDGE_SNIPPET}</pre>
          </div>
        </section>
      </div>

      {/* Visibility: Hidden Rooms & Individual Devices */}
      <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="panel-header" style={{ marginBottom: 0 }}>
          <h2 className="panel-title">
            <EyeOff size={16} color="var(--accent-amber)" />
            Hidden Rooms &amp; Devices
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span
              className={`pill ${
                settings.hiddenRooms.length + settings.hiddenDevices.length > 0
                  ? 'pill-warn'
                  : 'pill-good'
              } tabular`}
            >
              {settings.hiddenRooms.length} rooms · {settings.hiddenDevices.length} devices hidden
            </span>
            {(settings.hiddenRooms.length > 0 || settings.hiddenDevices.length > 0) && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={settings.clearHiddenItems}
              >
                <Eye size={13} />
                Show All
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleResetVisibility}
              title="Reset hidden rooms and devices to container defaults"
            >
              <RotateCcw size={13} />
              Reset Defaults
            </button>
          </div>
        </div>

        <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)' }}>
          Hide entire FHEM rooms or individual devices from Home Overview, Sidebar, Categories, Search, and Exceptions.
          Server-wide defaults can also be configured via{' '}
          <code className="mono">HOMEPULSE_HIDDEN_ROOMS</code> and{' '}
          <code className="mono">HOMEPULSE_HIDDEN_DEVICES</code>.
        </p>

        {/* Rooms Visibility */}
        <div className="vis-section">
          <div className="vis-section-head">
            <span className="vis-section-title">Rooms ({allManagedRooms.length})</span>
            <form className="vis-inline-form" onSubmit={handleAddCustomRoom}>
              <input
                type="text"
                className="field-input vis-inline-input"
                placeholder="Hide room by name…"
                value={customRoomInput}
                onChange={(e) => setCustomRoomInput(e.target.value)}
              />
              <button type="submit" className="btn btn-sm" disabled={!customRoomInput.trim()}>
                <Plus size={13} />
                Hide
              </button>
            </form>
          </div>

          {allManagedRooms.length === 0 ? (
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
              No rooms discovered yet. Sync FHEM or enter a room name above.
            </div>
          ) : (
            <div className="vis-chip-grid">
              {allManagedRooms.map((room) => {
                const hidden = isRoomHidden(room, hiddenRoomSet);
                const count = roomIndex[room]?.length;
                return (
                  <button
                    key={room}
                    type="button"
                    className={`vis-room-chip ${hidden ? 'is-hidden' : ''}`}
                    onClick={() => settings.toggleHiddenRoom(room)}
                    title={hidden ? `Show room "${room}"` : `Hide room "${room}"`}
                  >
                    {hidden ? <EyeOff size={13} /> : <Eye size={13} />}
                    <span className="vis-room-name">{room}</span>
                    {count !== undefined ? (
                      <span className="vis-room-count tabular">{count}</span>
                    ) : (
                      <span className="vis-room-count">rule</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Individual Devices Visibility */}
        <div className="vis-section">
          <div className="vis-section-head">
            <span className="vis-section-title">
              Individual Devices ({filteredDevices.length})
            </span>
            <div className="vis-device-controls">
              <div className="vis-search-wrap">
                <Search size={13} className="vis-search-icon" />
                <input
                  type="text"
                  className="field-input vis-search-input"
                  placeholder="Filter devices…"
                  value={deviceFilter}
                  onChange={(e) => setDeviceFilter(e.target.value)}
                />
              </div>
              <button
                type="button"
                className={`btn btn-sm ${showHiddenOnly ? 'btn-primary' : ''}`}
                onClick={() => setShowHiddenOnly((v) => !v)}
              >
                <EyeOff size={12} />
                Hidden only
              </button>
              <form className="vis-inline-form" onSubmit={handleAddCustomDevice}>
                <input
                  type="text"
                  className="field-input vis-inline-input mono"
                  placeholder="Hide FHEM name…"
                  value={customDeviceInput}
                  onChange={(e) => setCustomDeviceInput(e.target.value)}
                />
                <button type="submit" className="btn btn-sm" disabled={!customDeviceInput.trim()}>
                  <Plus size={13} />
                  Hide
                </button>
              </form>
            </div>
          </div>

          {uncachedHiddenDevices.length > 0 && (
            <div className="vis-chip-grid" style={{ marginBottom: 4 }}>
              {uncachedHiddenDevices.map((name) => (
                <button
                  key={name}
                  type="button"
                  className="vis-room-chip is-hidden mono"
                  onClick={() => settings.toggleHiddenDevice(name)}
                  title={`Remove hidden rule for ${name}`}
                >
                  <EyeOff size={12} />
                  <span>{name}</span>
                  <span className="vis-room-count">rule</span>
                </button>
              ))}
            </div>
          )}

          {filteredDevices.length === 0 ? (
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
              {showHiddenOnly
                ? 'No discovered devices match the current hidden filter.'
                : 'No devices match your filter.'}
            </div>
          ) : (
            <div className="vis-device-list">
              {filteredDevices.map((dev) => {
                const directlyHidden = hiddenDeviceSet.has(
                  dev.name.trim().toLowerCase()
                );
                const hiddenByRoom =
                  !directlyHidden &&
                  isDeviceHidden(dev, hiddenRoomSet, hiddenDeviceSet);

                return (
                  <div
                    key={dev.name}
                    className={`vis-device-row ${
                      directlyHidden || hiddenByRoom ? 'is-hidden' : ''
                    }`}
                  >
                    <div className="vis-device-info">
                      <span className="vis-device-alias">{dev.alias}</span>
                      <span className="vis-device-meta">
                        <span className="mono">{dev.name}</span>
                        {dev.rooms.length > 0 && ` · ${dev.rooms.join(', ')}`}
                        {` · ${dev.widgetType}`}
                      </span>
                    </div>

                    <div className="vis-device-actions">
                      {hiddenByRoom && (
                        <span
                          className="pill pill-warn"
                          style={{ padding: '2px 7px', fontSize: 11 }}
                        >
                          Hidden via room
                        </span>
                      )}
                      <button
                        type="button"
                        className={`btn btn-sm ${directlyHidden ? 'btn-primary' : ''}`}
                        onClick={() => settings.toggleHiddenDevice(dev.name)}
                      >
                        {directlyHidden ? <Eye size={12} /> : <EyeOff size={12} />}
                        {directlyHidden ? 'Show' : 'Hide'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Live MQTT Message Monitor */}
      <section className="panel">
        <div className="panel-header">
          <h2 className="panel-title">Live MQTT Stream ({mqttLogs.length})</h2>
          {mqttLogs.length > 0 && (
            <button type="button" className="btn btn-sm" onClick={clearMqttLogs}>
              Clear Log
            </button>
          )}
        </div>

        {mqttLogs.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
            Waiting for incoming or outgoing MQTT frames on <span className="mono">{settings.mqttTopicPrefix}/#</span>…
          </div>
        ) : (
          <div className="log-list">
            {mqttLogs.map((entry) => (
              <div key={entry.id} className="log-row">
                <span
                  className={`pill ${entry.direction === 'out' ? 'pill-accent' : 'pill-good'}`}
                  style={{ justifyContent: 'center', padding: '1px 6px', fontSize: 10.5 }}
                >
                  {entry.direction === 'out' ? 'PUB' : 'SUB'}
                </span>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  <strong>{entry.topic}</strong> → {entry.payload}
                </span>
                <span className="tabular" style={{ color: 'var(--text-muted)' }}>
                  {new Date(entry.timestamp).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
