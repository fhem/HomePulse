import type {
  DbLogDataPoint,
  DbLogDeviceInfo,
  DbLogSeriesResult,
  DbLogSeriesStats,
  FhemDevice,
  PlotSeriesConfig,
  PlotSeriesStyle,
  PlotTimeRangePreset,
  PlotYAxisSide,
} from '../../types/fhem';
import { fetchFhemCommandText } from './client';

export const PLOT_COLOR_PALETTE: readonly string[] = [
  '#38bdf8', // Sky
  '#f59e0b', // Amber
  '#34d399', // Emerald
  '#f43f5e', // Rose
  '#a78bfa', // Violet
  '#fb923c', // Orange
  '#2dd4bf', // Teal
  '#e879f9', // Fuchsia
];

export const PLOT_RANGE_PRESETS: ReadonlyArray<{
  value: PlotTimeRangePreset;
  label: string;
  durationMs: number;
}> = [
  { value: '1h', label: '1h', durationMs: 60 * 60 * 1000 },
  { value: '6h', label: '6h', durationMs: 6 * 60 * 60 * 1000 },
  { value: '24h', label: '24h', durationMs: 24 * 60 * 60 * 1000 },
  { value: '7d', label: '7d', durationMs: 7 * 24 * 60 * 60 * 1000 },
  { value: '30d', label: '30d', durationMs: 30 * 24 * 60 * 60 * 1000 },
  { value: '90d', label: '90d', durationMs: 90 * 24 * 60 * 60 * 1000 },
];

export function getRangeDurationMs(preset: PlotTimeRangePreset): number {
  return (
    PLOT_RANGE_PRESETS.find((r) => r.value === preset)?.durationMs ??
    24 * 60 * 60 * 1000
  );
}

/**
 * Formats a JS Date or epoch ms into FHEM `93_DbLog` local timestamp format
 * (`YYYY-MM-DD_HH:MM:SS`).
 */
export function formatDbLogTimestamp(input: Date | number): string {
  const d = input instanceof Date ? input : new Date(input);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(
    d.getDate()
  )}_${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

const DBLOG_TS_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})[_ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?/;

/**
 * Parses a timestamp from FHEM `93_DbLog` output (`YYYY-MM-DD_HH:MM:SS`,
 * `YYYY-MM-DD HH:MM:SS`, or PostgreSQL microsecond variants) as local time.
 */
export function parseDbLogTimestamp(raw: string): number | null {
  const m = raw.trim().match(DBLOG_TS_REGEX);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6]);
  const fracStr = m[7] ? m[7].slice(0, 3).padEnd(3, '0') : '0';
  const ms = Number(fracStr);
  const date = new Date(year, month, day, hour, minute, second, ms);
  const epoch = date.getTime();
  return Number.isFinite(epoch) ? epoch : null;
}

const SAFE_TOKEN_PATTERN = /^[A-Za-z0-9._-]+$/;

export function isSafeDbLogToken(token: string): boolean {
  const trimmed = token.trim();
  return trimmed.length > 0 && trimmed.length <= 160 && SAFE_TOKEN_PATTERN.test(trimmed);
}

export interface DbLogQuerySpec {
  device: string;
  reading: string;
}

export function buildSeriesKey(device: string, reading: string): string {
  return `${device.trim()}:${reading.trim()}`;
}

/**
 * Builds the standard FHEM `93_DbLog` multi-series `get` command:
 * `get <dblog> - - <from> <to> <dev1>:<reading1> <dev2>:<reading2> ...`
 */
export function buildDbLogGetCommand(
  dbLogDevice: string,
  fromMs: number,
  toMs: number,
  specs: readonly DbLogQuerySpec[]
): string {
  const cleanDbLog = dbLogDevice.trim();
  if (!isSafeDbLogToken(cleanDbLog)) {
    throw new Error(`Invalid FHEM DbLog device name "${dbLogDevice}".`);
  }
  const uniqueSpecs: string[] = [];
  const seen = new Set<string>();
  for (const spec of specs) {
    const dev = spec.device.trim();
    const reading = spec.reading.trim();
    if (!isSafeDbLogToken(dev) || !isSafeDbLogToken(reading)) {
      throw new Error(`Invalid DbLog series specifier "${dev}:${reading}".`);
    }
    const key = `${dev}:${reading}`;
    if (!seen.has(key)) {
      seen.add(key);
      uniqueSpecs.push(key);
    }
  }
  if (uniqueSpecs.length === 0) {
    throw new Error('At least one device:reading series is required.');
  }

  const safeFrom = Math.min(fromMs, toMs);
  const safeTo = Math.max(fromMs, toMs);
  return `get ${cleanDbLog} - - ${formatDbLogTimestamp(safeFrom)} ${formatDbLogTimestamp(safeTo)} ${uniqueSpecs.join(' ')}`;
}

const DISCRETE_HIGH_VALUES = new Set([
  'on',
  'open',
  'opened',
  'true',
  'yes',
  'present',
  'home',
  'motion',
  'active',
  'heating',
  'locked',
  'running',
  'wet',
  'smoke',
  'alarm',
  'detected',
]);

const DISCRETE_MID_VALUES = new Set([
  'tilted',
  'tilt',
  'awoken',
  'gotosleep',
  'half',
  'unlatched',
]);

const DISCRETE_LOW_VALUES = new Set([
  'off',
  'closed',
  'close',
  'false',
  'no',
  'absent',
  'gone',
  'asleep',
  'nomotion',
  'no_motion',
  'inactive',
  'idle',
  'unlocked',
  'stopped',
  'dry',
  'ok',
  'normal',
]);

/**
 * Converts a raw `93_DbLog` reading value into a plottable numeric point.
 * Supports plain floats, numbers with trailing units (`21.4 °C`, `48 %`),
 * comma decimals (`21,4`), and common binary/discrete FHEM states (`on`/`off`,
 * `open`/`tilted`/`closed`, `home`/`absent`, etc.).
 */
export function parseDbLogValue(
  raw: string
): { value: number; isDiscrete: boolean } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Match leading numeric token (with optional sign and dot or comma decimal)
  const numMatch = trimmed.match(/^([+-]?\d+(?:[.,]\d+)?)(?:\s|$|%|[a-zA-Z°µΩ/])/);
  if (numMatch) {
    const normalized = numMatch[1].replace(',', '.');
    const parsed = Number(normalized);
    if (Number.isFinite(parsed)) {
      return { value: parsed, isDiscrete: false };
    }
  }

  const exactNum = Number(trimmed.replace(',', '.'));
  if (Number.isFinite(exactNum)) {
    return { value: exactNum, isDiscrete: false };
  }

  const lower = trimmed.toLowerCase();
  if (DISCRETE_HIGH_VALUES.has(lower)) return { value: 1, isDiscrete: true };
  if (DISCRETE_MID_VALUES.has(lower)) return { value: 0.5, isDiscrete: true };
  if (DISCRETE_LOW_VALUES.has(lower)) return { value: 0, isDiscrete: true };

  // Fallback for FHEM compound strings like "T: 21.4 H: 48"
  const embedded = trimmed.match(/([+-]?\d+(?:\.\d+)?)/);
  if (embedded) {
    const parsed = Number(embedded[1]);
    if (Number.isFinite(parsed)) {
      return { value: parsed, isDiscrete: false };
    }
  }

  return null;
}

const FHEM_ERROR_LINE_PATTERNS: readonly RegExp[] = [
  /^Please define\s+/i,
  /^Usage:\s*get\s+/i,
  /^Unknown argument\s+/i,
  /^Unknown command\s+/i,
  /^DBI connect\b/i,
  /^SQL error\b/i,
  /^ERROR\b/i,
  /^DbLog\b.*\b(?:not connected|failed|error)\b/i,
  /^<!DOCTYPE\s+html/i,
  /^<html\b/i,
];

export function computeSeriesStats(points: readonly DbLogDataPoint[]): DbLogSeriesStats {
  if (points.length === 0) {
    return {
      count: 0,
      min: null,
      max: null,
      avg: null,
      latest: null,
      latestTimestamp: null,
    };
  }
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  for (const pt of points) {
    if (pt.value < min) min = pt.value;
    if (pt.value > max) max = pt.value;
    sum += pt.value;
  }
  const last = points[points.length - 1];
  return {
    count: points.length,
    min,
    max,
    avg: sum / points.length,
    latest: last.value,
    latestRaw: last.rawValue,
    latestTimestamp: last.timestamp,
  };
}

function finalizePoints(points: DbLogDataPoint[]): DbLogDataPoint[] {
  if (points.length <= 1) return points;
  const sorted = [...points].sort((a, b) => a.timestamp - b.timestamp);
  const deduped: DbLogDataPoint[] = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const prev = deduped[deduped.length - 1];
    const cur = sorted[i];
    if (cur.timestamp === prev.timestamp && cur.value === prev.value) {
      continue;
    }
    deduped.push(cur);
  }
  return deduped;
}

function matchMarkerToSpec(
  markerBody: string,
  specs: readonly DbLogQuerySpec[],
  specKeys: readonly string[]
): string | null {
  const clean = markerBody.trim();
  if (!clean) return null;

  // Exact match (case-sensitive then case-insensitive)
  const exactIdx = specKeys.indexOf(clean);
  if (exactIdx !== -1) return specKeys[exactIdx];

  const lowerClean = clean.toLowerCase();
  for (let i = 0; i < specKeys.length; i++) {
    if (specKeys[i].toLowerCase() === lowerClean) {
      return specKeys[i];
    }
  }

  // DbLog column_spec may include trailing default/fn (e.g. #dev:reading:0:)
  const firstTwo = clean.split(':').slice(0, 2).join(':').toLowerCase();
  for (let i = 0; i < specs.length; i++) {
    if (specKeys[i].toLowerCase() === firstTwo) {
      return specKeys[i];
    }
  }

  return null;
}

/**
 * Parses the raw text returned by FHEM `93_DbLog` for
 * `get <dblog> - - <from> <to> <dev1>:<reading1> ...`.
 *
 * Handles both standard FHEM trailing `#<device>:<reading>` series delimiters
 * (including empty series blocks) and leading `#<device>:<reading>` headers.
 */
export function parseDbLogTextResponse(
  rawText: string,
  specs: readonly DbLogQuerySpec[]
): Record<string, DbLogSeriesResult> {
  const trimmedAll = rawText.trim();
  if (trimmedAll) {
    const firstLine = trimmedAll.split(/\r?\n/, 1)[0].trim();
    for (const pattern of FHEM_ERROR_LINE_PATTERNS) {
      if (pattern.test(firstLine)) {
        throw new Error(
          firstLine.startsWith('<')
            ? 'FHEMWEB returned an HTML page instead of DbLog data. Verify /fhem proxy authentication.'
            : firstLine
        );
      }
    }
  }

  const specKeys = specs.map((s) => buildSeriesKey(s.device, s.reading));
  const buckets = new Map<string, DbLogDataPoint[]>();
  const discreteCounts = new Map<string, { discrete: number; total: number }>();
  const finalizedMarkerKeys = new Set<string>();

  for (const key of specKeys) {
    buckets.set(key, []);
    discreteCounts.set(key, { discrete: 0, total: 0 });
  }

  const lines = rawText.split(/\r?\n/);

  // Detect whether markers are leading headers vs standard FHEM trailing delimiters:
  // In standard FHEM trailer style, the last non-empty line is a matched `#spec` marker
  // (even when the very first series is empty and starts with `#emptySpec`).
  let firstNonEmpty = '';
  let lastNonEmpty = '';
  for (const line of lines) {
    const t = line.trim();
    if (!t) continue;
    if (!firstNonEmpty) firstNonEmpty = t;
    lastNonEmpty = t;
  }
  const firstIsMarker =
    firstNonEmpty.startsWith('#') &&
    matchMarkerToSpec(firstNonEmpty.slice(1), specs, specKeys) !== null;
  const lastIsMarker =
    lastNonEmpty.startsWith('#') &&
    matchMarkerToSpec(lastNonEmpty.slice(1), specs, specKeys) !== null;
  const isHeaderStyle =
    firstIsMarker &&
    !lastIsMarker &&
    lines.some((line) => {
      const t = line.trim();
      return t.length > 0 && !t.startsWith('#') && DBLOG_TS_REGEX.test(t);
    });

  let activeHeaderKey: string | null = null;
  let pendingPoints: DbLogDataPoint[] = [];
  let pendingDiscrete = 0;
  let positionalIndex = 0;

  const commitPointsToKey = (
    key: string,
    pts: DbLogDataPoint[],
    discCount: number
  ) => {
    const target = buckets.get(key);
    const meta = discreteCounts.get(key);
    if (!target || !meta) return;
    target.push(...pts);
    meta.discrete += discCount;
    meta.total += pts.length;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#')) {
      const markerBody = line.slice(1).trim();
      const matchedKey = matchMarkerToSpec(markerBody, specs, specKeys);

      if (isHeaderStyle) {
        if (matchedKey) {
          activeHeaderKey = matchedKey;
        }
        continue;
      }

      // Standard FHEM `93_DbLog` / `FileLog` trailer marker after each series block
      let targetKey = matchedKey;
      if (!targetKey && positionalIndex < specKeys.length) {
        // Only use positional fallback if marker looks like a device:reading delimiter
        if (markerBody.includes(':')) {
          targetKey = specKeys[positionalIndex];
        }
      }

      if (targetKey) {
        commitPointsToKey(targetKey, pendingPoints, pendingDiscrete);
        finalizedMarkerKeys.add(targetKey);
        pendingPoints = [];
        pendingDiscrete = 0;
        positionalIndex += 1;
      }
      continue;
    }

    // Parse data row: `YYYY-MM-DD_HH:MM:SS <value>` or `YYYY-MM-DD HH:MM:SS <value>`
    const tsMatch = line.match(DBLOG_TS_REGEX);
    if (!tsMatch) continue;
    const timestamp = parseDbLogTimestamp(tsMatch[0]);
    if (timestamp === null) continue;

    const rest = line.slice(tsMatch[0].length).trim();
    if (!rest) continue;
    const parsedVal = parseDbLogValue(rest);
    if (!parsedVal) continue;

    const point: DbLogDataPoint = {
      timestamp,
      value: parsedVal.value,
      rawValue: rest,
    };

    if (isHeaderStyle && activeHeaderKey) {
      commitPointsToKey(activeHeaderKey, [point], parsedVal.isDiscrete ? 1 : 0);
    } else {
      pendingPoints.push(point);
      if (parsedVal.isDiscrete) pendingDiscrete += 1;
    }
  }

  // Flush trailing points when response omitted a final `#spec` line
  if (pendingPoints.length > 0) {
    const fallbackKey =
      specKeys.find((k) => !finalizedMarkerKeys.has(k)) ?? specKeys[0];
    if (fallbackKey) {
      commitPointsToKey(fallbackKey, pendingPoints, pendingDiscrete);
    }
  }

  const results: Record<string, DbLogSeriesResult> = {};
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    const key = specKeys[i];
    const finalized = finalizePoints(buckets.get(key) ?? []);
    const meta = discreteCounts.get(key) ?? { discrete: 0, total: 0 };
    results[key] = {
      key,
      device: spec.device.trim(),
      reading: spec.reading.trim(),
      points: finalized,
      isDiscrete: meta.total > 0 && meta.discrete / meta.total >= 0.5,
      stats: computeSeriesStats(finalized),
    };
  }

  return results;
}

/**
 * Largest-Triangle-Three-Buckets (LTTB) downsampling to keep large PostgreSQL
 * history ranges visually accurate and smooth at 60fps.
 */
export function downsampleLttb(
  points: readonly DbLogDataPoint[],
  threshold: number
): DbLogDataPoint[] {
  const len = points.length;
  if (threshold <= 2 || len <= threshold) {
    return [...points];
  }

  const sampled: DbLogDataPoint[] = [points[0]];
  const bucketSize = (len - 2) / (threshold - 2);
  let a = 0;

  for (let i = 0; i < threshold - 2; i++) {
    const avgRangeStart = Math.floor((i + 1) * bucketSize) + 1;
    const avgRangeEnd = Math.min(len, Math.floor((i + 2) * bucketSize) + 1);
    const avgRangeLen = Math.max(1, avgRangeEnd - avgRangeStart);

    let avgX = 0;
    let avgY = 0;
    for (let j = avgRangeStart; j < avgRangeEnd; j++) {
      avgX += points[j].timestamp;
      avgY += points[j].value;
    }
    avgX /= avgRangeLen;
    avgY /= avgRangeLen;

    const rangeOffs = Math.floor(i * bucketSize) + 1;
    const rangeTo = Math.min(len - 1, Math.floor((i + 1) * bucketSize) + 1);

    const pointAX = points[a].timestamp;
    const pointAY = points[a].value;

    let maxArea = -1;
    let nextA = rangeOffs;

    for (let j = rangeOffs; j < rangeTo; j++) {
      const area =
        Math.abs(
          (pointAX - avgX) * (points[j].value - pointAY) -
            (pointAX - points[j].timestamp) * (avgY - pointAY)
        ) * 0.5;
      if (area > maxArea) {
        maxArea = area;
        nextA = j;
      }
    }

    sampled.push(points[nextA]);
    a = nextA;
  }

  sampled.push(points[len - 1]);
  return sampled;
}

/**
 * Discovers all FHEM `93_DbLog` devices from normalized `jsonlist2` devices.
 */
export function discoverDbLogDevices(
  devices: Record<string, FhemDevice>
): DbLogDeviceInfo[] {
  const found: DbLogDeviceInfo[] = [];
  for (const dev of Object.values(devices)) {
    if (dev.type.trim().toLowerCase() !== 'dblog') continue;

    const state =
      dev.readings.state?.value?.trim() || dev.internalsState.trim() || 'defined';
    const isConnected = /connected|active|opened/i.test(state) && !/disconnected|error/i.test(state);

    const hintSource = [
      dev.readings.DbType?.value,
      dev.readings.dbtype?.value,
      dev.attributes.DbType,
      dev.attributes.comment,
      dev.internalsDef,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    let dbType: string | null = null;
    if (/postgres|pgsql|dbd::pg|\bpg\b/.test(hintSource)) {
      dbType = 'PostgreSQL';
    } else if (/mariadb/.test(hintSource)) {
      dbType = 'MariaDB';
    } else if (/mysql/.test(hintSource)) {
      dbType = 'MySQL';
    } else if (/sqlite/.test(hintSource)) {
      dbType = 'SQLite';
    }

    found.push({
      name: dev.name,
      alias: dev.alias,
      state,
      dbType,
      isConnected,
    });
  }

  return found.sort((a, b) => {
    if (a.isConnected !== b.isConnected) return a.isConnected ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
}

export function resolveActiveDbLogDevice(
  devices: Record<string, FhemDevice>,
  explicitDevice?: string,
  globalDbLogDevice?: string
): string {
  if (explicitDevice && explicitDevice.trim()) {
    return explicitDevice.trim();
  }
  if (globalDbLogDevice && globalDbLogDevice.trim()) {
    return globalDbLogDevice.trim();
  }
  const discovered = discoverDbLogDevices(devices);
  return discovered[0]?.name ?? '';
}

export function inferReadingUnit(
  readingName: string,
  sampleRawValue?: string
): string {
  if (sampleRawValue) {
    const unitMatch = sampleRawValue
      .trim()
      .match(/^[+-]?\d+(?:[.,]\d+)?\s*(°C|°F|%|kWh|Wh|kW|W|lx|lux|hPa|mbar|ppm|ppb|V|mV|A|mA|km\/h|m\/s|mm|dBm|dB|Hz)$/i);
    if (unitMatch) {
      return unitMatch[1] === 'lux' ? 'lx' : unitMatch[1];
    }
  }

  const lower = readingName.trim().toLowerCase();
  if (
    /temp|dewpoint|windchill|feelslike|taupunkt/.test(lower) &&
    !/list|state|mode/.test(lower)
  ) {
    return '°C';
  }
  if (/batterylevel|voltage|volt/.test(lower)) {
    return 'V';
  }
  if (
    /humid|valve|actuator|pct|position|level|batterypercent|batterychargestate|cloud|prob|chance|rain_prob|dim/.test(
      lower
    )
  ) {
    return '%';
  }
  if (/kwh|energy|consumption|total_yield|daily_yield/.test(lower)) {
    return 'kWh';
  }
  if (/power|watt|load|verbrauch|leistung/.test(lower)) {
    return 'W';
  }
  if (/lux|illuminance|brightness|helligkeit/.test(lower)) {
    return 'lx';
  }
  if (/pressure|baro|luftdruck/.test(lower)) {
    return 'hPa';
  }
  if (/co2|voc|ppm/.test(lower)) {
    return 'ppm';
  }
  if (/current|amp/.test(lower)) {
    return 'A';
  }
  if (/wind_?speed|wind\b|gust/.test(lower)) {
    return 'km/h';
  }
  if (/rain|precip|niederschlag/.test(lower)) {
    return 'mm';
  }
  if (/rssi/.test(lower)) {
    return 'dBm';
  }
  return '';
}

export function inferReadingStyle(
  readingName: string,
  sampleRawValue?: string
): PlotSeriesStyle {
  const lower = readingName.trim().toLowerCase();
  if (
    /desired|setpoint|target|valve|actuator|state|contact|motion|presence|window|door|lock|mode|switch|relay/.test(
      lower
    )
  ) {
    return 'step';
  }
  if (sampleRawValue) {
    const parsed = parseDbLogValue(sampleRawValue);
    if (parsed?.isDiscrete) return 'step';
  }
  if (/rain|precip|kwh|energy/.test(lower)) {
    return 'bar';
  }
  return 'area';
}

const SKIP_READING_PATTERN =
  /^(D-|R-|RegL_|PairedTo|IODev|CommandAccepted|commState|cfgState|powerOn|recentStateType|time-request|motorErr|ASC_|fw|firmware|serial|version|linkquality|update_available|last_|timestamp)/i;

export interface PlottableReadingOption {
  reading: string;
  currentValue: string;
  unit: string;
  isDiscrete: boolean;
  priority: number;
}

const READING_PRIORITY_RULES: ReadonlyArray<{ pattern: RegExp; priority: number }> = [
  { pattern: /^(measured-temp|temperature|temp|outsideTemp|outdoorTemp)$/i, priority: 100 },
  { pattern: /^(desired-temp|desiredTemperature|setpoint|target-temp)$/i, priority: 95 },
  { pattern: /^(humidity|relHumidity|hum)$/i, priority: 90 },
  { pattern: /^(power|watt|energy|consumption|total_power)$/i, priority: 88 },
  { pattern: /^(ValvePosition|valveposition|actuator)$/i, priority: 85 },
  { pattern: /^(lux|illuminance|brightness|luminance)$/i, priority: 82 },
  { pattern: /^(co2|voc|pm25|pm10|pressure)$/i, priority: 80 },
  { pattern: /^(position|pct|level)$/i, priority: 75 },
  { pattern: /^(batteryPercent|batteryChargeState|batteryLevel)$/i, priority: 60 },
  { pattern: /^(contact|motion|presence|state)$/i, priority: 40 },
];

export function listPlottableReadingsForDevice(
  device: FhemDevice
): PlottableReadingOption[] {
  const options: PlottableReadingOption[] = [];

  for (const [reading, entry] of Object.entries(device.readings)) {
    if (SKIP_READING_PATTERN.test(reading)) continue;
    const parsed = parseDbLogValue(entry.value);
    if (!parsed) continue;

    let priority = parsed.isDiscrete ? 30 : 55;
    for (const rule of READING_PRIORITY_RULES) {
      if (rule.pattern.test(reading)) {
        priority = rule.priority;
        break;
      }
    }

    options.push({
      reading,
      currentValue: entry.value,
      unit: parsed.isDiscrete ? '' : inferReadingUnit(reading, entry.value),
      isDiscrete: parsed.isDiscrete,
      priority,
    });
  }

  return options.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return a.reading.localeCompare(b.reading, undefined, { sensitivity: 'base' });
  });
}

function makeSeriesLabel(device: FhemDevice, reading: string, multiDevice: boolean): string {
  const prettyReading = reading
    .replace(/^measured-temp$/i, 'Measured')
    .replace(/^desired-temp$/i, 'Target')
    .replace(/^ValvePosition$/i, 'Valve')
    .replace(/^actuator$/i, 'Valve')
    .replace(/^temperature$/i, 'Temp')
    .replace(/^humidity$/i, 'Humidity')
    .replace(/^batteryPercent$/i, 'Battery')
    .replace(/^batteryLevel$/i, 'Battery');
  return multiDevice ? `${device.alias} · ${prettyReading}` : prettyReading;
}

/**
 * Generates smart default series for a device's instant History Plot
 * (e.g. Thermostat -> measured-temp + desired-temp on left °C axis, valve on right % axis).
 */
export function suggestPlotSeriesForDevice(
  device: FhemDevice,
  maxSeries = 3
): PlotSeriesConfig[] {
  const candidates = listPlottableReadingsForDevice(device);
  if (candidates.length === 0) return [];

  const chosen = candidates.slice(0, maxSeries);
  const primaryUnit = chosen[0].unit;

  return chosen.map((opt, idx) => {
    const sameUnitAsPrimary = !opt.unit || !primaryUnit || opt.unit === primaryUnit;
    const yAxis: PlotYAxisSide =
      idx === 0 || sameUnitAsPrimary ? 'left' : 'right';
    const defaultStyle: PlotSeriesStyle = opt.isDiscrete
      ? 'step'
      : idx === 0
        ? inferReadingStyle(opt.reading, opt.currentValue)
        : inferReadingStyle(opt.reading, opt.currentValue) === 'step'
          ? 'step'
          : 'line';

    return {
      id: `${device.name}:${opt.reading}`,
      device: device.name,
      reading: opt.reading,
      label: makeSeriesLabel(device, opt.reading, false),
      color: PLOT_COLOR_PALETTE[idx % PLOT_COLOR_PALETTE.length],
      style: defaultStyle,
      yAxis,
      unit: opt.unit,
    };
  });
}

/**
 * Computes nice human-readable Y-axis min, max, and tick marks using the
 * 1 / 2 / 5 × 10^n step heuristic.
 */
export function computeNiceAxisBounds(
  minVal: number,
  maxVal: number,
  targetTicks = 5,
  options?: { isDiscrete?: boolean; forceZeroMin?: boolean }
): { min: number; max: number; ticks: number[] } {
  if (options?.isDiscrete) {
    return { min: 0, max: 1, ticks: [0, 0.5, 1] };
  }

  let lo = Number.isFinite(minVal) ? minVal : 0;
  let hi = Number.isFinite(maxVal) ? maxVal : 1;

  if (options?.forceZeroMin && lo > 0) {
    lo = 0;
  }

  if (Math.abs(hi - lo) < 1e-9) {
    const pad = Math.abs(lo) > 0.1 ? Math.abs(lo) * 0.1 : 1;
    lo = lo - pad;
    hi = hi + pad;
    if (options?.forceZeroMin && lo < 0 && minVal >= 0) lo = 0;
  }

  const rawRange = hi - lo;
  const roughStep = rawRange / Math.max(2, targetTicks - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const residual = roughStep / mag;

  let niceFraction: number;
  if (residual <= 1.2) niceFraction = 1;
  else if (residual <= 2.4) niceFraction = 2;
  else if (residual <= 5.5) niceFraction = 5;
  else niceFraction = 10;

  const step = niceFraction * mag;
  const niceMin = Math.floor(lo / step) * step;
  const niceMax = Math.ceil(hi / step) * step;

  const ticks: number[] = [];
  const decimals = Math.max(0, -Math.floor(Math.log10(step)) + 1);
  const maxSteps = 12;
  let count = 0;
  for (let v = niceMin; v <= niceMax + step * 0.001 && count < maxSteps; v += step) {
    const rounded = Number(v.toFixed(decimals));
    ticks.push(Object.is(rounded, -0) ? 0 : rounded);
    count += 1;
  }

  return {
    min: ticks[0] ?? niceMin,
    max: ticks[ticks.length - 1] ?? niceMax,
    ticks,
  };
}

export function formatPlotValue(
  value: number | null,
  unit?: string,
  isDiscrete?: boolean,
  rawValue?: string
): string {
  if (value === null || !Number.isFinite(value)) return '—';
  if (isDiscrete) {
    if (rawValue && rawValue.trim()) return rawValue.trim();
    if (value >= 0.75) return 'on / open';
    if (value >= 0.25) return 'mid / tilted';
    return 'off / closed';
  }
  const abs = Math.abs(value);
  const formatted =
    abs >= 1000
      ? value.toFixed(0)
      : abs >= 100
        ? value.toFixed(1)
        : Number.isInteger(value)
          ? String(value)
          : value.toFixed(1);
  return unit ? `${formatted} ${unit}` : formatted;
}

export function formatAxisTimeTick(timestamp: number, spanMs: number): string {
  const d = new Date(timestamp);
  const pad = (n: number) => String(n).padStart(2, '0');
  if (spanMs <= 26 * 60 * 60 * 1000) {
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  if (spanMs <= 8 * 24 * 60 * 60 * 1000) {
    const weekday = d.toLocaleDateString(undefined, { weekday: 'short' });
    return `${weekday} ${pad(d.getHours())}:00`;
  }
  if (spanMs <= 120 * 24 * 60 * 60 * 1000) {
    return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}`;
  }
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${String(d.getFullYear()).slice(-2)}`;
}

export function formatTooltipTimestamp(timestamp: number): string {
  const d = new Date(timestamp);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * Generates deterministic, realistic historical DbLog time-series in Demo Mode
 * anchored to each device's actual live reading values.
 */
export function generateDemoDbLogSeries(
  specs: readonly DbLogQuerySpec[],
  fromMs: number,
  toMs: number,
  devices: Record<string, FhemDevice>
): Record<string, DbLogSeriesResult> {
  const safeFrom = Math.min(fromMs, toMs);
  const safeTo = Math.max(fromMs, toMs);
  const spanMs = Math.max(60_000, safeTo - safeFrom);
  const pointCount = Math.min(180, Math.max(36, Math.round(spanMs / (10 * 60 * 1000))));
  const stepMs = spanMs / Math.max(1, pointCount - 1);

  const results: Record<string, DbLogSeriesResult> = {};

  for (const spec of specs) {
    const key = buildSeriesKey(spec.device, spec.reading);
    const dev = devices[spec.device];
    const currentRaw = dev?.readings[spec.reading]?.value ?? '';
    const parsedCurrent = parseDbLogValue(currentRaw);

    // Deterministic hash seed from device + reading
    let seed = 2166136261;
    for (let i = 0; i < key.length; i++) {
      seed ^= key.charCodeAt(i);
      seed = Math.imul(seed, 16777619);
    }
    const phase = ((seed >>> 0) % 360) * (Math.PI / 180);

    const readingLower = spec.reading.toLowerCase();
    const isDiscrete = parsedCurrent?.isDiscrete ?? false;
    const baseVal = parsedCurrent?.value ?? (/temp/.test(readingLower) ? 21 : 50);

    const points: DbLogDataPoint[] = [];

    for (let i = 0; i < pointCount; i++) {
      const ts = Math.round(safeFrom + i * stepMs);
      const frac = i / Math.max(1, pointCount - 1);
      const d = new Date(ts);
      const hourOfDay = d.getHours() + d.getMinutes() / 60;
      const diurnal = Math.sin(((hourOfDay - 9) / 24) * Math.PI * 2);
      const wave2 = Math.cos(frac * Math.PI * 5 + phase);
      const noise = Math.sin(i * 1.7 + phase) * 0.35 + Math.cos(i * 0.63 + phase) * 0.2;

      let val: number;
      let raw: string | undefined;

      if (isDiscrete) {
        const active =
          Math.sin(hourOfDay * 0.45 + phase) + Math.cos(frac * 9 + phase) * 0.5 > 0.25;
        const isLast = i === pointCount - 1;
        val = isLast ? baseVal : active ? 1 : 0;
        if (isLast && currentRaw) {
          raw = currentRaw;
        } else if (/contact|window|door|fenster|tuer/.test(readingLower + spec.device.toLowerCase())) {
          raw = val >= 0.5 ? 'open' : 'closed';
        } else {
          raw = val >= 0.5 ? 'on' : 'off';
        }
      } else if (/desired|setpoint|target/.test(readingLower)) {
        // Night setback vs daytime comfort setpoint steps
        const isNight = hourOfDay < 6.5 || hourOfDay >= 22.5;
        val =
          i === pointCount - 1
            ? baseVal
            : Number((isNight ? Math.max(16, baseVal - 2.5) : baseVal).toFixed(1));
      } else if (/valve|actuator/.test(readingLower)) {
        const heatingWave = Math.max(
          0,
          Math.min(100, baseVal + (-diurnal * 22 + wave2 * 14 + noise * 8))
        );
        val = i === pointCount - 1 ? baseVal : Math.round(heatingWave / 5) * 5;
      } else if (/temp/.test(readingLower)) {
        const amp = /out|aussen|wetter|weather|garten/.test(
          `${spec.device} ${spec.reading}`.toLowerCase()
        )
          ? 3.8
          : 1.1;
        val = Number((baseVal + diurnal * amp + noise * 0.35).toFixed(1));
        if (i === pointCount - 1) val = baseVal;
      } else if (/humid/.test(readingLower)) {
        val = Number(
          Math.max(20, Math.min(98, baseVal - diurnal * 5.5 + wave2 * 2.8 + noise * 1.5)).toFixed(1)
        );
        if (i === pointCount - 1) val = baseVal;
      } else if (/lux|illuminance|brightness/.test(readingLower)) {
        const daylight = Math.max(0, Math.sin(((hourOfDay - 6.5) / 12) * Math.PI));
        val = Math.round(
          i === pointCount - 1 ? baseVal : daylight * Math.max(400, baseVal * 1.4) + Math.abs(noise) * 35
        );
      } else if (/power|watt|load/.test(readingLower)) {
        const peak = hourOfDay >= 17 && hourOfDay <= 21 ? 1.35 : hourOfDay < 6 ? 0.55 : 1;
        val = Number(
          Math.max(0, (i === pointCount - 1 ? baseVal : baseVal * peak + wave2 * (baseVal * 0.22 + 18))).toFixed(1)
        );
      } else if (/battery/.test(readingLower)) {
        const drift = (1 - frac) * (baseVal > 10 ? 3.5 : 0.08);
        val = Number((baseVal + drift).toFixed(baseVal > 10 ? 0 : 2));
      } else {
        const spread = Math.max(1, Math.abs(baseVal) * 0.12);
        val = Number((baseVal + diurnal * spread + noise * (spread * 0.3)).toFixed(2));
        if (i === pointCount - 1) val = baseVal;
      }

      points.push({ timestamp: ts, value: val, rawValue: raw });
    }

    results[key] = {
      key,
      device: spec.device.trim(),
      reading: spec.reading.trim(),
      points,
      isDiscrete,
      stats: computeSeriesStats(points),
    };
  }

  return results;
}

// Short in-memory response cache to protect FHEM's single-threaded event loop & PostgreSQL
interface CachedDbLogEntry {
  expiresAt: number;
  data: Record<string, DbLogSeriesResult>;
}

const DBLOG_CACHE_TTL_MS = 20_000;
const DBLOG_CACHE_MAX_ENTRIES = 60;
const dbLogCache = new Map<string, CachedDbLogEntry>();

export function clearDbLogQueryCache(): void {
  dbLogCache.clear();
}

export interface QueryDbLogOptions {
  baseUrl: string;
  dbLogDevice: string;
  fromMs: number;
  toMs: number;
  specs: readonly DbLogQuerySpec[];
  mode: 'live' | 'demo';
  devices?: Record<string, FhemDevice>;
  bearerToken?: string;
  forceRefresh?: boolean;
  signal?: AbortSignal;
}

export async function queryDbLogSeries({
  baseUrl,
  dbLogDevice,
  fromMs,
  toMs,
  specs,
  mode,
  devices = {},
  bearerToken,
  forceRefresh = false,
  signal,
}: QueryDbLogOptions): Promise<Record<string, DbLogSeriesResult>> {
  if (specs.length === 0) return {};

  if (mode === 'demo') {
    return generateDemoDbLogSeries(specs, fromMs, toMs, devices);
  }

  // Round cache key timestamps to 15s buckets to coalesce rapid identical queries
  const bucketFrom = Math.floor(fromMs / 15_000) * 15_000;
  const bucketTo = Math.floor(toMs / 15_000) * 15_000;
  const specSig = specs
    .map((s) => buildSeriesKey(s.device, s.reading))
    .sort()
    .join(',');
  const cacheKey = `${baseUrl}|${dbLogDevice}|${bucketFrom}|${bucketTo}|${specSig}`;

  if (!forceRefresh) {
    const cached = dbLogCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }
  }

  const cmd = buildDbLogGetCommand(dbLogDevice, fromMs, toMs, specs);
  const rawText = await fetchFhemCommandText({
    baseUrl,
    cmd,
    bearerToken,
    signal,
  });

  const parsed = parseDbLogTextResponse(rawText, specs);

  if (dbLogCache.size >= DBLOG_CACHE_MAX_ENTRIES) {
    const oldestKey = dbLogCache.keys().next().value;
    if (oldestKey) dbLogCache.delete(oldestKey);
  }
  dbLogCache.set(cacheKey, {
    expiresAt: Date.now() + DBLOG_CACHE_TTL_MS,
    data: parsed,
  });

  return parsed;
}

/**
 * Exports plotted series into a clean UTF-8 CSV table sorted by timestamp.
 */
export function buildPlotCsv(
  seriesConfigs: readonly PlotSeriesConfig[],
  resultsByKey: Record<string, DbLogSeriesResult>
): string {
  const keys = seriesConfigs.map((s) => buildSeriesKey(s.device, s.reading));
  const rowMap = new Map<number, Map<string, number>>();

  for (const key of keys) {
    const res = resultsByKey[key];
    if (!res) continue;
    for (const pt of res.points) {
      let row = rowMap.get(pt.timestamp);
      if (!row) {
        row = new Map<string, number>();
        rowMap.set(pt.timestamp, row);
      }
      row.set(key, pt.value);
    }
  }

  const escapeCsv = (val: string) =>
    /[",\r\n]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val;

  const header = [
    'timestamp',
    ...seriesConfigs.map((s) =>
      escapeCsv(
        s.label
          ? `${s.label} (${s.device}:${s.reading})${s.unit ? ` [${s.unit}]` : ''}`
          : `${s.device}:${s.reading}${s.unit ? ` [${s.unit}]` : ''}`
      )
    ),
  ].join(',');

  const sortedTimestamps = Array.from(rowMap.keys()).sort((a, b) => a - b);
  const lines = [header];

  for (const ts of sortedTimestamps) {
    const row = rowMap.get(ts)!;
    const cols = [
      formatDbLogTimestamp(ts).replace('_', ' '),
      ...keys.map((k) => {
        const v = row.get(k);
        return v !== undefined ? String(v) : '';
      }),
    ];
    lines.push(cols.join(','));
  }

  return `${lines.join('\n')}\n`;
}
