import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
  type FormEvent,
} from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Coins,
  Database,
  Download,
  Gauge,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  Sparkles,
  Sun,
  Trash2,
  Zap,
} from 'lucide-react';
import { discoverDbLogDevices } from '../../lib/fhem/dblog';
import {
  buildEnergyDashboardCsv,
  createDefaultDemoEnergySources,
  discoverDbRepDevices,
  ENERGY_READING_KIND_META,
  ENERGY_ROLE_META,
  ENERGY_SOURCE_COLORS,
  fetchEnergyDashboardData,
  parseDbRepRollupReadings,
  resolveActiveEnergyDbLogDevice,
  suggestEnergyDashboardSources,
  type EnergyDashboardSummary,
} from '../../lib/fhem/energyDashboard';
import { resolveEffectiveWidgetType } from '../../lib/fhem/widgetMapper';
import { useAuthStore } from '../../store/useAuthStore';
import { useDeviceStore } from '../../store/useDeviceStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type {
  EnergyDashboardPeriod,
  EnergyMeterSourceConfig,
  EnergyReadingKind,
  EnergySourceRole,
} from '../../types/fhem';
import { DeviceGrid } from '../Devices/DeviceGrid';

interface EnergyDashboardViewProps {
  /** When true (standard User role), view-only mode: hides Configure, source/tariff editing, and widget edit/inspect actions */
  readOnly?: boolean;
  onCommand?: (device: string, command: string, value: string) => void;
  onInspect?: (deviceName: string) => void;
  onOpenHistory?: (deviceName: string) => void;
}

const PERIOD_OPTIONS: ReadonlyArray<{
  value: EnergyDashboardPeriod;
  label: string;
  sublabel: string;
}> = [
  { value: 'today', label: 'Today', sublabel: 'Hourly (24h)' },
  { value: '7d', label: '7 Days', sublabel: 'Daily' },
  { value: '30d', label: '30 Days', sublabel: 'Daily' },
  { value: '12m', label: '12 Months', sublabel: 'Monthly' },
];

type ChartUnitMode = 'kwh' | 'cost';

function formatKwh(val: number, decimals = 2): string {
  if (!Number.isFinite(val)) return '—';
  const d = Math.abs(val) >= 1000 ? 1 : decimals;
  return val.toLocaleString('de-DE', {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
}

function formatCompact(val: number): string {
  if (!Number.isFinite(val)) return '—';
  const abs = Math.abs(val);
  if (abs >= 100) return Math.round(val).toLocaleString('de-DE');
  if (abs >= 10) return formatKwh(val, 1);
  return formatKwh(val, 2);
}

function formatMoney(val: number, currency: string): string {
  if (!Number.isFinite(val)) return '—';
  const sign = val < 0 ? '-' : '';
  const absStr = Math.abs(val).toLocaleString('de-DE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${sign}${absStr} ${currency}`;
}

export function EnergyDashboardView({
  readOnly = false,
  onCommand,
  onInspect,
  onOpenHistory,
}: EnergyDashboardViewProps = {}) {
  const uid = useId().replace(/:/g, '');
  const devices = useDeviceStore((s) => s.devices);
  const dataSourceMode = useDeviceStore((s) => s.dataSourceMode);
  const fhemBaseUrl = useSettingsStore((s) => s.fhemBaseUrl);
  const globalDbLogDevice = useSettingsStore((s) => s.dbLogDevice);
  const widgetTypeOverrides = useSettingsStore((s) => s.widgetTypeOverrides);
  const energyConfig = useSettingsStore((s) => s.energyDashboardConfig);
  const updateEnergyConfig = useSettingsStore(
    (s) => s.updateEnergyDashboardConfig
  );
  const resetEnergyConfig = useSettingsStore(
    (s) => s.resetEnergyDashboardConfig
  );
  const authMode = useAuthStore((s) => s.authMode);
  const accessToken = useAuthStore((s) => s.session?.accessToken);
  const bearerToken = authMode === 'oidc' ? accessToken : undefined;

  const [period, setPeriod] = useState<EnergyDashboardPeriod>('30d');
  const [unitMode, setUnitMode] = useState<ChartUnitMode>('kwh');
  const [configOpen, setConfigOpen] = useState(false);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [summary, setSummary] = useState<EnergyDashboardSummary | null>(null);
  const [resolvedDbLog, setResolvedDbLog] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  // Add-source form state (supports both FHEM device pick & raw DbLog names without FHEM device)
  const [newDevice, setNewDevice] = useState('');
  const [newReading, setNewReading] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newRole, setNewRole] = useState<EnergySourceRole>('grid_import');
  const [newKind, setNewKind] = useState<EnergyReadingKind>('cumulative_kwh');

  const dbLogDevices = useMemo(() => discoverDbLogDevices(devices), [devices]);
  const dbRepDevices = useMemo(() => discoverDbRepDevices(devices), [devices]);

  // Always include every Energy widget regardless of which FHEM room it is in
  // (including hidden rooms, room=hidden/system, Unsorted, or rooms not assigned to a standard User).
  const energyDeviceIds = useMemo(() => {
    return Object.values(devices)
      .filter(
        (dev) =>
          Boolean(dev) &&
          resolveEffectiveWidgetType(dev, widgetTypeOverrides) === 'energy'
      )
      .map((dev) => dev.name);
  }, [devices, widgetTypeOverrides]);

  const effectiveConfig = useMemo(() => {
    if (dataSourceMode === 'demo' && energyConfig.sources.length === 0) {
      return {
        ...energyConfig,
        sources: createDefaultDemoEnergySources(),
      };
    }
    return energyConfig;
  }, [dataSourceMode, energyConfig]);

  const activeDbLogName = useMemo(
    () =>
      resolveActiveEnergyDbLogDevice(
        devices,
        effectiveConfig,
        globalDbLogDevice
      ),
    [devices, effectiveConfig, globalDbLogDevice]
  );

  const activeDbLogInfo = useMemo(
    () =>
      dbLogDevices.find(
        (d) => d.name.toLowerCase() === activeDbLogName.toLowerCase()
      ) ?? null,
    [dbLogDevices, activeDbLogName]
  );

  const selectedDbRepRollups = useMemo(() => {
    if (!effectiveConfig.dbRepDevice) return [];
    const dev = devices[effectiveConfig.dbRepDevice];
    return dev ? parseDbRepRollupReadings(dev) : [];
  }, [devices, effectiveConfig.dbRepDevice]);

  // Sorted list of discovered FHEM devices & readings for convenience datalist/picker
  const knownDeviceNames = useMemo(
    () =>
      Object.values(devices)
        .filter((d) => !d.isSystemDevice)
        .map((d) => d.name)
        .sort((a, b) => a.localeCompare(b)),
    [devices]
  );

  const selectedDeviceReadings = useMemo(() => {
    const dev = devices[newDevice.trim()];
    if (!dev) return [];
    return Object.keys(dev.readings).sort((a, b) => a.localeCompare(b));
  }, [devices, newDevice]);

  const loadData = useCallback(
    async (forceRefresh = false, signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchEnergyDashboardData({
          baseUrl: fhemBaseUrl,
          config: effectiveConfig,
          period,
          mode: dataSourceMode,
          devices,
          globalDbLogDevice,
          bearerToken,
          forceRefresh,
          signal,
        });
        if (!signal?.aborted) {
          setSummary(res.summary);
          setResolvedDbLog(res.resolvedDbLogDevice);
          setHoveredIdx(null);
        }
      } catch (err) {
        if (!signal?.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : 'Failed to load 93_DbLog energy history.'
          );
        }
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [
      fhemBaseUrl,
      effectiveConfig,
      period,
      dataSourceMode,
      devices,
      globalDbLogDevice,
      bearerToken,
    ]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadData(refreshNonce > 0, controller.signal);
    return () => controller.abort();
  }, [loadData, refreshNonce]);

  const handleAutoDetect = () => {
    const detected = suggestEnergyDashboardSources(devices);
    if (detected.length > 0) {
      updateEnergyConfig({ sources: detected });
      return;
    }
    if (dataSourceMode === 'demo') {
      updateEnergyConfig({ sources: createDefaultDemoEnergySources() });
    } else {
      setConfigOpen(true);
    }
  };

  const handleAddSource = (e: FormEvent) => {
    e.preventDefault();
    const dev = newDevice.trim();
    const read = newReading.trim();
    if (!dev || !read) return;
    const roleMeta = ENERGY_ROLE_META.find((m) => m.value === newRole);
    const id = `${newRole}:${dev}:${read}`;
    const existing = effectiveConfig.sources;
    const nextColor =
      newRole === 'consumer'
        ? ENERGY_SOURCE_COLORS[
            (3 + existing.length) % ENERGY_SOURCE_COLORS.length
          ]
        : (roleMeta?.defaultColor ?? '#38bdf8');
    const entry: EnergyMeterSourceConfig = {
      id,
      label: newLabel.trim() || `${dev} · ${read}`,
      device: dev,
      reading: read,
      role: newRole,
      readingKind: newKind,
      color: nextColor,
    };
    const filtered = existing.filter((s) => s.id !== id);
    updateEnergyConfig({ sources: [...filtered, entry] });
    setNewDevice('');
    setNewReading('');
    setNewLabel('');
  };

  const handleRemoveSource = (id: string) => {
    const base = effectiveConfig.sources;
    updateEnergyConfig({ sources: base.filter((s) => s.id !== id) });
  };

  const handleExportCsv = () => {
    if (!summary) return;
    const csv = buildEnergyDashboardCsv(summary, effectiveConfig);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `homepulse-energy-${period}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const cur = effectiveConfig.currency || '€';

  // Chart SVG dimensions & scaling
  const W = 780;
  const H = 264;
  const padL = 52;
  const padR = 16;
  const padT = 26;
  const padB = 36;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const chartMax = useMemo(() => {
    if (!summary) return 1;
    let maxVal = 0;
    for (const b of summary.buckets) {
      if (unitMode === 'kwh') {
        const stack = Math.max(
          b.totalConsumptionKwh,
          b.pvYieldKwh,
          b.gridImportKwh + b.pvSelfConsumedKwh
        );
        if (stack > maxVal) maxVal = stack;
      } else {
        const m = Math.max(
          b.importCost + b.baseFee,
          b.totalPvBenefit,
          Math.abs(b.netCost)
        );
        if (m > maxVal) maxVal = m;
      }
    }
    return Math.max(maxVal * 1.15, 0.5);
  }, [summary, unitMode]);

  const activeBucket =
    summary && hoveredIdx !== null ? summary.buckets[hoveredIdx] ?? null : null;

  const yTicks = [0, 0.25, 0.5, 0.75, 1];
  const hasConfiguredSources = effectiveConfig.sources.length > 0;
  const isUsingDemoDefaults =
    dataSourceMode === 'demo' && energyConfig.sources.length === 0;

  const energyWidgetsSection =
    energyDeviceIds.length > 0 ? (
      <section
        id="energy-widgets-section"
        className="edash-widgets-section"
        aria-label="Energy & Metering Widgets"
      >
        <div className="edash-widgets-head">
          <div className="group-heading" style={{ margin: 0 }}>
            <Gauge size={14} color="var(--accent-amber)" />
            <span>Energy &amp; Metering Widgets</span>
            <span className="tabular">({energyDeviceIds.length})</span>
          </div>
          <span className="edash-section-sub" style={{ margin: 0 }}>
            Minol eMonitoring, DOIF counter statistics &amp; utility meter widgets
          </span>
        </div>
        <DeviceGrid
          deviceIds={energyDeviceIds}
          sortAlphabetically
          showRoomBadge
          readOnlyConfig={readOnly}
          onCommand={readOnly ? () => undefined : (onCommand ?? (() => undefined))}
          onInspect={readOnly ? undefined : onInspect}
          onOpenHistory={readOnly ? undefined : onOpenHistory}
        />
      </section>
    ) : null;

  return (
    <div className="edash-view">
      {/* Header & Controls */}
      <div className="page-header">
        <div>
          <h1 className="page-title edash-title-row">
            <Zap size={21} color="var(--accent-amber)" />
            <span>Energy &amp; Cost Dashboard</span>
          </h1>
          <p className="page-subtitle">
            Automated daily &amp; monthly kWh, PV yield, and cost analytics queried directly from{' '}
            <code className="mono">93_DbLog</code>
            {effectiveConfig.dbRepDevice ? (
              <>
                {' '}
                / <code className="mono">93_DbRep</code>
              </>
            ) : null}{' '}
            — no helper FHEM device required.
          </p>
        </div>

        <div className="edash-header-actions">
          <span
            className={`edash-backend-pill ${
              dataSourceMode === 'demo'
                ? 'is-demo'
                : activeDbLogName
                  ? 'is-live'
                  : 'is-warn'
            }`}
          >
            <Database size={12} />
            {dataSourceMode === 'demo'
              ? 'Demo DbLog'
              : activeDbLogName
                ? `${activeDbLogInfo?.dbType ? `${activeDbLogInfo.dbType} · ` : ''}${resolvedDbLog || activeDbLogName}`
                : 'No 93_DbLog selected'}
          </span>

          {effectiveConfig.dbRepDevice && (
            <span className="edash-backend-pill is-dbrep">
              DbRep: {effectiveConfig.dbRepDevice}
              {selectedDbRepRollups.length > 0
                ? ` (${selectedDbRepRollups.length} rollups)`
                : ''}
            </span>
          )}

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setRefreshNonce((n) => n + 1)}
            disabled={loading}
            title="Re-query 93_DbLog history"
          >
            <RefreshCw size={13} className={loading ? 'spin' : ''} />
            Refresh
          </button>

          <button
            type="button"
            className="btn btn-sm"
            onClick={handleExportCsv}
            disabled={!summary || !hasConfiguredSources}
            title="Export aggregated table to CSV"
          >
            <Download size={13} />
            CSV
          </button>

          {!readOnly && (
            <button
              type="button"
              className={`btn btn-sm ${configOpen ? 'btn-primary' : ''}`}
              onClick={() => setConfigOpen((v) => !v)}
              aria-expanded={configOpen}
            >
              <Settings size={13} />
              Configure
            </button>
          )}
        </div>
      </div>

      {/* Period & Metric Mode Bar */}
      <div className="edash-toolbar">
        <div
          className="edash-segmented"
          role="tablist"
          aria-label="Energy aggregation period"
        >
          {PERIOD_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              role="tab"
              aria-selected={period === opt.value}
              className={`edash-seg-btn ${period === opt.value ? 'is-active' : ''}`}
              onClick={() => setPeriod(opt.value)}
            >
              <span>{opt.label}</span>
              <span className="edash-seg-sub">{opt.sublabel}</span>
            </button>
          ))}
        </div>

        <div
          className="edash-segmented"
          role="group"
          aria-label="Display units"
        >
          <button
            type="button"
            className={`edash-seg-btn ${unitMode === 'kwh' ? 'is-active' : ''}`}
            onClick={() => setUnitMode('kwh')}
          >
            <Zap size={12} />
            kWh
          </button>
          <button
            type="button"
            className={`edash-seg-btn ${unitMode === 'cost' ? 'is-active' : ''}`}
            onClick={() => setUnitMode('cost')}
          >
            <Coins size={12} />
            Costs ({cur})
          </button>
        </div>
      </div>

      {/* Collapsible Sources, Tariffs & DbLog/DbRep Configuration Drawer (Admin only) */}
      {!readOnly && configOpen && (
        <section
          className="edash-config-card"
          aria-label="Energy Dashboard configuration"
        >
          <div className="edash-config-head">
            <div>
              <h2 className="edash-section-title">
                Sources, Tariffs &amp; 93_DbLog Backend
              </h2>
              <p className="edash-section-sub">
                Point directly at any <code className="mono">device:reading</code>{' '}
                logged in <code className="mono">93_DbLog</code> — works even without
                creating a dedicated FHEM energy/DOIF device. Settings sync across all sessions.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={handleAutoDetect}
              >
                <Sparkles size={12} />
                Auto-Detect
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={resetEnergyConfig}
                title="Reset Energy Dashboard settings to defaults"
              >
                <RotateCcw size={12} />
                Reset
              </button>
            </div>
          </div>

          {/* Backend & Tariffs Row */}
          <div className="edash-config-grid">
            <label className="edash-field">
              <span>93_DbLog Device (optional override)</span>
              <input
                type="text"
                className="field-input"
                list={`dblog-list-${uid}`}
                value={energyConfig.dbLogDevice}
                onChange={(e) =>
                  updateEnergyConfig({ dbLogDevice: e.target.value })
                }
                placeholder={
                  activeDbLogName
                    ? `Auto (${activeDbLogName})`
                    : 'e.g. myDbLog'
                }
              />
              <datalist id={`dblog-list-${uid}`}>
                {dbLogDevices.map((d) => (
                  <option key={d.name} value={d.name} />
                ))}
              </datalist>
            </label>

            <label className="edash-field">
              <span>93_DbRep Device (optional, not required)</span>
              <select
                className="field-select"
                value={energyConfig.dbRepDevice}
                onChange={(e) =>
                  updateEnergyConfig({ dbRepDevice: e.target.value })
                }
              >
                <option value="">None (Direct 93_DbLog queries)</option>
                {dbRepDevices.map((r) => (
                  <option key={r.name} value={r.name}>
                    {r.name}
                    {r.linkedDbLog ? ` → ${r.linkedDbLog}` : ''}
                  </option>
                ))}
              </select>
            </label>

            <label className="edash-field">
              <span>Import Tariff ({cur}/kWh)</span>
              <input
                type="number"
                className="field-input tabular"
                step="0.001"
                min="0"
                max="20"
                value={energyConfig.importPricePerKwh}
                onChange={(e) =>
                  updateEnergyConfig({
                    importPricePerKwh: Number(e.target.value),
                  })
                }
              />
            </label>

            <label className="edash-field">
              <span>PV Feed-In Tariff ({cur}/kWh)</span>
              <input
                type="number"
                className="field-input tabular"
                step="0.001"
                min="0"
                max="20"
                value={energyConfig.exportPricePerKwh}
                onChange={(e) =>
                  updateEnergyConfig({
                    exportPricePerKwh: Number(e.target.value),
                  })
                }
              />
            </label>

            <label className="edash-field">
              <span>Monthly Base Fee ({cur}/mo)</span>
              <input
                type="number"
                className="field-input tabular"
                step="0.5"
                min="0"
                max="500"
                value={energyConfig.monthlyBaseFee}
                onChange={(e) =>
                  updateEnergyConfig({
                    monthlyBaseFee: Number(e.target.value),
                  })
                }
              />
            </label>

            <label className="edash-field">
              <span>Currency</span>
              <select
                className="field-select"
                value={energyConfig.currency}
                onChange={(e) =>
                  updateEnergyConfig({ currency: e.target.value })
                }
              >
                <option value="€">€ (EUR)</option>
                <option value="CHF">CHF</option>
                <option value="$">$ (USD)</option>
                <option value="£">£ (GBP)</option>
              </select>
            </label>
          </div>

          {/* Add DbLog Source Form (any device:reading — FHEM device not required) */}
          <form className="edash-add-form" onSubmit={handleAddSource}>
            <label className="edash-field">
              <span>DbLog Device Name</span>
              <input
                type="text"
                className="field-input mono"
                list={`dev-list-${uid}`}
                value={newDevice}
                onChange={(e) => setNewDevice(e.target.value)}
                placeholder="e.g. Stromzaehler"
                required
              />
              <datalist id={`dev-list-${uid}`}>
                {knownDeviceNames.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </label>

            <label className="edash-field">
              <span>DbLog Reading Name</span>
              <input
                type="text"
                className="field-input mono"
                list={`read-list-${uid}`}
                value={newReading}
                onChange={(e) => setNewReading(e.target.value)}
                placeholder="e.g. total_in or power"
                required
              />
              <datalist id={`read-list-${uid}`}>
                {selectedDeviceReadings.map((rk) => (
                  <option key={rk} value={rk} />
                ))}
              </datalist>
            </label>

            <label className="edash-field">
              <span>Role</span>
              <select
                className="field-select"
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as EnergySourceRole)}
              >
                {ENERGY_ROLE_META.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="edash-field">
              <span>Reading Type</span>
              <select
                className="field-select"
                value={newKind}
                onChange={(e) =>
                  setNewKind(e.target.value as EnergyReadingKind)
                }
              >
                {ENERGY_READING_KIND_META.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="edash-field">
              <span>Display Label (optional)</span>
              <input
                type="text"
                className="field-input"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="e.g. PV Dachanlage"
                maxLength={64}
              />
            </label>

            <div className="edash-add-submit">
              <button type="submit" className="btn btn-primary btn-sm">
                <Plus size={13} />
                Add Source
              </button>
            </div>
          </form>

          {/* Existing Sources Chips */}
          {effectiveConfig.sources.length > 0 && (
            <div className="edash-source-pills">
              {effectiveConfig.sources.map((src) => {
                const roleShort =
                  ENERGY_ROLE_META.find((m) => m.value === src.role)
                    ?.shortLabel ?? src.role;
                const kindShort =
                  ENERGY_READING_KIND_META.find(
                    (m) => m.value === src.readingKind
                  )?.shortLabel ?? src.readingKind;
                return (
                  <div key={src.id} className="edash-source-chip">
                    <span
                      className="energy-medium-dot"
                      style={{ background: src.color }}
                    />
                    <strong>{src.label}</strong>
                    <code className="mono">
                      {src.device}:{src.reading}
                    </code>
                    <span className="edash-tag">{roleShort}</span>
                    <span className="edash-tag">{kindShort}</span>
                    <button
                      type="button"
                      className="edash-chip-remove"
                      onClick={() => handleRemoveSource(src.id)}
                      aria-label={`Remove ${src.label}`}
                      title="Remove source"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Error Notice */}
      {error && (
        <div className="edash-banner is-error" role="alert">
          <AlertCircle size={15} />
          <span>{error}</span>
        </div>
      )}

      {/* Demo Info Hint */}
      {isUsingDemoDefaults && (
        <div className="edash-banner is-info">
          <Sparkles size={14} />
          <span>
            Demo Mode preview showing simulated <code className="mono">93_DbLog</code>{' '}
            Grid Import, PV Yield, Feed-In, and Consumer meters.
            {!readOnly && (
              <>
                {' '}
                Click <strong>Configure</strong> to customize tariffs or add any{' '}
                <code className="mono">device:reading</code> pair.
              </>
            )}
          </span>
        </div>
      )}

      {/* Empty Setup State (Live mode without configured 93_DbLog sources yet) */}
      {!hasConfiguredSources && (
        <>
          {energyWidgetsSection}
          <section className="empty-state">
            <Zap size={28} color="var(--accent-amber)" />
            <h2 style={{ margin: 0, fontSize: 18 }}>
              {readOnly
                ? '93_DbLog Cost Analytics Not Configured'
                : 'Configure Your 93_DbLog Energy & PV Sources'}
            </h2>
            <p
              style={{
                margin: 0,
                maxWidth: 540,
                fontSize: 13.5,
                color: 'var(--text-secondary)',
              }}
            >
              {readOnly ? (
                <>
                  An administrator has not configured <code className="mono">93_DbLog</code>{' '}
                  energy &amp; PV cost sources yet.
                </>
              ) : (
                <>
                  Select any energy counters, PV yield readings, or Watt power readings logged
                  in your FHEM <code className="mono">93_DbLog</code> database — no DOIF,
                  ElectricityCalculator, or dummy helper device is needed in FHEM.
                </>
              )}
            </p>
            {!readOnly && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 6 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleAutoDetect}
                >
                  <Sparkles size={14} />
                  Auto-Detect from FHEM
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setConfigOpen(true)}
                >
                  <Plus size={14} />
                  Add DbLog Source Manually
                </button>
              </div>
            )}
          </section>
        </>
      )}

      {/* Main Analytics Content */}
      {hasConfiguredSources && summary && (
        <>
          {/* 4 Executive Bento KPI Cards */}
          <div className="edash-kpi-grid tabular">
            <div className="edash-kpi-card is-consumption">
              <div className="edash-kpi-head">
                <span className="edash-kpi-label">Total Consumption</span>
                <Zap size={15} className="edash-kpi-icon" />
              </div>
              <div className="edash-kpi-val">
                {formatKwh(summary.totalConsumptionKwh)}{' '}
                <span className="edash-kpi-unit">kWh</span>
              </div>
              <div className="edash-kpi-meta">
                {summary.hasGridImport && (
                  <span>
                    Grid: {formatKwh(summary.gridImportKwh)} kWh
                  </span>
                )}
                {summary.hasPvYield && (
                  <span>
                    · PV Self: {formatKwh(summary.pvSelfConsumedKwh)} kWh
                  </span>
                )}
              </div>
            </div>

            <div className="edash-kpi-card is-pv">
              <div className="edash-kpi-head">
                <span className="edash-kpi-label">PV Yield &amp; Autarky</span>
                <Sun size={15} className="edash-kpi-icon" />
              </div>
              <div className="edash-kpi-val-row">
                <span className="edash-kpi-val">
                  {formatKwh(summary.pvYieldKwh)}{' '}
                  <span className="edash-kpi-unit">kWh</span>
                </span>
                {summary.autarkyPercent !== null && (
                  <span className="edash-badge is-emerald">
                    {Math.round(summary.autarkyPercent)}% Autarky
                  </span>
                )}
              </div>
              <div className="edash-kpi-meta">
                <span>
                  Self-used:{' '}
                  {summary.selfConsumptionPercent !== null
                    ? `${Math.round(summary.selfConsumptionPercent)}%`
                    : '—'}
                </span>
                {summary.hasGridExport && (
                  <span>
                    · Export: {formatKwh(summary.gridExportKwh)} kWh
                  </span>
                )}
              </div>
            </div>

            <div className="edash-kpi-card is-cost">
              <div className="edash-kpi-head">
                <span className="edash-kpi-label">Net Energy Cost</span>
                <Coins size={15} className="edash-kpi-icon" />
              </div>
              <div className="edash-kpi-val">
                {formatMoney(summary.netCost, cur)}
              </div>
              <div className="edash-kpi-meta">
                <span>
                  Import {formatMoney(summary.importCost, cur)} + Base{' '}
                  {formatMoney(summary.baseFeeProrated, cur)}
                </span>
                {summary.projectedMonthCost !== null && (
                  <span>
                    · Est. Mo: {formatMoney(summary.projectedMonthCost, cur)}
                  </span>
                )}
              </div>
            </div>

            <div className="edash-kpi-card is-savings">
              <div className="edash-kpi-head">
                <span className="edash-kpi-label">PV Savings &amp; Revenue</span>
                <ArrowUpRight size={15} className="edash-kpi-icon" />
              </div>
              <div className="edash-kpi-val">
                +{formatMoney(summary.totalPvBenefit, cur)}
              </div>
              <div className="edash-kpi-meta">
                <span>
                  Avoided: {formatMoney(summary.pvSelfSavings, cur)}
                </span>
                {summary.exportRevenue > 0 && (
                  <span>
                    · Feed-In: {formatMoney(summary.exportRevenue, cur)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Interactive Stacked Gradient SVG Chart */}
          <section className="edash-chart-card">
            <div className="edash-chart-head">
              <div className="edash-chart-legend">
                {unitMode === 'kwh' ? (
                  <>
                    {summary.hasPvYield && (
                      <span className="energy-legend-item">
                        <span
                          className="energy-legend-swatch"
                          style={{ background: '#10b981' }}
                        />
                        PV Self-Consumed
                      </span>
                    )}
                    {summary.hasGridImport && (
                      <span className="energy-legend-item">
                        <span
                          className="energy-legend-swatch"
                          style={{ background: '#f59e0b' }}
                        />
                        Grid Import
                      </span>
                    )}
                    {!summary.hasGridImport && summary.hasConsumers && (
                      <span className="energy-legend-item">
                        <span
                          className="energy-legend-swatch"
                          style={{ background: '#a78bfa' }}
                        />
                        Consumers
                      </span>
                    )}
                    {summary.hasGridExport && (
                      <span className="energy-legend-item">
                        <span
                          className="energy-legend-swatch"
                          style={{ background: '#38bdf8' }}
                        />
                        Grid Feed-In
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    <span className="energy-legend-item">
                      <span
                        className="energy-legend-swatch"
                        style={{ background: '#f59e0b' }}
                      />
                      Grid Cost ({cur})
                    </span>
                    <span className="energy-legend-item">
                      <span
                        className="energy-legend-swatch"
                        style={{ background: '#10b981' }}
                      />
                      PV Savings &amp; Revenue ({cur})
                    </span>
                  </>
                )}
              </div>

              {summary.peakBucket && (
                <span className="energy-period-chip tabular">
                  Peak: {summary.peakBucket.bucket.shortLabel} ·{' '}
                  {formatKwh(summary.peakBucket.totalConsumptionKwh)} kWh
                </span>
              )}
            </div>

            {/* Interactive Non-Jumping Hover Inspector */}
            <div className="energy-chart-inspector tabular">
              {activeBucket ? (
                <>
                  <span className="energy-inspector-month">
                    {activeBucket.bucket.label}
                  </span>
                  <span className="energy-inspector-val">
                    Total:{' '}
                    <strong>
                      {formatKwh(activeBucket.totalConsumptionKwh)} kWh
                    </strong>
                  </span>
                  {summary.hasGridImport && (
                    <span className="energy-inspector-ref">
                      Grid: {formatKwh(activeBucket.gridImportKwh)} kWh
                    </span>
                  )}
                  {summary.hasPvYield && (
                    <span className="energy-inspector-ref">
                      PV: {formatKwh(activeBucket.pvYieldKwh)} kWh
                      {activeBucket.autarkyPercent !== null
                        ? ` (${Math.round(activeBucket.autarkyPercent)}% Autarky)`
                        : ''}
                    </span>
                  )}
                  <span className="energy-inspector-ref">
                    Net: <strong>{formatMoney(activeBucket.netCost, cur)}</strong>
                  </span>
                  {activeBucket.totalPvBenefit > 0 && (
                    <span className="edash-badge is-emerald">
                      +{formatMoney(activeBucket.totalPvBenefit, cur)} PV
                    </span>
                  )}
                </>
              ) : (
                <span className="energy-inspector-hint">
                  Hover or tap any bar for exact kWh balance, autarky, and cost breakdown
                </span>
              )}
            </div>

            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="edash-main-svg"
              role="img"
              aria-label={`Energy and cost ${period} chart`}
              onMouseLeave={() => setHoveredIdx(null)}
            >
              <defs>
                <linearGradient id={`ed-pv-${uid}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#34d399" stopOpacity="0.96" />
                  <stop offset="100%" stopColor="#10b981" stopOpacity="0.68" />
                </linearGradient>
                <linearGradient id={`ed-grid-${uid}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.95" />
                  <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.66" />
                </linearGradient>
                <linearGradient id={`ed-exp-${uid}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.92" />
                  <stop offset="100%" stopColor="#0284c7" stopOpacity="0.58" />
                </linearGradient>
                <linearGradient id={`ed-cons-${uid}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#c4b5fd" stopOpacity="0.95" />
                  <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0.68" />
                </linearGradient>
              </defs>

              {yTicks.map((ratio) => {
                const y = padT + plotH - ratio * plotH;
                const tickVal = chartMax * ratio;
                return (
                  <g key={ratio}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={W - padR}
                      y2={y}
                      className={
                        ratio === 0 ? 'energy-axis-line' : 'energy-grid-line'
                      }
                    />
                    <text
                      x={padL - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      className="energy-svg-axis tabular"
                    >
                      {formatCompact(tickVal)}
                      {unitMode === 'cost' ? cur : ''}
                    </text>
                  </g>
                );
              })}

              {summary.buckets.map((b, idx) => {
                const n = summary.buckets.length;
                const slotW = plotW / Math.max(1, n);
                const cx = padL + idx * slotW + slotW / 2;
                const isHovered = hoveredIdx === idx;
                const isDimmed = hoveredIdx !== null && !isHovered;
                const showTickLabel =
                  n <= 12 || idx % (n > 24 ? 3 : 2) === 0 || idx === n - 1;

                if (unitMode === 'kwh') {
                  const showExportBar = summary.hasGridExport;
                  const barW = Math.min(
                    32,
                    Math.max(5, slotW * (showExportBar ? 0.42 : 0.62))
                  );
                  const mainX = showExportBar ? cx - barW - 1 : cx - barW / 2;
                  const pvSelfH = (b.pvSelfConsumedKwh / chartMax) * plotH;
                  const gridH =
                    ((summary.hasGridImport
                      ? b.gridImportKwh
                      : b.consumerKwh) /
                      chartMax) *
                    plotH;
                  const expH = (b.gridExportKwh / chartMax) * plotH;

                  const pvSelfY = padT + plotH - pvSelfH;
                  const gridY = pvSelfY - gridH;
                  const expY = padT + plotH - expH;

                  return (
                    <g
                      key={b.bucket.id}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onClick={() =>
                        setHoveredIdx(idx === hoveredIdx ? null : idx)
                      }
                      style={{ cursor: 'pointer' }}
                      opacity={isDimmed ? 0.48 : 1}
                    >
                      <rect
                        x={padL + idx * slotW}
                        y={padT}
                        width={slotW}
                        height={plotH}
                        fill={isHovered ? 'var(--accent-sky)' : 'transparent'}
                        fillOpacity={isHovered ? 0.08 : 0}
                      />
                      {pvSelfH > 0.5 && (
                        <rect
                          x={mainX}
                          y={pvSelfY}
                          width={barW}
                          height={pvSelfH}
                          rx="3"
                          fill={`url(#ed-pv-${uid})`}
                        />
                      )}
                      {gridH > 0.5 && (
                        <rect
                          x={mainX}
                          y={gridY}
                          width={barW}
                          height={gridH}
                          rx="3"
                          fill={
                            summary.hasGridImport
                              ? `url(#ed-grid-${uid})`
                              : `url(#ed-cons-${uid})`
                          }
                        />
                      )}
                      {showExportBar && expH > 0.5 && (
                        <rect
                          x={cx + 1}
                          y={expY}
                          width={Math.max(4, barW * 0.72)}
                          height={expH}
                          rx="3"
                          fill={`url(#ed-exp-${uid})`}
                        />
                      )}
                      {showTickLabel && (
                        <text
                          x={cx}
                          y={H - 12}
                          textAnchor="middle"
                          className={`energy-svg-axis tabular ${
                            isHovered ? 'is-active' : ''
                          }`}
                        >
                          {b.bucket.shortLabel}
                        </text>
                      )}
                    </g>
                  );
                }

                // Cost mode: grouped Import Cost vs PV Savings/Revenue bars
                const pairW = Math.min(22, Math.max(4, slotW * 0.36));
                const costVal = b.importCost + b.baseFee;
                const costH = (costVal / chartMax) * plotH;
                const benH = (b.totalPvBenefit / chartMax) * plotH;

                return (
                  <g
                    key={b.bucket.id}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onClick={() =>
                      setHoveredIdx(idx === hoveredIdx ? null : idx)
                    }
                    style={{ cursor: 'pointer' }}
                    opacity={isDimmed ? 0.48 : 1}
                  >
                    <rect
                      x={padL + idx * slotW}
                      y={padT}
                      width={slotW}
                      height={plotH}
                      fill={isHovered ? 'var(--accent-sky)' : 'transparent'}
                      fillOpacity={isHovered ? 0.08 : 0}
                    />
                    {costH > 0.5 && (
                      <rect
                        x={cx - pairW - 1}
                        y={padT + plotH - costH}
                        width={pairW}
                        height={costH}
                        rx="3"
                        fill={`url(#ed-grid-${uid})`}
                      />
                    )}
                    {benH > 0.5 && (
                      <rect
                        x={cx + 1}
                        y={padT + plotH - benH}
                        width={pairW}
                        height={benH}
                        rx="3"
                        fill={`url(#ed-pv-${uid})`}
                      />
                    )}
                    {showTickLabel && (
                      <text
                        x={cx}
                        y={H - 12}
                        textAnchor="middle"
                        className={`energy-svg-axis tabular ${
                          isHovered ? 'is-active' : ''
                        }`}
                      >
                        {b.bucket.shortLabel}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </section>

          {/* Bottom 2-Column Bento: Energy Flow Mix + Configured Sources Table */}
          <div className="edash-bottom-grid">
            {/* Energy Balance & Cost Ledger */}
            <section className="edash-panel">
              <h2 className="edash-section-title">
                Energy Balance &amp; Cost Breakdown
              </h2>

              <div className="edash-mix-group">
                <div className="edash-mix-head tabular">
                  <span>Consumption Mix</span>
                  <span>
                    {summary.autarkyPercent !== null
                      ? `${Math.round(summary.autarkyPercent)}% PV · ${Math.round(100 - summary.autarkyPercent)}% Grid`
                      : `${formatKwh(summary.totalConsumptionKwh)} kWh`}
                  </span>
                </div>
                <div className="edash-mix-bar">
                  <div
                    className="edash-mix-seg is-pv"
                    style={{
                      width: `${(summary.autarkyPercent ?? 0).toFixed(1)}%`,
                    }}
                  />
                  <div
                    className="edash-mix-seg is-grid"
                    style={{
                      width: `${(100 - (summary.autarkyPercent ?? 0)).toFixed(1)}%`,
                    }}
                  />
                </div>
              </div>

              {summary.hasPvYield && (
                <div className="edash-mix-group">
                  <div className="edash-mix-head tabular">
                    <span>PV Utilization</span>
                    <span>
                      {summary.selfConsumptionPercent !== null
                        ? `${Math.round(summary.selfConsumptionPercent)}% Self · ${Math.round(100 - summary.selfConsumptionPercent)}% Export`
                        : '—'}
                    </span>
                  </div>
                  <div className="edash-mix-bar">
                    <div
                      className="edash-mix-seg is-pv"
                      style={{
                        width: `${(summary.selfConsumptionPercent ?? 0).toFixed(1)}%`,
                      }}
                    />
                    <div
                      className="edash-mix-seg is-export"
                      style={{
                        width: `${(100 - (summary.selfConsumptionPercent ?? 0)).toFixed(1)}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="edash-ledger tabular">
                <div className="edash-ledger-row">
                  <span>
                    <ArrowDownLeft size={12} color="var(--accent-amber)" /> Grid
                    Import ({formatKwh(summary.gridImportKwh)} kWh ×{' '}
                    {effectiveConfig.importPricePerKwh.toFixed(3)} {cur})
                  </span>
                  <strong>{formatMoney(summary.importCost, cur)}</strong>
                </div>
                <div className="edash-ledger-row">
                  <span>Standing Charge (prorated)</span>
                  <span>{formatMoney(summary.baseFeeProrated, cur)}</span>
                </div>
                {summary.exportRevenue > 0 && (
                  <div className="edash-ledger-row is-credit">
                    <span>
                      <ArrowUpRight size={12} color="var(--accent-sky)" /> Feed-In
                      Revenue ({formatKwh(summary.gridExportKwh)} kWh ×{' '}
                      {effectiveConfig.exportPricePerKwh.toFixed(3)} {cur})
                    </span>
                    <strong>−{formatMoney(summary.exportRevenue, cur)}</strong>
                  </div>
                )}
                <div className="edash-ledger-row is-total">
                  <span>Net Energy Cost</span>
                  <strong>{formatMoney(summary.netCost, cur)}</strong>
                </div>
                {summary.totalPvBenefit > 0 && (
                  <div className="edash-ledger-row is-benefit">
                    <span>Total PV Financial Benefit (Savings + Export)</span>
                    <strong>+{formatMoney(summary.totalPvBenefit, cur)}</strong>
                  </div>
                )}
              </div>
            </section>

            {/* Per-Source Metering Table */}
            <section className="edash-panel">
              <div className="edash-panel-head">
                <h2 className="edash-section-title">
                  Metered Sources &amp; Consumers
                </h2>
                <span className="energy-period-chip tabular">
                  {summary.sourceTotals.length} sources
                </span>
              </div>

              <div className="energy-table-wrap">
                <table className="energy-table">
                  <thead>
                    <tr>
                      <th>Source</th>
                      <th>DbLog Series</th>
                      <th className="num">Energy</th>
                      <th className="num">Value ({cur})</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.sourceTotals.map((item) => {
                      const roleMeta = ENERGY_ROLE_META.find(
                        (m) => m.value === item.source.role
                      );
                      return (
                        <tr key={item.source.id}>
                          <td>
                            <div className="edash-src-cell">
                              <span
                                className="energy-medium-dot"
                                style={{ background: item.source.color }}
                              />
                              <div>
                                <div className="energy-meter-room">
                                  {item.source.label}
                                </div>
                                <div className="edash-src-role">
                                  {roleMeta?.shortLabel}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td>
                            <span className="mono energy-meter-id">
                              {item.source.device}:{item.source.reading}
                            </span>
                          </td>
                          <td className="num tabular energy-meter-eval">
                            <div className="energy-meter-eval-cell">
                              <span>{formatKwh(item.totalKwh)} kWh</span>
                              <span
                                className="energy-meter-share-track"
                                aria-hidden="true"
                              >
                                <span
                                  className="energy-meter-share-fill"
                                  style={{
                                    width: `${item.sharePercent.toFixed(1)}%`,
                                    background: item.source.color,
                                  }}
                                />
                              </span>
                            </div>
                          </td>
                          <td className="num tabular">
                            {formatMoney(item.estimatedAmount, cur)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {selectedDbRepRollups.length > 0 && (
                <div className="edash-dbrep-box">
                  <div className="edash-dbrep-head">
                    Pre-computed <code className="mono">93_DbRep</code> Rollups (
                    {effectiveConfig.dbRepDevice})
                  </div>
                  <div className="edash-dbrep-list tabular">
                    {selectedDbRepRollups.slice(0, 6).map((r) => (
                      <span key={r.readingKey} className="energy-period-chip">
                        {r.periodLabel} · {r.device}:{r.reading} ={' '}
                        <strong>{formatKwh(r.value)}</strong>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Dedicated FHEM Energy Widgets (Minol eMonitoring, DOIF counters, Utility Meters) */}
          {energyWidgetsSection}
        </>
      )}
    </div>
  );
}
