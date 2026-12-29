import { useCallback, useEffect, useRef } from 'react';
import { loadRuntimeConfig } from '../config/runtimeConfig';
import { getAuthProvider } from '../lib/auth/authProvider';
import { resolveUserAllowedDevices } from '../lib/auth/rbac';
import { isSessionExpired } from '../lib/auth/sessionStorage';
import { fetchFhemJsonList2 } from '../lib/fhem/client';
import { createDemoJsonList2 } from '../lib/fhem/demoData';
import {
  AUTO_REFRESH_COOLDOWN_MS,
  CLOCK_JUMP_THRESHOLD_MS,
  HEARTBEAT_INTERVAL_MS,
  WAKE_RETRY_DELAY_MS,
  shouldTriggerAutoFhemRefresh,
  type AutoRefreshReason,
} from '../lib/fhem/syncPolicy';
import { mqttService } from '../lib/mqtt/mqttService';
import {
  SHARED_CONFIG_SCHEMA_VERSION,
  sanitizeSharedConfigData,
} from '../lib/mqtt/sharedConfig';
import { useAuthStore } from '../store/useAuthStore';
import { useDeviceStore } from '../store/useDeviceStore';
import { useSettingsStore } from '../store/useSettingsStore';

/**
 * Coordinates the hybrid FHEM communication lifecycle:
 * 1. Loads container runtime config (/config.json) on boot
 * 2. Serves cached device metadata immediately from Zustand localStorage
 * 3. Automatically revalidates live FHEM statuses via jsonlist2 on page load/refresh,
 *    login, display wake / background resume, network recovery, and MQTT reconnect
 * 4. Maintains live bidirectional MQTT over WebSockets via mqtt.js
 */
export function useHomePulseRuntime() {
  const hasHydrated = useDeviceStore((s) => s.hasHydrated);
  const dataSourceMode = useDeviceStore((s) => s.dataSourceMode);
  const deviceIds = useDeviceStore((s) => s.deviceIds);
  const mqttStatus = useDeviceStore((s) => s.mqttStatus);
  const session = useAuthStore((s) => s.session);
  const authMode = useAuthStore((s) => s.authMode);
  const fhemBaseUrl = useSettingsStore((s) => s.fhemBaseUrl);
  const mqttWsPath = useSettingsStore((s) => s.mqttWsPath);
  const mqttTopicPrefix = useSettingsStore((s) => s.mqttTopicPrefix);
  const mqttStateSetStyle = useSettingsStore((s) => s.mqttStateSetStyle);
  const cacheTtlMs = useSettingsStore((s) => s.cacheTtlMs);
  const mqttUsername = useSettingsStore((s) => s.mqttUsername);
  const mqttPassword = useSettingsStore((s) => s.mqttPassword);
  const sessionTimeoutHours = useSettingsStore((s) => s.sessionTimeoutHours);
  const sharedConfigUpdatedAt = useSettingsStore((s) => s.sharedConfigUpdatedAt);
  const sharedConfigPendingPush = useSettingsStore(
    (s) => s.sharedConfigPendingPush
  );
  const theme = useSettingsStore((s) => s.theme);

  const mustChangePassword = Boolean(
    session &&
      session.profile.mustChangePassword &&
      (session.mode === 'dynamic_security' || session.isDemo)
  );
  const mustSetupTotp = Boolean(
    session &&
      session.totpSetupRequired &&
      !session.profile.totpEnabled &&
      (session.mode === 'dynamic_security' || session.isDemo)
  );
  const blockedBySecurityGate = mustChangePassword || mustSetupTotp;

  const bootStartedRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const syncInFlightRef = useRef(false);
  const lastAutoSyncAttemptAtRef = useRef(0);
  const lastAutoSyncFailedRef = useRef(false);
  const wakeRetryTimerRef = useRef<number | null>(null);
  const hiddenAtRef = useRef<number | null>(null);
  const hasConnectedMqttOnceRef = useRef(false);
  const mqttNeedsCatchupRef = useRef(false);
  const lastHeartbeatAtRef = useRef(Date.now());
  const lastActivityTouchAtRef = useRef(0);

  const touchActiveSession = useCallback((opts?: { force?: boolean }) => {
    const auth = useAuthStore.getState();
    if (!auth.session) return false;
    const now = Date.now();
    if (isSessionExpired(auth.session, now)) {
      mqttService.disconnect();
      useSettingsStore.getState().updateSettings({ mqttPassword: '' });
      auth.expireSession(
        'Session expired due to inactivity. Please sign in again.'
      );
      return false;
    }
    if (!opts?.force && now - lastActivityTouchAtRef.current < 60_000) {
      return true;
    }
    lastActivityTouchAtRef.current = now;
    const timeoutHours = useSettingsStore.getState().sessionTimeoutHours;
    return auth.touchSession(timeoutHours, now);
  }, []);

  const clearWakeRetryTimer = useCallback(() => {
    if (wakeRetryTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(wakeRetryTimerRef.current);
      wakeRetryTimerRef.current = null;
    }
  }, []);

  // Ensure hydration flag syncs even if rehydration finished synchronously before effect mount
  useEffect(() => {
    if (useDeviceStore.persist.hasHydrated() && !useDeviceStore.getState().hasHydrated) {
      useDeviceStore.getState().setHasHydrated(true);
    }
  }, []);

  // Sync theme attribute and browser theme-color meta tag
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'light' ? '#f3f6fa' : '#0b0f14');
    }
  }, [theme]);

  const syncFromFhem = useCallback(
    async (
      overrideBaseUrl?: string,
      options?: { silentRetryOnCached?: boolean }
    ) => {
      clearWakeRetryTimer();
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      syncInFlightRef.current = true;
      lastAutoSyncAttemptAtRef.current = Date.now();

      const store = useDeviceStore.getState();
      const baseUrl = overrideBaseUrl || useSettingsStore.getState().fhemBaseUrl;
      store.setSyncState('syncing', null);

      try {
        const bearerToken = useAuthStore.getState().session?.accessToken;
        const payload = await fetchFhemJsonList2({
          baseUrl,
          bearerToken,
          signal: controller.signal,
        });
        lastAutoSyncFailedRef.current = false;
        useDeviceStore.getState().applyDiscovery(payload, 'live');
        return true;
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return false;
        lastAutoSyncFailedRef.current = true;
        const message =
          err instanceof Error ? err.message : 'Unable to reach FHEMWEB';

        // On mobile/tablet display wake, Wi-Fi may still be re-associating for 1–2s.
        // Keep cached devices visible and perform one automatic retry before surfacing an error.
        if (
          options?.silentRetryOnCached &&
          useDeviceStore.getState().deviceIds.length > 0 &&
          typeof window !== 'undefined'
        ) {
          useDeviceStore.getState().setSyncState('idle', null);
          wakeRetryTimerRef.current = window.setTimeout(() => {
            wakeRetryTimerRef.current = null;
            const auth = useAuthStore.getState();
            const dev = useDeviceStore.getState();
            const isVisible =
              typeof document === 'undefined' ||
              document.visibilityState !== 'hidden';
            const isOnline =
              typeof navigator === 'undefined' || navigator.onLine !== false;
            if (
              !auth.session ||
              auth.session.isDemo ||
              dev.dataSourceMode === 'demo' ||
              !isVisible ||
              !isOnline ||
              syncInFlightRef.current
            ) {
              return;
            }
            void syncFromFhem(useSettingsStore.getState().fhemBaseUrl, {
              silentRetryOnCached: false,
            });
          }, WAKE_RETRY_DELAY_MS);
          return false;
        }

        useDeviceStore.getState().setSyncState('error', message);
        return false;
      } finally {
        if (abortRef.current === controller) {
          syncInFlightRef.current = false;
        }
      }
    },
    [clearWakeRetryTimer]
  );

  const refreshLiveDevices = useCallback(
    (
      reason: AutoRefreshReason,
      options?: {
        force?: boolean;
        allowFromDemo?: boolean;
        silentRetryOnCached?: boolean;
        cooldownMs?: number;
      }
    ) => {
      const auth = useAuthStore.getState();
      const deviceStore = useDeviceStore.getState();
      const settings = useSettingsStore.getState();

      const blockedByPasswordChange = Boolean(
        auth.session &&
          (auth.session.profile.mustChangePassword ||
            (auth.session.totpSetupRequired &&
              !auth.session.profile.totpEnabled)) &&
          (auth.session.mode === 'dynamic_security' || auth.session.isDemo)
      );
      if (blockedByPasswordChange) {
        return Promise.resolve(false);
      }

      const isDemoSession = Boolean(auth.session?.isDemo);
      const isInDemoMode =
        isDemoSession ||
        (!options?.allowFromDemo && deviceStore.dataSourceMode === 'demo');
      const isVisible =
        typeof document === 'undefined' ||
        document.visibilityState !== 'hidden';
      const isOnline =
        typeof navigator === 'undefined' || navigator.onLine !== false;

      if (
        !shouldTriggerAutoFhemRefresh({
          reason,
          isAuthenticated: Boolean(auth.session),
          isDemo: isInDemoMode,
          isVisible,
          isOnline,
          inFlight: syncInFlightRef.current,
          lastAttemptAt: lastAutoSyncAttemptAtRef.current,
          lastFailed: lastAutoSyncFailedRef.current,
          now: Date.now(),
          force: options?.force,
          cooldownMs: options?.cooldownMs ?? AUTO_REFRESH_COOLDOWN_MS,
        })
      ) {
        return Promise.resolve(false);
      }

      return syncFromFhem(settings.fhemBaseUrl, {
        silentRetryOnCached: options?.silentRetryOnCached,
      });
    },
    [syncFromFhem]
  );

  const loadDemoHome = useCallback(() => {
    clearWakeRetryTimer();
    abortRef.current?.abort();
    const demo = createDemoJsonList2();
    useDeviceStore.getState().applyDiscovery(demo, 'demo');
    const settings = useSettingsStore.getState();
    mqttService.startDemoSimulation(
      settings.mqttTopicPrefix,
      settings.mqttStateSetStyle
    );
  }, [clearWakeRetryTimer]);

  const switchToLive = useCallback(async () => {
    useDeviceStore.setState({ dataSourceMode: 'live' });
    await syncFromFhem();
    const s = useSettingsStore.getState();
    const auth = useAuthStore.getState();
    if (!auth.session || auth.session.isDemo) return;
    mqttService.connect({
      wsPathOrUrl: s.mqttWsPath,
      topicPrefix: s.mqttTopicPrefix,
      stateSetStyle: s.mqttStateSetStyle,
      username: auth.session.username || s.mqttUsername,
      password: auth.session.accessToken || s.mqttPassword,
      role: auth.session.role,
      authMode: auth.authMode,
    });
  }, [syncFromFhem]);

  // Initial boot sequence once localStorage rehydration completes
  useEffect(() => {
    if (!hasHydrated || bootStartedRef.current) return;

    let cancelled = false;
    (async () => {
      const runtimeConfig = await loadRuntimeConfig();
      if (cancelled || bootStartedRef.current) return;
      bootStartedRef.current = true;

      useSettingsStore.getState().applyRuntimeDefaults(runtimeConfig);
      useAuthStore.getState().applyRuntimeAuthConfig(runtimeConfig);

      // Handle OIDC PKCE callback (?code=...&state=...) when returning from Keycloak/IdP
      if (typeof window !== 'undefined' && runtimeConfig.authMode === 'oidc') {
        const params = new URLSearchParams(window.location.search);
        const code = params.get('code');
        const state = params.get('state') || '';
        const oidcErr = params.get('error_description') || params.get('error');
        if (oidcErr) {
          useAuthStore.getState().setAuthStatus('error', `OIDC sign-in failed: ${oidcErr}`);
          window.history.replaceState({}, '', window.location.pathname);
        } else if (code) {
          useAuthStore.getState().setAuthStatus('authenticating', null);
          try {
            const provider = getAuthProvider('oidc');
            if (provider.handleSsoCallback) {
              const oidcSession = await provider.handleSsoCallback(
                runtimeConfig.oidc,
                code,
                state,
                useAuthStore.getState().users
              );
              useAuthStore.getState().setSession(oidcSession, {
                sessionTimeoutHours:
                  useSettingsStore.getState().sessionTimeoutHours,
              });
            }
          } catch (err) {
            useAuthStore
              .getState()
              .setAuthStatus(
                'error',
                err instanceof Error ? err.message : 'OIDC callback failed.'
              );
          } finally {
            window.history.replaceState({}, '', window.location.pathname);
          }
        }
      }

      const authSession = useAuthStore.getState().session;
      if (!authSession) return;

      // Validate and slide the active session timer on boot
      if (!touchActiveSession({ force: true })) {
        return;
      }

      const settings = useSettingsStore.getState();
      const deviceStore = useDeviceStore.getState();

      if (
        (authSession.profile.mustChangePassword ||
          (authSession.totpSetupRequired &&
            !authSession.profile.totpEnabled)) &&
        (authSession.mode === 'dynamic_security' || authSession.isDemo)
      ) {
        return;
      }

      if (authSession.isDemo || (deviceStore.dataSourceMode === 'demo' && deviceStore.deviceIds.length > 0)) {
        if (deviceStore.deviceIds.length === 0 || deviceStore.dataSourceMode !== 'demo') {
          loadDemoHome();
        } else {
          mqttService.startDemoSimulation(
            settings.mqttTopicPrefix,
            settings.mqttStateSetStyle
          );
        }
        return;
      }

      // Serve immediately from localStorage cache for instant UI paint, and always
      // revalidate current FHEM device statuses in the background on page load/refresh.
      await refreshLiveDevices('boot', {
        silentRetryOnCached: deviceStore.deviceIds.length > 0,
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [hasHydrated, refreshLiveDevices, loadDemoHome, touchActiveSession]);

  // Apply updated sliding timeout window to the active session whenever Admin changes it
  useEffect(() => {
    if (!session) return;
    touchActiveSession({ force: true });
  }, [session?.username, sessionTimeoutHours, touchActiveSession]);

  // Reset sliding session inactivity timer on user interactions (throttled to 60s)
  useEffect(() => {
    if (!session || typeof window === 'undefined') return;
    const onUserActivity = () => {
      touchActiveSession();
    };
    window.addEventListener('pointerdown', onUserActivity, { passive: true });
    window.addEventListener('keydown', onUserActivity, { passive: true });
    window.addEventListener('touchstart', onUserActivity, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onUserActivity);
      window.removeEventListener('keydown', onUserActivity);
      window.removeEventListener('touchstart', onUserActivity);
    };
  }, [session?.username, touchActiveSession]);

  // Trigger live FHEM discovery/status refresh whenever an authenticated session is active or established
  useEffect(() => {
    if (!hasHydrated || !session || blockedBySecurityGate) return;
    const deviceStore = useDeviceStore.getState();
    if (session.isDemo) {
      if (deviceStore.dataSourceMode !== 'demo' || deviceStore.deviceIds.length === 0) {
        loadDemoHome();
      }
      return;
    }
    void refreshLiveDevices('session', {
      force: true,
      allowFromDemo: true,
      silentRetryOnCached:
        deviceStore.dataSourceMode === 'live' &&
        deviceStore.deviceIds.length > 0,
    });
  }, [
    hasHydrated,
    session?.username,
    session?.isDemo,
    blockedBySecurityGate,
    fhemBaseUrl,
    refreshLiveDevices,
    loadDemoHome,
  ]);

  // Maintain MQTT WebSocket connection aligned with authenticated session, RBAC role & settings
  useEffect(() => {
    if (!hasHydrated) return;

    if (!session) {
      mqttService.disconnect();
      return;
    }

    if (session.isDemo || dataSourceMode === 'demo') {
      mqttService.startDemoSimulation(mqttTopicPrefix, mqttStateSetStyle);
      return;
    }

    const devState = useDeviceStore.getState();
    const setState = useSettingsStore.getState();
    const scopedDeviceNames =
      session.role === 'User'
        ? resolveUserAllowedDevices({
            profile: session.profile,
            devices: devState.devices,
            visibleDeviceIds: devState.visibleDeviceIds,
            hiddenRooms: setState.hiddenRooms,
            hiddenDevices: setState.hiddenDevices,
            widgetTypeOverrides: setState.widgetTypeOverrides,
            sensorKindOverrides: setState.sensorKindOverrides,
            roomOverrides: setState.roomOverrides,
          }).mqttReadableDeviceIds
        : undefined;

    mqttService.connect({
      wsPathOrUrl: mqttWsPath,
      topicPrefix: mqttTopicPrefix,
      stateSetStyle: mqttStateSetStyle,
      username: session.username || mqttUsername,
      password: session.accessToken || mqttPassword,
      role: session.role,
      authMode,
      scopedDeviceNames,
    });
  }, [
    hasHydrated,
    session,
    authMode,
    dataSourceMode,
    mqttWsPath,
    mqttTopicPrefix,
    mqttStateSetStyle,
    mqttUsername,
    mqttPassword,
  ]);

  // Keep User's scoped MQTT subscriptions up to date after discovery, profile, or shared config updates
  useEffect(() => {
    if (!session || session.isDemo || session.role !== 'User' || mqttStatus !== 'connected') {
      return;
    }
    const devState = useDeviceStore.getState();
    const setState = useSettingsStore.getState();
    const scope = resolveUserAllowedDevices({
      profile: session.profile,
      devices: devState.devices,
      visibleDeviceIds: devState.visibleDeviceIds,
      hiddenRooms: setState.hiddenRooms,
      hiddenDevices: setState.hiddenDevices,
      widgetTypeOverrides: setState.widgetTypeOverrides,
      sensorKindOverrides: setState.sensorKindOverrides,
      roomOverrides: setState.roomOverrides,
      aliasOverrides: setState.aliasOverrides,
    });
    mqttService.updateUserScopedSubscriptions(scope.mqttReadableDeviceIds);
  }, [session, mqttStatus, deviceIds, sharedConfigUpdatedAt]);

  // Push local shared-config mutations to Mosquitto (retained) whenever live Admin MQTT is ready
  useEffect(() => {
    if (!hasHydrated || !sharedConfigPendingPush) return;
    if (!session || session.role !== 'Admin') return;
    if (session.isDemo || dataSourceMode !== 'live') {
      useSettingsStore.getState().setSharedConfigSyncState('local', null);
      return;
    }
    if (mqttStatus !== 'connected') {
      useSettingsStore.getState().setSharedConfigSyncState('pending', null);
      return;
    }
    mqttService.publishSharedConfig();
  }, [
    hasHydrated,
    session,
    dataSourceMode,
    mqttStatus,
    sharedConfigUpdatedAt,
    sharedConfigPendingPush,
  ]);

  // Also synchronize shared overrides across sibling browser tabs immediately via localStorage events
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== 'homepulse:settings:v1' || !event.newValue) return;
      try {
        const parsed = JSON.parse(event.newValue) as {
          state?: Record<string, unknown>;
        };
        const remote = parsed?.state;
        if (!remote || typeof remote !== 'object') return;
        const remoteUpdatedAt =
          typeof remote.sharedConfigUpdatedAt === 'number' &&
          Number.isFinite(remote.sharedConfigUpdatedAt)
            ? remote.sharedConfigUpdatedAt
            : 0;
        const current = useSettingsStore.getState();
        if (remoteUpdatedAt <= current.sharedConfigUpdatedAt) return;

        const clean = sanitizeSharedConfigData({
          widgetTypeOverrides: remote.widgetTypeOverrides as typeof current.widgetTypeOverrides,
          sensorKindOverrides: remote.sensorKindOverrides as typeof current.sensorKindOverrides,
          sensorEnergyReadingOverrides:
            remote.sensorEnergyReadingOverrides as typeof current.sensorEnergyReadingOverrides,
          aliasOverrides: remote.aliasOverrides as typeof current.aliasOverrides,
          roomOverrides: remote.roomOverrides as typeof current.roomOverrides,
          blindScaleDefault: remote.blindScaleDefault as typeof current.blindScaleDefault,
          blindScaleOverrides: remote.blindScaleOverrides as typeof current.blindScaleOverrides,
          buttonModeDefault: remote.buttonModeDefault as typeof current.buttonModeDefault,
          buttonModeOverrides: remote.buttonModeOverrides as typeof current.buttonModeOverrides,
          thermostatModeDefault:
            remote.thermostatModeDefault as typeof current.thermostatModeDefault,
          thermostatModeOverrides:
            remote.thermostatModeOverrides as typeof current.thermostatModeOverrides,
          hiddenRooms: remote.hiddenRooms as string[],
          hiddenDevices: remote.hiddenDevices as string[],
          hasVisibilityOverrides: Boolean(remote.hasVisibilityOverrides),
          hasBlindScaleOverrides: Boolean(remote.hasBlindScaleOverrides),
          loginDemoModeEnabled:
            typeof remote.loginDemoModeEnabled === 'boolean'
              ? remote.loginDemoModeEnabled
              : true,
          hasDemoModeOverride: Boolean(remote.hasDemoModeOverride),
          sessionTimeoutHours:
            typeof remote.sessionTimeoutHours === 'number'
              ? remote.sessionTimeoutHours
              : current.sessionTimeoutHours,
          hasSessionTimeoutOverride: Boolean(remote.hasSessionTimeoutOverride),
          totpRequiredGlobally: Boolean(remote.totpRequiredGlobally),
          hasTotpRequiredOverride: Boolean(remote.hasTotpRequiredOverride),
          dashboardDevices: remote.dashboardDevices as string[],
          dashboardShowResidents:
            typeof remote.dashboardShowResidents === 'boolean'
              ? remote.dashboardShowResidents
              : true,
          dashboardShowWeatherOutdoor:
            typeof remote.dashboardShowWeatherOutdoor === 'boolean'
              ? remote.dashboardShowWeatherOutdoor
              : true,
          dashboardShowActive:
            typeof remote.dashboardShowActive === 'boolean'
              ? remote.dashboardShowActive
              : true,
          indoorClimateTempSource:
            remote.indoorClimateTempSource as typeof current.indoorClimateTempSource,
          climateAlertIgnoredDevices:
            remote.climateAlertIgnoredDevices as string[],
          dbLogDevice:
            typeof remote.dbLogDevice === 'string' ? remote.dbLogDevice : '',
          plotWidgets: Array.isArray(remote.plotWidgets)
            ? (remote.plotWidgets as typeof current.plotWidgets)
            : [],
          energyDashboardConfig:
            remote.energyDashboardConfig as typeof current.energyDashboardConfig,
        });

        current.applyRemoteSharedConfig(
          {
            version: SHARED_CONFIG_SCHEMA_VERSION,
            updatedAt: remoteUpdatedAt,
            clientId: 'browser-tab',
            ...clean,
          },
          'storage'
        );
      } catch {
        // Ignore malformed storage frames
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Catch up missed non-retained FHEM readings whenever live MQTT reconnects after a drop
  useEffect(() => {
    if (!session || session.isDemo || dataSourceMode === 'demo') {
      hasConnectedMqttOnceRef.current = false;
      mqttNeedsCatchupRef.current = false;
      return;
    }
    if (mqttStatus === 'connected') {
      if (hasConnectedMqttOnceRef.current && mqttNeedsCatchupRef.current) {
        mqttNeedsCatchupRef.current = false;
        void refreshLiveDevices('mqtt-reconnect', { silentRetryOnCached: true });
      }
      hasConnectedMqttOnceRef.current = true;
    } else if (hasConnectedMqttOnceRef.current) {
      mqttNeedsCatchupRef.current = true;
    }
  }, [session, dataSourceMode, mqttStatus, refreshLiveDevices]);

  // Reconcile MQTT & refresh FHEM statuses when display turns on, tab wakes, or network returns
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const triggerWakeSync = (
      reason: AutoRefreshReason,
      opts?: { forceMqtt?: boolean; forceFhem?: boolean; cooldownMs?: number }
    ) => {
      if (useAuthStore.getState().session) {
        if (!touchActiveSession({ force: true })) {
          return;
        }
      }
      const sleptMs =
        hiddenAtRef.current !== null
          ? Math.max(0, Date.now() - hiddenAtRef.current)
          : 0;
      if (document.visibilityState === 'visible') {
        hiddenAtRef.current = null;
      }
      mqttService.ensureConnected({
        sleptMs,
        force: opts?.forceMqtt,
      });
      void refreshLiveDevices(reason, {
        force: opts?.forceFhem,
        silentRetryOnCached: true,
        cooldownMs: opts?.cooldownMs,
      });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAtRef.current = Date.now();
        return;
      }
      if (document.visibilityState === 'visible') {
        triggerWakeSync('visibility');
      }
    };

    const handlePageHide = () => {
      hiddenAtRef.current = Date.now();
    };

    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted || hiddenAtRef.current !== null) {
        triggerWakeSync('pageshow', {
          forceMqtt: Boolean(event.persisted),
          forceFhem: Boolean(event.persisted),
        });
      }
    };

    const handleFocus = () => {
      if (document.visibilityState === 'visible') {
        triggerWakeSync('focus', {
          cooldownMs: hiddenAtRef.current !== null ? AUTO_REFRESH_COOLDOWN_MS : 10_000,
        });
      }
    };

    const handleResume = () => {
      triggerWakeSync('resume', { forceMqtt: true });
    };

    const handleOnline = () => {
      triggerWakeSync('online', { forceMqtt: true });
    };

    lastHeartbeatAtRef.current = Date.now();
    const heartbeatId = window.setInterval(() => {
      const now = Date.now();
      const elapsed = now - lastHeartbeatAtRef.current;
      lastHeartbeatAtRef.current = now;

      const activeAuth = useAuthStore.getState();
      if (activeAuth.session && isSessionExpired(activeAuth.session, now)) {
        mqttService.disconnect();
        useSettingsStore.getState().updateSettings({ mqttPassword: '' });
        activeAuth.expireSession(
          'Session expired due to inactivity. Please sign in again.'
        );
        return;
      }

      if (document.visibilityState !== 'visible') return;

      if (elapsed >= CLOCK_JUMP_THRESHOLD_MS) {
        touchActiveSession({ force: true });
        mqttService.ensureConnected({ sleptMs: elapsed, force: true });
        void refreshLiveDevices('clock-jump', {
          force: true,
          silentRetryOnCached: true,
        });
        return;
      }

      const settings = useSettingsStore.getState();
      if (useDeviceStore.getState().isCacheStale(settings.cacheTtlMs, now)) {
        void refreshLiveDevices('ttl-expired', { silentRetryOnCached: true });
      }
    }, HEARTBEAT_INTERVAL_MS);

    document.addEventListener('visibilitychange', handleVisibilityChange);
    document.addEventListener('resume', handleResume);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('online', handleOnline);
    return () => {
      window.clearInterval(heartbeatId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      document.removeEventListener('resume', handleResume);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('online', handleOnline);
    };
  }, [refreshLiveDevices, touchActiveSession]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      clearWakeRetryTimer();
      abortRef.current?.abort();
      mqttService.disconnect();
    };
  }, [clearWakeRetryTimer]);

  const sendCommand = useCallback(
    (deviceName: string, command: string, value: string) => {
      if (useAuthStore.getState().session && !touchActiveSession()) {
        return false;
      }
      return mqttService.publishCommand(deviceName, command, value);
    },
    [touchActiveSession]
  );

  return {
    syncFromFhem,
    loadDemoHome,
    switchToLive,
    sendCommand,
    fhemBaseUrl,
    cacheTtlMs,
  };
}
