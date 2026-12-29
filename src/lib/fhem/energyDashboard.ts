import type {
  DbLogDataPoint,
  DbLogSeriesResult,
  DbRepDeviceInfo,
  EnergyDashboardConfig,
  EnergyDashboardPeriod,
  EnergyMeterSourceConfig,
  EnergyReadingKind,
  EnergySourceRole,
  FhemDevice,
} from '../../types/fhem';
import {
  buildSeriesKey,
  computeSeriesStats,
  discoverDbLogDevices,
  queryDbLogSeries,
  type DbLogQuerySpec,
} from './dblog';

export const ENERGY_SOURCE_COLORS: readonly string[] = [
  '#f59e0b', // Amber (Grid Import)
  '#10b981', // Emerald (PV Yield)
  '#38bdf8', // Sky (Grid Export)
  '#a78bfa', // Violet (Consumer 1)
  '#fb923c', // Orange (Consumer 2)
  '#f43f5e', // Rose (Consumer 3)
  '#2dd4bf', // Teal (Consumer 4)
  '#eab308', // Gold (Consumer 5)
];

export const ENERGY_ROLE_META: ReadonlyArray<{
  value: EnergySourceRole;
  label: string;
  shortLabel: string;
  defaultColor: string;
}> = [
  {
    value: 'grid_import',
    label: 'Grid Import (Netzbezug)',
    shortLabel: 'Grid Import',
    defaultColor: '#f59e0b',
  },
  {
    value: 'pv_yield',
    label: 'PV Yield (Solarertrag)',
    shortLabel: 'PV Yield',
    defaultColor: '#10b981',
  },
  {
    value: 'grid_export',
    label: 'Grid Feed-In (Einspeisung)',
    shortLabel: 'Grid Export',
    defaultColor: '#38bdf8',
  },
  {
    value: 'consumer',
    label: 'Individual Consumer (Verbraucher)',
    shortLabel: 'Consumer',
    defaultColor: '#a78bfa',
  },
];

export const ENERGY_READING_KIND_META: ReadonlyArray<{
  value: EnergyReadingKind;
  label: string;
  shortLabel: string;
}> = [
  {
    value: 'cumulative_kwh',
    label: 'Cumulative Counter (kWh)',
    shortLabel: 'Counter kWh',
  },
  {
    value: 'cumulative_wh',
    label: 'Cumulative Counter (Wh → kWh)',
    shortLabel: 'Counter Wh',
  },
  {
    value: 'delta_kwh',
    label: 'Daily / Interval Delta (kWh)',
    shortLabel: 'Delta kWh',
  },
  {
    value: 'power_w',
    label: 'Instantaneous Power (W → integrate kWh)',
    shortLabel: 'Power W',
  },
];

export const DEFAULT_ENERGY_DASHBOARD_CONFIG: EnergyDashboardConfig = {
  dbLogDevice: '',
  dbRepDevice: '',
  importPricePerKwh: 0.32,
  exportPricePerKwh: 0.082,
  monthlyBaseFee: 12.5,
  currency: '€',
  sources: [],
};

const VALID_ROLES = new Set<EnergySourceRole>([
  'grid_import',
  'pv_yield',
  'grid_export',
  'consumer',
]);

const VALID_READING_KINDS = new Set<EnergyReadingKind>([
  'cumulative_kwh',
  'cumulative_wh',
  'delta_kwh',
  'power_w',
]);

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const SAFE_NAME_RE = /^[A-Za-z0-9._-]+$/;
const MAX_ENERGY_SOURCES = 16;

function clampPrice(raw: unknown, fallback: number, max = 500): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.round(Math.min(max, n) * 10000) / 10000;
}

export function sanitizeEnergyDashboardConfig(
  input: unknown
): EnergyDashboardConfig {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ...DEFAULT_ENERGY_DASHBOARD_CONFIG, sources: [] };
  }
  const raw = input as Record<string, unknown>;
  const dbLogRaw =
    typeof raw.dbLogDevice === 'string' ? raw.dbLogDevice.trim() : '';
  const dbRepRaw =
    typeof raw.dbRepDevice === 'string' ? raw.dbRepDevice.trim() : '';
  const dbLogDevice =
    dbLogRaw.length <= 120 && SAFE_NAME_RE.test(dbLogRaw) ? dbLogRaw : '';
  const dbRepDevice =
    dbRepRaw.length <= 120 && SAFE_NAME_RE.test(dbRepRaw) ? dbRepRaw : '';

  const currencyRaw =
    typeof raw.currency === 'string' ? raw.currency.trim().slice(0, 6) : '';
  const currency = currencyRaw || DEFAULT_ENERGY_DASHBOARD_CONFIG.currency;

  const sources: EnergyMeterSourceConfig[] = [];
  const seenIds = new Set<string>();
  if (Array.isArray(raw.sources)) {
    for (const item of raw.sources) {
      if (sources.length >= MAX_ENERGY_SOURCES) break;
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const r = item as Record<string, unknown>;
      const device = typeof r.device === 'string' ? r.device.trim() : '';
      const reading = typeof r.reading === 'string' ? r.reading.trim() : '';
      if (
        !device ||
        !reading ||
        device.length > 160 ||
        reading.length > 160 ||
        !SAFE_NAME_RE.test(device) ||
        !SAFE_NAME_RE.test(reading)
      ) {
        continue;
      }
      const role: EnergySourceRole = VALID_ROLES.has(r.role as EnergySourceRole)
        ? (r.role as EnergySourceRole)
        : 'consumer';
      const readingKind: EnergyReadingKind = VALID_READING_KINDS.has(
        r.readingKind as EnergyReadingKind
      )
        ? (r.readingKind as EnergyReadingKind)
        : 'cumulative_kwh';
      const baseId =
        typeof r.id === 'string' && r.id.trim()
          ? r.id.trim().slice(0, 80)
          : `${role}:${device}:${reading}`.slice(0, 80);
      if (seenIds.has(baseId)) continue;
      seenIds.add(baseId);
      const label =
        typeof r.label === 'string' && r.label.trim()
          ? r.label.trim().slice(0, 64)
          : `${device} · ${reading}`;
      const roleDefaultColor =
        ENERGY_ROLE_META.find((m) => m.value === role)?.defaultColor ??
        ENERGY_SOURCE_COLORS[sources.length % ENERGY_SOURCE_COLORS.length];
      const color =
        typeof r.color === 'string' && HEX_COLOR_RE.test(r.color.trim())
          ? r.color.trim()
          : roleDefaultColor;
      const rawScale =
        typeof r.scaleFactor === 'number' ? r.scaleFactor : undefined;
      const scaleFactor =
        rawScale !== undefined && Number.isFinite(rawScale) && rawScale > 0 && rawScale <= 10000
          ? rawScale
          : undefined;

      const entry: EnergyMeterSourceConfig = {
        id: baseId,
        label,
        device,
        reading,
        role,
        readingKind,
        color,
      };
      if (scaleFactor !== undefined && scaleFactor !== 1) {
        entry.scaleFactor = scaleFactor;
      }
      sources.push(entry);
    }
  }

  return {
    dbLogDevice,
    dbRepDevice,
    importPricePerKwh: clampPrice(
      raw.importPricePerKwh,
      DEFAULT_ENERGY_DASHBOARD_CONFIG.importPricePerKwh,
      20
    ),
    exportPricePerKwh: clampPrice(
      raw.exportPricePerKwh,
      DEFAULT_ENERGY_DASHBOARD_CONFIG.exportPricePerKwh,
      20
    ),
    monthlyBaseFee: clampPrice(
      raw.monthlyBaseFee,
      DEFAULT_ENERGY_DASHBOARD_CONFIG.monthlyBaseFee,
      500
    ),
    currency,
    sources,
  };
}

export function energyDashboardConfigEqual(
  a: EnergyDashboardConfig,
  b: EnergyDashboardConfig
): boolean {
  if (
    a.dbLogDevice !== b.dbLogDevice ||
    a.dbRepDevice !== b.dbRepDevice ||
    a.importPricePerKwh !== b.importPricePerKwh ||
    a.exportPricePerKwh !== b.exportPricePerKwh ||
    a.monthlyBaseFee !== b.monthlyBaseFee ||
    a.currency !== b.currency ||
    a.sources.length !== b.sources.length
  ) {
    return false;
  }
  for (let i = 0; i < a.sources.length; i++) {
    const sa = a.sources[i];
    const sb = b.sources[i];
    if (
      sa.id !== sb.id ||
      sa.label !== sb.label ||
      sa.device !== sb.device ||
      sa.reading !== sb.reading ||
      sa.role !== sb.role ||
      sa.readingKind !== sb.readingKind ||
      sa.color !== sb.color ||
      (sa.scaleFactor ?? 1) !== (sb.scaleFactor ?? 1)
    ) {
      return false;
    }
  }
  return true;
}

export function hasCustomEnergyDashboardConfig(
  cfg: EnergyDashboardConfig
): boolean {
  return !energyDashboardConfigEqual(cfg, DEFAULT_ENERGY_DASHBOARD_CONFIG);
}

export interface DbRepRollupEntry {
  readingKey: string;
  periodLabel: string;
  device: string;
  reading: string;
  value: number;
  rawValue: string;
  time: string;
}

const DBREP_ROLLUP_KEY_RE =
  /^(\d{4}-\d{2}(?:-\d{2})?)__([^_]+(?:_[^_]+)*)__([^_]+(?:_[^_]+)*)__(?:DIFF|SUM|AVG|MAX|MIN)/i;

/**
 * Extracts any pre-computed daily/monthly diff or sum rollups already stored on
 * an existing FHEM `93_DbRep` device without mutating or triggering FHEM commands.
 */
export function parseDbRepRollupReadings(
  device: FhemDevice
): DbRepRollupEntry[] {
  const entries: DbRepRollupEntry[] = [];
  for (const [key, r] of Object.entries(device.readings)) {
    const m = key.match(DBREP_ROLLUP_KEY_RE);
    if (!m) continue;
    const num = Number((r.value || '').trim().replace(',', '.').match(/-?\d+(?:\.\d+)?/)?.[0]);
    if (!Number.isFinite(num)) continue;
    entries.push({
      readingKey: key,
      periodLabel: m[1],
      device: m[2],
      reading: m[3],
      value: num,
      rawValue: r.value,
      time: r.time,
    });
  }
  return entries.sort((a, b) => b.periodLabel.localeCompare(a.periodLabel));
}

/**
 * Discovers optional FHEM `93_DbRep` devices from `jsonlist2` when present.
 * Note: `93_DbRep` is completely optional; the Energy & Cost Dashboard works
 * directly against `93_DbLog` without any `DbRep` or helper FHEM device.
 */
export function discoverDbRepDevices(
  devices: Record<string, FhemDevice>
): DbRepDeviceInfo[] {
  const list: DbRepDeviceInfo[] = [];
  for (const dev of Object.values(devices)) {
    if (dev.type.trim().toLowerCase() !== 'dbrep') continue;
    const state =
      dev.readings.state?.value?.trim() || dev.internalsState.trim() || 'defined';
    const defToken = (dev.internalsDef || '').trim().split(/\s+/)[0] || '';
    const linkedDbLog =
      defToken && SAFE_NAME_RE.test(defToken) ? defToken : null;
    const rollups = parseDbRepRollupReadings(dev);
    list.push({
      name: dev.name,
      alias: dev.alias,
      state,
      linkedDbLog,
      rollupCount: rollups.length,
    });
  }
  return list.sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  );
}

/**
 * Resolves which `93_DbLog` device name to query:
 * 1. Explicit `config.dbLogDevice` (works even without any DbLog in jsonlist2)
 * 2. Linked `DATABASE` of an optional selected `93_DbRep` device
 * 3. Global `dbLogDevice` setting
 * 4. Auto-discovered `93_DbLog` device in FHEM
 */
export function resolveActiveEnergyDbLogDevice(
  devices: Record<string, FhemDevice>,
  config: Pick<EnergyDashboardConfig, 'dbLogDevice' | 'dbRepDevice'>,
  globalDbLogDevice?: string
): string {
  if (config.dbLogDevice.trim()) {
    return config.dbLogDevice.trim();
  }
  if (config.dbRepDevice.trim()) {
    const dbReps = discoverDbRepDevices(devices);
    const match = dbReps.find(
      (r) => r.name.toLowerCase() === config.dbRepDevice.trim().toLowerCase()
    );
    if (match?.linkedDbLog) {
      return match.linkedDbLog;
    }
  }
  if (globalDbLogDevice && globalDbLogDevice.trim()) {
    return globalDbLogDevice.trim();
  }
  return discoverDbLogDevices(devices)[0]?.name ?? '';
}

export interface EnergyTimeBucket {
  id: string;
  label: string;
  shortLabel: string;
  startMs: number;
  endMs: number;
}

const MONTH_SHORT_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const WEEKDAY_SHORT_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * Builds local-time calendar buckets for the selected Energy Dashboard period.
 */
export function buildEnergyBuckets(
  period: EnergyDashboardPeriod,
  nowMs: number = Date.now()
): EnergyTimeBucket[] {
  const now = new Date(nowMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  const buckets: EnergyTimeBucket[] = [];

  if (period === 'today') {
    const dayStart = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      0,
      0,
      0,
      0
    ).getTime();
    for (let h = 0; h < 24; h++) {
      const startMs = dayStart + h * 3_600_000;
      const endMs = startMs + 3_600_000;
      buckets.push({
        id: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(h)}`,
        label: `${pad(h)}:00 – ${pad((h + 1) % 24)}:00`,
        shortLabel: `${pad(h)}h`,
        startMs,
        endMs,
      });
    }
    return buckets;
  }

  if (period === '7d' || period === '30d') {
    const days = period === '7d' ? 7 : 30;
    const todayStart = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      0,
      0,
      0,
      0
    );
    for (let i = days - 1; i >= 0; i--) {
      const dStart = new Date(
        todayStart.getFullYear(),
        todayStart.getMonth(),
        todayStart.getDate() - i,
        0,
        0,
        0,
        0
      );
      const dEnd = new Date(
        dStart.getFullYear(),
        dStart.getMonth(),
        dStart.getDate() + 1,
        0,
        0,
        0,
        0
      );
      const dateStr = `${pad(dStart.getDate())}.${pad(dStart.getMonth() + 1)}`;
      const weekday = WEEKDAY_SHORT_LABELS[dStart.getDay()];
      buckets.push({
        id: `${dStart.getFullYear()}-${pad(dStart.getMonth() + 1)}-${pad(dStart.getDate())}`,
        label: `${weekday}, ${dateStr}.${dStart.getFullYear()}`,
        shortLabel: period === '7d' ? `${weekday} ${dateStr}` : dateStr,
        startMs: dStart.getTime(),
        endMs: dEnd.getTime(),
      });
    }
    return buckets;
  }

  // '12m' — 12 calendar months ending with the current month
  for (let i = 11; i >= 0; i--) {
    const mStart = new Date(now.getFullYear(), now.getMonth() - i, 1, 0, 0, 0, 0);
    const mEnd = new Date(
      mStart.getFullYear(),
      mStart.getMonth() + 1,
      1,
      0,
      0,
      0,
      0
    );
    const mShort = MONTH_SHORT_LABELS[mStart.getMonth()];
    const yrShort = String(mStart.getFullYear()).slice(-2);
    buckets.push({
      id: `${mStart.getFullYear()}-${pad(mStart.getMonth() + 1)}`,
      label: `${mShort} ${mStart.getFullYear()}`,
      shortLabel: `${mShort} '${yrShort}`,
      startMs: mStart.getTime(),
      endMs: mEnd.getTime(),
    });
  }
  return buckets;
}

/**
 * Returns the `93_DbLog` query window `[fromMs, toMs]` including a small
 * pre-window anchor margin so cumulative meters have a clean starting value.
 */
export function getEnergyQueryRange(
  period: EnergyDashboardPeriod,
  nowMs: number = Date.now()
): { fromMs: number; toMs: number; buckets: EnergyTimeBucket[] } {
  const buckets = buildEnergyBuckets(period, nowMs);
  const firstStart = buckets[0]?.startMs ?? nowMs - 86_400_000;
  const bufferMs =
    period === 'today'
      ? 2 * 3_600_000
      : period === '7d' || period === '30d'
        ? 24 * 3_600_000
        : 48 * 3_600_000;
  return {
    fromMs: firstStart - bufferMs,
    toMs: nowMs,
    buckets,
  };
}

function distributeAcrossBuckets(
  totals: number[],
  buckets: readonly EnergyTimeBucket[],
  t0: number,
  t1: number,
  amount: number
): void {
  if (amount <= 0 || !Number.isFinite(amount)) return;
  const span = t1 - t0;
  if (span <= 0) {
    // Point-in-time attribution to containing bucket
    for (let i = 0; i < buckets.length; i++) {
      if (t1 >= buckets[i].startMs && t1 < buckets[i].endMs) {
        totals[i] += amount;
        return;
      }
    }
    return;
  }

  for (let i = 0; i < buckets.length; i++) {
    const b = buckets[i];
    if (b.endMs <= t0) continue;
    if (b.startMs >= t1) break;
    const overlapStart = Math.max(t0, b.startMs);
    const overlapEnd = Math.min(t1, b.endMs);
    if (overlapEnd > overlapStart) {
      totals[i] += amount * ((overlapEnd - overlapStart) / span);
    }
  }
}

const MAX_POWER_INTEGRATION_GAP_MS = 2 * 3_600_000;

/**
 * Aggregates raw `93_DbLog` data points into bucketed `kWh` totals for any
 * supported reading type:
 * - `cumulative_kwh` / `cumulative_wh`: monotonic counter delta with rollover protection & cross-bucket interpolation
 * - `delta_kwh`: daily/interval-resetting counters (e.g. `ENERGY_Today`, `statEnergyDay`)
 * - `power_w`: trapezoidal Watt-to-kWh numerical integration
 */
export function aggregateSeriesToBuckets(
  points: readonly DbLogDataPoint[],
  buckets: readonly EnergyTimeBucket[],
  readingKind: EnergyReadingKind,
  scaleFactor = 1
): number[] {
  const totals = new Array<number>(buckets.length).fill(0);
  if (points.length === 0 || buckets.length === 0) {
    return totals;
  }

  const baseScale =
    Number.isFinite(scaleFactor) && scaleFactor > 0 ? scaleFactor : 1;
  const factor = readingKind === 'cumulative_wh' ? baseScale * 0.001 : baseScale;

  if (readingKind === 'cumulative_kwh' || readingKind === 'cumulative_wh') {
    for (let i = 1; i < points.length; i++) {
      const prev = points[i - 1];
      const curr = points[i];
      if (curr.timestamp <= prev.timestamp) continue;
      let delta = (curr.value - prev.value) * factor;
      if (delta < 0) {
        // Counter reset to near zero vs minor sensor jitter
        const droppedSharply = prev.value > 0 && curr.value < prev.value * 0.25;
        if (droppedSharply && curr.value >= 0) {
          delta = curr.value * factor;
        } else {
          continue;
        }
      }
      distributeAcrossBuckets(
        totals,
        buckets,
        prev.timestamp,
        curr.timestamp,
        delta
      );
    }
    return totals.map((v) => Math.round(v * 1000) / 1000);
  }

  if (readingKind === 'delta_kwh') {
    let prev: DbLogDataPoint | null = null;
    for (const curr of points) {
      let inc = 0;
      if (prev === null) {
        // Only attribute standalone first point if inside bucket window
        if (curr.timestamp >= buckets[0].startMs && curr.value > 0) {
          inc = curr.value * factor;
        }
      } else if (curr.value >= prev.value) {
        inc = (curr.value - prev.value) * factor;
      } else if (curr.value > 0) {
        // Daily/period reset detected: new value represents fresh accumulation since reset
        inc = curr.value * factor;
      }

      if (inc > 0) {
        distributeAcrossBuckets(
          totals,
          buckets,
          prev ? Math.max(prev.timestamp, curr.timestamp - 3_600_000) : curr.timestamp,
          curr.timestamp,
          inc
        );
      }
      prev = curr;
    }
    return totals.map((v) => Math.round(v * 1000) / 1000);
  }

  // `power_w`: trapezoidal integration of instantaneous power (W) -> kWh
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const dtMs = curr.timestamp - prev.timestamp;
    if (dtMs <= 0) continue;
    const effectiveDtMs = Math.min(dtMs, MAX_POWER_INTEGRATION_GAP_MS);
    const avgW = Math.max(0, (Math.max(0, prev.value) + Math.max(0, curr.value)) / 2);
    const kwh = (avgW * (effectiveDtMs / 3_600_000) * baseScale) / 1000;
    distributeAcrossBuckets(
      totals,
      buckets,
      curr.timestamp - effectiveDtMs,
      curr.timestamp,
      kwh
    );
  }
  return totals.map((v) => Math.round(v * 1000) / 1000);
}

export interface EnergyBucketAggregate {
  bucket: EnergyTimeBucket;
  gridImportKwh: number;
  pvYieldKwh: number;
  gridExportKwh: number;
  pvSelfConsumedKwh: number;
  totalConsumptionKwh: number;
  consumerKwh: number;
  importCost: number;
  exportRevenue: number;
  pvSelfSavings: number;
  baseFee: number;
  netCost: number;
  totalPvBenefit: number;
  autarkyPercent: number | null;
  bySourceId: Record<string, number>;
}

export interface EnergySourceTotal {
  source: EnergyMeterSourceConfig;
  totalKwh: number;
  estimatedAmount: number;
  sharePercent: number;
  pointCount: number;
  bucketValues: number[];
}

export interface EnergyDashboardSummary {
  period: EnergyDashboardPeriod;
  currency: string;
  buckets: EnergyBucketAggregate[];
  hasGridImport: boolean;
  hasPvYield: boolean;
  hasGridExport: boolean;
  hasConsumers: boolean;
  totalConsumptionKwh: number;
  gridImportKwh: number;
  pvYieldKwh: number;
  pvSelfConsumedKwh: number;
  gridExportKwh: number;
  consumerTotalKwh: number;
  autarkyPercent: number | null;
  selfConsumptionPercent: number | null;
  importCost: number;
  exportRevenue: number;
  pvSelfSavings: number;
  baseFeeProrated: number;
  netCost: number;
  totalPvBenefit: number;
  avgPerBucketKwh: number;
  projectedMonthKwh: number | null;
  projectedMonthCost: number | null;
  peakBucket: EnergyBucketAggregate | null;
  sourceTotals: EnergySourceTotal[];
}

/**
 * Computes the complete Energy & Cost Dashboard balance, financial breakdown,
 * autarky / self-consumption metrics, and per-source shares from `93_DbLog` series.
 */
export function computeEnergyDashboardSummary(
  config: EnergyDashboardConfig,
  period: EnergyDashboardPeriod,
  seriesByKey: Record<string, DbLogSeriesResult>,
  nowMs: number = Date.now()
): EnergyDashboardSummary {
  const buckets = buildEnergyBuckets(period, nowMs);
  const now = new Date(nowMs);
  const daysInCurrentMonth = new Date(
    now.getFullYear(),
    now.getMonth() + 1,
    0
  ).getDate();

  const totalBaseFeeForPeriod =
    period === 'today'
      ? config.monthlyBaseFee / Math.max(28, daysInCurrentMonth)
      : period === '7d'
        ? (config.monthlyBaseFee * 7) / 30.4375
        : period === '30d'
          ? config.monthlyBaseFee
          : config.monthlyBaseFee * 12;

  const baseFeePerBucket =
    buckets.length > 0 ? totalBaseFeeForPeriod / buckets.length : 0;

  const hasGridImport = config.sources.some((s) => s.role === 'grid_import');
  const hasPvYield = config.sources.some((s) => s.role === 'pv_yield');
  const hasGridExport = config.sources.some((s) => s.role === 'grid_export');
  const hasConsumers = config.sources.some((s) => s.role === 'consumer');

  const sourceBucketsMap = new Map<
    string,
    { source: EnergyMeterSourceConfig; values: number[]; pointCount: number }
  >();

  for (const source of config.sources) {
    const key = buildSeriesKey(source.device, source.reading);
    const res = seriesByKey[key];
    const values = res
      ? aggregateSeriesToBuckets(
          res.points,
          buckets,
          source.readingKind,
          source.scaleFactor ?? 1
        )
      : new Array<number>(buckets.length).fill(0);
    sourceBucketsMap.set(source.id, {
      source,
      values,
      pointCount: res?.points.length ?? 0,
    });
  }

  const bucketAggregates: EnergyBucketAggregate[] = buckets.map((bucket, idx) => {
    let gridImportKwh = 0;
    let pvYieldKwh = 0;
    let gridExportKwh = 0;
    let consumerKwh = 0;
    const bySourceId: Record<string, number> = {};

    for (const { source, values } of sourceBucketsMap.values()) {
      const val = values[idx] ?? 0;
      bySourceId[source.id] = val;
      if (source.role === 'grid_import') gridImportKwh += val;
      else if (source.role === 'pv_yield') pvYieldKwh += val;
      else if (source.role === 'grid_export') gridExportKwh += val;
      else consumerKwh += val;
    }

    const pvSelfConsumedKwh = hasPvYield
      ? hasGridExport
        ? Math.max(0, pvYieldKwh - gridExportKwh)
        : pvYieldKwh
      : 0;

    const totalConsumptionKwh = hasGridImport
      ? gridImportKwh + pvSelfConsumedKwh
      : hasConsumers
        ? consumerKwh
        : pvSelfConsumedKwh;

    const importCost = gridImportKwh * config.importPricePerKwh;
    const exportRevenue = gridExportKwh * config.exportPricePerKwh;
    const pvSelfSavings = pvSelfConsumedKwh * config.importPricePerKwh;
    const baseFee = baseFeePerBucket;
    const netCost =
      (hasGridImport ? importCost : totalConsumptionKwh * config.importPricePerKwh) +
      baseFee -
      exportRevenue;
    const totalPvBenefit = pvSelfSavings + exportRevenue;
    const autarkyPercent =
      totalConsumptionKwh > 1e-6 && hasPvYield
        ? Math.min(100, (pvSelfConsumedKwh / totalConsumptionKwh) * 100)
        : null;

    return {
      bucket,
      gridImportKwh,
      pvYieldKwh,
      gridExportKwh,
      pvSelfConsumedKwh,
      totalConsumptionKwh,
      consumerKwh,
      importCost,
      exportRevenue,
      pvSelfSavings,
      baseFee,
      netCost,
      totalPvBenefit,
      autarkyPercent,
      bySourceId,
    };
  });

  const gridImportKwh = bucketAggregates.reduce((s, b) => s + b.gridImportKwh, 0);
  const pvYieldKwh = bucketAggregates.reduce((s, b) => s + b.pvYieldKwh, 0);
  const gridExportKwh = bucketAggregates.reduce((s, b) => s + b.gridExportKwh, 0);
  const pvSelfConsumedKwh = bucketAggregates.reduce(
    (s, b) => s + b.pvSelfConsumedKwh,
    0
  );
  const consumerTotalKwh = bucketAggregates.reduce((s, b) => s + b.consumerKwh, 0);
  const totalConsumptionKwh = bucketAggregates.reduce(
    (s, b) => s + b.totalConsumptionKwh,
    0
  );

  const importCost =
    (hasGridImport ? gridImportKwh : totalConsumptionKwh) *
    config.importPricePerKwh;
  const exportRevenue = gridExportKwh * config.exportPricePerKwh;
  const pvSelfSavings = pvSelfConsumedKwh * config.importPricePerKwh;
  const netCost = importCost + totalBaseFeeForPeriod - exportRevenue;
  const totalPvBenefit = pvSelfSavings + exportRevenue;

  const autarkyPercent =
    totalConsumptionKwh > 1e-6 && hasPvYield
      ? Math.min(100, (pvSelfConsumedKwh / totalConsumptionKwh) * 100)
      : null;

  const selfConsumptionPercent =
    pvYieldKwh > 1e-6
      ? Math.min(100, (pvSelfConsumedKwh / pvYieldKwh) * 100)
      : null;

  const activeBucketsCount =
    period === 'today'
      ? Math.max(1, now.getHours() + 1)
      : Math.max(1, bucketAggregates.length);
  const avgPerBucketKwh = totalConsumptionKwh / activeBucketsCount;

  // Month-end projection when viewing 30d or 7d
  let projectedMonthKwh: number | null = null;
  let projectedMonthCost: number | null = null;
  if (period === '30d' || period === '7d') {
    const spanDays = period === '7d' ? 7 : 30;
    const dailyKwh = totalConsumptionKwh / spanDays;
    const dailyGridKwh = (hasGridImport ? gridImportKwh : totalConsumptionKwh) / spanDays;
    const dailyExportKwh = gridExportKwh / spanDays;
    projectedMonthKwh = dailyKwh * daysInCurrentMonth;
    projectedMonthCost =
      dailyGridKwh * daysInCurrentMonth * config.importPricePerKwh +
      config.monthlyBaseFee -
      dailyExportKwh * daysInCurrentMonth * config.exportPricePerKwh;
  }

  let peakBucket: EnergyBucketAggregate | null = null;
  for (const b of bucketAggregates) {
    if (!peakBucket || b.totalConsumptionKwh > peakBucket.totalConsumptionKwh) {
      peakBucket = b;
    }
  }
  if (peakBucket && peakBucket.totalConsumptionKwh <= 0) {
    peakBucket = null;
  }

  const shareBase = Math.max(totalConsumptionKwh, pvYieldKwh, 1e-6);
  const sourceTotals: EnergySourceTotal[] = Array.from(
    sourceBucketsMap.values()
  ).map(({ source, values, pointCount }) => {
    const totalKwh = values.reduce((s, v) => s + v, 0);
    const rate =
      source.role === 'grid_export'
        ? config.exportPricePerKwh
        : config.importPricePerKwh;
    const denom =
      source.role === 'pv_yield' || source.role === 'grid_export'
        ? Math.max(pvYieldKwh, shareBase)
        : Math.max(totalConsumptionKwh, shareBase);
    return {
      source,
      totalKwh,
      estimatedAmount: totalKwh * rate,
      sharePercent: denom > 0 ? Math.min(100, (totalKwh / denom) * 100) : 0,
      pointCount,
      bucketValues: values,
    };
  });

  return {
    period,
    currency: config.currency,
    buckets: bucketAggregates,
    hasGridImport,
    hasPvYield,
    hasGridExport,
    hasConsumers,
    totalConsumptionKwh,
    gridImportKwh,
    pvYieldKwh,
    pvSelfConsumedKwh,
    gridExportKwh,
    consumerTotalKwh,
    autarkyPercent,
    selfConsumptionPercent,
    importCost,
    exportRevenue,
    pvSelfSavings,
    baseFeeProrated: totalBaseFeeForPeriod,
    netCost,
    totalPvBenefit,
    avgPerBucketKwh,
    projectedMonthKwh,
    projectedMonthCost,
    peakBucket,
    sourceTotals,
  };
}

/**
 * Default Demo Mode sources showcasing Grid Import, PV Yield, Grid Feed-In,
 * and an individual consumer — without requiring any FHEM helper device.
 */
export function createDefaultDemoEnergySources(): EnergyMeterSourceConfig[] {
  return [
    {
      id: 'demo:grid_import',
      label: 'Hausanschluss Bezug',
      device: 'Stromzaehler',
      reading: 'total_in',
      role: 'grid_import',
      readingKind: 'cumulative_kwh',
      color: '#f59e0b',
    },
    {
      id: 'demo:pv_yield',
      label: 'PV Dachanlage',
      device: 'PV_Wechselrichter',
      reading: 'solar_total',
      role: 'pv_yield',
      readingKind: 'cumulative_kwh',
      color: '#10b981',
    },
    {
      id: 'demo:grid_export',
      label: 'Netzeinspeisung',
      device: 'Stromzaehler',
      reading: 'total_out',
      role: 'grid_export',
      readingKind: 'cumulative_kwh',
      color: '#38bdf8',
    },
    {
      id: 'demo:consumer_kitchen',
      label: 'Kaffeemaschine & Küche',
      device: 'ku_Kaffeemaschine',
      reading: 'energy',
      role: 'consumer',
      readingKind: 'cumulative_kwh',
      color: '#a78bfa',
    },
  ];
}

/**
 * Scans discovered FHEM devices (when available) and suggests candidate
 * `93_DbLog` energy/PV/consumer `<device>:<reading>` series automatically.
 */
export function suggestEnergyDashboardSources(
  devices: Record<string, FhemDevice>
): EnergyMeterSourceConfig[] {
  const suggested: EnergyMeterSourceConfig[] = [];
  const seenKeys = new Set<string>();

  const addCandidate = (candidate: EnergyMeterSourceConfig) => {
    const key = `${candidate.device}:${candidate.reading}`.toLowerCase();
    if (seenKeys.has(key) || suggested.length >= 8) return;
    seenKeys.add(key);
    suggested.push(candidate);
  };

  for (const dev of Object.values(devices)) {
    if (dev.isSystemDevice) continue;
    const nameLower = `${dev.name} ${dev.alias} ${dev.type}`.toLowerCase();
    for (const [rKey, rEntry] of Object.entries(dev.readings)) {
      const rl = rKey.toLowerCase();
      const rawNum = Number((rEntry.value || '').trim().replace(',', '.').match(/-?\d+(?:\.\d+)?/)?.[0]);
      if (!Number.isFinite(rawNum)) continue;

      // Ignore Minol JSON subtrees & DOIF snapshot keys
      if (rl.startsWith('data.') || rl.endsWith('_counter')) continue;

      // 1. Grid import / main electricity counter
      if (
        /(total_in|bezug|grid_import|1\.8\.0|strom.*counter$|energy_total$)/.test(rl) ||
        (/(strom|meter|obis|sml|zaehler|zähler)/.test(nameLower) &&
          /^(energy|total|counter|kwh|energy_total)$/.test(rl))
      ) {
        addCandidate({
          id: `auto:import:${dev.name}:${rKey}`,
          label: `${dev.alias} (Bezug)`,
          device: dev.name,
          reading: rKey,
          role: 'grid_import',
          readingKind: /(?:^|[_.-])wh\b/.test(rl) && !/kwh/.test(rl)
            ? 'cumulative_wh'
            : 'cumulative_kwh',
          color: '#f59e0b',
        });
        continue;
      }

      // 2. PV Yield
      if (
        /(solar_total|pv_total|total_yield|yield_total|ertrag)/.test(rl) ||
        (/(pv|solar|inverter|wechselrichter|balkonkraft)/.test(nameLower) &&
          /^(energy|total|yield|energy_total|power)$/.test(rl))
      ) {
        addCandidate({
          id: `auto:pv:${dev.name}:${rKey}`,
          label: `${dev.alias} (PV)`,
          device: dev.name,
          reading: rKey,
          role: 'pv_yield',
          readingKind: rl === 'power'
            ? 'power_w'
            : /(?:^|[_.-])wh\b/.test(rl) && !/kwh/.test(rl)
              ? 'cumulative_wh'
              : 'cumulative_kwh',
          color: '#10b981',
        });
        continue;
      }

      // 3. Grid export / feed-in
      if (/(total_out|einspeis|grid_export|feed_in|2\.8\.0)/.test(rl)) {
        addCandidate({
          id: `auto:export:${dev.name}:${rKey}`,
          label: `${dev.alias} (Einspeisung)`,
          device: dev.name,
          reading: rKey,
          role: 'grid_export',
          readingKind: /(?:^|[_.-])wh\b/.test(rl) && !/kwh/.test(rl)
            ? 'cumulative_wh'
            : 'cumulative_kwh',
          color: '#38bdf8',
        });
        continue;
      }

      // 4. Individual consumers with cumulative energy reading
      if (/^(energy|energy_total|total_energy|energy_kwh|consumption)$/.test(rl)) {
        addCandidate({
          id: `auto:consumer:${dev.name}:${rKey}`,
          label: dev.alias,
          device: dev.name,
          reading: rKey,
          role: 'consumer',
          readingKind: 'cumulative_kwh',
          color:
            ENERGY_SOURCE_COLORS[
              (3 + suggested.length) % ENERGY_SOURCE_COLORS.length
            ],
        });
      }
    }
  }

  return suggested;
}

/**
 * Generates deterministic, physically realistic hourly/daily/monthly energy & PV
 * time-series in Demo Mode (anchored to seasonal solar curves & household load).
 */
export function generateDemoEnergyDbLogSeries(
  sources: readonly EnergyMeterSourceConfig[],
  fromMs: number,
  toMs: number,
  period: EnergyDashboardPeriod
): Record<string, DbLogSeriesResult> {
  const safeFrom = Math.min(fromMs, toMs);
  const safeTo = Math.max(fromMs, toMs);
  const stepMs =
    period === 'today'
      ? 30 * 60_000 // 30-minute samples
      : period === '7d'
        ? 2 * 3_600_000 // 2-hour samples
        : period === '30d'
          ? 6 * 3_600_000 // 6-hour samples
          : 24 * 3_600_000; // daily samples for 12-month horizon

  const results: Record<string, DbLogSeriesResult> = {};

  for (let sIdx = 0; sIdx < sources.length; sIdx++) {
    const source = sources[sIdx];
    const key = buildSeriesKey(source.device, source.reading);

    let seed = 2166136261;
    for (let i = 0; i < key.length; i++) {
      seed ^= key.charCodeAt(i);
      seed = Math.imul(seed, 16777619);
    }
    const phase = ((seed >>> 0) % 100) / 100;

    const points: DbLogDataPoint[] = [];
    let cumulativeKwh =
      source.role === 'grid_import'
        ? 12400
        : source.role === 'pv_yield'
          ? 7800
          : source.role === 'grid_export'
            ? 3900
            : 420 + sIdx * 90;

    let currentDayKey = '';
    let dailyDeltaKwh = 0;

    for (let ts = safeFrom; ts <= safeTo; ts += stepMs) {
      const d = new Date(ts);
      const month = d.getMonth(); // 0..11
      const hour = d.getHours() + d.getMinutes() / 60;
      const dayOfYear = Math.floor(
        (ts - new Date(d.getFullYear(), 0, 0).getTime()) / 86_400_000
      );
      const weatherVar =
        0.72 + 0.28 * Math.sin(dayOfYear * 0.65 + phase * 6.28);

      // Summer solar factor peaks in June (month 5), winter trough in Dec (month 11)
      const seasonalSolar =
        0.24 + 0.76 * (0.5 - 0.5 * Math.cos(((month + 0.5) / 12) * Math.PI * 2));
      // Household consumption is ~30% higher in winter
      const seasonalLoad =
        1.18 - 0.28 * (0.5 - 0.5 * Math.cos(((month + 0.5) / 12) * Math.PI * 2));

      const dtHours = stepMs / 3_600_000;

      // Hourly load profile (kW): quiet overnight, morning coffee spike, evening peak
      const diurnalLoadKw =
        period === '12m'
          ? 0.48 * seasonalLoad
          : (0.22 +
              0.24 * Math.exp(-Math.pow((hour - 8) / 2.2, 2)) +
              0.52 * Math.exp(-Math.pow((hour - 19.2) / 2.8, 2)) +
              0.12 * Math.exp(-Math.pow((hour - 13) / 2.0, 2))) *
            seasonalLoad;

      // Solar PV generation (kW): bell curve between 07:00 and 19:00
      const daylightShape =
        period === '12m'
          ? 0.44
          : Math.max(0, Math.sin(((hour - 6.5) / 12.5) * Math.PI));
      const pvKw = 2.6 * seasonalSolar * daylightShape * weatherVar;

      // Net balance
      const selfUsedKw = Math.min(diurnalLoadKw, pvKw);
      const importKw = Math.max(0.06, diurnalLoadKw - selfUsedKw);
      const exportKw = Math.max(0, pvKw - selfUsedKw);
      const consumerKw =
        0.04 +
        0.16 *
          Math.exp(-Math.pow((hour - (7.5 + (sIdx % 3) * 4.5)) / 1.8, 2)) *
          (0.85 + 0.3 * phase);

      const kw =
        source.role === 'grid_import'
          ? importKw
          : source.role === 'pv_yield'
            ? pvKw
            : source.role === 'grid_export'
              ? exportKw
              : consumerKw;

      const stepKwh = Math.max(0, kw * dtHours);
      cumulativeKwh += stepKwh;

      const dayKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      if (dayKey !== currentDayKey) {
        currentDayKey = dayKey;
        dailyDeltaKwh = 0;
      }
      dailyDeltaKwh += stepKwh;

      let value: number;
      if (source.readingKind === 'power_w') {
        value = Math.round(kw * 1000);
      } else if (source.readingKind === 'cumulative_wh') {
        value = Math.round(cumulativeKwh * 1000);
      } else if (source.readingKind === 'delta_kwh') {
        value = Math.round(dailyDeltaKwh * 1000) / 1000;
      } else {
        value = Math.round(cumulativeKwh * 1000) / 1000;
      }

      points.push({ timestamp: ts, value });
    }

    results[key] = {
      key,
      device: source.device,
      reading: source.reading,
      points,
      isDiscrete: false,
      stats: computeSeriesStats(points),
    };
  }

  return results;
}

export interface FetchEnergyDashboardOptions {
  baseUrl: string;
  config: EnergyDashboardConfig;
  period: EnergyDashboardPeriod;
  mode: 'live' | 'demo';
  devices: Record<string, FhemDevice>;
  globalDbLogDevice?: string;
  bearerToken?: string;
  forceRefresh?: boolean;
  nowMs?: number;
  signal?: AbortSignal;
}

export async function fetchEnergyDashboardData({
  baseUrl,
  config,
  period,
  mode,
  devices,
  globalDbLogDevice,
  bearerToken,
  forceRefresh = false,
  nowMs = Date.now(),
  signal,
}: FetchEnergyDashboardOptions): Promise<{
  summary: EnergyDashboardSummary;
  resolvedDbLogDevice: string;
}> {
  const { fromMs, toMs } = getEnergyQueryRange(period, nowMs);
  const resolvedDbLogDevice = resolveActiveEnergyDbLogDevice(
    devices,
    config,
    globalDbLogDevice
  );

  if (config.sources.length === 0) {
    return {
      summary: computeEnergyDashboardSummary(config, period, {}, nowMs),
      resolvedDbLogDevice,
    };
  }

  let seriesByKey: Record<string, DbLogSeriesResult>;
  if (mode === 'demo') {
    seriesByKey = generateDemoEnergyDbLogSeries(
      config.sources,
      fromMs,
      toMs,
      period
    );
  } else {
    if (!resolvedDbLogDevice) {
      throw new Error(
        'No 93_DbLog device configured or discovered. Enter your FHEM 93_DbLog device name under Configure Sources & Tariffs.'
      );
    }
    const specs: DbLogQuerySpec[] = config.sources.map((s) => ({
      device: s.device,
      reading: s.reading,
    }));
    seriesByKey = await queryDbLogSeries({
      baseUrl,
      dbLogDevice: resolvedDbLogDevice,
      fromMs,
      toMs,
      specs,
      mode: 'live',
      devices,
      bearerToken,
      forceRefresh,
      signal,
    });
  }

  return {
    summary: computeEnergyDashboardSummary(config, period, seriesByKey, nowMs),
    resolvedDbLogDevice,
  };
}

/**
 * Exports the aggregated Energy & Cost Dashboard buckets to UTF-8 CSV.
 */
export function buildEnergyDashboardCsv(
  summary: EnergyDashboardSummary,
  config: EnergyDashboardConfig
): string {
  const cur = config.currency || '€';
  const escapeCsv = (val: string) =>
    /[",\r\n]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val;

  const headers = [
    'Period',
    'Total Consumption (kWh)',
    'Grid Import (kWh)',
    'PV Yield (kWh)',
    'PV Self-Consumed (kWh)',
    'Grid Export (kWh)',
    'Autarky (%)',
    `Import Cost (${cur})`,
    `Base Fee (${cur})`,
    `Feed-In Revenue (${cur})`,
    `PV Savings (${cur})`,
    `Net Cost (${cur})`,
    ...config.sources.map((s) =>
      escapeCsv(`${s.label} (${s.device}:${s.reading}) [kWh]`)
    ),
  ];

  const lines = [headers.join(',')];
  for (const row of summary.buckets) {
    const cols = [
      escapeCsv(row.bucket.label),
      row.totalConsumptionKwh.toFixed(3),
      row.gridImportKwh.toFixed(3),
      row.pvYieldKwh.toFixed(3),
      row.pvSelfConsumedKwh.toFixed(3),
      row.gridExportKwh.toFixed(3),
      row.autarkyPercent !== null ? row.autarkyPercent.toFixed(1) : '',
      row.importCost.toFixed(2),
      row.baseFee.toFixed(2),
      row.exportRevenue.toFixed(2),
      row.pvSelfSavings.toFixed(2),
      row.netCost.toFixed(2),
      ...config.sources.map((s) => (row.bySourceId[s.id] ?? 0).toFixed(3)),
    ];
    lines.push(cols.join(','));
  }
  return `${lines.join('\n')}\n`;
}
