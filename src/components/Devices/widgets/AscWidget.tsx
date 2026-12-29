import { useMemo, useState } from 'react';
import {
  Blinds,
  CloudRain,
  DoorOpen,
  LayoutList,
  Lock,
  Power,
  RefreshCw,
  Search,
  Shield,
  Snowflake,
  Sun,
  Sunrise,
  Sunset,
  Table2,
  Thermometer,
  Users,
  Wind,
} from 'lucide-react';
import {
  getAscMeta,
  type AscGlobalToggle,
  type AscShadingStatus,
} from '../../../lib/fhem/widgetMapper';
import { useDeviceStore } from '../../../store/useDeviceStore';
import { useSettingsStore } from '../../../store/useSettingsStore';
import type { FhemDevice } from '../../../types/fhem';

interface AscWidgetProps {
  device: FhemDevice;
  onCommand: (device: string, command: string, value: string) => void;
  onInspect?: (deviceName: string) => void;
}

function getToggleToneClass(toggle: AscGlobalToggle): string {
  if (!toggle.isOn) return '';
  switch (toggle.key) {
    case 'ascEnable':
      return 'tone-emerald';
    case 'controlShading':
      return 'tone-amber';
    case 'hardLockOut':
      return 'tone-rose';
    case 'partyMode':
      return 'tone-amber';
    default:
      return 'tone-sky';
  }
}

function getShadingBadge(status: AscShadingStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'in':
      return { label: 'Shading In', className: 'pill-warn' };
    case 'in_reserved':
      return { label: 'In (res.)', className: 'pill-warn' };
    case 'out':
      return { label: 'Out', className: 'pill-good' };
    case 'out_reserved':
      return { label: 'Out (res.)', className: 'pill-accent' };
    case 'disabled':
      return { label: 'Off', className: '' };
    default:
      return { label: '—', className: '' };
  }
}

export function AscWidget({ device, onCommand, onInspect }: AscWidgetProps) {
  const allDevices = useDeviceStore((s) => s.devices);
  const blindScaleDefault = useSettingsStore((s) => s.blindScaleDefault);
  const blindScaleOverrides = useSettingsStore((s) => s.blindScaleOverrides);
  const [mobileLayout, setMobileLayout] = useState<'cards' | 'table'>('cards');
  const meta = useMemo(
    () =>
      getAscMeta(device, allDevices, {
        blindScaleDefault,
        blindScaleOverrides,
      }),
    [device, allDevices, blindScaleDefault, blindScaleOverrides]
  );

  const hasConfigStrip = Boolean(
    meta.astroModeMorning ||
      meta.astroModeEvening ||
      meta.residentsDev ||
      meta.twilightDevice ||
      meta.tempSensor ||
      meta.windSensor ||
      meta.rainSensor ||
      meta.freezeTemp ||
      meta.autoComfort
  );

  return (
    <div className={`asc-widget is-mobile-${mobileLayout}`}>
      {/* Top Status & KPI Summary Row */}
      <div className="asc-header">
        <div className="asc-status-group">
          <span
            className={`pill ${meta.isEnabled ? 'pill-good' : ''}`}
            style={{ padding: '3px 9px', fontSize: 11.5 }}
          >
            <Power size={11} />
            {meta.isEnabled ? 'ASC Active' : 'ASC Disabled'}
          </span>

          <span className="asc-stat-chip tabular">
            <Blinds size={12} color="var(--accent-sky)" />
            {meta.totalShutters} shutter{meta.totalShutters === 1 ? '' : 's'}
            {meta.totalShutters > 0 && ` (${meta.enabledCount} enabled)`}
          </span>

          {meta.shadingInCount > 0 && (
            <span className="pill pill-warn tabular" style={{ padding: '2px 8px', fontSize: 11.5 }}>
              <Sun size={11} />
              {meta.shadingInCount} shading
            </span>
          )}

          {meta.windowOpenCount > 0 && (
            <span className="pill pill-warn tabular" style={{ padding: '2px 8px', fontSize: 11.5 }}>
              <DoorOpen size={11} />
              {meta.windowOpenCount} window open
            </span>
          )}

          {meta.lockedCount > 0 && (
            <span className="pill pill-critical tabular" style={{ padding: '2px 8px', fontSize: 11.5 }}>
              <Lock size={11} />
              {meta.lockedCount} locked
            </span>
          )}
        </div>

        {(meta.supportsRenewTimers || meta.supportsScanShutters) && (
          <div className="asc-actions">
            {meta.supportsRenewTimers && (
              <button
                type="button"
                className="btn btn-sm asc-action-btn"
                onClick={() => onCommand(device.name, 'state', 'renewAllTimer')}
                title="Recalculate all ASC drive timers (renewAllTimer)"
              >
                <RefreshCw size={12} />
                Renew Timers
              </button>
            )}
            {meta.supportsScanShutters && (
              <button
                type="button"
                className="btn btn-sm asc-action-btn"
                onClick={() => onCommand(device.name, 'state', 'scanForShutters')}
                title="Scan FHEM for ASC-configured shutters (scanForShutters)"
              >
                <Search size={12} />
                Scan
              </button>
            )}
          </div>
        )}
      </div>

      {/* Global ASC Mode & Feature Toggles */}
      <div className="asc-toggles" role="group" aria-label="ASC global controls">
        {meta.toggles.map((toggle) => {
          const tone = getToggleToneClass(toggle);
          const nextValue = toggle.isOn ? 'off' : 'on';
          return (
            <button
              key={toggle.key}
              type="button"
              className={`asc-toggle-btn ${toggle.isOn ? 'is-on' : ''} ${tone}`}
              disabled={!toggle.controllable}
              onClick={() => onCommand(device.name, toggle.key, nextValue)}
              title={
                toggle.controllable
                  ? `Set ${toggle.key} ${nextValue}`
                  : `${toggle.label}: ${toggle.isOn ? 'on' : 'off'}`
              }
            >
              <span className="asc-toggle-dot" aria-hidden="true" />
              <span className="asc-toggle-label">{toggle.label}</span>
              <span className="asc-toggle-state">{toggle.isOn ? 'ON' : 'OFF'}</span>
            </button>
          );
        })}
      </div>

      {/* Global ASC Configuration Strip (Astro Modes, Sensors, Residents) */}
      {hasConfigStrip && (
        <div className="asc-config-strip">
          {(meta.astroModeMorning || meta.astroModeEvening) && (
            <span className="asc-cfg-tag" title="Astro modes (Morning / Evening)">
              <Sunrise size={11} color="var(--accent-amber)" />
              Astro: {meta.astroModeMorning || '—'} / {meta.astroModeEvening || '—'}
            </span>
          )}
          {meta.twilightDevice && (
            <span className="asc-cfg-tag" title="Configured Twilight / Astro device">
              <Sun size={11} color="var(--accent-amber)" />
              {meta.twilightDevice}
            </span>
          )}
          {meta.residentsDev && (
            <span className="asc-cfg-tag" title="Configured RESIDENTS device">
              <Users size={11} color="var(--accent-emerald)" />
              {meta.residentsDev.split(':')[0]}
            </span>
          )}
          {meta.tempSensor && (
            <span className="asc-cfg-tag" title="Configured outdoor temperature sensor">
              <Thermometer size={11} color="var(--accent-sky)" />
              {meta.tempSensor.split(':')[0]}
            </span>
          )}
          {meta.windSensor && (
            <span className="asc-cfg-tag" title="Configured wind protection sensor">
              <Wind size={11} color="var(--accent-sky)" />
              {meta.windSensor.split(':')[0]}
            </span>
          )}
          {meta.rainSensor && (
            <span className="asc-cfg-tag" title="Configured rain sensor">
              <CloudRain size={11} color="var(--accent-sky)" />
              {meta.rainSensor.split(':')[0]}
            </span>
          )}
          {meta.freezeTemp && (
            <span className="asc-cfg-tag tabular" title="Anti-freeze threshold temperature">
              <Snowflake size={11} color="var(--accent-sky)" />
              Freeze ≤ {meta.freezeTemp}°C
            </span>
          )}
          {meta.autoComfort && (
            <span className="asc-cfg-tag" title="Comfort open mode">
              <Shield size={11} color="var(--text-secondary)" />
              Comfort: {meta.autoComfort}
            </span>
          )}
        </div>
      )}

      {/* ASC Configuration and Information Summary Table */}
      {meta.shutters.length === 0 ? (
        <div className="asc-empty">
          No ASC-controlled shutters discovered yet. Assign{' '}
          <code className="mono">attr &lt;shutter&gt; ASC 1</code> or{' '}
          <code className="mono">2</code> in FHEM and click Sync.
        </div>
      ) : (
        <>
          <div className="asc-table-wrap">
            <table className="asc-table" aria-label="ASC Shutter Summary">
              <thead>
                <tr>
                  <th>Shutter</th>
                  <th>Pos</th>
                  <th>Drive Up</th>
                  <th>Drive Down</th>
                  <th>Shading</th>
                  <th>Last Drive</th>
                  <th style={{ textAlign: 'right' }}>ASC</th>
                </tr>
              </thead>
              <tbody>
                {meta.shutters.map((shutter) => {
                  const shadingBadge = getShadingBadge(shutter.shadingStatus);
                  return (
                    <tr
                      key={shutter.name}
                      className={!shutter.ascEnabled ? 'is-disabled-row' : ''}
                    >
                      <td>
                        <div className="asc-shutter-cell">
                          {shutter.existsInStore && onInspect ? (
                            <button
                              type="button"
                              className="asc-shutter-link"
                              onClick={() => onInspect(shutter.name)}
                              title={`Inspect ${shutter.name}`}
                            >
                              {shutter.alias}
                            </button>
                          ) : (
                            <span className="asc-shutter-name">{shutter.alias}</span>
                          )}
                          <div className="asc-shutter-sub">
                            {shutter.room && <span>{shutter.room}</span>}
                            {shutter.windowOpen && (
                              <span
                                className="asc-flag-badge warn"
                                title={`Window open (${shutter.windowRec || 'contact'})`}
                              >
                                <DoorOpen size={10} />
                                Open
                              </span>
                            )}
                            {shutter.isLocked && (
                              <span
                                className="asc-flag-badge critical"
                                title={`Lockout: ${shutter.lockOut || 'active'}`}
                              >
                                <Lock size={10} />
                                {shutter.lockOut || 'Locked'}
                              </span>
                            )}
                            {shutter.partyMode && (
                              <span className="asc-flag-badge info" title="Party mode enabled on shutter">
                                Party
                              </span>
                            )}
                            {shutter.antiFreeze &&
                              shutter.antiFreeze.toLowerCase() !== 'off' && (
                                <span
                                  className="asc-flag-badge info"
                                  title={`Anti-freeze: ${shutter.antiFreeze}`}
                                >
                                  <Snowflake size={10} />
                                </span>
                              )}
                          </div>
                        </div>
                      </td>

                      <td>
                        <div className="asc-pos-cell tabular">
                          <div className="asc-pos-bar" aria-hidden="true">
                            <div
                              className="asc-pos-fill"
                              style={{ width: `${shutter.openPercent}%` }}
                            />
                          </div>
                          <span>{shutter.openPercent}%</span>
                        </div>
                      </td>

                      <td className="tabular">
                        <div className="asc-time-cell">
                          <span className="asc-time-main">
                            <Sunrise size={11} color="var(--accent-amber)" />
                            {shutter.driveUp || '—'}
                          </span>
                          {(shutter.modeUp || shutter.privacyUp) && (
                            <span className="asc-time-sub">
                              {shutter.modeUp || ''}
                              {shutter.modeUp && shutter.privacyUp ? ' · ' : ''}
                              {shutter.privacyUp ? `Priv ${shutter.privacyUp}` : ''}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="tabular">
                        <div className="asc-time-cell">
                          <span className="asc-time-main">
                            <Sunset size={11} color="var(--accent-orange)" />
                            {shutter.driveDown || shutter.nextAstroEvent || '—'}
                          </span>
                          {(shutter.modeDown || shutter.privacyDown) && (
                            <span className="asc-time-sub">
                              {shutter.modeDown || ''}
                              {shutter.modeDown && shutter.privacyDown ? ' · ' : ''}
                              {shutter.privacyDown ? `Priv ${shutter.privacyDown}` : ''}
                            </span>
                          )}
                        </div>
                      </td>

                      <td>
                        <span
                          className={`pill asc-mini-pill ${shadingBadge.className}`}
                          title={
                            shutter.shadingRaw ||
                            (shutter.shadingMode
                              ? `Shading mode: ${shutter.shadingMode}`
                              : 'No shading telemetry')
                          }
                        >
                          {shadingBadge.label}
                        </span>
                      </td>

                      <td>
                        <span
                          className="asc-last-drive"
                          title={shutter.lastDrive || 'No drive recorded'}
                        >
                          {shutter.lastDrive || '—'}
                        </span>
                      </td>

                      <td style={{ textAlign: 'right' }}>
                        {meta.supportsShutterEnableToggle ? (
                          <button
                            type="button"
                            className={`asc-row-toggle ${shutter.ascEnabled ? 'is-on' : ''}`}
                            onClick={() =>
                              onCommand(device.name, 'shutterASCenableToggle', shutter.name)
                            }
                            title={`Toggle ASC control for ${shutter.alias} (${shutter.name})`}
                          >
                            {shutter.ascEnabled ? 'On' : 'Off'}
                          </button>
                        ) : (
                          <span
                            className={`pill asc-mini-pill ${
                              shutter.ascEnabled ? 'pill-good' : ''
                            }`}
                          >
                            {shutter.ascEnabled ? 'On' : 'Off'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Stacked Cards View (<= 640px default) */}
          <div className="asc-mobile-cards" aria-label="ASC Shutter Summary (mobile view)">
            {meta.shutters.map((shutter) => {
              const shadingBadge = getShadingBadge(shutter.shadingStatus);
              return (
                <div
                  key={shutter.name}
                  className={`asc-mobile-card${!shutter.ascEnabled ? ' is-disabled-row' : ''}`}
                >
                  <div className="asc-mobile-head">
                    <div className="asc-mobile-title-wrap">
                      {shutter.existsInStore && onInspect ? (
                        <button
                          type="button"
                          className="asc-shutter-link"
                          onClick={() => onInspect(shutter.name)}
                          title={`Inspect ${shutter.name}`}
                        >
                          {shutter.alias}
                        </button>
                      ) : (
                        <span className="asc-shutter-name">{shutter.alias}</span>
                      )}
                      <div className="asc-shutter-sub">
                        {shutter.room && <span>{shutter.room}</span>}
                        {shutter.windowOpen && (
                          <span
                            className="asc-flag-badge warn"
                            title={`Window open (${shutter.windowRec || 'contact'})`}
                          >
                            <DoorOpen size={10} />
                            Open
                          </span>
                        )}
                        {shutter.isLocked && (
                          <span
                            className="asc-flag-badge critical"
                            title={`Lockout: ${shutter.lockOut || 'active'}`}
                          >
                            <Lock size={10} />
                            {shutter.lockOut || 'Locked'}
                          </span>
                        )}
                        {shutter.partyMode && (
                          <span
                            className="asc-flag-badge info"
                            title="Party mode enabled on shutter"
                          >
                            Party
                          </span>
                        )}
                        {shutter.antiFreeze &&
                          shutter.antiFreeze.toLowerCase() !== 'off' && (
                            <span
                              className="asc-flag-badge info"
                              title={`Anti-freeze: ${shutter.antiFreeze}`}
                            >
                              <Snowflake size={10} />
                            </span>
                          )}
                      </div>
                    </div>

                    {meta.supportsShutterEnableToggle ? (
                      <button
                        type="button"
                        className={`asc-row-toggle ${shutter.ascEnabled ? 'is-on' : ''}`}
                        onClick={() =>
                          onCommand(device.name, 'shutterASCenableToggle', shutter.name)
                        }
                        title={`Toggle ASC control for ${shutter.alias} (${shutter.name})`}
                      >
                        {shutter.ascEnabled ? 'On' : 'Off'}
                      </button>
                    ) : (
                      <span
                        className={`pill asc-mini-pill ${
                          shutter.ascEnabled ? 'pill-good' : ''
                        }`}
                      >
                        {shutter.ascEnabled ? 'On' : 'Off'}
                      </span>
                    )}
                  </div>

                  <div className="asc-mobile-pos-row">
                    <div className="asc-pos-cell tabular" style={{ flex: 1, minWidth: 0 }}>
                      <div className="asc-pos-bar asc-pos-bar-fluid" aria-hidden="true">
                        <div
                          className="asc-pos-fill"
                          style={{ width: `${shutter.openPercent}%` }}
                        />
                      </div>
                      <span>{shutter.openPercent}%</span>
                    </div>
                    <span
                      className={`pill asc-mini-pill ${shadingBadge.className}`}
                      title={
                        shutter.shadingRaw ||
                        (shutter.shadingMode
                          ? `Shading mode: ${shutter.shadingMode}`
                          : 'No shading telemetry')
                      }
                    >
                      {shadingBadge.label}
                    </span>
                  </div>

                  <div className="asc-mobile-grid tabular">
                    <div className="asc-mobile-field">
                      <span className="asc-mobile-key">Drive Up</span>
                      <span className="asc-time-main">
                        <Sunrise size={11} color="var(--accent-amber)" />
                        {shutter.driveUp || '—'}
                      </span>
                      {(shutter.modeUp || shutter.privacyUp) && (
                        <span className="asc-time-sub">
                          {shutter.modeUp || ''}
                          {shutter.modeUp && shutter.privacyUp ? ' · ' : ''}
                          {shutter.privacyUp ? `Priv ${shutter.privacyUp}` : ''}
                        </span>
                      )}
                    </div>

                    <div className="asc-mobile-field">
                      <span className="asc-mobile-key">Drive Down</span>
                      <span className="asc-time-main">
                        <Sunset size={11} color="var(--accent-orange)" />
                        {shutter.driveDown || shutter.nextAstroEvent || '—'}
                      </span>
                      {(shutter.modeDown || shutter.privacyDown) && (
                        <span className="asc-time-sub">
                          {shutter.modeDown || ''}
                          {shutter.modeDown && shutter.privacyDown ? ' · ' : ''}
                          {shutter.privacyDown ? `Priv ${shutter.privacyDown}` : ''}
                        </span>
                      )}
                    </div>

                    {shutter.lastDrive && (
                      <div className="asc-mobile-field is-wide">
                        <span className="asc-mobile-key">Last Drive</span>
                        <span className="asc-mobile-last-drive">
                          {shutter.lastDrive}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Subtle ASC Master State Footnote */}
      <div className="asc-footer">
        <div className="asc-footer-meta">
          <span>
            Status: <strong>{meta.state}</strong>
          </span>
          <span className="tabular">
            {meta.openCount} open · {meta.closedCount} closed
          </span>
        </div>

        {meta.shutters.length > 0 && (
          <button
            type="button"
            className="rg-view-toggle"
            onClick={() =>
              setMobileLayout((prev) => (prev === 'cards' ? 'table' : 'cards'))
            }
            title={
              mobileLayout === 'cards'
                ? 'Switch to scrollable table layout'
                : 'Switch to mobile card layout'
            }
            aria-pressed={mobileLayout === 'table'}
          >
            {mobileLayout === 'cards' ? (
              <>
                <Table2 size={12} />
                <span>Table</span>
              </>
            ) : (
              <>
                <LayoutList size={12} />
                <span>Cards</span>
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
}
