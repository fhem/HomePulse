import type {
  FhemDevice,
  FhemReading,
  ParsedSetCommand,
} from '../../types/fhem';

export type EnergyWidgetMode = 'minol' | 'doif_counter' | 'meter';

export type EnergyMedium =
  | 'electricity'
  | 'solar'
  | 'heating'
  | 'hot_water'
  | 'cold_water'
  | 'gas'
  | 'other';

export interface MinolDashboardCard {
  key: 'heizung' | 'warmwasser' | 'kaltwasser';
  keyFigure: string;
  label: string;
  medium: EnergyMedium;
  unit: string;
  prevPeriodLabel: string;
  currPeriodLabel: string;
  prevValue: number;
  currValue: number;
  deltaPercent: number | null;
  prevShareNePercent: number;
  prevShareLgPercent: number;
  prevShareNeValue: number;
  prevShareLgValue: number;
  currShareNePercent: number;
  currShareLgPercent: number;
  currShareNeValue: number;
  currShareLgValue: number;
  prevPerM2: number;
  currPerM2: number;
  prevRefPerM2: number;
  currRefPerM2: number;
  refLabel: string;
  estimatedAreaM2: number | null;
}

export interface MinolMonthlyPoint {
  categoryInt: string;
  label: string; // e.g. "12.2025"
  value: number;
  refValue: number | null;
  meterCount: number;
}

export interface MinolRoomSeries {
  room: string;
  color: string;
  total: number;
  values: Array<{ categoryInt: string; label: string; value: number }>;
}

export interface MinolMeterRow {
  room: string;
  deviceNo: string;
  reading: number;
  initialReading: number;
  consumption: number;
  factor: number;
  evaluatedConsumption: number;
  unit: string;
}

export interface MinolMediumSection {
  key: 'heizung' | 'warmwasser' | 'kaltwasser';
  label: string;
  medium: EnergyMedium;
  unit: string;
  refLabel: string;
  monthly: MinolMonthlyPoint[];
  total12m: number;
  refTotal12m: number;
  rooms: MinolRoomSeries[];
  meters: MinolMeterRow[];
  metersTotal: number;
}

export interface MinolEnergyData {
  periodHeader: string;
  timelineLabel: string;
  userNum: string | null;
  estimatedAreaM2: number | null;
  dashboardCards: MinolDashboardCard[];
  sections: Record<'heizung' | 'warmwasser' | 'kaltwasser', MinolMediumSection>;
  availableSections: Array<'heizung' | 'warmwasser' | 'kaltwasser'>;
}

export interface EnergyCounterPeriod {
  key: 'hour' | 'day' | 'month' | 'year';
  label: string;
  prevLabel: string;
  current: number | null;
  previous: number | null;
  deltaPercent: number | null;
  cost: number | null;
}

export interface EnergyCounterEntry {
  id: string;
  sourceDevice: string;
  sourceReading: string;
  label: string;
  medium: EnergyMedium;
  unit: string;
  counterValue: number | null;
  livePowerW: number | null;
  periods: EnergyCounterPeriod[];
}

export interface EnergyMeta {
  mode: EnergyWidgetMode;
  minol: MinolEnergyData | null;
  counters: EnergyCounterEntry[];
  supportsRefresh: boolean;
  refreshCommand: string | null;
}

const ENERGY_FHEM_TYPES = new Set([
  'electricitycalculator',
  'gascalculator',
  'watercalculator',
  'obis',
  'smlusb',
  'vzlogger',
  'emonitor',
  'smartmeter',
  'energy',
]);

const ENERGY_GENERIC_TYPES = new Set([
  'energy',
  'meter',
  'power_meter',
  'electricity_meter',
  'gas_meter',
  'water_meter',
  'heat_meter',
]);

const DOIF_PERIOD_SUFFIX_RE =
  /^(.+)\.(counter|hour|last_hour|day|last_day|month|last_month|year|last_year|day_counter|month_counter|year_counter)$/i;

const CALC_PERIOD_RE =
  /^(.+?)_(Energy|Power|Gas|Water)(Day|DayLast|Month|MonthLast|Year|YearLast|Meter|Current|CostDay|CostMonth|CostYear)$/i;

const STAT_PERIOD_RE =
  /^stat([A-Za-z0-9_]+?)(Hour|HourLast|Day|DayLast|Month|MonthLast|Year|YearLast)$/i;

const ROOM_PALETTE = [
  '#f97316', // Bad - Orange
  '#eab308', // Büro - Gold
  '#2dd4bf', // Kinderzimmer - Teal
  '#38bdf8', // Küche - Sky
  '#a78bfa', // Schlafzimmer - Violet
  '#94a3b8', // Wohnzimmer - Slate/Silver
  '#f43f5e', // Extra 1 - Rose
  '#34d399', // Extra 2 - Emerald
];

function parseNum(raw?: string | null): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const cleaned = trimmed.replace(',', '.');
  const m = cleaned.match(/-?\d+(?:\.\d+)?/);
  if (!m) return null;
  const num = Number(m[0]);
  return Number.isFinite(num) ? num : null;
}

function parsePercent(raw?: string | null): number | null {
  if (!raw) return null;
  const m = raw.trim().match(/-?\d+(?:[.,]\d+)?/);
  if (!m) return null;
  const n = Number(m[0].replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

export function calcDeltaPercent(
  curr: number | null,
  prev: number | null
): number | null {
  if (curr === null || prev === null) return null;
  if (Math.abs(prev) < 1e-6) return null;
  return ((curr - prev) / Math.abs(prev)) * 100;
}

/**
 * Fast reading-key check used both by `normalizer.ts` (to unhide DOIF counter
 * devices) and by `isEnergyDevice`.
 */
export function isEnergyReadingsSignature(readingKeys: readonly string[]): boolean {
  let hasMinol = false;
  let doifPeriodHits = 0;
  let calcPeriodHits = 0;

  for (const key of readingKeys) {
    if (
      key.startsWith('data.dashboard.dashboard.') ||
      key.startsWith('data.heizung.chart.') ||
      key.startsWith('data.warmwasser.chart.') ||
      key.startsWith('data.kaltwasser.chart.')
    ) {
      hasMinol = true;
      break;
    }
    if (DOIF_PERIOD_SUFFIX_RE.test(key)) {
      const lower = key.toLowerCase();
      if (
        lower.endsWith('.day') ||
        lower.endsWith('.last_day') ||
        lower.endsWith('.month') ||
        lower.endsWith('.last_month') ||
        lower.endsWith('.year') ||
        lower.endsWith('.last_year')
      ) {
        doifPeriodHits += 1;
      }
    } else if (CALC_PERIOD_RE.test(key)) {
      calcPeriodHits += 1;
    }
  }

  return hasMinol || doifPeriodHits >= 2 || calcPeriodHits >= 2;
}

export function isMinolDevice(readings: Record<string, FhemReading>): boolean {
  for (const key of Object.keys(readings)) {
    if (
      key.startsWith('data.dashboard.dashboard.') ||
      key.startsWith('data.heizung.chart.') ||
      key.startsWith('data.warmwasser.chart.') ||
      key.startsWith('data.kaltwasser.chart.')
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Detects whether an FHEM device should auto-map to the `energy` widget:
 * - Minol eMonitoring (`JsonMod` with `data.dashboard.dashboard.*` / `data.heizung.*`)
 * - FHEM Wiki DOIF counter statistics (`di_counter` / `di_counter_new`: `<dev>.<reading>.day`, `.last_day`, `.month`, `.last_month`, `.year`, `.last_year`)
 * - `ElectricityCalculator`, `GasCalculator`, `WaterCalculator`, `OBIS`, `SMLUSB`, `VzLogger`, `EMONITOR`
 * - Devices with explicit `genericDeviceType` = `energy` / `meter` / `power_meter`
 */
export function isEnergyDevice(
  _possibleSets: Record<string, ParsedSetCommand>,
  readings: Record<string, FhemReading>,
  attributes: Record<string, string>,
  fhemType = ''
): boolean {
  const genericType = (attributes.genericDeviceType || '').trim().toLowerCase();
  if (ENERGY_GENERIC_TYPES.has(genericType)) {
    return true;
  }

  const normalizedType = fhemType.trim().toLowerCase();
  if (ENERGY_FHEM_TYPES.has(normalizedType)) {
    return true;
  }

  const keys = Object.keys(readings);
  if (isMinolDevice(readings)) {
    return true;
  }

  if (isEnergyReadingsSignature(keys)) {
    return true;
  }

  // Only match stat*Day/Month/Year on non-actuator meter devices (avoid stealing smart plugs/lamps)
  if (
    !['huedevice', 'shelly', 'tasmota', 'cul_hm', 'hmccudev'].includes(
      normalizedType
    )
  ) {
    let statHits = 0;
    for (const k of keys) {
      if (STAT_PERIOD_RE.test(k) && /(energy|power|strom|gas|water|wasser|heat|pv|solar|kwh|total)/i.test(k)) {
        statHits += 1;
      }
    }
    if (statHits >= 2) return true;
  }

  return false;
}

function inferMediumAndUnit(
  haystack: string,
  explicitUnit?: string | null
): { medium: EnergyMedium; unit: string } {
  const h = haystack.toLowerCase();
  const rawUnit = (explicitUnit || '').trim();

  if (/(solar|pv|photovolta|ertrag|yield|feed.?in|einspeis|total_out|export)/.test(h)) {
    return { medium: 'solar', unit: rawUnit || 'kWh' };
  }
  if (/(kaltwasser|cold.?water)/.test(h)) {
    return { medium: 'cold_water', unit: rawUnit || 'm³' };
  }
  if (/(warmwasser|hot.?water|ww\b)/.test(h)) {
    return { medium: 'hot_water', unit: rawUnit || 'kWh' };
  }
  if (/(wasser|water|trinkwasser)/.test(h)) {
    return { medium: 'cold_water', unit: rawUnit || 'm³' };
  }
  if (/(heizung|heating|heat|waerme|wärme|fernwaerme|fernwärme)/.test(h)) {
    return { medium: 'heating', unit: rawUnit || 'kWh' };
  }
  if (/(gas)/.test(h)) {
    return { medium: 'gas', unit: rawUnit || 'm³' };
  }
  if (
    /(strom|power|electric|energy|kwh|watt|grid|bezug|netz|total_in|verbrauch|zaehler|zähler|shelly|sml|obis)/.test(
      h
    )
  ) {
    return { medium: 'electricity', unit: rawUnit || 'kWh' };
  }
  return { medium: 'other', unit: rawUnit || 'kWh' };
}

function formatCounterLabel(sourceDevice: string, sourceReading: string): string {
  const cleanDev = sourceDevice
    .replace(/^(MQTT2_|HM_|Shelly_|Tasmota_|ESPEasy_|di_|Zaehler_|Zähler_)/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  const cleanRead = sourceReading
    .replace(/^(stat|Energy|total_)/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();

  if (!cleanDev) return cleanRead || sourceReading;
  if (
    !cleanRead ||
    cleanRead.toLowerCase() === 'energy' ||
    cleanRead.toLowerCase() === 'total' ||
    cleanDev.toLowerCase().includes(cleanRead.toLowerCase())
  ) {
    return cleanDev;
  }
  return `${cleanDev} (${cleanRead})`;
}

function formatTimelineYm(ym?: string | null): string {
  if (!ym) return '';
  const m = ym.trim().match(/^(\d{4})(\d{2})$/);
  if (!m) return ym.trim();
  return `${m[2]}.${m[1]}`;
}

function normalizeMinolUnit(
  key: 'heizung' | 'warmwasser' | 'kaltwasser',
  rawUnit?: string | null
): string {
  // Minol dashboard JSON sometimes reports "kWh" for KALTWASSER even though the table & charts are in m³!
  if (key === 'kaltwasser') {
    return 'm³';
  }
  const u = (rawUnit || '').trim().toUpperCase();
  if (u === 'M3' || u === 'M³') return 'm³';
  if (u === 'KWH') return 'kWh';
  return rawUnit?.trim() || 'kWh';
}

function parseIndexedRecords(
  readings: Record<string, FhemReading>,
  prefix: string
): Array<Record<string, string>> {
  const map = new Map<number, Record<string, string>>();
  for (const [k, entry] of Object.entries(readings)) {
    if (!k.startsWith(prefix)) continue;
    const rest = k.slice(prefix.length);
    const dot = rest.indexOf('.');
    if (dot === -1) continue;
    const idx = Number.parseInt(rest.slice(0, dot), 10);
    if (!Number.isFinite(idx)) continue;
    const field = rest.slice(dot + 1);
    const rec = map.get(idx) ?? {};
    rec[field] = entry.value;
    map.set(idx, rec);
  }
  return Array.from(map.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, rec]) => rec);
}

function parseMinolSection(
  readings: Record<string, FhemReading>,
  key: 'heizung' | 'warmwasser' | 'kaltwasser',
  label: string,
  medium: EnergyMedium,
  refLabel: string
): MinolMediumSection {
  const chartRows = parseIndexedRecords(readings, `data.${key}.chart.`);
  const tableRows = parseIndexedRecords(readings, `data.${key}.table.`);
  const roomRows = parseIndexedRecords(readings, `data.${key}_je_raum.chart.`);

  const tableUnitRaw = tableRows[0]?.unit;
  const unit = normalizeMinolUnit(key, tableUnitRaw);

  // Group monthly chart values + REF benchmark by categoryInt (YYYYMM)
  const monthMap = new Map<
    string,
    { label: string; value: number; refValue: number | null; meterCount: number }
  >();
  for (const row of chartRows) {
    const catInt = (row.categoryInt || '').trim();
    const catLabel = (row.category || catInt).trim();
    if (!catInt) continue;
    const entry = monthMap.get(catInt) ?? {
      label: catLabel,
      value: 0,
      refValue: null,
      meterCount: 0,
    };
    const val = parseNum(row.value) ?? 0;
    const kf = (row.keyFigure || '').trim().toUpperCase();
    if (kf === 'REF') {
      entry.refValue = val;
    } else {
      entry.value = val;
      const anz = parseNum(row.anzValues);
      if (anz !== null) entry.meterCount = Math.round(anz);
    }
    monthMap.set(catInt, entry);
  }

  const monthly: MinolMonthlyPoint[] = Array.from(monthMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([categoryInt, item]) => ({
      categoryInt,
      label: item.label,
      value: item.value,
      refValue: item.refValue,
      meterCount: item.meterCount,
    }));

  const total12m = monthly.reduce((sum, p) => sum + p.value, 0);
  const refTotal12m = monthly.reduce((sum, p) => sum + (p.refValue ?? 0), 0);

  // Per-room multi-series breakdown (`*_je_raum.chart.*`)
  const roomMap = new Map<
    string,
    Map<string, { label: string; value: number }>
  >();
  for (const row of roomRows) {
    const room = (row.keyFigure || '').trim();
    const catInt = (row.categoryInt || '').trim();
    const catLabel = (row.category || catInt).trim();
    if (!room || !catInt) continue;
    const val = parseNum(row.value) ?? 0;
    const perMonth = roomMap.get(room) ?? new Map();
    perMonth.set(catInt, { label: catLabel, value: val });
    roomMap.set(room, perMonth);
  }

  const roomNames = Array.from(roomMap.keys()).sort((a, b) =>
    a.localeCompare(b, 'de', { sensitivity: 'base' })
  );
  const rooms: MinolRoomSeries[] = roomNames.map((room, idx) => {
    const perMonth = roomMap.get(room)!;
    const values = Array.from(perMonth.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([categoryInt, item]) => ({
        categoryInt,
        label: item.label,
        value: item.value,
      }));
    const total = values.reduce((sum, v) => sum + v.value, 0);
    return {
      room,
      color: ROOM_PALETTE[idx % ROOM_PALETTE.length],
      total,
      values,
    };
  });

  // Meter table (`data.<key>.table.*`)
  const meters: MinolMeterRow[] = tableRows.map((row) => ({
    room: (row.raum || '').trim() || '—',
    deviceNo: (row.gerNr || row.description || '').trim() || '—',
    reading: parseNum(row.ablesung) ?? 0,
    initialReading: parseNum(row.anfangsstand) ?? 0,
    consumption: parseNum(row.consumption) ?? 0,
    factor: parseNum(row.bewertung) ?? 1,
    evaluatedConsumption:
      parseNum(row.consumptionBew) ?? parseNum(row.consumption) ?? 0,
    unit: normalizeMinolUnit(key, row.unit),
  }));
  const metersTotal = meters.reduce((sum, m) => sum + m.evaluatedConsumption, 0);

  return {
    key,
    label,
    medium,
    unit,
    refLabel,
    monthly,
    total12m,
    refTotal12m,
    rooms,
    meters,
    metersTotal,
  };
}

function parseMinolData(readings: Record<string, FhemReading>): MinolEnergyData {
  const periodHeader = (
    readings['data.dashboard.dashboardHeader']?.value || ''
  ).trim();
  const startYm = formatTimelineYm(readings['meta.timelineStart']?.value);
  const endYm = formatTimelineYm(readings['meta.timelineEnd']?.value);
  const timelineLabel =
    startYm && endYm ? `${startYm} – ${endYm}` : periodHeader;
  const userNum = readings['meta.userNum']?.value?.trim() || null;

  const keyMetaMap: Record<
    string,
    {
      key: 'heizung' | 'warmwasser' | 'kaltwasser';
      label: string;
      medium: EnergyMedium;
      refLabel: string;
    }
  > = {
    HEIZUNG: {
      key: 'heizung',
      label: 'Heizung',
      medium: 'heating',
      refLabel: 'Normierter Durchschnittsnutzer',
    },
    WARMWASSER: {
      key: 'warmwasser',
      label: 'Warmwasser',
      medium: 'hot_water',
      refLabel: 'Normierter Durchschnittsnutzer',
    },
    KALTWASSER: {
      key: 'kaltwasser',
      label: 'Kaltwasser',
      medium: 'cold_water',
      refLabel: 'Ø-Verbrauch Liegenschaft nach m²',
    },
  };

  // Discover dashboard block indices (0, 1, 2, ...)
  const dashIndices = new Set<number>();
  for (const k of Object.keys(readings)) {
    const m = k.match(/^data\.dashboard\.dashboard\.(\d+)\./);
    if (m) dashIndices.add(Number.parseInt(m[1], 10));
  }

  const dashboardCards: MinolDashboardCard[] = [];
  let estimatedAreaM2: number | null = null;

  for (const idx of Array.from(dashIndices).sort((a, b) => a - b)) {
    const p = `data.dashboard.dashboard.${idx}.`;
    const kf = (readings[`${p}keyFigure`]?.value || '').trim().toUpperCase();
    const mapped = keyMetaMap[kf];
    if (!mapped) continue;

    const unit = normalizeMinolUnit(mapped.key, readings[`${p}unitText`]?.value);
    const d1 = parseIndexedRecords(readings, `${p}data1.`);
    const d21 = parseIndexedRecords(readings, `${p}data2_1.`);
    const d22 = parseIndexedRecords(readings, `${p}data2_2.`);
    const d3 = parseIndexedRecords(readings, `${p}data3.`);

    const prevRow =
      d1.find((r) => r.categoryInt === '1PREV') ?? d1[0];
    const currRow =
      d1.find((r) => r.categoryInt === 'CURR') ?? d1[1];
    const prevValue = parseNum(prevRow?.value) ?? 0;
    const currValue = parseNum(currRow?.value) ?? 0;

    const nePrev = d21.find((r) => r.categoryInt === 'NE') ?? d21[0];
    const lgPrev = d21.find((r) => r.categoryInt === 'LG') ?? d21[1];
    const neCurr = d22.find((r) => r.categoryInt === 'NE') ?? d22[0];
    const lgCurr = d22.find((r) => r.categoryInt === 'LG') ?? d22[1];

    const prevM2Row = d3.find(
      (r) => r.categoryInt === '1PREV' && r.keyFigure?.toUpperCase() !== 'REF'
    );
    const currM2Row = d3.find(
      (r) => r.categoryInt === 'CURR' && r.keyFigure?.toUpperCase() !== 'REF'
    );
    const prevRefRow = d3.find(
      (r) => r.categoryInt === '1PREV' && r.keyFigure?.toUpperCase() === 'REF'
    );
    const currRefRow = d3.find(
      (r) => r.categoryInt === 'CURR' && r.keyFigure?.toUpperCase() === 'REF'
    );

    const prevPerM2 = parseNum(prevM2Row?.value) ?? 0;
    const currPerM2 = parseNum(currM2Row?.value) ?? 0;
    const prevRefPerM2 = parseNum(prevRefRow?.value) ?? 0;
    const currRefPerM2 = parseNum(currRefRow?.value) ?? 0;

    const area =
      currPerM2 > 0.01 && currValue > 0
        ? Math.round((currValue / currPerM2) * 10) / 10
        : null;
    if (estimatedAreaM2 === null && area !== null) {
      estimatedAreaM2 = area;
    }

    const prevNePct = parsePercent(nePrev?.label) ?? 0;
    const currNePct = parsePercent(neCurr?.label) ?? 0;

    dashboardCards.push({
      key: mapped.key,
      keyFigure: kf,
      label: mapped.label,
      medium: mapped.medium,
      unit,
      prevPeriodLabel: prevRow?.category?.trim() || 'Prev',
      currPeriodLabel: currRow?.category?.trim() || 'Curr',
      prevValue,
      currValue,
      deltaPercent: calcDeltaPercent(currValue, prevValue),
      prevShareNePercent: prevNePct,
      prevShareLgPercent: parsePercent(lgPrev?.label) ?? Math.max(0, 100 - prevNePct),
      prevShareNeValue: parseNum(nePrev?.value) ?? prevValue,
      prevShareLgValue: parseNum(lgPrev?.value) ?? 0,
      currShareNePercent: currNePct,
      currShareLgPercent: parsePercent(lgCurr?.label) ?? Math.max(0, 100 - currNePct),
      currShareNeValue: parseNum(neCurr?.value) ?? currValue,
      currShareLgValue: parseNum(lgCurr?.value) ?? 0,
      prevPerM2,
      currPerM2,
      prevRefPerM2,
      currRefPerM2,
      refLabel: mapped.refLabel,
      estimatedAreaM2: area,
    });
  }

  const heizung = parseMinolSection(
    readings,
    'heizung',
    'Heizung',
    'heating',
    'Normierter Durchschnittsnutzer'
  );
  const warmwasser = parseMinolSection(
    readings,
    'warmwasser',
    'Warmwasser',
    'hot_water',
    'Normierter Durchschnittsnutzer'
  );
  const kaltwasser = parseMinolSection(
    readings,
    'kaltwasser',
    'Kaltwasser',
    'cold_water',
    'Ø-Verbrauch Liegenschaft nach m²'
  );

  const sections = { heizung, warmwasser, kaltwasser };
  const availableSections = (
    ['heizung', 'warmwasser', 'kaltwasser'] as const
  ).filter(
    (k) => sections[k].monthly.length > 0 || sections[k].meters.length > 0
  );

  return {
    periodHeader,
    timelineLabel,
    userNum,
    estimatedAreaM2,
    dashboardCards,
    sections,
    availableSections,
  };
}

/**
 * Parses FHEM Wiki DOIF counter statistics (`di_counter` / `di_counter_new`):
 * `<device>.<reading>.counter`, `.day`, `.last_day`, `.month`, `.last_month`,
 * `.year`, `.last_year`, `.hour`, `.last_hour`
 * plus `ElectricityCalculator` / `GasCalculator` / `WaterCalculator` and
 * `statistics` module period readings.
 */
function parseEnergyCounters(device: FhemDevice): EnergyCounterEntry[] {
  const r = device.readings;

  interface Bucket {
    sourceDevice: string;
    sourceReading: string;
    counter: number | null;
    livePowerW: number | null;
    hour: number | null;
    lastHour: number | null;
    day: number | null;
    lastDay: number | null;
    month: number | null;
    lastMonth: number | null;
    year: number | null;
    lastYear: number | null;
    costDay: number | null;
    costMonth: number | null;
    costYear: number | null;
    unitHint: string | null;
  }

  const buckets = new Map<string, Bucket>();
  const getBucket = (
    id: string,
    sourceDevice: string,
    sourceReading: string
  ): Bucket => {
    let b = buckets.get(id);
    if (!b) {
      b = {
        sourceDevice,
        sourceReading,
        counter: null,
        livePowerW: null,
        hour: null,
        lastHour: null,
        day: null,
        lastDay: null,
        month: null,
        lastMonth: null,
        year: null,
        lastYear: null,
        costDay: null,
        costMonth: null,
        costYear: null,
        unitHint: null,
      };
      buckets.set(id, b);
    }
    return b;
  };

  // 1. FHEM Wiki DOIF dot-notation: `<device>.<reading>.<metric>`
  for (const [key, entry] of Object.entries(r)) {
    const m = key.match(DOIF_PERIOD_SUFFIX_RE);
    if (!m) continue;
    const base = m[1];
    const metric = m[2].toLowerCase();
    // Midnight / start-of-period reference snapshots are internal DOIF state; skip them
    if (
      metric === 'day_counter' ||
      metric === 'month_counter' ||
      metric === 'year_counter'
    ) {
      continue;
    }
    const val = parseNum(entry.value);
    if (val === null) continue;

    const lastDot = base.lastIndexOf('.');
    const sourceDevice = lastDot > 0 ? base.slice(0, lastDot) : device.name;
    const sourceReading = lastDot > 0 ? base.slice(lastDot + 1) : base;
    const b = getBucket(`doif:${base}`, sourceDevice, sourceReading);

    if (metric === 'counter') b.counter = val;
    else if (metric === 'hour') b.hour = val;
    else if (metric === 'last_hour') b.lastHour = val;
    else if (metric === 'day') b.day = val;
    else if (metric === 'last_day') b.lastDay = val;
    else if (metric === 'month') b.month = val;
    else if (metric === 'last_month') b.lastMonth = val;
    else if (metric === 'year') b.year = val;
    else if (metric === 'last_year') b.lastYear = val;
  }

  // 2. ElectricityCalculator / GasCalculator / WaterCalculator (`<prefix>_EnergyDay`, etc.)
  for (const [key, entry] of Object.entries(r)) {
    const m = key.match(CALC_PERIOD_RE);
    if (!m) continue;
    const base = m[1];
    const kindWord = m[2].toLowerCase();
    const suffix = m[3].toLowerCase();
    const val = parseNum(entry.value);
    if (val === null) continue;

    const b = getBucket(`calc:${base}`, base, kindWord);
    if (kindWord === 'gas') b.unitHint = 'm³';
    else if (kindWord === 'water') b.unitHint = 'm³';
    else if (kindWord === 'energy') b.unitHint = 'kWh';

    if (kindWord === 'power' && suffix === 'current') b.livePowerW = val;
    else if (suffix === 'meter') b.counter = val;
    else if (suffix === 'day') b.day = val;
    else if (suffix === 'daylast') b.lastDay = val;
    else if (suffix === 'month') b.month = val;
    else if (suffix === 'monthlast') b.lastMonth = val;
    else if (suffix === 'year') b.year = val;
    else if (suffix === 'yearlast') b.lastYear = val;
    else if (suffix === 'costday') b.costDay = val;
    else if (suffix === 'costmonth') b.costMonth = val;
    else if (suffix === 'costyear') b.costYear = val;
  }

  // 3. FHEM `statistics` module (`statEnergyDay`, `statEnergyDayLast`, etc.)
  if (buckets.size === 0) {
    for (const [key, entry] of Object.entries(r)) {
      const m = key.match(STAT_PERIOD_RE);
      if (!m) continue;
      const readingBase = m[1];
      const suffix = m[2].toLowerCase();
      const val = parseNum(entry.value);
      if (val === null) continue;
      const b = getBucket(`stat:${readingBase}`, device.name, readingBase);
      if (suffix === 'hour') b.hour = val;
      else if (suffix === 'hourlast') b.lastHour = val;
      else if (suffix === 'day') b.day = val;
      else if (suffix === 'daylast') b.lastDay = val;
      else if (suffix === 'month') b.month = val;
      else if (suffix === 'monthlast') b.lastMonth = val;
      else if (suffix === 'year') b.year = val;
      else if (suffix === 'yearlast') b.lastYear = val;
    }
  }

  // 4. Single smart-meter fallback (OBIS / SML / generic energy meter)
  if (buckets.size === 0) {
    const total =
      parseNum(
        r.total_in?.value ??
          r.energy_total?.value ??
          r.energy?.value ??
          r.total?.value ??
          r.counter?.value ??
          r.consumption?.value
      );
    const power = parseNum(
      r.power?.value ??
        r.Power?.value ??
        r.active_power?.value ??
        r.currentPower?.value
    );
    const day = parseNum(r.day?.value ?? r.energy_today?.value ?? r.today?.value);
    const lastDay = parseNum(r.last_day?.value ?? r.energy_yesterday?.value ?? r.yesterday?.value);
    const month = parseNum(r.month?.value ?? r.energy_month?.value);
    const lastMonth = parseNum(r.last_month?.value);
    const year = parseNum(r.year?.value ?? r.energy_year?.value);
    const lastYear = parseNum(r.last_year?.value);

    if (
      total !== null ||
      power !== null ||
      day !== null ||
      month !== null ||
      year !== null
    ) {
      const b = getBucket(`single:${device.name}`, device.name, 'energy');
      b.counter = total;
      b.livePowerW = power;
      b.day = day;
      b.lastDay = lastDay;
      b.month = month;
      b.lastMonth = lastMonth;
      b.year = year;
      b.lastYear = lastYear;
    }
  }

  // Attach device-level live power when single counter
  if (buckets.size === 1) {
    const only = Array.from(buckets.values())[0];
    if (only.livePowerW === null) {
      only.livePowerW = parseNum(
        r.power?.value ?? r.Power?.value ?? r.currentPower?.value
      );
    }
  }

  const entries: EnergyCounterEntry[] = [];
  for (const [id, b] of buckets.entries()) {
    const periods: EnergyCounterPeriod[] = [];
    if (b.hour !== null || b.lastHour !== null) {
      periods.push({
        key: 'hour',
        label: 'Hour',
        prevLabel: 'Last h',
        current: b.hour,
        previous: b.lastHour,
        deltaPercent: calcDeltaPercent(b.hour, b.lastHour),
        cost: null,
      });
    }
    if (b.day !== null || b.lastDay !== null) {
      periods.push({
        key: 'day',
        label: 'Today',
        prevLabel: 'Yesterday',
        current: b.day,
        previous: b.lastDay,
        deltaPercent: calcDeltaPercent(b.day, b.lastDay),
        cost: b.costDay,
      });
    }
    if (b.month !== null || b.lastMonth !== null) {
      periods.push({
        key: 'month',
        label: 'Month',
        prevLabel: 'Last Mo.',
        current: b.month,
        previous: b.lastMonth,
        deltaPercent: calcDeltaPercent(b.month, b.lastMonth),
        cost: b.costMonth,
      });
    }
    if (b.year !== null || b.lastYear !== null) {
      periods.push({
        key: 'year',
        label: 'Year',
        prevLabel: 'Last Yr.',
        current: b.year,
        previous: b.lastYear,
        deltaPercent: calcDeltaPercent(b.year, b.lastYear),
        cost: b.costYear,
      });
    }

    const haystack = `${b.sourceDevice} ${b.sourceReading} ${device.alias} ${device.type}`;
    const { medium, unit } = inferMediumAndUnit(haystack, b.unitHint);
    entries.push({
      id,
      sourceDevice: b.sourceDevice,
      sourceReading: b.sourceReading,
      label: formatCounterLabel(b.sourceDevice, b.sourceReading),
      medium,
      unit,
      counterValue: b.counter,
      livePowerW: b.livePowerW,
      periods,
    });
  }

  return entries;
}

/**
 * Extracts normalized Energy Widget metadata for Minol eMonitoring (`JsonMod`),
 * FHEM Wiki DOIF counter statistics (`di_counter_new`), and utility meters.
 */
export function getEnergyMeta(device: FhemDevice): EnergyMeta {
  const refreshCmd =
    device.possibleSets.reread?.name ??
    device.possibleSets.update?.name ??
    null;

  if (isMinolDevice(device.readings)) {
    return {
      mode: 'minol',
      minol: parseMinolData(device.readings),
      counters: [],
      supportsRefresh: Boolean(refreshCmd),
      refreshCommand: refreshCmd,
    };
  }

  const counters = parseEnergyCounters(device);
  const isDoif =
    device.type.trim().toLowerCase() === 'doif' ||
    Object.keys(device.readings).some((k) => DOIF_PERIOD_SUFFIX_RE.test(k));

  return {
    mode: isDoif ? 'doif_counter' : 'meter',
    minol: null,
    counters,
    supportsRefresh: Boolean(refreshCmd),
    refreshCommand: refreshCmd,
  };
}
