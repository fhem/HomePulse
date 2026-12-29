import { describe, expect, it } from 'vitest';
import type {
  DbLogSeriesResult,
  EnergyDashboardConfig,
  FhemJsonList2Response,
} from '../../types/fhem';
import { computeSeriesStats } from './dblog';
import {
  aggregateSeriesToBuckets,
  buildEnergyBuckets,
  buildEnergyDashboardCsv,
  computeEnergyDashboardSummary,
  createDefaultDemoEnergySources,
  DEFAULT_ENERGY_DASHBOARD_CONFIG,
  discoverDbRepDevices,
  generateDemoEnergyDbLogSeries,
  getEnergyQueryRange,
  parseDbRepRollupReadings,
  resolveActiveEnergyDbLogDevice,
  sanitizeEnergyDashboardConfig,
} from './energyDashboard';
import { normalizeJsonList2 } from './normalizer';

function makeSeries(
  device: string,
  reading: string,
  points: Array<{ timestamp: number; value: number }>
): DbLogSeriesResult {
  return {
    key: `${device}:${reading}`,
    device,
    reading,
    points,
    isDiscrete: false,
    stats: computeSeriesStats(points),
  };
}

describe('Automated Energy & Cost Dashboard engine (93_DbLog / 93_DbRep without FHEM device)', () => {
  it('aggregates cumulative kWh, cumulative Wh, counter resets, cross-midnight spans, daily deltas, and Watt integration accurately', () => {
    // Fixed reference date: 2026-12-26 12:00 local time
    const nowMs = new Date(2026, 11, 26, 12, 0, 0).getTime();
    const buckets = buildEnergyBuckets('7d', nowMs);
    expect(buckets).toHaveLength(7);

    const day5 = buckets[5]; // Dec 25
    const day6 = buckets[6]; // Dec 26

    // 1. Cumulative kWh spanning midnight evenly (18:00 Dec 25 -> 06:00 Dec 26 = 12h, +12 kWh => 6 kWh each day)
    const cumKwhPoints = [
      { timestamp: day5.startMs + 18 * 3_600_000, value: 1000 },
      { timestamp: day6.startMs + 6 * 3_600_000, value: 1012 },
      // Counter reset to 0 then climbs to 2 kWh on Dec 26
      { timestamp: day6.startMs + 10 * 3_600_000, value: 2 },
    ];
    const cumKwhRes = aggregateSeriesToBuckets(
      cumKwhPoints,
      buckets,
      'cumulative_kwh'
    );
    expect(cumKwhRes[5]).toBeCloseTo(6.0, 2);
    expect(cumKwhRes[6]).toBeCloseTo(8.0, 2); // 6 kWh before reset + 2 kWh post-reset

    // 2. Cumulative Wh -> kWh conversion (2500 Wh -> 2.5 kWh)
    const cumWhRes = aggregateSeriesToBuckets(
      [
        { timestamp: day6.startMs + 1 * 3_600_000, value: 10000 },
        { timestamp: day6.startMs + 3 * 3_600_000, value: 12500 },
      ],
      buckets,
      'cumulative_wh'
    );
    expect(cumWhRes[6]).toBeCloseTo(2.5, 3);

    // 3. Daily resetting delta counter (`ENERGY_Today`)
    const deltaRes = aggregateSeriesToBuckets(
      [
        { timestamp: day5.startMs + 8 * 3_600_000, value: 3.0 },
        { timestamp: day5.startMs + 20 * 3_600_000, value: 7.5 },
        { timestamp: day6.startMs + 9 * 3_600_000, value: 2.2 },
        { timestamp: day6.startMs + 11 * 3_600_000, value: 4.0 },
      ],
      buckets,
      'delta_kwh'
    );
    expect(deltaRes[5]).toBeCloseTo(7.5, 2);
    expect(deltaRes[6]).toBeCloseTo(4.0, 2);

    // 4. Instantaneous Watt power integration (1000 W steady for 2 hours => 2.0 kWh)
    const powerRes = aggregateSeriesToBuckets(
      [
        { timestamp: day6.startMs + 2 * 3_600_000, value: 1000 },
        { timestamp: day6.startMs + 3 * 3_600_000, value: 1000 },
        { timestamp: day6.startMs + 4 * 3_600_000, value: 1000 },
      ],
      buckets,
      'power_w'
    );
    expect(powerRes[6]).toBeCloseTo(2.0, 3);
  });

  it('computes PV self-consumption, autarky, net cost, savings, projections, and CSV export without any FHEM device in inventory', () => {
    const nowMs = new Date(2026, 11, 26, 12, 0, 0).getTime();
    const buckets = buildEnergyBuckets('30d', nowMs);
    const lastDay = buckets[buckets.length - 1];

    const config: EnergyDashboardConfig = {
      dbLogDevice: 'myCustomDbLog',
      dbRepDevice: '',
      importPricePerKwh: 0.35,
      exportPricePerKwh: 0.08,
      monthlyBaseFee: 15,
      currency: '€',
      sources: [
        {
          id: 'imp',
          label: 'Grid Import',
          device: 'RawMeterNoFhemDev',
          reading: 'total_in',
          role: 'grid_import',
          readingKind: 'cumulative_kwh',
          color: '#f59e0b',
        },
        {
          id: 'pv',
          label: 'Roof PV',
          device: 'RawInverterNoFhemDev',
          reading: 'pv_total',
          role: 'pv_yield',
          readingKind: 'cumulative_kwh',
          color: '#10b981',
        },
        {
          id: 'exp',
          label: 'Feed-In',
          device: 'RawMeterNoFhemDev',
          reading: 'total_out',
          role: 'grid_export',
          readingKind: 'cumulative_kwh',
          color: '#38bdf8',
        },
      ],
    };

    // Resolves explicit dbLogDevice even with empty `{}` FHEM inventory
    expect(resolveActiveEnergyDbLogDevice({}, config)).toBe('myCustomDbLog');

    const t0 = lastDay.startMs + 2 * 3_600_000;
    const t1 = lastDay.startMs + 10 * 3_600_000;

    // Grid Import = 10 kWh, PV Yield = 15 kWh, Grid Export = 5 kWh
    // => PV Self-Consumed = 10 kWh, Total Consumption = 20 kWh
    // => Autarky = 50%, Self-Consumption = 66.7%
    // => Import Cost = 3.50 €, Export Revenue = 0.40 €, Base Fee = 15.00 €, Net Cost = 18.10 €
    // => PV Self Savings = 3.50 €, Total PV Benefit = 3.90 €
    const seriesByKey: Record<string, DbLogSeriesResult> = {
      'RawMeterNoFhemDev:total_in': makeSeries('RawMeterNoFhemDev', 'total_in', [
        { timestamp: t0, value: 500 },
        { timestamp: t1, value: 510 },
      ]),
      'RawInverterNoFhemDev:pv_total': makeSeries('RawInverterNoFhemDev', 'pv_total', [
        { timestamp: t0, value: 200 },
        { timestamp: t1, value: 215 },
      ]),
      'RawMeterNoFhemDev:total_out': makeSeries('RawMeterNoFhemDev', 'total_out', [
        { timestamp: t0, value: 100 },
        { timestamp: t1, value: 105 },
      ]),
    };

    const summary = computeEnergyDashboardSummary(
      config,
      '30d',
      seriesByKey,
      nowMs
    );

    expect(summary.gridImportKwh).toBeCloseTo(10, 2);
    expect(summary.pvYieldKwh).toBeCloseTo(15, 2);
    expect(summary.gridExportKwh).toBeCloseTo(5, 2);
    expect(summary.pvSelfConsumedKwh).toBeCloseTo(10, 2);
    expect(summary.totalConsumptionKwh).toBeCloseTo(20, 2);
    expect(summary.autarkyPercent).toBeCloseTo(50, 1);
    expect(summary.selfConsumptionPercent).toBeCloseTo(66.67, 1);
    expect(summary.importCost).toBeCloseTo(3.5, 2);
    expect(summary.exportRevenue).toBeCloseTo(0.4, 2);
    expect(summary.baseFeeProrated).toBeCloseTo(15, 2);
    expect(summary.netCost).toBeCloseTo(18.1, 2);
    expect(summary.pvSelfSavings).toBeCloseTo(3.5, 2);
    expect(summary.totalPvBenefit).toBeCloseTo(3.9, 2);
    expect(summary.projectedMonthKwh).not.toBeNull();
    expect(summary.sourceTotals).toHaveLength(3);

    const csv = buildEnergyDashboardCsv(summary, config);
    expect(csv).toContain('Total Consumption (kWh)');
    expect(csv).toContain('Grid Import (RawMeterNoFhemDev:total_in) [kWh]');
    expect(csv).toContain(
      '20.000,10.000,15.000,10.000,5.000,50.0,3.50,0.50,0.40,3.50,3.60'
    );
  });

  it('discovers optional 93_DbRep devices, parses pre-computed rollup readings, sanitizes configs, and generates demo history', () => {
    const payload: FhemJsonList2Response = {
      Results: [
        {
          Name: 'rep_Energy',
          PossibleSets: 'diffValue sumValue',
          Internals: {
            NAME: 'rep_Energy',
            TYPE: 'DbRep',
            DEF: 'myPgDbLog',
            STATE: 'done',
          },
          Readings: {
            state: { Value: 'done', Time: '2026-12-26 06:00:00' },
            '2026-12-25__Stromzaehler__total_in__DIFF__day': {
              Value: '11.42',
              Time: '2026-12-26 00:01:00',
            },
            '2026-12__PV__solar_total__SUM__month': {
              Value: '184.60',
              Time: '2026-12-26 00:01:00',
            },
          },
          Attributes: { alias: 'Energy DbRep', room: 'System' },
        },
      ],
    };

    const normalized = normalizeJsonList2(payload);
    const dbReps = discoverDbRepDevices(normalized.devices);
    expect(dbReps).toHaveLength(1);
    expect(dbReps[0]).toMatchObject({
      name: 'rep_Energy',
      linkedDbLog: 'myPgDbLog',
      rollupCount: 2,
    });
    expect(
      resolveActiveEnergyDbLogDevice(normalized.devices, {
        dbLogDevice: '',
        dbRepDevice: 'rep_Energy',
      })
    ).toBe('myPgDbLog');
    expect(parseDbRepRollupReadings(normalized.devices.rep_Energy)).toHaveLength(2);

    // Config sanitizer strips invalid/unsafe tokens while keeping valid prices & sources
    const cleaned = sanitizeEnergyDashboardConfig({
      dbLogDevice: 'bad name; drop',
      importPricePerKwh: -5,
      exportPricePerKwh: 0.085,
      sources: [
        {
          id: 'bad',
          device: 'bad;dev',
          reading: 'total',
          role: 'grid_import',
          readingKind: 'cumulative_kwh',
        },
        {
          id: 'good',
          label: 'Main Grid',
          device: 'Meter1',
          reading: 'total_in',
          role: 'grid_import',
          readingKind: 'cumulative_kwh',
          color: '#f59e0b',
        },
      ],
    });
    expect(cleaned.dbLogDevice).toBe('');
    expect(cleaned.importPricePerKwh).toBe(
      DEFAULT_ENERGY_DASHBOARD_CONFIG.importPricePerKwh
    );
    expect(cleaned.exportPricePerKwh).toBe(0.085);
    expect(cleaned.sources).toHaveLength(1);

    // Demo series produces positive consumption & PV yield across 12 months
    const nowMs = new Date(2026, 11, 26, 14, 0, 0).getTime();
    const demoSources = createDefaultDemoEnergySources();
    const { fromMs, toMs } = getEnergyQueryRange('12m', nowMs);
    const demoSeries = generateDemoEnergyDbLogSeries(
      demoSources,
      fromMs,
      toMs,
      '12m'
    );
    const demoSummary = computeEnergyDashboardSummary(
      { ...DEFAULT_ENERGY_DASHBOARD_CONFIG, sources: demoSources },
      '12m',
      demoSeries,
      nowMs
    );
    expect(demoSummary.buckets).toHaveLength(12);
    expect(demoSummary.totalConsumptionKwh).toBeGreaterThan(500);
    expect(demoSummary.pvYieldKwh).toBeGreaterThan(500);
    expect(demoSummary.autarkyPercent).toBeGreaterThan(0);
    expect(demoSummary.totalPvBenefit).toBeGreaterThan(0);
  });
});
