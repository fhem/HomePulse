import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from 'react';
import {
  buildSeriesKey,
  computeNiceAxisBounds,
  downsampleLttb,
  formatAxisTimeTick,
  formatPlotValue,
  formatTooltipTimestamp,
} from '../../lib/fhem/dblog';
import type {
  DbLogDataPoint,
  DbLogSeriesResult,
  PlotSeriesConfig,
} from '../../types/fhem';

export interface InteractivePlotChartProps {
  series: readonly PlotSeriesConfig[];
  resultsByKey: Record<string, DbLogSeriesResult>;
  fromMs: number;
  toMs: number;
  hiddenSeriesIds: ReadonlySet<string>;
  height?: number;
  isLoading?: boolean;
  isZoomed?: boolean;
  onZoomRange?: (fromMs: number, toMs: number) => void;
  onResetZoom?: () => void;
}

interface ProjectedPoint {
  x: number;
  y: number;
  timestamp: number;
  value: number;
  rawValue?: string;
}

/**
 * Fritsch-Carlson monotone cubic Hermite spline path.
 * Produces smooth modern curves that strictly preserve monotonicity
 * without overshooting temperature/percentage extrema.
 */
function buildMonotoneSplinePath(pts: readonly ProjectedPoint[]): string {
  const n = pts.length;
  if (n === 0) return '';
  if (n === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  if (n === 2) {
    return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} L ${pts[1].x.toFixed(1)} ${pts[1].y.toFixed(1)}`;
  }

  const dx: number[] = new Array(n - 1);
  const dy: number[] = new Array(n - 1);
  const slopes: number[] = new Array(n - 1);

  for (let i = 0; i < n - 1; i++) {
    dx[i] = Math.max(0.0001, pts[i + 1].x - pts[i].x);
    dy[i] = pts[i + 1].y - pts[i].y;
    slopes[i] = dy[i] / dx[i];
  }

  const tangents: number[] = new Array(n);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];

  for (let i = 1; i < n - 1; i++) {
    const sPrev = slopes[i - 1];
    const sCurr = slopes[i];
    if (sPrev * sCurr <= 0) {
      tangents[i] = 0;
    } else {
      const common = dx[i - 1] + dx[i];
      tangents[i] =
        (3 * common) /
        ((common + dx[i]) / sPrev + (common + dx[i - 1]) / sCurr);
    }
  }

  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i];
    const cp1x = pts[i].x + h / 3;
    const cp1y = pts[i].y + (tangents[i] * h) / 3;
    const cp2x = pts[i + 1].x - h / 3;
    const cp2y = pts[i + 1].y - (tangents[i + 1] * h) / 3;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${pts[i + 1].x.toFixed(1)} ${pts[i + 1].y.toFixed(1)}`;
  }

  return d;
}

function buildStepAfterPath(pts: readonly ProjectedPoint[]): string {
  if (pts.length === 0) return '';
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    d += ` H ${pts[i].x.toFixed(1)} V ${pts[i].y.toFixed(1)}`;
  }
  return d;
}

function findNearestPoint(
  points: readonly DbLogDataPoint[],
  targetTs: number
): DbLogDataPoint | null {
  const n = points.length;
  if (n === 0) return null;
  if (n === 1) return points[0];

  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].timestamp < targetTs) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  const cur = points[lo];
  if (lo === 0) return cur;
  const prev = points[lo - 1];
  return Math.abs(prev.timestamp - targetTs) <= Math.abs(cur.timestamp - targetTs)
    ? prev
    : cur;
}

function formatAxisTickNumber(v: number, isDiscrete: boolean): string {
  if (isDiscrete) {
    if (v >= 0.75) return 'on';
    if (v >= 0.25) return 'mid';
    return 'off';
  }
  const abs = Math.abs(v);
  if (abs >= 10_000) return `${(v / 1000).toFixed(0)}k`;
  if (abs >= 1000) return `${(v / 1000).toFixed(1)}k`;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

export function InteractivePlotChart({
  series,
  resultsByKey,
  fromMs,
  toMs,
  hiddenSeriesIds,
  height = 240,
  isLoading = false,
  isZoomed = false,
  onZoomRange,
  onResetZoom,
}: InteractivePlotChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(640);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);
  const [brushStartX, setBrushStartX] = useState<number | null>(null);
  const [brushEndX, setBrushEndX] = useState<number | null>(null);
  const draggingRef = useRef(false);
  const uid = useId().replace(/:/g, '');

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 60) {
        setContainerWidth(Math.round(w));
      }
    };
    measure();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => measure());
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const safeFrom = Math.min(fromMs, toMs);
  const safeTo = Math.max(fromMs, toMs);
  const spanMs = Math.max(1000, safeTo - safeFrom);

  const visibleSeries = useMemo(
    () => series.filter((s) => !hiddenSeriesIds.has(s.id)),
    [series, hiddenSeriesIds]
  );

  const hasRightAxis = useMemo(
    () => visibleSeries.some((s) => s.yAxis === 'right'),
    [visibleSeries]
  );

  const padTop = 20;
  const padBottom = 30;
  const padLeft = containerWidth < 420 ? 42 : 50;
  const padRight = hasRightAxis ? (containerWidth < 420 ? 42 : 50) : 14;
  const plotW = Math.max(80, containerWidth - padLeft - padRight);
  const plotH = Math.max(80, height - padTop - padBottom);

  // Filter points to visible window and compute dual Y-axis domains + downsampled SVG paths
  const prepared = useMemo(() => {
    const maxSampledPoints = Math.max(140, Math.min(480, Math.round(plotW * 0.7)));

    const seriesEntries = visibleSeries.map((cfg) => {
      const key = buildSeriesKey(cfg.device, cfg.reading);
      const res = resultsByKey[key];
      const rawPoints = res?.points ?? [];
      const inWindow = rawPoints.filter(
        (p) => p.timestamp >= safeFrom && p.timestamp <= safeTo
      );
      const effectivePoints =
        inWindow.length > 0 ? inWindow : rawPoints.length > 0 ? inWindow : [];

      const sampled =
        cfg.style === 'bar'
          ? downsampleLttb(effectivePoints, Math.min(90, maxSampledPoints))
          : downsampleLttb(effectivePoints, maxSampledPoints);

      return {
        cfg,
        key,
        isDiscrete: res?.isDiscrete ?? false,
        allWindowPoints: effectivePoints,
        sampledPoints: sampled,
      };
    });

    const computeSideBounds = (side: 'left' | 'right') => {
      const sideEntries = seriesEntries.filter((e) => e.cfg.yAxis === side);
      if (sideEntries.length === 0) return null;

      let minV = Infinity;
      let maxV = -Infinity;
      let anyPoints = false;
      let allDiscrete = true;
      let hasBar = false;

      for (const entry of sideEntries) {
        if (!entry.isDiscrete) allDiscrete = false;
        if (entry.cfg.style === 'bar') hasBar = true;
        for (const pt of entry.allWindowPoints) {
          anyPoints = true;
          if (pt.value < minV) minV = pt.value;
          if (pt.value > maxV) maxV = pt.value;
        }
      }

      if (!anyPoints) {
        return computeNiceAxisBounds(0, 100, 5, { isDiscrete: allDiscrete });
      }

      const span = maxV - minV;
      const pad = allDiscrete ? 0 : span > 0 ? span * 0.06 : Math.max(0.5, Math.abs(minV) * 0.05);
      return computeNiceAxisBounds(
        hasBar && minV >= 0 ? 0 : minV - pad,
        maxV + pad,
        height < 210 ? 4 : 5,
        { isDiscrete: allDiscrete, forceZeroMin: hasBar && minV >= 0 }
      );
    };

    const leftBounds = computeSideBounds('left') ?? computeNiceAxisBounds(0, 100, 5);
    const rightBounds = hasRightAxis ? computeSideBounds('right') : null;

    const leftAllDiscrete =
      seriesEntries.filter((e) => e.cfg.yAxis === 'left').length > 0 &&
      seriesEntries
        .filter((e) => e.cfg.yAxis === 'left')
        .every((e) => e.isDiscrete);
    const rightAllDiscrete =
      seriesEntries.filter((e) => e.cfg.yAxis === 'right').length > 0 &&
      seriesEntries
        .filter((e) => e.cfg.yAxis === 'right')
        .every((e) => e.isDiscrete);

    const leftUnits = Array.from(
      new Set(
        seriesEntries
          .filter((e) => e.cfg.yAxis === 'left' && e.cfg.unit)
          .map((e) => e.cfg.unit as string)
      )
    );
    const rightUnits = Array.from(
      new Set(
        seriesEntries
          .filter((e) => e.cfg.yAxis === 'right' && e.cfg.unit)
          .map((e) => e.cfg.unit as string)
      )
    );

    const projectX = (ts: number) =>
      padLeft + ((ts - safeFrom) / spanMs) * plotW;

    const projectY = (val: number, side: 'left' | 'right') => {
      const b = side === 'right' && rightBounds ? rightBounds : leftBounds;
      const denom = Math.max(1e-9, b.max - b.min);
      const ratio = (val - b.min) / denom;
      return padTop + plotH - Math.max(0, Math.min(1, ratio)) * plotH;
    };

    const renderedSeries = seriesEntries.map((entry) => {
      const projected: ProjectedPoint[] = entry.sampledPoints.map((pt) => ({
        x: projectX(pt.timestamp),
        y: projectY(pt.value, entry.cfg.yAxis),
        timestamp: pt.timestamp,
        value: pt.value,
        rawValue: pt.rawValue,
      }));

      let linePath = '';
      let areaPath = '';
      const baseY = padTop + plotH;

      if (projected.length > 0) {
        if (entry.cfg.style === 'step' || entry.isDiscrete) {
          linePath = buildStepAfterPath(projected);
          if (entry.cfg.style === 'area') {
            areaPath = `${linePath} L ${projected[projected.length - 1].x.toFixed(1)} ${baseY.toFixed(1)} L ${projected[0].x.toFixed(1)} ${baseY.toFixed(1)} Z`;
          }
        } else if (entry.cfg.style === 'area' || entry.cfg.style === 'line') {
          linePath = buildMonotoneSplinePath(projected);
          if (entry.cfg.style === 'area') {
            areaPath = `${linePath} L ${projected[projected.length - 1].x.toFixed(1)} ${baseY.toFixed(1)} L ${projected[0].x.toFixed(1)} ${baseY.toFixed(1)} Z`;
          }
        }
      }

      const barZeroY = projectY(
        entry.cfg.yAxis === 'right' && rightBounds
          ? Math.max(rightBounds.min, Math.min(rightBounds.max, 0))
          : Math.max(leftBounds.min, Math.min(leftBounds.max, 0)),
        entry.cfg.yAxis
      );

      return {
        ...entry,
        projected,
        linePath,
        areaPath,
        barZeroY,
      };
    });

    const totalPoints = seriesEntries.reduce(
      (sum, e) => sum + e.allWindowPoints.length,
      0
    );

    // Compute evenly spaced X-axis time ticks
    const tickCount = Math.max(3, Math.min(7, Math.floor(plotW / 105)));
    const xTicks: Array<{ x: number; label: string; ts: number }> = [];
    for (let i = 0; i < tickCount; i++) {
      const frac = tickCount === 1 ? 0.5 : i / (tickCount - 1);
      const ts = safeFrom + frac * spanMs;
      xTicks.push({
        x: padLeft + frac * plotW,
        ts,
        label: formatAxisTimeTick(ts, spanMs),
      });
    }

    return {
      renderedSeries,
      leftBounds,
      rightBounds,
      leftAllDiscrete,
      rightAllDiscrete,
      leftUnitLabel: leftUnits.slice(0, 2).join(' / '),
      rightUnitLabel: rightUnits.slice(0, 2).join(' / '),
      xTicks,
      totalPoints,
      projectX,
      projectY,
    };
  }, [
    visibleSeries,
    resultsByKey,
    safeFrom,
    safeTo,
    spanMs,
    plotW,
    plotH,
    padLeft,
    padTop,
    hasRightAxis,
    height,
  ]);

  // Hover inspection across all visible series
  const hoverState = useMemo(() => {
    if (hoverRatio === null || prepared.totalPoints === 0) return null;
    const clampedRatio = Math.max(0, Math.min(1, hoverRatio));
    const cursorTs = safeFrom + clampedRatio * spanMs;
    const cursorX = padLeft + clampedRatio * plotW;

    const matches: Array<{
      id: string;
      label: string;
      color: string;
      unit?: string;
      isDiscrete: boolean;
      point: DbLogDataPoint;
      x: number;
      y: number;
    }> = [];

    for (const item of prepared.renderedSeries) {
      const pt = findNearestPoint(item.allWindowPoints, cursorTs);
      if (!pt) continue;
      matches.push({
        id: item.cfg.id,
        label: item.cfg.label || `${item.cfg.device}:${item.cfg.reading}`,
        color: item.cfg.color,
        unit: item.cfg.unit,
        isDiscrete: item.isDiscrete,
        point: pt,
        x: prepared.projectX(pt.timestamp),
        y: prepared.projectY(pt.value, item.cfg.yAxis),
      });
    }

    if (matches.length === 0) return null;

    // Anchor tooltip timestamp to the point closest to the cursor
    let displayTs = cursorTs;
    let bestDist = Infinity;
    for (const m of matches) {
      const dist = Math.abs(m.point.timestamp - cursorTs);
      if (dist < bestDist) {
        bestDist = dist;
        displayTs = m.point.timestamp;
      }
    }

    return {
      cursorX,
      displayTs,
      matches,
    };
  }, [hoverRatio, prepared, safeFrom, spanMs, padLeft, plotW]);

  const getRelativeX = (clientX: number): number | null => {
    const el = containerRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return null;
    return clientX - rect.left;
  };

  const handlePointerDown = (e: PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const relX = getRelativeX(e.clientX);
    if (relX === null) return;
    if (relX < padLeft || relX > padLeft + plotW) return;

    const clampedX = Math.max(padLeft, Math.min(padLeft + plotW, relX));
    setHoverRatio((clampedX - padLeft) / plotW);

    if (onZoomRange && prepared.totalPoints > 1) {
      draggingRef.current = true;
      setBrushStartX(clampedX);
      setBrushEndX(clampedX);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore synthetic event capture errors
      }
    }
  };

  const handlePointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const relX = getRelativeX(e.clientX);
    if (relX === null) return;
    const clampedX = Math.max(padLeft, Math.min(padLeft + plotW, relX));

    if (draggingRef.current) {
      setBrushEndX(clampedX);
    }

    if (relX >= padLeft - 8 && relX <= padLeft + plotW + 8) {
      setHoverRatio((clampedX - padLeft) / plotW);
    } else if (!draggingRef.current) {
      setHoverRatio(null);
    }
  };

  const finishBrush = (e: PointerEvent<SVGSVGElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore synthetic capture release
    }

    if (
      onZoomRange &&
      brushStartX !== null &&
      brushEndX !== null &&
      Math.abs(brushEndX - brushStartX) >= 16
    ) {
      const leftPx = Math.min(brushStartX, brushEndX);
      const rightPx = Math.max(brushStartX, brushEndX);
      const nextFrom = Math.round(safeFrom + ((leftPx - padLeft) / plotW) * spanMs);
      const nextTo = Math.round(safeFrom + ((rightPx - padLeft) / plotW) * spanMs);
      if (nextTo - nextFrom >= 60_000) {
        onZoomRange(nextFrom, nextTo);
      }
    }

    setBrushStartX(null);
    setBrushEndX(null);
  };

  const brushSelection =
    brushStartX !== null &&
    brushEndX !== null &&
    Math.abs(brushEndX - brushStartX) >= 6
      ? {
          x: Math.min(brushStartX, brushEndX),
          width: Math.abs(brushEndX - brushStartX),
        }
      : null;

  const tooltipFlipLeft =
    hoverState !== null && hoverState.cursorX > padLeft + plotW * 0.56;

  return (
    <div
      ref={containerRef}
      className={`plot-canvas-wrap ${isLoading ? 'is-loading' : ''}`}
      style={{ height }}
    >
      <svg
        className="plot-svg"
        width={containerWidth}
        height={height}
        viewBox={`0 0 ${containerWidth} ${height}`}
        role="img"
        aria-label="Interactive time-series plot"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishBrush}
        onPointerCancel={finishBrush}
        onPointerLeave={() => {
          if (!draggingRef.current) setHoverRatio(null);
        }}
        onDoubleClick={() => {
          if (isZoomed && onResetZoom) onResetZoom();
        }}
      >
        <defs>
          <clipPath id={`plot-clip-${uid}`}>
            <rect x={padLeft} y={padTop - 2} width={plotW} height={plotH + 4} />
          </clipPath>
          {prepared.renderedSeries.map((item, idx) => (
            <linearGradient
              key={item.cfg.id}
              id={`plot-grad-${uid}-${idx}`}
              x1="0"
              y1="0"
              x2="0"
              y2="1"
            >
              <stop offset="0%" stopColor={item.cfg.color} stopOpacity="0.28" />
              <stop offset="100%" stopColor={item.cfg.color} stopOpacity="0.01" />
            </linearGradient>
          ))}
        </defs>

        {/* Horizontal gridlines + Left Y-axis ticks */}
        {prepared.leftBounds.ticks.map((tick) => {
          const y = prepared.projectY(tick, 'left');
          return (
            <g key={`ly-${tick}`}>
              <line
                x1={padLeft}
                y1={y}
                x2={padLeft + plotW}
                y2={y}
                className="plot-grid-line"
              />
              <text
                x={padLeft - 8}
                y={y + 3.5}
                textAnchor="end"
                className="plot-axis-label tabular"
              >
                {formatAxisTickNumber(tick, prepared.leftAllDiscrete)}
              </text>
            </g>
          );
        })}

        {/* Left Y-axis unit header */}
        {prepared.leftUnitLabel && (
          <text
            x={padLeft - 8}
            y={11}
            textAnchor="end"
            className="plot-axis-unit"
          >
            {prepared.leftUnitLabel}
          </text>
        )}

        {/* Right Y-axis ticks (when dual-axis series are present) */}
        {prepared.rightBounds &&
          prepared.rightBounds.ticks.map((tick) => {
            const y = prepared.projectY(tick, 'right');
            return (
              <text
                key={`ry-${tick}`}
                x={padLeft + plotW + 8}
                y={y + 3.5}
                textAnchor="start"
                className="plot-axis-label tabular"
              >
                {formatAxisTickNumber(tick, prepared.rightAllDiscrete)}
              </text>
            );
          })}

        {prepared.rightBounds && prepared.rightUnitLabel && (
          <text
            x={padLeft + plotW + 8}
            y={11}
            textAnchor="start"
            className="plot-axis-unit"
          >
            {prepared.rightUnitLabel}
          </text>
        )}

        {/* X-axis vertical guide ticks & labels */}
        {prepared.xTicks.map((tick, idx) => (
          <g key={`x-${idx}`}>
            <line
              x1={tick.x}
              y1={padTop}
              x2={tick.x}
              y2={padTop + plotH}
              className="plot-grid-line-v"
            />
            <text
              x={tick.x}
              y={height - 8}
              textAnchor={
                idx === 0
                  ? 'start'
                  : idx === prepared.xTicks.length - 1
                    ? 'end'
                    : 'middle'
              }
              className="plot-axis-label tabular"
            >
              {tick.label}
            </text>
          </g>
        ))}

        {/* Bottom axis baseline */}
        <line
          x1={padLeft}
          y1={padTop + plotH}
          x2={padLeft + plotW}
          y2={padTop + plotH}
          className="plot-axis-baseline"
        />

        {/* Clipped data series */}
        <g clipPath={`url(#plot-clip-${uid})`}>
          {prepared.renderedSeries.map((item, idx) => {
            if (item.projected.length === 0) return null;

            if (item.cfg.style === 'bar') {
              const barW = Math.max(
                2,
                Math.min(14, (plotW / Math.max(8, item.projected.length)) * 0.65)
              );
              return (
                <g key={item.cfg.id}>
                  {item.projected.map((pt, bIdx) => {
                    const topY = Math.min(pt.y, item.barZeroY);
                    const barH = Math.max(1.5, Math.abs(item.barZeroY - pt.y));
                    return (
                      <rect
                        key={bIdx}
                        x={pt.x - barW / 2}
                        y={topY}
                        width={barW}
                        height={barH}
                        rx={Math.min(3, barW / 2)}
                        fill={item.cfg.color}
                        fillOpacity="0.72"
                      />
                    );
                  })}
                </g>
              );
            }

            return (
              <g key={item.cfg.id}>
                {item.areaPath && (
                  <path
                    d={item.areaPath}
                    fill={`url(#plot-grad-${uid}-${idx})`}
                  />
                )}
                {item.linePath && (
                  <path
                    d={item.linePath}
                    fill="none"
                    stroke={item.cfg.color}
                    strokeWidth={item.cfg.style === 'step' ? 1.85 : 2.1}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray={
                      item.cfg.style === 'step' &&
                      /desired|setpoint|target/i.test(item.cfg.reading)
                        ? '5 3'
                        : undefined
                    }
                  />
                )}
                {item.projected.length === 1 && (
                  <circle
                    cx={item.projected[0].x}
                    cy={item.projected[0].y}
                    r={4}
                    fill={item.cfg.color}
                  />
                )}
              </g>
            );
          })}

          {/* Drag-to-zoom selection band */}
          {brushSelection && (
            <rect
              x={brushSelection.x}
              y={padTop}
              width={brushSelection.width}
              height={plotH}
              className="plot-zoom-band"
            />
          )}

          {/* Crosshair & Active Point Markers */}
          {hoverState && !brushSelection && (
            <g className="plot-crosshair">
              <line
                x1={hoverState.cursorX}
                y1={padTop}
                x2={hoverState.cursorX}
                y2={padTop + plotH}
                className="plot-crosshair-line"
              />
              {hoverState.matches.map((m) => (
                <g key={m.id}>
                  <circle
                    cx={m.x}
                    cy={m.y}
                    r={6.5}
                    fill={m.color}
                    fillOpacity="0.22"
                  />
                  <circle
                    cx={m.x}
                    cy={m.y}
                    r={3.5}
                    fill={m.color}
                    stroke="var(--bg-surface)"
                    strokeWidth={1.8}
                  />
                </g>
              ))}
            </g>
          )}
        </g>
      </svg>

      {/* Floating Glass Tooltip */}
      {hoverState && !brushSelection && (
        <div
          className={`plot-tooltip ${tooltipFlipLeft ? 'is-left' : 'is-right'}`}
          style={{
            left: tooltipFlipLeft
              ? Math.max(8, hoverState.cursorX - 14)
              : Math.min(containerWidth - 8, hoverState.cursorX + 14),
            top: padTop + 4,
          }}
        >
          <div className="plot-tooltip-time tabular">
            {formatTooltipTimestamp(hoverState.displayTs)}
          </div>
          <div className="plot-tooltip-rows">
            {hoverState.matches.map((m) => (
              <div key={m.id} className="plot-tooltip-row">
                <span className="plot-tooltip-key">
                  <span
                    className="plot-swatch"
                    style={{ background: m.color }}
                  />
                  <span className="plot-tooltip-name">{m.label}</span>
                </span>
                <span className="plot-tooltip-val tabular">
                  {formatPlotValue(
                    m.point.value,
                    m.unit,
                    m.isDiscrete,
                    m.point.rawValue
                  )}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Empty State Overlay */}
      {!isLoading && prepared.totalPoints === 0 && (
        <div className="plot-empty-overlay">
          <span>
            {visibleSeries.length === 0
              ? 'All series hidden — click a legend chip below to show.'
              : 'No DbLog data points recorded in this time window.'}
          </span>
        </div>
      )}

      {/* Subtle Loading Indicator */}
      {isLoading && (
        <div className="plot-loading-badge" aria-live="polite">
          Querying DbLog…
        </div>
      )}
    </div>
  );
}
