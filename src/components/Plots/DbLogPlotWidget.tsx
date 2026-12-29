import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  Pencil,
  Pin,
  PinOff,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  buildPlotCsv,
  buildSeriesKey,
  computeSeriesStats,
  discoverDbLogDevices,
  formatPlotValue,
  getRangeDurationMs,
  parseDbLogValue,
  PLOT_RANGE_PRESETS,
  queryDbLogSeries,
  resolveActiveDbLogDevice,
} from '../../lib/fhem/dblog';
import { useAuthStore } from '../../store/useAuthStore';
import { useDeviceStore } from '../../store/useDeviceStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type {
  DbLogSeriesResult,
  PlotCardHeight,
  PlotSeriesConfig,
  PlotTimeRangePreset,
} from '../../types/fhem';
import { InteractivePlotChart } from './InteractivePlotChart';

export interface DbLogPlotWidgetProps {
  title: string;
  subtitle?: string;
  series: readonly PlotSeriesConfig[];
  initialRange?: PlotTimeRangePreset;
  dbLogDeviceOverride?: string;
  heightVariant?: PlotCardHeight;
  embedded?: boolean;
  isPinnedOnDashboard?: boolean;
  onToggleDashboardPin?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onSaveAsPlot?: (currentRange: PlotTimeRangePreset) => void;
}

function toDatetimeLocalValue(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function formatWindowSummary(fromMs: number, toMs: number): string {
  const from = new Date(fromMs);
  const to = new Date(toMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  const sameDay =
    from.getFullYear() === to.getFullYear() &&
    from.getMonth() === to.getMonth() &&
    from.getDate() === to.getDate();

  if (sameDay) {
    return `${pad(from.getDate())}.${pad(from.getMonth() + 1)}.${from.getFullYear()} · ${pad(
      from.getHours()
    )}:${pad(from.getMinutes())} – ${pad(to.getHours())}:${pad(to.getMinutes())}`;
  }
  return `${pad(from.getDate())}.${pad(from.getMonth() + 1)} ${pad(
    from.getHours()
  )}:${pad(from.getMinutes())} – ${pad(to.getDate())}.${pad(
    to.getMonth() + 1
  )} ${pad(to.getHours())}:${pad(to.getMinutes())}`;
}

export function DbLogPlotWidget({
  title,
  subtitle,
  series,
  initialRange = '24h',
  dbLogDeviceOverride,
  heightVariant = 'normal',
  embedded = false,
  isPinnedOnDashboard,
  onToggleDashboardPin,
  onEdit,
  onDelete,
  onSaveAsPlot,
}: DbLogPlotWidgetProps) {
  const fhemBaseUrl = useSettingsStore((s) => s.fhemBaseUrl);
  const globalDbLogDevice = useSettingsStore((s) => s.dbLogDevice);
  const dataSourceMode = useDeviceStore((s) => s.dataSourceMode);
  const deviceIds = useDeviceStore((s) => s.deviceIds);

  const dbLogInfo = useMemo(() => {
    const devicesMap = useDeviceStore.getState().devices;
    const discovered = discoverDbLogDevices(devicesMap);
    const activeName = resolveActiveDbLogDevice(
      devicesMap,
      dbLogDeviceOverride,
      globalDbLogDevice
    );
    const matched = discovered.find((d) => d.name === activeName) ?? null;
    return {
      activeName,
      matched,
      discoveredCount: discovered.length,
    };
  }, [deviceIds, dbLogDeviceOverride, globalDbLogDevice]);

  const [rangePreset, setRangePreset] =
    useState<PlotTimeRangePreset>(initialRange);
  const [queryWindowEndMs, setQueryWindowEndMs] = useState<number>(() =>
    Date.now()
  );
  const [liveHeadMs, setLiveHeadMs] = useState<number | null>(null);
  const [isLiveAnchored, setIsLiveAnchored] = useState(true);
  const [customWindow, setCustomWindow] = useState<{
    fromMs: number;
    toMs: number;
  } | null>(null);
  const [zoomWindow, setZoomWindow] = useState<{
    fromMs: number;
    toMs: number;
  } | null>(null);
  const [showCustomPopover, setShowCustomPopover] = useState(false);
  const [customFromInput, setCustomFromInput] = useState('');
  const [customToInput, setCustomToInput] = useState('');

  const [hiddenSeriesIds, setHiddenSeriesIds] = useState<Set<string>>(
    () => new Set()
  );
  const [resultsByKey, setResultsByKey] = useState<
    Record<string, DbLogSeriesResult>
  >({});
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const forceNextFetchRef = useRef(false);

  // Sync preset if parent updates saved plot configuration
  useEffect(() => {
    setRangePreset(initialRange);
  }, [initialRange]);

  const baseFromMs = customWindow
    ? customWindow.fromMs
    : queryWindowEndMs - getRangeDurationMs(rangePreset);
  const baseToMs = customWindow ? customWindow.toMs : queryWindowEndMs;
  const liveDisplayToMs =
    isLiveAnchored && !customWindow && liveHeadMs !== null
      ? Math.max(baseToMs, liveHeadMs)
      : baseToMs;
  const viewFromMs = zoomWindow ? zoomWindow.fromMs : baseFromMs;
  const viewToMs = zoomWindow ? zoomWindow.toMs : liveDisplayToMs;

  const seriesSignature = useMemo(
    () => series.map((s) => `${s.device}:${s.reading}`).join('|'),
    [series]
  );

  // Query 93_DbLog (or demo generator) whenever window, series, or DbLog device changes
  useEffect(() => {
    if (series.length === 0) {
      setResultsByKey({});
      setError(null);
      return;
    }

    if (dataSourceMode === 'live' && !dbLogInfo.activeName) {
      setResultsByKey({});
      setError(
        'No FHEM 93_DbLog device detected. Define a DbLog device in FHEM or select one in Settings.'
      );
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const forceRefresh = forceNextFetchRef.current;
    forceNextFetchRef.current = false;

    setIsLoading(true);
    setError(null);

    const specs = series.map((s) => ({ device: s.device, reading: s.reading }));

    void queryDbLogSeries({
      baseUrl: fhemBaseUrl,
      dbLogDevice: dbLogInfo.activeName || 'demoDbLog',
      fromMs: baseFromMs,
      toMs: baseToMs,
      specs,
      mode: dataSourceMode,
      devices: useDeviceStore.getState().devices,
      bearerToken: useAuthStore.getState().session?.accessToken,
      forceRefresh,
      signal: controller.signal,
    })
      .then((data) => {
        if (controller.signal.aborted) return;
        setResultsByKey(data);
        setIsLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted || (err as Error)?.name === 'AbortError') {
          return;
        }
        const msg =
          err instanceof Error ? err.message : 'DbLog query failed.';
        setError(msg);
        setIsLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [
    seriesSignature,
    baseFromMs,
    baseToMs,
    fhemBaseUrl,
    dbLogInfo.activeName,
    dataSourceMode,
    refreshNonce,
  ]);

  // Granular live MQTT tail append: listens ONLY to plotted device/reading pairs
  // when the chart is anchored to Live "Now", keeping the right edge real-time!
  useEffect(() => {
    if (!isLiveAnchored || customWindow !== null || series.length === 0) return;

    const watchedMap = new Map<string, Set<string>>();
    for (const s of series) {
      let set = watchedMap.get(s.device);
      if (!set) {
        set = new Set<string>();
        watchedMap.set(s.device, set);
      }
      set.add(s.reading);
    }

    const unsubscribe = useDeviceStore.subscribe((state, prevState) => {
      const nowMs = Date.now();
      const updates: Array<{
        key: string;
        value: number;
        raw: string;
        isDiscrete: boolean;
      }> = [];

      for (const [devName, readingSet] of watchedMap.entries()) {
        const curDev = state.devices[devName];
        const prevDev = prevState.devices[devName];
        if (!curDev || curDev === prevDev) continue;

        for (const readingName of readingSet) {
          const curReading = curDev.readings[readingName];
          const prevReading = prevDev?.readings[readingName];
          if (
            !curReading ||
            (prevReading &&
              curReading.value === prevReading.value &&
              curReading.time === prevReading.time)
          ) {
            continue;
          }
          const parsed = parseDbLogValue(curReading.value);
          if (!parsed) continue;
          updates.push({
            key: buildSeriesKey(devName, readingName),
            value: parsed.value,
            raw: curReading.value,
            isDiscrete: parsed.isDiscrete,
          });
        }
      }

      if (updates.length === 0) return;

      // Advance only the visual right edge without re-querying FHEM DbLog
      setLiveHeadMs(nowMs);
      setResultsByKey((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const upd of updates) {
          const existing = prev[upd.key];
          if (!existing) continue;
          const lastPt = existing.points[existing.points.length - 1];
          if (
            lastPt &&
            nowMs - lastPt.timestamp < 2000 &&
            lastPt.value === upd.value
          ) {
            continue;
          }
          const nextPoints = [
            ...existing.points,
            { timestamp: nowMs, value: upd.value, rawValue: upd.raw },
          ];
          next[upd.key] = {
            ...existing,
            points: nextPoints,
            stats: computeSeriesStats(nextPoints),
          };
          changed = true;
        }
        return changed ? next : prev;
      });
    });

    return unsubscribe;
  }, [isLiveAnchored, customWindow, seriesSignature, series]);

  const handleSelectPreset = (preset: PlotTimeRangePreset) => {
    setRangePreset(preset);
    setCustomWindow(null);
    setZoomWindow(null);
    setIsLiveAnchored(true);
    setLiveHeadMs(null);
    setQueryWindowEndMs(Date.now());
    setShowCustomPopover(false);
  };

  const handleStepWindow = (direction: -1 | 1) => {
    const duration = baseToMs - baseFromMs;
    const step = Math.max(60_000, Math.round(duration * 0.75));
    const nowMs = Date.now();

    if (customWindow) {
      const nextFrom = customWindow.fromMs + direction * step;
      const nextTo = customWindow.toMs + direction * step;
      setCustomWindow({ fromMs: nextFrom, toMs: nextTo });
      setZoomWindow(null);
      setLiveHeadMs(null);
      setIsLiveAnchored(false);
      return;
    }

    const nextEnd = Math.min(nowMs, queryWindowEndMs + direction * step);
    const anchored = direction > 0 && nowMs - nextEnd < 5_000;
    setQueryWindowEndMs(anchored ? nowMs : nextEnd);
    setLiveHeadMs(null);
    setIsLiveAnchored(anchored);
    setZoomWindow(null);
  };

  const handleJumpToLive = () => {
    setCustomWindow(null);
    setZoomWindow(null);
    setIsLiveAnchored(true);
    setLiveHeadMs(null);
    setQueryWindowEndMs(Date.now());
    forceNextFetchRef.current = true;
    setRefreshNonce((n) => n + 1);
  };

  const handleRefresh = () => {
    if (isLiveAnchored && !customWindow) {
      setQueryWindowEndMs(Date.now());
      setLiveHeadMs(null);
    }
    forceNextFetchRef.current = true;
    setRefreshNonce((n) => n + 1);
  };

  const handleOpenCustomRange = () => {
    setCustomFromInput(toDatetimeLocalValue(viewFromMs));
    setCustomToInput(toDatetimeLocalValue(viewToMs));
    setShowCustomPopover((v) => !v);
  };

  const handleApplyCustomRange = () => {
    const fromParsed = Date.parse(customFromInput);
    const toParsed = Date.parse(customToInput);
    if (!Number.isFinite(fromParsed) || !Number.isFinite(toParsed)) return;
    if (toParsed <= fromParsed) return;
    setCustomWindow({ fromMs: fromParsed, toMs: toParsed });
    setZoomWindow(null);
    setIsLiveAnchored(false);
    setShowCustomPopover(false);
  };

  const toggleSeriesVisibility = useCallback((seriesId: string) => {
    setHiddenSeriesIds((prev) => {
      const next = new Set(prev);
      if (next.has(seriesId)) {
        next.delete(seriesId);
      } else {
        next.add(seriesId);
      }
      return next;
    });
  }, []);

  const handleExportCsv = () => {
    const csv = buildPlotCsv(series, resultsByKey);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    const safeName = title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'homepulse-plot';
    anchor.href = url;
    anchor.download = `${safeName}-${rangePreset}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  };

  const chartHeight =
    heightVariant === 'compact' ? 190 : heightVariant === 'tall' ? 320 : 240;

  const hasDualAxis = useMemo(
    () => series.some((s) => s.yAxis === 'right'),
    [series]
  );

  const totalPoints = useMemo(
    () =>
      Object.values(resultsByKey).reduce((acc, r) => acc + r.points.length, 0),
    [resultsByKey]
  );

  return (
    <article className={`plot-card ${embedded ? 'is-embedded' : ''}`}>
      {/* Header Row */}
      <div className="plot-card-header">
        <div className="plot-card-title-wrap">
          <div className="plot-card-title-row">
            <h3 className="plot-card-title">{title}</h3>
            {isLiveAnchored && !customWindow && !zoomWindow && (
              <span
                className="plot-live-badge"
                title="Live window anchored to now — incoming MQTT readings extend the graph"
              >
                <span className="plot-live-dot" />
                Live
              </span>
            )}
            <span
              className="mini-tag plot-source-tag"
              title={
                dataSourceMode === 'demo'
                  ? 'Simulated 93_DbLog PostgreSQL history (Demo Mode)'
                  : dbLogInfo.activeName
                    ? `FHEM 93_DbLog source: ${dbLogInfo.activeName}`
                    : 'No 93_DbLog device configured'
              }
            >
              <Database size={10} />
              {dataSourceMode === 'demo'
                ? 'Demo DbLog'
                : dbLogInfo.activeName
                  ? dbLogInfo.matched?.dbType
                    ? `${dbLogInfo.activeName} · ${dbLogInfo.matched.dbType}`
                    : dbLogInfo.activeName
                  : 'No DbLog'}
            </span>
          </div>
          <div className="plot-card-sub tabular">
            {subtitle ? `${subtitle} · ` : ''}
            {formatWindowSummary(viewFromMs, viewToMs)}
            {totalPoints > 0 && ` · ${totalPoints.toLocaleString()} pts`}
          </div>
        </div>

        <div className="plot-card-actions">
          {onSaveAsPlot && series.length > 0 && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => onSaveAsPlot(rangePreset)}
              title="Save this chart as a reusable Plot Widget"
            >
              <BookmarkPlus size={13} />
              Save Plot
            </button>
          )}
          {onToggleDashboardPin && (
            <button
              type="button"
              className={`device-icon-btn ${isPinnedOnDashboard ? 'is-pinned' : ''}`}
              onClick={onToggleDashboardPin}
              title={
                isPinnedOnDashboard
                  ? 'Unpin plot from Home Overview'
                  : 'Pin plot to Home Overview'
              }
              aria-label={
                isPinnedOnDashboard
                  ? `Unpin ${title} from Home Overview`
                  : `Pin ${title} to Home Overview`
              }
              aria-pressed={Boolean(isPinnedOnDashboard)}
            >
              {isPinnedOnDashboard ? <PinOff size={14} /> : <Pin size={14} />}
            </button>
          )}
          <button
            type="button"
            className="device-icon-btn"
            onClick={handleExportCsv}
            disabled={totalPoints === 0}
            title="Export visible data as CSV"
            aria-label="Export plot data as CSV"
          >
            <Download size={14} />
          </button>
          <button
            type="button"
            className="device-icon-btn"
            onClick={handleRefresh}
            disabled={isLoading}
            title="Reload data from FHEM DbLog"
            aria-label="Reload DbLog data"
          >
            <RefreshCw size={14} className={isLoading ? 'spin' : ''} />
          </button>
          {onEdit && (
            <button
              type="button"
              className="device-icon-btn"
              onClick={onEdit}
              title="Edit plot series & display options"
              aria-label={`Edit plot ${title}`}
            >
              <Pencil size={14} />
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              className="device-icon-btn plot-delete-btn"
              onClick={onDelete}
              title="Delete plot widget"
              aria-label={`Delete plot ${title}`}
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Time Range & Navigation Toolbar */}
      <div className="plot-toolbar">
        <div className="plot-range-pills" role="group" aria-label="Time range">
          {PLOT_RANGE_PRESETS.map((preset) => {
            const active =
              !customWindow && rangePreset === preset.value;
            return (
              <button
                key={preset.value}
                type="button"
                className={`plot-range-btn tabular ${active ? 'active' : ''}`}
                onClick={() => handleSelectPreset(preset.value)}
              >
                {preset.label}
              </button>
            );
          })}
          <button
            type="button"
            className={`plot-range-btn ${customWindow || showCustomPopover ? 'active' : ''}`}
            onClick={handleOpenCustomRange}
            title="Pick a custom start and end date/time"
          >
            <Calendar size={11} />
            Custom
          </button>
        </div>

        <div className="plot-nav-controls">
          {zoomWindow && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setZoomWindow(null)}
              title="Reset brush zoom (or double-click chart)"
            >
              <RotateCcw size={12} />
              Reset Zoom
            </button>
          )}
          <button
            type="button"
            className="plot-step-btn"
            onClick={() => handleStepWindow(-1)}
            title="Step backward in time"
            aria-label="Previous time window"
          >
            <ChevronLeft size={14} />
          </button>
          <button
            type="button"
            className="plot-step-btn"
            onClick={() => handleStepWindow(1)}
            disabled={isLiveAnchored && !customWindow}
            title="Step forward in time"
            aria-label="Next time window"
          >
            <ChevronRight size={14} />
          </button>
          {(!isLiveAnchored || customWindow) && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleJumpToLive}
              title="Jump back to live current time"
            >
              Now
            </button>
          )}
        </div>
      </div>

      {/* Custom Date/Time Picker Bar */}
      {showCustomPopover && (
        <div className="plot-custom-bar">
          <label className="plot-custom-field">
            <span>From</span>
            <input
              type="datetime-local"
              className="field-input plot-dt-input"
              value={customFromInput}
              onChange={(e) => setCustomFromInput(e.target.value)}
            />
          </label>
          <label className="plot-custom-field">
            <span>To</span>
            <input
              type="datetime-local"
              className="field-input plot-dt-input"
              value={customToInput}
              onChange={(e) => setCustomToInput(e.target.value)}
            />
          </label>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={handleApplyCustomRange}
            >
              Apply
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setShowCustomPopover(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Error Alert */}
      {error && (
        <div className="plot-error-banner" role="alert">
          <AlertCircle size={15} color="var(--accent-rose)" style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      {/* Interactive SVG Canvas */}
      <InteractivePlotChart
        series={series}
        resultsByKey={resultsByKey}
        fromMs={viewFromMs}
        toMs={viewToMs}
        hiddenSeriesIds={hiddenSeriesIds}
        height={chartHeight}
        isLoading={isLoading}
        isZoomed={zoomWindow !== null}
        onZoomRange={(from, to) => setZoomWindow({ fromMs: from, toMs: to })}
        onResetZoom={() => setZoomWindow(null)}
      />

      {/* Interactive Series Legend & Stats Strip */}
      {series.length > 0 && (
        <div className="plot-legend-grid">
          {series.map((s) => {
            const key = buildSeriesKey(s.device, s.reading);
            const res = resultsByKey[key];
            const isHidden = hiddenSeriesIds.has(s.id);
            const stats = res?.stats;
            const isDiscrete = res?.isDiscrete ?? false;

            return (
              <button
                key={s.id}
                type="button"
                className={`plot-legend-item ${isHidden ? 'is-hidden' : ''}`}
                onClick={() => toggleSeriesVisibility(s.id)}
                title={
                  isHidden
                    ? `Show ${s.label || key}`
                    : `Hide ${s.label || key} (${s.device}:${s.reading})`
                }
                aria-pressed={!isHidden}
              >
                <div className="plot-legend-top">
                  <span className="plot-legend-name-wrap">
                    <span
                      className={`plot-legend-indicator style-${s.style}`}
                      style={{ background: s.color, borderColor: s.color }}
                    />
                    <span className="plot-legend-name">
                      {s.label || `${s.device}:${s.reading}`}
                    </span>
                    {hasDualAxis && (
                      <span className="plot-axis-chip">
                        {s.yAxis === 'right' ? 'R' : 'L'}
                      </span>
                    )}
                  </span>
                  <span className="plot-legend-latest tabular">
                    {stats
                      ? formatPlotValue(
                          stats.latest,
                          s.unit,
                          isDiscrete,
                          stats.latestRaw
                        )
                      : '—'}
                  </span>
                </div>
                {stats && stats.count > 0 && !isDiscrete && (
                  <div className="plot-legend-stats tabular">
                    <span>min {formatPlotValue(stats.min, s.unit)}</span>
                    <span>avg {formatPlotValue(stats.avg, s.unit)}</span>
                    <span>max {formatPlotValue(stats.max, s.unit)}</span>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}

      {!embedded && (
        <div className="plot-card-hint">
          Drag horizontally on the chart to zoom · Double-click to reset · Click legend items to toggle series
        </div>
      )}
    </article>
  );
}
