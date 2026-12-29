import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  LineChart,
  Pin,
  PinOff,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { canModifyDeviceProperties } from '../../lib/auth/rbac';
import { getNonIndoorClimateReason } from '../../lib/fhem/dashboard';
import {
  inferReadingStyle,
  listPlottableReadingsForDevice,
  PLOT_COLOR_PALETTE,
  suggestPlotSeriesForDevice,
} from '../../lib/fhem/dblog';
import { buildLowerSet, isDeviceHidden } from '../../lib/fhem/visibility';
import {
  ALL_SENSOR_KINDS,
  ALL_WIDGET_TYPES,
  categoryForWidgetOverride,
  DEFAULT_SENSOR_ENERGY_READINGS,
  detectSensorKind,
  findReadingValue,
  getWidgetMqttSubscribeExample,
} from '../../lib/fhem/widgetMapper';
import { buildFhemCommandTopic } from '../../lib/mqtt/topics';
import { useAuthStore } from '../../store/useAuthStore';
import { useDeviceStore } from '../../store/useDeviceStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type {
  ButtonDisplayMode,
  PlotSeriesConfig,
  PlotTimeRangePreset,
  SensorKind,
  ThermostatDisplayMode,
  WidgetType,
} from '../../types/fhem';
import { DbLogPlotWidget } from '../Plots/DbLogPlotWidget';

interface DeviceDetailModalProps {
  deviceName: string | null;
  initialTab?: 'overview' | 'history';
  onClose: () => void;
}

export function DeviceDetailModal({
  deviceName,
  initialTab = 'overview',
  onClose,
}: DeviceDetailModalProps) {
  const sessionRole = useAuthStore((s) => s.session?.role);
  const device = useDeviceStore((s) =>
    deviceName ? s.devices[deviceName] : undefined
  );
  const aliasOverride = useSettingsStore((s) =>
    deviceName ? s.aliasOverrides[deviceName] : undefined
  );
  const setAliasOverride = useSettingsStore((s) => s.setAliasOverride);
  const roomOverride = useSettingsStore((s) =>
    deviceName ? s.roomOverrides[deviceName] : undefined
  );
  const setRoomOverride = useSettingsStore((s) => s.setRoomOverride);
  const topicPrefix = useSettingsStore((s) => s.mqttTopicPrefix);
  const stateSetStyle = useSettingsStore((s) => s.mqttStateSetStyle);
  const hiddenRooms = useSettingsStore((s) => s.hiddenRooms);
  const hiddenDevices = useSettingsStore((s) => s.hiddenDevices);
  const toggleHiddenDevice = useSettingsStore((s) => s.toggleHiddenDevice);
  const dashboardDevices = useSettingsStore((s) => s.dashboardDevices);
  const toggleDashboardDevice = useSettingsStore(
    (s) => s.toggleDashboardDevice
  );
  const climateAlertIgnoredDevices = useSettingsStore(
    (s) => s.climateAlertIgnoredDevices
  );
  const toggleClimateAlertIgnoredDevice = useSettingsStore(
    (s) => s.toggleClimateAlertIgnoredDevice
  );
  const blindScaleOverride = useSettingsStore((s) =>
    deviceName ? s.blindScaleOverrides[deviceName] : undefined
  );
  const setBlindScaleOverride = useSettingsStore(
    (s) => s.setBlindScaleOverride
  );
  const widgetTypeOverride = useSettingsStore((s) =>
    deviceName ? s.widgetTypeOverrides[deviceName] : undefined
  );
  const setWidgetTypeOverride = useSettingsStore(
    (s) => s.setWidgetTypeOverride
  );
  const sensorKindOverride = useSettingsStore((s) =>
    deviceName ? s.sensorKindOverrides[deviceName] : undefined
  );
  const setSensorKindOverride = useSettingsStore(
    (s) => s.setSensorKindOverride
  );
  const sensorEnergyReadingOverride = useSettingsStore((s) =>
    deviceName ? s.sensorEnergyReadingOverrides[deviceName] : undefined
  );
  const setSensorEnergyReadingOverride = useSettingsStore(
    (s) => s.setSensorEnergyReadingOverride
  );
  const buttonModeDefault = useSettingsStore((s) => s.buttonModeDefault);
  const buttonModeOverride = useSettingsStore((s) =>
    deviceName ? s.buttonModeOverrides[deviceName] : undefined
  );
  const setButtonModeOverride = useSettingsStore(
    (s) => s.setButtonModeOverride
  );
  const thermostatModeDefault = useSettingsStore(
    (s) => s.thermostatModeDefault
  );
  const thermostatModeOverride = useSettingsStore((s) =>
    deviceName ? s.thermostatModeOverrides[deviceName] : undefined
  );
  const setThermostatModeOverride = useSettingsStore(
    (s) => s.setThermostatModeOverride
  );
  const sharedConfigSyncStatus = useSettingsStore(
    (s) => s.sharedConfigSyncStatus
  );
  const sharedConfigSyncError = useSettingsStore(
    (s) => s.sharedConfigSyncError
  );
  const savePlotWidget = useSettingsStore((s) => s.savePlotWidget);
  const [copiedSubscribe, setCopiedSubscribe] = useState(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'history'>(initialTab);
  const [selectedReadings, setSelectedReadings] = useState<string[]>([]);
  const [savedPlotNotice, setSavedPlotNotice] = useState(false);
  const [aliasDraft, setAliasDraft] = useState('');
  const [roomsDraft, setRoomsDraft] = useState('');

  const plottableReadings = useMemo(
    () => (device ? listPlottableReadingsForDevice(device) : []),
    [device]
  );

  useEffect(() => {
    setCopiedSubscribe(false);
  }, [deviceName, widgetTypeOverride, stateSetStyle]);

  useEffect(() => {
    if (!deviceName) return;
    setActiveTab(initialTab);
    setSavedPlotNotice(false);
    const dev = useDeviceStore.getState().devices[deviceName];
    const setState = useSettingsStore.getState();
    setAliasDraft(setState.aliasOverrides[deviceName] ?? '');
    setRoomsDraft(
      (setState.roomOverrides[deviceName] ?? dev?.rooms ?? []).join(', ')
    );
    if (dev) {
      const defaults = suggestPlotSeriesForDevice(dev, 3).map((s) => s.reading);
      setSelectedReadings(defaults);
    } else {
      setSelectedReadings([]);
    }
  }, [deviceName, initialTab]);

  useEffect(() => {
    if (!deviceName) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deviceName, onClose]);

  if (!canModifyDeviceProperties(sessionRole) || !deviceName || !device) {
    return null;
  }

  const displayAlias = aliasOverride?.trim() || device.alias;
  const effectiveWidgetType: WidgetType =
    widgetTypeOverride ?? device.widgetType;
  const effectiveCategory =
    widgetTypeOverride || sensorKindOverride
      ? categoryForWidgetOverride(
          effectiveWidgetType,
          device.category,
          sensorKindOverride
        )
      : device.category;
  const autoWidgetLabel =
    ALL_WIDGET_TYPES.find((w) => w.value === device.widgetType)?.label ??
    device.widgetType;
  const detectedSensorKind = detectSensorKind(device);
  const effectiveSensorKind: SensorKind =
    sensorKindOverride ?? detectedSensorKind;
  const autoSensorKindLabel =
    ALL_SENSOR_KINDS.find((k) => k.value === detectedSensorKind)?.label ??
    detectedSensorKind;
  const autoEnergyReadingMatch = findReadingValue(device.readings, [
    ...DEFAULT_SENSOR_ENERGY_READINGS,
  ]);
  const autoEnergyReadingLabel = autoEnergyReadingMatch?.key ?? 'none';
  const sensorReadingOptions = Object.entries(device.readings)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, entry]) => {
      const val = (entry.value || '').trim();
      const preview = val.length > 28 ? `${val.slice(0, 27)}…` : val || '—';
      return { key, preview };
    });
  const hasMissingCustomEnergyReading =
    Boolean(sensorEnergyReadingOverride) &&
    !sensorReadingOptions.some(
      (opt) =>
        opt.key.toLowerCase() ===
        sensorEnergyReadingOverride!.trim().toLowerCase()
    );
  const mqttSubscribeExample = getWidgetMqttSubscribeExample(
    device.name,
    effectiveWidgetType,
    stateSetStyle
  );

  const handleCopySubscribe = () => {
    const text = mqttSubscribeExample.command;
    if (!text) return;

    const markCopied = () => {
      setCopiedSubscribe(true);
      window.setTimeout(() => setCopiedSubscribe(false), 2000);
    };

    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === 'function'
    ) {
      void navigator.clipboard
        .writeText(text)
        .then(markCopied)
        .catch(() => {
          setCopiedSubscribe(false);
        });
      return;
    }

    // Fallback for plain HTTP LAN hosts where navigator.clipboard is restricted
    if (typeof document !== 'undefined') {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        if (document.execCommand('copy')) {
          markCopied();
        }
      } catch {
        setCopiedSubscribe(false);
      } finally {
        document.body.removeChild(textarea);
      }
    }
  };

  const hiddenRoomSet = buildLowerSet(hiddenRooms);
  const hiddenDeviceSet = buildLowerSet(hiddenDevices);
  const isDirectlyHidden = hiddenDeviceSet.has(device.name.trim().toLowerCase());
  const isHiddenViaRoom =
    !isDirectlyHidden && isDeviceHidden(device, hiddenRoomSet, hiddenDeviceSet);
  const isPinnedOnDashboard = dashboardDevices.some(
    (name) => name.trim().toLowerCase() === device.name.trim().toLowerCase()
  );
  const isClimateAlertIgnored = climateAlertIgnoredDevices.some(
    (name) => name.trim().toLowerCase() === device.name.trim().toLowerCase()
  );
  const hasClimateReading =
    findReadingValue(device.readings, [
      'measured-temp',
      'temperature',
      'humidity',
      'relHumidity',
    ]) !== null;
  const autoExcludedClimateReason = getNonIndoorClimateReason(
    device,
    effectiveWidgetType,
    sensorKindOverride
  );
  const showClimateAlertRow =
    isClimateAlertIgnored ||
    (hasClimateReading &&
      (effectiveWidgetType === 'sensor' ||
        effectiveWidgetType === 'thermostat' ||
        autoExcludedClimateReason !== null));
  const autoExcludedClimateLabel =
    autoExcludedClimateReason === 'cooling'
      ? 'Freezer / Cooling Appliance'
      : autoExcludedClimateReason === 'outdoor'
        ? 'Outdoor Sensor'
        : autoExcludedClimateReason === 'weather'
          ? 'Weather Device'
          : autoExcludedClimateReason === 'water'
            ? 'Water / Leak Sensor'
            : autoExcludedClimateReason === 'appliance'
              ? 'Appliance / Non-Room Probe'
              : null;

  const readingEntries = Object.entries(device.readings).sort(([a], [b]) =>
    a.localeCompare(b)
  );
  const setEntries = Object.values(device.possibleSets);

  const devicePlotSeries: PlotSeriesConfig[] = (() => {
    const chosenNames =
      selectedReadings.length > 0
        ? selectedReadings
        : plottableReadings.slice(0, 1).map((r) => r.reading);
    const byName = new Map(plottableReadings.map((r) => [r.reading, r]));
    const primaryUnit = byName.get(chosenNames[0])?.unit ?? '';

    return chosenNames
      .map((readingName, idx) => {
        const opt = byName.get(readingName);
        if (!opt) return null;
        const sameUnit = !opt.unit || !primaryUnit || opt.unit === primaryUnit;
        const baseStyle = inferReadingStyle(opt.reading, opt.currentValue);
        const seriesItem: PlotSeriesConfig = {
          id: `${device.name}:${opt.reading}`,
          device: device.name,
          reading: opt.reading,
          label: opt.reading
            .replace(/^measured-temp$/i, 'Measured')
            .replace(/^desired-temp$/i, 'Target')
            .replace(/^ValvePosition$/i, 'Valve')
            .replace(/^actuator$/i, 'Valve'),
          color: PLOT_COLOR_PALETTE[idx % PLOT_COLOR_PALETTE.length],
          style: opt.isDiscrete
            ? 'step'
            : idx === 0
              ? baseStyle
              : baseStyle === 'step'
                ? 'step'
                : 'line',
          yAxis: idx === 0 || sameUnit ? 'left' : 'right',
          unit: opt.unit || undefined,
        };
        return seriesItem;
      })
      .filter((s): s is PlotSeriesConfig => s !== null);
  })();

  const togglePlotReading = (reading: string) => {
    setSelectedReadings((prev) => {
      if (prev.includes(reading)) {
        if (prev.length <= 1) return prev;
        return prev.filter((r) => r !== reading);
      }
      if (prev.length >= 6) return prev;
      return [...prev, reading];
    });
  };

  const handleSaveDevicePlot = (currentRange: PlotTimeRangePreset) => {
    if (devicePlotSeries.length === 0) return;
    savePlotWidget({
      id: `plot_${device.name}_${Date.now().toString(36)}`,
      title: `${displayAlias} History`,
      range: currentRange,
      series: devicePlotSeries.map((s) => ({
        ...s,
        label: `${displayAlias} · ${s.label || s.reading}`,
      })),
      showOnDashboard: false,
      room: (roomOverride && roomOverride.length > 0 ? roomOverride[0] : device.rooms[0]),
      height: 'normal',
    });
    setSavedPlotNotice(true);
    window.setTimeout(() => setSavedPlotNotice(false), 3500);
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="device-modal-title"
      onClick={onClose}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            <h2
              id="device-modal-title"
              style={{ margin: 0, fontSize: 17, fontWeight: 700 }}
            >
              {displayAlias}
            </h2>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
              <span className="mono">{device.name}</span> · {device.type} · widget:{' '}
              <strong>
                {effectiveWidgetType === 'sensor' && effectiveSensorKind !== 'generic'
                  ? `sensor (${effectiveSensorKind})`
                  : effectiveWidgetType}
              </strong>
              {widgetTypeOverride && ` (auto: ${device.widgetType})`} · trade:{' '}
              <strong>{effectiveCategory}</strong>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            {isHiddenViaRoom && (
              <span className="pill pill-warn" style={{ padding: '3px 8px', fontSize: 11.5 }}>
                Hidden via room
              </span>
            )}
            <button
              type="button"
              className={`btn btn-sm ${isPinnedOnDashboard ? 'btn-primary' : ''}`}
              onClick={() => toggleDashboardDevice(device.name)}
              title={
                isPinnedOnDashboard
                  ? 'Remove this device from Pinned Dashboard Devices'
                  : 'Explicitly pin this device to Home Overview'
              }
            >
              {isPinnedOnDashboard ? <PinOff size={13} /> : <Pin size={13} />}
              {isPinnedOnDashboard ? 'Unpin' : 'Pin to Dashboard'}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => toggleHiddenDevice(device.name)}
              title={isDirectlyHidden ? 'Show device in views again' : 'Hide this device from view'}
            >
              {isDirectlyHidden ? <Eye size={13} /> : <EyeOff size={13} />}
              {isDirectlyHidden ? 'Show Device' : 'Hide Device'}
            </button>
            <button
              type="button"
              className="btn btn-icon"
              onClick={onClose}
              aria-label="Close device inspector"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="modal-tabs" role="tablist" aria-label="Device inspector sections">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'overview'}
            className={`modal-tab-btn ${activeTab === 'overview' ? 'active' : ''}`}
            onClick={() => setActiveTab('overview')}
          >
            <SlidersHorizontal size={13} />
            Overview &amp; Config
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            className={`modal-tab-btn ${activeTab === 'history' ? 'active' : ''}`}
            onClick={() => setActiveTab('history')}
          >
            <LineChart size={13} />
            History Plot (DbLog)
            {plottableReadings.length > 0 && (
              <span className="modal-tab-count tabular">
                {plottableReadings.length}
              </span>
            )}
          </button>
        </div>

        <div className="modal-body">
          {activeTab === 'history' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {savedPlotNotice && (
                <div className="banner banner-demo" style={{ padding: '10px 14px' }}>
                  <div className="banner-left">
                    <Check size={15} color="var(--accent-emerald)" />
                    <span>
                      Saved to <strong>Plots &amp; History</strong>
                      {device.rooms[0] ? ` and room "${device.rooms[0]}"` : ''}.
                    </span>
                  </div>
                </div>
              )}

              {plottableReadings.length > 0 ? (
                <>
                  <div className="plot-reading-picker">
                    <span className="plot-reading-picker-label">
                      Plotted readings ({devicePlotSeries.length}/6):
                    </span>
                    <div className="plot-reading-chips">
                      {plottableReadings.map((opt) => {
                        const activeIdx = selectedReadings.indexOf(opt.reading);
                        const isSelected = activeIdx !== -1;
                        const chipColor = isSelected
                          ? PLOT_COLOR_PALETTE[activeIdx % PLOT_COLOR_PALETTE.length]
                          : undefined;
                        return (
                          <button
                            key={opt.reading}
                            type="button"
                            className={`plot-reading-chip ${isSelected ? 'active' : ''}`}
                            style={
                              isSelected && chipColor
                                ? { borderColor: chipColor }
                                : undefined
                            }
                            onClick={() => togglePlotReading(opt.reading)}
                          >
                            {isSelected && chipColor && (
                              <span
                                className="plot-swatch"
                                style={{ background: chipColor }}
                              />
                            )}
                            <span className="mono">{opt.reading}</span>
                            <span className="plot-reading-chip-val tabular">
                              {opt.currentValue}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <DbLogPlotWidget
                    title={`${displayAlias} — History`}
                    series={devicePlotSeries}
                    initialRange="24h"
                    heightVariant="normal"
                    embedded
                    onSaveAsPlot={handleSaveDevicePlot}
                  />
                </>
              ) : (
                <div className="empty-state" style={{ padding: '28px 18px' }}>
                  <LineChart size={24} color="var(--text-muted)" />
                  <div style={{ fontWeight: 600 }}>No plottable readings detected</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', maxWidth: 420 }}>
                    This device has no numeric or binary state readings in its current FHEM snapshot.
                    You can still add any reading logged in PostgreSQL manually via{' '}
                    <strong>Plots &amp; History → New Plot Widget</strong>.
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
          <section>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
              <h3 style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Widget Configuration
              </h3>
              <span
                className={`pill ${
                  sharedConfigSyncStatus === 'synced'
                    ? 'pill-good'
                    : sharedConfigSyncStatus === 'syncing'
                      ? 'pill-accent'
                      : sharedConfigSyncStatus === 'pending'
                        ? 'pill-warn'
                        : sharedConfigSyncStatus === 'error'
                          ? 'pill-critical'
                          : ''
                }`}
                style={{ padding: '2px 8px', fontSize: 11 }}
                title={sharedConfigSyncError || 'Shared across all browser sessions via retained MQTT config'}
              >
                {sharedConfigSyncStatus === 'synced'
                  ? 'Synced across sessions'
                  : sharedConfigSyncStatus === 'syncing'
                    ? 'Syncing across sessions…'
                    : sharedConfigSyncStatus === 'pending'
                      ? 'Pending MQTT sync'
                      : sharedConfigSyncStatus === 'error'
                        ? 'Sync error'
                        : 'Local session only'}
              </span>
            </div>
            <table className="kv-table">
              <tbody>
                <tr>
                  <th>Custom Alias</th>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <input
                        type="text"
                        className="field-input"
                        aria-label="Custom device alias"
                        style={{ height: 32, fontSize: 12.5, maxWidth: 240 }}
                        value={aliasDraft}
                        onChange={(e) => setAliasDraft(e.target.value)}
                        placeholder={device.alias}
                        maxLength={80}
                      />
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() =>
                          setAliasOverride(device.name, aliasDraft.trim() || null)
                        }
                      >
                        Apply
                      </button>
                      {aliasOverride && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            setAliasOverride(device.name, null);
                            setAliasDraft('');
                          }}
                          title="Reset alias to FHEM attribute"
                        >
                          <RotateCcw size={12} />
                          FHEM
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
                <tr>
                  <th>Room Assignment</th>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <input
                        type="text"
                        className="field-input"
                        aria-label="Custom room assignments"
                        style={{ height: 32, fontSize: 12.5, maxWidth: 240 }}
                        value={roomsDraft}
                        onChange={(e) => setRoomsDraft(e.target.value)}
                        placeholder={device.rooms.join(', ') || 'Room1, Room2'}
                      />
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          const parsed = roomsDraft
                            .split(',')
                            .map((r) => r.trim())
                            .filter(Boolean);
                          setRoomOverride(
                            device.name,
                            parsed.length > 0 ? parsed : null
                          );
                        }}
                      >
                        Apply
                      </button>
                      {roomOverride && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            setRoomOverride(device.name, null);
                            setRoomsDraft(device.rooms.join(', '));
                          }}
                          title="Reset rooms to FHEM attribute"
                        >
                          <RotateCcw size={12} />
                          FHEM
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
                <tr>
                  <th>Widget Type</th>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <select
                        className="field-select"
                        aria-label="Widget type override"
                        style={{ height: 32, fontSize: 12.5, maxWidth: 260 }}
                        value={widgetTypeOverride ?? '__auto__'}
                        onChange={(e) => {
                          const val = e.target.value;
                          setWidgetTypeOverride(
                            device.name,
                            val === '__auto__' ? null : (val as WidgetType)
                          );
                        }}
                      >
                        <option value="__auto__">
                          Auto ({autoWidgetLabel})
                        </option>
                        {ALL_WIDGET_TYPES.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label} — {opt.description}
                          </option>
                        ))}
                      </select>
                      {widgetTypeOverride && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => setWidgetTypeOverride(device.name, null)}
                          title="Reset widget type back to automatic detection"
                        >
                          <RotateCcw size={12} />
                          Auto
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
                {effectiveWidgetType === 'sensor' && (
                  <>
                    <tr>
                      <th>Sensor Type</th>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                          <select
                            className="field-select"
                            aria-label="Sensor type override"
                            style={{ height: 32, fontSize: 12.5, maxWidth: 280 }}
                            value={sensorKindOverride ?? '__auto__'}
                            onChange={(e) => {
                              const val = e.target.value;
                              setSensorKindOverride(
                                device.name,
                                val === '__auto__' ? null : (val as SensorKind)
                              );
                            }}
                          >
                            <option value="__auto__">
                              Auto ({autoSensorKindLabel})
                            </option>
                            {ALL_SENSOR_KINDS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label} — {opt.description}
                              </option>
                            ))}
                          </select>
                          {sensorKindOverride && (
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => setSensorKindOverride(device.name, null)}
                              title="Reset sensor type back to automatic detection"
                            >
                              <RotateCcw size={12} />
                              Auto
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    <tr>
                      <th>Energy Reading</th>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                          <select
                            className="field-select"
                            aria-label="Sensor energy reading override"
                            style={{ height: 32, fontSize: 12.5, maxWidth: 280 }}
                            value={sensorEnergyReadingOverride ?? '__auto__'}
                            onChange={(e) => {
                              const val = e.target.value;
                              setSensorEnergyReadingOverride(
                                device.name,
                                val === '__auto__' ? null : val
                              );
                            }}
                          >
                            <option value="__auto__">
                              Auto ({autoEnergyReadingLabel})
                            </option>
                            {hasMissingCustomEnergyReading && sensorEnergyReadingOverride && (
                              <option value={sensorEnergyReadingOverride}>
                                {sensorEnergyReadingOverride} (not currently reported)
                              </option>
                            )}
                            {sensorReadingOptions.map((opt) => (
                              <option key={opt.key} value={opt.key}>
                                {opt.key} ({opt.preview})
                              </option>
                            ))}
                          </select>
                          {sensorEnergyReadingOverride && (
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() =>
                                setSensorEnergyReadingOverride(device.name, null)
                              }
                              title="Reset energy reading back to automatic detection"
                            >
                              <RotateCcw size={12} />
                              Auto
                            </button>
                          )}
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>
                          Select a device reading to display as Energy alongside the state reading.
                        </div>
                      </td>
                    </tr>
                  </>
                )}
                {effectiveWidgetType === 'button' && (
                  <tr>
                    <th>Button Display Mode</th>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                        <select
                          className="field-select"
                          aria-label="Button display mode"
                          style={{ height: 32, fontSize: 12.5, maxWidth: 280 }}
                          value={buttonModeOverride ?? '__default__'}
                          onChange={(e) => {
                            const v = e.target.value;
                            setButtonModeOverride(
                              device.name,
                              v === 'actions' || v === 'toggle' || v === 'press'
                                ? (v as ButtonDisplayMode)
                                : null
                            );
                          }}
                        >
                          <option value="__default__">
                            Default (Global:{' '}
                            {buttonModeDefault === 'toggle'
                              ? 'Single Toggle Button'
                              : buttonModeDefault === 'press'
                                ? 'Simple Press Button'
                                : 'On / Off Buttons'}
                            )
                          </option>
                          <option value="actions">
                            On / Off &amp; Action Buttons — Separate buttons
                          </option>
                          <option value="toggle">
                            Single Toggle Button — One toggle button
                          </option>
                          <option value="press">
                            Simple Press Button — Stateless &ldquo;Press&rdquo; prompt
                          </option>
                        </select>
                        {buttonModeOverride && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => setButtonModeOverride(device.name, null)}
                            title="Reset button display mode back to global default"
                          >
                            <RotateCcw size={12} />
                            Default
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
                {effectiveWidgetType === 'thermostat' && (
                  <tr>
                    <th>Thermostat Display Mode</th>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                        <select
                          className="field-select"
                          aria-label="Thermostat display mode"
                          style={{ height: 32, fontSize: 12.5, maxWidth: 280 }}
                          value={thermostatModeOverride ?? '__default__'}
                          onChange={(e) => {
                            const v = e.target.value;
                            setThermostatModeOverride(
                              device.name,
                              v === 'dial' || v === 'slider'
                                ? (v as ThermostatDisplayMode)
                                : null
                            );
                          }}
                        >
                          <option value="__default__">
                            Default (Global:{' '}
                            {thermostatModeDefault === 'slider'
                              ? 'Classic Linear Slider'
                              : 'Circular Dial'}
                            )
                          </option>
                          <option value="dial">
                            Circular Dial — Arc gauge with draggable knob
                          </option>
                          <option value="slider">
                            Classic Linear Slider — Stepper and slider bar
                          </option>
                        </select>
                        {thermostatModeOverride && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() =>
                              setThermostatModeOverride(device.name, null)
                            }
                            title="Reset thermostat display mode back to global default"
                          >
                            <RotateCcw size={12} />
                            Default
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
                {effectiveWidgetType === 'blind' && (
                  <tr>
                    <th>100% Position Meaning</th>
                    <td>
                      <select
                        className="field-select"
                        style={{ height: 32, fontSize: 12.5, maxWidth: 260 }}
                        value={blindScaleOverride ?? 'default'}
                        onChange={(e) => {
                          const v = e.target.value;
                          setBlindScaleOverride(
                            device.name,
                            v === '100_open' || v === '100_closed' ? v : null
                          );
                        }}
                      >
                        <option value="default">Default (Global / FHEM Auto)</option>
                        <option value="100_open">100% = Open (0% = Closed)</option>
                        <option value="100_closed">100% = Closed (0% = Open)</option>
                      </select>
                    </td>
                  </tr>
                )}
                {showClimateAlertRow && (
                  <tr>
                    <th>Indoor Climate Alerts</th>
                    <td>
                      {autoExcludedClimateLabel ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                          <div>
                            <span
                              className="pill"
                              style={{ padding: '2px 8px', fontSize: 11.5 }}
                            >
                              Auto-excluded: {autoExcludedClimateLabel}
                            </span>
                          </div>
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                            Excluded from indoor temperature &amp; humidity alerts and
                            room averages. Low battery and offline alerts remain active.
                          </div>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                          <label
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 8,
                              cursor: 'pointer',
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={isClimateAlertIgnored}
                              onChange={() =>
                                toggleClimateAlertIgnoredDevice(device.name)
                              }
                            />
                            Ignore indoor temperature &amp; humidity alerts
                          </label>
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                            Enable for sensors inside freezers, fridges, garages, or
                            unheated storage. Battery &amp; offline alerts stay active.
                          </div>
                        </div>
                      )}
                    </td>
                  </tr>
                )}
                <tr>
                  <th>FHEM mqttSubscribe</th>
                  <td>
                    <div className="modal-code-wrap">
                      <div className="modal-code-bar">
                        <span className="modal-code-note">
                          {mqttSubscribeExample.description}
                        </span>
                        {mqttSubscribeExample.command && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={handleCopySubscribe}
                            title="Copy FHEM attr mqttSubscribe command"
                            style={{ flexShrink: 0 }}
                          >
                            {copiedSubscribe ? <Check size={12} /> : <Copy size={12} />}
                            {copiedSubscribe ? 'Copied' : 'Copy'}
                          </button>
                        )}
                      </div>
                      <pre className="code-block modal-code-block">
                        {mqttSubscribeExample.snippet}
                      </pre>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </section>

          <section>
            <h3 style={{ margin: '0 0 8px', fontSize: 13, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Live Readings ({readingEntries.length})
            </h3>
            <table className="kv-table">
              <tbody>
                {readingEntries.map(([key, reading]) => (
                  <tr key={key}>
                    <th className="mono">{key}</th>
                    <td className="mono">{reading.value}</td>
                    <td
                      className="tabular"
                      style={{ color: 'var(--text-muted)', textAlign: 'right', whiteSpace: 'nowrap' }}
                    >
                      {reading.time || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section>
            <h3 style={{ margin: '0 0 8px', fontSize: 13, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              MQTT Topic Mapping
            </h3>
            <pre className="code-block">
{`Read:  ${topicPrefix}/${device.name}/<reading>
Write: ${buildFhemCommandTopic(device.name, 'state', topicPrefix, stateSetStyle)}
Param: ${topicPrefix}/${device.name}/set/<command>`}
            </pre>
          </section>

          <section>
            <h3 style={{ margin: '0 0 8px', fontSize: 13, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              FHEM Attributes
            </h3>
            <table className="kv-table">
              <tbody>
                <tr>
                  <th>room</th>
                  <td>{device.rooms.join(', ') || '—'}</td>
                </tr>
                <tr>
                  <th>group</th>
                  <td>{device.group || '—'}</td>
                </tr>
                <tr>
                  <th>genericDeviceType</th>
                  <td>{device.genericDeviceType || '—'}</td>
                </tr>
                {device.internalsDef && (
                  <tr>
                    <th>DEF</th>
                    <td className="mono" style={{ wordBreak: 'break-word', whiteSpace: 'pre-wrap' }}>
                      {device.internalsDef}
                    </td>
                  </tr>
                )}
                <tr>
                  <th>PossibleSets</th>
                  <td className="mono" style={{ wordBreak: 'break-word' }}>
                    {setEntries.length > 0
                      ? setEntries
                          .map((s) =>
                            s.type === 'slider'
                              ? `${s.name}(${s.min}..${s.max}, step ${s.step})`
                              : s.name
                          )
                          .join(', ')
                      : 'Read-only (none)'}
                  </td>
                </tr>
              </tbody>
            </table>
          </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
