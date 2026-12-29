import { describe, expect, it } from 'vitest';
import type { FhemJsonList2Response } from '../../types/fhem';
import {
  computeIndoorClimateOverview,
  getNonIndoorClimateReason,
  isOutdoorDevice,
  isResidentOrRoommateDevice,
  isWeatherOrOutdoorTempDevice,
  selectDashboardDevices,
} from './dashboard';
import { createDemoJsonList2 } from './demoData';
import { detectHomeExceptions } from './exceptions';
import { normalizeJsonList2 } from './normalizer';

describe('dashboard device selection & explicit pinning', () => {
  it('selects all residents/roommates and weather/outdoor temperature devices from demo inventory', () => {
    const normalized = normalizeJsonList2(createDemoJsonList2());
    const visibleDevices = normalized.visibleDeviceIds
      .map((id) => normalized.devices[id])
      .filter(Boolean);
    const visibleDevicesMap = Object.fromEntries(
      visibleDevices.map((d) => [d.name, d])
    );

    const selection = selectDashboardDevices({
      visibleDevices,
      visibleDevicesMap,
      dashboardDevices: [],
      showResidents: true,
      showWeatherOutdoor: true,
      showActive: true,
      activeCandidateIds: ['wz_Deckenlampe', 'ku_Arbeitslicht'],
    });

    // RESIDENTS group comes before ROOMMATE devices
    expect(selection.residentIds).toEqual(['rgr_Residents', 'rr_Alex']);
    // Both Weather forecast and garden weather station appear under Weather & Outdoor
    expect(selection.weatherOutdoorIds).toEqual([
      'Wetter_Zuhause',
      'ga_Wetterstation',
    ]);
    // Indoor sensors, thermostats, door contacts, and outdoor pumps must not be classified as outdoor temperature
    expect(selection.weatherOutdoorIds).not.toContain('wz_Thermostat');
    expect(selection.weatherOutdoorIds).not.toContain('ku_KlimaSensor');
    expect(selection.weatherOutdoorIds).not.toContain('wz_Fenster_Terrasse');
    expect(selection.weatherOutdoorIds).not.toContain('ga_Gartenpumpe');
    expect(selection.pinnedIds).toEqual([]);
    expect(selection.activeIds).toEqual(['wz_Deckenlampe', 'ku_Arbeitslicht']);
  });

  it('detects standalone outdoor temperature sensors and multiple roommates while excluding door contacts and outdoor switches', () => {
    const payload: FhemJsonList2Response = {
      Results: [
        {
          Name: 'rgr_Home',
          PossibleSets: 'state:home,absent,asleep',
          Internals: { NAME: 'rgr_Home', TYPE: 'RESIDENTS', STATE: 'home' },
          Readings: { state: { Value: 'home', Time: '2026-12-18 12:00:00' } },
          Attributes: { alias: 'Zuhause', room: 'Bewohner' },
        },
        {
          Name: 'rr_Zoe',
          PossibleSets: 'state:home,absent,asleep',
          Internals: { NAME: 'rr_Zoe', TYPE: 'ROOMMATE', STATE: 'home' },
          Readings: { state: { Value: 'home', Time: '2026-12-18 12:00:00' } },
          Attributes: { alias: 'Zoe', room: 'Bewohner' },
        },
        {
          Name: 'rr_Anna',
          PossibleSets: 'state:home,absent,asleep',
          Internals: { NAME: 'rr_Anna', TYPE: 'ROOMMATE', STATE: 'absent' },
          Readings: { state: { Value: 'absent', Time: '2026-12-18 12:00:00' } },
          Attributes: { alias: 'Anna', room: 'Bewohner' },
        },
        {
          Name: 'rg_Besuch',
          PossibleSets: 'state:home,absent',
          Internals: { NAME: 'rg_Besuch', TYPE: 'GUEST', STATE: 'absent' },
          Readings: { state: { Value: 'absent', Time: '2026-12-18 12:00:00' } },
          Attributes: { alias: 'Besuch', room: 'Bewohner' },
        },
        {
          Name: 'LaCrosse_Aussen',
          PossibleSets: '',
          Internals: { NAME: 'LaCrosse_Aussen', TYPE: 'LaCrosse', STATE: 'T: 3.8 H: 84' },
          Readings: {
            temperature: { Value: '3.8', Time: '2026-12-18 12:00:00' },
            humidity: { Value: '84', Time: '2026-12-18 12:00:00' },
          },
          Attributes: { alias: 'Außentemperatur Nord', room: 'Sensoren' },
        },
        {
          Name: 'temp_Terrasse',
          PossibleSets: '',
          Internals: { NAME: 'temp_Terrasse', TYPE: 'MQTT2_DEVICE', STATE: 'T: 4.5' },
          Readings: {
            temperature: { Value: '4.5', Time: '2026-12-18 12:00:00' },
          },
          Attributes: { alias: 'Sensor Terrasse', room: 'Terrasse' },
        },
        {
          Name: 'shelly_Gartenlicht',
          PossibleSets: 'on:noArg off:noArg',
          Internals: { NAME: 'shelly_Gartenlicht', TYPE: 'MQTT2_DEVICE', STATE: 'off' },
          Readings: {
            state: { Value: 'off', Time: '2026-12-18 12:00:00' },
            temperature: { Value: '41.2', Time: '2026-12-18 12:00:00' },
          },
          Attributes: { alias: 'Gartenlicht', room: 'Garten', genericDeviceType: 'switch' },
        },
        {
          Name: 'wz_Balkontuer',
          PossibleSets: '',
          Internals: { NAME: 'wz_Balkontuer', TYPE: 'CUL_HM', STATE: 'closed' },
          Readings: {
            state: { Value: 'closed', Time: '2026-12-18 12:00:00' },
            contact: { Value: 'closed', Time: '2026-12-18 12:00:00' },
          },
          Attributes: { alias: 'Balkontür', room: 'Wohnzimmer', genericDeviceType: 'contact' },
        },
        {
          Name: 'wz_IndoorSensor',
          PossibleSets: '',
          Internals: { NAME: 'wz_IndoorSensor', TYPE: 'MQTT2_DEVICE', STATE: 'T: 21.5' },
          Readings: {
            temperature: { Value: '21.5', Time: '2026-12-18 12:00:00' },
          },
          Attributes: { alias: 'Wohnzimmer Sensor', room: 'Wohnzimmer' },
        },
      ],
    };

    const normalized = normalizeJsonList2(payload);
    const visibleDevices = normalized.visibleDeviceIds
      .map((id) => normalized.devices[id])
      .filter(Boolean);
    const visibleDevicesMap = Object.fromEntries(
      visibleDevices.map((d) => [d.name, d])
    );

    expect(isResidentOrRoommateDevice(normalized.devices.rr_Anna)).toBe(true);
    expect(isOutdoorDevice(normalized.devices.LaCrosse_Aussen)).toBe(true);
    expect(isOutdoorDevice(normalized.devices.temp_Terrasse)).toBe(true);
    expect(isOutdoorDevice(normalized.devices.wz_Balkontuer)).toBe(false);
    expect(isOutdoorDevice(normalized.devices.wz_IndoorSensor)).toBe(false);
    // Outdoor switch with internal PCB temperature reading is NOT an outdoor temperature sensor
    expect(
      isWeatherOrOutdoorTempDevice(normalized.devices.shelly_Gartenlicht)
    ).toBe(false);

    const selection = selectDashboardDevices({
      visibleDevices,
      visibleDevicesMap,
      dashboardDevices: [],
      showResidents: true,
      showWeatherOutdoor: true,
      showActive: true,
      activeCandidateIds: [],
    });

    // RESIDENTS -> ROOMMATE (alphabetical) -> GUEST
    expect(selection.residentIds).toEqual([
      'rgr_Home',
      'rr_Anna',
      'rr_Zoe',
      'rg_Besuch',
    ]);
    expect(selection.weatherOutdoorIds).toEqual([
      'LaCrosse_Aussen',
      'temp_Terrasse',
    ]);
  });

  it('supports flexible explicit pinning, user ordering, and section deduplication', () => {
    const normalized = normalizeJsonList2(createDemoJsonList2());
    const visibleDevices = normalized.visibleDeviceIds
      .map((id) => normalized.devices[id])
      .filter(Boolean);
    const visibleDevicesMap = Object.fromEntries(
      visibleDevices.map((d) => [d.name, d])
    );

    // Pin an active lamp, a lock, a resident (already in Residents), and a thermostat
    const selection = selectDashboardDevices({
      visibleDevices,
      visibleDevicesMap,
      dashboardDevices: [
        'nuki_haustuer', // case-insensitive resolution
        'wz_Deckenlampe',
        'rr_Alex',
        'wz_Thermostat',
        'non_existent_dev',
      ],
      showResidents: true,
      showWeatherOutdoor: true,
      showActive: true,
      activeCandidateIds: ['wz_Deckenlampe', 'ku_Arbeitslicht'],
    });

    // Resolved pins preserve order and canonical casing
    expect(selection.resolvedPinnedIds).toEqual([
      'Nuki_Haustuer',
      'wz_Deckenlampe',
      'rr_Alex',
      'wz_Thermostat',
    ]);
    // rr_Alex is already displayed under Residents, so Pinned Devices omits duplicate
    expect(selection.pinnedIds).toEqual([
      'Nuki_Haustuer',
      'wz_Deckenlampe',
      'wz_Thermostat',
    ]);
    // wz_Deckenlampe is already displayed under Pinned Devices, so Currently Active omits duplicate
    expect(selection.activeIds).toEqual(['ku_Arbeitslicht']);

    // When automatic Residents section is disabled, pinned rr_Alex still appears in Pinned Devices
    const customResidentsOff = selectDashboardDevices({
      visibleDevices,
      visibleDevicesMap,
      dashboardDevices: ['Nuki_Haustuer', 'rr_Alex'],
      showResidents: false,
      showWeatherOutdoor: false,
      showActive: false,
      activeCandidateIds: ['wz_Deckenlampe'],
    });

    expect(customResidentsOff.residentIds).toEqual([]);
    expect(customResidentsOff.weatherOutdoorIds).toEqual([]);
    expect(customResidentsOff.pinnedIds).toEqual(['Nuki_Haustuer', 'rr_Alex']);
    expect(customResidentsOff.activeIds).toEqual([]);
  });

  it('excludes freezer, fridge, outdoor, and explicitly muted sensors from indoor climate alerts while keeping battery/offline alerts', () => {
    const payload: FhemJsonList2Response = {
      Results: [
        {
          Name: 'ku_Gefrierschrank',
          PossibleSets: '',
          Internals: { NAME: 'ku_Gefrierschrank', TYPE: 'LaCrosse', STATE: 'T: -18.4' },
          Readings: {
            temperature: { Value: '-18.4', Time: '2026-12-18 14:00:00' },
            humidity: { Value: '85', Time: '2026-12-18 14:00:00' },
            battery: { Value: 'low', Time: '2026-12-18 14:00:00' },
          },
          Attributes: { alias: 'Gefrierschrank', room: 'Küche' },
        },
        {
          Name: 'keller_TK_Truhe',
          PossibleSets: '',
          Internals: { NAME: 'keller_TK_Truhe', TYPE: 'MQTT2_DEVICE', STATE: 'T: -20.1' },
          Readings: {
            temperature: { Value: '-20.1', Time: '2026-12-18 14:00:00' },
          },
          Attributes: { alias: 'Freezer Basement', room: 'Keller' },
        },
        {
          Name: 'ku_Kuehlschrank',
          PossibleSets: '',
          Internals: { NAME: 'ku_Kuehlschrank', TYPE: 'MQTT2_DEVICE', STATE: 'T: 4.5' },
          Readings: {
            temperature: { Value: '4.5', Time: '2026-12-18 14:00:00' },
          },
          Attributes: { alias: 'Kühlschrank', room: 'Küche' },
        },
        {
          Name: 'LaCrosse_Aussen',
          PossibleSets: '',
          Internals: { NAME: 'LaCrosse_Aussen', TYPE: 'LaCrosse', STATE: 'T: 2.1' },
          Readings: {
            temperature: { Value: '2.1', Time: '2026-12-18 14:00:00' },
          },
          Attributes: { alias: 'Außentemperatur', room: 'Sensoren' },
        },
        {
          Name: 'LaCrosse_04',
          PossibleSets: '',
          Internals: { NAME: 'LaCrosse_04', TYPE: 'LaCrosse', STATE: 'T: -17.5' },
          Readings: {
            temperature: { Value: '-17.5', Time: '2026-12-18 14:00:00' },
            batteryPercent: { Value: '15', Time: '2026-12-18 14:00:00' },
          },
          Attributes: { alias: 'Sensor 04', room: 'Keller' },
        },
        {
          Name: 'sz_Klima',
          PossibleSets: '',
          Internals: { NAME: 'sz_Klima', TYPE: 'MQTT2_DEVICE', STATE: 'T: 11.2' },
          Readings: {
            temperature: { Value: '11.2', Time: '2026-12-18 14:00:00' },
          },
          Attributes: { alias: 'Schlafzimmer Sensor', room: 'Schlafzimmer' },
        },
      ],
    };

    const normalized = normalizeJsonList2(payload);
    expect(getNonIndoorClimateReason(normalized.devices.ku_Gefrierschrank)).toBe('cooling');
    expect(getNonIndoorClimateReason(normalized.devices.keller_TK_Truhe)).toBe('cooling');
    expect(getNonIndoorClimateReason(normalized.devices.ku_Kuehlschrank)).toBe('cooling');
    expect(getNonIndoorClimateReason(normalized.devices.LaCrosse_Aussen)).toBe('outdoor');
    expect(getNonIndoorClimateReason(normalized.devices.LaCrosse_04)).toBeNull();
    expect(getNonIndoorClimateReason(normalized.devices.sz_Klima)).toBeNull();

    // Without explicit mute: freezer/fridge/outdoor sensors are auto-excluded, while generic LaCrosse_04 and cold bedroom still alert
    const unmuted = detectHomeExceptions(normalized.devices);
    const unmutedClimateIds = unmuted
      .filter((e) => e.kind === 'climate')
      .map((e) => e.deviceName);
    expect(unmutedClimateIds).not.toContain('ku_Gefrierschrank');
    expect(unmutedClimateIds).not.toContain('keller_TK_Truhe');
    expect(unmutedClimateIds).not.toContain('ku_Kuehlschrank');
    expect(unmutedClimateIds).not.toContain('LaCrosse_Aussen');
    expect(unmutedClimateIds).toContain('LaCrosse_04');
    expect(unmutedClimateIds).toContain('sz_Klima');
    // Freezer low battery alert is preserved even though climate alerts are excluded
    expect(unmuted.some((e) => e.deviceName === 'ku_Gefrierschrank' && e.kind === 'battery')).toBe(true);

    // With explicit mute on generic LaCrosse_04 (case-insensitive): climate warning suppressed, battery alert still shown
    const muted = detectHomeExceptions(
      normalized.devices,
      undefined,
      undefined,
      ['lacrosse_04']
    );
    const mutedClimateIds = muted
      .filter((e) => e.kind === 'climate')
      .map((e) => e.deviceName);
    expect(mutedClimateIds).toEqual(['sz_Klima']);
    expect(muted.some((e) => e.deviceName === 'LaCrosse_04' && e.kind === 'battery')).toBe(true);
  });

  it('averages only thermostats in Indoor Climate overview by default and optionally includes all indoor sensors', () => {
    const payload: FhemJsonList2Response = {
      Results: [
        {
          Name: 'wz_Thermostat',
          PossibleSets: 'desired-temp:slider,5.0,0.5,30.0,1',
          Internals: { NAME: 'wz_Thermostat', TYPE: 'CUL_HM', STATE: 'T: 21.0' },
          Readings: {
            'measured-temp': { Value: '21.0', Time: '2026-12-26 10:00:00' },
            'desired-temp': { Value: '22.0', Time: '2026-12-26 10:00:00' },
            actuator: { Value: '45', Time: '2026-12-26 10:00:00' },
          },
          Attributes: { alias: 'Wohnzimmer Heizung', room: 'Wohnzimmer', genericDeviceType: 'thermostat' },
        },
        {
          Name: 'sz_Thermostat',
          PossibleSets: 'desired-temp:slider,5.0,0.5,30.0,1',
          Internals: { NAME: 'sz_Thermostat', TYPE: 'CUL_HM', STATE: 'T: 19.0' },
          Readings: {
            'measured-temp': { Value: '19.0', Time: '2026-12-26 10:00:00' },
            'desired-temp': { Value: '18.0', Time: '2026-12-26 10:00:00' },
            actuator: { Value: '0', Time: '2026-12-26 10:00:00' },
          },
          Attributes: { alias: 'Schlafzimmer Heizung', room: 'Schlafzimmer', genericDeviceType: 'thermostat' },
        },
        {
          Name: 'ku_KlimaSensor',
          PossibleSets: '',
          Internals: { NAME: 'ku_KlimaSensor', TYPE: 'MQTT2_DEVICE', STATE: 'T: 28.0' },
          Readings: {
            temperature: { Value: '28.0', Time: '2026-12-26 10:00:00' },
            humidity: { Value: '50', Time: '2026-12-26 10:00:00' },
          },
          Attributes: { alias: 'Küche Klimasensor', room: 'Küche' },
        },
        {
          Name: 'fl_TempSensor',
          PossibleSets: '',
          Internals: { NAME: 'fl_TempSensor', TYPE: 'LaCrosse', STATE: 'T: 24.0' },
          Readings: {
            temperature: { Value: '24.0', Time: '2026-12-26 10:00:00' },
          },
          Attributes: { alias: 'Flur Sensor', room: 'Flur' },
        },
        {
          Name: 'ku_Gefrierschrank',
          PossibleSets: '',
          Internals: { NAME: 'ku_Gefrierschrank', TYPE: 'LaCrosse', STATE: 'T: -18.0' },
          Readings: {
            temperature: { Value: '-18.0', Time: '2026-12-26 10:00:00' },
          },
          Attributes: { alias: 'Gefrierschrank', room: 'Küche' },
        },
        {
          Name: 'WS_Geschirrspueler',
          PossibleSets: '',
          Internals: {
            NAME: 'WS_Geschirrspueler',
            TYPE: 'HUEDevice',
            type: 'ZHAWater',
            modelid: 'lumi.sensor_wleak.aq1',
            STATE: 'Alarm: 0 Temperatur: 26',
          },
          Readings: {
            water: { Value: '0', Time: '2026-12-26 10:00:00' },
            temperature: { Value: '26', Time: '2026-12-26 10:00:00' },
          },
          Attributes: { alias: 'Wassersensor', room: 'Küche' },
        },
        {
          Name: 'ga_AussenSensor',
          PossibleSets: '',
          Internals: { NAME: 'ga_AussenSensor', TYPE: 'LaCrosse', STATE: 'T: 2.0' },
          Readings: {
            temperature: { Value: '2.0', Time: '2026-12-26 10:00:00' },
          },
          Attributes: { alias: 'Garten Sensor', room: 'Garten' },
        },
      ],
    };

    const normalized = normalizeJsonList2(payload);
    const visibleDevices = normalized.visibleDeviceIds
      .map((id) => normalized.devices[id])
      .filter(Boolean);

    // Default ('thermostats_only'): only wz_Thermostat (21.0) and sz_Thermostat (19.0) -> 20.0 °C
    const defaultOverview = computeIndoorClimateOverview({ visibleDevices });
    expect(defaultOverview.tempCount).toBe(2);
    expect(defaultOverview.avgTemp).toBeCloseTo(20.0, 5);
    expect(defaultOverview.heatingCount).toBe(1);

    // Explicit 'all_indoor_sensors': adds ku_KlimaSensor (28.0) and fl_TempSensor (24.0) -> 23.0 °C,
    // while still excluding freezer (-18.0), water leak sensor (26), and outdoor sensor (2.0)
    const allSensorsOverview = computeIndoorClimateOverview({
      visibleDevices,
      tempSource: 'all_indoor_sensors',
    });
    expect(allSensorsOverview.tempCount).toBe(4);
    expect(allSensorsOverview.avgTemp).toBeCloseTo(23.0, 5);
    expect(allSensorsOverview.heatingCount).toBe(1);

    // Respects climateAlertIgnoredDevices in both modes
    const mutedOverview = computeIndoorClimateOverview({
      visibleDevices,
      climateAlertIgnoredDevices: ['sz_Thermostat', 'ku_KlimaSensor'],
      tempSource: 'all_indoor_sensors',
    });
    expect(mutedOverview.tempCount).toBe(2);
    expect(mutedOverview.avgTemp).toBeCloseTo(22.5, 5);

    // Demo dataset: 3 thermostats by default (wz 21.4, bad 22.1, sz 18.2), 4 with ku_KlimaSensor (20.8)
    const demoNormalized = normalizeJsonList2(createDemoJsonList2());
    const demoVisible = demoNormalized.visibleDeviceIds
      .map((id) => demoNormalized.devices[id])
      .filter(Boolean);

    const demoThermostatsOnly = computeIndoorClimateOverview({
      visibleDevices: demoVisible,
    });
    expect(demoThermostatsOnly.tempCount).toBe(3);
    expect(demoThermostatsOnly.avgTemp).toBeCloseTo((21.4 + 22.1 + 18.2) / 3, 5);
    expect(demoThermostatsOnly.heatingCount).toBe(2);

    const demoAllIndoor = computeIndoorClimateOverview({
      visibleDevices: demoVisible,
      tempSource: 'all_indoor_sensors',
    });
    expect(demoAllIndoor.tempCount).toBe(4);
    expect(demoAllIndoor.avgTemp).toBeCloseTo(
      (21.4 + 22.1 + 18.2 + 20.8) / 4,
      5
    );
    expect(demoAllIndoor.heatingCount).toBe(2);
  });
});
