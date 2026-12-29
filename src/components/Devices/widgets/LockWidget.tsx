import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Battery,
  BatteryCharging,
  BatteryLow,
  Cloud,
  CloudOff,
  DoorClosed,
  DoorOpen,
  Lock,
  RefreshCw,
  Unlock,
} from 'lucide-react';
import {
  getLockMeta,
  type LockStateKind,
} from '../../../lib/fhem/widgetMapper';
import type { FhemDevice } from '../../../types/fhem';

interface LockWidgetProps {
  device: FhemDevice;
  onCommand: (device: string, command: string, value: string) => void;
}

function getLockToneClass(kind: LockStateKind): string {
  switch (kind) {
    case 'locked':
      return 'tone-locked';
    case 'unlocked':
    case 'unlatched':
      return 'tone-unlocked';
    case 'locking':
    case 'unlocking':
    case 'unlatching':
      return 'tone-moving';
    case 'jammed':
      return 'tone-jammed';
    default:
      return 'tone-unknown';
  }
}

export function LockWidget({ device, onCommand }: LockWidgetProps) {
  const meta = getLockMeta(device);
  const [confirmUnlatch, setConfirmUnlatch] = useState(false);
  const confirmTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(confirmTimerRef.current);
      }
    };
  }, []);

  const cancelConfirm = () => {
    setConfirmUnlatch(false);
    if (confirmTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = null;
    }
  };

  const handleLock = () => {
    cancelConfirm();
    if (meta.lockCommand) {
      onCommand(device.name, 'state', meta.lockCommand);
    }
  };

  const handleUnlock = () => {
    cancelConfirm();
    if (meta.unlockCommand) {
      onCommand(device.name, 'state', meta.unlockCommand);
    }
  };

  const handleUnlatch = () => {
    if (!meta.unlatchCommand) return;
    if (!confirmUnlatch) {
      setConfirmUnlatch(true);
      if (typeof window !== 'undefined') {
        if (confirmTimerRef.current !== null) {
          window.clearTimeout(confirmTimerRef.current);
        }
        confirmTimerRef.current = window.setTimeout(() => {
          setConfirmUnlatch(false);
          confirmTimerRef.current = null;
        }, 4000);
      }
      return;
    }
    cancelConfirm();
    onCommand(device.name, 'state', meta.unlatchCommand);
  };

  const handleLocknGo = () => {
    cancelConfirm();
    if (meta.locknGoCommand) {
      onCommand(device.name, 'state', meta.locknGoCommand);
    }
  };

  const toneClass = getLockToneClass(meta.stateKind);
  const hasWarnings =
    meta.isJammed ||
    meta.commandError ||
    meta.keypadBatteryCritical ||
    meta.doorsensorBatteryCritical ||
    meta.isConnected === false;

  const hasFooterMeta =
    Boolean(meta.lastActionLabel) ||
    meta.doorState !== null ||
    meta.isServerConnected !== null ||
    Boolean(meta.modeLabel);

  return (
    <div className="lock-widget">
      {/* Status Hero */}
      <div className="lock-hero">
        <div className={`lock-icon-badge ${toneClass}`} aria-hidden="true">
          {meta.isJammed ? (
            <AlertTriangle size={22} />
          ) : meta.isMoving ? (
            <RefreshCw size={20} className="spin" />
          ) : meta.stateKind === 'unlatched' ? (
            <DoorOpen size={22} />
          ) : meta.stateKind === 'unlocked' ? (
            <Unlock size={22} />
          ) : (
            <Lock size={22} />
          )}
        </div>

        <div className="lock-readout">
          <div className="lock-state-title">{meta.stateLabel}</div>
          <div className="lock-subline">
            {meta.lastActionLabel ? (
              <span title={meta.lastActionLabel}>{meta.lastActionLabel}</span>
            ) : meta.modeLabel ? (
              <span>{meta.modeLabel}</span>
            ) : (
              <span>{meta.isLocked ? 'Secured' : 'Door lock control'}</span>
            )}
          </div>
        </div>

        {meta.batteryPercent !== null && (
          <span
            className={`pill tabular lock-battery-pill ${
              meta.batteryCritical
                ? 'pill-critical'
                : meta.batteryCharging
                  ? 'pill-accent'
                  : meta.batteryPercent <= 35
                    ? 'pill-warn'
                    : 'pill-good'
            }`}
            title={
              meta.batteryCharging
                ? `Charging (${meta.batteryPercent}%)`
                : `Battery ${meta.batteryPercent}%`
            }
          >
            {meta.batteryCharging ? (
              <BatteryCharging size={13} />
            ) : meta.batteryCritical ? (
              <BatteryLow size={13} />
            ) : (
              <Battery size={13} />
            )}
            {meta.batteryPercent}%
          </span>
        )}
      </div>

      {/* Warning Banner for Motor Blocked / Command Error / Accessory Battery */}
      {hasWarnings && (
        <div className="lock-warnings" role="alert">
          {meta.isJammed && (
            <span className="pill pill-critical lock-warn-pill">
              <AlertTriangle size={11} />
              Motor blocked — check door alignment
            </span>
          )}
          {meta.isConnected === false && (
            <span className="pill pill-critical lock-warn-pill">
              <CloudOff size={11} />
              Lock disconnected
            </span>
          )}
          {meta.commandError && (
            <span className="pill pill-warn lock-warn-pill">
              <AlertTriangle size={11} />
              Last command failed
              {meta.commandResponseCode !== null
                ? ` (code ${meta.commandResponseCode})`
                : ''}
            </span>
          )}
          {meta.keypadBatteryCritical && (
            <span className="pill pill-warn lock-warn-pill">
              <BatteryLow size={11} />
              Keypad battery low
            </span>
          )}
          {meta.doorsensorBatteryCritical && (
            <span className="pill pill-warn lock-warn-pill">
              <BatteryLow size={11} />
              Door sensor battery low
            </span>
          )}
        </div>
      )}

      {/* Primary Lock / Unlock / Unlatch Controls */}
      <div className="lock-actions" role="group" aria-label={`${device.alias} controls`}>
        {meta.lockCommand && (
          <button
            type="button"
            className={`lock-action-btn ${meta.isLocked ? 'is-active-locked' : ''}`}
            disabled={meta.isMoving}
            onClick={handleLock}
            title={`Lock ${device.alias}`}
          >
            <Lock size={14} />
            <span>Lock</span>
          </button>
        )}

        {meta.unlockCommand && (
          <button
            type="button"
            className={`lock-action-btn ${
              meta.stateKind === 'unlocked' ? 'is-active-unlocked' : ''
            }`}
            disabled={meta.isMoving}
            onClick={handleUnlock}
            title={`Unlock ${device.alias}`}
          >
            <Unlock size={14} />
            <span>Unlock</span>
          </button>
        )}

        {meta.unlatchCommand && (
          <button
            type="button"
            className={`lock-action-btn lock-unlatch-btn ${
              confirmUnlatch ? 'is-confirming' : ''
            }`}
            disabled={meta.isMoving}
            onClick={handleUnlatch}
            title={
              confirmUnlatch
                ? `Click again to unlatch and open ${device.alias}`
                : `Unlatch / open ${device.alias} (requires confirmation click)`
            }
          >
            <DoorOpen size={14} />
            <span>{confirmUnlatch ? 'Tap again' : 'Unlatch'}</span>
          </button>
        )}

        {meta.locknGoCommand && (
          <button
            type="button"
            className="lock-action-btn"
            disabled={meta.isMoving}
            onClick={handleLocknGo}
            title={`Activate Lock 'n' Go on ${device.alias}`}
          >
            <Lock size={14} />
            <span>Lock &apos;n&apos; Go</span>
          </button>
        )}
      </div>

      {/* Door Sensor, Mode & Cloud Status Footnote */}
      {hasFooterMeta && (
        <div className="lock-footnote">
          <div className="lock-footnote-group">
            {meta.doorState && (
              <span
                className={`lock-meta-chip ${
                  meta.doorState === 'open' ? 'is-warn' : 'is-good'
                }`}
              >
                {meta.doorState === 'open' ? (
                  <DoorOpen size={11} />
                ) : (
                  <DoorClosed size={11} />
                )}
                Door {meta.doorState}
              </span>
            )}
            {meta.modeLabel && (
              <span className="lock-meta-chip">{meta.modeLabel}</span>
            )}
          </div>

          <div className="lock-footnote-group">
            {meta.isServerConnected !== null && (
              <span
                className="lock-meta-chip"
                title={
                  meta.isServerConnected
                    ? 'Nuki cloud server connected'
                    : 'Nuki cloud server disconnected (local MQTT active)'
                }
              >
                {meta.isServerConnected ? (
                  <Cloud size={11} color="var(--accent-emerald)" />
                ) : (
                  <CloudOff size={11} color="var(--text-muted)" />
                )}
                {meta.isServerConnected ? 'Cloud' : 'Local'}
              </span>
            )}
            {meta.firmware && (
              <span className="lock-meta-chip mono" title={`Firmware ${meta.firmware}`}>
                v{meta.firmware}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
