import { memo } from 'react';
import {
  Activity,
  BatteryLow,
  Info,
  LineChart,
  Pin,
  WifiOff,
} from 'lucide-react';
import { getEnergyMeta } from '../../lib/fhem/energy';
import { getFritzSmartMeta } from '../../lib/fhem/fritzSmart';
import { getReadingsGroupMeta } from '../../lib/fhem/readingsGroup';
import {
  findReadingValue,
  formatShortDeviceName,
  getBlindMeta,
  getButtonMeta,
  getDimmerMeta,
  getLampMeta,
  getLightSceneMeta,
  getLockMeta,
  getMultimediaMeta,
  getPresenceMeta,
  getSensorMeta,
  getSwitchMeta,
  getThermostatDeviation,
  getThermostatMeta,
  getWeatherMeta,
  parseNumericReading,
} from '../../lib/fhem/widgetMapper';
import { useDeviceStore } from '../../store/useDeviceStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import { AscWidget } from './widgets/AscWidget';
import { BlindWidget } from './widgets/BlindWidget';
import { ButtonWidget } from './widgets/ButtonWidget';
import { DimmerWidget } from './widgets/DimmerWidget';
import { EnergyWidget } from './widgets/EnergyWidget';
import { FritzSmartWidget } from './widgets/FritzSmartWidget';
import { LampWidget } from './widgets/LampWidget';
import { LightSceneWidget } from './widgets/LightSceneWidget';
import { LockWidget } from './widgets/LockWidget';
import { MultimediaWidget } from './widgets/MultimediaWidget';
import { PresenceWidget } from './widgets/PresenceWidget';
import { ReadingsGroupWidget } from './widgets/ReadingsGroupWidget';
import { SensorWidget } from './widgets/SensorWidget';
import { SwitchWidget } from './widgets/SwitchWidget';
import { ThermostatWidget } from './widgets/ThermostatWidget';
import { WeatherWidget } from './widgets/WeatherWidget';

interface DeviceCardProps {
  deviceName: string;
  showRoomBadge?: boolean;
  /** When true (User role), hides all property edit/inspect/pin controls while preserving operation */
  readOnlyConfig?: boolean;
  onCommand: (device: string, command: string, value: string) => void;
  onInspect?: (deviceName: string) => void;
  onOpenHistory?: (deviceName: string) => void;
}

/**
 * Memoized DeviceCard subscribing ONLY to its own slice (`s.devices[deviceName]`).
 * Incoming MQTT messages for other devices leave this component untouched.
 */
export const DeviceCard = memo(function DeviceCard({
  deviceName,
  showRoomBadge = false,
  readOnlyConfig = false,
  onCommand,
  onInspect,
  onOpenHistory,
}: DeviceCardProps) {
  const device = useDeviceStore((s) => s.devices[deviceName]);
  const isPending = useDeviceStore((s) => Boolean(s.pendingDevices[deviceName]));
  const widgetTypeOverride = useSettingsStore(
    (s) => s.widgetTypeOverrides[deviceName]
  );
  const sensorKindOverride = useSettingsStore(
    (s) => s.sensorKindOverrides[deviceName]
  );
  const aliasOverride = useSettingsStore((s) => s.aliasOverrides[deviceName]);
  const roomOverride = useSettingsStore((s) => s.roomOverrides[deviceName]);
  const buttonModeDefault = useSettingsStore((s) => s.buttonModeDefault);
  const buttonModeOverride = useSettingsStore(
    (s) => s.buttonModeOverrides[deviceName]
  );
  const isPinnedOnDashboard = useSettingsStore((s) =>
    s.dashboardDevices.some(
      (name) => name.trim().toLowerCase() === deviceName.trim().toLowerCase()
    )
  );
  const toggleDashboardDevice = useSettingsStore(
    (s) => s.toggleDashboardDevice
  );

  if (!device) return null;

  const displayAlias = aliasOverride?.trim() || device.alias;
  const effectiveRooms =
    roomOverride && roomOverride.length > 0 ? roomOverride : device.rooms;
  const canInspect = !readOnlyConfig && Boolean(onInspect);
  const safeInspect = (target: string) => {
    if (!readOnlyConfig && onInspect) onInspect(target);
  };

  const effectiveWidgetType = widgetTypeOverride ?? device.widgetType;

  const buttonDisplayMode = buttonModeOverride ?? buttonModeDefault;
  const isActive =
    effectiveWidgetType === 'lamp'
      ? getLampMeta(device).isOn
      : effectiveWidgetType === 'switch'
        ? getSwitchMeta(device).isOn
        : effectiveWidgetType === 'dimmer'
          ? getDimmerMeta(device).isOn && !getDimmerMeta(device).isShading
          : effectiveWidgetType === 'button' && buttonDisplayMode === 'toggle'
            ? (() => {
                const bm = getButtonMeta(device);
                return bm.isBinary && bm.isOn;
              })()
            : false;

  const thermostatMeta =
    effectiveWidgetType === 'thermostat' ? getThermostatMeta(device) : null;
  const thermostatDeviationTone = thermostatMeta
    ? getThermostatDeviation(
        thermostatMeta.currentTemp,
        thermostatMeta.targetTemp
      ).tone
    : null;
  const isHeating =
    thermostatMeta !== null &&
    thermostatDeviationTone === 'unknown' &&
    thermostatMeta.valvePercent !== null &&
    thermostatMeta.valvePercent >= 10;

  const presenceState =
    effectiveWidgetType === 'presence'
      ? getPresenceMeta(device).normalizedState
      : null;
  const isPresentHome = presenceState === 'home';
  const isPresentSleep =
    presenceState === 'asleep' || presenceState === 'gotosleep';
  const isBlindMoving =
    effectiveWidgetType === 'blind' && getBlindMeta(device).motion !== 'stopped';
  const lockMeta = effectiveWidgetType === 'lock' ? getLockMeta(device) : null;
  const isLockLocked = lockMeta?.isLocked ?? false;
  const isLockUnlocked =
    lockMeta !== null &&
    (lockMeta.stateKind === 'unlocked' || lockMeta.stateKind === 'unlatched');
  const isLockJammed = lockMeta?.isJammed ?? false;
  const sensorMeta =
    effectiveWidgetType === 'sensor'
      ? getSensorMeta(device, sensorKindOverride)
      : null;
  const isSensorCritical =
    sensorMeta !== null &&
    sensorMeta.kind === 'water' &&
    sensorMeta.waterState === 'wet';
  const isSensorDrying =
    sensorMeta !== null &&
    sensorMeta.kind === 'appliance' &&
    sensorMeta.appliancePhase === 'dry';
  const isSensorAlert =
    sensorMeta !== null &&
    (((sensorMeta.kind === 'door' || sensorMeta.kind === 'window') &&
      sensorMeta.isTriggered) ||
      (sensorMeta.kind === 'water' && sensorMeta.waterState === 'damp') ||
      (sensorMeta.kind === 'appliance' && sensorMeta.appliancePhase === 'on'));
  const isSensorActive =
    sensorMeta !== null &&
    sensorMeta.kind === 'motion' &&
    sensorMeta.motionActive;
  const isMediaPlaying =
    effectiveWidgetType === 'multimedia' && getMultimediaMeta(device).isPlaying;
  const isLightSceneActive =
    effectiveWidgetType === 'lightScene' &&
    (() => {
      const ls = getLightSceneMeta(device);
      return ls.activeScene !== null && !ls.isOffScene;
    })();
  const isAscWide = effectiveWidgetType === 'asc';
  const rgColumnCount =
    effectiveWidgetType === 'readingsGroup'
      ? getReadingsGroupMeta(device, useDeviceStore.getState().devices).maxColumns
      : 0;
  const isReadingsGroupFull =
    effectiveWidgetType === 'readingsGroup' && rgColumnCount >= 4;
  const isReadingsGroupWide =
    effectiveWidgetType === 'readingsGroup' && !isReadingsGroupFull;
  const isWeatherWide =
    effectiveWidgetType === 'weather' &&
    getWeatherMeta(device).forecast.length > 0;
  const fritzMeta =
    effectiveWidgetType === 'fritzSmart' ? getFritzSmartMeta(device) : null;
  const isFritzSmartWide = effectiveWidgetType === 'fritzSmart';
  const isFritzWanOffline = fritzMeta?.wanConnected === false;
  const energyMeta =
    effectiveWidgetType === 'energy' ? getEnergyMeta(device) : null;
  const isEnergyFull =
    energyMeta !== null &&
    (energyMeta.mode === 'minol' || energyMeta.counters.length >= 3);
  const isEnergyWide = energyMeta !== null && !isEnergyFull;

  const lwt = findReadingValue(device.readings, ['Activity', 'availability', 'LWT']);
  const reachable = findReadingValue(device.readings, ['reachable', 'connected']);
  const isOffline =
    (lwt && ['dead', 'offline'].includes(lwt.reading.value.toLowerCase())) ||
    (reachable && ['0', 'false'].includes(reachable.reading.value.toLowerCase()));

  const battery = findReadingValue(device.readings, ['battery', 'batteryState']);
  const batteryCritical = findReadingValue(device.readings, ['batteryCritical']);
  const batteryPct = findReadingValue(device.readings, [
    'batteryChargeState',
    'batteryPercent',
    'battery_level',
  ]);
  const pctNum = parseNumericReading(batteryPct?.reading.value);
  const isLowBattery =
    (battery && battery.reading.value.toLowerCase() === 'low') ||
    (batteryCritical &&
      ['true', '1', 'yes'].includes(batteryCritical.reading.value.toLowerCase())) ||
    (pctNum !== null && pctNum <= 20);

  const latestReadingTime = Object.values(device.readings)
    .map((r) => r.time)
    .filter(Boolean)
    .sort()
    .pop();

  const cardClasses = [
    'device-card',
    isActive ? 'is-active' : '',
    isSensorDrying ? 'is-drying' : '',
    isHeating ? 'is-heating' : '',
    thermostatDeviationTone && thermostatDeviationTone !== 'unknown'
      ? `thermo-tone-${thermostatDeviationTone}`
      : '',
    isPresentHome ? 'is-present' : '',
    isPresentSleep ? 'is-asleep' : '',
    isBlindMoving ? 'is-blind-moving' : '',
    isLockLocked ? 'is-lock-locked' : '',
    isLockUnlocked ? 'is-lock-unlocked' : '',
    isLockJammed ? 'is-lock-jammed' : '',
    isSensorCritical ? 'is-sensor-critical' : '',
    isSensorAlert ? 'is-sensor-alert' : '',
    isSensorActive ? 'is-sensor-active' : '',
    isMediaPlaying ? 'is-media-playing' : '',
    isLightSceneActive ? 'is-scene-active' : '',
    isAscWide ? 'is-asc-wide' : '',
    isReadingsGroupFull ? 'is-rg-full' : '',
    isReadingsGroupWide ? 'is-rg-wide' : '',
    isWeatherWide ? 'is-weather-wide' : '',
    isFritzSmartWide ? 'is-fritz-wide' : '',
    isFritzWanOffline ? 'is-fritz-offline' : '',
    isEnergyFull ? 'is-energy-full' : '',
    isEnergyWide ? 'is-energy-wide' : '',
    isOffline ? 'is-offline' : '',
    isPending ? 'is-pending' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <article className={cardClasses} data-widget-type={effectiveWidgetType}>
      <div className="device-header">
        {canInspect ? (
          <div
            className="device-title-wrap"
            onClick={() => safeInspect(device.name)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                safeInspect(device.name);
              }
            }}
          >
            <div className="device-alias" title={displayAlias}>
              {displayAlias}
            </div>
            <div className="device-sub">
              <span className="mono device-sub-name" title={device.name}>
                {formatShortDeviceName(
                  device.name,
                  showRoomBadge && effectiveRooms[0] ? 16 : 21
                )}
              </span>
              {showRoomBadge && effectiveRooms[0] && (
                <>
                  <span className="device-sub-sep">·</span>
                  <span className="device-sub-room" title={effectiveRooms[0]}>
                    {effectiveRooms[0]}
                  </span>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="device-title-wrap is-static">
            <div className="device-alias" title={displayAlias}>
              {displayAlias}
            </div>
            {showRoomBadge && effectiveRooms[0] && (
              <div className="device-sub">
                <span className="device-sub-room" title={effectiveRooms[0]}>
                  {effectiveRooms[0]}
                </span>
              </div>
            )}
          </div>
        )}

        {!readOnlyConfig && (
          <div className="device-header-actions">
            {onOpenHistory &&
              effectiveWidgetType !== 'readingsGroup' &&
              Object.keys(device.readings).length > 0 && (
                <button
                  type="button"
                  className="device-icon-btn"
                  title="View 93_DbLog history plot"
                  aria-label={`View history plot for ${displayAlias}`}
                  onClick={() => onOpenHistory(device.name)}
                >
                  <LineChart size={14} />
                </button>
              )}
            <button
              type="button"
              className={`device-icon-btn ${isPinnedOnDashboard ? 'is-pinned' : ''}`}
              title={
                isPinnedOnDashboard
                  ? 'Unpin from Home Overview'
                  : 'Pin to Home Overview'
              }
              aria-label={
                isPinnedOnDashboard
                  ? `Unpin ${displayAlias} from Home Overview`
                  : `Pin ${displayAlias} to Home Overview`
              }
              aria-pressed={isPinnedOnDashboard}
              onClick={() => toggleDashboardDevice(device.name)}
            >
              <Pin size={14} />
            </button>
            {onInspect && (
              <button
                type="button"
                className="device-icon-btn"
                title="Inspect readings & FHEM metadata"
                aria-label={`Inspect ${displayAlias}`}
                onClick={() => onInspect(device.name)}
              >
                <Info size={15} />
              </button>
            )}
          </div>
        )}
      </div>

      <div className="device-card-body">
        {effectiveWidgetType === 'lamp' && (
          <LampWidget device={device} onCommand={onCommand} />
        )}
        {effectiveWidgetType === 'lightScene' && (
          <LightSceneWidget
            device={device}
            readOnlyConfig={readOnlyConfig}
            onCommand={onCommand}
            onInspect={canInspect ? safeInspect : undefined}
          />
        )}
        {effectiveWidgetType === 'switch' && (
          <SwitchWidget device={device} onCommand={onCommand} />
        )}
        {effectiveWidgetType === 'button' && (
          <ButtonWidget device={device} onCommand={onCommand} />
        )}
        {effectiveWidgetType === 'dimmer' && (
          <DimmerWidget device={device} onCommand={onCommand} />
        )}
        {effectiveWidgetType === 'blind' && (
          <BlindWidget device={device} onCommand={onCommand} />
        )}
        {effectiveWidgetType === 'lock' && (
          <LockWidget device={device} onCommand={onCommand} />
        )}
        {effectiveWidgetType === 'asc' && (
          <AscWidget
            device={device}
            onCommand={onCommand}
            onInspect={canInspect ? safeInspect : undefined}
          />
        )}
        {effectiveWidgetType === 'readingsGroup' && (
          <ReadingsGroupWidget
            device={device}
            onCommand={onCommand}
            onInspect={canInspect ? safeInspect : undefined}
          />
        )}
        {effectiveWidgetType === 'thermostat' && (
          <ThermostatWidget device={device} onCommand={onCommand} />
        )}
        {effectiveWidgetType === 'presence' && (
          <PresenceWidget device={device} onCommand={onCommand} />
        )}
        {effectiveWidgetType === 'weather' && (
          <WeatherWidget device={device} onCommand={onCommand} />
        )}
        {effectiveWidgetType === 'multimedia' && (
          <MultimediaWidget device={device} onCommand={onCommand} />
        )}
        {effectiveWidgetType === 'fritzSmart' && (
          <FritzSmartWidget
            device={device}
            readOnlyConfig={readOnlyConfig}
            onCommand={onCommand}
          />
        )}
        {effectiveWidgetType === 'energy' && (
          <EnergyWidget
            device={device}
            readOnly={readOnlyConfig}
            onCommand={onCommand}
          />
        )}
        {effectiveWidgetType === 'sensor' && <SensorWidget device={device} />}
      </div>

      <div className="device-footer">
        <div className="footer-badges">
          <span className="mini-tag">
            {effectiveWidgetType === 'sensor' &&
            sensorMeta &&
            sensorMeta.kind !== 'generic'
              ? `sensor · ${sensorMeta.kind}`
              : effectiveWidgetType}
          </span>
          {isOffline && (
            <span className="mini-tag tone-alert" style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
              <WifiOff size={11} /> offline
            </span>
          )}
          {isLowBattery && (
            <span className="mini-tag tone-warn" style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
              <BatteryLow size={11} /> {pctNum !== null ? `${Math.round(pctNum)}%` : 'low'}
            </span>
          )}
          {isPending && (
            <span className="mini-tag tone-accent" style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
              <Activity size={11} /> syncing
            </span>
          )}
        </div>

        <span className="tabular" title={latestReadingTime || undefined}>
          {latestReadingTime ? latestReadingTime.slice(11, 19) : device.type}
        </span>
      </div>
    </article>
  );
});
