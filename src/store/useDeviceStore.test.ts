import { beforeEach, describe, expect, it } from 'vitest';
import { createDemoJsonList2 } from '../lib/fhem/demoData';
import { useDeviceStore } from './useDeviceStore';

describe('useDeviceStore (flat normalization, granular updateReading, TTL cache)', () => {
  beforeEach(() => {
    localStorage.clear();
    useDeviceStore.getState().clearCache();
  });

  it('updates only the targeted device reading while keeping sibling & index references strictly identical', () => {
    useDeviceStore.getState().applyDiscovery(createDemoJsonList2(), 'live');

    const before = useDeviceStore.getState();
    const lampBefore = before.devices.wz_Deckenlampe;
    const thermoBefore = before.devices.wz_Thermostat;
    const deviceIdsBefore = before.deviceIds;
    const roomIndexBefore = before.roomIndex;
    const categoryIndexBefore = before.categoryIndex;

    // Granular MQTT reading update on thermostat only
    useDeviceStore.getState().updateReading('wz_Thermostat', 'measured-temp', '22.3');

    const after = useDeviceStore.getState();

    // Target device and target reading updated
    expect(after.devices.wz_Thermostat).not.toBe(thermoBefore);
    expect(after.devices.wz_Thermostat.readings['measured-temp'].value).toBe('22.3');

    // Sibling device & all structural indices retain exact referential equality
    expect(after.devices.wz_Deckenlampe).toBe(lampBefore);
    expect(after.deviceIds).toBe(deviceIdsBefore);
    expect(after.roomIndex).toBe(roomIndexBefore);
    expect(after.categoryIndex).toBe(categoryIndexBefore);
  });

  it('bails out with zero state mutation when an identical reading value arrives', () => {
    useDeviceStore.getState().applyDiscovery(createDemoJsonList2(), 'live');
    const devicesBefore = useDeviceStore.getState().devices;

    useDeviceStore.getState().updateReading('wz_Deckenlampe', 'pct', '72');

    expect(useDeviceStore.getState().devices).toBe(devicesBefore);
  });

  it('evaluates 1-hour localStorage cache TTL accurately', () => {
    const oneHour = 3_600_000;
    expect(useDeviceStore.getState().isCacheStale(oneHour)).toBe(true);

    useDeviceStore.getState().applyDiscovery(createDemoJsonList2(), 'live');
    const syncedAt = useDeviceStore.getState().lastSyncedAt!;

    expect(useDeviceStore.getState().isCacheStale(oneHour, syncedAt + 10_000)).toBe(false);
    expect(useDeviceStore.getState().isCacheStale(oneHour, syncedAt + oneHour + 1)).toBe(true);
  });
});
