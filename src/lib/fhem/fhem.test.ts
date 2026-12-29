import { describe, expect, it } from 'vitest';
import type { FhemJsonList2Response } from '../../types/fhem';
import {
  formatDisplayUrl,
  formatVersionBadge,
  isSafeHttpUrl,
  normalizeBlindScaleMode,
  normalizeBooleanFlag,
  normalizeNameList,
} from '../../config/runtimeConfig';
import { parseKioskLaunchParams } from '../kiosk';
import { useDeviceStore } from '../../store/useDeviceStore';
import { createDemoJsonList2 } from './demoData';
import {
  getNonIndoorClimateReason,
  isWeatherOrOutdoorTempDevice,
} from './dashboard';
import { detectHomeExceptions } from './exceptions';
import {
  formatFritzLiveRate,
  formatFritzOsVersion,
  formatFritzUptime,
  getFritzSmartMeta,
  parseFritzMacClient,
} from './fritzSmart';
import { normalizeJsonList2 } from './normalizer';
import { parsePossibleSets } from './parsePossibleSets';
import {
  buildReadingsGroupMobileFields,
  decodeFhemHtmlText,
  evalSafeFhemPerl,
  getReadingsGroupMeta,
  getReadingsGroupValueColumnLabels,
  resolveDevStateIcon,
} from './readingsGroup';
import { computeVisibleInventory } from './visibility';
import {
  ALL_SENSOR_KINDS,
  ALL_WIDGET_TYPES,
  blindOpenPercentToRaw,
  classifyLightSceneTone,
  classifyWeatherCondition,
  classifyWidgetType,
  decodeLockState,
  detectSensorKind,
  dialOffsetToThermostatValue,
  formatLightSceneLabel,
  formatMediaDuration,
  formatShortDeviceName,
  getAscMeta,
  getBlindMeta,
  getButtonMeta,
  getDimmerMeta,
  getLampMeta,
  getLightSceneMeta,
  getLockMeta,
  getMultimediaMeta,
  getOpenContactInfo,
  getPresenceMeta,
  getSensorMeta,
  getSwitchMeta,
  getThermostatDeviation,
  getThermostatMeta,
  getWeatherMeta,
  getWidgetMqttSubscribeExample,
  lampKelvinToRawCt,
  parseAscShadingStatus,
  parseNukiLockActionEvent,
  parseWaterSensorState,
  PRESENCE_STATES,
  resolveBlindInversionOverride,
  resolveButtonDisplayMode,
  resolveEffectiveWidgetType,
  resolveThermostatDisplayMode,
  thermostatValueToDialAngle,
} from './widgetMapper';

describe('parsePossibleSets', () => {
  it('parses flags, sliders, colorpicker ranges, and enums', () => {
    const sets = parsePossibleSets(
      'off:noArg on:noArg toggle pct:slider,0,1,100 brightness:colorpicker,BRI,0,1,254 controlMode:auto,manual,boost'
    );

    expect(sets.off).toMatchObject({ name: 'off', type: 'flag' });
    expect(sets.on).toMatchObject({ name: 'on', type: 'flag' });
    expect(sets.toggle).toMatchObject({ name: 'toggle', type: 'flag' });
    expect(sets.pct).toMatchObject({
      name: 'pct',
      type: 'slider',
      min: 0,
      step: 1,
      max: 100,
    });
    expect(sets.brightness).toMatchObject({
      name: 'brightness',
      type: 'slider',
      min: 0,
      step: 1,
      max: 254,
    });
    expect(sets.controlMode).toMatchObject({
      name: 'controlMode',
      type: 'enum',
      options: ['auto', 'manual', 'boost'],
    });
  });

  it('converts Homematic numeric enum desired-temp lists into slider bounds', () => {
    const sets = parsePossibleSets(
      'desired-temp:on,off,5.0,5.5,6.0,21.0,21.5,30.0'
    );
    expect(sets['desired-temp']).toMatchObject({
      name: 'desired-temp',
      type: 'slider',
      min: 5,
      max: 30,
      step: 0.5,
    });
  });
});

describe('widgetMapper & normalizer', () => {
  it('auto-maps devices into switch, dimmer, thermostat, and sensor widgets', () => {
    const normalized = normalizeJsonList2(createDemoJsonList2());

    expect(normalized.devices.wz_Deckenlampe.widgetType).toBe('lamp');
    expect(normalized.devices.wz_Deckenlampe.category).toBe('lighting');
    expect(normalized.devices.wz_Stehlampe.widgetType).toBe('lamp');
    expect(normalized.devices.wz_Hue_Ambience.widgetType).toBe('lamp');
    expect(normalized.devices.wz_LightScene.widgetType).toBe('lightScene');
    expect(normalized.devices.wz_LightScene.category).toBe('lighting');
    expect(normalized.devices.ku_Arbeitslicht.widgetType).toBe('lamp');
    expect(normalized.devices.wz_Rollladen.widgetType).toBe('blind');
    expect(normalized.devices.wz_Rollladen.category).toBe('shading');
    expect(normalized.devices.sz_Raffstore.widgetType).toBe('blind');
    expect(normalized.devices.sz_Raffstore.category).toBe('shading');
    expect(normalized.devices.myASC.widgetType).toBe('asc');
    expect(normalized.devices.myASC.category).toBe('shading');
    expect(normalized.devices.rg_Klima.widgetType).toBe('readingsGroup');
    expect(normalized.devices.rg_Klima.category).toBe('climate');
    expect(normalized.devices.rg_Batterien.widgetType).toBe('readingsGroup');
    expect(normalized.devices.rg_Batterien.category).toBe('sensors');
    expect(normalized.devices.ga_Garagentor.widgetType).toBe('button');
    expect(normalized.devices.wz_Szenen.widgetType).toBe('button');
    expect(normalized.devices.Nuki_Haustuer.widgetType).toBe('lock');
    expect(normalized.devices.Nuki_Haustuer.category).toBe('security');
    expect(normalized.devices.wz_Thermostat.widgetType).toBe('thermostat');
    expect(normalized.devices.ku_Kaffeemaschine.widgetType).toBe('switch');
    expect(normalized.devices.ku_KlimaSensor.widgetType).toBe('sensor');
    expect(normalized.devices.wz_Fenster_Terrasse.widgetType).toBe('sensor');
    expect(normalized.devices.rgr_Residents.widgetType).toBe('presence');
    expect(normalized.devices.rgr_Residents.category).toBe('security');
    expect(normalized.devices.rr_Alex.widgetType).toBe('presence');
    expect(normalized.devices.rr_Alex.category).toBe('security');
    expect(normalized.devices.Wetter_Zuhause.widgetType).toBe('weather');
    expect(normalized.devices.Wetter_Zuhause.category).toBe('climate');
    expect(normalized.devices.ga_Wetterstation.widgetType).toBe('weather');
    expect(normalized.devices.wz_NestAudio.widgetType).toBe('multimedia');
    expect(normalized.devices.wz_NestAudio.category).toBe('media');
    expect(normalized.devices.Bose_Buero.widgetType).toBe('multimedia');
    expect(normalized.devices.Spotify_Home.widgetType).toBe('multimedia');
    expect(normalized.devices.Fritzbox_Home.widgetType).toBe('fritzSmart');
    expect(normalized.devices.Fritzbox_Home.category).toBe('other');
    expect(normalized.devices.di_counter_energy.widgetType).toBe('energy');
    expect(normalized.devices.di_counter_energy.category).toBe('power');
    expect(normalized.devices.di_counter_energy.isSystemDevice).toBe(false);
    expect(normalized.devices.MinolVerbrauch.widgetType).toBe('energy');
    expect(normalized.devices.MinolVerbrauch.category).toBe('power');

    // System devices are normalized in flat map but excluded from visibleDeviceIds and rooms
    expect(normalized.devices.mqttBroker.isSystemDevice).toBe(true);
    expect(normalized.devices.mqttGeneric.isSystemDevice).toBe(true);
    expect(normalized.visibleDeviceIds).not.toContain('mqttBroker');
    expect(normalized.rooms).not.toContain('System');
    expect(normalized.rooms).toContain('Wohnzimmer');
  });

  it('normalizes 0..254 brightness dimmers into percentage correctly', () => {
    const normalized = normalizeJsonList2(createDemoJsonList2());
    const dimmer = getDimmerMeta(normalized.devices.wz_Stehlampe);
    expect(dimmer.command).toBe('brightness');
    expect(dimmer.max).toBe(254);
    expect(dimmer.percent).toBe(Math.round((140 / 254) * 100));
  });

  it('extracts thermostat setpoint range, valve, and controlMode', () => {
    const normalized = normalizeJsonList2(createDemoJsonList2());
    const thermo = getThermostatMeta(normalized.devices.wz_Thermostat);
    expect(thermo.setpointCommand).toBe('desired-temp');
    expect(thermo.currentTemp).toBe(21.4);
    expect(thermo.targetTemp).toBe(22);
    expect(thermo.valvePercent).toBe(42);
    expect(thermo.modeOptions).toEqual(['auto', 'manual', 'boost']);
  });

  it('maps RESIDENTS, ROOMMATE, and GUEST devices to presence with all 6 states', () => {
    const normalized = normalizeJsonList2(createDemoJsonList2());

    const groupMeta = getPresenceMeta(normalized.devices.rgr_Residents);
    expect(groupMeta.state).toBe('home');
    expect(groupMeta.normalizedState).toBe('home');
    expect(groupMeta.isPresent).toBe(true);
    expect(groupMeta.isGroup).toBe(true);
    expect(groupMeta.residentsTotal).toBe(2);
    expect(groupMeta.residentsPresent).toBe(1);
    expect(groupMeta.residentsHome).toBe(1);
    expect(groupMeta.residentsAbsent).toBe(1);
    expect(groupMeta.states).toEqual([...PRESENCE_STATES]);

    const personMeta = getPresenceMeta(normalized.devices.rr_Alex);
    expect(personMeta.isGroup).toBe(false);
    expect(personMeta.mood).toBe('calm');
    expect(personMeta.states).toEqual([
      'home',
      'gotosleep',
      'asleep',
      'awoken',
      'absent',
      'gone',
    ]);

    // Also classifies by FHEM TYPE=GUEST or by PossibleSets alone (e.g. dummy/custom presence)
    expect(classifyWidgetType({}, {}, {}, 'GUEST')).toBe('presence');
    expect(
      classifyWidgetType(
        parsePossibleSets('state:home,absent,asleep'),
        {},
        {},
        'dummy'
      )
    ).toBe('presence');
    expect(
      classifyWidgetType(
        parsePossibleSets('home:noArg absent:noArg gone:noArg'),
        {},
        {},
        'ROOMMATE'
      )
    ).toBe('presence');
  });

  it('extracts weather metrics, compass wind, dew point, and multi-day forecast for FHEM Weather & PROPLANTA', () => {
    const normalized = normalizeJsonList2(createDemoJsonList2());

    const meta = getWeatherMeta(normalized.devices.Wetter_Zuhause);
    expect(meta.temperature).toBe(11.4);
    expect(meta.feelsLike).toBe(9.8);
    expect(meta.dewPoint).not.toBeNull();
    expect(meta.condition).toBe('Partly Cloudy');
    expect(meta.conditionKind).toBe('partly_cloudy');
    expect(meta.isNight).toBe(false);
    expect(meta.humidity).toBe(68);
    expect(meta.pressure).toBe(1018);
    expect(meta.pressureTrend).toBe('up');
    expect(meta.windSpeed).toBe(18);
    expect(meta.windGust).toBe(31);
    expect(meta.windDirectionDeg).toBe(315);
    expect(meta.windDirectionText).toBe('NW');
    expect(meta.visibilityKm).toBe(10);
    expect(meta.uvIndex).toBe(3);
    expect(meta.sunrise).toBe('07:48');
    expect(meta.sunset).toBe('16:41');
    expect(meta.supportsRefresh).toBe(true);
    expect(meta.forecast).toHaveLength(5);
    expect(meta.forecast[1]).toMatchObject({
      dayLabel: 'Fri',
      conditionKind: 'rain',
      tempMin: 6,
      tempMax: 11,
      rainChance: 75,
    });

    // Hardware weather station (no forecast) still computes dew point and formats lux
    const stationMeta = getWeatherMeta(normalized.devices.ga_Wetterstation);
    expect(stationMeta.temperature).toBe(6.4);
    expect(stationMeta.humidity).toBe(81);
    expect(stationMeta.pressure).toBe(1014);
    expect(stationMeta.illuminance).toBe(12400);
    expect(stationMeta.dewPoint).not.toBeNull();
    expect(stationMeta.forecast).toHaveLength(0);

    // PROPLANTA 0-based forecast & DWD weather warning classification
    const proplanta = normalizeJsonList2({
      Results: [
        {
          Name: 'Wetter_Proplanta',
          Internals: { NAME: 'Wetter_Proplanta', TYPE: 'PROPLANTA', STATE: 'T: 4.0 H: 85' },
          Readings: {
            temperature: { Value: '4.0', Time: '' },
            humidity: { Value: '85', Time: '' },
            wind: { Value: '24 km/h', Time: '' },
            warn_0_headline: { Value: 'Amtliche Warnung vor Windböen', Time: '' },
            fc0_date: { Value: '18.12.2026', Time: '' },
            fc0_tempMin: { Value: '1', Time: '' },
            fc0_tempMax: { Value: '6', Time: '' },
            fc0_weatherDay: { Value: 'leichter Regen', Time: '' },
            fc0_chOfRainDay: { Value: '80', Time: '' },
            fc1_date: { Value: '19.12.2026', Time: '' },
            fc1_tempMin: { Value: '-2', Time: '' },
            fc1_tempMax: { Value: '3', Time: '' },
            fc1_weatherDay: { Value: 'Schneefall', Time: '' },
            fc1_chOfRainDay: { Value: '65', Time: '' },
          },
          Attributes: { room: 'Wohnzimmer' },
        },
      ],
    });
    expect(proplanta.devices.Wetter_Proplanta.widgetType).toBe('weather');
    const propMeta = getWeatherMeta(proplanta.devices.Wetter_Proplanta);
    expect(propMeta.feelsLike).not.toBeNull();
    expect(propMeta.alertText).toBe('Amtliche Warnung vor Windböen');
    expect(propMeta.forecast).toHaveLength(2);
    expect(propMeta.forecast[0].conditionKind).toBe('rain');
    expect(propMeta.forecast[1].conditionKind).toBe('snow');

    // Weather device in an indoor room must never trigger indoor climate anomalies
    expect(detectHomeExceptions(proplanta.devices)).toHaveLength(0);

    // Bilingual EN/DE weather condition classification (including edge cases like "Meist bewölkt")
    expect(classifyWeatherCondition('Gewitter')).toBe('storm');
    expect(classifyWeatherCondition('Nebel')).toBe('fog');
    expect(classifyWeatherCondition('sonnig')).toBe('clear');
    expect(classifyWeatherCondition('Nieselregen')).toBe('drizzle');
    expect(classifyWeatherCondition('Meist bewölkt')).toBe('cloudy');
    expect(classifyWeatherCondition('Meist sonnig')).toBe('partly_cloudy');
    expect(classifyWeatherCondition('Wetter')).toBe('unknown');

    // Wind condition without direction (e.g. "Wind: 5 m/s") must not falsely parse "S" from "m/s"
    const unitOnlyWind = normalizeJsonList2({
      Results: [
        {
          Name: 'Wetter_UnitOnly',
          Internals: { NAME: 'Wetter_UnitOnly', TYPE: 'Weather', STATE: 'T: 10' },
          Readings: {
            temperature: { Value: '10', Time: '' },
            wind_condition: { Value: 'Wind: 5 m/s', Time: '' },
          },
          Attributes: {},
        },
      ],
    });
    const unitOnlyMeta = getWeatherMeta(unitOnlyWind.devices.Wetter_UnitOnly);
    expect(unitOnlyMeta.windSpeed).toBe(5);
    expect(unitOnlyMeta.windUnit).toBe('m/s');
    expect(unitOnlyMeta.windDirectionText).toBeNull();
  });

  it('classifies and normalizes roller blinds, inverted FHEM ROLLO, venetian tilt, and 3-button shutters', () => {
    const normalized = normalizeJsonList2(createDemoJsonList2());

    // Standard 0=closed / 100=open shutter with ASC metadata
    const wzBlind = getBlindMeta(normalized.devices.wz_Rollladen);
    expect(wzBlind.positionCommand).toBe('position');
    expect(wzBlind.supportsPosition).toBe(true);
    expect(wzBlind.isInverted).toBe(false);
    expect(wzBlind.openPercent).toBe(85);
    expect(wzBlind.closedPercent).toBe(15);
    expect(wzBlind.openCommand).toBe('on');
    expect(wzBlind.closeCommand).toBe('off');
    expect(wzBlind.stopCommand).toBe('stop');
    expect(wzBlind.nextDriveUp).toBe('07:30');
    expect(wzBlind.nextDriveDown).toBe('17:45');
    expect(wzBlind.lastDrive).toBe('sunrise');
    expect(blindOpenPercentToRaw(wzBlind, 75)).toBe(75);

    // Venetian blind with favorite ("my") and slat tilt slider
    const szBlind = getBlindMeta(normalized.devices.sz_Raffstore);
    expect(szBlind.openPercent).toBe(40);
    expect(szBlind.closedPercent).toBe(60);
    expect(szBlind.openCommand).toBe('open');
    expect(szBlind.closeCommand).toBe('close');
    expect(szBlind.stopCommand).toBe('stop');
    expect(szBlind.favoriteCommand).toBe('my');
    expect(szBlind.favoriteLabel).toBe('My');
    expect(szBlind.tiltCommand).toBe('tilt');
    expect(szBlind.tiltPercent).toBe(50);

    // FHEM ROLLO module: inverted scale (0 = open, 100 = closed) + drive motion detection
    const rollo = normalizeJsonList2({
      Results: [
        {
          Name: 'ku_Rollo',
          PossibleSets:
            'open:noArg closed:noArg half:noArg stop:noArg pct:0,10,20,30,40,50,60,70,80,90,100',
          Internals: { NAME: 'ku_Rollo', TYPE: 'ROLLO', STATE: 'drive-down' },
          Readings: {
            state: { Value: 'drive-down', Time: '' },
            pct: { Value: '70', Time: '' },
          },
          Attributes: { room: 'Küche' },
        },
      ],
    });
    expect(rollo.devices.ku_Rollo.widgetType).toBe('blind');
    expect(rollo.devices.ku_Rollo.category).toBe('shading');
    const rolloMeta = getBlindMeta(rollo.devices.ku_Rollo);
    expect(rolloMeta.isInverted).toBe(true);
    expect(rolloMeta.openPercent).toBe(30);
    expect(rolloMeta.closedPercent).toBe(70);
    expect(rolloMeta.motion).toBe('closing');
    expect(rolloMeta.openCommand).toBe('open');
    expect(rolloMeta.closeCommand).toBe('closed');
    expect(rolloMeta.stopCommand).toBe('stop');
    expect(blindOpenPercentToRaw(rolloMeta, 100)).toBe(0);
    expect(blindOpenPercentToRaw(rolloMeta, 0)).toBe(100);
    expect(blindOpenPercentToRaw(rolloMeta, 30)).toBe(70);

    // Homematic CUL_HM blindActuator: prefers on/off over incremental up/down, reads motor motion
    const hmBlind = normalizeJsonList2({
      Results: [
        {
          Name: 'hm_Rollo_Ost',
          PossibleSets: 'on:noArg off:noArg up:noArg down:noArg stop:noArg pct:slider,0,1,100',
          Internals: { NAME: 'hm_Rollo_Ost', TYPE: 'CUL_HM', STATE: '60' },
          Readings: {
            state: { Value: '60', Time: '' },
            pct: { Value: '60', Time: '' },
            motor: { Value: 'up:60', Time: '' },
          },
          Attributes: { subType: 'blindActuator', room: 'Büro' },
        },
      ],
    });
    expect(hmBlind.devices.hm_Rollo_Ost.widgetType).toBe('blind');
    const hmMeta = getBlindMeta(hmBlind.devices.hm_Rollo_Ost);
    expect(hmMeta.isInverted).toBe(false);
    expect(hmMeta.openCommand).toBe('on');
    expect(hmMeta.closeCommand).toBe('off');
    expect(hmMeta.motion).toBe('opening');

    // Simple 3-button blind without position slider (up / stop / down only)
    const simpleBlind = normalizeJsonList2({
      Results: [
        {
          Name: 'ga_Markise',
          PossibleSets: 'up:noArg stop:noArg down:noArg',
          Internals: { NAME: 'ga_Markise', TYPE: 'MQTT2_DEVICE', STATE: 'closed' },
          Readings: { state: { Value: 'closed', Time: '' } },
          Attributes: { room: 'Garten' },
        },
      ],
    });
    expect(simpleBlind.devices.ga_Markise.widgetType).toBe('blind');
    const simpleMeta = getBlindMeta(simpleBlind.devices.ga_Markise);
    expect(simpleMeta.supportsPosition).toBe(false);
    expect(simpleMeta.openPercent).toBe(0);
    expect(simpleMeta.openCommand).toBe('up');
    expect(simpleMeta.closeCommand).toBe('down');
    expect(simpleMeta.stopCommand).toBe('stop');

    // Configurable 100% = open vs 100% = closed overrides (global + per-device)
    expect(normalizeBlindScaleMode('closed')).toBe('100_closed');
    expect(normalizeBlindScaleMode('open')).toBe('100_open');
    expect(normalizeBlindScaleMode('auto')).toBe('auto');

    const invertedOverride = resolveBlindInversionOverride(
      'wz_Rollladen',
      'auto',
      { wz_Rollladen: '100_closed' }
    );
    expect(invertedOverride).toBe(true);
    const wzInverted = getBlindMeta(
      normalized.devices.wz_Rollladen,
      invertedOverride
    );
    expect(wzInverted.isInverted).toBe(true);
    expect(wzInverted.openPercent).toBe(15);
    expect(wzInverted.closedPercent).toBe(85);
    expect(blindOpenPercentToRaw(wzInverted, 100)).toBe(0);
    expect(blindOpenPercentToRaw(wzInverted, 0)).toBe(100);

    // Per-device override takes precedence over global default
    expect(
      resolveBlindInversionOverride('wz_Rollladen', '100_closed', {
        wz_Rollladen: '100_open',
      })
    ).toBe(false);

    // ASC summary table respects user blind scale overrides too
    const ascWithOverride = getAscMeta(
      normalized.devices.myASC,
      normalized.devices,
      {
        blindScaleDefault: 'auto',
        blindScaleOverrides: { wz_Rollladen: '100_closed' },
      }
    );
    expect(
      ascWithOverride.shutters.find((s) => s.name === 'wz_Rollladen')?.openPercent
    ).toBe(15);
  });

  it('evaluates FHEM readingsGroup DEF tables, regexes, FILTER, formatting, and commands', () => {
    const normalized = normalizeJsonList2(createDemoJsonList2());

    // 1. Custom header row + TYPE=CUL_HM climate overview (skips contact sensor with no temp readings)
    const klima = getReadingsGroupMeta(
      normalized.devices.rg_Klima,
      normalized.devices
    );
    expect(klima.headers).toEqual(['Gerät', 'Ist', 'Soll', 'Feuchte', 'Ventil']);
    expect(klima.matchedDeviceCount).toBe(3);
    const wzKlimaRow = klima.rows.find((r) => r.deviceName === 'wz_Thermostat');
    expect(wzKlimaRow?.cells.map((c) => c.displayValue)).toEqual([
      '21.4 °C',
      '22.0 °C',
      '48%',
      '42%',
    ]);

    // 2. Wildcard regex device & reading spec (.*:[Bb]attery,?batteryPercent)
    const batt = getReadingsGroupMeta(
      normalized.devices.rg_Batterien,
      normalized.devices
    );
    expect(batt.matchedDeviceCount).toBeGreaterThanOrEqual(4);
    const szBattRow = batt.rows.find((r) => r.deviceName === 'sz_Thermostat');
    expect(szBattRow?.cells[0]).toMatchObject({
      rawValue: 'low',
      tone: 'critical',
      isBadge: true,
    });
    expect(szBattRow?.cells[1]).toMatchObject({
      displayValue: '14%',
      tone: 'critical',
    });

    // 3. FILTER, valueFormat, mapping, sections, dividers, and clickable commands
    const customRg = normalizeJsonList2({
      Results: [
        ...createDemoJsonList2().Results,
        {
          Name: 'rg_Custom',
          PossibleSets: '',
          Internals: {
            NAME: 'rg_Custom',
            TYPE: 'readingsGroup',
            STATE: 'Initialized',
            DEF: '<Schalter>\nTYPE=MQTT2_DEVICE:FILTER=room=Küche:state,?power\n<hr>\nku_KlimaSensor:temperature,humidity,a:room',
          },
          Readings: { state: { Value: 'Initialized', Time: '' } },
          Attributes: {
            alias: 'Küche Übersicht',
            room: 'Küche',
            mapping: "{ 'ku_Arbeitslicht' => 'LED Arbeitsplatte' }",
            valueFormat: "{ power => '%.0f W' }",
            commands:
              "{ 'state.on' => 'set %DEVICE off', 'state.off' => 'set %DEVICE on' }",
          },
        },
      ],
    });
    const customMeta = getReadingsGroupMeta(
      customRg.devices.rg_Custom,
      customRg.devices
    );
    expect(customMeta.rows.some((r) => r.kind === 'section' && r.label === 'Schalter')).toBe(
      true
    );
    expect(customMeta.rows.some((r) => r.kind === 'divider')).toBe(true);
    const ledRow = customMeta.rows.find((r) => r.deviceName === 'ku_Arbeitslicht');
    expect(ledRow?.label).toBe('LED Arbeitsplatte');
    expect(ledRow?.cells[0].command).toEqual({
      deviceName: 'ku_Arbeitslicht',
      command: 'state',
      value: 'off',
    });
    expect(ledRow?.cells[1].displayValue).toBe('18 W');
    const klimaSensorRow = customMeta.rows.find(
      (r) => r.deviceName === 'ku_KlimaSensor' && r.cells.length === 3
    );
    expect(klimaSensorRow?.cells[2].displayValue).toBe('Küche');
  });

  it('evaluates real-world FHEM heating readingsGroup Perl blocks, HTML entities, parent @ redirects, icons, and dropdowns', () => {
    // 1. Safe Perl expression evaluation (reproduces the exact valueSuffix from FHEM heating readingsGroup)
    const perlSuffix =
      '{ return "" if( $VALUE eq "off");return "" if( $VALUE eq "on");return " °C"; }';
    expect(
      evalSafeFhemPerl(perlSuffix, {
        DEVICE: 'HM_Bad_Clima',
        READING: 'desired-temp',
        VALUE: '18.0',
        NUM: 18,
        ALIAS: 'Thermostat Bad',
        ROOM: 'Bad',
        STATE: 'T: 21.0',
      })
    ).toEqual({ evaluated: true, value: ' °C' });
    expect(
      evalSafeFhemPerl(perlSuffix, {
        DEVICE: 'HM_Bad_Clima',
        READING: 'desired-temp',
        VALUE: 'off',
        NUM: 0,
        ALIAS: 'Thermostat Bad',
        ROOM: 'Bad',
        STATE: 'off',
      })
    ).toEqual({ evaluated: true, value: '' });
    // Unsupported external Perl function falls back safely without leaking raw code
    expect(
      evalSafeFhemPerl('{ return MyCustomUtilsFunc($DEVICE); }', {
        DEVICE: 'HM_Bad_Clima',
        READING: 'desired-temp',
        VALUE: '18.0',
        NUM: 18,
        ALIAS: 'Thermostat Bad',
        ROOM: 'Bad',
        STATE: 'ok',
      })
    ).toEqual({ evaluated: false });

    // 2. HTML entity decoding & leading &nbsp; indentation
    expect(decodeFhemHtmlText('&nbsp;&nbsp;&nbsp;Thermostat Dachfenster')).toEqual({
      text: 'Thermostat Dachfenster',
      indentLevel: 1,
      isBold: false,
    });
    expect(decodeFhemHtmlText('<b>Thermostat Bad</b>')).toEqual({
      text: 'Thermostat Bad',
      indentLevel: 0,
      isBold: true,
    });

    // 3. Full Homematic heating readingsGroup end-to-end
    const heating = normalizeJsonList2({
      Results: [
        {
          Name: 'HM_WZ_WT',
          PossibleSets: '',
          Internals: { NAME: 'HM_WZ_WT', TYPE: 'CUL_HM', STATE: 'CMDs_done' },
          Readings: {
            batteryLevel: { Value: '2.6', Time: '' },
            'R-globalBtnLock': { Value: 'off', Time: '' },
          },
          Attributes: { alias: 'Wohnzimmer WT Parent', room: 'Wohnzimmer' },
        },
        {
          Name: 'HM_WZ_WT_Climate',
          PossibleSets: 'desired-temp:slider,5.0,0.5,30.0,1 controlMode:auto,manual,boost',
          Internals: { NAME: 'HM_WZ_WT_Climate', TYPE: 'CUL_HM', STATE: 'T: 21.1 desired: 20.0' },
          Readings: {
            'desired-temp': { Value: '20.0', Time: '' },
            'measured-temp': { Value: '21.1', Time: '' },
            controlMode: { Value: 'auto', Time: '' },
            tempListState: { Value: 'verified', Time: '' },
          },
          Attributes: { alias: 'Thermostat Wohnzimmer', room: 'Wohnzimmer' },
        },
        {
          Name: 'HM_WZ_TT',
          PossibleSets: '',
          Internals: { NAME: 'HM_WZ_TT', TYPE: 'CUL_HM', STATE: 'CMDs_done' },
          Readings: {
            batteryLevel: { Value: '2.6', Time: '' },
            'R-globalBtnLock': { Value: 'on', Time: '' },
          },
          Attributes: { alias: 'Dachfenster TT Parent', room: 'Wohnzimmer' },
        },
        {
          Name: 'HM_WZ_TT_Clima',
          PossibleSets: 'desired-temp:slider,5.0,0.5,30.0,1 controlMode:auto,manual,boost',
          Internals: { NAME: 'HM_WZ_TT_Clima', TYPE: 'CUL_HM', STATE: 'T: 21.2 desired: 20.0' },
          Readings: {
            'desired-temp': { Value: '20.0', Time: '' },
            'measured-temp': { Value: '21.2', Time: '' },
            ValvePosition: { Value: '0', Time: '' },
            controlMode: { Value: 'auto', Time: '' },
            tempListState: { Value: 'verified', Time: '' },
          },
          Attributes: {
            alias: '&nbsp;&nbsp;&nbsp;Thermostat Dachfenster',
            room: 'Wohnzimmer',
          },
        },
        {
          Name: 'Heizung_Main',
          PossibleSets: 'on:noArg off:noArg',
          Internals: { NAME: 'Heizung_Main', TYPE: 'dummy', STATE: 'on' },
          Readings: { state: { Value: 'on', Time: '' } },
          Attributes: { alias: 'Heizung', room: 'Wohnzimmer' },
        },
        {
          Name: 'readingsGroupInfoHeizung',
          PossibleSets: '',
          Internals: {
            NAME: 'readingsGroupInfoHeizung',
            TYPE: 'readingsGroup',
            STATE: 'Initialized',
            DEF: [
              '<%sani_heating>,<Soll>,<Soll neu>,<Ist>,<Ventil>,<Modus>,<Lock>,<Batterie>,<TempList State>',
              'HM_WZ_WT_Climate,HM_WZ_TT_Clima:desired-temp,<sollsetz>,measured-temp,?ValvePosition,controlMode,R-globalBtnLock@{$DEVICE=~s/_Clim.*$//r},batteryLevel@{$DEVICE=~s/_Clim.*$//r},tempListState',
              '<hr>',
              'Heizung_Main:<>,<>,<>,<>,<>,<>,state',
            ].join('\n'),
          },
          Readings: { state: { Value: 'Initialized', Time: '' } },
          Attributes: {
            alias: 'Übersicht Heizungsstatus der Wohnung',
            room: 'Wohnzimmer',
            notime: '1',
            commands:
              "{ 'readingsGroupInfoHeizung.sollsetz' => 'desired-temp:18.0,19.0,20.0,21.0,22.0', 'state.on' => 'set %DEVICE off', 'state.off' => 'set %DEVICE on' }",
            valueSuffix:
              "{ 'desired-temp' => '{ return \"\" if( $VALUE eq \"off\");return \"\" if( $VALUE eq \"on\");return \" °C\"; }', 'measured-temp' => ' °C', 'ValvePosition' => '{ return \" ($VALUE %)\" }', 'batteryLevel' => '{ return \" ($VALUE V)\" }' }",
            valueIcon:
              "{ 'ValvePosition' => '{ \"sani_heating_level_\" . (int($VALUE/10)*10) . \"@blue\" }', 'controlMode.auto' => 'sani_heating_automatic@orange', 'R-globalBtnLock.on' => 'secur_locked@red', 'R-globalBtnLock.off' => 'secur_open@green', 'batteryLevel' => '{ ($VALUE >= 2.7) ? \"measure_battery_100@green\" : \"measure_battery_50@yellow\" }', 'tempListState.verified' => 'sani_heating_temp@green', 'state.on' => 'general_an@red', 'state.off' => 'general_aus@gray' }",
            valueStyle:
              "{ 'measured-temp' => 'style=\"color:orangered\"' }",
            nameStyle: 'style="color:green;font-weight:bold"',
          },
        },
      ],
    });

    const meta = getReadingsGroupMeta(
      heating.devices.readingsGroupInfoHeizung,
      heating.devices
    );

    expect(meta.headerCells).toHaveLength(9);
    expect(meta.headerCells[0].icon?.name).toBe('sani_heating');
    expect(meta.headers.slice(1)).toEqual([
      'Soll',
      'Soll neu',
      'Ist',
      'Ventil',
      'Modus',
      'Lock',
      'Batterie',
      'TempList State',
    ]);
    expect(meta.matchedDeviceCount).toBe(3);
    expect(meta.rows.some((r) => r.kind === 'divider')).toBe(true);

    // Wall thermostat: clean "20.0 °C", interactive dropdown, colored temp, empty optional valve, unlocked icon
    const wtRow = meta.rows.find((r) => r.deviceName === 'HM_WZ_WT_Climate')!;
    expect(wtRow.label).toBe('Thermostat Wohnzimmer');
    expect(wtRow.nameStyle?.color).toBe('var(--accent-emerald)');
    expect(wtRow.cells[0].displayValue).toBe('20.0 °C');
    expect(wtRow.cells[1].select).toEqual({
      deviceName: 'HM_WZ_WT_Climate',
      command: 'desired-temp',
      currentValue: '20.0',
      options: ['18.0', '19.0', '20.0', '21.0', '22.0'],
    });
    expect(wtRow.cells[2].displayValue).toBe('21.1 °C');
    expect(wtRow.cells[2].style?.color).toBe('var(--accent-orange)');
    expect(wtRow.cells[3].isEmpty).toBe(true);
    expect(wtRow.cells[4].icon).toEqual({
      name: 'sani_heating_automatic',
      color: 'var(--accent-amber)',
    });
    expect(wtRow.cells[5].icon).toEqual({
      name: 'secur_open',
      color: 'var(--accent-emerald)',
    });
    expect(wtRow.cells[6].icon).toEqual({
      name: 'measure_battery_50',
      color: 'var(--accent-amber)',
    });
    expect(wtRow.cells[6].iconSuffix).toBe(' (2.6 V)');
    expect(wtRow.cells[7].icon?.name).toBe('sani_heating_temp');

    // Child radiator thermostat: indented label (no raw &nbsp;), valve icon + " (0 %)", locked icon
    const ttRow = meta.rows.find((r) => r.deviceName === 'HM_WZ_TT_Clima')!;
    expect(ttRow.label).toBe('Thermostat Dachfenster');
    expect(ttRow.indentLevel).toBe(1);
    expect(ttRow.cells[3].icon).toEqual({
      name: 'sani_heating_level_0',
      color: 'var(--accent-sky)',
    });
    expect(ttRow.cells[3].iconSuffix).toBe(' (0 %)');
    expect(ttRow.cells[5].icon).toEqual({
      name: 'secur_locked',
      color: 'var(--accent-rose)',
    });

    // Bottom Heizung switch row after <hr> divider with clickable AN icon
    const heizungRow = meta.rows.find((r) => r.deviceName === 'Heizung_Main')!;
    expect(heizungRow.label).toBe('Heizung');
    expect(heizungRow.cells[0].isEmpty).toBe(true);
    expect(heizungRow.cells[6].icon).toEqual({
      name: 'general_an',
      color: 'var(--accent-rose)',
    });
    expect(heizungRow.cells[6].command).toEqual({
      deviceName: 'Heizung_Main',
      command: 'state',
      value: 'off',
    });

    // 3b. Mobile stacked-card field extraction aligns column headers and skips empty spacer cells
    const mobileColumnLabels = getReadingsGroupValueColumnLabels(meta);
    expect(mobileColumnLabels).toEqual([
      'Soll',
      'Soll neu',
      'Ist',
      'Ventil',
      'Modus',
      'Lock',
      'Batterie',
      'TempList State',
    ]);
    const wtMobileFields = buildReadingsGroupMobileFields(wtRow, mobileColumnLabels);
    expect(wtMobileFields.map((f) => f.label)).toEqual([
      'Soll',
      'Soll neu',
      'Ist',
      'Modus',
      'Lock',
      'Batterie',
      'TempList State',
    ]);
    expect(wtMobileFields[0].cell.displayValue).toBe('20.0 °C');
    expect(wtMobileFields[1].cell.select?.command).toBe('desired-temp');

    const ttMobileFields = buildReadingsGroupMobileFields(ttRow, mobileColumnLabels);
    expect(ttMobileFields.map((f) => f.label)).toEqual([
      'Soll',
      'Soll neu',
      'Ist',
      'Ventil',
      'Modus',
      'Lock',
      'Batterie',
      'TempList State',
    ]);
    expect(ttMobileFields[3].cell.iconSuffix).toBe(' (0 %)');

    // Expanding colSpan headers & falling back to prettified reading names when headers are empty
    expect(
      getReadingsGroupValueColumnLabels({
        showDeviceNames: false,
        headerCells: [
          { label: 'Climate', colSpan: 2 },
          { label: 'Battery', colSpan: 1 },
        ],
      })
    ).toEqual(['Climate', 'Climate', 'Battery']);
    const fallbackFields = buildReadingsGroupMobileFields(wtRow, []);
    expect(fallbackFields[0].label).toBe('Target');
    expect(fallbackFields[2].label).toBe('Temp');

    // 4. Multi-row climate card with %1.f sprintf format, weather_humidity icon, and heterogeneous rows
    const climateCard = normalizeJsonList2({
      Results: [
        {
          Name: 'sz_KlimaSensor',
          PossibleSets: '',
          Internals: { NAME: 'sz_KlimaSensor', TYPE: 'MQTT2_DEVICE', STATE: 'T: 21.8 H: 54.4' },
          Readings: {
            temperature: { Value: '21.8', Time: '' },
            humidity: { Value: '54.4', Time: '' },
          },
          Attributes: { alias: 'Klimasensor Schlafzimmer', room: 'Schlafzimmer' },
        },
        {
          Name: 'readingsGroupTempLuftFeuchtigkeit',
          PossibleSets: '',
          Internals: {
            NAME: 'readingsGroupTempLuftFeuchtigkeit',
            TYPE: 'readingsGroup',
            STATE: 'Initialized',
            DEF: [
              'sz_KlimaSensor:<%temp_temperature>,<Temperatur>,temperature',
              'sz_KlimaSensor:<%weather_humidity>,<Luftfeuchtigkeit>,humidity',
            ].join('\n'),
          },
          Readings: { state: { Value: 'Initialized', Time: '' } },
          Attributes: {
            alias: 'Schlafzimmer Raum-Temperatur/Luftfeuchtigkeit',
            room: 'Schlafzimmer',
            valueFormat: "{ temperature => '%.1f °C', humidity => '%1.f %%' }",
          },
        },
      ],
    });
    const climateMeta = getReadingsGroupMeta(
      climateCard.devices.readingsGroupTempLuftFeuchtigkeit,
      climateCard.devices
    );
    // Heterogeneous multi-row key/value layout suppresses misleading row-1 inferred headers
    expect(climateMeta.showHeaders).toBe(false);
    expect(climateMeta.rows).toHaveLength(2);
    expect(climateMeta.rows[0].cells[0].icon?.name).toBe('temp_temperature');
    expect(climateMeta.rows[0].cells[1].displayValue).toBe('Temperatur');
    expect(climateMeta.rows[0].cells[2].displayValue).toBe('21.8 °C');
    expect(climateMeta.rows[1].cells[0].icon?.name).toBe('weather_humidity');
    expect(climateMeta.rows[1].cells[1].displayValue).toBe('Luftfeuchtigkeit');
    expect(climateMeta.rows[1].cells[2].displayValue).toBe('54 %');

    // 5. Exact real-world Homematic readingsGroupInfoHeizungsstatusWohnung with:
    //    - whole-block valueFormat mutating $VALUE for ValvePosition & batteryLevel (and falling through for others)
    //    - valueSuffix using concatenated `" (".ReadingsVal($DEVICE,$READING,0)." V)"`
    //    - valueStyle using `my $t=$VALUE; my $d=ReadingsVal($DEVICE,'desired-temp',0); $d=0 if(...);`
    //    - valueIcon with bare 6-char hex `@colors`, `sani_heating_calendar`, and `hourglass`
    //    - `<%hc_wht_regler>` header icon and `@ParentDevice` cross-device redirects
    const realHeating = normalizeJsonList2({
      Results: [
        {
          Name: 'HeizungsThermostatBadezimmer',
          PossibleSets: 'regSet',
          Internals: { NAME: 'HeizungsThermostatBadezimmer', TYPE: 'CUL_HM', STATE: 'CMDs_done' },
          Readings: {
            'R-btnLock': { Value: 'on', Time: '' },
            batteryLevel: { Value: '2.7', Time: '' },
          },
          Attributes: { alias: 'Thermostat Bad Parent', room: 'Heizung' },
        },
        {
          Name: 'HeizungsThermostatBadezimmer_Clima',
          PossibleSets: 'desired-temp:slider,5.0,0.5,30.0,1 controlMode:auto,manual,boost',
          Internals: { NAME: 'HeizungsThermostatBadezimmer_Clima', TYPE: 'CUL_HM', STATE: 'T: 21.0 desired: 18.0' },
          Readings: {
            'desired-temp': { Value: '18.0', Time: '' },
            'measured-temp': { Value: '21.0', Time: '' },
            ValvePosition: { Value: '0', Time: '' },
            controlMode: { Value: 'auto', Time: '' },
            R_tempList_State: { Value: 'verified', Time: '' },
          },
          Attributes: { alias: 'Thermostat Bad', room: 'Heizung' },
        },
        {
          Name: 'HeizungsThermostatWohnzimmer_1',
          PossibleSets: 'regSet',
          Internals: { NAME: 'HeizungsThermostatWohnzimmer_1', TYPE: 'CUL_HM', STATE: 'CMDs_done' },
          Readings: {
            'R-btnLock': { Value: 'off', Time: '' },
            batteryLevel: { Value: '2.6', Time: '' },
          },
          Attributes: { room: 'Heizung' },
        },
        {
          Name: 'HeizungsThermostatWohnzimmer_1_Clima',
          PossibleSets: 'desired-temp:slider,5.0,0.5,30.0,1 controlMode:auto,manual,boost',
          Internals: { NAME: 'HeizungsThermostatWohnzimmer_1_Clima', TYPE: 'CUL_HM', STATE: 'T: 18.5 desired: 20.0' },
          Readings: {
            'desired-temp': { Value: '20.0', Time: '' },
            'measured-temp': { Value: '18.5', Time: '' },
            ValvePosition: { Value: '42', Time: '' },
            controlMode: { Value: 'manual', Time: '' },
            R_tempList_State: { Value: 'incomplete', Time: '' },
          },
          Attributes: { alias: 'Thermostat Dachfenster', room: 'Heizung' },
        },
        {
          Name: 'WandthermostatWohnzimmer',
          PossibleSets: 'regSet',
          Internals: { NAME: 'WandthermostatWohnzimmer', TYPE: 'CUL_HM', STATE: 'CMDs_done' },
          Readings: {
            'R-btnLock': { Value: 'off', Time: '' },
            batteryLevel: { Value: '3', Time: '' },
          },
          Attributes: { room: 'Heizung' },
        },
        {
          Name: 'WandthermostatWohnzimmer_Climate',
          PossibleSets: 'desired-temp:slider,5.0,0.5,30.0,1 controlMode:auto,manual,boost',
          Internals: { NAME: 'WandthermostatWohnzimmer_Climate', TYPE: 'CUL_HM', STATE: 'T: 20.3 desired: 20.0' },
          Readings: {
            'desired-temp': { Value: '20.0', Time: '' },
            'measured-temp': { Value: '20.3', Time: '' },
            controlMode: { Value: 'auto', Time: '' },
            R_P1_tempList_State: { Value: 'verified', Time: '' },
          },
          Attributes: { alias: 'Thermostat Wohnzimmer', room: 'Heizung' },
        },
        {
          Name: 'readingsGroupInfoHeizungsstatusWohnung',
          PossibleSets: '',
          Internals: {
            NAME: 'readingsGroupInfoHeizungsstatusWohnung',
            TYPE: 'readingsGroup',
            STATE: 'Initialized',
            DEF: [
              '<%hc_wht_regler>,<Soll>,<Soll neu>,<Ist>,<Ventil>,<Modus>,<Lock>,<Batterie>,<>,<>,<TempList State> <>,<>',
              'HeizungsThermostatBadezimmer_Clima:desired-temp,<sollsetz>,measured-temp,ValvePosition,controlMode,R-btnLock@HeizungsThermostatBadezimmer,batteryLevel@HeizungsThermostatBadezimmer,<>,<>,R_tempList_State <>,<>',
              'WandthermostatWohnzimmer_Climate:desired-temp,<sollsetz>,measured-temp,<>,controlMode,R-btnLock@WandthermostatWohnzimmer,batteryLevel@WandthermostatWohnzimmer,<>,<>,R_P1_tempList_State <>,<>',
              'HeizungsThermostatWohnzimmer_1_Clima:desired-temp,<sollsetz>,measured-temp,ValvePosition,controlMode,R-btnLock@HeizungsThermostatWohnzimmer_1,batteryLevel@HeizungsThermostatWohnzimmer_1,<>,<>,R_tempList_State <>,<>',
            ].join('\n'),
          },
          Readings: {},
          Attributes: {
            alias: 'Übersicht Heizungsstatus der Wohnung',
            room: 'Heizung',
            commands:
              "{'readingsGroupInfoHeizungsstatusWohnung.sollsetz'=>'desired-temp:15.0,15.5,16.0,16.5,17.0,17.5,18.0,18.5,19.0,19.5,20.0,20.5,21.0',\"controlMode.manual\"=>\"set %DEVICE controlMode auto\",\"controlMode.auto\"=>\"set %DEVICE controlMode manual\",\"R-btnLock.on\"=>\"set %DEVICE regSet btnLock off\",\"R-btnLock.off\"=>\"set %DEVICE regSet btnLock on\"}",
            mapping:
              '{"HeizungsThermostatWohnzimmer_1_Clima" => "&nbsp;&nbsp;&nbsp;Thermostat Dachfenster"}',
            valueFormat:
              '{if($READING eq "ValvePosition" && $VALUE ne "0"){$VALUE = int($VALUE/10)*10}elsif($READING eq "batteryLevel"){if($VALUE>=3){$VALUE=100}elsif($VALUE>=2.7){$VALUE=75}elsif($VALUE>=2.5){$VALUE=50}elsif($VALUE>=2.2){$VALUE=25}else{$VALUE=0}}}',
            valueIcon:
              "{'controlMode.manual' => 'sani_heating_manual@795CFF','controlMode.auto' => 'sani_heating_automatic@FFC13A', 'controlMode.boost' => 'sani_heating_boost@FB0C02','R-btnLock.on'=>'secur_locked@F7301D','R-btnLock.off'=>'secur_open@0CFB0C','ValvePosition.0' => 'sani_heating_level_0@002AE0','ValvePosition.40' => 'sani_heating_level_40@E46C3C','batteryLevel.100'=>'measure_battery_100@0CFB0C','batteryLevel.75'=>'measure_battery_75@42BC0A','batteryLevel.50'=>'measure_battery_50@F5FF10','R_tempList_State.incomplete' => 'hourglass','R_tempList_State.verified' => 'sani_heating_calendar','R_P1_tempList_State.verified' => 'sani_heating_calendar'}",
            valueStyle:
              '{if ($READING eq "measured-temp") {my $t=$VALUE; my $d=ReadingsVal($DEVICE,\'desired-temp\',0); $d=0 if($d eq "on" or $d eq "off"); if($t-$d>=1) {\'style="color:rgb(251,63,11);"\'}elsif($t-$d<=-1) {\'style="color:rgb(79,58,251);"\'}else{\'style="color:rgb(12,251,12);"\'}}}',
            valueSuffix:
              '{"desired-temp"=>\'{ return "" if( $VALUE eq "off");return "" if( $VALUE eq "on"); return " °C";}\', "measured-temp"=>" °C", "ValvePosition"=>" (".ReadingsVal($DEVICE,$READING,0)." %)","valvePosition"=>" (".ReadingsVal($DEVICE,$READING,0)." %)", "batteryLevel"=>" (".ReadingsVal($DEVICE,$READING,0)." V)"}',
          },
        },
      ],
    });

    const realMeta = getReadingsGroupMeta(
      realHeating.devices.readingsGroupInfoHeizungsstatusWohnung,
      realHeating.devices
    );
    expect(realMeta.headerCells[0].icon?.name).toBe('hc_wht_regler');
    expect(realMeta.rows).toHaveLength(3);

    // Row 1: Thermostat Bad (Soll 18.0 °C, Ist 21.0 °C warm red, Ventil 0%, Auto, Locked, Battery 75% (2.7 V), Verified)
    const badRow = realMeta.rows[0];
    expect(badRow.cells[0].displayValue).toBe('18.0 °C');
    expect(badRow.cells[1].select?.currentValue).toBe('18.0');
    expect(badRow.cells[2].displayValue).toBe('21.0 °C');
    expect(badRow.cells[2].style?.color).toBe('rgb(251,63,11)');
    expect(badRow.cells[3].icon).toEqual({
      name: 'sani_heating_level_0',
      color: 'var(--thermo-cold-strong)',
    });
    expect(badRow.cells[3].iconSuffix).toBe(' (0 %)');
    expect(badRow.cells[4].icon).toEqual({
      name: 'sani_heating_automatic',
      color: '#FFC13A',
    });
    expect(badRow.cells[4].command).toEqual({
      deviceName: 'HeizungsThermostatBadezimmer_Clima',
      command: 'controlMode',
      value: 'manual',
    });
    expect(badRow.cells[5].icon).toEqual({
      name: 'secur_locked',
      color: '#F7301D',
    });
    expect(badRow.cells[5].command).toEqual({
      deviceName: 'HeizungsThermostatBadezimmer',
      command: 'regSet',
      value: 'btnLock off',
    });
    expect(badRow.cells[6].icon).toEqual({
      name: 'measure_battery_75',
      color: '#42BC0A',
    });
    expect(badRow.cells[6].iconSuffix).toBe(' (2.7 V)');
    expect(badRow.cells[9].icon?.name).toBe('sani_heating_calendar');

    // Row 2: Wall Thermostat Wohnzimmer (Ist 20.3 vs Soll 20.0 -> emerald green, Battery 100% (3 V), P1 verified)
    const wzWall = realMeta.rows[1];
    expect(wzWall.cells[0].displayValue).toBe('20.0 °C');
    expect(wzWall.cells[2].displayValue).toBe('20.3 °C');
    expect(wzWall.cells[2].style?.color).toBe('var(--accent-emerald)');
    expect(wzWall.cells[3].isEmpty).toBe(true);
    expect(wzWall.cells[5].icon).toEqual({
      name: 'secur_open',
      color: 'var(--accent-emerald)',
    });
    expect(wzWall.cells[6].icon).toEqual({
      name: 'measure_battery_100',
      color: 'var(--accent-emerald)',
    });
    expect(wzWall.cells[6].iconSuffix).toBe(' (3 V)');
    expect(wzWall.cells[9].icon?.name).toBe('sani_heating_calendar');

    // Row 3: Thermostat Dachfenster (Ist 18.5 vs Soll 20.0 -> blue, Ventil 42% -> level_40 + (42 %), Manual, Battery 50% (2.6 V), Incomplete -> hourglass)
    const dachRow = realMeta.rows[2];
    expect(dachRow.label).toBe('Thermostat Dachfenster');
    expect(dachRow.indentLevel).toBe(1);
    expect(dachRow.cells[2].displayValue).toBe('18.5 °C');
    expect(dachRow.cells[2].style?.color).toBe('var(--thermo-cold-strong)');
    expect(dachRow.cells[3].icon).toEqual({
      name: 'sani_heating_level_40',
      color: '#E46C3C',
    });
    expect(dachRow.cells[3].iconSuffix).toBe(' (42 %)');
    expect(dachRow.cells[4].icon).toEqual({
      name: 'sani_heating_manual',
      color: '#795CFF',
    });
    expect(dachRow.cells[6].icon).toEqual({
      name: 'measure_battery_50',
      color: 'var(--accent-amber)',
    });
    expect(dachRow.cells[6].iconSuffix).toBe(' (2.6 V)');
    expect(dachRow.cells[9].icon?.name).toBe('hourglass');
  });

  it('extracts AutoShuttersControl global toggles, config, and per-shutter summary table', () => {
    const normalized = normalizeJsonList2(createDemoJsonList2());
    const ascMeta = getAscMeta(normalized.devices.myASC, normalized.devices);

    expect(ascMeta.isEnabled).toBe(true);
    expect(ascMeta.toggles).toHaveLength(6);
    expect(ascMeta.toggles.find((t) => t.key === 'controlShading')?.isOn).toBe(true);
    expect(ascMeta.toggles.find((t) => t.key === 'hardLockOut')?.isOn).toBe(false);
    expect(ascMeta.astroModeMorning).toBe('REAL');
    expect(ascMeta.astroModeEvening).toBe('CIVIL');
    expect(ascMeta.residentsDev).toBe('rgr_Residents:state');
    expect(ascMeta.supportsRenewTimers).toBe(true);
    expect(ascMeta.supportsScanShutters).toBe(true);
    expect(ascMeta.supportsShutterEnableToggle).toBe(true);
    expect(ascMeta.totalShutters).toBe(2);
    expect(ascMeta.enabledCount).toBe(2);
    expect(ascMeta.shadingInCount).toBe(1);
    expect(ascMeta.windowOpenCount).toBe(1);

    const wzRow = ascMeta.shutters.find((s) => s.name === 'wz_Rollladen');
    expect(wzRow).toMatchObject({
      openPercent: 85,
      driveUp: '07:30',
      driveDown: '17:45',
      modeUp: 'always',
      shadingStatus: 'out',
      lastDrive: 'sunrise',
      windowOpen: true,
      antiFreeze: 'soft',
      ascEnabled: true,
    });

    const szRow = ascMeta.shutters.find((s) => s.name === 'sz_Raffstore');
    expect(szRow).toMatchObject({
      openPercent: 40,
      driveUp: '08:00',
      driveDown: '18:10',
      privacyDown: '17:30',
      modeUp: 'home',
      shadingStatus: 'in',
      lastDrive: 'shading in',
      partyMode: true,
      ascEnabled: true,
    });

    // Shading message parser handles all FHEM ASC phrasing variants
    expect(
      parseAscShadingStatus("INFO: current shading status is 'out' - next check in 5m")
    ).toBe('out');
    expect(
      parseAscShadingStatus("INFO: current shading status is 'in' - next check in 5m")
    ).toBe('in');
    expect(
      parseAscShadingStatus("INFO: current shading status is 'in reserved' - next check in 5m")
    ).toBe('in_reserved');
    expect(
      parseAscShadingStatus("INFO: current shading status is 'out reserved' - next check in 5m")
    ).toBe('out_reserved');
    expect(parseAscShadingStatus('INFO: shading was deactivated globally')).toBe('disabled');
    expect(parseAscShadingStatus('INFO: next check in 5m')).toBe('unknown');

    // Fallback shutter rows from ASC master readings when shutter is not in device map
    const fallbackOnly = getAscMeta(normalized.devices.myASC, {
      myASC: normalized.devices.myASC,
    });
    expect(fallbackOnly.totalShutters).toBe(2);
    expect(fallbackOnly.shutters.find((s) => s.name === 'wz_Rollladen')).toMatchObject({
      existsInStore: false,
      openPercent: 85,
      room: 'Wohnzimmer',
      nextAstroEvent: '17:45',
    });
  });

  it('hides configured rooms and individual devices across views and exceptions', () => {
    const normalized = normalizeJsonList2(createDemoJsonList2());

    // Add a multi-room device spanning Wohnzimmer & Garten to test partial room hiding
    const multiRoom = normalizeJsonList2({
      Results: [
        ...createDemoJsonList2().Results,
        {
          Name: 'multi_Sensor',
          PossibleSets: '',
          Internals: { NAME: 'multi_Sensor', TYPE: 'MQTT2_DEVICE', STATE: 'ok' },
          Readings: { temperature: { Value: '20.0', Time: '' } },
          Attributes: { alias: 'Multi Room', room: 'Wohnzimmer,Garten' },
        },
      ],
    });

    const filtered = computeVisibleInventory(
      multiRoom.devices,
      multiRoom.deviceIds,
      multiRoom.visibleDeviceIds,
      multiRoom.rooms,
      multiRoom.roomIndex,
      multiRoom.categoryIndex,
      {
        hiddenRooms: ['garten'],
        hiddenDevices: ['sz_Thermostat'],
      }
    );

    // Entire hidden room and its exclusive devices are removed
    expect(filtered.visibleRooms).not.toContain('Garten');
    expect(filtered.visibleDeviceIds).not.toContain('ga_Gartenpumpe');
    expect(filtered.visibleDeviceIds).not.toContain('Wetter_Zuhause');
    // Multi-room device remains visible in non-hidden room Wohnzimmer
    expect(filtered.visibleDeviceIds).toContain('multi_Sensor');
    expect(filtered.visibleRoomIndex.Wohnzimmer).toContain('multi_Sensor');
    // Individually hidden device is removed while its room stays visible
    expect(filtered.visibleRooms).toContain('Schlafzimmer');
    expect(filtered.visibleDeviceIds).not.toContain('sz_Thermostat');
    expect(filtered.visibleRoomIndex.Schlafzimmer).not.toContain('sz_Thermostat');
    expect(filtered.visibleRoomIndex.Schlafzimmer).toContain('sz_Nachttisch');

    // Exceptions exclude hidden rooms & hidden devices (ga_Gartenpumpe offline + sz_Thermostat low battery)
    const filteredExceptions = detectHomeExceptions(filtered.visibleDevicesMap);
    expect(filteredExceptions.some((e) => e.deviceName === 'ga_Gartenpumpe')).toBe(false);
    expect(filteredExceptions.some((e) => e.deviceName === 'sz_Thermostat')).toBe(false);

    // Runtime name list normalization deduplicates case-insensitively
    expect(normalizeNameList(' Garten, keller , GARTEN,  ')).toEqual(['Garten', 'keller']);
    expect(normalized.rooms.length).toBeGreaterThan(0);
  });

  it('extracts lamp dimming, color temperature (mired/kelvin), RGB, and effects', () => {
    const normalized = normalizeJsonList2(createDemoJsonList2());

    // Full RGB + CT + dimmable Hue lamp
    const hue = getLampMeta(normalized.devices.wz_Hue_Ambience);
    expect(hue.isOn).toBe(true);
    expect(hue.supportsDimming).toBe(true);
    expect(hue.brightnessCommand).toBe('pct');
    expect(hue.brightnessPercent).toBe(80);
    expect(hue.ctCommand).toBe('ct');
    expect(hue.ctUnit).toBe('mired');
    expect(hue.kelvin).toBe(Math.round(1_000_000 / 340));
    expect(lampKelvinToRawCt(hue, 2700)).toBe(Math.round(1_000_000 / 2700));
    expect(hue.rgbCommand).toBe('rgb');
    expect(hue.rgbHex).toBe('#FFB347');
    expect(hue.rgbUsesHash).toBe(false);
    expect(hue.effectCommand).toBe('effect');
    expect(hue.effectOptions).toEqual(['none', 'colorloop']);

    // Binary on/off lamp with energy metering
    const kitchenLamp = getLampMeta(normalized.devices.ku_Arbeitslicht);
    expect(kitchenLamp.isOn).toBe(true);
    expect(kitchenLamp.supportsDimming).toBe(false);
    expect(kitchenLamp.powerWatts).toBe(18.4);
    expect(kitchenLamp.energyKwh).toBe(12.45);

    // Non-lamp generic level actuator still classifies as dimmer
    const genericDimmer = classifyWidgetType(
      parsePossibleSets('on:noArg off:noArg pct:slider,0,1,100'),
      { pct: { value: '50', time: '' } },
      { alias: 'Lüfter Drehzahl' },
      'MQTT2_DEVICE'
    );
    expect(genericDimmer).toBe('dimmer');
  });

  it('supports manual widget type overrides across resolution, categories, and exceptions', () => {
    const normalized = normalizeJsonList2(createDemoJsonList2());

    // Example: a dimmer misclassified as a roller blind is overridden to 'dimmer'
    const overrides = { wz_Rollladen: 'dimmer' as const };
    expect(
      resolveEffectiveWidgetType(normalized.devices.wz_Rollladen, overrides)
    ).toBe('dimmer');

    const inventory = computeVisibleInventory(
      normalized.devices,
      normalized.deviceIds,
      normalized.visibleDeviceIds,
      normalized.rooms,
      normalized.roomIndex,
      normalized.categoryIndex,
      {
        hiddenRooms: [],
        hiddenDevices: [],
        widgetTypeOverrides: overrides,
      }
    );

    expect(inventory.visibleCategoryIndex.shading).not.toContain('wz_Rollladen');
    expect(inventory.visibleCategoryIndex.lighting).toContain('wz_Rollladen');

    // Overriding an indoor humid sensor to 'weather' suppresses indoor climate alerts
    const noBadHumidity = detectHomeExceptions(normalized.devices, {
      bad_Thermostat: 'weather',
    });
    expect(
      noBadHumidity.some(
        (e) => e.deviceName === 'bad_Thermostat' && e.kind === 'climate'
      )
    ).toBe(false);

    // Long device names are shortened for cards while leaving short names intact
    expect(formatShortDeviceName('Backofen_Sw', 18)).toBe('Backofen_Sw');
    expect(
      formatShortDeviceName('LichtschalterBadDeckenlampe_Sw_AutoActive', 18)
    ).toBe('LichtschalterBadD…');
    expect(
      formatShortDeviceName('LichtschalterBadDeckenlampe_Sw_AutoActive', 24)
    ).toBe('LichtschalterBadDeckenl…');
  });

  it('classifies momentary triggers, multi-button pads, and excludes sensor admin commands', () => {
    const normalized = normalizeJsonList2(createDemoJsonList2());

    // Single-action push button
    const garageMeta = getButtonMeta(normalized.devices.ga_Garagentor);
    expect(garageMeta.actions).toHaveLength(1);
    expect(garageMeta.actions[0]).toMatchObject({
      label: 'Trigger',
      command: 'state',
      value: 'trigger',
    });

    // Multi-action state enum pad
    const scenesMeta = getButtonMeta(normalized.devices.wz_Szenen);
    expect(scenesMeta.actions.map((a) => a.value)).toEqual([
      'Kino',
      'Entspannen',
      'Abendessen',
      'AllesAus',
    ]);
    expect(
      scenesMeta.actions.find((a) => a.value === 'Entspannen')?.isActive
    ).toBe(true);

    // Homematic remote push-button (press_short / press_long)
    const remote = normalizeJsonList2({
      Results: [
        {
          Name: 'hm_Taster_Flur',
          PossibleSets: 'press_short:noArg press_long:noArg',
          Internals: { NAME: 'hm_Taster_Flur', TYPE: 'CUL_HM', STATE: 'press_short' },
          Readings: { state: { Value: 'press_short', Time: '' } },
          Attributes: { room: 'Flur' },
        },
      ],
    });
    expect(remote.devices.hm_Taster_Flur.widgetType).toBe('button');
    const remoteMeta = getButtonMeta(remote.devices.hm_Taster_Flur);
    expect(remoteMeta.actions.map((a) => a.label)).toEqual([
      'Short Press',
      'Long Press',
    ]);

    // Named scene enum sends command='scene'
    const sceneDev = normalizeJsonList2({
      Results: [
        {
          Name: 'ls_Wohnzimmer',
          PossibleSets: 'scene:Movie,Relax',
          Internals: { NAME: 'ls_Wohnzimmer', TYPE: 'dummy', STATE: 'Movie' },
          Readings: { scene: { Value: 'Movie', Time: '' } },
          Attributes: {},
        },
      ],
    });
    expect(sceneDev.devices.ls_Wohnzimmer.widgetType).toBe('button');
    expect(getButtonMeta(sceneDev.devices.ls_Wohnzimmer).actions[0]).toMatchObject({
      command: 'scene',
      value: 'Movie',
      isActive: true,
    });

    // Read-only Homematic sensor with maintenance PossibleSets must stay 'sensor'
    const hmSensor = classifyWidgetType(
      parsePossibleSets('clear:readings,trigger getConfig:noArg statusRequest:noArg'),
      { temperature: { value: '20.5', time: '' } },
      {},
      'CUL_HM'
    );
    expect(hmSensor).toBe('sensor');

    // Manual override of a read-only device to button still provides a fallback Trigger action
    const fallbackMeta = getButtonMeta(normalized.devices.ku_KlimaSensor);
    expect(fallbackMeta.actions).toHaveLength(1);
    expect(fallbackMeta.actions[0].value).toBe('trigger');

    // Device with maintenance-only noArg sets (e.g. SIGNALduino `flash:textFieldNL reset:noArg`)
    // stays 'sensor' by default, but exposes 'Reset' instead of 'Trigger' when rendered as Button
    const signalDuinoPayload: FhemJsonList2Response = {
      Arg: 'SOCAT_signalDuino',
      Results: [
        {
          Name: 'SOCAT_signalDuino',
          PossibleSets: 'flash:textFieldNL reset:noArg',
          Internals: {
            NAME: 'SOCAT_signalDuino',
            TYPE: 'SIGNALduino',
            STATE: 'closed',
          },
          Readings: {
            ping: { Value: 'OK', Time: '2026-12-19 02:26:57' },
            state: { Value: 'closed', Time: '2026-12-21 06:51:04' },
          },
          Attributes: {
            mqttSubscribe:
              'state:stopic={"$base/set"} scene|preset|action:stopic={"$base/set/$name"}',
            room: 'EDV',
          },
        },
      ],
    };
    const signalDuino = normalizeJsonList2(signalDuinoPayload).devices.SOCAT_signalDuino;
    expect(signalDuino.possibleSets.flash).toMatchObject({
      name: 'flash',
      type: 'text',
      rawSpec: 'textFieldNL',
    });
    expect(signalDuino.possibleSets.reset).toMatchObject({
      name: 'reset',
      type: 'flag',
      rawSpec: 'noArg',
    });
    expect(signalDuino.widgetType).toBe('sensor');
    const resetBtnMeta = getButtonMeta(signalDuino);
    expect(resetBtnMeta.actions).toHaveLength(1);
    expect(resetBtnMeta.actions[0]).toMatchObject({
      label: 'Reset',
      command: 'state',
      value: 'reset',
    });
    expect(resetBtnMeta.toggleAction).toMatchObject({
      command: 'state',
      value: 'reset',
    });
    expect(resetBtnMeta.pressAction).toMatchObject({
      command: 'state',
      value: 'reset',
    });

    // Primary button actions keep maintenance flags like reset out of the normal button pad
    const remoteWithReset = normalizeJsonList2({
      Results: [
        {
          Name: 'hm_Taster_Reset',
          PossibleSets: 'press_short:noArg reset:noArg statusRequest:noArg',
          Internals: { NAME: 'hm_Taster_Reset', TYPE: 'CUL_HM', STATE: 'CMDs_done' },
          Readings: {},
          Attributes: {},
        },
      ],
    }).devices.hm_Taster_Reset;
    expect(getButtonMeta(remoteWithReset).actions.map((a) => a.value)).toEqual([
      'press_short',
    ]);

    // Service devices like gAssistant expose only safe lifecycle noArg actions
    // (reload, start, stop, restart) and exclude auth/setup/destructive commands
    const gAssistantPayload: FhemJsonList2Response = {
      Arg: 'gAssistant',
      Results: [
        {
          Name: 'gAssistant',
          PossibleSets:
            'authcode refreshToken createDefaultConfig:noArg clearCredentials:noArg unregister:noArg reload:noArg update start:noArg stop:noArg restart:noArg',
          Internals: {
            NAME: 'gAssistant',
            TYPE: 'gassistant',
            STATE: 'connected',
          },
          Readings: {
            'gassistant-fhem-connection': {
              Value: 'connected',
              Time: '2026-12-12 20:24:08',
            },
          },
          Attributes: {
            group: 'Assistant',
            icon: 'gassistant',
            room: 'EDV',
            stateFormat: 'gassistant-fhem-connection',
          },
        },
      ],
    };
    const gAssistant = normalizeJsonList2(gAssistantPayload).devices.gAssistant;
    expect(gAssistant.widgetType).toBe('button');
    const gAssistantMeta = getButtonMeta(gAssistant);
    expect(gAssistantMeta.actions.map((a) => a.value)).toEqual([
      'reload',
      'start',
      'stop',
      'restart',
    ]);
    expect(gAssistantMeta.actions.map((a) => a.label)).toEqual([
      'Reload',
      'Start',
      'Stop',
      'Restart',
    ]);
    expect(gAssistantMeta.actions.every((a) => a.command === 'state')).toBe(true);

    // Single toggle button mode resolves on/off toggling, explicit toggle, and scene cycling
    expect(resolveButtonDisplayMode('ku_Kaffeemaschine', 'actions')).toBe('actions');
    expect(resolveButtonDisplayMode('ku_Kaffeemaschine', 'toggle')).toBe('toggle');
    expect(
      resolveButtonDisplayMode('ku_Kaffeemaschine', 'actions', {
        ku_Kaffeemaschine: 'toggle',
      })
    ).toBe('toggle');

    const offBtnMeta = getButtonMeta(normalized.devices.ku_Kaffeemaschine);
    expect(offBtnMeta).toMatchObject({
      isBinary: true,
      isOn: false,
      toggleLabel: 'Off',
    });
    expect(offBtnMeta.toggleAction).toMatchObject({
      command: 'state',
      value: 'on',
    });

    const onBtnMeta = getButtonMeta(normalized.devices.bu_DeskPlug);
    expect(onBtnMeta).toMatchObject({
      isBinary: true,
      isOn: true,
      toggleLabel: 'On',
    });
    expect(onBtnMeta.toggleAction).toMatchObject({
      command: 'state',
      value: 'off',
    });

    // Multi-action pad cycles to next action in toggle mode
    expect(scenesMeta.isBinary).toBe(false);
    expect(scenesMeta.toggleLabel).toBe('Entspannen');
    expect(scenesMeta.toggleAction.value).toBe('Abendessen');

    // Simple press button mode resolves stateless momentary trigger command
    expect(
      resolveButtonDisplayMode('ga_Garagentor', 'actions', {
        ga_Garagentor: 'press',
      })
    ).toBe('press');
    expect(garageMeta.pressAction.value).toBe('trigger');
    expect(remoteMeta.pressAction.value).toBe('press_short');
    expect(offBtnMeta.pressAction.value).toBe('on');
    expect(fallbackMeta.pressAction.value).toBe('trigger');

    // Command transmission feedback transitions: sending -> sent -> confirmed on FHEM echo
    const devStore = useDeviceStore.getState();
    devStore.applyDiscovery(createDemoJsonList2(), 'live');
    const ts = Date.now();
    devStore.setDeviceCommandFeedback('ga_Garagentor', {
      status: 'sent',
      command: 'state',
      value: 'trigger',
      timestamp: ts,
    });
    expect(useDeviceStore.getState().commandFeedback.ga_Garagentor?.status).toBe(
      'sent'
    );
    // Even if FHEM echoes the same state value ("ready"), active feedback upgrades to 'confirmed'
    useDeviceStore.getState().updateReading('ga_Garagentor', 'state', 'ready');
    expect(useDeviceStore.getState().commandFeedback.ga_Garagentor?.status).toBe(
      'confirmed'
    );
    useDeviceStore.getState().clearDeviceCommandFeedback('ga_Garagentor', ts);
    expect(
      useDeviceStore.getState().commandFeedback.ga_Garagentor
    ).toBeUndefined();
  });

  it('decodes Nuki MQTT door lock states, actions, telemetry, and exceptions', () => {
    const normalized = normalizeJsonList2(createDemoJsonList2());
    const nuki = getLockMeta(normalized.devices.Nuki_Haustuer);

    expect(nuki.stateKind).toBe('locked');
    expect(nuki.stateLabel).toBe('Locked');
    expect(nuki.isLocked).toBe(true);
    expect(nuki.isMoving).toBe(false);
    expect(nuki.isJammed).toBe(false);
    expect(nuki.lockCommand).toBe('lock');
    expect(nuki.unlockCommand).toBe('unlock');
    expect(nuki.unlatchCommand).toBe('unlatch');
    expect(nuki.batteryPercent).toBe(84);
    expect(nuki.batteryCritical).toBe(false);
    expect(nuki.isConnected).toBe(true);
    expect(nuki.isServerConnected).toBe(true);
    expect(nuki.modeLabel).toBe('Door Mode');
    expect(nuki.lastActionLabel).toBe('Lock via MQTT');
    expect(nuki.firmware).toBe('4.2.8');
    expect(nuki.commandError).toBe(false);

    // Nuki numeric state decoding + textual lock states
    expect(decodeLockState('1').kind).toBe('locked');
    expect(decodeLockState('2').kind).toBe('unlocking');
    expect(decodeLockState('3').kind).toBe('unlocked');
    expect(decodeLockState('4').kind).toBe('locking');
    expect(decodeLockState('5').kind).toBe('unlatched');
    expect(decodeLockState('7').kind).toBe('unlatching');
    expect(decodeLockState('254').kind).toBe('jammed');
    expect(decodeLockState('unlocked').kind).toBe('unlocked');
    expect(parseNukiLockActionEvent('1,2,0,0,0')).toBe('Unlock via Button');
    expect(parseNukiLockActionEvent('3,171,0,0,0')).toBe('Unlatch via HomeKit');

    // Motor blocked, offline, and Nuki accessory battery critical exceptions
    const faultyNuki = normalizeJsonList2({
      Results: [
        {
          Name: 'Nuki_4CCB4EBF',
          PossibleSets: 'lock:noArg unlock:noArg unlatch:noArg',
          Internals: { NAME: 'Nuki_4CCB4EBF', TYPE: 'MQTT2_DEVICE', STATE: '254' },
          Readings: {
            state: { Value: '254', Time: '' },
            connected: { Value: 'false', Time: '' },
            batteryChargeState: { Value: '9', Time: '' },
            batteryCritical: { Value: 'true', Time: '' },
            keypadBatteryCritical: { Value: 'true', Time: '' },
            doorsensorBatteryCritical: { Value: 'true', Time: '' },
          },
          Attributes: { alias: 'Nuki Front Door', room: 'Flur' },
        },
      ],
    });
    expect(faultyNuki.devices.Nuki_4CCB4EBF.widgetType).toBe('lock');
    const ex = detectHomeExceptions(faultyNuki.devices);
    expect(ex.some((e) => e.id === 'Nuki_4CCB4EBF:alarm:jammed')).toBe(true);
    expect(ex.some((e) => e.id === 'Nuki_4CCB4EBF:offline')).toBe(true);
    expect(ex.some((e) => e.id === 'Nuki_4CCB4EBF:battery')).toBe(true);
    expect(ex.some((e) => e.id === 'Nuki_4CCB4EBF:battery:keypadBatteryCritical')).toBe(true);
    expect(ex.some((e) => e.id === 'Nuki_4CCB4EBF:battery:doorsensorBatteryCritical')).toBe(true);
  });

  it('parses native kiosk launch query parameters cleanly', () => {
    expect(parseKioskLaunchParams('')).toEqual({
      kiosk: false,
      room: null,
      category: null,
      view: null,
    });
    expect(parseKioskLaunchParams('?kiosk=1&room=Wohnzimmer')).toEqual({
      kiosk: true,
      room: 'Wohnzimmer',
      category: null,
      view: null,
    });
    expect(parseKioskLaunchParams('?kiosk=true&category=shading')).toEqual({
      kiosk: true,
      room: null,
      category: 'shading',
      view: null,
    });
    expect(parseKioskLaunchParams('?kiosk=yes&view=all&category=invalid')).toEqual({
      kiosk: true,
      room: null,
      category: null,
      view: 'all',
    });

    // Version badge formatting handles Containerfile versions, v-prefixed tags, and dev fallback
    expect(formatVersionBadge('0.0.12')).toBe('v0.0.12');
    expect(formatVersionBadge('v1.2.3')).toBe('v1.2.3');
    expect(formatVersionBadge('dev-0.0.12')).toBe('dev-0.0.12');
    expect(formatVersionBadge('')).toBe('dev');
    expect(formatVersionBadge(undefined)).toBe('dev');

    // URL validation and clean display formatting for About modal links
    expect(isSafeHttpUrl('https://www.cooltux.net')).toBe(true);
    expect(isSafeHttpUrl('https://github.com/CoolTuxNet/HomePulse')).toBe(true);
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpUrl('')).toBe(false);
    expect(formatDisplayUrl('https://www.cooltux.net/')).toBe('www.cooltux.net');
    expect(formatDisplayUrl('https://github.com/CoolTuxNet/HomePulse')).toBe(
      'github.com/CoolTuxNet/HomePulse'
    );

    // Boolean flag normalization for runtime env & /config.json flags (e.g. loginDemoModeEnabled)
    expect(normalizeBooleanFlag(undefined, true)).toBe(true);
    expect(normalizeBooleanFlag('', true)).toBe(true);
    expect(normalizeBooleanFlag(false, true)).toBe(false);
    expect(normalizeBooleanFlag('false', true)).toBe(false);
    expect(normalizeBooleanFlag('0', true)).toBe(false);
    expect(normalizeBooleanFlag('off', true)).toBe(false);
    expect(normalizeBooleanFlag('no', true)).toBe(false);
    expect(normalizeBooleanFlag('true', false)).toBe(true);
    expect(normalizeBooleanFlag('1', false)).toBe(true);
    expect(normalizeBooleanFlag('on', false)).toBe(true);
    expect(normalizeBooleanFlag('invalid', true)).toBe(true);
  });

  it('differentiates brightness, motion, door, window, and generic sensors with override support', () => {
    const normalized = normalizeJsonList2(createDemoJsonList2());

    // 1. Dedicated brightness sensor
    expect(normalized.devices.wz_Helligkeit.widgetType).toBe('sensor');
    const luxMeta = getSensorMeta(normalized.devices.wz_Helligkeit);
    expect(luxMeta).toMatchObject({
      kind: 'brightness',
      detectedKind: 'brightness',
      primaryValue: '640',
      primaryUnit: 'lx',
      luxValue: 640,
      luxLevelLabel: 'Bright',
      isTriggered: false,
    });
    expect(luxMeta.luxBarPercent).toBeGreaterThan(45);

    // 2. Motion detector with secondary lux reading prioritizes motion over brightness
    expect(normalized.devices.bu_Bewegung.widgetType).toBe('sensor');
    const motionMeta = getSensorMeta(normalized.devices.bu_Bewegung);
    expect(motionMeta).toMatchObject({
      kind: 'motion',
      detectedKind: 'motion',
      motionActive: true,
      isTriggered: true,
      primaryValue: 'Motion Detected',
      luxValue: 310,
    });
    expect(
      motionMeta.secondaryMetrics.some(
        (m) => m.kind === 'illuminance' && m.value === '310'
      )
    ).toBe(true);

    // 3. Door contact (alias "Terrassentür" takes precedence over name "wz_Fenster_Terrasse")
    const doorMeta = getSensorMeta(normalized.devices.wz_Fenster_Terrasse);
    expect(doorMeta).toMatchObject({
      kind: 'door',
      detectedKind: 'door',
      contactState: 'open',
      isTriggered: true,
      primaryValue: 'Open',
      tone: 'warn',
    });

    // 4. Window contact (tilted state)
    expect(normalized.devices.sz_Fenster.widgetType).toBe('sensor');
    const windowMeta = getSensorMeta(normalized.devices.sz_Fenster);
    expect(windowMeta).toMatchObject({
      kind: 'window',
      detectedKind: 'window',
      contactState: 'tilted',
      isTriggered: true,
      primaryValue: 'Tilted',
      tone: 'warn',
    });

    // 5. Generic multi-metric climate sensor stays generic
    const genericMeta = getSensorMeta(normalized.devices.ku_KlimaSensor);
    expect(genericMeta.kind).toBe('generic');
    expect(genericMeta.metrics).toHaveLength(3);

    // 6. Manual override allows reclassifying a misidentified sensor
    const overridden = getSensorMeta(
      normalized.devices.wz_Fenster_Terrasse,
      'window'
    );
    expect(overridden).toMatchObject({
      kind: 'window',
      detectedKind: 'door',
      primaryLabel: 'Window',
      contactState: 'open',
      primaryValue: 'Open',
    });

    // 7. Edge cases: high klx formatting, closed door, clear motion
    const custom = normalizeJsonList2({
      Results: [
        {
          Name: 'ga_Sonne_Lux',
          PossibleSets: '',
          Internals: { NAME: 'ga_Sonne_Lux', TYPE: 'MQTT2_DEVICE', STATE: '18500' },
          Readings: { illuminance: { Value: '18500', Time: '' } },
          Attributes: { alias: 'Sonnensensor' },
        },
        {
          Name: 'fl_Haustuer_Kontakt',
          PossibleSets: '',
          Internals: { NAME: 'fl_Haustuer_Kontakt', TYPE: 'CUL_HM', STATE: 'closed' },
          Readings: { state: { Value: 'closed', Time: '' } },
          Attributes: { alias: 'Haustür Kontakt', genericDeviceType: 'contact' },
        },
        {
          Name: 'fl_PIR',
          PossibleSets: '',
          Internals: { NAME: 'fl_PIR', TYPE: 'CUL_HM', STATE: 'noMotion' },
          Readings: { motion: { Value: 'noMotion', Time: '' } },
          Attributes: { alias: 'Flur Bewegungsmelder' },
        },
      ],
    });
    expect(detectSensorKind(custom.devices.ga_Sonne_Lux)).toBe('brightness');
    expect(getSensorMeta(custom.devices.ga_Sonne_Lux)).toMatchObject({
      primaryValue: '18.5',
      primaryUnit: 'klx',
      luxLevelLabel: 'Direct Sun',
    });
    expect(getSensorMeta(custom.devices.fl_Haustuer_Kontakt)).toMatchObject({
      kind: 'door',
      contactState: 'closed',
      isTriggered: false,
      primaryValue: 'Closed',
      tone: 'good',
    });
    expect(getSensorMeta(custom.devices.fl_PIR)).toMatchObject({
      kind: 'motion',
      motionActive: false,
      isTriggered: false,
      primaryValue: 'No Motion',
    });
    expect(ALL_SENSOR_KINDS.map((k) => k.value)).toEqual([
      'brightness',
      'motion',
      'door',
      'window',
      'water',
      'appliance',
      'generic',
    ]);
  });

  it('auto-detects HUEDevice/ZHAWater and generic water leak sensors with alarm exceptions and climate exclusion', () => {
    const dryPayload: FhemJsonList2Response = {
      Arg: 'WS_Geschirrspueler',
      Results: [
        {
          Name: 'WS_Geschirrspueler',
          PossibleSets:
            'statusRequest:noArg attrTemplate:?,Eurotronic_SPZB0001_Spirit_ZigBee,Generic_Multibutton_Remote,Xiaomi_Aqara_MCCGQ11LM_Window_Door_Sensor',
          Internals: {
            DEF: 'sensor 16  IODev=PhosconGw',
            NAME: 'WS_Geschirrspueler',
            STATE: 'Alarm: 0 Temperatur: 26',
            TYPE: 'HUEDevice',
            manufacturername: 'LUMI',
            modelid: 'lumi.sensor_wleak.aq1',
            type: 'ZHAWater',
            reachable: '1',
          },
          Readings: {
            IODev: { Value: 'PhosconGw', Time: '2026-12-12 20:24:03' },
            battery: { Value: '92', Time: '2026-12-20 13:17:20' },
            batteryPercent: { Value: '92', Time: '2026-12-20 13:17:20' },
            batteryState: { Value: 'ok', Time: '2023-06-28 11:39:04' },
            lastseen: { Value: '2026-12-20T12:17Z', Time: '2026-12-20 13:17:20' },
            reachable: { Value: '1', Time: '2026-12-20 13:17:20' },
            tampered: { Value: '0', Time: '2023-06-28 11:39:04' },
            temperature: { Value: '26', Time: '2026-01-18 08:50:05' },
            water: { Value: '0', Time: '2026-12-20 13:17:20' },
          },
          Attributes: {
            IODev: 'PhosconGw',
            alias: 'Wassersensor',
            group: 'Geschirrspüler',
            model: 'lumi.sensor_wleak.aq1',
            room: 'Küche',
            stateFormat: 'Alarm: water Temperatur: temperature',
          },
        },
        {
          Name: 'z2m_Waschkueche_Leck',
          PossibleSets: '',
          Internals: { NAME: 'z2m_Waschkueche_Leck', TYPE: 'MQTT2_DEVICE', STATE: 'true' },
          Readings: {
            water_leak: { Value: 'true', Time: '2026-12-20 13:20:00' },
            batteryPercent: { Value: '88', Time: '2026-12-20 13:20:00' },
          },
          Attributes: { alias: 'Waschküche Leck', room: 'Keller' },
        },
        {
          Name: 'hm_Keller_WDS',
          PossibleSets: '',
          Internals: { NAME: 'hm_Keller_WDS', TYPE: 'CUL_HM', STATE: 'damp' },
          Readings: {
            state: { Value: 'damp', Time: '2026-12-20 13:21:00' },
          },
          Attributes: { alias: 'Keller Wassermelder', model: 'HM-Sec-WDS-2', room: 'Keller' },
        },
        {
          Name: 'hw_Wasserzaehler',
          PossibleSets: '',
          Internals: { NAME: 'hw_Wasserzaehler', TYPE: 'MQTT2_DEVICE', STATE: '142.8' },
          Readings: {
            water: { Value: '142.8', Time: '2026-12-20 13:22:00' },
          },
          Attributes: { alias: 'Wasserzähler', room: 'Technik' },
        },
      ],
    };

    const normalized = normalizeJsonList2(dryPayload);
    const ws = normalized.devices.WS_Geschirrspueler;

    // 1. HUEDevice ZHAWater sensor must map to sensor (not lamp) and security category
    expect(ws.widgetType).toBe('sensor');
    expect(ws.category).toBe('security');
    expect(ws.internalsType).toBe('ZHAWater');
    expect(ws.internalsModelId).toBe('lumi.sensor_wleak.aq1');
    expect(detectSensorKind(ws)).toBe('water');
    expect(getNonIndoorClimateReason(ws)).toBe('water');
    expect(isWeatherOrOutdoorTempDevice(ws)).toBe(false);

    const dryMeta = getSensorMeta(ws);
    expect(dryMeta).toMatchObject({
      kind: 'water',
      detectedKind: 'water',
      kindLabel: 'Water Sensor',
      waterState: 'dry',
      waterDetected: false,
      isTriggered: false,
      primaryValue: 'Dry',
      tone: 'good',
    });
    expect(dryMeta.secondaryMetrics).toEqual([
      expect.objectContaining({
        key: 'temperature',
        label: 'Temp',
        value: '26.0',
        unit: '°C',
      }),
    ]);

    // Dry sensor with STATE "Alarm: 0 Temperatur: 26" must not raise false alarms
    expect(detectHomeExceptions({ WS_Geschirrspueler: ws })).toHaveLength(0);

    // 2. Live wet trigger on WS_Geschirrspueler surfaces critical alarm + Water Detected UI state
    const wsWet = {
      ...ws,
      readings: {
        ...ws.readings,
        water: { value: '1', time: '2026-12-20 13:30:00' },
      },
    };
    const wetMeta = getSensorMeta(wsWet);
    expect(wetMeta).toMatchObject({
      kind: 'water',
      waterState: 'wet',
      waterDetected: true,
      isTriggered: true,
      primaryValue: 'Water Detected',
      tone: 'alert',
    });
    const wetExceptions = detectHomeExceptions({ WS_Geschirrspueler: wsWet });
    expect(
      wetExceptions.some(
        (e) =>
          e.id === 'WS_Geschirrspueler:alarm:water' &&
          e.severity === 'critical' &&
          e.kind === 'alarm'
      )
    ).toBe(true);

    // 3. Active tamper reading alongside dry water reading surfaces Tamper chip and alarm
    const wsTampered = {
      ...ws,
      readings: {
        ...ws.readings,
        tampered: { value: '1', time: '2026-12-20 13:31:00' },
      },
    };
    expect(
      getSensorMeta(wsTampered).secondaryMetrics.some(
        (m) => m.key === 'tampered' && m.value === 'Alert' && m.tone === 'alert'
      )
    ).toBe(true);
    expect(
      detectHomeExceptions({ WS_Geschirrspueler: wsTampered }).some(
        (e) => e.id === 'WS_Geschirrspueler:alarm:tampered' && e.severity === 'critical'
      )
    ).toBe(true);

    // 4. Zigbee2MQTT water_leak & Homematic damp sensor states
    expect(getSensorMeta(normalized.devices.z2m_Waschkueche_Leck)).toMatchObject({
      kind: 'water',
      waterState: 'wet',
      waterDetected: true,
      primaryValue: 'Water Detected',
      tone: 'alert',
    });
    expect(getSensorMeta(normalized.devices.hm_Keller_WDS)).toMatchObject({
      kind: 'water',
      waterState: 'damp',
      waterDetected: true,
      isTriggered: true,
      primaryValue: 'Damp',
      tone: 'warn',
    });
    const dampEx = detectHomeExceptions({
      hm_Keller_WDS: normalized.devices.hm_Keller_WDS,
    });
    expect(
      dampEx.some(
        (e) =>
          e.id === 'hm_Keller_WDS:alarm:water' &&
          e.severity === 'warning' &&
          e.kind === 'alarm'
      )
    ).toBe(true);

    // 5. Numeric water meter reading is NOT misclassified as a binary water leak detector
    expect(parseWaterSensorState('142.8')).toBe('unknown');
    expect(parseWaterSensorState('Alarm: 0 Temperatur: 26')).toBe('dry');
    expect(parseWaterSensorState('Alarm: 1 Temperatur: 26')).toBe('wet');
    expect(parseWaterSensorState('dry (to VCCU)')).toBe('dry');
    expect(parseWaterSensorState('nass')).toBe('wet');
    expect(detectSensorKind(normalized.devices.hw_Wasserzaehler)).toBe('generic');

    // 6. Controllable HUEDevice lights remain classified as lamps
    const demoNormalized = normalizeJsonList2(createDemoJsonList2());
    expect(demoNormalized.devices.wz_Hue_Ambience.widgetType).toBe('lamp');

    // 7. Manual sensorKind override to 'water' moves category to 'security'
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
        sensorKindOverrides: { hw_Wasserzaehler: 'water' },
      }
    );
    expect(inv.visibleCategoryIndex.security).toContain('hw_Wasserzaehler');
  });

  it('auto-maps fhempy googlecast (NestaudioSteven) and AVR/TV multimedia devices with transport, volume, favorites, and TTS metadata', () => {
    const mediaPayload: FhemJsonList2Response = {
      Arg: 'NestaudioSteven',
      Results: [
        {
          Name: 'NestaudioSteven',
          PossibleSets:
            'authcode stop:noArg pause:noArg rewind:noArg skip:noArg quitApp:noArg play addToQueue playFavorite:1,2,3,4,5 volume:slider,0,1,100 seek next:noArg prev:noArg subtitles:on,off displayWebsite speak speakDisplay startApp startSpotify:noArg volUp:noArg volDown:noArg',
          Internals: {
            CASTNAME: 'Steven',
            DEF: 'googlecast "Steven"',
            FHEMPYTYPE: 'googlecast',
            NAME: 'NestaudioSteven',
            PYTHONTYPE: 'googlecast',
            STATE: 'online',
            TYPE: 'fhempy',
          },
          Readings: {
            app_id: { Value: '', Time: '2026-12-20 08:39:45' },
            cast_type: { Value: 'audio', Time: '2022-03-13 19:29:49' },
            connection: { Value: 'connected', Time: '2026-12-21 03:12:58' },
            display_name: { Value: '', Time: '2026-12-20 08:39:45' },
            mediaAlbum: { Value: '', Time: '2026-10-04 15:17:06' },
            mediaArtist: { Value: '', Time: '2026-10-04 15:17:06' },
            mediaCurrentPosPercent: { Value: '', Time: '2026-12-20 08:18:25' },
            mediaCurrentPosition: { Value: '', Time: '2026-12-20 08:18:25' },
            mediaDuration: { Value: '', Time: '2026-12-20 08:39:45' },
            mediaPlayerState: { Value: 'UNKNOWN', Time: '2026-12-20 08:39:45' },
            mediaTitle: { Value: '', Time: '2026-12-20 08:39:45' },
            model_name: { Value: 'Google Home Mini', Time: '2022-12-13 07:05:47' },
            mute: { Value: '0', Time: '2025-09-04 02:57:02' },
            state: { Value: 'online', Time: '2026-12-21 03:12:58' },
            status_text: { Value: '', Time: '2026-12-20 08:39:45' },
            volume: { Value: '40', Time: '2026-12-13 13:47:03' },
          },
          Attributes: {
            cmdIcon: 'pause:rc_PAUSE play:rc_PLAY',
            group: 'Media',
            icon: 'gassistant',
            room: 'Steven',
            webCmd: 'volume:play:pause',
            favorite_1: 'WDR 2',
            favorite_2: 'https://stream.example.org/radio.mp3',
          },
        },
        {
          Name: 'wz_DenonAVR',
          PossibleSets:
            'on:noArg off:noArg volume:slider,0,0.5,98 mute:on,off input:HDMI1,HDMI2,Spotify',
          Internals: { NAME: 'wz_DenonAVR', TYPE: 'DENON_AVR', STATE: 'on' },
          Readings: {
            state: { Value: 'on', Time: '2026-12-21 06:00:00' },
            power: { Value: 'on', Time: '2026-12-21 06:00:00' },
            volume: { Value: '49', Time: '2026-12-21 06:00:00' },
            mute: { Value: 'off', Time: '2026-12-21 06:00:00' },
            input: { Value: 'HDMI1', Time: '2026-12-21 06:00:00' },
          },
          Attributes: { alias: 'Denon AVR', room: 'Wohnzimmer' },
        },
      ],
    };

    const normalized = normalizeJsonList2(mediaPayload);
    const nest = normalized.devices.NestaudioSteven;

    // 1. NestaudioSteven must classify as multimedia (not blind/button) and media category
    expect(nest.widgetType).toBe('multimedia');
    expect(nest.category).toBe('media');
    expect(nest.internalsType).toBe('googlecast');

    const idleMeta = getMultimediaMeta(nest);
    expect(idleMeta).toMatchObject({
      playbackState: 'idle',
      stateLabel: 'Idle',
      deviceKind: 'speaker',
      isOnline: true,
      isPlaying: false,
      isActive: false,
      modelName: 'Google Home Mini',
      appName: null,
      title: null,
      artist: null,
      album: null,
      volumeCommand: 'volume',
      volumeMin: 0,
      volumeMax: 100,
      volumeRaw: 40,
      volumePercent: 40,
      volUpCommand: 'volUp',
      volDownCommand: 'volDown',
      muteCommand: null,
      isMuted: false,
      playCommand: 'play',
      pauseCommand: 'pause',
      stopCommand: 'stop',
      prevCommand: 'prev',
      nextCommand: 'next',
      startSpotifyCommand: 'startSpotify',
      quitAppCommand: 'quitApp',
      speakCommand: 'speak',
      favoriteCommand: 'playFavorite',
    });
    expect(idleMeta.favorites).toHaveLength(5);
    expect(idleMeta.favorites[0]).toMatchObject({ value: '1', label: 'WDR 2' });
    expect(idleMeta.favorites[1]).toMatchObject({
      value: '2',
      label: '2',
      tooltip: 'Favorite 2: https://stream.example.org/radio.mp3',
    });

    // 2. Active Spotify playback state, progress calculation, and duration formatting
    const nestPlaying = {
      ...nest,
      readings: {
        ...nest.readings,
        display_name: { value: 'Spotify', time: '2026-12-21 06:10:00' },
        mediaPlayerState: { value: 'PLAYING', time: '2026-12-21 06:10:00' },
        mediaTitle: { value: 'Bohemian Rhapsody', time: '2026-12-21 06:10:00' },
        mediaArtist: { value: 'Queen', time: '2026-12-21 06:10:00' },
        mediaAlbum: { value: 'A Night at the Opera', time: '2026-12-21 06:10:00' },
        mediaDuration: { value: '354', time: '2026-12-21 06:10:00' },
        mediaCurrentPosition: { value: '128', time: '2026-12-21 06:10:00' },
        mediaCurrentPosPercent: { value: '', time: '2026-12-21 06:10:00' },
      },
    };
    const playingMeta = getMultimediaMeta(nestPlaying);
    expect(playingMeta).toMatchObject({
      playbackState: 'playing',
      stateLabel: 'Playing',
      isPlaying: true,
      isActive: true,
      appName: 'Spotify',
      title: 'Bohemian Rhapsody',
      artist: 'Queen',
      album: 'A Night at the Opera',
      durationSec: 354,
      positionSec: 128,
      progressPercent: 36,
    });
    expect(formatMediaDuration(128)).toBe('2:08');
    expect(formatMediaDuration(354)).toBe('5:54');
    expect(formatMediaDuration(3725)).toBe('1:02:05');
    expect(formatMediaDuration(null)).toBeNull();

    // 3. Offline detection when connection drops
    const nestOffline = {
      ...nest,
      readings: {
        ...nest.readings,
        connection: { value: 'disconnected', time: '2026-12-21 06:15:00' },
      },
    };
    expect(getMultimediaMeta(nestOffline)).toMatchObject({
      playbackState: 'offline',
      stateLabel: 'Offline',
      isOnline: false,
    });

    // 4. Denon AVR receiver with power, non-100 volume range, mute, and input selector
    const avr = normalized.devices.wz_DenonAVR;
    expect(avr.widgetType).toBe('multimedia');
    expect(avr.category).toBe('media');
    const avrMeta = getMultimediaMeta(avr);
    expect(avrMeta).toMatchObject({
      deviceKind: 'avr',
      powerOnCommand: 'on',
      powerOffCommand: 'off',
      isPowerOn: true,
      volumeCommand: 'volume',
      volumeMax: 98,
      volumePercent: 50,
      muteCommand: 'mute',
      muteOnValue: 'on',
      muteOffValue: 'off',
      isMuted: false,
      inputCommand: 'input',
      inputs: ['HDMI1', 'HDMI2', 'Spotify'],
      currentInput: 'HDMI1',
    });

    // 5. FHEM mqttSubscribe example for multimedia
    expect(
      getWidgetMqttSubscribeExample('NestaudioSteven', 'multimedia', 'bare')
        .command
    ).toBe(
      'attr NestaudioSteven mqttSubscribe state:stopic={"$base/set"} volume|mute|playFavorite|preset|input|source|station|scene|startApp|transferPlayback|playPlaylistByName|search|speak|seek:stopic={"$base/set/$name"}'
    );
  });

  it('auto-maps FHEM LightScene devices with scene presets, tones, cycling/save commands, and DEF member resolution', () => {
    const demoNormalized = normalizeJsonList2(createDemoJsonList2());
    const ls = demoNormalized.devices.wz_LightScene;

    expect(ls.widgetType).toBe('lightScene');
    expect(ls.category).toBe('lighting');

    const meta = getLightSceneMeta(ls, demoNormalized.devices);
    expect(meta).toMatchObject({
      activeScene: 'Abend',
      activeSceneLabel: 'Abend',
      activeSceneIndex: 0,
      sceneCommand: 'scene',
      isOffScene: false,
      supportsNextPrev: true,
      nextCommand: 'nextScene',
      prevCommand: 'previousScene',
      supportsSave: true,
      saveCommand: 'save',
      supportsAllOff: false,
      followDevices: true,
      membersOnCount: 3,
    });
    expect(meta.scenes).toEqual([
      { name: 'Abend', label: 'Abend', isActive: true, tone: 'warm' },
      { name: 'AllesAus', label: 'Alles Aus', isActive: false, tone: 'off' },
      { name: 'Kino', label: 'Kino', isActive: false, tone: 'cinema' },
      { name: 'Tag', label: 'Tag', isActive: false, tone: 'bright' },
    ]);
    expect(meta.members.map((m) => m.name)).toEqual([
      'wz_Deckenlampe',
      'wz_Stehlampe',
      'wz_Hue_Ambience',
    ]);

    // Custom LightScene in Initialized state and AllOff state
    const customPayload: FhemJsonList2Response = {
      Results: [
        {
          Name: 'LightScene_Flur',
          PossibleSets:
            'scene:Evening,Night_Dim,Work save:Evening,Night_Dim,Work all',
          Internals: {
            NAME: 'LightScene_Flur',
            TYPE: 'LightScene',
            STATE: 'Initialized',
          },
          Readings: {
            state: { Value: 'Initialized', Time: '2026-12-21 08:00:00' },
          },
          Attributes: { alias: 'Flur Szenen', room: 'Flur' },
        },
      ],
    };
    const flurLs = normalizeJsonList2(customPayload).devices.LightScene_Flur;
    expect(flurLs.widgetType).toBe('lightScene');
    expect(flurLs.category).toBe('lighting');
    const initMeta = getLightSceneMeta(flurLs);
    expect(initMeta).toMatchObject({
      activeScene: null,
      activeSceneLabel: 'No active scene',
      isOffScene: false,
      supportsNextPrev: true,
      supportsSave: true,
      supportsAllOff: true,
      allCommand: 'all',
    });
    expect(initMeta.scenes.map((s) => [s.label, s.tone])).toEqual([
      ['Evening', 'warm'],
      ['Night Dim', 'night'],
      ['Work', 'bright'],
    ]);

    expect(classifyLightSceneTone('AllOff')).toBe('off');
    expect(formatLightSceneLabel('TV_Abend')).toBe('TV Abend');

    // Off-scene sets isOffScene = true
    const offLs = {
      ...ls,
      readings: {
        ...ls.readings,
        state: { value: 'AllesAus', time: '2026-12-21 08:10:00' },
      },
    };
    expect(getLightSceneMeta(offLs)).toMatchObject({
      activeScene: 'AllesAus',
      activeSceneLabel: 'Alles Aus',
      isOffScene: true,
    });

    // FHEM mqttSubscribe example for lightScene
    expect(
      getWidgetMqttSubscribeExample('wz_LightScene', 'lightScene', 'bare')
        .command
    ).toBe(
      'attr wz_LightScene mqttSubscribe state:stopic={"$base/set"} scene|save:stopic={"$base/set/$name"}'
    );
  });

  it('auto-maps FHEM FritzSmart (FritzboxMarkoHome) and FRITZBOX devices with WAN, WLAN, DECT, TAM, VPN, and MAC client telemetry', () => {
    const fritzPayload: FhemJsonList2Response = {
      Results: [
        {
          Name: 'FritzboxMarkoHome',
          PossibleSets:
            'checkAPIs:basic,full password update:noArg inActive:on,off reboot call dectRing ring tam callHandling phoneBookEntry macFilter:on,off enableVPNshare wlan:on,off guestWlan:on,off wlan2.4:on,off wlan5:on,off switchIPv4DNS:provider,other dect:on,off energyMode:default,eco dnsFilter:on,off,updNow,never rescanWLANneighbors:noArg',
          Internals: {
            DEF: '192.168.240.254',
            HOST: '192.168.240.254',
            MODEL: 'FRITZ!Box 7590 AX (UI)',
            MODEL_OS: '259.08.51',
            NAME: 'FritzboxMarkoHome',
            STATE: 'WLAN: on gWLAN: off',
            STATUS: 'active',
            TYPE: 'FritzSmart',
            WAN_ACCESS_TYPE: 'DSL',
          },
          Readings: {
            box_IPv6: { Value: 'off', Time: '2026-12-26 05:45:40' },
            box_dect: { Value: 'on', Time: '2026-12-26 05:45:40' },
            box_dns_over_tls: { Value: 'off', Time: '2026-12-26 05:45:40' },
            box_dsl_downStream: { Value: '232.989', Time: '2026-12-26 05:45:40' },
            box_dsl_upStream: { Value: '45.504', Time: '2026-12-26 05:45:40' },
            box_fwUpdate: { Value: '0', Time: '2026-12-26 05:45:40' },
            box_fwVersion: { Value: '259.08.51', Time: '2026-12-25 20:24:43' },
            box_guestWlan: { Value: 'off', Time: '2026-12-26 05:45:40' },
            box_guestWlanCount: { Value: '0', Time: '2026-12-26 05:45:40' },
            box_guestWlanRemain: { Value: '0', Time: '2026-12-26 05:45:40' },
            box_macFilter_active: { Value: 'on', Time: '2026-12-26 05:45:40' },
            box_meshRole: { Value: 'master', Time: '2026-12-26 05:45:40' },
            box_meshed: { Value: 'yes', Time: '2026-12-26 05:45:40' },
            box_oem: { Value: '7590 - 1und1', Time: '2026-12-25 20:24:43' },
            box_powerRate: { Value: '40', Time: '2026-12-26 05:45:40' },
            box_ppp_IPv4_Extern: { Value: '46.142.14.10', Time: '2026-12-26 05:45:40' },
            box_ppp_connect: { Value: 'Connected', Time: '2026-12-26 05:45:40' },
            box_ppp_last_connect_err: { Value: 'ERROR_NONE', Time: '2026-12-26 05:45:40' },
            box_ppp_uptimeConnect: { Value: '13338 sec = 0T 03:42:18', Time: '2026-12-26 05:45:40' },
            box_rateDown: { Value: '80.507', Time: '2026-12-26 05:45:40' },
            box_rateUp: { Value: '216.894', Time: '2026-12-26 05:45:40' },
            box_uptime: { Value: '2471340 sec = 28T 14:29:00', Time: '2026-12-26 05:45:40' },
            'box_wlanBand_2.4GHz_active': { Value: 'on', Time: '2026-12-26 05:45:40' },
            'box_wlanBand_2.4GHz_useable': { Value: 'yes', Time: '2026-12-26 05:45:40' },
            'box_wlanBand_5GHz_active': { Value: 'on', Time: '2026-12-26 05:45:40' },
            'box_wlanBand_5GHz_useable': { Value: 'yes', Time: '2026-12-26 05:45:40' },
            box_wlan_Count: { Value: '21', Time: '2026-12-26 05:45:40' },
            dect1: { Value: 'Wohnzimmer', Time: '2026-12-26 05:45:40' },
            dect1_NoRingTime: { Value: 'Mo-So 21:00-06:00', Time: '2026-12-26 05:45:40' },
            dect1_NoRingTimeFlags: { Value: 'off', Time: '2026-12-26 05:45:40' },
            dect1_fwVersion: { Value: '5.39', Time: '2026-12-26 05:45:40' },
            dect1_intern: { Value: '611', Time: '2026-12-26 05:45:40' },
            dect1_manufacturer: { Value: 'AVM', Time: '2026-12-26 05:45:40' },
            dect1_model: { Value: 'FRITZ!Fon C6', Time: '2026-12-26 05:45:40' },
            dect1_radio: { Value: 'Deutschlandfunk', Time: '2026-12-26 05:45:40' },
            mac_00_55_DA_54_56_C5: {
              Value: 'Nanoleaf-Light-Panels [landevice8232] (WLAN: 11 / 121 Mbit/s, RSSI: -43)  statIP:on',
              Time: '2026-12-26 05:45:40',
            },
            mac_04_B4_FE_8F_60_EA: {
              Value: 'fritz.box [landevice278]   statIP:off',
              Time: '2026-12-26 05:45:40',
            },
            mac_B8_27_EB_90_6B_5A: {
              Value: 'h-hmlangw [landevice4360] (LAN:2: 1 Gbit/s)  statIP:on',
              Time: '2026-12-26 05:45:40',
            },
            mac_DC_A6_32_23_28_F0: {
              Value: 'h-phoscongw [landevice118082996] (LAN:1: 1 Gbit/s)  statIP:on',
              Time: '2026-12-26 05:45:40',
            },
            retStat_lastReadout: {
              Value: '510 values captured in 54.21 s',
              Time: '2026-12-26 05:45:40',
            },
            retStat_lastReadoutError: {
              Value: 'Error: [285 | BlockingKill] Timeout reading Fritz!Smart Device data.',
              Time: '2026-12-26 05:43:41',
            },
            state: { Value: 'WLAN: on gWLAN: off', Time: '2026-12-26 05:45:40' },
            tam0: { Value: 'Anrufbeantworter', Time: '2026-12-26 05:45:40' },
            tam0_newMsg: { Value: '0', Time: '2026-12-26 05:45:40' },
            tam0_oldMsg: { Value: '0', Time: '2026-12-26 05:45:40' },
            tam0_state: { Value: 'on', Time: '2026-12-26 05:45:40' },
            vpn0_UID: { Value: 'vpnconnection6264', Time: '2026-12-26 05:45:40' },
            vpn0_access_type: { Value: 'Lan2Lan VPN', Time: '2026-12-26 05:45:40' },
            vpn0_activated: { Value: 'on', Time: '2026-12-26 05:45:40' },
            vpn0_name: { Value: 'VPN zu opnsense', Time: '2026-12-26 05:45:40' },
            vpn0_remote_ip: { Value: '65.108.239.174', Time: '2026-12-26 05:45:40' },
            vpn0_state: { Value: 'ready', Time: '2026-12-26 05:45:40' },
          },
          Attributes: {
            INTERVAL: '120',
            group: 'Fritzbox',
            room: 'EDV',
          },
        },
        {
          Name: 'LegacyFritz',
          PossibleSets: 'wlan:on,off guestWlan:on,off update:noArg',
          Internals: {
            NAME: 'LegacyFritz',
            TYPE: 'FRITZBOX',
            STATE: 'WLAN: off gWLAN: on',
          },
          Readings: {
            box_connect: { Value: '0', Time: '2026-12-26 05:45:40' },
            box_dsl_downStream: { Value: '100000', Time: '2026-12-26 05:45:40' },
            box_fwUpdate: { Value: '08.60', Time: '2026-12-26 05:45:40' },
            box_guestWlan: { Value: 'on', Time: '2026-12-26 05:45:40' },
            retStat_lastReadout: { Value: 'ok', Time: '2026-12-26 05:40:00' },
            retStat_lastReadoutError: { Value: 'Timeout error', Time: '2026-12-26 05:45:00' },
          },
          Attributes: { room: 'EDV' },
        },
      ],
    };

    const normalized = normalizeJsonList2(fritzPayload);
    const fritz = normalized.devices.FritzboxMarkoHome;
    expect(fritz.widgetType).toBe('fritzSmart');
    expect(fritz.category).toBe('other');
    expect(fritz.internalsModel).toBe('FRITZ!Box 7590 AX (UI)');
    expect(fritz.internalsHost).toBe('192.168.240.254');
    expect(fritz.internalsWanType).toBe('DSL');

    const meta = getFritzSmartMeta(fritz);
    expect(meta.model).toBe('FRITZ!Box 7590 AX (UI)');
    expect(meta.fritzOsLabel).toBe('FRITZ!OS 8.51');
    expect(meta.fwUpdateAvailable).toBe(false);
    expect(meta.host).toBe('192.168.240.254');
    expect(meta.wanAccessType).toBe('DSL');
    expect(meta.meshRole).toBe('master');
    expect(meta.wanConnected).toBe(true);
    expect(meta.externalIpv4).toBe('46.142.14.10');
    expect(meta.wanUptimeLabel).toBe('3h 42m');
    expect(meta.boxUptimeLabel).toBe('28d 14h');
    expect(meta.dslDownMbps).toBeCloseTo(232.989, 3);
    expect(meta.dslUpMbps).toBeCloseTo(45.504, 3);
    expect(meta.rateDownKbps).toBeCloseTo(80.507, 3);
    expect(meta.rateUpKbps).toBeCloseTo(216.894, 3);
    expect(meta.powerRatePercent).toBe(40);
    expect(meta.isWlanOn).toBe(true);
    expect(meta.isGuestWlanOn).toBe(false);
    expect(meta.wlanClientCount).toBe(21);
    expect(meta.lanClientCount).toBe(2);
    expect(meta.totalClientCount).toBe(4);
    expect(meta.readoutWarning).toBeNull(); // Newer successful readout suppresses stale error
    expect(meta.wanLastError).toBeNull();
    expect(meta.supportsUpdate).toBe(true);
    expect(meta.supportsReboot).toBe(true);
    expect(meta.supportsRescanWlan).toBe(true);

    expect(meta.toggles.map((t) => [t.key, t.isOn, t.controllable])).toEqual([
      ['wlan', true, true],
      ['guestWlan', false, true],
      ['wlan2.4', true, true],
      ['wlan5', true, true],
      ['dect', true, true],
      ['macFilter', true, true],
    ]);

    expect(meta.dectHandsets).toEqual([
      {
        index: '1',
        name: 'Wohnzimmer',
        model: 'FRITZ!Fon C6',
        manufacturer: 'AVM',
        intern: '611',
        fwVersion: '5.39',
        radio: 'Deutschlandfunk',
        noRingTime: 'Mo-So 21:00-06:00',
        noRingActive: false,
      },
    ]);

    expect(meta.tams).toEqual([
      {
        index: '0',
        name: 'Anrufbeantworter',
        isOn: true,
        newMessages: 0,
        oldMessages: 0,
        controllable: true,
      },
    ]);

    expect(meta.vpns).toEqual([
      {
        index: '0',
        name: 'VPN zu opnsense',
        uid: 'vpnconnection6264',
        accessType: 'Lan2Lan VPN',
        activated: true,
        state: 'ready',
        remoteIp: '65.108.239.174',
        controllable: true,
      },
    ]);

    // MAC client parser handles WLAN (with RSSI), LAN (with port), and local entries
    expect(
      parseFritzMacClient(
        'mac_00_55_DA_54_56_C5',
        'Nanoleaf-Light-Panels [landevice8232] (WLAN: 11 / 121 Mbit/s, RSSI: -43)  statIP:on'
      )
    ).toMatchObject({
      mac: '00:55:DA:54:56:C5',
      name: 'Nanoleaf-Light-Panels',
      connectionType: 'wlan',
      speedLabel: '11 / 121 Mbit/s',
      rssi: -43,
      signalQuality: 'excellent',
      staticIp: true,
    });
    expect(
      parseFritzMacClient(
        'mac_B8_27_EB_90_6B_5A',
        'h-hmlangw [landevice4360] (LAN:2: 1 Gbit/s)  statIP:on'
      )
    ).toMatchObject({
      mac: 'B8:27:EB:90:6B:5A',
      name: 'h-hmlangw',
      connectionType: 'lan',
      lanPort: 'LAN:2',
      speedLabel: '1 Gbit/s',
      rssi: null,
      staticIp: true,
    });

    // Formatting helpers
    expect(formatFritzOsVersion('259.08.51')).toBe('FRITZ!OS 8.51');
    expect(formatFritzUptime('2471340 sec = 28T 14:29:00')).toBe('28d 14h');
    expect(formatFritzUptime('13338 sec = 0T 03:42:18')).toBe('3h 42m');
    expect(formatFritzLiveRate(80.507)).toBe('81 kbit/s');
    expect(formatFritzLiveRate(12500)).toBe('12.5 Mbit/s');

    // Classic FRITZBOX compatibility: kbit/s sync conversion, disconnected WAN, update badge, active readout error
    const legacy = normalized.devices.LegacyFritz;
    expect(legacy.widgetType).toBe('fritzSmart');
    const legacyMeta = getFritzSmartMeta(legacy);
    expect(legacyMeta.wanConnected).toBe(false);
    expect(legacyMeta.dslDownMbps).toBeCloseTo(100, 3);
    expect(legacyMeta.fwUpdateAvailable).toBe(true);
    expect(legacyMeta.fwUpdateLabel).toBe('Update 08.60');
    expect(legacyMeta.isWlanOn).toBe(false);
    expect(legacyMeta.isGuestWlanOn).toBe(true);
    expect(legacyMeta.readoutWarning).toBe('Timeout error');

    // FHEM mqttSubscribe example for fritzSmart
    expect(
      getWidgetMqttSubscribeExample('FritzboxMarkoHome', 'fritzSmart', 'bare')
        .command
    ).toBe(
      'attr FritzboxMarkoHome mqttSubscribe state:stopic={"$base/set"} wlan|guestWlan|wlan2.4|wlan5|dect|macFilter|tam|enableVPNshare|energyMode|dnsFilter:stopic={"$base/set/$name"}'
    );
  });

  it('maps dishwasher and washing machine status indicators to appliance sensors with 3-state (on/dry/off) & devStateIcon support while keeping switches binary', () => {
    const appliancePayload: FhemJsonList2Response = {
      Results: [
        {
          Name: 'dummyGeschirrspuelerBetrieb',
          PossibleSets: 'on off',
          Internals: {
            NAME: 'dummyGeschirrspuelerBetrieb',
            STATE: 'dry',
            TYPE: 'dummy',
          },
          Readings: {
            state: { Value: 'dry', Time: '2026-12-25 09:55:41' },
          },
          Attributes: {
            alias: 'Betrieb',
            devStateIcon:
              "{\n ReadingsVal( $name, 'state', 0) eq 'on' ? '.:scene_dishwasher@orange'\n : ReadingsVal( $name, 'state', 0) eq 'dry' ? '.:Ventilator_wind@darkyellow'\n : '*.:scene_dishwasher@green'\n}",
            group: 'Geschirrspüler',
            room: 'GoogleAssistant,Küche',
            setList: 'on off',
            webCmd: ':',
          },
        },
        {
          Name: 'dummyWaschmaschineBetrieb',
          PossibleSets: 'on off',
          Internals: {
            NAME: 'dummyWaschmaschineBetrieb',
            STATE: 'off',
            TYPE: 'dummy',
          },
          Readings: {
            state: { Value: 'off', Time: '2026-12-19 17:16:42' },
          },
          Attributes: {
            alias: 'Betrieb',
            devStateIcon:
              "{ \n      ReadingsVal( $name, 'state', 0) eq 'on' ? '*.:scene_washing_machine@orange'\n    : '*.:scene_washing_machine@green'\n}",
            group: 'Waschmaschine',
            room: 'Badezimmer,GoogleAssistant',
            setList: 'on off',
            webCmd: ':',
          },
        },
        {
          Name: 'dummyStaticAppliance',
          PossibleSets: 'on off dry',
          Internals: { NAME: 'dummyStaticAppliance', STATE: 'dry', TYPE: 'dummy' },
          Readings: { state: { Value: 'dry', Time: '2026-12-25 10:00:00' } },
          Attributes: {
            devStateIcon:
              'on:scene_dishwasher@orange dry:Ventilator_wind@darkyellow .*:scene_dishwasher@green',
          },
        },
      ],
    };

    const normalized = normalizeJsonList2(appliancePayload);
    const dw = normalized.devices.dummyGeschirrspuelerBetrieb;
    const wm = normalized.devices.dummyWaschmaschineBetrieb;
    const st = normalized.devices.dummyStaticAppliance;

    // 1. Dishwasher status dummy (`webCmd: ':'` + devStateIcon) auto-maps to appliance sensor in 'dry' phase
    expect(dw.widgetType).toBe('sensor');
    expect(dw.category).toBe('sensors');
    expect(detectSensorKind(dw)).toBe('appliance');
    expect(getSensorMeta(dw)).toMatchObject({
      kind: 'appliance',
      appliancePhase: 'dry',
      applianceHasDryState: true,
      applianceStateLabel: 'DRY',
      applianceSubtitle: 'Drying phase',
      primaryValue: 'Drying',
      isTriggered: true,
      tone: 'warn',
    });
    expect(resolveDevStateIcon(dw)).toMatchObject({
      name: 'Ventilator_wind',
      color: 'var(--accent-gold)',
      rawColor: 'darkyellow',
    });

    // Dishwasher in 'on' phase -> scene_dishwasher@orange
    const dwOn = {
      ...dw,
      readings: { state: { value: 'on', time: '2026-12-25 10:01:00' } },
    };
    expect(getSensorMeta(dwOn)).toMatchObject({
      kind: 'appliance',
      appliancePhase: 'on',
      applianceHasDryState: true,
      applianceStateLabel: 'ON',
      applianceSubtitle: 'Dishwasher',
      primaryValue: 'Running',
      isTriggered: true,
      tone: 'warn',
    });
    expect(resolveDevStateIcon(dwOn)).toMatchObject({
      name: 'scene_dishwasher',
      color: 'var(--accent-amber)',
      rawColor: 'orange',
    });

    // Dishwasher in 'off' phase -> scene_dishwasher@green
    const dwOff = {
      ...dw,
      readings: { state: { value: 'off', time: '2026-12-25 10:30:00' } },
    };
    expect(getSensorMeta(dwOff)).toMatchObject({
      kind: 'appliance',
      appliancePhase: 'off',
      applianceHasDryState: true,
      applianceStateLabel: 'OFF',
      applianceSubtitle: 'Dishwasher',
      primaryValue: 'Ready',
      isTriggered: false,
      tone: 'good',
    });
    expect(resolveDevStateIcon(dwOff)).toMatchObject({
      name: 'scene_dishwasher',
      color: 'var(--accent-emerald)',
      rawColor: 'green',
    });

    // 2. Washing machine status dummy auto-maps to appliance sensor (2-state off / on)
    expect(wm.widgetType).toBe('sensor');
    expect(detectSensorKind(wm)).toBe('appliance');
    expect(getSensorMeta(wm)).toMatchObject({
      kind: 'appliance',
      appliancePhase: 'off',
      applianceHasDryState: false,
      applianceStateLabel: 'OFF',
      applianceSubtitle: 'Washing Machine',
      primaryValue: 'Ready',
      isTriggered: false,
      tone: 'good',
    });
    expect(resolveDevStateIcon(wm)).toMatchObject({
      name: 'scene_washing_machine',
      color: 'var(--accent-emerald)',
      rawColor: 'green',
    });

    const wmOn = {
      ...wm,
      readings: { state: { value: 'on', time: '2026-12-25 11:00:00' } },
    };
    expect(getSensorMeta(wmOn)).toMatchObject({
      kind: 'appliance',
      appliancePhase: 'on',
      applianceHasDryState: false,
      applianceStateLabel: 'ON',
      applianceSubtitle: 'Washing Machine',
      primaryValue: 'Running',
      isTriggered: true,
      tone: 'warn',
    });
    expect(resolveDevStateIcon(wmOn)).toMatchObject({
      name: 'scene_washing_machine',
      color: 'var(--accent-amber)',
      rawColor: 'orange',
    });

    // 3. Static devStateIcon rule matching + switch widget stays strictly binary when not webCmd=':'
    expect(st.widgetType).toBe('switch');
    expect(getSwitchMeta(st)).toMatchObject({
      isOn: false,
      onCommand: 'on',
      offCommand: 'off',
      stateValue: 'dry',
    });
    // When overridden to sensor, getSensorMeta detects appliance drying phase + static devStateIcon
    expect(getSensorMeta(st)).toMatchObject({
      kind: 'appliance',
      appliancePhase: 'dry',
      applianceHasDryState: true,
      applianceStateLabel: 'DRY',
      primaryValue: 'Drying',
    });
    expect(resolveDevStateIcon(st)).toMatchObject({
      name: 'Ventilator_wind',
      color: 'var(--accent-gold)',
      rawColor: 'darkyellow',
    });
  });

  it('supports custom per-device energy reading selection on sensors alongside the state reading', () => {
    const payload: FhemJsonList2Response = {
      Results: [
        {
          Name: 'hm_Spuelmaschine_Pwr',
          PossibleSets: '',
          Internals: { NAME: 'hm_Spuelmaschine_Pwr', STATE: 'on', TYPE: 'CUL_HM' },
          Readings: {
            state: { Value: 'on', Time: '2026-12-26 09:00:00' },
            power: { Value: '1842.6', Time: '2026-12-26 09:00:00' },
            energy: { Value: '14523.4', Time: '2026-12-26 09:00:00' },
            energy_kWh: { Value: '14.523', Time: '2026-12-26 09:00:00' },
            energy_wh: { Value: '350.4', Time: '2026-12-26 09:00:00' },
            custom_with_unit: { Value: '2.456 MWh', Time: '2026-12-26 09:00:00' },
            statSummary: {
              Value: 'Hour: 0.12 Day: 1.84',
              Time: '2026-12-26 09:00:00',
            },
          },
          Attributes: { alias: 'Spülmaschine Leistung', room: 'Küche' },
        },
        {
          Name: 'dummyGeschirrspuelerBetrieb',
          PossibleSets: 'on off',
          Internals: {
            NAME: 'dummyGeschirrspuelerBetrieb',
            STATE: 'dry',
            TYPE: 'dummy',
          },
          Readings: {
            state: { Value: 'dry', Time: '2026-12-26 09:00:00' },
            Verbrauch_Zyklus: { Value: '1.184', Time: '2026-12-26 09:00:00' },
          },
          Attributes: {
            alias: 'Betrieb',
            devStateIcon:
              'on:scene_dishwasher@orange dry:Ventilator_wind@darkyellow .*:scene_dishwasher@green',
            group: 'Geschirrspüler',
            room: 'Küche',
            webCmd: ':',
          },
        },
        {
          Name: 'meterStateOnly',
          PossibleSets: '',
          Internals: { NAME: 'meterStateOnly', STATE: '142.85', TYPE: 'dummy' },
          Readings: {
            state: { Value: '142.85', Time: '2026-12-26 09:00:00' },
          },
          Attributes: { alias: 'Zähler', room: 'Keller' },
        },
      ],
    };

    const normalized = normalizeJsonList2(payload);
    const pwr = normalized.devices.hm_Spuelmaschine_Pwr;
    const dw = normalized.devices.dummyGeschirrspuelerBetrieb;
    const meter = normalized.devices.meterStateOnly;

    // 1. Default behavior uses `energy` without overriding
    const autoMeta = getSensorMeta(pwr, 'generic');
    expect(autoMeta.metrics.find((m) => m.kind === 'energy')).toMatchObject({
      key: 'energy',
      value: '14523.40',
      unit: 'kWh',
    });

    // 2. Custom `energy_kWh` replaces `energy` AND preserves `state` alongside it
    const customKwhMeta = getSensorMeta(pwr, 'generic', 'energy_kWh');
    expect(customKwhMeta.metrics[0]).toMatchObject({
      key: 'state',
      label: 'State',
      value: 'on',
    });
    expect(customKwhMeta.metrics.find((m) => m.kind === 'energy')).toMatchObject({
      key: 'energy_kWh',
      label: 'Energy',
      sublabel: 'energy_kWh',
      value: '14.52',
      unit: 'kWh',
    });
    expect(customKwhMeta.metrics.some((m) => m.key === 'energy')).toBe(false);

    // 3. Unit inference from reading key (`_wh` -> Wh), explicit value unit (`MWh`), and verbatim multi-token text
    expect(
      getSensorMeta(pwr, 'generic', 'energy_wh').metrics.find(
        (m) => m.kind === 'energy'
      )
    ).toMatchObject({ value: '350', unit: 'Wh' });
    expect(
      getSensorMeta(pwr, 'generic', 'custom_with_unit').metrics.find(
        (m) => m.kind === 'energy'
      )
    ).toMatchObject({ value: '2.46', unit: 'MWh' });
    expect(
      getSensorMeta(pwr, 'generic', 'statSummary').metrics.find(
        (m) => m.kind === 'energy'
      )
    ).toMatchObject({ value: 'Hour: 0.12 Day: 1.84', unit: undefined });

    // 4. Appliance sensor keeps its drying state hero AND surfaces the selected custom energy reading in secondaryMetrics
    const dwMeta = getSensorMeta(dw, undefined, 'Verbrauch_Zyklus');
    expect(dwMeta).toMatchObject({
      kind: 'appliance',
      appliancePhase: 'dry',
      primaryValue: 'Drying',
    });
    expect(dwMeta.secondaryMetrics).toContainEqual(
      expect.objectContaining({
        key: 'Verbrauch_Zyklus',
        label: 'Energy',
        sublabel: 'Verbrauch_Zyklus',
        value: '1.18',
        unit: 'kWh',
        kind: 'energy',
      })
    );

    // 5. Selecting `state` itself as the energy reading formats it cleanly without a duplicate State tile
    const stateEnergyMeta = getSensorMeta(meter, 'generic', 'state');
    expect(stateEnergyMeta.metrics).toHaveLength(1);
    expect(stateEnergyMeta.metrics[0]).toMatchObject({
      key: 'state',
      label: 'Energy',
      value: '142.85',
      unit: 'kWh',
      kind: 'energy',
    });
  });

  it('builds widget-typical FHEM mqttSubscribe examples for every widget type', () => {
    for (const widget of ALL_WIDGET_TYPES) {
      const bare = getWidgetMqttSubscribeExample('my_Dev', widget.value, 'bare');
      const stateStyle = getWidgetMqttSubscribeExample(
        'my_Dev',
        widget.value,
        'state'
      );
      expect(bare.snippet).toContain('my_Dev');
      expect(bare.description.length).toBeGreaterThan(0);

      if (widget.value === 'sensor' || widget.value === 'readingsGroup') {
        expect(bare.command).toBeNull();
        expect(stateStyle.command).toBeNull();
      } else {
        expect(bare.command).toContain('attr my_Dev mqttSubscribe');
        expect(stateStyle.command).toContain('attr my_Dev mqttSubscribe');
        if (widget.value !== 'thermostat' && widget.value !== 'weather') {
          expect(bare.command).toContain('state:stopic={"$base/set"}');
          expect(stateStyle.command).toContain('state:stopic={"$base/set/state"}');
        }
      }
    }

    expect(
      getWidgetMqttSubscribeExample('wz_Deckenlampe', 'lamp', 'bare').command
    ).toBe(
      'attr wz_Deckenlampe mqttSubscribe state:stopic={"$base/set"} pct|brightness|ct|rgb|effect:stopic={"$base/set/$name"}'
    );
    expect(
      getWidgetMqttSubscribeExample('wz_Thermostat', 'thermostat', 'bare').command
    ).toBe(
      'attr wz_Thermostat mqttSubscribe desired-temp|desiredTemperature|controlMode|mode:stopic={"$base/set/$name"}'
    );
  });

  it('falls back to sensor when no actuator commands exist', () => {
    const type = classifyWidgetType(
      {},
      { temperature: { value: '20.1', time: '' } },
      {}
    );
    expect(type).toBe('sensor');
  });
});

describe('detectHomeExceptions', () => {
  it('surfaces offline devices, low batteries, open windows in heated rooms, and high indoor humidity', () => {
    const { devices } = normalizeJsonList2(createDemoJsonList2());
    const exceptions = detectHomeExceptions(devices);

    expect(exceptions.some((e) => e.deviceName === 'ga_Gartenpumpe' && e.kind === 'offline')).toBe(true);
    expect(exceptions.some((e) => e.deviceName === 'sz_Thermostat' && e.kind === 'battery')).toBe(true);
    expect(
      exceptions.some(
        (e) =>
          e.deviceName === 'wz_Fenster_Terrasse' &&
          e.kind === 'open_contact' &&
          e.severity === 'warning'
      )
    ).toBe(true);
    expect(
      exceptions.some(
        (e) => e.deviceName === 'bad_Thermostat' && e.kind === 'climate'
      )
    ).toBe(true);

    // Outdoor weather station with 81% humidity should not raise an indoor humidity alert
    expect(
      exceptions.some(
        (e) => e.deviceName === 'ga_Wetterstation' && e.kind === 'climate'
      )
    ).toBe(false);
  });

  it('detects open doors & windows across live state updates, FHEM peer suffixes, Zigbee2MQTT booleans, Nuki door sensors, and sensor overrides', () => {
    const normalized = normalizeJsonList2({
      Results: [
        // 1. Homematic CUL_HM contact with stale `contact` from jsonlist2 and fresher MQTT `state: open`
        {
          Name: 'hm_Fenster_Bad',
          PossibleSets: '',
          Internals: { NAME: 'hm_Fenster_Bad', TYPE: 'CUL_HM', STATE: 'open' },
          Readings: {
            contact: { Value: 'closed (to VCCU)', Time: '2026-12-18 06:00:00' },
            state: { Value: 'open', Time: '2026-12-18 06:50:10' },
          },
          Attributes: { alias: 'Badfenster', room: 'Bad' },
        },
        // 2. Homematic CUL_HM contact reporting peer suffix directly on `contact`
        {
          Name: 'hm_Tuer_Keller',
          PossibleSets: '',
          Internals: { NAME: 'hm_Tuer_Keller', TYPE: 'CUL_HM', STATE: 'open' },
          Readings: {
            contact: { Value: 'open (to HMLAN1)', Time: '2026-12-18 06:51:00' },
            state: { Value: 'closed', Time: '2026-12-18 06:00:00' },
          },
          Attributes: { alias: 'Kellertür', room: 'Keller' },
        },
        // 3. Zigbee2MQTT contact with `contact: false` (open) alongside textual `state: open`
        {
          Name: 'z2m_Fenster_Buero',
          PossibleSets: '',
          Internals: { NAME: 'z2m_Fenster_Buero', TYPE: 'MQTT2_DEVICE', STATE: 'open' },
          Readings: {
            contact: { Value: 'false', Time: '2026-12-18 06:52:00' },
            state: { Value: 'open', Time: '2026-12-18 06:52:00' },
          },
          Attributes: { alias: 'Bürofenster', room: 'Büro' },
        },
        // 4. Raw Zigbee2MQTT contact without textual `state` (`contact: false` = open)
        {
          Name: 'z2m_Raw_Door',
          PossibleSets: '',
          Internals: { NAME: 'z2m_Raw_Door', TYPE: 'MQTT2_DEVICE', STATE: '???' },
          Readings: {
            contact: { Value: 'false', Time: '2026-12-18 06:52:00' },
          },
          Attributes: { alias: 'Nebeneingangstür', room: 'Flur' },
        },
        // 5. Generic device with only `state: 1` manually overridden to Window Contact
        {
          Name: 'esp_Reed_01',
          PossibleSets: '',
          Internals: { NAME: 'esp_Reed_01', TYPE: 'MQTT2_DEVICE', STATE: '1' },
          Readings: {
            state: { Value: '1', Time: '2026-12-18 06:53:00' },
          },
          Attributes: { alias: 'Dachluke', room: 'Dachboden' },
        },
        // 6. Nuki smart lock with physical door sensor reporting open (3)
        {
          Name: 'Nuki_Eingang',
          PossibleSets: 'lock:noArg unlock:noArg unlatch:noArg',
          Internals: { NAME: 'Nuki_Eingang', TYPE: 'MQTT2_DEVICE', STATE: '3' },
          Readings: {
            state: { Value: '3', Time: '2026-12-18 06:53:00' },
            doorsensorState: { Value: '3', Time: '2026-12-18 06:53:00' },
          },
          Attributes: { alias: 'Haustür Nuki', room: 'Flur' },
        },
        // 7. Roller blind with `state: open` must NEVER count as an open door/window contact
        {
          Name: 'wz_Rollo_Test',
          PossibleSets: 'open:noArg close:noArg stop:noArg position:slider,0,5,100',
          Internals: { NAME: 'wz_Rollo_Test', TYPE: 'MQTT2_DEVICE', STATE: 'open' },
          Readings: {
            state: { Value: 'open', Time: '2026-12-18 06:53:00' },
            position: { Value: '100', Time: '2026-12-18 06:53:00' },
          },
          Attributes: { alias: 'Rollladen', room: 'Wohnzimmer' },
        },
      ],
    });

    const sensorOverrides = { esp_Reed_01: 'window' as const };

    expect(getOpenContactInfo(normalized.devices.hm_Fenster_Bad)).toMatchObject({
      isOpen: true,
      contactState: 'open',
      reading: 'state',
    });
    expect(getOpenContactInfo(normalized.devices.hm_Tuer_Keller)).toMatchObject({
      isOpen: true,
      contactState: 'open',
      reading: 'contact',
    });
    expect(getOpenContactInfo(normalized.devices.z2m_Fenster_Buero)).toMatchObject({
      isOpen: true,
      contactState: 'open',
    });
    expect(getOpenContactInfo(normalized.devices.z2m_Raw_Door)).toMatchObject({
      isOpen: true,
      contactState: 'open',
      reading: 'contact',
    });
    expect(
      getOpenContactInfo(
        normalized.devices.esp_Reed_01,
        'sensor',
        sensorOverrides.esp_Reed_01
      )
    ).toMatchObject({
      isOpen: true,
      contactState: 'open',
    });
    expect(getOpenContactInfo(normalized.devices.Nuki_Eingang, 'lock')).toMatchObject({
      isOpen: true,
      contactState: 'open',
    });
    expect(getOpenContactInfo(normalized.devices.wz_Rollo_Test, 'blind')).toMatchObject({
      isOpen: false,
    });

    const exceptions = detectHomeExceptions(
      normalized.devices,
      undefined,
      sensorOverrides
    );
    const openIds = exceptions
      .filter((e) => e.kind === 'open_contact')
      .map((e) => e.deviceName);
    expect(openIds).toContain('hm_Fenster_Bad');
    expect(openIds).toContain('hm_Tuer_Keller');
    expect(openIds).toContain('z2m_Fenster_Buero');
    expect(openIds).toContain('z2m_Raw_Door');
    expect(openIds).toContain('esp_Reed_01');
    expect(openIds).toContain('Nuki_Eingang');
    expect(openIds).not.toContain('wz_Rollo_Test');

    // Overridden window contact also routes into the Security & Contacts category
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
        sensorKindOverrides: sensorOverrides,
      }
    );
    expect(inv.visibleCategoryIndex.security).toContain('esp_Reed_01');
    expect(inv.visibleCategoryIndex.security).toContain('hm_Fenster_Bad');
  });

  it('classifies thermostat measured-vs-desired temperature deviation into semantic color tones', () => {
    expect(getThermostatDeviation(null, 21.0)).toMatchObject({
      delta: null,
      tone: 'unknown',
      badgeLabel: '—',
    });
    expect(getThermostatDeviation(21.0, null)).toMatchObject({
      delta: null,
      tone: 'unknown',
    });

    // Significantly below target (<= -1.5 °C)
    expect(getThermostatDeviation(19.0, 21.5)).toMatchObject({
      delta: -2.5,
      tone: 'cold_strong',
      badgeLabel: '-2.5 °C',
    });
    expect(getThermostatDeviation(20.0, 21.5)).toMatchObject({
      delta: -1.5,
      tone: 'cold_strong',
      badgeLabel: '-1.5 °C',
    });

    // Slightly below target (-1.4 .. -0.5 °C)
    expect(getThermostatDeviation(21.4, 22.0)).toMatchObject({
      delta: -0.6,
      tone: 'cold',
      badgeLabel: '-0.6 °C',
    });
    expect(getThermostatDeviation(21.5, 22.0)).toMatchObject({
      delta: -0.5,
      tone: 'cold',
      badgeLabel: '-0.5 °C',
    });

    // On target (-0.4 .. +0.4 °C)
    expect(getThermostatDeviation(22.1, 22.5)).toMatchObject({
      delta: -0.4,
      tone: 'target',
      badgeLabel: '-0.4 °C',
    });
    expect(getThermostatDeviation(21.0, 21.0)).toMatchObject({
      delta: 0,
      tone: 'target',
      badgeLabel: 'On target',
    });
    expect(getThermostatDeviation(18.2, 18.0)).toMatchObject({
      delta: 0.2,
      tone: 'target',
      badgeLabel: '+0.2 °C',
    });

    // Slightly above target (+0.5 .. +1.4 °C)
    expect(getThermostatDeviation(22.5, 22.0)).toMatchObject({
      delta: 0.5,
      tone: 'warm',
      badgeLabel: '+0.5 °C',
    });
    expect(getThermostatDeviation(22.9, 22.0)).toMatchObject({
      delta: 0.9,
      tone: 'warm',
      badgeLabel: '+0.9 °C',
    });

    // Significantly above target (>= +1.5 °C)
    expect(getThermostatDeviation(23.5, 22.0)).toMatchObject({
      delta: 1.5,
      tone: 'warm_strong',
      badgeLabel: '+1.5 °C',
    });
    expect(getThermostatDeviation(25.2, 22.0)).toMatchObject({
      delta: 3.2,
      tone: 'warm_strong',
      badgeLabel: '+3.2 °C',
    });

    // Circular dial display mode resolution & 270° arc angle/pointer conversions
    expect(resolveThermostatDisplayMode('wz_Thermostat', 'dial')).toBe('dial');
    expect(resolveThermostatDisplayMode('wz_Thermostat', 'slider')).toBe('slider');
    expect(
      resolveThermostatDisplayMode('wz_Thermostat', 'dial', {
        wz_Thermostat: 'slider',
      })
    ).toBe('slider');

    expect(thermostatValueToDialAngle(5, 5, 30)).toBe(135);
    expect(thermostatValueToDialAngle(17.5, 5, 30)).toBe(270);
    expect(thermostatValueToDialAngle(30, 5, 30)).toBe(405);
    expect(thermostatValueToDialAngle(1, 5, 30)).toBe(135);
    expect(thermostatValueToDialAngle(40, 5, 30)).toBe(405);

    // Top 12 o'clock (dx=0, dy=-50) -> midpoint 17.5 °C
    expect(dialOffsetToThermostatValue(0, -50, 5, 30, 0.5)).toBe(17.5);
    // Bottom-left 135° (dx=-40, dy=40) -> min 5.0 °C
    expect(dialOffsetToThermostatValue(-40, 40, 5, 30, 0.5)).toBe(5);
    // Bottom-right 45° (dx=40, dy=40) -> max 30.0 °C
    expect(dialOffsetToThermostatValue(40, 40, 5, 30, 0.5)).toBe(30);
    // Dead-zone bottom-left side snaps to min; bottom-right side snaps to max
    expect(dialOffsetToThermostatValue(-10, 50, 5, 30, 0.5)).toBe(5);
    expect(dialOffsetToThermostatValue(10, 50, 5, 30, 0.5)).toBe(30);
  });
});
