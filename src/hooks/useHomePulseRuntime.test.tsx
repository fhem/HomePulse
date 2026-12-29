import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultDemoUsers } from '../lib/auth/dynsec';
import {
  AUTO_REFRESH_COOLDOWN_MS,
  MQTT_IDLE_ZOMBIE_MS,
  MQTT_SLEEP_RECONNECT_MS,
  shouldForceMqttReconnect,
  shouldTriggerAutoFhemRefresh,
} from '../lib/fhem/syncPolicy';
import { mqttService } from '../lib/mqtt/mqttService';
import { useAuthStore } from '../store/useAuthStore';
import { useDeviceStore } from '../store/useDeviceStore';
import { useSettingsStore } from '../store/useSettingsStore';
import type { FhemJsonList2Response } from '../types/fhem';
import { useHomePulseRuntime } from './useHomePulseRuntime';

function makeFhemPayload(lampState: string): FhemJsonList2Response {
  return {
    Results: [
      {
        Name: 'wz_Deckenlampe',
        PossibleSets: 'on:noArg off:noArg',
        Internals: {
          NAME: 'wz_Deckenlampe',
          TYPE: 'MQTT2_DEVICE',
          STATE: lampState,
        },
        Readings: {
          state: { Value: lampState, Time: '2026-12-20 09:00:00' },
        },
        Attributes: {
          alias: 'Deckenlampe',
          room: 'Wohnzimmer',
          genericDeviceType: 'light',
        },
      },
    ],
  };
}

function RuntimeHarness() {
  useHomePulseRuntime();
  return null;
}

describe('FHEM syncPolicy pure helpers', () => {
  it('enforces auth, visibility, online, in-flight, cooldown, and failed-wake bypass rules', () => {
    const base = {
      reason: 'visibility' as const,
      isAuthenticated: true,
      isDemo: false,
      isVisible: true,
      isOnline: true,
      inFlight: false,
      lastAttemptAt: 100_000,
      lastFailed: false,
      now: 100_000 + AUTO_REFRESH_COOLDOWN_MS,
    };

    expect(shouldTriggerAutoFhemRefresh(base)).toBe(true);
    expect(shouldTriggerAutoFhemRefresh({ ...base, isAuthenticated: false })).toBe(false);
    expect(shouldTriggerAutoFhemRefresh({ ...base, isDemo: true })).toBe(false);
    expect(shouldTriggerAutoFhemRefresh({ ...base, isVisible: false })).toBe(false);
    expect(shouldTriggerAutoFhemRefresh({ ...base, isOnline: false })).toBe(false);
    expect(shouldTriggerAutoFhemRefresh({ ...base, inFlight: true })).toBe(false);

    // Within cooldown: normal trigger is skipped, force bypasses it
    expect(
      shouldTriggerAutoFhemRefresh({ ...base, now: 101_000 })
    ).toBe(false);
    expect(
      shouldTriggerAutoFhemRefresh({ ...base, now: 101_000, force: true })
    ).toBe(true);

    // After transient wake failure, online & mqtt-reconnect bypass cooldown immediately
    expect(
      shouldTriggerAutoFhemRefresh({
        ...base,
        reason: 'online',
        lastFailed: true,
        now: 101_000,
      })
    ).toBe(true);
    expect(
      shouldTriggerAutoFhemRefresh({
        ...base,
        reason: 'mqtt-reconnect',
        lastFailed: true,
        now: 101_000,
      })
    ).toBe(true);
    expect(
      shouldTriggerAutoFhemRefresh({
        ...base,
        reason: 'focus',
        lastFailed: true,
        now: 101_000,
      })
    ).toBe(false);
  });

  it('recycles MQTT WebSocket after long display sleep or idle zombie silence', () => {
    const base = {
      hasClient: true,
      isConnected: true,
      isReconnecting: false,
      lastActivityAt: 100_000,
      now: 110_000,
      sleptMs: 0,
      force: false,
    };

    expect(shouldForceMqttReconnect(base)).toBe(false);
    expect(
      shouldForceMqttReconnect({ ...base, sleptMs: MQTT_SLEEP_RECONNECT_MS })
    ).toBe(true);
    expect(
      shouldForceMqttReconnect({
        ...base,
        now: 100_000 + MQTT_IDLE_ZOMBIE_MS,
      })
    ).toBe(true);
    expect(shouldForceMqttReconnect({ ...base, hasClient: false })).toBe(true);
    expect(
      shouldForceMqttReconnect({ ...base, isConnected: false, isReconnecting: false })
    ).toBe(true);
    expect(
      shouldForceMqttReconnect({ ...base, isConnected: false, isReconnecting: true })
    ).toBe(false);
    expect(
      shouldForceMqttReconnect({ ...base, force: true })
    ).toBe(true);
  });
});

describe('useHomePulseRuntime live status refresh across page refresh, display wake, and reconnect', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;
  let nowMs = 1_766_200_000_000;
  let fhemState = 'on';
  let fhemFailNext = false;
  let fhemFetchCount = 0;

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    sessionStorage.clear();

    nowMs = 1_766_200_000_000;
    fhemState = 'on';
    fhemFailNext = false;
    fhemFetchCount = 0;

    vi.spyOn(Date, 'now').mockImplementation(() => nowMs);
    vi.spyOn(mqttService, 'connect').mockImplementation(() => {});
    vi.spyOn(mqttService, 'disconnect').mockImplementation(() => {});
    vi.spyOn(mqttService, 'ensureConnected').mockImplementation(() => false);
    vi.spyOn(mqttService, 'updateUserScopedSubscriptions').mockImplementation(() => {});

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('/config.json')) {
          return new Response('', { status: 404 });
        }
        if (url.includes('cmd=jsonlist2')) {
          fhemFetchCount += 1;
          if (fhemFailNext) {
            fhemFailNext = false;
            throw new TypeError('Failed to fetch');
          }
          return new Response(JSON.stringify(makeFhemPayload(fhemState)), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response('', { status: 404 });
      })
    );

    const alex = createDefaultDemoUsers().find((u) => u.username === 'alex')!;
    useAuthStore.getState().setSession({
      mode: 'dynamic_security',
      username: 'alex',
      displayName: 'Alex',
      role: 'User',
      isDemo: false,
      lastAccessedAt: nowMs,
      profile: alex,
    });

    // Seed a fresh (< 1h TTL) localStorage-cached snapshot with a stale device reading ('off')
    useDeviceStore.getState().applyDiscovery(makeFhemPayload('off'), 'live');
    useDeviceStore.setState({
      hasHydrated: true,
      lastSyncedAt: nowMs - 60_000,
      mqttStatus: 'connected',
    });
    useSettingsStore.setState({
      fhemBaseUrl: '/fhem',
      cacheTtlMs: 3_600_000,
    });

    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
    container.remove();
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('refreshes stale cached device statuses immediately on page load/refresh even within cache TTL for standard Users', async () => {
    fhemState = 'on';
    root = createRoot(container);

    await act(async () => {
      root!.render(<RuntimeHarness />);
    });

    expect(fhemFetchCount).toBe(1);
    expect(
      useDeviceStore.getState().devices.wz_Deckenlampe?.readings.state?.value
    ).toBe('on');
  });

  it('updates device statuses and recycles stale MQTT sockets when the display turns back on, deduplicating burst events', async () => {
    fhemState = 'on';
    root = createRoot(container);
    await act(async () => {
      root!.render(<RuntimeHarness />);
    });
    expect(fhemFetchCount).toBe(1);

    // Simulate screen turning off (background) for 20 seconds
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    nowMs += 20_000;
    fhemState = 'off';

    // Simulate display turning back on (firing visibilitychange + focus in rapid succession)
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
    });

    expect(mqttService.ensureConnected).toHaveBeenCalledWith(
      expect.objectContaining({ sleptMs: 20_000 })
    );
    expect(fhemFetchCount).toBe(2);
    expect(
      useDeviceStore.getState().devices.wz_Deckenlampe?.readings.state?.value
    ).toBe('off');
  });

  it('recovers silently when display wake occurs before Wi-Fi is ready and refreshes immediately on online event', async () => {
    fhemState = 'on';
    root = createRoot(container);
    await act(async () => {
      root!.render(<RuntimeHarness />);
    });
    expect(fhemFetchCount).toBe(1);

    // Advance past cooldown and simulate a transient Wi-Fi error on display wake
    nowMs += 15_000;
    fhemFailNext = true;
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    nowMs += 5_000;
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    // Cached device stays visible without flashing an immediate error banner
    expect(fhemFetchCount).toBe(2);
    expect(useDeviceStore.getState().syncError).toBeNull();

    // 1 second later (still inside normal 5s cooldown), Wi-Fi comes online -> bypasses cooldown & heals
    nowMs += 1_000;
    fhemState = 'off';
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });

    expect(fhemFetchCount).toBe(3);
    expect(
      useDeviceStore.getState().devices.wz_Deckenlampe?.readings.state?.value
    ).toBe('off');
    expect(useDeviceStore.getState().syncError).toBeNull();
  });

  it('catches up missed non-retained readings automatically when MQTT reconnects after a drop', async () => {
    fhemState = 'on';
    root = createRoot(container);
    await act(async () => {
      root!.render(<RuntimeHarness />);
    });
    expect(fhemFetchCount).toBe(1);

    nowMs += 15_000;
    fhemState = 'off';

    // Simulate MQTT disconnect followed by reconnect
    await act(async () => {
      useDeviceStore.getState().setMqttState('reconnecting', 'Broker offline');
    });
    await act(async () => {
      useDeviceStore.getState().setMqttState('connected', null);
    });

    expect(fhemFetchCount).toBe(2);
    expect(
      useDeviceStore.getState().devices.wz_Deckenlampe?.readings.state?.value
    ).toBe('off');
  });
});
