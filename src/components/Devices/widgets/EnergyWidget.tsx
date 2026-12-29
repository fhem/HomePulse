import { useId, useMemo, useState, type CSSProperties } from 'react';
import {
  Activity,
  BarChart3,
  Calendar,
  ChevronRight,
  Droplets,
  Flame,
  Gauge,
  Home,
  RefreshCw,
  Sun,
  TrendingDown,
  TrendingUp,
  Zap,
} from 'lucide-react';
import {
  calcDeltaPercent,
  getEnergyMeta,
  type EnergyCounterEntry,
  type EnergyMedium,
  type MinolDashboardCard,
  type MinolMediumSection,
} from '../../../lib/fhem/energy';
import type { FhemDevice } from '../../../types/fhem';

interface EnergyWidgetProps {
  device: FhemDevice;
  readOnly?: boolean;
  onCommand: (device: string, command: string, value: string) => void;
}

type MinolTab = 'dashboard' | 'heizung' | 'warmwasser' | 'kaltwasser';
type MinolSubView = 'total' | 'rooms';

function formatNum(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  const d = abs >= 1000 ? 1 : decimals;
  return value.toLocaleString('de-DE', {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
}

function formatSignedDiff(value: number, unit: string): string {
  if (!Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${formatNum(value)} ${unit}`;
}

function formatCompact(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs >= 100) return Math.round(value).toLocaleString('de-DE');
  if (abs >= 10) return formatNum(value, 1);
  return formatNum(value, 2);
}

function getMediumPalette(medium: EnergyMedium): {
  primary: string;
  secondary: string;
} {
  switch (medium) {
    case 'heating':
      return { primary: '#f97316', secondary: '#fb923c' };
    case 'hot_water':
      return { primary: '#f43f5e', secondary: '#fb7185' };
    case 'cold_water':
      return { primary: '#0ea5e9', secondary: '#38bdf8' };
    case 'solar':
      return { primary: '#10b981', secondary: '#34d399' };
    case 'gas':
      return { primary: '#f59e0b', secondary: '#fbbf24' };
    case 'electricity':
      return { primary: '#eab308', secondary: '#facc15' };
    default:
      return { primary: '#38bdf8', secondary: '#7dd3fc' };
  }
}

function getMediumAccent(medium: EnergyMedium): string {
  return getMediumPalette(medium).primary;
}

function MediumIcon({
  medium,
  size = 14,
}: {
  medium: EnergyMedium;
  size?: number;
}) {
  switch (medium) {
    case 'heating':
      return <Flame size={size} />;
    case 'hot_water':
    case 'cold_water':
      return <Droplets size={size} />;
    case 'solar':
      return <Sun size={size} />;
    case 'gas':
      return <Flame size={size} />;
    case 'electricity':
      return <Zap size={size} />;
    default:
      return <Activity size={size} />;
  }
}

function DeltaPill({
  deltaPercent,
  medium,
  suffix = '',
}: {
  deltaPercent: number | null;
  medium: EnergyMedium;
  suffix?: string;
}) {
  if (deltaPercent === null || !Number.isFinite(deltaPercent)) return null;
  const rounded = Math.round(deltaPercent * 10) / 10;
  // For Solar/PV yield, higher is better; for consumption, lower is better
  const isPositiveOutcome =
    medium === 'solar' ? rounded >= 0 : rounded <= 0;
  const tone =
    Math.abs(rounded) < 1
      ? 'is-neutral'
      : isPositiveOutcome
        ? 'is-good'
        : 'is-warn';
  const sign = rounded > 0 ? '+' : '';
  return (
    <span className={`energy-delta-pill ${tone} tabular`}>
      {rounded > 0 ? <TrendingUp size={10} /> : <TrendingDown size={10} />}
      {sign}
      {rounded.toFixed(1)}%{suffix ? ` ${suffix}` : ''}
    </span>
  );
}

/**
 * Generates a smooth monotone cubic spline SVG path (Fritsch-Carlson) for per-room curves.
 */
function buildMonotoneSplinePath(
  points: ReadonlyArray<{ x: number; y: number }>
): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  }
  if (points.length === 2) {
    return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)} L ${points[1].x.toFixed(1)} ${points[1].y.toFixed(1)}`;
  }

  const n = points.length;
  const d: number[] = [];
  const m: number[] = new Array<number>(n).fill(0);

  for (let i = 0; i < n - 1; i++) {
    const dx = points[i + 1].x - points[i].x || 1;
    d.push((points[i + 1].y - points[i].y) / dx);
  }
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) {
      m[i] = 0;
    } else {
      m[i] = (d[i - 1] + d[i]) / 2;
    }
  }
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(d[i]) < 1e-6) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const a = m[i] / d[i];
      const b = m[i + 1] / d[i];
      const h = Math.hypot(a, b);
      if (h > 3) {
        const scale = 3 / h;
        m[i] = scale * a * d[i];
        m[i + 1] = scale * b * d[i];
      }
    }
  }

  let path = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const dx = (points[i + 1].x - points[i].x) / 3;
    const cp1x = points[i].x + dx;
    const cp1y = points[i].y + m[i] * dx;
    const cp2x = points[i + 1].x - dx;
    const cp2y = points[i + 1].y - m[i + 1] * dx;
    path += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${points[i + 1].x.toFixed(1)} ${points[i + 1].y.toFixed(1)}`;
  }
  return path;
}

function RadialShareRing({
  percent,
  primaryColor,
  secondaryColor,
  yearLabel,
  neValue,
  lgValue,
  unit,
  isCurrent,
}: {
  percent: number;
  primaryColor: string;
  secondaryColor: string;
  yearLabel: string;
  neValue: number;
  lgValue: number;
  unit: string;
  isCurrent: boolean;
}) {
  const uid = useId();
  const gradId = `ring-${uid.replace(/:/g, '')}`;
  const clamped = Math.max(0, Math.min(100, percent));
  const r = 27;
  const circ = 2 * Math.PI * r;
  const dash = Math.max(clamped > 0 ? 3.5 : 0, (clamped / 100) * circ);

  return (
    <div
      className={`energy-donut-item ${isCurrent ? 'is-current' : ''}`}
      title={`${yearLabel}: Nutzeinheit (NE) ${formatNum(neValue)} ${unit} (${Math.round(clamped)}%) · Liegenschaft (LG) ${formatNum(lgValue)} ${unit} (${Math.round(100 - clamped)}%)`}
    >
      <span className={`energy-donut-year ${isCurrent ? 'is-current' : ''}`}>
        {yearLabel}
      </span>
      <svg viewBox="0 0 76 76" className="energy-donut-svg" aria-hidden="true">
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={secondaryColor} />
            <stop offset="100%" stopColor={primaryColor} />
          </linearGradient>
        </defs>
        <circle
          cx="38"
          cy="38"
          r={r}
          fill="none"
          className="energy-donut-track"
          strokeWidth="8.5"
        />
        <circle
          cx="38"
          cy="38"
          r={r}
          fill="none"
          stroke={`url(#${gradId})`}
          strokeWidth="8.5"
          strokeDasharray={`${dash} ${circ}`}
          strokeLinecap="round"
          transform="rotate(-90 38 38)"
          opacity={isCurrent ? 1 : 0.62}
        />
        <text
          x="38"
          y="41.5"
          textAnchor="middle"
          className="energy-donut-pct tabular"
        >
          {Math.round(clamped)}%
        </text>
      </svg>
      <div className="energy-donut-cap tabular">
        NE {Math.round(clamped)}% · LG {Math.round(100 - clamped)}%
      </div>
      <div className="energy-donut-vol tabular">
        {formatCompact(neValue)} / {formatCompact(lgValue)}
      </div>
    </div>
  );
}

function BenchmarkBulletRow({
  yearLabel,
  value,
  refValue,
  maxScale,
  unit,
  primaryColor,
  secondaryColor,
  isCurrent,
}: {
  yearLabel: string;
  value: number;
  refValue: number;
  maxScale: number;
  unit: string;
  primaryColor: string;
  secondaryColor: string;
  isCurrent: boolean;
}) {
  const valPct = Math.min(100, Math.max(value > 0 ? 3 : 0, (value / maxScale) * 100));
  const refPct = Math.min(98, Math.max(2, (refValue / maxScale) * 100));

  return (
    <div className="energy-bullet-row">
      <div className="energy-bullet-top tabular">
        <span className={`energy-bullet-year ${isCurrent ? 'is-current' : ''}`}>
          {yearLabel}
        </span>
        <span className="energy-bullet-nums">
          <strong>{formatNum(value)}</strong>
          <span className="energy-bullet-ref">
            / Ref {formatNum(refValue)} {unit}/m²
          </span>
        </span>
      </div>
      <div className="energy-bullet-track" aria-hidden="true">
        <div
          className={`energy-bullet-fill ${isCurrent ? 'is-current' : 'is-prev'}`}
          style={{
            width: `${valPct.toFixed(1)}%`,
            background: isCurrent
              ? `linear-gradient(90deg, ${primaryColor}, ${secondaryColor})`
              : primaryColor,
          }}
        />
        {refValue > 0 && (
          <span
            className="energy-bullet-marker"
            style={{
              left: `${refPct.toFixed(1)}%`,
              borderColor: primaryColor,
            }}
            title={`Referenz ${yearLabel}: ${formatNum(refValue)} ${unit}/m²`}
          />
        )}
      </div>
    </div>
  );
}

function MinolDashboardRow({
  card,
  onOpenDetail,
}: {
  card: MinolDashboardCard;
  onOpenDetail: () => void;
}) {
  const palette = getMediumPalette(card.medium);
  const absMax = Math.max(card.prevValue, card.currValue, 0.01);
  const prevAbsPct = Math.max(card.prevValue > 0 ? 4 : 0, (card.prevValue / absMax) * 100);
  const currAbsPct = Math.max(card.currValue > 0 ? 4 : 0, (card.currValue / absMax) * 100);
  const absDiff = card.currValue - card.prevValue;

  const m2Max =
    Math.max(
      card.prevPerM2,
      card.currPerM2,
      card.prevRefPerM2,
      card.currRefPerM2,
      0.01
    ) * 1.08;
  const refDelta = calcDeltaPercent(card.currPerM2, card.currRefPerM2);

  return (
    <section
      className="energy-minol-row"
      data-energy-medium={card.key}
      style={
        {
          '--energy-accent': palette.primary,
          '--energy-accent-2': palette.secondary,
        } as CSSProperties
      }
    >
      {/* Hero Header Band */}
      <div className="energy-minol-row-head">
        <div className="energy-minol-hero-left">
          <div className="energy-medium-badge" aria-hidden="true">
            <MediumIcon medium={card.medium} size={17} />
          </div>
          <div className="energy-minol-title-stack">
            <div className="energy-minol-row-title">
              <strong>
                {card.label} ({card.unit})
              </strong>
              <DeltaPill deltaPercent={card.deltaPercent} medium={card.medium} />
              <DeltaPill
                deltaPercent={refDelta}
                medium={card.medium}
                suffix="vs Ref"
              />
            </div>
            <div className="energy-minol-hero-metric tabular">
              <span className="energy-hero-num">{formatNum(card.currValue)}</span>
              <span className="energy-hero-unit">{card.unit}</span>
              <span className="energy-hero-vs">
                ({card.prevPeriodLabel}: {formatNum(card.prevValue)} {card.unit})
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          className="energy-link-btn"
          onClick={onOpenDetail}
        >
          <span>Details &amp; Räume</span>
          <ChevronRight size={14} />
        </button>
      </div>

      {/* Modern 3-Column Bento Analytics */}
      <div className="energy-minol-3col">
        {/* 1. Period Comparison */}
        <div className="energy-subcard">
          <div className="energy-subcard-head">
            <span className="energy-subcard-title">
              Aktuelle zu Vorperiode
            </span>
            <span className="energy-subcard-meta tabular">
              {formatSignedDiff(absDiff, card.unit)}
            </span>
          </div>

          <div
            className="energy-compare-bars"
            role="img"
            aria-label={`${card.label} ${card.prevPeriodLabel}: ${formatNum(card.prevValue)} ${card.unit}, ${card.currPeriodLabel}: ${formatNum(card.currValue)} ${card.unit}`}
          >
            <div className="energy-compare-item">
              <div className="energy-compare-labels tabular">
                <span className="energy-compare-year">{card.prevPeriodLabel}</span>
                <span className="energy-compare-val">
                  {formatNum(card.prevValue)} {card.unit}
                </span>
              </div>
              <div className="energy-capsule-track">
                <div
                  className="energy-capsule-fill is-prev"
                  style={{
                    width: `${prevAbsPct.toFixed(1)}%`,
                    background: palette.primary,
                  }}
                />
              </div>
            </div>

            <div className="energy-compare-item">
              <div className="energy-compare-labels tabular">
                <span className="energy-compare-year is-current">
                  {card.currPeriodLabel}
                </span>
                <strong className="energy-compare-val is-current">
                  {formatNum(card.currValue)} {card.unit}
                </strong>
              </div>
              <div className="energy-capsule-track">
                <div
                  className="energy-capsule-fill is-current"
                  style={{
                    width: `${currAbsPct.toFixed(1)}%`,
                    background: `linear-gradient(90deg, ${palette.primary}, ${palette.secondary})`,
                  }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* 2. Building Share (Anteil am Gesamtverbrauch NE vs LG) */}
        <div className="energy-subcard">
          <div className="energy-subcard-head">
            <span className="energy-subcard-title">Anteil am Gesamtverbrauch</span>
            <span className="energy-subcard-meta">NE / LG</span>
          </div>
          <div className="energy-donut-pair">
            <RadialShareRing
              percent={card.prevShareNePercent}
              primaryColor={palette.primary}
              secondaryColor={palette.secondary}
              yearLabel={card.prevPeriodLabel}
              neValue={card.prevShareNeValue}
              lgValue={card.prevShareLgValue}
              unit={card.unit}
              isCurrent={false}
            />
            <RadialShareRing
              percent={card.currShareNePercent}
              primaryColor={palette.primary}
              secondaryColor={palette.secondary}
              yearLabel={card.currPeriodLabel}
              neValue={card.currShareNeValue}
              lgValue={card.currShareLgValue}
              unit={card.unit}
              isCurrent={true}
            />
          </div>
        </div>

        {/* 3. Per-m² Consumption vs Benchmark Reference */}
        <div className="energy-subcard">
          <div className="energy-subcard-head">
            <span className="energy-subcard-title">
              Pro m² vs. Referenz
            </span>
            <span className="energy-subcard-meta tabular">
              {card.unit}/m²
            </span>
          </div>

          <div
            className="energy-bullets-stack"
            role="img"
            aria-label={`${card.label} per m²: ${formatNum(card.currPerM2)} vs Ref ${formatNum(card.currRefPerM2)}`}
          >
            <BenchmarkBulletRow
              yearLabel={card.prevPeriodLabel}
              value={card.prevPerM2}
              refValue={card.prevRefPerM2}
              maxScale={m2Max}
              unit={card.unit}
              primaryColor={palette.primary}
              secondaryColor={palette.secondary}
              isCurrent={false}
            />
            <BenchmarkBulletRow
              yearLabel={card.currPeriodLabel}
              value={card.currPerM2}
              refValue={card.currRefPerM2}
              maxScale={m2Max}
              unit={card.unit}
              primaryColor={palette.primary}
              secondaryColor={palette.secondary}
              isCurrent={true}
            />
          </div>

          <div className="energy-ref-caption tabular" title={card.refLabel}>
            <span
              className="energy-ref-pin-key"
              style={{ borderColor: palette.primary }}
              aria-hidden="true"
            />
            <span>{card.refLabel}</span>
          </div>
        </div>
      </div>
    </section>
  );
}

function MinolMediumDetail({ section }: { section: MinolMediumSection }) {
  const uid = useId().replace(/:/g, '');
  const [subView, setSubView] = useState<MinolSubView>('total');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [hiddenRooms, setHiddenRooms] = useState<Record<string, boolean>>({});

  const palette = getMediumPalette(section.medium);
  const accent = palette.primary;
  const hasRooms = section.rooms.length > 0;
  const activeView: MinolSubView = hasRooms ? subView : 'total';

  const W = 720;
  const H = 244;
  const padL = 48;
  const padR = 16;
  const padT = 26;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const monthlyMax = useMemo(() => {
    let m = 0;
    for (const p of section.monthly) {
      if (p.value > m) m = p.value;
      if (p.refValue !== null && p.refValue > m) m = p.refValue;
    }
    return Math.max(m * 1.16, 1);
  }, [section.monthly]);

  const peakMonth = useMemo(() => {
    if (section.monthly.length === 0) return null;
    let best = section.monthly[0];
    for (const p of section.monthly) {
      if (p.value > best.value) best = p;
    }
    return best;
  }, [section.monthly]);

  const monthlyAvg = useMemo(
    () => (section.monthly.length > 0 ? section.total12m / section.monthly.length : 0),
    [section.monthly.length, section.total12m]
  );

  const visibleRoomSeries = useMemo(
    () => section.rooms.filter((rs) => !hiddenRooms[rs.room]),
    [section.rooms, hiddenRooms]
  );

  const hiddenRoomCount = section.rooms.length - visibleRoomSeries.length;

  const roomGrandTotal = useMemo(
    () => section.rooms.reduce((sum, rs) => sum + rs.total, 0),
    [section.rooms]
  );

  const roomMonths = useMemo(() => {
    if (section.monthly.length > 0) {
      return section.monthly.map((m) => ({
        categoryInt: m.categoryInt,
        label: m.label,
      }));
    }
    const first = section.rooms[0];
    return first
      ? first.values.map((v) => ({ categoryInt: v.categoryInt, label: v.label }))
      : [];
  }, [section.monthly, section.rooms]);

  const roomMax = useMemo(() => {
    let m = 0;
    for (const rs of visibleRoomSeries) {
      for (const v of rs.values) {
        if (v.value > m) m = v.value;
      }
    }
    return Math.max(m * 1.16, 1);
  }, [visibleRoomSeries]);

  const yTicks = [0, 0.25, 0.5, 0.75, 1];
  const refDelta12m = calcDeltaPercent(section.total12m, section.refTotal12m);

  // Build stepped reference line & soft area fill beneath it
  const { refStepPath, refAreaPath } = useMemo(() => {
    const pts = section.monthly;
    if (pts.length === 0) return { refStepPath: '', refAreaPath: '' };
    const slotW = plotW / pts.length;
    const baseY = padT + plotH;
    let line = '';
    let area = '';
    let prevHadRef = false;
    let segStartX = padL;
    let segEndX = padL;

    for (let i = 0; i < pts.length; i++) {
      const rv = pts[i].refValue;
      if (rv === null) {
        if (prevHadRef) {
          area += ` L ${segEndX.toFixed(1)} ${baseY.toFixed(1)} L ${segStartX.toFixed(1)} ${baseY.toFixed(1)} Z`;
        }
        prevHadRef = false;
        continue;
      }
      const x1 = padL + i * slotW;
      const x2 = padL + (i + 1) * slotW;
      const y = padT + plotH - (rv / monthlyMax) * plotH;
      if (!prevHadRef) {
        segStartX = x1;
        line += `M ${x1.toFixed(1)} ${y.toFixed(1)} H ${x2.toFixed(1)}`;
        area += `M ${x1.toFixed(1)} ${y.toFixed(1)} H ${x2.toFixed(1)}`;
      } else {
        line += ` V ${y.toFixed(1)} H ${x2.toFixed(1)}`;
        area += ` V ${y.toFixed(1)} H ${x2.toFixed(1)}`;
      }
      segEndX = x2;
      prevHadRef = true;
    }
    if (prevHadRef) {
      area += ` L ${segEndX.toFixed(1)} ${baseY.toFixed(1)} L ${segStartX.toFixed(1)} ${baseY.toFixed(1)} Z`;
    }
    return { refStepPath: line, refAreaPath: area };
  }, [section.monthly, plotW, plotH, monthlyMax]);

  const activeMonthlyPoint =
    hoveredIdx !== null ? section.monthly[hoveredIdx] ?? null : null;

  const activeMonthlyDelta = activeMonthlyPoint
    ? calcDeltaPercent(activeMonthlyPoint.value, activeMonthlyPoint.refValue)
    : null;

  const barGradId = `bar-grad-${uid}`;
  const barHoverGradId = `bar-hover-${uid}`;
  const refAreaGradId = `ref-area-${uid}`;

  return (
    <div
      className="energy-detail-wrap"
      style={
        {
          '--energy-accent': palette.primary,
          '--energy-accent-2': palette.secondary,
        } as CSSProperties
      }
    >
      {/* Modern 4-Tile KPI Summary Strip */}
      <div className="energy-detail-kpis tabular">
        <div className="energy-kpi-tile is-primary">
          <span className="energy-kpi-tile-label">
            Gesamt ({section.monthly.length}M)
          </span>
          <strong className="energy-kpi-tile-val">
            {formatNum(section.total12m)} <span>{section.unit}</span>
          </strong>
        </div>

        {section.refTotal12m > 0 && (
          <div className="energy-kpi-tile">
            <span className="energy-kpi-tile-label">Referenz</span>
            <div className="energy-kpi-tile-row">
              <strong className="energy-kpi-tile-val">
                {formatNum(section.refTotal12m)} <span>{section.unit}</span>
              </strong>
              <DeltaPill deltaPercent={refDelta12m} medium={section.medium} />
            </div>
          </div>
        )}

        {peakMonth && (
          <div className="energy-kpi-tile">
            <span className="energy-kpi-tile-label">
              Spitzenmonat ({peakMonth.label})
            </span>
            <strong className="energy-kpi-tile-val">
              {formatNum(peakMonth.value)} <span>{section.unit}</span>
            </strong>
          </div>
        )}

        <div className="energy-kpi-tile">
          <span className="energy-kpi-tile-label">
            Ø pro Monat · {section.meters.length} Zähler
          </span>
          <strong className="energy-kpi-tile-val">
            {formatNum(monthlyAvg)} <span>{section.unit}</span>
          </strong>
        </div>
      </div>

      {/* Sub-view switcher */}
      <div className="energy-detail-bar">
        <div className="energy-segmented-sub" role="group" aria-label="Chart mode">
          <button
            type="button"
            className={`energy-subtab-pill ${activeView === 'total' ? 'is-active' : ''}`}
            onClick={() => {
              setSubView('total');
              setHoveredIdx(null);
            }}
          >
            <BarChart3 size={12} />
            Gesamt ({section.monthly.length}M)
          </button>
          {hasRooms && (
            <button
              type="button"
              className={`energy-subtab-pill ${activeView === 'rooms' ? 'is-active' : ''}`}
              onClick={() => {
                setSubView('rooms');
                setHoveredIdx(null);
              }}
            >
              <Activity size={12} />
              Je Raum ({section.rooms.length})
            </button>
          )}
        </div>

        {activeView === 'total' && (
          <div className="energy-chart-legend">
            <span className="energy-legend-item">
              <span
                className="energy-legend-swatch"
                style={{
                  background: `linear-gradient(135deg, ${palette.secondary}, ${palette.primary})`,
                }}
              />
              {section.label} ({section.unit})
            </span>
            <span className="energy-legend-item">
              <span
                className="energy-legend-line"
                style={{ borderColor: accent }}
              />
              {section.refLabel}
            </span>
          </div>
        )}
      </div>

      {/* Chart 1: Monthly Gradient Bar Chart + Stepped Reference Benchmark */}
      {activeView === 'total' && section.monthly.length > 0 && (
        <div className="energy-chart-box">
          <div className="energy-chart-inspector tabular">
            {activeMonthlyPoint ? (
              <>
                <span className="energy-inspector-month">
                  {activeMonthlyPoint.label}
                </span>
                <span className="energy-inspector-val">
                  <strong>
                    {formatNum(activeMonthlyPoint.value)} {section.unit}
                  </strong>
                </span>
                {activeMonthlyPoint.refValue !== null && (
                  <span className="energy-inspector-ref">
                    Ref: {formatNum(activeMonthlyPoint.refValue)} {section.unit}
                  </span>
                )}
                <DeltaPill
                  deltaPercent={activeMonthlyDelta}
                  medium={section.medium}
                  suffix="vs Ref"
                />
              </>
            ) : (
              <span className="energy-inspector-hint">
                Monat antippen oder überfahren für Vergleichswert &amp; Abweichung zur Referenz
              </span>
            )}
          </div>

          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="energy-main-svg"
            role="img"
            aria-label={`${section.label} monthly consumption chart`}
            onMouseLeave={() => setHoveredIdx(null)}
          >
            <defs>
              <linearGradient id={barGradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={palette.secondary} stopOpacity="0.95" />
                <stop offset="100%" stopColor={palette.primary} stopOpacity="0.58" />
              </linearGradient>
              <linearGradient id={barHoverGradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={palette.secondary} stopOpacity="1" />
                <stop offset="100%" stopColor={palette.primary} stopOpacity="0.88" />
              </linearGradient>
              <linearGradient id={refAreaGradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={palette.primary} stopOpacity="0.11" />
                <stop offset="100%" stopColor={palette.primary} stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {yTicks.map((ratio) => {
              const y = padT + plotH - ratio * plotH;
              const tickVal = monthlyMax * ratio;
              return (
                <g key={ratio}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={W - padR}
                    y2={y}
                    className={ratio === 0 ? 'energy-axis-line' : 'energy-grid-line'}
                  />
                  <text
                    x={padL - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    className="energy-svg-axis tabular"
                  >
                    {formatCompact(tickVal)}
                  </text>
                </g>
              );
            })}

            {/* Soft Reference Benchmark Area Wash */}
            {refAreaPath && (
              <path
                d={refAreaPath}
                fill={`url(#${refAreaGradId})`}
                pointerEvents="none"
              />
            )}

            {section.monthly.map((pt, idx) => {
              const slotW = plotW / section.monthly.length;
              const barW = Math.min(36, Math.max(14, slotW * 0.56));
              const cx = padL + idx * slotW + slotW / 2;
              const x = cx - barW / 2;
              const barH = (pt.value / monthlyMax) * plotH;
              const y = padT + plotH - barH;
              const isHovered = hoveredIdx === idx;
              const isDimmed = hoveredIdx !== null && !isHovered;

              return (
                <g
                  key={pt.categoryInt}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onClick={() => setHoveredIdx(idx === hoveredIdx ? null : idx)}
                  style={{ cursor: 'pointer' }}
                  opacity={isDimmed ? 0.55 : 1}
                >
                  <rect
                    x={padL + idx * slotW + 2}
                    y={padT}
                    width={Math.max(4, slotW - 4)}
                    height={plotH}
                    rx="6"
                    fill={isHovered ? accent : 'transparent'}
                    fillOpacity={isHovered ? 0.08 : 0}
                  />
                  <rect
                    x={x}
                    y={y}
                    width={barW}
                    height={Math.max(pt.value > 0 ? 3 : 0, barH)}
                    rx="5"
                    fill={isHovered ? `url(#${barHoverGradId})` : `url(#${barGradId})`}
                  />
                  <text
                    x={cx}
                    y={Math.max(padT - 6, y - 6)}
                    textAnchor="middle"
                    className={`energy-svg-val tabular ${isHovered ? 'is-active' : ''}`}
                  >
                    {formatCompact(pt.value)}
                  </text>
                  <text
                    x={cx}
                    y={H - 10}
                    textAnchor="middle"
                    className={`energy-svg-axis tabular ${isHovered ? 'is-active' : ''}`}
                  >
                    {pt.label}
                  </text>
                </g>
              );
            })}

            {/* Stepped Reference Benchmark Line */}
            {refStepPath && (
              <path
                d={refStepPath}
                fill="none"
                stroke={accent}
                strokeWidth="2"
                strokeDasharray="5 3"
                opacity="0.88"
                pointerEvents="none"
              />
            )}
            {section.monthly.map((pt, idx) => {
              if (pt.refValue === null) return null;
              const slotW = plotW / section.monthly.length;
              const cx = padL + idx * slotW + slotW / 2;
              const cy = padT + plotH - (pt.refValue / monthlyMax) * plotH;
              const isHovered = hoveredIdx === idx;
              return (
                <circle
                  key={`ref-${pt.categoryInt}`}
                  cx={cx}
                  cy={cy}
                  r={isHovered ? 4.5 : 3}
                  fill="var(--bg-surface)"
                  stroke={accent}
                  strokeWidth="2"
                  pointerEvents="none"
                />
              );
            })}
          </svg>
        </div>
      )}

      {/* Chart 2: Per-Room Multi-Series Smooth Gradient Spline Chart */}
      {activeView === 'rooms' && hasRooms && roomMonths.length > 0 && (
        <div className="energy-chart-box">
          <div className="energy-room-legend">
            {section.rooms.map((rs) => {
              const isHidden = Boolean(hiddenRooms[rs.room]);
              const sharePct =
                roomGrandTotal > 0
                  ? Math.round((rs.total / roomGrandTotal) * 100)
                  : 0;
              return (
                <button
                  key={rs.room}
                  type="button"
                  className={`energy-room-pill ${isHidden ? 'is-muted' : ''}`}
                  onClick={() =>
                    setHiddenRooms((prev) => ({
                      ...prev,
                      [rs.room]: !prev[rs.room],
                    }))
                  }
                  title={`Toggle ${rs.room} (${formatNum(rs.total)} ${section.unit} · ${sharePct}%)`}
                >
                  <span
                    className="energy-legend-swatch"
                    style={{ background: rs.color }}
                  />
                  <span>{rs.room}</span>
                  <span className="energy-room-tot tabular">
                    {formatCompact(rs.total)} · {sharePct}%
                  </span>
                </button>
              );
            })}
            {hiddenRoomCount > 0 && (
              <button
                type="button"
                className="energy-room-reset-btn"
                onClick={() => setHiddenRooms({})}
              >
                Alle anzeigen
              </button>
            )}
          </div>

          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="energy-main-svg"
            role="img"
            aria-label={`${section.label} per-room spline chart`}
            onMouseLeave={() => setHoveredIdx(null)}
          >
            <defs>
              {visibleRoomSeries.map((rs, sIdx) => (
                <linearGradient
                  key={rs.room}
                  id={`room-area-${uid}-${sIdx}`}
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop offset="0%" stopColor={rs.color} stopOpacity="0.18" />
                  <stop offset="100%" stopColor={rs.color} stopOpacity="0.0" />
                </linearGradient>
              ))}
            </defs>

            {yTicks.map((ratio) => {
              const y = padT + plotH - ratio * plotH;
              const tickVal = roomMax * ratio;
              return (
                <g key={ratio}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={W - padR}
                    y2={y}
                    className={ratio === 0 ? 'energy-axis-line' : 'energy-grid-line'}
                  />
                  <text
                    x={padL - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    className="energy-svg-axis tabular"
                  >
                    {formatCompact(tickVal)}
                  </text>
                </g>
              );
            })}

            {roomMonths.map((m, idx) => {
              const x =
                roomMonths.length === 1
                  ? padL + plotW / 2
                  : padL + (idx / (roomMonths.length - 1)) * plotW;
              const hitW =
                roomMonths.length === 1 ? plotW : plotW / roomMonths.length;
              return (
                <g
                  key={m.categoryInt}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onClick={() => setHoveredIdx(idx === hoveredIdx ? null : idx)}
                  style={{ cursor: 'pointer' }}
                >
                  <rect
                    x={x - hitW / 2}
                    y={padT}
                    width={hitW}
                    height={plotH}
                    fill="transparent"
                  />
                  {hoveredIdx === idx && (
                    <line
                      x1={x}
                      y1={padT}
                      x2={x}
                      y2={padT + plotH}
                      className="energy-crosshair"
                    />
                  )}
                  <text
                    x={x}
                    y={H - 10}
                    textAnchor="middle"
                    className={`energy-svg-axis tabular ${hoveredIdx === idx ? 'is-active' : ''}`}
                  >
                    {m.label}
                  </text>
                </g>
              );
            })}

            {visibleRoomSeries.map((rs, sIdx) => {
              const valByMonth = new Map(
                rs.values.map((v) => [v.categoryInt, v.value])
              );
              const pts = roomMonths.map((m, idx) => {
                const v = valByMonth.get(m.categoryInt) ?? 0;
                const x =
                  roomMonths.length === 1
                    ? padL + plotW / 2
                    : padL + (idx / (roomMonths.length - 1)) * plotW;
                const y = padT + plotH - (v / roomMax) * plotH;
                return { x, y, value: v, label: m.label };
              });
              const d = buildMonotoneSplinePath(pts);
              const baseY = (padT + plotH).toFixed(1);
              const areaD =
                pts.length >= 2
                  ? `${d} L ${pts[pts.length - 1].x.toFixed(1)} ${baseY} L ${pts[0].x.toFixed(1)} ${baseY} Z`
                  : '';

              return (
                <g key={rs.room} pointerEvents="none">
                  {areaD && (
                    <path d={areaD} fill={`url(#room-area-${uid}-${sIdx})`} />
                  )}
                  <path
                    d={d}
                    fill="none"
                    stroke={rs.color}
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  />
                  {pts.map((p, idx) => (
                    <circle
                      key={`${rs.room}-${idx}`}
                      cx={p.x}
                      cy={p.y}
                      r={hoveredIdx === idx ? 4.8 : 2.8}
                      fill={rs.color}
                      stroke="var(--bg-surface)"
                      strokeWidth={hoveredIdx === idx ? 1.8 : 1.2}
                    />
                  ))}
                </g>
              );
            })}
          </svg>

          {hoveredIdx !== null && roomMonths[hoveredIdx] && (
            <div className="energy-room-tooltip tabular">
              <strong className="energy-inspector-month">
                {roomMonths[hoveredIdx].label}
              </strong>
              {[...visibleRoomSeries]
                .map((rs) => ({
                  rs,
                  val:
                    rs.values.find(
                      (v) => v.categoryInt === roomMonths[hoveredIdx].categoryInt
                    )?.value ?? 0,
                }))
                .sort((a, b) => b.val - a.val)
                .map(({ rs, val }) => (
                  <span key={rs.room} className="energy-room-tooltip-item">
                    <span
                      className="energy-medium-dot"
                      style={{ background: rs.color }}
                    />
                    {rs.room}: <strong>{formatNum(val)}</strong> {section.unit}
                  </span>
                ))}
            </div>
          )}
        </div>
      )}

      {/* Modern Meter Readings Table with Inline Proportional Share Bars */}
      {section.meters.length > 0 && (
        <div className="energy-table-card">
          <div className="energy-table-head">
            <span className="energy-table-title">
              Zählerstände &amp; Einzelwerte
            </span>
            <span className="energy-period-chip tabular">
              {section.meters.length} Zähler · {formatNum(section.metersTotal)}{' '}
              {section.unit}
            </span>
          </div>
          <div className="energy-table-wrap">
            <table className="energy-table">
              <thead>
                <tr>
                  <th>Raum</th>
                  <th>Geräte-Nr.</th>
                  <th className="num">Ablesung</th>
                  <th className="num">− Anfang</th>
                  <th className="num">= Verbrauch</th>
                  <th className="num">* Bewertung</th>
                  <th className="num">≙ {section.unit}</th>
                </tr>
              </thead>
              <tbody>
                {section.meters.map((row) => {
                  const sharePct =
                    section.metersTotal > 0
                      ? Math.min(
                          100,
                          Math.max(
                            0,
                            (row.evaluatedConsumption / section.metersTotal) *
                              100
                          )
                        )
                      : 0;
                  return (
                    <tr key={`${row.room}-${row.deviceNo}`}>
                      <td className="energy-meter-room">{row.room}</td>
                      <td>
                        <span className="mono energy-meter-id">
                          {row.deviceNo}
                        </span>
                      </td>
                      <td className="num tabular">{formatNum(row.reading)}</td>
                      <td className="num tabular">
                        {formatNum(row.initialReading)}
                      </td>
                      <td className="num tabular">
                        {formatNum(row.consumption)}
                      </td>
                      <td className="num tabular">
                        {formatNum(row.factor, 3)}
                      </td>
                      <td className="num tabular energy-meter-eval">
                        <div className="energy-meter-eval-cell">
                          <span>{formatNum(row.evaluatedConsumption)}</span>
                          <span
                            className="energy-meter-share-track"
                            title={`${Math.round(sharePct)}% Anteil`}
                            aria-hidden="true"
                          >
                            <span
                              className="energy-meter-share-fill"
                              style={{
                                width: `${sharePct.toFixed(1)}%`,
                                background: `linear-gradient(90deg, ${palette.primary}, ${palette.secondary})`,
                              }}
                            />
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={6}>Summe ({section.meters.length} Zähler)</td>
                  <td className="num tabular energy-meter-sum">
                    {formatNum(section.metersTotal)} {section.unit}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function CounterStatsCard({ counter }: { counter: EnergyCounterEntry }) {
  const palette = getMediumPalette(counter.medium);
  const accent = palette.primary;

  return (
    <div
      className="energy-counter-card"
      data-energy-medium={counter.medium}
      style={
        {
          '--energy-accent': palette.primary,
          '--energy-accent-2': palette.secondary,
        } as CSSProperties
      }
    >
      <div className="energy-counter-head">
        <div
          className="energy-counter-icon"
          style={{
            color: accent,
            borderColor: `color-mix(in srgb, ${accent} 36%, var(--border-subtle))`,
            background: `color-mix(in srgb, ${accent} 13%, var(--bg-surface))`,
          }}
        >
          <MediumIcon medium={counter.medium} size={15} />
        </div>
        <div className="energy-counter-titles">
          <div className="energy-counter-name" title={counter.label}>
            {counter.label}
          </div>
          <div className="energy-counter-sub tabular">
            {counter.counterValue !== null && (
              <span>
                Zählerstand: {formatNum(counter.counterValue)} {counter.unit}
              </span>
            )}
            {counter.livePowerW !== null && (
              <span className="energy-live-w">
                {Math.round(counter.livePowerW)} W
              </span>
            )}
          </div>
        </div>
      </div>

      {counter.periods.length > 0 && (
        <div className="energy-periods-list">
          {counter.periods.map((period) => {
            const currVal = period.current ?? 0;
            const prevVal = period.previous ?? 0;
            const maxVal = Math.max(currVal, prevVal, 0.001);
            const currPct = Math.min(100, (currVal / maxVal) * 100);
            const prevPct = Math.min(100, (prevVal / maxVal) * 100);

            return (
              <div key={period.key} className="energy-period-row">
                <div className="energy-period-top">
                  <span className="energy-period-label">{period.label}</span>
                  <div className="energy-period-vals tabular">
                    <strong>
                      {period.current !== null
                        ? `${formatNum(period.current)} ${counter.unit}`
                        : '—'}
                    </strong>
                    {period.cost !== null && (
                      <span className="energy-cost-tag">
                        {formatNum(period.cost)} €
                      </span>
                    )}
                    <DeltaPill
                      deltaPercent={period.deltaPercent}
                      medium={counter.medium}
                    />
                  </div>
                </div>

                <div className="energy-bars-pair">
                  <div className="energy-bar-track">
                    <div
                      className="energy-bar-fill"
                      style={{
                        width: `${currPct}%`,
                        background: `linear-gradient(90deg, ${palette.primary}, ${palette.secondary})`,
                      }}
                    />
                  </div>
                  {period.previous !== null && (
                    <div className="energy-prev-line tabular">
                      <div className="energy-bar-track is-prev">
                        <div
                          className="energy-bar-fill is-prev"
                          style={{ width: `${prevPct}%` }}
                        />
                      </div>
                      <span className="energy-prev-val">
                        {period.prevLabel}: {formatNum(period.previous)}{' '}
                        {counter.unit}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function EnergyWidget({
  device,
  readOnly = false,
  onCommand,
}: EnergyWidgetProps) {
  const meta = useMemo(() => getEnergyMeta(device), [device]);
  const [minolTab, setMinolTab] = useState<MinolTab>('dashboard');
  const [mediumFilter, setMediumFilter] = useState<EnergyMedium | 'all'>('all');

  const availableMedia = useMemo(() => {
    const set = new Set<EnergyMedium>();
    for (const c of meta.counters) set.add(c.medium);
    return Array.from(set);
  }, [meta.counters]);

  const filteredCounters = useMemo(() => {
    if (mediumFilter === 'all') return meta.counters;
    return meta.counters.filter((c) => c.medium === mediumFilter);
  }, [meta.counters, mediumFilter]);

  if (meta.mode === 'minol' && meta.minol) {
    const minol = meta.minol;
    const activeSection =
      minolTab !== 'dashboard' ? minol.sections[minolTab] : null;

    return (
      <div className="energy-widget" data-energy-mode="minol">
        {/* Modern Segmented Navigation & Context Pills */}
        <div className="energy-header-bar">
          <div
            className="energy-tabs"
            role="tablist"
            aria-label="Minol eMonitoring views"
          >
            <button
              type="button"
              role="tab"
              aria-selected={minolTab === 'dashboard'}
              className={`energy-tab-btn ${minolTab === 'dashboard' ? 'is-active' : ''}`}
              onClick={() => setMinolTab('dashboard')}
            >
              <Gauge size={13} />
              Dashboard
            </button>
            {minol.availableSections.map((key) => {
              const sec = minol.sections[key];
              const tabAccent = getMediumAccent(sec.medium);
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={minolTab === key}
                  className={`energy-tab-btn ${minolTab === key ? 'is-active' : ''}`}
                  style={
                    minolTab === key
                      ? ({ '--energy-tab-accent': tabAccent } as CSSProperties)
                      : undefined
                  }
                  onClick={() => setMinolTab(key)}
                >
                  <MediumIcon medium={sec.medium} size={13} />
                  {sec.label}
                </button>
              );
            })}
          </div>

          <div className="energy-header-meta tabular">
            {minol.periodHeader && (
              <span className="energy-period-chip" title="Vergleichsperiode">
                <Calendar size={11} />
                {minolTab === 'dashboard'
                  ? minol.periodHeader
                  : minol.timelineLabel || minol.periodHeader}
              </span>
            )}
            {minol.estimatedAreaM2 !== null && (
              <span className="energy-period-chip" title="Abgeleitete Wohnfläche">
                <Home size={11} />
                ~{Math.round(minol.estimatedAreaM2)} m²
              </span>
            )}
            {!readOnly && meta.supportsRefresh && meta.refreshCommand && (
              <button
                type="button"
                className="btn btn-sm energy-refresh-btn"
                onClick={() =>
                  onCommand(device.name, 'state', meta.refreshCommand!)
                }
                title={`Aktualisieren (set ${meta.refreshCommand})`}
                aria-label={`Refresh ${device.alias}`}
              >
                <RefreshCw size={12} />
              </button>
            )}
          </div>
        </div>

        {/* Tab Panel: Modern Bento Dashboard Overview */}
        {minolTab === 'dashboard' && (
          <div className="energy-minol-dashboard" role="tabpanel">
            {minol.dashboardCards.map((card) => (
              <MinolDashboardRow
                key={card.key}
                card={card}
                onOpenDetail={() => setMinolTab(card.key)}
              />
            ))}
          </div>
        )}

        {/* Tab Panel: Medium Detail View (KPIs, Monthly Gradient Chart, Per-Room Splines, Meter Table) */}
        {activeSection && (
          <div role="tabpanel">
            <MinolMediumDetail key={activeSection.key} section={activeSection} />
          </div>
        )}
      </div>
    );
  }

  // FHEM Wiki DOIF Counter Statistics (`di_counter_new`) & Smart Meter Mode
  return (
    <div className="energy-widget" data-energy-mode={meta.mode}>
      <div className="energy-header-bar">
        <div className="energy-doif-title">
          <Zap size={14} color="var(--accent-amber)" />
          <span>
            {meta.mode === 'doif_counter'
              ? 'Tages-, Monats- & Jahresstatistik'
              : 'Energie- & Zählerstatistik'}
          </span>
          <span className="energy-period-chip tabular">
            {meta.counters.length} Zähler
          </span>
        </div>

        <div className="energy-header-meta">
          {availableMedia.length > 1 && (
            <div
              className="energy-segmented-sub"
              role="group"
              aria-label="Filter energy medium"
            >
              <button
                type="button"
                className={`energy-subtab-pill ${mediumFilter === 'all' ? 'is-active' : ''}`}
                onClick={() => setMediumFilter('all')}
              >
                Alle
              </button>
              {availableMedia.map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`energy-subtab-pill ${mediumFilter === m ? 'is-active' : ''}`}
                  onClick={() => setMediumFilter(m)}
                >
                  <MediumIcon medium={m} size={11} />
                  {m === 'electricity'
                    ? 'Strom'
                    : m === 'solar'
                      ? 'PV'
                      : m === 'gas'
                        ? 'Gas'
                        : m === 'cold_water'
                          ? 'Wasser'
                          : m === 'hot_water'
                            ? 'Warmwasser'
                            : m === 'heating'
                              ? 'Heizung'
                              : 'Sonstige'}
                </button>
              ))}
            </div>
          )}
          {!readOnly && meta.supportsRefresh && meta.refreshCommand && (
            <button
              type="button"
              className="btn btn-sm energy-refresh-btn"
              onClick={() =>
                onCommand(device.name, 'state', meta.refreshCommand!)
              }
              title={`Aktualisieren (set ${meta.refreshCommand})`}
              aria-label={`Refresh ${device.alias}`}
            >
              <RefreshCw size={12} />
            </button>
          )}
        </div>
      </div>

      {filteredCounters.length === 0 ? (
        <div className="energy-empty-note">
          Keine Zähler-Readings erkannt (erwartet z.&nbsp;B.{' '}
          <code className="mono">&lt;dev&gt;.&lt;reading&gt;.day</code> /{' '}
          <code className="mono">.month</code> /{' '}
          <code className="mono">.year</code> oder Minol{' '}
          <code className="mono">JsonMod</code>).
        </div>
      ) : (
        <div
          className={`energy-counters-grid ${
            filteredCounters.length === 1 ? 'is-single' : ''
          }`}
        >
          {filteredCounters.map((counter) => (
            <CounterStatsCard key={counter.id} counter={counter} />
          ))}
        </div>
      )}
    </div>
  );
}
