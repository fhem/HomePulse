import { useMemo, useState } from 'react';
import {
  Activity,
  ChevronRight,
  CloudSun,
  DoorOpen,
  Flame,
  Lightbulb,
  LineChart,
  Pin,
  SlidersHorizontal,
  Thermometer,
  Users,
} from 'lucide-react';
import {
  computeIndoorClimateOverview,
  getNonIndoorClimateReason,
  selectDashboardDevices,
} from '../../lib/fhem/dashboard';
import { detectHomeExceptions } from '../../lib/fhem/exceptions';
import { computeVisibleInventory } from '../../lib/fhem/visibility';
import {
  findReadingValue,
  getDimmerMeta,
  getLampMeta,
  getOpenContactInfo,
  getSwitchMeta,
  getThermostatMeta,
  parseNumericReading,
  resolveEffectiveWidgetType,
} from '../../lib/fhem/widgetMapper';
import { useDeviceStore } from '../../store/useDeviceStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { DeviceCategory, PlotWidgetConfig } from '../../types/fhem';
import { DeviceGrid } from '../Devices/DeviceGrid';
import { DbLogPlotWidget } from '../Plots/DbLogPlotWidget';
import { PlotEditorModal } from '../Plots/PlotEditorModal';
import { AdventWreathWidget } from './AdventWreathWidget';
import { DashboardCustomizeModal } from './DashboardCustomizeModal';
import { ExceptionsPanel } from './ExceptionsPanel';

interface HomeDashboardProps {
  onSelectRoom: (room: string) => void;
  onSelectCategory: (category: DeviceCategory) => void;
  onOpenPlots: () => void;
  onCommand: (device: string, command: string, value: string) => void;
  onInspect: (deviceName: string) => void;
  onOpenHistory: (deviceName: string) => void;
}

export function HomeDashboard({
  onSelectRoom,
  onSelectCategory,
  onOpenPlots,
  onCommand,
  onInspect,
  onOpenHistory,
}: HomeDashboardProps) {
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [editingPlot, setEditingPlot] = useState<PlotWidgetConfig | null>(null);

  const devices = useDeviceStore((s) => s.devices);
  const deviceIds = useDeviceStore((s) => s.deviceIds);
  const baseVisibleDeviceIds = useDeviceStore((s) => s.visibleDeviceIds);
  const rooms = useDeviceStore((s) => s.rooms);
  const roomIndex = useDeviceStore((s) => s.roomIndex);
  const categoryIndex = useDeviceStore((s) => s.categoryIndex);
  const hiddenRooms = useSettingsStore((s) => s.hiddenRooms);
  const hiddenDevices = useSettingsStore((s) => s.hiddenDevices);
  const widgetTypeOverrides = useSettingsStore((s) => s.widgetTypeOverrides);
  const sensorKindOverrides = useSettingsStore((s) => s.sensorKindOverrides);
  const roomOverrides = useSettingsStore((s) => s.roomOverrides);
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
  const climateAlertIgnoredDevices = useSettingsStore(
    (s) => s.climateAlertIgnoredDevices
  );
  const toggleClimateAlertIgnoredDevice = useSettingsStore(
    (s) => s.toggleClimateAlertIgnoredDevice
  );
  const plotWidgets = useSettingsStore((s) => s.plotWidgets);
  const savePlotWidget = useSettingsStore((s) => s.savePlotWidget);
  const deletePlotWidget = useSettingsStore((s) => s.deletePlotWidget);
  const togglePlotOnDashboard = useSettingsStore(
    (s) => s.togglePlotOnDashboard
  );

  const dashboardPlots = useMemo(
    () => plotWidgets.filter((p) => p.showOnDashboard),
    [plotWidgets]
  );

  const summary = useMemo(() => {
    const inventory = computeVisibleInventory(
      devices,
      deviceIds,
      baseVisibleDeviceIds,
      rooms,
      roomIndex,
      categoryIndex,
      {
        hiddenRooms,
        hiddenDevices,
        widgetTypeOverrides,
        sensorKindOverrides,
        roomOverrides,
      }
    );

    const visibleDevices = inventory.visibleDeviceIds
      .map((id) => inventory.visibleDevicesMap[id])
      .filter(Boolean);

    const exceptions = detectHomeExceptions(
      inventory.visibleDevicesMap,
      widgetTypeOverrides,
      sensorKindOverrides,
      climateAlertIgnoredDevices
    );
    const ignoredClimateSet = new Set(
      climateAlertIgnoredDevices
        .map((name) => name.trim().toLowerCase())
        .filter(Boolean)
    );

    const activeLightAndSwitchIds: string[] = [];
    let totalControllablePower = 0;
    let totalWatts = 0;
    const openContactAliases: string[] = [];
    let offlineCount = 0;

    for (const dev of visibleDevices) {
      const effectiveType = resolveEffectiveWidgetType(dev, widgetTypeOverrides);
      if (effectiveType === 'lamp') {
        totalControllablePower += 1;
        const meta = getLampMeta(dev);
        if (meta.isOn) activeLightAndSwitchIds.push(dev.name);
        if (meta.powerWatts !== null) totalWatts += meta.powerWatts;
      } else if (effectiveType === 'switch') {
        totalControllablePower += 1;
        const meta = getSwitchMeta(dev);
        if (meta.isOn) activeLightAndSwitchIds.push(dev.name);
        if (meta.powerWatts !== null) totalWatts += meta.powerWatts;
      } else if (effectiveType === 'dimmer' && dev.category !== 'shading') {
        totalControllablePower += 1;
        const meta = getDimmerMeta(dev);
        if (meta.isOn) activeLightAndSwitchIds.push(dev.name);
      }

      const contactInfo = getOpenContactInfo(
        dev,
        effectiveType,
        sensorKindOverrides[dev.name]
      );
      if (contactInfo.isOpen) {
        openContactAliases.push(
          contactInfo.contactState === 'tilted'
            ? `${dev.alias} (tilted)`
            : dev.alias
        );
      }

      const lwt = findReadingValue(dev.readings, ['Activity', 'availability', 'LWT']);
      const reachable = findReadingValue(dev.readings, ['reachable', 'connected']);
      if (
        (lwt && ['dead', 'offline'].includes(lwt.reading.value.toLowerCase())) ||
        (reachable && ['0', 'false'].includes(reachable.reading.value.toLowerCase()))
      ) {
        offlineCount += 1;
      }
    }

    const indoorClimate = computeIndoorClimateOverview({
      visibleDevices,
      widgetTypeOverrides,
      sensorKindOverrides,
      climateAlertIgnoredDevices,
      tempSource: indoorClimateTempSource,
    });
    const avgTemp = indoorClimate.avgTemp;
    const heatingCount = indoorClimate.heatingCount;

    // Room summary tiles (visible rooms only)
    const roomSummaries = inventory.visibleRooms.map((room) => {
      const ids = inventory.visibleRoomIndex[room] ?? [];
      let onCount = 0;
      let temp: number | null = null;
      let isHeating = false;
      const roomExceptionCount = exceptions.filter((ex) =>
        ex.rooms.includes(room)
      ).length;

      for (const id of ids) {
        const d = devices[id];
        if (!d) continue;
        const effType = resolveEffectiveWidgetType(d, widgetTypeOverrides);
        if (effType === 'lamp' && getLampMeta(d).isOn) onCount += 1;
        if (effType === 'switch' && getSwitchMeta(d).isOn) onCount += 1;
        if (
          effType === 'dimmer' &&
          d.category !== 'shading' &&
          getDimmerMeta(d).isOn
        ) {
          onCount += 1;
        }
        if (effType === 'thermostat') {
          const tm = getThermostatMeta(d);
          if (
            temp === null &&
            tm.currentTemp !== null &&
            getNonIndoorClimateReason(d, effType) === null &&
            !ignoredClimateSet.has(d.name.trim().toLowerCase())
          ) {
            temp = tm.currentTemp;
          }
          if (tm.valvePercent !== null && tm.valvePercent >= 10) isHeating = true;
        } else if (
          temp === null &&
          effType === 'sensor' &&
          getNonIndoorClimateReason(
            d,
            effType,
            sensorKindOverrides[d.name]
          ) === null &&
          !ignoredClimateSet.has(d.name.trim().toLowerCase())
        ) {
          const tr = findReadingValue(d.readings, ['measured-temp', 'temperature']);
          const n = parseNumericReading(tr?.reading.value);
          if (n !== null) temp = n;
        }
      }

      return {
        room,
        count: ids.length,
        onCount,
        temp,
        isHeating,
        roomExceptionCount,
      };
    });

    const activeCount = activeLightAndSwitchIds.length;
    const dashboard = selectDashboardDevices({
      visibleDevices,
      visibleDevicesMap: inventory.visibleDevicesMap,
      widgetTypeOverrides,
      sensorKindOverrides,
      dashboardDevices,
      showResidents: dashboardShowResidents,
      showWeatherOutdoor: dashboardShowWeatherOutdoor,
      showActive: dashboardShowActive,
      activeCandidateIds: activeLightAndSwitchIds,
      maxActiveDevices: 6,
    });

    return {
      visibleDevices,
      exceptions,
      dashboard,
      activeCount,
      totalControllablePower,
      totalWatts,
      avgTemp,
      heatingCount,
      openContacts: openContactAliases.length,
      openContactAliases,
      offlineCount,
      totalDevices: visibleDevices.length,
      visibleRoomCount: inventory.visibleRooms.length,
      hiddenDeviceCount: inventory.hiddenDeviceCount,
      roomSummaries,
    };
  }, [
    devices,
    deviceIds,
    baseVisibleDeviceIds,
    rooms,
    roomIndex,
    categoryIndex,
    hiddenRooms,
    hiddenDevices,
    widgetTypeOverrides,
    sensorKindOverrides,
    roomOverrides,
    dashboardDevices,
    dashboardShowResidents,
    dashboardShowWeatherOutdoor,
    dashboardShowActive,
    indoorClimateTempSource,
    climateAlertIgnoredDevices,
  ]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Home Overview</h1>
          <p className="page-subtitle">
            Compact status &amp; live exceptions across {summary.totalDevices} devices in{' '}
            {summary.visibleRoomCount} rooms
            {summary.hiddenDeviceCount > 0 ? ` · ${summary.hiddenDeviceCount} hidden` : ''}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => setCustomizeOpen(true)}
          title="Configure dashboard sections and pin devices to Home Overview"
        >
          <SlidersHorizontal size={13} />
          Customize
          {summary.dashboard.resolvedPinnedIds.length > 0 && (
            <span className="pill pill-accent tabular" style={{ padding: '0 6px', fontSize: 11 }}>
              {summary.dashboard.resolvedPinnedIds.length}
            </span>
          )}
        </button>
      </div>

      {/* Compact Status KPI Strip */}
      <section className="kpi-grid" aria-label="Home Status Summary">
        <button
          type="button"
          className="kpi-card"
          onClick={() => onSelectCategory('lighting')}
        >
          <div className="kpi-top">
            <span>Active Lights &amp; Switches</span>
            <Lightbulb
              size={16}
              color={
                summary.activeCount > 0 ? 'var(--accent-amber)' : 'var(--text-muted)'
              }
            />
          </div>
          <div className="kpi-value tabular">
            {summary.activeCount}{' '}
            <span style={{ fontSize: 15, fontWeight: 500, color: 'var(--text-muted)' }}>
              / {summary.totalControllablePower}
            </span>
          </div>
          <div className="kpi-meta tabular">
            {summary.totalWatts > 0
              ? `Measured load: ${summary.totalWatts.toFixed(0)} W`
              : 'Tap to inspect lighting'}
          </div>
        </button>

        <button
          type="button"
          className="kpi-card"
          onClick={() => onSelectCategory('climate')}
          title={
            indoorClimateTempSource === 'all_indoor_sensors'
              ? 'Average temperature across thermostats and indoor sensors'
              : 'Average temperature across thermostats only'
          }
        >
          <div className="kpi-top">
            <span>Indoor Climate</span>
            <Thermometer size={16} color="var(--accent-sky)" />
          </div>
          <div className="kpi-value tabular">
            {summary.avgTemp !== null ? `${summary.avgTemp.toFixed(1)} °C` : '—'}
          </div>
          <div className="kpi-meta tabular">
            {summary.heatingCount > 0
              ? `${summary.heatingCount} thermostat${summary.heatingCount > 1 ? 's' : ''} heating`
              : 'All valves idle'}
          </div>
        </button>

        <button
          type="button"
          className="kpi-card"
          onClick={() => onSelectCategory('security')}
        >
          <div className="kpi-top">
            <span>Doors &amp; Windows</span>
            <DoorOpen
              size={16}
              color={
                summary.openContacts > 0 ? 'var(--accent-amber)' : 'var(--accent-emerald)'
              }
            />
          </div>
          <div
            className="kpi-value tabular"
            style={{
              color:
                summary.openContacts > 0
                  ? 'var(--accent-amber)'
                  : undefined,
            }}
          >
            {summary.openContacts > 0 ? `${summary.openContacts} Open` : 'All Closed'}
          </div>
          <div className="kpi-meta">
            {summary.openContacts > 0
              ? summary.openContactAliases.length <= 2
                ? summary.openContactAliases.join(', ')
                : `${summary.openContactAliases.slice(0, 2).join(', ')} +${summary.openContactAliases.length - 2} more`
              : 'Perimeter secured'}
          </div>
        </button>

        <button
          type="button"
          className="kpi-card"
          onClick={() => onSelectCategory('sensors')}
        >
          <div className="kpi-top">
            <span>System Health</span>
            <Activity
              size={16}
              color={
                summary.offlineCount > 0 ? 'var(--accent-rose)' : 'var(--accent-emerald)'
              }
            />
          </div>
          <div className="kpi-value tabular">
            {summary.offlineCount === 0
              ? 'Healthy'
              : `${summary.offlineCount} Offline`}
          </div>
          <div className="kpi-meta tabular">
            {summary.exceptions.length === 0
              ? 'Zero open exceptions'
              : `${summary.exceptions.length} exception${summary.exceptions.length > 1 ? 's' : ''} flagged`}
          </div>
        </button>
      </section>

      {/* Seasonal Advent Wreath (1st Sunday of Advent through Dec 26) */}
      <AdventWreathWidget />

      {/* Exceptions Panel */}
      <ExceptionsPanel
        exceptions={summary.exceptions}
        onSelectDevice={onInspect}
        onSelectRoom={onSelectRoom}
        onIgnoreClimateDevice={toggleClimateAlertIgnoredDevice}
      />

      {/* Residents & Roommates */}
      {summary.dashboard.residentIds.length > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="group-heading">
            <Users size={13} color="var(--accent-emerald)" />
            <span>Residents &amp; Roommates</span>
            <span className="tabular">({summary.dashboard.residentIds.length})</span>
          </div>
          <DeviceGrid
            deviceIds={summary.dashboard.residentIds}
            showRoomBadge
            onCommand={onCommand}
            onInspect={onInspect}
            onOpenHistory={onOpenHistory}
          />
        </section>
      )}

      {/* Weather & Outdoor Temperature */}
      {summary.dashboard.weatherOutdoorIds.length > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="group-heading">
            <CloudSun size={13} color="var(--accent-sky)" />
            <span>Weather &amp; Outdoor</span>
            <span className="tabular">({summary.dashboard.weatherOutdoorIds.length})</span>
          </div>
          <DeviceGrid
            deviceIds={summary.dashboard.weatherOutdoorIds}
            showRoomBadge
            onCommand={onCommand}
            onInspect={onInspect}
            onOpenHistory={onOpenHistory}
          />
        </section>
      )}

      {/* Pinned DbLog History Plots */}
      {dashboardPlots.length > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="dash-section-head">
            <div className="group-heading" style={{ flex: 1 }}>
              <LineChart size={13} color="var(--accent-sky)" />
              <span>History Plots</span>
              <span className="tabular">({dashboardPlots.length})</span>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={onOpenPlots}
            >
              All Plots
            </button>
          </div>
          <div className="plot-grid">
            {dashboardPlots.map((plot) => (
              <DbLogPlotWidget
                key={plot.id}
                title={plot.title}
                subtitle={plot.room ? `Room: ${plot.room}` : undefined}
                series={plot.series}
                initialRange={plot.range}
                dbLogDeviceOverride={plot.dbLogDevice}
                heightVariant={plot.height ?? 'normal'}
                isPinnedOnDashboard={plot.showOnDashboard}
                onToggleDashboardPin={() => togglePlotOnDashboard(plot.id)}
                onEdit={() => setEditingPlot(plot)}
                onDelete={() => deletePlotWidget(plot.id)}
              />
            ))}
          </div>
        </section>
      )}

      {/* Explicitly Pinned Devices */}
      {summary.dashboard.pinnedIds.length > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="dash-section-head">
            <div className="group-heading" style={{ flex: 1 }}>
              <Pin size={13} color="var(--accent-sky)" />
              <span>Pinned Devices</span>
              <span className="tabular">({summary.dashboard.pinnedIds.length})</span>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setCustomizeOpen(true)}
            >
              Manage
            </button>
          </div>
          <DeviceGrid
            deviceIds={summary.dashboard.pinnedIds}
            showRoomBadge
            onCommand={onCommand}
            onInspect={onInspect}
            onOpenHistory={onOpenHistory}
          />
        </section>
      )}

      {/* Rooms Quick Jump */}
      {summary.roomSummaries.length > 0 && (
        <section className="panel">
          <div className="panel-header">
            <h2 className="panel-title">Rooms</h2>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Grouped by FHEM <span className="mono">room</span> attribute
            </span>
          </div>
          <div className="room-summary-grid">
            {summary.roomSummaries.map((r) => (
              <button
                key={r.room}
                type="button"
                className="room-summary-card"
                onClick={() => onSelectRoom(r.room)}
              >
                <div className="room-summary-top">
                  <span className="room-summary-name">{r.room}</span>
                  <ChevronRight size={15} color="var(--text-muted)" />
                </div>
                <div className="room-summary-stats tabular">
                  <span>{r.count} devices</span>
                  {r.temp !== null && (
                    <span>
                      · {r.temp.toFixed(1)}°C
                      {r.isHeating && (
                        <Flame
                          size={12}
                          color="var(--accent-orange)"
                          style={{ marginLeft: 3, verticalAlign: '-1px' }}
                        />
                      )}
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {r.onCount > 0 && (
                    <span className="pill pill-warn" style={{ padding: '2px 7px', fontSize: 11 }}>
                      {r.onCount} on
                    </span>
                  )}
                  {r.roomExceptionCount > 0 && (
                    <span className="pill pill-critical" style={{ padding: '2px 7px', fontSize: 11 }}>
                      {r.roomExceptionCount} alert
                    </span>
                  )}
                  {r.onCount === 0 && r.roomExceptionCount === 0 && (
                    <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      Nominal
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Currently Active Quick Controls */}
      {summary.dashboard.activeIds.length > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="group-heading">
            <span>Currently Active</span>
            <span className="tabular">({summary.dashboard.activeIds.length})</span>
          </div>
          <DeviceGrid
            deviceIds={summary.dashboard.activeIds}
            showRoomBadge
            onCommand={onCommand}
            onInspect={onInspect}
            onOpenHistory={onOpenHistory}
          />
        </section>
      )}

      <DashboardCustomizeModal
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        visibleDevices={summary.visibleDevices}
        matchedResidentIds={summary.dashboard.matchedResidentIds}
        matchedWeatherOutdoorIds={summary.dashboard.matchedWeatherOutdoorIds}
      />

      <PlotEditorModal
        open={editingPlot !== null}
        initialPlot={editingPlot}
        onSave={savePlotWidget}
        onClose={() => setEditingPlot(null)}
      />
    </div>
  );
}
