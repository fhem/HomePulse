import { useMemo, useState } from 'react';
import {
  Database,
  Flame,
  LineChart,
  Plus,
  Sparkles,
  Thermometer,
  Zap,
  CloudSun,
} from 'lucide-react';
import {
  discoverDbLogDevices,
  inferReadingUnit,
  listPlottableReadingsForDevice,
  PLOT_COLOR_PALETTE,
  resolveActiveDbLogDevice,
} from '../../lib/fhem/dblog';
import { isOutdoorDevice } from '../../lib/fhem/dashboard';
import {
  findReadingValue,
  resolveEffectiveWidgetType,
} from '../../lib/fhem/widgetMapper';
import { useDeviceStore } from '../../store/useDeviceStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type {
  FhemDevice,
  PlotSeriesConfig,
  PlotWidgetConfig,
} from '../../types/fhem';
import { DbLogPlotWidget } from './DbLogPlotWidget';
import { PlotEditorModal } from './PlotEditorModal';

interface QuickTemplate {
  key: string;
  label: string;
  description: string;
  icon: typeof Thermometer;
  plot: Omit<PlotWidgetConfig, 'id'>;
}

function buildQuickTemplates(
  devices: Record<string, FhemDevice>,
  visibleDeviceIds: readonly string[],
  widgetTypeOverrides: Record<string, FhemDevice['widgetType']>
): QuickTemplate[] {
  const visible = visibleDeviceIds
    .map((id) => devices[id])
    .filter((d): d is FhemDevice => Boolean(d));

  const templates: QuickTemplate[] = [];

  // 1. Indoor temperature comparison across thermostats & indoor sensors
  const indoorTempSeries: PlotSeriesConfig[] = [];
  for (const dev of visible) {
    if (indoorTempSeries.length >= 4) break;
    const eff = resolveEffectiveWidgetType(dev, widgetTypeOverrides);
    if (eff === 'weather' || isOutdoorDevice(dev)) continue;
    const tr = findReadingValue(dev.readings, ['measured-temp', 'temperature']);
    if (!tr) continue;
    indoorTempSeries.push({
      id: `${dev.name}:${tr.key}`,
      device: dev.name,
      reading: tr.key,
      label: dev.alias,
      color: PLOT_COLOR_PALETTE[indoorTempSeries.length % PLOT_COLOR_PALETTE.length],
      style: indoorTempSeries.length === 0 ? 'area' : 'line',
      yAxis: 'left',
      unit: '°C',
    });
  }
  if (indoorTempSeries.length >= 1) {
    templates.push({
      key: 'indoor-temps',
      label: 'Indoor Temperatures',
      description: `Compare ${indoorTempSeries.length} indoor temperature sensor${indoorTempSeries.length === 1 ? '' : 's'}`,
      icon: Thermometer,
      plot: {
        title: 'Indoor Temperatures',
        range: '24h',
        series: indoorTempSeries,
        showOnDashboard: true,
        height: 'normal',
      },
    });
  }

  // 2. Heating Detail (Measured + Target + Valve) for primary thermostat
  const primaryThermo = visible.find((dev) => {
    const eff = resolveEffectiveWidgetType(dev, widgetTypeOverrides);
    if (eff !== 'thermostat') return false;
    return (
      findReadingValue(dev.readings, ['measured-temp', 'temperature']) !== null &&
      findReadingValue(dev.readings, ['desired-temp', 'desiredTemperature']) !== null
    );
  });
  if (primaryThermo) {
    const m = findReadingValue(primaryThermo.readings, ['measured-temp', 'temperature'])!;
    const d = findReadingValue(primaryThermo.readings, ['desired-temp', 'desiredTemperature'])!;
    const v = findReadingValue(primaryThermo.readings, ['ValvePosition', 'valveposition', 'actuator']);
    const series: PlotSeriesConfig[] = [
      {
        id: `${primaryThermo.name}:${m.key}`,
        device: primaryThermo.name,
        reading: m.key,
        label: 'Measured',
        color: PLOT_COLOR_PALETTE[0],
        style: 'area',
        yAxis: 'left',
        unit: '°C',
      },
      {
        id: `${primaryThermo.name}:${d.key}`,
        device: primaryThermo.name,
        reading: d.key,
        label: 'Target',
        color: PLOT_COLOR_PALETTE[1],
        style: 'step',
        yAxis: 'left',
        unit: '°C',
      },
    ];
    if (v) {
      series.push({
        id: `${primaryThermo.name}:${v.key}`,
        device: primaryThermo.name,
        reading: v.key,
        label: 'Valve',
        color: PLOT_COLOR_PALETTE[5],
        style: 'step',
        yAxis: 'right',
        unit: '%',
      });
    }
    templates.push({
      key: 'heating-detail',
      label: `${primaryThermo.alias} Heating`,
      description: 'Measured vs. target temperature & radiator valve',
      icon: Flame,
      plot: {
        title: `${primaryThermo.alias} · Heating`,
        range: '24h',
        series,
        showOnDashboard: true,
        room: primaryThermo.rooms[0],
        height: 'normal',
      },
    });
  }

  // 3. Weather / Outdoor Temperature & Humidity
  const weatherDev = visible.find((dev) => {
    const eff = resolveEffectiveWidgetType(dev, widgetTypeOverrides);
    return (
      (eff === 'weather' || isOutdoorDevice(dev)) &&
      findReadingValue(dev.readings, ['temperature', 'outsideTemp', 'measured-temp']) !== null
    );
  });
  if (weatherDev) {
    const t = findReadingValue(weatherDev.readings, [
      'temperature',
      'outsideTemp',
      'measured-temp',
    ])!;
    const h = findReadingValue(weatherDev.readings, ['humidity', 'relHumidity']);
    const series: PlotSeriesConfig[] = [
      {
        id: `${weatherDev.name}:${t.key}`,
        device: weatherDev.name,
        reading: t.key,
        label: 'Outdoor Temp',
        color: PLOT_COLOR_PALETTE[0],
        style: 'area',
        yAxis: 'left',
        unit: '°C',
      },
    ];
    if (h) {
      series.push({
        id: `${weatherDev.name}:${h.key}`,
        device: weatherDev.name,
        reading: h.key,
        label: 'Humidity',
        color: PLOT_COLOR_PALETTE[2],
        style: 'line',
        yAxis: 'right',
        unit: '%',
      });
    }
    templates.push({
      key: 'outdoor-climate',
      label: 'Outdoor Climate',
      description: `${weatherDev.alias} temperature${h ? ' & humidity' : ''}`,
      icon: CloudSun,
      plot: {
        title: 'Outdoor Climate',
        range: '7d',
        series,
        showOnDashboard: true,
        height: 'normal',
      },
    });
  }

  // 4. Power consumption across metered outlets
  const powerSeries: PlotSeriesConfig[] = [];
  for (const dev of visible) {
    if (powerSeries.length >= 4) break;
    const p = findReadingValue(dev.readings, ['power', 'watt', 'current_power', 'load']);
    if (!p) continue;
    powerSeries.push({
      id: `${dev.name}:${p.key}`,
      device: dev.name,
      reading: p.key,
      label: dev.alias,
      color: PLOT_COLOR_PALETTE[(powerSeries.length + 1) % PLOT_COLOR_PALETTE.length],
      style: powerSeries.length === 0 ? 'area' : 'line',
      yAxis: 'left',
      unit: inferReadingUnit(p.key, p.reading.value) || 'W',
    });
  }
  if (powerSeries.length >= 1) {
    templates.push({
      key: 'power-load',
      label: 'Power Load',
      description: `Live & historical wattage across ${powerSeries.length} meter${powerSeries.length === 1 ? '' : 's'}`,
      icon: Zap,
      plot: {
        title: 'Power Load',
        range: '24h',
        series: powerSeries,
        showOnDashboard: false,
        height: 'normal',
      },
    });
  }

  // Generic fallback if user has devices with numeric readings not matched above
  if (templates.length === 0) {
    const firstPlottable = visible.find(
      (d) => listPlottableReadingsForDevice(d).length > 0
    );
    if (firstPlottable) {
      const opt = listPlottableReadingsForDevice(firstPlottable)[0];
      templates.push({
        key: 'first-device',
        label: `${firstPlottable.alias} (${opt.reading})`,
        description: 'Quick starter plot from your first telemetry device',
        icon: LineChart,
        plot: {
          title: `${firstPlottable.alias} History`,
          range: '24h',
          series: [
            {
              id: `${firstPlottable.name}:${opt.reading}`,
              device: firstPlottable.name,
              reading: opt.reading,
              label: opt.reading,
              color: PLOT_COLOR_PALETTE[0],
              style: 'area',
              yAxis: 'left',
              unit: opt.unit || undefined,
            },
          ],
          showOnDashboard: true,
          height: 'normal',
        },
      });
    }
  }

  return templates;
}

export function PlotsView() {
  const deviceIds = useDeviceStore((s) => s.deviceIds);
  const visibleDeviceIds = useDeviceStore((s) => s.visibleDeviceIds);
  const dataSourceMode = useDeviceStore((s) => s.dataSourceMode);

  const plotWidgets = useSettingsStore((s) => s.plotWidgets);
  const globalDbLogDevice = useSettingsStore((s) => s.dbLogDevice);
  const widgetTypeOverrides = useSettingsStore((s) => s.widgetTypeOverrides);
  const savePlotWidget = useSettingsStore((s) => s.savePlotWidget);
  const deletePlotWidget = useSettingsStore((s) => s.deletePlotWidget);
  const togglePlotOnDashboard = useSettingsStore(
    (s) => s.togglePlotOnDashboard
  );

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingPlot, setEditingPlot] = useState<PlotWidgetConfig | null>(null);

  const discoveredDbLogs = useMemo(
    () => discoverDbLogDevices(useDeviceStore.getState().devices),
    [deviceIds]
  );
  const activeDbLogName = useMemo(
    () =>
      resolveActiveDbLogDevice(
        useDeviceStore.getState().devices,
        undefined,
        globalDbLogDevice
      ),
    [deviceIds, globalDbLogDevice]
  );
  const activeDbLogInfo = useMemo(
    () => discoveredDbLogs.find((d) => d.name === activeDbLogName) ?? null,
    [discoveredDbLogs, activeDbLogName]
  );

  const quickTemplates = useMemo(
    () =>
      buildQuickTemplates(
        useDeviceStore.getState().devices,
        visibleDeviceIds,
        widgetTypeOverrides
      ),
    [visibleDeviceIds, widgetTypeOverrides]
  );

  const handleOpenNew = () => {
    setEditingPlot(null);
    setEditorOpen(true);
  };

  const handleOpenEdit = (plot: PlotWidgetConfig) => {
    setEditingPlot(plot);
    setEditorOpen(true);
  };

  const handleAddTemplate = (template: QuickTemplate) => {
    const id = `plot_${template.key}_${Date.now().toString(36)}`;
    savePlotWidget({
      id,
      ...template.plot,
    });
  };

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Plots &amp; History</h1>
          <p className="page-subtitle">
            Native interactive time-series plots powered by FHEM{' '}
            <code className="mono">93_DbLog</code> (PostgreSQL / SQL)
            {activeDbLogName && (
              <>
                {' · '}active source:{' '}
                <strong className="mono">{activeDbLogName}</strong>
                {activeDbLogInfo?.dbType ? ` (${activeDbLogInfo.dbType})` : ''}
              </>
            )}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span
            className={`pill ${
              dataSourceMode === 'demo'
                ? 'pill-accent'
                : activeDbLogName
                  ? activeDbLogInfo?.isConnected !== false
                    ? 'pill-good'
                    : 'pill-warn'
                  : 'pill-warn'
            }`}
          >
            <Database size={12} />
            {dataSourceMode === 'demo'
              ? 'Demo DbLog (PostgreSQL)'
              : activeDbLogName
                ? `${activeDbLogName}${activeDbLogInfo?.dbType ? ` · ${activeDbLogInfo.dbType}` : ''}`
                : 'No DbLog detected'}
          </span>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={handleOpenNew}
          >
            <Plus size={14} />
            New Plot Widget
          </button>
        </div>
      </div>

      {/* Warning banner when in live mode without any DbLog device */}
      {dataSourceMode === 'live' && !activeDbLogName && (
        <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontWeight: 600, fontSize: 14 }}>
            No FHEM <code className="mono">93_DbLog</code> device discovered yet
          </div>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>
            HomePulse queries historical time-series data securely through your existing{' '}
            <code className="mono">/fhem</code> reverse proxy using{' '}
            <code className="mono">get &lt;DbLog&gt; - - &lt;from&gt; &lt;to&gt; &lt;device&gt;:&lt;reading&gt;</code>.
            Define a <code className="mono">DbLog</code> device in FHEM (e.g. backed by PostgreSQL) and trigger a sync,
            or set its name manually under <strong>System &amp; Settings</strong>.
          </p>
          <pre className="code-block">
{`-- Recommended PostgreSQL composite index for fast 93_DbLog range queries:
CREATE INDEX IF NOT EXISTS idx_history_dev_read_ts
  ON history (device, reading, timestamp);`}
          </pre>
        </div>
      )}

      {/* Saved Plot Widgets */}
      {plotWidgets.length > 0 ? (
        <div className="plot-grid">
          {plotWidgets.map((plot) => (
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
              onEdit={() => handleOpenEdit(plot)}
              onDelete={() => deletePlotWidget(plot.id)}
            />
          ))}
        </div>
      ) : (
        <div className="empty-state" style={{ gap: 14 }}>
          <LineChart size={30} color="var(--accent-sky)" />
          <div style={{ fontWeight: 600, fontSize: 16 }}>
            No saved DbLog Plot Widgets yet
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', maxWidth: 520 }}>
            Create a custom multi-series plot below, pick one of the smart quick-start templates, or
            open any device&apos;s <strong>Inspect → History Plot</strong> tab to save a chart directly.
            Saved plots automatically sync across all your browsers and wall tablets via MQTT.
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleOpenNew}
          >
            <Plus size={14} />
            Create Your First Plot Widget
          </button>
        </div>
      )}

      {/* Smart 1-Click Quick-Start Templates */}
      {quickTemplates.length > 0 && (
        <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="panel-header" style={{ marginBottom: 0 }}>
            <h2 className="panel-title">
              <Sparkles size={15} color="var(--accent-amber)" />
              Quick-Start Plot Templates
            </h2>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Auto-built from your discovered FHEM devices
            </span>
          </div>
          <div className="plot-template-grid">
            {quickTemplates.map((tpl) => {
              const Icon = tpl.icon;
              return (
                <button
                  key={tpl.key}
                  type="button"
                  className="plot-template-card"
                  onClick={() => handleAddTemplate(tpl)}
                >
                  <div className="plot-template-top">
                    <span className="plot-template-title">
                      <Icon size={15} color="var(--accent-sky)" />
                      {tpl.label}
                    </span>
                    <Plus size={14} color="var(--text-muted)" />
                  </div>
                  <div className="plot-template-desc">{tpl.description}</div>
                  <div className="plot-template-meta tabular">
                    {tpl.plot.series.length} series · default {tpl.plot.range}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <PlotEditorModal
        open={editorOpen}
        initialPlot={editingPlot}
        onSave={savePlotWidget}
        onClose={() => setEditorOpen(false)}
      />
    </section>
  );
}
