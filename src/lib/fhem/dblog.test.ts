import { describe, expect, it } from 'vitest';
import { createDemoJsonList2 } from './demoData';
import {
  buildDbLogGetCommand,
  buildPlotCsv,
  computeNiceAxisBounds,
  discoverDbLogDevices,
  downsampleLttb,
  formatDbLogTimestamp,
  generateDemoDbLogSeries,
  inferReadingStyle,
  inferReadingUnit,
  parseDbLogTextResponse,
  parseDbLogTimestamp,
  parseDbLogValue,
  resolveActiveDbLogDevice,
  suggestPlotSeriesForDevice,
} from './dblog';
import { normalizeJsonList2 } from './normalizer';

describe('93_DbLog query builder, parser, and plot helpers', () => {
  it('formats and parses FHEM DbLog and PostgreSQL microsecond timestamps', () => {
    const dt = new Date(2026, 11, 18, 9, 5, 7);
    expect(formatDbLogTimestamp(dt)).toBe('2026-12-18_09:05:07');

    const parsedUnderscore = parseDbLogTimestamp('2026-12-18_09:05:07');
    const parsedSpace = parseDbLogTimestamp('2026-12-18 09:05:07');
    const parsedPgMicros = parseDbLogTimestamp('2026-12-18 09:05:07.250000');

    expect(parsedUnderscore).toBe(dt.getTime());
    expect(parsedSpace).toBe(dt.getTime());
    expect(parsedPgMicros).toBe(dt.getTime() + 250);
    expect(parseDbLogTimestamp('not-a-timestamp')).toBeNull();
  });

  it('builds safe multi-series DbLog get commands and rejects injection tokens', () => {
    const from = new Date(2026, 11, 17, 12, 0, 0).getTime();
    const to = new Date(2026, 11, 18, 12, 0, 0).getTime();

    const cmd = buildDbLogGetCommand('myDbLog', from, to, [
      { device: 'wz_Thermostat', reading: 'measured-temp' },
      { device: 'wz_Thermostat', reading: 'desired-temp' },
      { device: 'wz_Thermostat', reading: 'measured-temp' }, // deduped
    ]);

    expect(cmd).toBe(
      'get myDbLog - - 2026-12-17_12:00:00 2026-12-18_12:00:00 wz_Thermostat:measured-temp wz_Thermostat:desired-temp'
    );

    expect(() =>
      buildDbLogGetCommand('myDbLog; shutdown', from, to, [
        { device: 'wz_Thermostat', reading: 'measured-temp' },
      ])
    ).toThrow(/Invalid FHEM DbLog device/);

    expect(() =>
      buildDbLogGetCommand('myDbLog', from, to, [
        { device: 'wz_Thermostat', reading: 'temp; set lamp on' },
      ])
    ).toThrow(/Invalid DbLog series specifier/);
  });

  it('parses numeric values with units, comma decimals, and discrete smart-home states', () => {
    expect(parseDbLogValue('21.4')).toEqual({ value: 21.4, isDiscrete: false });
    expect(parseDbLogValue('21.4 °C')).toEqual({ value: 21.4, isDiscrete: false });
    expect(parseDbLogValue('-18,2 °C')).toEqual({ value: -18.2, isDiscrete: false });
    expect(parseDbLogValue('42 %')).toEqual({ value: 42, isDiscrete: false });
    expect(parseDbLogValue('on')).toEqual({ value: 1, isDiscrete: true });
    expect(parseDbLogValue('off')).toEqual({ value: 0, isDiscrete: true });
    expect(parseDbLogValue('open')).toEqual({ value: 1, isDiscrete: true });
    expect(parseDbLogValue('tilted')).toEqual({ value: 0.5, isDiscrete: true });
    expect(parseDbLogValue('closed')).toEqual({ value: 0, isDiscrete: true });
    expect(parseDbLogValue('unknown-token')).toBeNull();
  });

  it('parses standard FHEM 93_DbLog multi-series output with trailing #spec delimiters and empty blocks', () => {
    const raw = [
      '2026-12-18_08:00:00 20.5',
      '2026-12-18_08:15:00 21.0',
      '2026-12-18_08:30:00 21.5',
      '#wz_Thermostat:measured-temp',
      '#wz_Thermostat:empty-reading',
      '2026-12-18 08:00:00.000000 35 %',
      '2026-12-18 08:30:00.000000 50 %',
      '#wz_Thermostat:actuator',
    ].join('\n');

    const res = parseDbLogTextResponse(raw, [
      { device: 'wz_Thermostat', reading: 'measured-temp' },
      { device: 'wz_Thermostat', reading: 'empty-reading' },
      { device: 'wz_Thermostat', reading: 'actuator' },
    ]);

    const temp = res['wz_Thermostat:measured-temp'];
    expect(temp.points).toHaveLength(3);
    expect(temp.isDiscrete).toBe(false);
    expect(temp.stats.min).toBe(20.5);
    expect(temp.stats.max).toBe(21.5);
    expect(temp.stats.avg).toBeCloseTo(21.0, 5);
    expect(temp.stats.latest).toBe(21.5);

    expect(res['wz_Thermostat:empty-reading'].points).toHaveLength(0);
    expect(res['wz_Thermostat:empty-reading'].stats.latest).toBeNull();

    const valve = res['wz_Thermostat:actuator'];
    expect(valve.points).toHaveLength(2);
    expect(valve.stats.min).toBe(35);
    expect(valve.stats.max).toBe(50);

    // Leading empty series in standard FHEM trailer format must not be misclassified as header-style
    const leadingEmptyRaw = [
      '#wz_Thermostat:empty-first',
      '2026-12-18_08:00:00 21.2',
      '#wz_Thermostat:measured-temp',
    ].join('\n');
    const leadingEmptyRes = parseDbLogTextResponse(leadingEmptyRaw, [
      { device: 'wz_Thermostat', reading: 'empty-first' },
      { device: 'wz_Thermostat', reading: 'measured-temp' },
    ]);
    expect(leadingEmptyRes['wz_Thermostat:empty-first'].points).toHaveLength(0);
    expect(leadingEmptyRes['wz_Thermostat:measured-temp'].points).toHaveLength(1);
    expect(leadingEmptyRes['wz_Thermostat:measured-temp'].stats.latest).toBe(21.2);
  });

  it('supports header-style #spec output and surfaces FHEM error replies clearly', () => {
    const headerRaw = [
      '#wz_Fenster_Terrasse:contact',
      '2026-12-18_07:00:00 closed',
      '2026-12-18_07:30:00 open',
      '2026-12-18_08:00:00 tilted',
    ].join('\n');

    const res = parseDbLogTextResponse(headerRaw, [
      { device: 'wz_Fenster_Terrasse', reading: 'contact' },
    ]);
    const contact = res['wz_Fenster_Terrasse:contact'];
    expect(contact.isDiscrete).toBe(true);
    expect(contact.points.map((p) => p.value)).toEqual([0, 1, 0.5]);
    expect(contact.stats.latestRaw).toBe('tilted');

    expect(() =>
      parseDbLogTextResponse('Please define myDbLog first', [
        { device: 'wz_Thermostat', reading: 'measured-temp' },
      ])
    ).toThrow(/Please define myDbLog first/);

    expect(() =>
      parseDbLogTextResponse('<!DOCTYPE html><html><body>Login</body></html>', [
        { device: 'wz_Thermostat', reading: 'measured-temp' },
      ])
    ).toThrow(/HTML page/);
  });

  it('downsamples dense time-series via LTTB while preserving endpoints and peaks', () => {
    const dense = Array.from({ length: 1000 }, (_, i) => ({
      timestamp: 1_766_000_000_000 + i * 60_000,
      value: i === 500 ? 99.5 : 20 + Math.sin(i / 40),
    }));

    const sampled = downsampleLttb(dense, 120);
    expect(sampled).toHaveLength(120);
    expect(sampled[0]).toEqual(dense[0]);
    expect(sampled[sampled.length - 1]).toEqual(dense[dense.length - 1]);
    // Spike at index 500 must survive LTTB downsampling
    expect(sampled.some((p) => p.value === 99.5)).toBe(true);
  });

  it('discovers PostgreSQL DbLog devices and builds smart dual-axis suggestions', () => {
    const normalized = normalizeJsonList2(createDemoJsonList2());
    const dbLogs = discoverDbLogDevices(normalized.devices);

    expect(dbLogs).toHaveLength(1);
    expect(dbLogs[0]).toMatchObject({
      name: 'myDbLog',
      dbType: 'PostgreSQL',
      isConnected: true,
    });
    expect(resolveActiveDbLogDevice(normalized.devices)).toBe('myDbLog');
    expect(
      resolveActiveDbLogDevice(normalized.devices, 'customPgLog', 'myDbLog')
    ).toBe('customPgLog');

    const thermoSeries = suggestPlotSeriesForDevice(
      normalized.devices.wz_Thermostat,
      3
    );
    expect(thermoSeries.map((s) => s.reading)).toEqual([
      'measured-temp',
      'desired-temp',
      'humidity',
    ]);
    expect(thermoSeries[0].yAxis).toBe('left');
    expect(thermoSeries[0].unit).toBe('°C');
    expect(thermoSeries[1].yAxis).toBe('left');
    expect(thermoSeries[1].style).toBe('step');
    expect(thermoSeries[2].yAxis).toBe('right');
    expect(thermoSeries[2].unit).toBe('%');

    expect(inferReadingUnit('power', '145 W')).toBe('W');
    expect(inferReadingUnit('batteryLevel')).toBe('V');
    expect(inferReadingStyle('ValvePosition')).toBe('step');
  });

  it('computes nice Y-axis bounds, generates demo series, and exports valid CSV', () => {
    const bounds = computeNiceAxisBounds(19.2, 23.8, 5);
    expect(bounds.min).toBeLessThanOrEqual(19.2);
    expect(bounds.max).toBeGreaterThanOrEqual(23.8);
    expect(bounds.ticks.length).toBeGreaterThanOrEqual(3);

    const normalized = normalizeJsonList2(createDemoJsonList2());
    const toMs = new Date(2026, 11, 18, 18, 0, 0).getTime();
    const fromMs = toMs - 6 * 60 * 60 * 1000;
    const specs = [
      { device: 'wz_Thermostat', reading: 'measured-temp' },
      { device: 'wz_Thermostat', reading: 'desired-temp' },
    ];

    const demoData = generateDemoDbLogSeries(
      specs,
      fromMs,
      toMs,
      normalized.devices
    );
    expect(demoData['wz_Thermostat:measured-temp'].points.length).toBeGreaterThan(20);
    expect(demoData['wz_Thermostat:measured-temp'].stats.latest).toBe(21.4);

    const csv = buildPlotCsv(
      [
        {
          id: 'wz_Thermostat:measured-temp',
          device: 'wz_Thermostat',
          reading: 'measured-temp',
          label: 'Measured',
          color: '#38bdf8',
          style: 'area',
          yAxis: 'left',
          unit: '°C',
        },
      ],
      demoData
    );
    expect(csv.split('\n')[0]).toContain('Measured (wz_Thermostat:measured-temp) [°C]');
    expect(csv.trim().split('\n').length).toBeGreaterThan(20);
  });
});
