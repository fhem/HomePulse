import type {
  FhemDevice,
  HomeException,
  SensorKind,
  WidgetType,
} from '../../types/fhem';
import { getNonIndoorClimateReason } from './dashboard';
import {
  decodeLockState,
  findReadingValue,
  getOpenContactInfo,
  getSensorMeta,
  getThermostatMeta,
  parseNumericReading,
  parseWaterSensorState,
  resolveEffectiveWidgetType,
} from './widgetMapper';

const SEVERITY_ORDER: Record<HomeException['severity'], number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

/**
 * Evaluates all visible FHEM devices to surface actionable exceptions
 * (alarms, offline devices, low battery, open windows/doors, climate warnings)
 * for the Home exceptions dashboard.
 */
export function detectHomeExceptions(
  devices: Record<string, FhemDevice>,
  widgetTypeOverrides?: Record<string, WidgetType>,
  sensorKindOverrides?: Record<string, SensorKind>,
  climateAlertIgnoredDevices?: readonly string[]
): HomeException[] {
  const exceptions: HomeException[] = [];
  const allDevices = Object.values(devices).filter((d) => !d.isSystemDevice);
  const ignoredClimateSet = new Set(
    (climateAlertIgnoredDevices ?? [])
      .map((name) => name.trim().toLowerCase())
      .filter(Boolean)
  );

  // Track which rooms currently have an active heating thermostat
  const heatingRooms = new Set<string>();
  for (const device of allDevices) {
    if (resolveEffectiveWidgetType(device, widgetTypeOverrides) !== 'thermostat') {
      continue;
    }
    const meta = getThermostatMeta(device);
    const isHeating =
      (meta.valvePercent !== null && meta.valvePercent >= 10) ||
      (meta.targetTemp !== null &&
        meta.currentTemp !== null &&
        meta.targetTemp - meta.currentTemp >= 0.5);
    if (isHeating) {
      for (const room of device.rooms) heatingRooms.add(room);
    }
  }

  for (const device of allDevices) {
    const r = device.readings;
    const effectiveType = resolveEffectiveWidgetType(device, widgetTypeOverrides);

    // 1. Critical Alarms (smoke, water leak, sabotage, tamper, alarm, jammed smart lock)
    const alarmKeys = [
      'smoke',
      'water',
      'water_leak',
      'waterLeak',
      'water_detected',
      'waterDetected',
      'leak',
      'leakage',
      'flood',
      'alarm',
      'sabotageError',
      'tampered',
    ];
    let hasWaterAlarm = false;
    const seenAlarmKeys = new Set<string>();
    for (const key of alarmKeys) {
      const alarmReading = findReadingValue(r, [key]);
      if (!alarmReading || seenAlarmKeys.has(alarmReading.key)) continue;
      seenAlarmKeys.add(alarmReading.key);

      const isWaterKey =
        key === 'water' ||
        key === 'water_leak' ||
        key === 'waterLeak' ||
        key === 'water_detected' ||
        key === 'waterDetected' ||
        key === 'leak' ||
        key === 'leakage' ||
        key === 'flood';
      if (isWaterKey) {
        if (hasWaterAlarm) continue;
        const waterState = parseWaterSensorState(alarmReading.reading.value);
        if (waterState === 'wet' || waterState === 'damp') {
          hasWaterAlarm = true;
          exceptions.push({
            id: `${device.name}:alarm:${alarmReading.key}`,
            deviceName: device.name,
            deviceAlias: device.alias,
            rooms: device.rooms,
            severity: waterState === 'wet' ? 'critical' : 'warning',
            kind: 'alarm',
            title:
              waterState === 'wet'
                ? `${device.alias}: Water detected`
                : `${device.alias}: Moisture detected`,
            detail: `Reading ${alarmReading.key} reports "${alarmReading.reading.value}"`,
            reading: alarmReading.key,
            value: alarmReading.reading.value,
          });
        }
        continue;
      }

      const val = alarmReading.reading.value.trim().toLowerCase();
      if (
        [
          'alarm',
          'wet',
          'leak',
          'detected',
          'on',
          'true',
          '1',
          'yes',
          'tampered',
        ].includes(val)
      ) {
        exceptions.push({
          id: `${device.name}:alarm:${alarmReading.key}`,
          deviceName: device.name,
          deviceAlias: device.alias,
          rooms: device.rooms,
          severity: 'critical',
          kind: 'alarm',
          title: `${device.alias}: ${alarmReading.key} triggered`,
          detail: `Reading ${alarmReading.key} reports "${alarmReading.reading.value}"`,
          reading: alarmReading.key,
          value: alarmReading.reading.value,
        });
      }
    }

    if (!hasWaterAlarm && effectiveType === 'sensor') {
      const sensorMeta = getSensorMeta(device, sensorKindOverrides?.[device.name]);
      if (sensorMeta.kind === 'water' && sensorMeta.waterDetected) {
        exceptions.push({
          id: `${device.name}:alarm:water`,
          deviceName: device.name,
          deviceAlias: device.alias,
          rooms: device.rooms,
          severity: sensorMeta.waterState === 'wet' ? 'critical' : 'warning',
          kind: 'alarm',
          title:
            sensorMeta.waterState === 'wet'
              ? `${device.alias}: Water detected`
              : `${device.alias}: Moisture detected`,
          detail: `Water sensor reports "${sensorMeta.primaryValue}"`,
          reading: 'state',
          value: sensorMeta.primaryValue,
        });
      }
    }

    if (effectiveType === 'lock') {
      const lockStateRaw =
        findReadingValue(r, ['lockState', 'state'])?.reading.value ||
        device.internalsState;
      const decodedLock = decodeLockState(lockStateRaw);
      if (decodedLock.kind === 'jammed') {
        exceptions.push({
          id: `${device.name}:alarm:jammed`,
          deviceName: device.name,
          deviceAlias: device.alias,
          rooms: device.rooms,
          severity: 'critical',
          kind: 'alarm',
          title: `${device.alias}: ${decodedLock.label}`,
          detail: `Smart lock reports state "${lockStateRaw}"`,
          reading: 'state',
          value: lockStateRaw,
        });
      }
    }

    // 2. Device Offline / Unreachable / Dead
    const activity = findReadingValue(r, ['Activity', 'availability', 'LWT']);
    const reachable = findReadingValue(r, ['reachable', 'connected']);
    const stateVal = (r.state?.value || device.internalsState || '').toLowerCase();

    const isOffline =
      (activity &&
        ['dead', 'offline', 'disconnected'].includes(
          activity.reading.value.toLowerCase()
        )) ||
      (reachable &&
        ['0', 'false', 'no'].includes(reachable.reading.value.toLowerCase())) ||
      stateVal === 'missing ack' ||
      stateVal === 'unreachable' ||
      stateVal === 'dead';

    if (isOffline) {
      const sourceKey = activity?.key || reachable?.key || 'state';
      const sourceVal =
        activity?.reading.value ||
        reachable?.reading.value ||
        r.state?.value ||
        device.internalsState;
      exceptions.push({
        id: `${device.name}:offline`,
        deviceName: device.name,
        deviceAlias: device.alias,
        rooms: device.rooms,
        severity: 'critical',
        kind: 'offline',
        title: `${device.alias} unreachable`,
        detail: `Device reports ${sourceKey} = "${sourceVal}"`,
        reading: sourceKey,
        value: sourceVal,
      });
    }

    // 3. Low Battery (including Nuki batteryChargeState / batteryCritical / accessory batteries)
    const battery = findReadingValue(r, ['battery', 'batteryState']);
    const batteryPct = findReadingValue(r, [
      'batteryChargeState',
      'batteryPercent',
      'battery_level',
    ]);
    const batteryCrit = findReadingValue(r, ['batteryCritical']);
    const pctNum = parseNumericReading(batteryPct?.reading.value);
    const batteryText = (battery?.reading.value || '').toLowerCase();
    const isBatteryCritFlag = ['true', '1', 'yes'].includes(
      (batteryCrit?.reading.value || '').trim().toLowerCase()
    );

    if (
      isBatteryCritFlag ||
      batteryText === 'low' ||
      batteryText === 'critical' ||
      (pctNum !== null && pctNum <= 20)
    ) {
      const label =
        pctNum !== null
          ? `${Math.round(pctNum)}%`
          : isBatteryCritFlag
            ? 'critical'
            : battery?.reading.value || 'low';
      exceptions.push({
        id: `${device.name}:battery`,
        deviceName: device.name,
        deviceAlias: device.alias,
        rooms: device.rooms,
        severity:
          isBatteryCritFlag || (pctNum !== null && pctNum <= 10)
            ? 'critical'
            : 'warning',
        kind: 'battery',
        title: `Low battery on ${device.alias}`,
        detail: `Battery level is ${label}`,
        reading: batteryPct?.key || batteryCrit?.key || battery?.key || 'battery',
        value: label,
      });
    }

    for (const [accKey, accLabel] of [
      ['keypadBatteryCritical', 'Keypad'],
      ['doorsensorBatteryCritical', 'Door sensor'],
    ] as const) {
      const accReading = findReadingValue(r, [accKey]);
      if (
        accReading &&
        ['true', '1', 'yes'].includes(accReading.reading.value.trim().toLowerCase())
      ) {
        exceptions.push({
          id: `${device.name}:battery:${accKey}`,
          deviceName: device.name,
          deviceAlias: device.alias,
          rooms: device.rooms,
          severity: 'warning',
          kind: 'battery',
          title: `${device.alias} ${accLabel} battery low`,
          detail: `${accKey} reports "${accReading.reading.value}"`,
          reading: accReading.key,
          value: accReading.reading.value,
        });
      }
    }

    // 4. Open Windows / Doors (unified with Home Dashboard & SensorWidget)
    const contactInfo = getOpenContactInfo(
      device,
      effectiveType,
      sensorKindOverrides?.[device.name]
    );

    if (contactInfo.isOpen) {
      const contactStateLabel =
        contactInfo.contactState === 'tilted' ? 'tilted' : 'open';
      const inHeatingRoom = device.rooms.some((room) => heatingRooms.has(room));
      exceptions.push({
        id: `${device.name}:open`,
        deviceName: device.name,
        deviceAlias: device.alias,
        rooms: device.rooms,
        severity: inHeatingRoom ? 'warning' : 'info',
        kind: 'open_contact',
        title: `${device.alias} is ${contactStateLabel}`,
        detail: inHeatingRoom
          ? `Open while heating is active in ${device.rooms.join(', ')}`
          : `Contact reading (${contactInfo.reading}) is ${contactStateLabel}`,
        reading: contactInfo.reading,
        value: contactStateLabel,
      });
    }

    // 5. Indoor Climate Anomalies (High Humidity / Frost Risk)
    // Skip non-climate widgets, weather/outdoor sensors, freezer/fridge/appliance
    // thermal probes, and devices explicitly muted for indoor climate alerts.
    const isIndoorClimateCandidate =
      (effectiveType === 'thermostat' || effectiveType === 'sensor') &&
      getNonIndoorClimateReason(
        device,
        effectiveType,
        sensorKindOverrides?.[device.name]
      ) === null &&
      !ignoredClimateSet.has(device.name.trim().toLowerCase());

    if (isIndoorClimateCandidate) {
      const humidity = findReadingValue(r, ['humidity', 'relHumidity']);
      const humNum = parseNumericReading(humidity?.reading.value);
      if (humNum !== null && humNum >= 70) {
        exceptions.push({
          id: `${device.name}:humidity`,
          deviceName: device.name,
          deviceAlias: device.alias,
          rooms: device.rooms,
          severity: humNum >= 80 ? 'warning' : 'info',
          kind: 'climate',
          title: `High humidity in ${device.rooms[0] || device.alias}`,
          detail: `${device.alias} measures ${Math.round(humNum)}% relative humidity`,
          reading: humidity?.key || 'humidity',
          value: `${Math.round(humNum)}%`,
        });
      }

      const temp = findReadingValue(r, ['measured-temp', 'temperature']);
      const tempNum = parseNumericReading(temp?.reading.value);
      if (tempNum !== null && tempNum < 14) {
        exceptions.push({
          id: `${device.name}:lowtemp`,
          deviceName: device.name,
          deviceAlias: device.alias,
          rooms: device.rooms,
          severity: 'warning',
          kind: 'climate',
          title: `Low indoor temperature in ${device.rooms[0] || device.alias}`,
          detail: `${device.alias} measures ${tempNum.toFixed(1)} °C`,
          reading: temp?.key || 'temperature',
          value: `${tempNum.toFixed(1)} °C`,
        });
      }
    }
  }

  return exceptions.sort((a, b) => {
    const sevDiff = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (sevDiff !== 0) return sevDiff;
    return a.deviceAlias.localeCompare(b.deviceAlias);
  });
}
