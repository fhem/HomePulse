import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { LineChart, Plus, Trash2, X } from 'lucide-react';
import {
  discoverDbLogDevices,
  inferReadingStyle,
  inferReadingUnit,
  listPlottableReadingsForDevice,
  PLOT_COLOR_PALETTE,
  PLOT_RANGE_PRESETS,
} from '../../lib/fhem/dblog';
import { compareRoomNames } from '../../lib/fhem/normalizer';
import { useDeviceStore } from '../../store/useDeviceStore';
import type {
  PlotCardHeight,
  PlotSeriesConfig,
  PlotSeriesStyle,
  PlotTimeRangePreset,
  PlotWidgetConfig,
  PlotYAxisSide,
} from '../../types/fhem';

interface PlotEditorModalProps {
  open: boolean;
  initialPlot: PlotWidgetConfig | null;
  onSave: (plot: PlotWidgetConfig) => void;
  onClose: () => void;
}

const MAX_SERIES = 6;

function createPlotId(): string {
  return `plot_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function createSeriesId(device: string, reading: string, idx: number): string {
  const clean = `${device}:${reading}`.replace(/[^A-Za-z0-9._:-]/g, '');
  return clean || `series_${idx}_${Date.now().toString(36)}`;
}

export function PlotEditorModal({
  open,
  initialPlot,
  onSave,
  onClose,
}: PlotEditorModalProps) {
  const deviceIds = useDeviceStore((s) => s.deviceIds);
  const visibleDeviceIds = useDeviceStore((s) => s.visibleDeviceIds);
  const rooms = useDeviceStore((s) => s.rooms);

  // Key memos strictly on structural indices (never live MQTT reading updates)
  // so incoming FHEM telemetry never re-renders the editor or wipes user inputs.
  const discoveredDbLogs = useMemo(
    () => discoverDbLogDevices(useDeviceStore.getState().devices),
    [deviceIds]
  );

  const sortedDevices = useMemo(() => {
    const devicesMap = useDeviceStore.getState().devices;
    return visibleDeviceIds
      .map((id) => devicesMap[id])
      .filter((d): d is NonNullable<typeof d> => Boolean(d))
      .sort((a, b) =>
        a.alias.localeCompare(b.alias, undefined, { sensitivity: 'base' })
      );
  }, [visibleDeviceIds]);

  const [title, setTitle] = useState('');
  const [dbLogDevice, setDbLogDevice] = useState('');
  const [range, setRange] = useState<PlotTimeRangePreset>('24h');
  const [height, setHeight] = useState<PlotCardHeight>('normal');
  const [room, setRoom] = useState('');
  const [showOnDashboard, setShowOnDashboard] = useState(true);
  const [series, setSeries] = useState<PlotSeriesConfig[]>([]);
  const [validationError, setValidationError] = useState<string | null>(null);
  const initSessionKeyRef = useRef<string | null>(null);

  // Initialize form fields strictly once when the modal opens (or switches target plot),
  // never on background MQTT telemetry updates while the user is typing.
  const targetPlotKey = initialPlot ? initialPlot.id : '__new__';
  useEffect(() => {
    if (!open) {
      initSessionKeyRef.current = null;
      return;
    }
    if (initSessionKeyRef.current === targetPlotKey) return;
    initSessionKeyRef.current = targetPlotKey;

    setValidationError(null);
    if (initialPlot) {
      setTitle(initialPlot.title);
      setDbLogDevice(initialPlot.dbLogDevice ?? '');
      setRange(initialPlot.range);
      setHeight(initialPlot.height ?? 'normal');
      setRoom(initialPlot.room ?? '');
      setShowOnDashboard(initialPlot.showOnDashboard);
      setSeries(initialPlot.series.map((s) => ({ ...s })));
    } else {
      const firstDev =
        sortedDevices.find(
          (d) => listPlottableReadingsForDevice(d).length > 0
        ) ?? sortedDevices[0];
      const firstReading = firstDev
        ? listPlottableReadingsForDevice(firstDev)[0]
        : null;

      setTitle(firstDev ? `${firstDev.alias} History` : 'New DbLog Plot');
      setDbLogDevice('');
      setRange('24h');
      setHeight('normal');
      setRoom('');
      setShowOnDashboard(true);
      setSeries(
        firstDev && firstReading
          ? [
              {
                id: createSeriesId(firstDev.name, firstReading.reading, 0),
                device: firstDev.name,
                reading: firstReading.reading,
                label: `${firstDev.alias} · ${firstReading.reading}`,
                color: PLOT_COLOR_PALETTE[0],
                style: inferReadingStyle(
                  firstReading.reading,
                  firstReading.currentValue
                ),
                yAxis: 'left',
                unit: firstReading.unit,
              },
            ]
          : []
      );
    }
  }, [open, targetPlotKey, initialPlot, sortedDevices]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleAddSeries = () => {
    if (series.length >= MAX_SERIES) return;
    const existingKeys = new Set(series.map((s) => `${s.device}:${s.reading}`));
    const primaryUnit = series[0]?.unit || '';

    // Pick next unused device+reading combination
    let chosenDev = sortedDevices[0];
    let chosenReading = chosenDev
      ? listPlottableReadingsForDevice(chosenDev)[0]?.reading ?? 'state'
      : 'temperature';
    let chosenCurrentVal = '';
    let chosenUnit = '';

    outer: for (const dev of sortedDevices) {
      const opts = listPlottableReadingsForDevice(dev);
      for (const opt of opts) {
        if (!existingKeys.has(`${dev.name}:${opt.reading}`)) {
          chosenDev = dev;
          chosenReading = opt.reading;
          chosenCurrentVal = opt.currentValue;
          chosenUnit = opt.unit;
          break outer;
        }
      }
    }

    const devName = chosenDev?.name ?? '';
    const inferredUnit = chosenUnit || inferReadingUnit(chosenReading, chosenCurrentVal);
    const useRightAxis: PlotYAxisSide =
      series.length > 0 && primaryUnit && inferredUnit && inferredUnit !== primaryUnit
        ? 'right'
        : 'left';

    const nextSeries: PlotSeriesConfig = {
      id: createSeriesId(devName || 'dev', chosenReading, series.length),
      device: devName,
      reading: chosenReading,
      label: chosenDev ? `${chosenDev.alias} · ${chosenReading}` : chosenReading,
      color: PLOT_COLOR_PALETTE[series.length % PLOT_COLOR_PALETTE.length],
      style:
        series.length === 0
          ? inferReadingStyle(chosenReading, chosenCurrentVal)
          : inferReadingStyle(chosenReading, chosenCurrentVal) === 'step'
            ? 'step'
            : 'line',
      yAxis: useRightAxis,
      unit: inferredUnit,
    };

    setSeries((prev) => [...prev, nextSeries]);
  };

  const updateSeriesAt = (
    idx: number,
    patch: Partial<PlotSeriesConfig>
  ) => {
    setSeries((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    );
  };

  const handleDeviceChange = (idx: number, nextDeviceName: string) => {
    const dev = useDeviceStore.getState().devices[nextDeviceName];
    const opts = dev ? listPlottableReadingsForDevice(dev) : [];
    const nextReading = opts[0]?.reading ?? 'state';
    const nextCurrentVal = opts[0]?.currentValue ?? '';
    const nextUnit = opts[0]?.unit ?? inferReadingUnit(nextReading, nextCurrentVal);
    const primaryUnit = idx > 0 ? series[0]?.unit || '' : '';

    updateSeriesAt(idx, {
      device: nextDeviceName,
      reading: nextReading,
      label: dev ? `${dev.alias} · ${nextReading}` : nextReading,
      unit: nextUnit,
      style:
        idx === 0
          ? inferReadingStyle(nextReading, nextCurrentVal)
          : inferReadingStyle(nextReading, nextCurrentVal) === 'step'
            ? 'step'
            : 'line',
      yAxis:
        idx > 0 && primaryUnit && nextUnit && nextUnit !== primaryUnit
          ? 'right'
          : 'left',
    });
  };

  const handleReadingChange = (idx: number, nextReading: string) => {
    const item = series[idx];
    const dev = item ? useDeviceStore.getState().devices[item.device] : undefined;
    const rawVal = dev?.readings[nextReading]?.value ?? '';
    const nextUnit = inferReadingUnit(nextReading, rawVal);
    const primaryUnit = idx > 0 ? series[0]?.unit || '' : '';

    updateSeriesAt(idx, {
      reading: nextReading,
      label: dev ? `${dev.alias} · ${nextReading}` : nextReading,
      unit: nextUnit,
      style:
        idx === 0
          ? inferReadingStyle(nextReading, rawVal)
          : inferReadingStyle(nextReading, rawVal) === 'step'
            ? 'step'
            : 'line',
      yAxis:
        idx > 0 && primaryUnit && nextUnit && nextUnit !== primaryUnit
          ? 'right'
          : item?.yAxis ?? 'left',
    });
  };

  const handleRemoveSeries = (idx: number) => {
    setSeries((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setValidationError('Please enter a title for the plot widget.');
      return;
    }

    const validSeries: PlotSeriesConfig[] = [];
    const seenIds = new Set<string>();
    for (let i = 0; i < series.length; i++) {
      const s = series[i];
      const dev = s.device.trim();
      const rd = s.reading.trim();
      if (!dev || !rd) {
        setValidationError(`Series #${i + 1} needs both a device and a reading.`);
        return;
      }
      let id = `${dev}:${rd}`;
      if (seenIds.has(id)) {
        id = `${dev}:${rd}:${i}`;
      }
      seenIds.add(id);
      validSeries.push({
        ...s,
        id,
        device: dev,
        reading: rd,
        label: s.label?.trim() || `${dev} · ${rd}`,
        unit: s.unit?.trim() || undefined,
      });
    }

    if (validSeries.length === 0) {
      setValidationError('Add at least one device reading series to plot.');
      return;
    }

    const saved: PlotWidgetConfig = {
      id: initialPlot?.id || createPlotId(),
      title: cleanTitle,
      range,
      series: validSeries,
      showOnDashboard,
      height,
      ...(dbLogDevice.trim() ? { dbLogDevice: dbLogDevice.trim() } : {}),
      ...(room.trim() ? { room: room.trim() } : {}),
    };

    onSave(saved);
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="plot-editor-title"
      onClick={onClose}
    >
      <div
        className="modal-card plot-editor-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ minWidth: 0 }}>
            <h2
              id="plot-editor-title"
              style={{
                margin: 0,
                fontSize: 17,
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <LineChart size={17} color="var(--accent-sky)" />
              {initialPlot ? 'Edit DbLog Plot Widget' : 'Create DbLog Plot Widget'}
            </h2>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
              Plot up to {MAX_SERIES} FHEM readings over time from 93_DbLog (PostgreSQL / SQL) with dual Y-axes.
            </div>
          </div>
          <button
            type="button"
            className="btn btn-icon"
            onClick={onClose}
            aria-label="Close plot editor"
          >
            <X size={16} />
          </button>
        </div>

        <form className="modal-body" onSubmit={handleSubmit}>
          {/* General Plot Metadata */}
          <div className="plot-editor-grid">
            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label" htmlFor="plot-title">
                Plot Title
              </label>
              <input
                id="plot-title"
                type="text"
                className="field-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Living Room Climate & Valve"
                maxLength={80}
                required
              />
            </div>

            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label" htmlFor="plot-dblog">
                93_DbLog Source Device
              </label>
              {discoveredDbLogs.length > 0 ? (
                <select
                  id="plot-dblog"
                  className="field-select mono"
                  value={dbLogDevice}
                  onChange={(e) => setDbLogDevice(e.target.value)}
                >
                  <option value="">
                    Default ({discoveredDbLogs[0].name}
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
                <input
                  id="plot-dblog"
                  type="text"
                  className="field-input mono"
                  value={dbLogDevice}
                  onChange={(e) => setDbLogDevice(e.target.value)}
                  placeholder="Auto-detect (or enter e.g. myDbLog)"
                />
              )}
            </div>

            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label" htmlFor="plot-range">
                Default Time Range
              </label>
              <select
                id="plot-range"
                className="field-select"
                value={range}
                onChange={(e) => setRange(e.target.value as PlotTimeRangePreset)}
              >
                {PLOT_RANGE_PRESETS.map((p) => (
                  <option key={p.value} value={p.value}>
                    Last {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label" htmlFor="plot-room">
                Also Show in Room (optional)
              </label>
              <select
                id="plot-room"
                className="field-select"
                value={room}
                onChange={(e) => setRoom(e.target.value)}
              >
                <option value="">Plots view only</option>
                {[...rooms].sort(compareRoomNames).map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label" htmlFor="plot-height">
                Chart Height
              </label>
              <select
                id="plot-height"
                className="field-select"
                value={height}
                onChange={(e) => setHeight(e.target.value as PlotCardHeight)}
              >
                <option value="compact">Compact (190 px)</option>
                <option value="normal">Standard (240 px)</option>
                <option value="tall">Tall (320 px)</option>
              </select>
            </div>

            <div
              className="field-group"
              style={{
                marginBottom: 0,
                display: 'flex',
                alignItems: 'flex-end',
                paddingBottom: 6,
              }}
            >
              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  cursor: 'pointer',
                  fontSize: 13,
                }}
              >
                <input
                  type="checkbox"
                  checked={showOnDashboard}
                  onChange={(e) => setShowOnDashboard(e.target.checked)}
                />
                Pin to Home Overview Dashboard
              </label>
            </div>
          </div>

          {/* Series Configuration List */}
          <section className="plot-editor-series-section">
            <div className="dash-custom-bar">
              <h3 className="dash-custom-heading">
                Data Series ({series.length} / {MAX_SERIES})
              </h3>
              <button
                type="button"
                className="btn btn-sm"
                onClick={handleAddSeries}
                disabled={series.length >= MAX_SERIES}
              >
                <Plus size={13} />
                Add Series
              </button>
            </div>

            <div className="plot-series-editor-list">
              {series.map((item, idx) => {
                const selectedDev = useDeviceStore.getState().devices[item.device];
                const readingOptions = selectedDev
                  ? listPlottableReadingsForDevice(selectedDev)
                  : [];
                const allReadingKeys = selectedDev
                  ? Object.keys(selectedDev.readings).sort()
                  : [];
                const listedReadings = new Set(
                  readingOptions.map((r) => r.reading)
                );
                const extraReadings = allReadingKeys.filter(
                  (r) => !listedReadings.has(r)
                );
                const isCustomReading =
                  item.reading.length > 0 &&
                  !allReadingKeys.includes(item.reading);

                return (
                  <div key={`${item.id}-${idx}`} className="plot-series-editor-row">
                    <div className="plot-series-row-top">
                      <span className="plot-series-index tabular">#{idx + 1}</span>
                      <div className="plot-color-swatches" role="group" aria-label="Series color">
                        {PLOT_COLOR_PALETTE.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            className={`plot-color-dot ${item.color === hex ? 'active' : ''}`}
                            style={{ background: hex }}
                            onClick={() => updateSeriesAt(idx, { color: hex })}
                            title={`Color ${hex}`}
                            aria-label={`Select color ${hex}`}
                          />
                        ))}
                      </div>
                      <button
                        type="button"
                        className="device-icon-btn plot-delete-btn"
                        onClick={() => handleRemoveSeries(idx)}
                        disabled={series.length <= 1}
                        title="Remove series"
                        aria-label={`Remove series ${idx + 1}`}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>

                    <div className="plot-series-fields">
                      <div className="field-group" style={{ marginBottom: 0 }}>
                        <label className="field-label">FHEM Device</label>
                        <select
                          className="field-select"
                          value={item.device}
                          onChange={(e) => handleDeviceChange(idx, e.target.value)}
                        >
                          {!selectedDev && item.device && (
                            <option value={item.device}>{item.device}</option>
                          )}
                          {sortedDevices.map((dev) => (
                            <option key={dev.name} value={dev.name}>
                              {dev.alias} ({dev.name})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="field-group" style={{ marginBottom: 0 }}>
                        <label className="field-label">Reading</label>
                        {selectedDev ? (
                          <select
                            className="field-select mono"
                            value={item.reading}
                            onChange={(e) =>
                              handleReadingChange(idx, e.target.value)
                            }
                          >
                            {isCustomReading && (
                              <option value={item.reading}>
                                {item.reading} (custom)
                              </option>
                            )}
                            {readingOptions.length > 0 && (
                              <optgroup label="Recommended Readings">
                                {readingOptions.map((opt) => (
                                  <option key={opt.reading} value={opt.reading}>
                                    {opt.reading} ({opt.currentValue})
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            {extraReadings.length > 0 && (
                              <optgroup label="Other Readings">
                                {extraReadings.map((rd) => (
                                  <option key={rd} value={rd}>
                                    {rd}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                          </select>
                        ) : (
                          <input
                            type="text"
                            className="field-input mono"
                            value={item.reading}
                            onChange={(e) =>
                              updateSeriesAt(idx, { reading: e.target.value })
                            }
                            placeholder="e.g. temperature"
                          />
                        )}
                      </div>

                      <div className="field-group" style={{ marginBottom: 0 }}>
                        <label className="field-label">Legend Label</label>
                        <input
                          type="text"
                          className="field-input"
                          value={item.label ?? ''}
                          onChange={(e) =>
                            updateSeriesAt(idx, { label: e.target.value })
                          }
                          placeholder="Series label"
                          maxLength={60}
                        />
                      </div>

                      <div className="plot-series-subgrid">
                        <div className="field-group" style={{ marginBottom: 0 }}>
                          <label className="field-label">Style</label>
                          <select
                            className="field-select"
                            value={item.style}
                            onChange={(e) =>
                              updateSeriesAt(idx, {
                                style: e.target.value as PlotSeriesStyle,
                              })
                            }
                          >
                            <option value="area">Area</option>
                            <option value="line">Line</option>
                            <option value="step">Step</option>
                            <option value="bar">Bars</option>
                          </select>
                        </div>

                        <div className="field-group" style={{ marginBottom: 0 }}>
                          <label className="field-label">Y-Axis</label>
                          <select
                            className="field-select"
                            value={item.yAxis}
                            onChange={(e) =>
                              updateSeriesAt(idx, {
                                yAxis: e.target.value as PlotYAxisSide,
                              })
                            }
                          >
                            <option value="left">Left</option>
                            <option value="right">Right</option>
                          </select>
                        </div>

                        <div className="field-group" style={{ marginBottom: 0 }}>
                          <label className="field-label">Unit</label>
                          <input
                            type="text"
                            className="field-input"
                            value={item.unit ?? ''}
                            onChange={(e) =>
                              updateSeriesAt(idx, { unit: e.target.value })
                            }
                            placeholder="°C, %, W"
                            maxLength={16}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {validationError && (
            <div style={{ fontSize: 12.5, color: 'var(--accent-rose)' }} role="alert">
              {validationError}
            </div>
          )}

          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: 8,
              paddingTop: 6,
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              {initialPlot ? 'Save Changes' : 'Create Plot Widget'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
