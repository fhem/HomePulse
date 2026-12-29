import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  CloudSun,
  Lightbulb,
  Pin,
  Plus,
  RotateCcw,
  Search,
  Thermometer,
  Users,
  X,
} from 'lucide-react';
import { resolveEffectiveWidgetType } from '../../lib/fhem/widgetMapper';
import { useDeviceStore } from '../../store/useDeviceStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { FhemDevice, IndoorClimateTempSource } from '../../types/fhem';

interface DashboardCustomizeModalProps {
  open: boolean;
  onClose: () => void;
  visibleDevices: FhemDevice[];
  matchedResidentIds: string[];
  matchedWeatherOutdoorIds: string[];
}

export function DashboardCustomizeModal({
  open,
  onClose,
  visibleDevices,
  matchedResidentIds,
  matchedWeatherOutdoorIds,
}: DashboardCustomizeModalProps) {
  const deviceIds = useDeviceStore((s) => s.deviceIds);
  const dashboardDevices = useSettingsStore((s) => s.dashboardDevices);
  const dashboardShowResidents = useSettingsStore(
    (s) => s.dashboardShowResidents
  );
  const dashboardShowWeatherOutdoor = useSettingsStore(
    (s) => s.dashboardShowWeatherOutdoor
  );
  const dashboardShowActive = useSettingsStore((s) => s.dashboardShowActive);
  const indoorClimateTempSource = useSettingsStore(
    (s) => s.indoorClimateTempSource
  );
  const widgetTypeOverrides = useSettingsStore((s) => s.widgetTypeOverrides);
  const toggleDashboardDevice = useSettingsStore(
    (s) => s.toggleDashboardDevice
  );
  const moveDashboardDevice = useSettingsStore((s) => s.moveDashboardDevice);
  const clearDashboardDevices = useSettingsStore(
    (s) => s.clearDashboardDevices
  );
  const setDashboardSectionVisibility = useSettingsStore(
    (s) => s.setDashboardSectionVisibility
  );
  const setIndoorClimateTempSource = useSettingsStore(
    (s) => s.setIndoorClimateTempSource
  );
  const resetDashboardDefaults = useSettingsStore(
    (s) => s.resetDashboardDefaults
  );

  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'pinned' | 'available'>(
    'all'
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const residentSet = useMemo(
    () => new Set(matchedResidentIds),
    [matchedResidentIds]
  );
  const weatherSet = useMemo(
    () => new Set(matchedWeatherOutdoorIds),
    [matchedWeatherOutdoorIds]
  );
  const pinnedLowerSet = useMemo(
    () => new Set(dashboardDevices.map((d) => d.trim().toLowerCase())),
    [dashboardDevices]
  );

  const lowerToDevice = useMemo(() => {
    const devicesMap = useDeviceStore.getState().devices;
    const map = new Map<string, FhemDevice>();
    for (const id of deviceIds) {
      const dev = devicesMap[id];
      if (dev) {
        map.set(dev.name.trim().toLowerCase(), dev);
      }
    }
    return map;
  }, [deviceIds]);

  const visibleLowerSet = useMemo(
    () => new Set(visibleDevices.map((d) => d.name.trim().toLowerCase())),
    [visibleDevices]
  );

  const filteredDevices = useMemo(() => {
    const q = query.trim().toLowerCase();
    return visibleDevices
      .filter((dev) => {
        const isPinned = pinnedLowerSet.has(dev.name.trim().toLowerCase());
        if (filterMode === 'pinned' && !isPinned) return false;
        if (filterMode === 'available' && isPinned) return false;
        if (!q) return true;
        const effType = resolveEffectiveWidgetType(dev, widgetTypeOverrides);
        return (
          dev.alias.toLowerCase().includes(q) ||
          dev.name.toLowerCase().includes(q) ||
          dev.type.toLowerCase().includes(q) ||
          effType.toLowerCase().includes(q) ||
          dev.rooms.some((r) => r.toLowerCase().includes(q))
        );
      })
      .sort((a, b) =>
        a.alias.localeCompare(b.alias, undefined, { sensitivity: 'base' })
      );
  }, [
    visibleDevices,
    pinnedLowerSet,
    filterMode,
    query,
    widgetTypeOverrides,
  ]);

  if (!open) return null;

  const isCustomConfig =
    dashboardDevices.length > 0 ||
    !dashboardShowResidents ||
    !dashboardShowWeatherOutdoor ||
    !dashboardShowActive;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dashboard-customize-title"
      onClick={onClose}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ minWidth: 0 }}>
            <h2
              id="dashboard-customize-title"
              style={{
                margin: 0,
                fontSize: 17,
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <Pin size={16} color="var(--accent-sky)" />
              Customize Dashboard
            </h2>
            <div
              style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}
            >
              Configure automatic overview sections and explicitly pin any FHEM
              device to Home Overview.
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              flexShrink: 0,
            }}
          >
            {isCustomConfig && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={resetDashboardDefaults}
                title="Restore default dashboard sections and clear pinned devices"
              >
                <RotateCcw size={12} />
                Reset
              </button>
            )}
            <button
              type="button"
              className="btn btn-icon"
              onClick={onClose}
              aria-label="Close customize dashboard dialog"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="modal-body">
          {/* Automatic Dashboard Sections */}
          <section className="dash-custom-section">
            <h3 className="dash-custom-heading">Automatic Sections</h3>
            <div className="dash-toggle-list">
              <label className="dash-toggle-row">
                <input
                  type="checkbox"
                  checked={dashboardShowResidents}
                  onChange={(e) =>
                    setDashboardSectionVisibility({
                      dashboardShowResidents: e.target.checked,
                    })
                  }
                />
                <Users size={15} color="var(--accent-emerald)" />
                <div className="dash-toggle-text">
                  <span className="dash-toggle-title">
                    Residents &amp; Roommates
                  </span>
                  <span className="dash-toggle-sub">
                    Show all RESIDENTS, ROOMMATE, and GUEST presence devices
                  </span>
                </div>
                <span className="pill tabular" style={{ padding: '2px 8px', fontSize: 11 }}>
                  {matchedResidentIds.length}
                </span>
              </label>

              <label className="dash-toggle-row">
                <input
                  type="checkbox"
                  checked={dashboardShowWeatherOutdoor}
                  onChange={(e) =>
                    setDashboardSectionVisibility({
                      dashboardShowWeatherOutdoor: e.target.checked,
                    })
                  }
                />
                <CloudSun size={15} color="var(--accent-sky)" />
                <div className="dash-toggle-text">
                  <span className="dash-toggle-title">
                    Weather &amp; Outdoor Temperature
                  </span>
                  <span className="dash-toggle-sub">
                    Show weather forecasts, weather stations, and outdoor
                    temperature sensors
                  </span>
                </div>
                <span className="pill tabular" style={{ padding: '2px 8px', fontSize: 11 }}>
                  {matchedWeatherOutdoorIds.length}
                </span>
              </label>

              <label className="dash-toggle-row">
                <input
                  type="checkbox"
                  checked={dashboardShowActive}
                  onChange={(e) =>
                    setDashboardSectionVisibility({
                      dashboardShowActive: e.target.checked,
                    })
                  }
                />
                <Lightbulb size={15} color="var(--accent-amber)" />
                <div className="dash-toggle-text">
                  <span className="dash-toggle-title">
                    Currently Active Lights &amp; Switches
                  </span>
                  <span className="dash-toggle-sub">
                    Quick controls for lamps, dimmers, and switches that are
                    currently turned on
                  </span>
                </div>
              </label>

              <div className="dash-toggle-row" style={{ cursor: 'default' }}>
                <Thermometer size={15} color="var(--accent-sky)" />
                <div className="dash-toggle-text">
                  <span className="dash-toggle-title">
                    Indoor Climate Overview Widget
                  </span>
                  <span className="dash-toggle-sub">
                    Temperature sources averaged in the Home Dashboard Indoor
                    Climate card
                  </span>
                </div>
                <select
                  className="field-select"
                  aria-label="Indoor Climate overview temperature source"
                  style={{ height: 30, fontSize: 12, width: 'auto', minWidth: 190 }}
                  value={indoorClimateTempSource}
                  onChange={(e) =>
                    setIndoorClimateTempSource(
                      e.target.value as IndoorClimateTempSource
                    )
                  }
                >
                  <option value="thermostats_only">
                    Thermostats only (Default)
                  </option>
                  <option value="all_indoor_sensors">
                    All indoor sensors
                  </option>
                </select>
              </div>
            </div>
          </section>

          {/* Explicitly Pinned Devices (ordered) */}
          <section className="dash-custom-section">
            <div className="dash-custom-bar">
              <h3 className="dash-custom-heading" style={{ margin: 0 }}>
                Pinned Devices ({dashboardDevices.length})
              </h3>
              {dashboardDevices.length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={clearDashboardDevices}
                >
                  Clear All
                </button>
              )}
            </div>

            {dashboardDevices.length === 0 ? (
              <div className="dash-empty-note">
                No devices pinned yet. Add devices below or click the pin icon
                on any device card to show it permanently on Home Overview.
              </div>
            ) : (
              <div className="dash-pinned-list">
                {dashboardDevices.map((rawName, idx) => {
                  const key = rawName.trim().toLowerCase();
                  const dev = lowerToDevice.get(key);
                  const isVisible = visibleLowerSet.has(key);
                  const inAutoResidents =
                    dashboardShowResidents && dev && residentSet.has(dev.name);
                  const inAutoWeather =
                    dashboardShowWeatherOutdoor &&
                    dev &&
                    weatherSet.has(dev.name);

                  return (
                    <div key={rawName} className="dash-pinned-row">
                      <div className="vis-device-info">
                        <span className="vis-device-alias">
                          {dev ? dev.alias : rawName}
                        </span>
                        <span className="vis-device-meta">
                          <span className="mono">{dev ? dev.name : rawName}</span>
                          {dev && dev.rooms.length > 0
                            ? ` · ${dev.rooms.join(', ')}`
                            : ''}
                        </span>
                      </div>

                      <div className="dash-pinned-actions">
                        {inAutoResidents && (
                          <span
                            className="pill pill-good"
                            style={{ padding: '2px 7px', fontSize: 10.5 }}
                          >
                            In Residents
                          </span>
                        )}
                        {inAutoWeather && (
                          <span
                            className="pill pill-accent"
                            style={{ padding: '2px 7px', fontSize: 10.5 }}
                          >
                            In Weather
                          </span>
                        )}
                        {!isVisible && (
                          <span
                            className="pill pill-warn"
                            style={{ padding: '2px 7px', fontSize: 10.5 }}
                          >
                            {dev ? 'Hidden' : 'Not synced'}
                          </span>
                        )}
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ padding: '3px 6px' }}
                          disabled={idx === 0}
                          onClick={() => moveDashboardDevice(rawName, 'up')}
                          title="Move up"
                          aria-label={`Move ${dev ? dev.alias : rawName} up`}
                        >
                          <ChevronUp size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ padding: '3px 6px' }}
                          disabled={idx === dashboardDevices.length - 1}
                          onClick={() => moveDashboardDevice(rawName, 'down')}
                          title="Move down"
                          aria-label={`Move ${dev ? dev.alias : rawName} down`}
                        >
                          <ChevronDown size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ padding: '3px 6px' }}
                          onClick={() => toggleDashboardDevice(rawName)}
                          title="Unpin from Dashboard"
                          aria-label={`Remove ${dev ? dev.alias : rawName} from Dashboard`}
                        >
                          <X size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Add / Pick Devices */}
          <section className="dash-custom-section">
            <div className="dash-custom-bar">
              <h3 className="dash-custom-heading" style={{ margin: 0 }}>
                Add Devices ({filteredDevices.length})
              </h3>
              <div className="dash-filter-pills">
                {(['all', 'available', 'pinned'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={`btn btn-sm ${
                      filterMode === mode ? 'btn-primary' : ''
                    }`}
                    onClick={() => setFilterMode(mode)}
                  >
                    {mode === 'all'
                      ? 'All'
                      : mode === 'available'
                        ? 'Available'
                        : 'Pinned'}
                  </button>
                ))}
              </div>
            </div>

            <div className="vis-search-wrap" style={{ width: '100%' }}>
              <Search size={13} className="vis-search-icon" />
              <input
                type="search"
                className="field-input vis-search-input"
                style={{ width: '100%' }}
                placeholder="Search devices by alias, FHEM name, room, or widget…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Filter devices to pin to dashboard"
              />
            </div>

            {filteredDevices.length === 0 ? (
              <div className="dash-empty-note">
                No visible devices match the current filter.
              </div>
            ) : (
              <div className="vis-device-list" style={{ maxHeight: 280 }}>
                {filteredDevices.map((dev) => {
                  const isPinned = pinnedLowerSet.has(
                    dev.name.trim().toLowerCase()
                  );
                  const effType = resolveEffectiveWidgetType(
                    dev,
                    widgetTypeOverrides
                  );
                  const autoBadge =
                    dashboardShowResidents && residentSet.has(dev.name)
                      ? 'Auto · Residents'
                      : dashboardShowWeatherOutdoor && weatherSet.has(dev.name)
                        ? 'Auto · Weather'
                        : null;

                  return (
                    <div key={dev.name} className="vis-device-row">
                      <div className="vis-device-info">
                        <span className="vis-device-alias">{dev.alias}</span>
                        <span className="vis-device-meta">
                          <span className="mono">{dev.name}</span>
                          {dev.rooms.length > 0 && ` · ${dev.rooms.join(', ')}`}
                          {` · ${effType}`}
                        </span>
                      </div>

                      <div className="vis-device-actions">
                        {autoBadge && (
                          <span
                            className="pill"
                            style={{ padding: '2px 7px', fontSize: 10.5 }}
                          >
                            {autoBadge}
                          </span>
                        )}
                        <button
                          type="button"
                          className={`btn btn-sm ${isPinned ? 'btn-primary' : ''}`}
                          onClick={() => toggleDashboardDevice(dev.name)}
                        >
                          {isPinned ? <Check size={12} /> : <Plus size={12} />}
                          {isPinned ? 'Pinned' : 'Add'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
