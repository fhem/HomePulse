import { describe, expect, it } from 'vitest';
import type { FhemJsonList2Response } from '../../types/fhem';
import { createDemoJsonList2 } from './demoData';
import { calcDeltaPercent, getEnergyMeta, isEnergyDevice } from './energy';
import { normalizeJsonList2 } from './normalizer';
import { computeVisibleInventory } from './visibility';
import { getWidgetMqttSubscribeExample } from './widgetMapper';

describe('Energy Widget parser, Minol eMonitoring, DOIF counter stats & utility meters', () => {
  it('auto-maps Minol eMonitoring JsonMod with exact dashboard values, KALTWASSER m³ unit normalization, monthly REF series, per-room curves, and meter tables', () => {
    const demo = normalizeJsonList2(createDemoJsonList2());
    const minolDev = demo.devices.MinolVerbrauch;

    expect(minolDev).toBeDefined();
    expect(minolDev.isSystemDevice).toBe(false);
    expect(minolDev.widgetType).toBe('energy');
    expect(minolDev.category).toBe('power');

    const meta = getEnergyMeta(minolDev);
    expect(meta.mode).toBe('minol');
    expect(meta.supportsRefresh).toBe(true);
    expect(meta.refreshCommand).toBe('reread');
    expect(meta.minol).not.toBeNull();

    const minol = meta.minol!;
    expect(minol.periodHeader).toBe('01.2026 - 11.2026');
    expect(minol.timelineLabel).toBe('12.2025 – 11.2026');
    expect(minol.userNum).toBe('000000869260');
    // 824.162 / 8.334 ≈ 98.89 m²
    expect(minol.estimatedAreaM2).toBeCloseTo(98.9, 1);

    expect(minol.dashboardCards).toHaveLength(3);
    const [heizungCard, wwCard, kwCard] = minol.dashboardCards;

    expect(heizungCard).toMatchObject({
      key: 'heizung',
      label: 'Heizung',
      medium: 'heating',
      unit: 'kWh',
      prevPeriodLabel: '2025',
      currPeriodLabel: '2026',
      prevValue: 576.701,
      currValue: 824.162,
      prevShareNePercent: 4,
      prevShareLgPercent: 96,
      currShareNePercent: 5,
      currShareLgPercent: 95,
      prevPerM2: 5.832,
      currPerM2: 8.334,
      prevRefPerM2: 41.16,
      currRefPerM2: 41.16,
    });
    expect(heizungCard.deltaPercent).toBeCloseTo(42.91, 1);

    expect(wwCard).toMatchObject({
      key: 'warmwasser',
      label: 'Warmwasser',
      medium: 'hot_water',
      unit: 'kWh',
      prevValue: 575.972,
      currValue: 590.215,
      currPerM2: 5.968,
      currRefPerM2: 11.298,
    });

    // Crucial Minol API quirk: dashboard.2.unitText reports "kWh", must normalize to "m³"
    expect(kwCard).toMatchObject({
      key: 'kaltwasser',
      label: 'Kaltwasser',
      medium: 'cold_water',
      unit: 'm³',
      prevValue: 27.711,
      currValue: 27.657,
      prevShareNePercent: 6,
      currShareNePercent: 5,
      currPerM2: 0.28,
      currRefPerM2: 0.507,
    });
    expect(kwCard.deltaPercent).toBeCloseTo(-0.19, 1);

    // Monthly chart + REF & per-room breakdown + meter table
    expect(minol.availableSections).toEqual([
      'heizung',
      'warmwasser',
      'kaltwasser',
    ]);
    const hSec = minol.sections.heizung;
    expect(hSec.monthly).toHaveLength(4);
    expect(hSec.monthly[0]).toMatchObject({
      categoryInt: '202512',
      label: '12.2025',
      value: 213.816,
      refValue: 775.298,
    });
    expect(hSec.rooms.map((r) => r.room)).toEqual(['Bad', 'Wohnzimmer']);
    expect(hSec.rooms.find((r) => r.room === 'Wohnzimmer')?.total).toBeCloseTo(
      536.9,
      1
    );
    expect(hSec.meters).toHaveLength(2);
    expect(hSec.meters[0]).toMatchObject({
      room: 'Wohnzimmer',
      deviceNo: '04B648FD81115816',
      reading: 80,
      factor: 4.653,
      evaluatedConsumption: 383.75,
      unit: 'kWh',
    });
    expect(hSec.metersTotal).toBeCloseTo(539.152, 3);

    expect(minol.sections.kaltwasser.unit).toBe('m³');
    expect(minol.sections.kaltwasser.meters[0]).toMatchObject({
      room: 'Bad',
      deviceNo: '3310',
      evaluatedConsumption: 31.724,
      unit: 'm³',
    });
  });

  it('exempts FHEM Wiki DOIF counter statistics (di_counter_new) from system devices while keeping regular and hidden DOIFs hidden', () => {
    const payload: FhemJsonList2Response = {
      Results: [
        {
          Name: 'di_counter_new',
          PossibleSets: 'initialize:noArg enable:noArg disable:noArg',
          Internals: {
            NAME: 'di_counter_new',
            TYPE: 'DOIF',
            STATE: 'initialized',
          },
          Readings: {
            'Stromzaehler.total_in.counter': { Value: '18432.5', Time: '2026-12-26 06:00:00' },
            'Stromzaehler.total_in.day_counter': { Value: '18422.9', Time: '2026-12-26 00:00:00' },
            'Stromzaehler.total_in.month_counter': { Value: '18148.5', Time: '2026-12-01 00:00:00' },
            'Stromzaehler.total_in.year_counter': { Value: '15080.5', Time: '2026-01-01 00:00:00' },
            'Stromzaehler.total_in.hour': { Value: '0.45', Time: '2026-12-26 06:00:00' },
            'Stromzaehler.total_in.last_hour': { Value: '0.50', Time: '2026-12-26 05:00:00' },
            'Stromzaehler.total_in.day': { Value: '9.6', Time: '2026-12-26 06:00:00' },
            'Stromzaehler.total_in.last_day': { Value: '12.0', Time: '2026-12-25 23:59:59' },
            'Stromzaehler.total_in.month': { Value: '284.0', Time: '2026-12-26 06:00:00' },
            'Stromzaehler.total_in.last_month': { Value: '310.0', Time: '2026-11-30 23:59:59' },
            'Stromzaehler.total_in.year': { Value: '3352.0', Time: '2026-12-26 06:00:00' },
            'Stromzaehler.total_in.last_year': { Value: '3500.0', Time: '2025-12-31 23:59:59' },
            'PV_Inverter.solar_yield.counter': { Value: '9820.1', Time: '2026-12-26 06:00:00' },
            'PV_Inverter.solar_yield.day': { Value: '14.4', Time: '2026-12-26 06:00:00' },
            'PV_Inverter.solar_yield.last_day': { Value: '12.0', Time: '2026-12-25 23:59:59' },
            'OnlySnapshot.foo.day_counter': { Value: '100', Time: '2026-12-26 00:00:00' },
          },
          Attributes: {
            alias: 'Haus Zählerstatistik',
            room: 'Energie',
          },
        },
        {
          Name: 'di_normal_automation',
          PossibleSets: 'initialize:noArg',
          Internals: {
            NAME: 'di_normal_automation',
            TYPE: 'DOIF',
            STATE: 'cmd_1',
          },
          Readings: {
            state: { Value: 'cmd_1', Time: '2026-12-26 06:00:00' },
          },
          Attributes: {
            room: 'Automatisierung',
          },
        },
        {
          Name: 'di_counter_hidden',
          PossibleSets: 'initialize:noArg',
          Internals: {
            NAME: 'di_counter_hidden',
            TYPE: 'DOIF',
            STATE: 'initialized',
          },
          Readings: {
            'Gas.total.day': { Value: '3.2', Time: '2026-12-26 06:00:00' },
            'Gas.total.last_day': { Value: '3.5', Time: '2026-12-25 23:59:59' },
          },
          Attributes: {
            room: 'hidden',
          },
        },
      ],
    };

    const normalized = normalizeJsonList2(payload);
    const counterDev = normalized.devices.di_counter_new;
    expect(counterDev.isSystemDevice).toBe(false);
    expect(counterDev.widgetType).toBe('energy');
    expect(counterDev.category).toBe('power');
    expect(normalized.visibleDeviceIds).toContain('di_counter_new');

    // Ordinary DOIF and room=hidden DOIF stay hidden as system devices
    expect(normalized.devices.di_normal_automation.isSystemDevice).toBe(true);
    expect(normalized.devices.di_counter_hidden.isSystemDevice).toBe(true);

    const meta = getEnergyMeta(counterDev);
    expect(meta.mode).toBe('doif_counter');
    // OnlySnapshot.foo.day_counter must be ignored (no empty bucket created)
    expect(meta.counters).toHaveLength(2);

    const grid = meta.counters.find((c) => c.sourceDevice === 'Stromzaehler')!;
    expect(grid).toMatchObject({
      medium: 'electricity',
      unit: 'kWh',
      counterValue: 18432.5,
    });
    expect(grid.periods.map((p) => p.key)).toEqual(['hour', 'day', 'month', 'year']);
    expect(grid.periods[1]).toMatchObject({
      key: 'day',
      label: 'Today',
      prevLabel: 'Yesterday',
      current: 9.6,
      previous: 12.0,
    });
    expect(grid.periods[1].deltaPercent).toBeCloseTo(-20.0, 2);

    const pv = meta.counters.find((c) => c.sourceDevice === 'PV_Inverter')!;
    expect(pv).toMatchObject({
      medium: 'solar',
      unit: 'kWh',
      counterValue: 9820.1,
    });
    expect(pv.periods[0].deltaPercent).toBeCloseTo(20.0, 2);
  });

  it('parses ElectricityCalculator, GasCalculator, and OBIS smart meter devices cleanly', () => {
    const payload: FhemJsonList2Response = {
      Results: [
        {
          Name: 'Calc_Strom',
          PossibleSets: '',
          Internals: {
            NAME: 'Calc_Strom',
            TYPE: 'ElectricityCalculator',
            STATE: 'active',
          },
          Readings: {
            Hauptzaehler_EnergyMeter: { Value: '24100.8', Time: '2026-12-26 06:00:00' },
            Hauptzaehler_PowerCurrent: { Value: '642', Time: '2026-12-26 06:00:00' },
            Hauptzaehler_EnergyDay: { Value: '6.4', Time: '2026-12-26 06:00:00' },
            Hauptzaehler_EnergyDayLast: { Value: '8.0', Time: '2026-12-25 23:59:59' },
            Hauptzaehler_EnergyCostDay: { Value: '2.18', Time: '2026-12-26 06:00:00' },
            Hauptzaehler_EnergyMonth: { Value: '220.5', Time: '2026-12-26 06:00:00' },
            Hauptzaehler_EnergyMonthLast: { Value: '240.0', Time: '2026-11-30 23:59:59' },
          },
          Attributes: { alias: 'Stromzähler Kalkulator', room: 'Keller' },
        },
        {
          Name: 'OBIS_Main',
          PossibleSets: '',
          Internals: { NAME: 'OBIS_Main', TYPE: 'OBIS', STATE: 'opened' },
          Readings: {
            total_in: { Value: '32145.2', Time: '2026-12-26 06:00:00' },
            power: { Value: '485', Time: '2026-12-26 06:00:00' },
          },
          Attributes: { alias: 'OBIS Hauptzähler', room: 'Keller' },
        },
        {
          Name: 'Shelly_Plug',
          PossibleSets: 'on:noArg off:noArg',
          Internals: { NAME: 'Shelly_Plug', TYPE: 'Shelly', STATE: 'on' },
          Readings: {
            state: { Value: 'on', Time: '2026-12-26 06:00:00' },
            power: { Value: '42', Time: '2026-12-26 06:00:00' },
            statEnergyDay: { Value: '1.2', Time: '2026-12-26 06:00:00' },
            statEnergyMonth: { Value: '25.0', Time: '2026-12-26 06:00:00' },
          },
          Attributes: { alias: 'Steckdose TV', room: 'Wohnzimmer' },
        },
      ],
    };

    const normalized = normalizeJsonList2(payload);
    expect(normalized.devices.Calc_Strom.widgetType).toBe('energy');
    expect(normalized.devices.OBIS_Main.widgetType).toBe('energy');
    // Smart plugs with statEnergy* must NOT be stolen from switch!
    expect(normalized.devices.Shelly_Plug.widgetType).toBe('switch');
    expect(
      isEnergyDevice(
        normalized.devices.Shelly_Plug.possibleSets,
        normalized.devices.Shelly_Plug.readings,
        normalized.devices.Shelly_Plug.attributes,
        'Shelly'
      )
    ).toBe(false);

    const calcMeta = getEnergyMeta(normalized.devices.Calc_Strom);
    expect(calcMeta.mode).toBe('meter');
    expect(calcMeta.counters).toHaveLength(1);
    expect(calcMeta.counters[0]).toMatchObject({
      medium: 'electricity',
      unit: 'kWh',
      counterValue: 24100.8,
      livePowerW: 642,
    });
    expect(calcMeta.counters[0].periods[0]).toMatchObject({
      key: 'day',
      current: 6.4,
      previous: 8.0,
      cost: 2.18,
    });

    const obisMeta = getEnergyMeta(normalized.devices.OBIS_Main);
    expect(obisMeta.mode).toBe('meter');
    expect(obisMeta.counters[0]).toMatchObject({
      counterValue: 32145.2,
      livePowerW: 485,
    });

    // Manual widgetType override to 'energy' places device in 'power' category
    const inv = computeVisibleInventory(
      normalized.devices,
      normalized.deviceIds,
      normalized.visibleDeviceIds,
      normalized.rooms,
      normalized.roomIndex,
      normalized.categoryIndex,
      {
        hiddenRooms: [],
        hiddenDevices: [],
        widgetTypeOverrides: { Shelly_Plug: 'energy' },
      }
    );
    expect(inv.visibleCategoryIndex.power).toContain('Shelly_Plug');

    // Delta helper edge cases & mqttSubscribe examples
    expect(calcDeltaPercent(120, 100)).toBeCloseTo(20, 4);
    expect(calcDeltaPercent(50, 0)).toBeNull();
    expect(calcDeltaPercent(null, 10)).toBeNull();
    expect(
      getWidgetMqttSubscribeExample('MinolVerbrauch', 'energy', 'bare').command
    ).toBe('attr MinolVerbrauch mqttSubscribe state:stopic={"$base/set"}');
    expect(
      getWidgetMqttSubscribeExample('MinolVerbrauch', 'energy', 'state').command
    ).toBe(
      'attr MinolVerbrauch mqttSubscribe state:stopic={"$base/set/state"}'
    );
  });
});
