import mqtt, { type IClientOptions, type MqttClient } from 'mqtt';
import {
  ensureAuthHelperBootstrapped,
  resolveMqttWebSocketUrl,
  syncPublicRuntimeConfig,
} from '../../config/runtimeConfig';
import {
  DYNSEC_CONTROL_TOPIC,
  DYNSEC_GROUP_ADMIN,
  DYNSEC_RESPONSE_TOPIC,
  DYNSEC_ROLE_ADMIN,
  DYNSEC_ROLE_DYNSEC_ADMIN,
  parseDynSecResponse,
  parseSingleUserProfile,
  parseUserProfilesPayload,
  serializeDynSecRequest,
  serializeSingleUserProfile,
  serializeUserProfilesPayload,
} from '../auth/dynsec';
import { canOperateDevice, resolveUserAllowedDevices } from '../auth/rbac';
import { shouldForceMqttReconnect } from '../fhem/syncPolicy';
import {
  blindOpenPercentToRaw,
  getBlindMeta,
  getLightSceneMeta,
  resolveBlindInversionOverride,
} from '../fhem/widgetMapper';
import { useAudiobookshelfStore } from '../../store/useAudiobookshelfStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useDeviceStore } from '../../store/useDeviceStore';
import {
  extractSharedConfigData,
  useSettingsStore,
} from '../../store/useSettingsStore';
import type {
  AuthMode,
  DynSecCommand,
  DynSecResponsePayload,
  UserAccessProfile,
  UserRole,
} from '../../types/auth';
import type { MqttStateSetStyle } from '../../types/fhem';
import {
  hasCustomSharedConfig,
  parseSharedConfigPayload,
  resolveIncomingSharedConfig,
  serializeSharedConfig,
  summarizeSharedConfig,
} from './sharedConfig';
import {
  buildAbsStateWildcardTopic,
  buildFhemCommandTopic,
  buildSharedConfigTopic,
  buildSubscribeWildcard,
  buildUserProfilesTopic,
  buildUserProfileTopic,
  isSharedConfigTopic,
  isUserProfilesTopic,
  isUserProfileTopic,
  parseAbsStateTopic,
  parseFhemReadingTopic,
} from './topics';

export interface MqttConnectParams {
  wsPathOrUrl: string;
  topicPrefix: string;
  stateSetStyle: MqttStateSetStyle;
  username?: string;
  password?: string;
  role?: UserRole;
  authMode?: AuthMode;
  scopedDeviceNames?: string[];
  force?: boolean;
}

export interface BrokerAuthResult {
  role: UserRole;
  profile: UserAccessProfile | null;
}

class HomePulseMqttService {
  private client: MqttClient | null = null;
  private readonly decoder = new TextDecoder('utf-8');
  private readonly instanceClientId = `hp_${Math.random().toString(16).slice(2, 10)}`;
  private topicPrefix = 'fhem';
  private stateSetStyle: MqttStateSetStyle = 'bare';
  private activeKey = '';
  private activePassword = '';
  private demoTimer: number | null = null;
  private sharedConfigReady = false;
  private receivedBrokerSharedConfig = false;
  private sharedConfigBootstrapTimer: number | null = null;
  private sharedConfigEchoTimer: number | null = null;
  private lastPublishedSharedConfigAt = 0;
  private activeRole: UserRole = 'Admin';
  private activeUsername = '';
  private activeAuthMode: AuthMode = 'dynamic_security';
  private latestScopedDeviceNames: string[] = [];
  private subscribedTopics = new Set<string>();
  private lastConnectParams: MqttConnectParams | null = null;
  private lastActivityAt = 0;
  private dynSecWaiters: Array<{
    resolve: (payload: DynSecResponsePayload) => void;
    reject: (err: Error) => void;
    timer: number | null;
  }> = [];

  /**
   * Authenticates directly against Mosquitto over WebSockets (`/ws`) for
   * `dynamic_security` mode, probing `$CONTROL/dynamic-security/v1` to verify
   * whether the authenticated broker account holds `Admin` or `User` authority.
   */
  authenticateWithBroker(params: {
    wsPathOrUrl: string;
    topicPrefix: string;
    username: string;
    password: string;
  }): Promise<BrokerAuthResult> {
    const url = resolveMqttWebSocketUrl(params.wsPathOrUrl);
    const username = params.username.trim();
    const prefix = params.topicPrefix.trim().replace(/^\/+|\/+$/g, '') || 'fhem';

    return new Promise<BrokerAuthResult>((resolve, reject) => {
      let settled = false;
      let resolvedRole: UserRole = 'User';
      let resolvedProfile: UserAccessProfile | null = null;
      let gotDynSecClient = false;
      let gotOwnProfile = false;
      let probeTimer: number | null = null;
      let connectTimeoutTimer: number | null = null;

      let probeClient: MqttClient | null = null;

      const cleanup = () => {
        if (probeTimer !== null) {
          window.clearTimeout(probeTimer);
          probeTimer = null;
        }
        if (connectTimeoutTimer !== null) {
          window.clearTimeout(connectTimeoutTimer);
          connectTimeoutTimer = null;
        }
        if (probeClient) {
          try {
            probeClient.removeAllListeners();
            probeClient.end(true);
          } catch {
            // Ignore cleanup errors
          }
          probeClient = null;
        }
      };

      const finish = (role: UserRole, profile: UserAccessProfile | null) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve({ role, profile });
      };

      const fail = (message: string) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(message));
      };

      try {
        probeClient = mqtt.connect(url, {
          protocolVersion: 4,
          clean: true,
          reconnectPeriod: 0,
          connectTimeout: 8000,
          keepalive: 20,
          clientId: `hp_auth_${Math.random().toString(16).slice(2, 10)}`,
          username,
          password: params.password,
        });
      } catch (err) {
        fail(err instanceof Error ? err.message : 'Invalid MQTT WebSocket URL');
        return;
      }

      if (typeof window !== 'undefined') {
        connectTimeoutTimer = window.setTimeout(() => {
          fail('Timed out connecting to Mosquitto WebSocket broker.');
        }, 9000);
      }

      const ownProfileTopic = buildUserProfileTopic(prefix, username);

      probeClient.on('error', (err) => {
        const code = (err as { code?: number } | null)?.code;
        const msg = err?.message || 'Authentication failed';
        if (
          code === 4 ||
          code === 5 ||
          /not authorized|bad user ?name|bad password/i.test(msg)
        ) {
          fail('Invalid username or password (rejected by Mosquitto Dynamic Security).');
          return;
        }
        fail(`Broker connection error: ${msg}`);
      });

      probeClient.on('connect', () => {
        if (connectTimeoutTimer !== null) {
          window.clearTimeout(connectTimeoutTimer);
          connectTimeoutTimer = null;
        }
        if (!probeClient) return;

        probeClient.subscribe(
          [DYNSEC_RESPONSE_TOPIC, ownProfileTopic],
          { qos: 0 },
          () => {
            if (!probeClient || settled) return;
            probeClient.publish(
              DYNSEC_CONTROL_TOPIC,
              serializeDynSecRequest([{ command: 'getClient', username }]),
              { qos: 0 }
            );
            if (typeof window !== 'undefined') {
              probeTimer = window.setTimeout(() => {
                finish(resolvedRole, resolvedProfile);
              }, 1200);
            } else {
              finish(resolvedRole, resolvedProfile);
            }
          }
        );
      });

      probeClient.on('message', (topic, payloadBuffer) => {
        const text =
          typeof payloadBuffer === 'string'
            ? payloadBuffer
            : this.decoder.decode(payloadBuffer);

        if (topic === ownProfileTopic) {
          gotOwnProfile = true;
          const parsed = parseSingleUserProfile(text);
          if (parsed) {
            resolvedProfile = parsed;
            if (parsed.role === 'Admin' && resolvedRole !== 'Admin') {
              // Profile never overrides broker-denied Admin; broker DynSec is authoritative
            }
          }
          if (gotDynSecClient) {
            finish(resolvedRole, resolvedProfile);
          }
          return;
        }

        if (topic === DYNSEC_RESPONSE_TOPIC) {
          const resp = parseDynSecResponse(text);
          const item = resp?.responses.find((r) => r.command === 'getClient');
          if (item && !item.error && item.data) {
            const clientObj = item.data.client as
              | {
                  disabled?: boolean;
                  groups?: Array<{ groupname?: string }>;
                  roles?: Array<{ rolename?: string }>;
                }
              | undefined;
            if (clientObj?.disabled) {
              fail('This account has been disabled by an administrator.');
              return;
            }
            const groups = (clientObj?.groups ?? []).map((g) =>
              (g.groupname || '').toLowerCase()
            );
            const roles = (clientObj?.roles ?? []).map((r) =>
              (r.rolename || '').toLowerCase()
            );
            const isBrokerAdmin =
              groups.includes(DYNSEC_GROUP_ADMIN.toLowerCase()) ||
              roles.includes(DYNSEC_ROLE_ADMIN.toLowerCase()) ||
              roles.includes(DYNSEC_ROLE_DYNSEC_ADMIN.toLowerCase()) ||
              roles.includes('admin');
            resolvedRole = isBrokerAdmin ? 'Admin' : 'User';
            gotDynSecClient = true;
            if (gotOwnProfile || typeof window === 'undefined') {
              finish(resolvedRole, resolvedProfile);
            } else {
              // Give retained ownProfileTopic a brief window to arrive so flags like
              // `mustChangePassword` are present immediately on sign-in.
              if (probeTimer !== null) {
                window.clearTimeout(probeTimer);
              }
              probeTimer = window.setTimeout(() => {
                finish(resolvedRole, resolvedProfile);
              }, 250);
            }
          }
        }
      });
    });
  }

  connect(params: MqttConnectParams): void {
    this.stopDemoSimulation();

    const url = resolveMqttWebSocketUrl(params.wsPathOrUrl);
    this.topicPrefix = params.topicPrefix;
    this.stateSetStyle = params.stateSetStyle;
    this.activeRole = params.role ?? 'Admin';
    this.activeUsername = (params.username || '').trim();
    this.activeAuthMode = params.authMode ?? 'dynamic_security';

    const nextKey = [
      url,
      params.topicPrefix,
      params.stateSetStyle,
      this.activeUsername,
      this.activeRole,
      this.activeAuthMode,
    ].join('|');
    const nextPassword = params.password || '';

    if (
      !params.force &&
      this.client &&
      this.activeKey === nextKey &&
      this.activePassword === nextPassword
    ) {
      if (this.client.connected && useDeviceStore.getState().mqttStatus !== 'connected') {
        useDeviceStore.getState().setMqttState('connected', null);
      }
      if (this.activeRole === 'User' && params.scopedDeviceNames) {
        this.latestScopedDeviceNames = [...params.scopedDeviceNames];
        this.updateUserScopedSubscriptions(params.scopedDeviceNames);
      }
      return;
    }

    this.disconnect();
    this.activeKey = nextKey;
    this.activePassword = nextPassword;
    this.latestScopedDeviceNames = params.scopedDeviceNames
      ? [...params.scopedDeviceNames]
      : [];
    this.lastConnectParams = {
      ...params,
      scopedDeviceNames: [...this.latestScopedDeviceNames],
    };
    this.subscribedTopics.clear();

    const store = useDeviceStore.getState();
    store.setMqttState('connecting', null);

    const options: IClientOptions = {
      protocolVersion: 4,
      clean: true,
      reconnectPeriod: 4000,
      connectTimeout: 10000,
      keepalive: 30,
      clientId: `homepulse_${Math.random().toString(16).slice(2, 10)}`,
    };

    if (params.username) {
      options.username = params.username;
    }
    if (params.password) {
      options.password = params.password;
    }

    let client: MqttClient;
    try {
      client = mqtt.connect(url, options);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid MQTT WebSocket URL';
      store.setMqttState('error', msg);
      return;
    }

    this.client = client;

    client.on('connect', () => {
      if (this.client !== client) return;
      this.lastActivityAt = Date.now();
      const s = useDeviceStore.getState();
      s.setMqttState('connected', null);

      this.sharedConfigReady = false;
      this.receivedBrokerSharedConfig = false;
      this.subscribedTopics.clear();
      this.clearSharedConfigTimers();

      if (this.activeRole !== 'Admin') {
        const coreTopics = this.buildUserCoreTopics();
        const deviceTopics = this.buildUserDeviceTopics(
          this.latestScopedDeviceNames
        );

        const recordGrants = (
          requested: readonly string[],
          granted?: ReadonlyArray<{ topic: string; qos: number }>
        ) => {
          const denied: string[] = [];
          if (Array.isArray(granted) && granted.length > 0) {
            for (const g of granted) {
              if (g.qos >= 128) {
                denied.push(g.topic);
              } else {
                this.subscribedTopics.add(g.topic);
              }
            }
          } else {
            for (const t of requested) {
              this.subscribedTopics.add(t);
            }
          }
          if (denied.length > 0) {
            useDeviceStore.getState().appendMqttLog({
              direction: 'in',
              topic: denied[0],
              payload: `ACL denied subscription on ${denied.length} topic(s) — ask Admin to Save & Sync ACLs`,
              device: '_homepulse',
              reading: 'acl',
            });
          }
        };

        client.subscribe(coreTopics, { qos: 0 }, (err, granted) => {
          if (this.client !== client) return;
          if (!err) {
            recordGrants(coreTopics, granted);
          } else if (Array.isArray(granted) && granted.length > 0) {
            recordGrants(coreTopics, granted);
          }

          this.sharedConfigReady = true;
          useSettingsStore.getState().setSharedConfigSyncState('synced', null, {
            clearPending: true,
            syncedAt: Date.now(),
          });

          if (deviceTopics.length > 0 && client.connected) {
            client.subscribe(deviceTopics, { qos: 0 }, (devErr, devGranted) => {
              if (this.client !== client) return;
              if (!devErr || (Array.isArray(devGranted) && devGranted.length > 0)) {
                recordGrants(deviceTopics, devGranted);
              }
              if (devErr && !Array.isArray(devGranted)) {
                useDeviceStore.getState().appendMqttLog({
                  direction: 'in',
                  topic: deviceTopics[0],
                  payload: `Partial device subscribe notice: ${devErr.message}`,
                  device: '_homepulse',
                  reading: 'acl',
                });
              }
            });
          }
        });
        return;
      }

      if (
        this.activeAuthMode === 'dynamic_security' &&
        this.activeUsername &&
        this.activePassword
      ) {
        void ensureAuthHelperBootstrapped({
          username: this.activeUsername,
          password: this.activePassword,
        });
      }

      const topicsToSub = this.buildInitialTopics();

      client.subscribe(topicsToSub, { qos: 0 }, (err, granted) => {
        if (this.client !== client) return;
        const grantedOk = Array.isArray(granted)
          ? granted.filter((g) => g.qos < 128)
          : [];
        if (err && grantedOk.length === 0) {
          useDeviceStore
            .getState()
            .setMqttState(
              'error',
              `Subscribe failed (${topicsToSub[0]}): ${err.message}`
            );
          return;
        }
        if (grantedOk.length > 0) {
          for (const g of grantedOk) {
            this.subscribedTopics.add(g.topic);
          }
        } else {
          for (const t of topicsToSub) {
            this.subscribedTopics.add(t);
          }
        }

        // Wait briefly for Mosquitto to deliver any existing retained shared config
        // before deciding whether to initialize the broker from local overrides.
        if (typeof window !== 'undefined') {
          this.sharedConfigBootstrapTimer = window.setTimeout(() => {
            this.sharedConfigBootstrapTimer = null;
            if (
              this.client !== client ||
              !client.connected ||
              this.receivedBrokerSharedConfig
            ) {
              return;
            }
            this.sharedConfigReady = true;
            const settings = useSettingsStore.getState();
            const hasLegacyLocal =
              settings.sharedConfigUpdatedAt === 0 &&
              hasCustomSharedConfig(extractSharedConfigData(settings));
            if (settings.sharedConfigPendingPush || hasLegacyLocal) {
              this.publishSharedConfig({ force: hasLegacyLocal });
            } else {
              settings.setSharedConfigSyncState('synced', null, {
                syncedAt: Date.now(),
              });
            }
          }, 1500);
        } else {
          this.sharedConfigReady = true;
        }
      });
    });

    client.on('reconnect', () => {
      if (this.client !== client) return;
      const prevErr = useDeviceStore.getState().mqttError;
      useDeviceStore.getState().setMqttState('reconnecting', prevErr);
    });

    client.on('offline', () => {
      if (this.client !== client) return;
      const prevErr = useDeviceStore.getState().mqttError;
      useDeviceStore
        .getState()
        .setMqttState('reconnecting', prevErr || 'Broker offline');
    });

    client.on('close', () => {
      if (this.client !== client) return;
      const state = useDeviceStore.getState();
      if (
        client.reconnecting ||
        state.mqttStatus === 'connected' ||
        state.mqttStatus === 'connecting'
      ) {
        state.setMqttState('reconnecting', state.mqttError);
      }
    });

    client.on('error', (err) => {
      if (this.client !== client) return;
      const code = (err as { code?: number } | null)?.code;
      const msg = err?.message || 'MQTT connection error';
      const isAuthError =
        code === 4 ||
        code === 5 ||
        /not authorized|bad user ?name|bad password/i.test(msg);

      if (isAuthError) {
        const hadConnectedBefore = this.lastActivityAt > 0;
        this.client = null;
        this.activeKey = '';
        this.activePassword = '';
        this.lastConnectParams = null;
        this.lastActivityAt = 0;
        try {
          client.removeAllListeners();
          client.end(true);
        } catch {
          // Ignore teardown errors
        }

        const authState = useAuthStore.getState();
        const activeSess = authState.session;
        if (
          activeSess &&
          !activeSess.isDemo &&
          activeSess.mode === 'dynamic_security' &&
          (activeSess.role === 'User' || !hadConnectedBefore)
        ) {
          useSettingsStore.getState().updateSettings({ mqttPassword: '' });
          authState.expireSession(
            'Your session credentials were rejected by Mosquitto. Please sign in again.'
          );
          useDeviceStore.getState().setMqttState('disconnected', null);
          return;
        }

        useDeviceStore
          .getState()
          .setMqttState(
            'error',
            `Authentication failed (${msg}) — verify MQTT username & password, then click Save & Apply.`
          );
        return;
      }

      // If the socket is still connected, ignore transient non-fatal errors
      if (client.connected) {
        return;
      }

      // During container restarts, keep status as 'reconnecting' while mqtt.js retries
      if (client.reconnecting) {
        useDeviceStore.getState().setMqttState('reconnecting', msg);
        return;
      }

      useDeviceStore.getState().setMqttState('error', msg);
    });

    client.on('packetreceive', () => {
      if (this.client !== client) return;
      this.lastActivityAt = Date.now();
    });

    client.on('message', (topic, payloadBuffer) => {
      if (this.client !== client) return;
      this.lastActivityAt = Date.now();
      const payload =
        typeof payloadBuffer === 'string'
          ? payloadBuffer
          : this.decoder.decode(payloadBuffer);

      if (topic === DYNSEC_RESPONSE_TOPIC) {
        const parsedDynSec = parseDynSecResponse(payload);
        if (parsedDynSec) {
          const waiter = this.dynSecWaiters.shift();
          if (waiter) {
            if (waiter.timer !== null && typeof window !== 'undefined') {
              window.clearTimeout(waiter.timer);
            }
            waiter.resolve(parsedDynSec);
          }
        }
        return;
      }

      if (isSharedConfigTopic(topic, this.topicPrefix)) {
        this.handleIncomingSharedConfig(topic, payload);
        return;
      }

      if (isUserProfilesTopic(topic, this.topicPrefix)) {
        const parsedProfiles = parseUserProfilesPayload(payload);
        if (parsedProfiles) {
          useAuthStore
            .getState()
            .applyRemoteUsers(parsedProfiles.users, parsedProfiles.updatedAt, false);
        }
        return;
      }

      if (
        this.activeUsername &&
        isUserProfileTopic(topic, this.topicPrefix, this.activeUsername)
      ) {
        const parsedOwn = parseSingleUserProfile(payload);
        if (parsedOwn) {
          useAuthStore.getState().applyOwnUserProfile(parsedOwn);
        }
        return;
      }

      const absCastDevice = parseAbsStateTopic(topic, this.topicPrefix);
      if (absCastDevice) {
        useAudiobookshelfStore
          .getState()
          .applyRemoteSession(absCastDevice, payload);
        return;
      }

      const parsed = parseFhemReadingTopic(topic, this.topicPrefix);
      const s = useDeviceStore.getState();

      s.appendMqttLog({
        direction: 'in',
        topic,
        payload,
        device: parsed?.device,
        reading: parsed?.reading,
      });

      if (parsed) {
        s.updateReading(parsed.device, parsed.reading, payload);
      }
    });
  }

  /**
   * Reconciles live socket status or recycles a stale/dropped WebSocket when a
   * mobile/tablet browser wakes from display sleep or regains network connectivity.
   * Returns true if a fresh reconnect was initiated.
   */
  ensureConnected(options?: { sleptMs?: number; force?: boolean }): boolean {
    if (useDeviceStore.getState().dataSourceMode === 'demo') return false;
    if (!this.lastConnectParams) return false;

    const shouldReconnect = shouldForceMqttReconnect({
      hasClient: Boolean(this.client),
      isConnected: Boolean(this.client?.connected),
      isReconnecting: Boolean(this.client?.reconnecting),
      lastActivityAt: this.lastActivityAt,
      now: Date.now(),
      sleptMs: options?.sleptMs,
      force: options?.force,
    });

    if (shouldReconnect) {
      this.connect({
        ...this.lastConnectParams,
        scopedDeviceNames: [...this.latestScopedDeviceNames],
        force: true,
      });
      return true;
    }

    if (
      this.client?.connected &&
      useDeviceStore.getState().mqttStatus !== 'connected'
    ) {
      useDeviceStore.getState().setMqttState('connected', null);
    }
    return false;
  }

  disconnect(): void {
    this.stopDemoSimulation();
    this.clearSharedConfigTimers();
    this.sharedConfigReady = false;
    this.receivedBrokerSharedConfig = false;
    this.activeKey = '';
    this.activePassword = '';
    this.latestScopedDeviceNames = [];
    this.lastConnectParams = null;
    this.lastActivityAt = 0;
    this.subscribedTopics.clear();
    while (this.dynSecWaiters.length > 0) {
      const w = this.dynSecWaiters.shift();
      if (w) {
        if (w.timer !== null && typeof window !== 'undefined') {
          window.clearTimeout(w.timer);
        }
        w.reject(new Error('MQTT client disconnected'));
      }
    }
    if (this.client) {
      const old = this.client;
      this.client = null;
      try {
        old.removeAllListeners();
        old.end(true);
      } catch {
        // Ignore teardown errors
      }
    }
    useDeviceStore.getState().setMqttState('disconnected', null);
    const settings = useSettingsStore.getState();
    settings.setSharedConfigSyncState(
      settings.sharedConfigPendingPush ? 'pending' : 'local',
      null
    );
  }

  startDemoSimulation(topicPrefix: string, stateSetStyle: MqttStateSetStyle): void {
    this.disconnect();
    this.topicPrefix = topicPrefix;
    this.stateSetStyle = stateSetStyle;
    useDeviceStore.getState().setMqttState('connected', null);
    useSettingsStore.getState().setSharedConfigSyncState('local', null);

    // Emit realistic, infrequent granular telemetry ticks so users can inspect
    // live MQTT updates without re-rendering unrelated device cards.
    if (typeof window !== 'undefined') {
      this.demoTimer = window.setInterval(() => {
        const store = useDeviceStore.getState();
        if (store.dataSourceMode !== 'demo') return;

        const deskPlug = store.devices.bu_DeskPlug;
        if (deskPlug && deskPlug.readings.state?.value === 'on') {
          const base = Number(deskPlug.readings.power?.value || 142);
          const jitter = (Math.random() - 0.5) * 4.5;
          const next = Math.max(20, Math.min(260, base + jitter)).toFixed(1);
          const topic = `${this.topicPrefix}/bu_DeskPlug/power`;
          store.updateReading('bu_DeskPlug', 'power', next);
          store.appendMqttLog({
            direction: 'in',
            topic,
            payload: next,
            device: 'bu_DeskPlug',
            reading: 'power',
          });
        }
      }, 6000);
    }
  }

  private stopDemoSimulation(): void {
    if (this.demoTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.demoTimer);
      this.demoTimer = null;
    }
  }

  private clearSharedConfigTimers(): void {
    if (typeof window === 'undefined') return;
    if (this.sharedConfigBootstrapTimer !== null) {
      window.clearTimeout(this.sharedConfigBootstrapTimer);
      this.sharedConfigBootstrapTimer = null;
    }
    if (this.sharedConfigEchoTimer !== null) {
      window.clearTimeout(this.sharedConfigEchoTimer);
      this.sharedConfigEchoTimer = null;
    }
  }

  private handleIncomingSharedConfig(topic: string, rawPayload: string): void {
    this.receivedBrokerSharedConfig = true;
    this.sharedConfigReady = true;
    if (this.sharedConfigBootstrapTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.sharedConfigBootstrapTimer);
      this.sharedConfigBootstrapTimer = null;
    }

    const parsed = parseSharedConfigPayload(rawPayload);
    if (!parsed) {
      useDeviceStore.getState().appendMqttLog({
        direction: 'in',
        topic,
        payload: '(ignored invalid shared config payload)',
        device: '_homepulse',
        reading: 'config',
      });
      return;
    }

    useDeviceStore.getState().appendMqttLog({
      direction: 'in',
      topic,
      payload: summarizeSharedConfig(parsed),
      device: '_homepulse',
      reading: 'config',
    });

    const settings = useSettingsStore.getState();
    const decision = resolveIncomingSharedConfig(parsed, {
      data: extractSharedConfigData(settings),
      updatedAt: settings.sharedConfigUpdatedAt,
      pendingPush: settings.sharedConfigPendingPush,
      myClientId: this.instanceClientId,
    });

    if (decision === 'ack_own') {
      if (this.sharedConfigEchoTimer !== null && typeof window !== 'undefined') {
        window.clearTimeout(this.sharedConfigEchoTimer);
        this.sharedConfigEchoTimer = null;
      }
      settings.setSharedConfigSyncState('synced', null, {
        clearPending: true,
        syncedAt: Date.now(),
      });
      return;
    }

    if (decision === 'apply_remote') {
      if (this.sharedConfigEchoTimer !== null && typeof window !== 'undefined') {
        window.clearTimeout(this.sharedConfigEchoTimer);
        this.sharedConfigEchoTimer = null;
      }
      this.lastPublishedSharedConfigAt = parsed.updatedAt;
      settings.applyRemoteSharedConfig(parsed);
      if (
        this.activeRole === 'Admin' &&
        this.activeAuthMode === 'dynamic_security' &&
        this.activeUsername &&
        this.activePassword &&
        (parsed.hasDemoModeOverride ||
          parsed.hasSessionTimeoutOverride ||
          parsed.hasTotpRequiredOverride)
      ) {
        void syncPublicRuntimeConfig({
          username: this.activeUsername,
          password: this.activePassword,
          loginDemoModeEnabled: parsed.loginDemoModeEnabled,
          hasDemoModeOverride: parsed.hasDemoModeOverride,
          sessionTimeoutHours: parsed.sessionTimeoutHours,
          hasSessionTimeoutOverride: parsed.hasSessionTimeoutOverride,
          totpRequiredGlobally: parsed.totpRequiredGlobally,
          hasTotpRequiredOverride: parsed.hasTotpRequiredOverride,
          updatedAt: parsed.updatedAt,
        });
      }
      return;
    }

    if (decision === 'push_local') {
      this.publishSharedConfig();
    }
  }

  private buildUserCoreTopics(): string[] {
    const topics = [
      buildSharedConfigTopic(this.topicPrefix),
      buildAbsStateWildcardTopic(this.topicPrefix),
    ];
    if (this.activeUsername) {
      topics.push(buildUserProfileTopic(this.topicPrefix, this.activeUsername));
    }
    return Array.from(new Set(topics));
  }

  private buildUserDeviceTopics(scopedDeviceNames?: readonly string[]): string[] {
    if (!scopedDeviceNames || scopedDeviceNames.length === 0) return [];
    const prefix = this.topicPrefix.trim().replace(/^\/+|\/+$/g, '') || 'fhem';
    const topics: string[] = [];
    for (const dev of scopedDeviceNames) {
      const clean = dev.trim();
      if (clean) topics.push(`${prefix}/${clean}/+`);
    }
    return Array.from(new Set(topics));
  }

  private buildInitialTopics(scopedDeviceNames?: readonly string[]): string[] {
    if (this.activeRole === 'Admin') {
      const topics = [buildSubscribeWildcard(this.topicPrefix)];
      if (this.activeAuthMode === 'dynamic_security') {
        topics.push(DYNSEC_RESPONSE_TOPIC);
      }
      return topics;
    }

    return Array.from(
      new Set([
        ...this.buildUserCoreTopics(),
        ...this.buildUserDeviceTopics(scopedDeviceNames),
      ])
    );
  }

  /**
   * Incrementally subscribes a `User` session to newly resolved allowed device
   * telemetry topics without reconnecting the WebSocket.
   */
  updateUserScopedSubscriptions(deviceNames: readonly string[]): void {
    this.latestScopedDeviceNames = [...deviceNames];
    if (this.lastConnectParams) {
      this.lastConnectParams = {
        ...this.lastConnectParams,
        scopedDeviceNames: [...deviceNames],
      };
    }
    if (
      !this.client ||
      !this.client.connected ||
      this.activeRole !== 'User'
    ) {
      return;
    }
    const nextTopics = this.buildUserDeviceTopics(deviceNames).filter(
      (filter) => !this.subscribedTopics.has(filter)
    );
    if (nextTopics.length === 0) return;

    this.client.subscribe(nextTopics, { qos: 0 }, (err, granted) => {
      if (Array.isArray(granted) && granted.length > 0) {
        for (const g of granted) {
          if (g.qos < 128) this.subscribedTopics.add(g.topic);
        }
      } else if (!err) {
        for (const t of nextTopics) this.subscribedTopics.add(t);
      }
    });
  }

  /**
   * Sends a batch of Mosquitto Dynamic Security Plugin commands to
   * `$CONTROL/dynamic-security/v1` and awaits the correlated broker response.
   * Strictly restricted to authenticated `Admin` sessions.
   */
  sendDynSecCommands(
    commands: readonly DynSecCommand[]
  ): Promise<DynSecResponsePayload> {
    const auth = useAuthStore.getState();
    if (auth.session?.role !== 'Admin') {
      return Promise.reject(
        new Error('Only administrators may execute Dynamic Security commands.')
      );
    }
    if (!this.client || !this.client.connected) {
      return Promise.reject(
        new Error('MQTT broker is not connected.')
      );
    }

    const payload = serializeDynSecRequest(commands);
    const activeClient = this.client;

    return new Promise<DynSecResponsePayload>((resolve, reject) => {
      const waiter: {
        resolve: (p: DynSecResponsePayload) => void;
        reject: (e: Error) => void;
        timer: number | null;
      } = {
        resolve,
        reject,
        timer: null,
      };

      if (typeof window !== 'undefined') {
        waiter.timer = window.setTimeout(() => {
          const idx = this.dynSecWaiters.indexOf(waiter);
          if (idx !== -1) this.dynSecWaiters.splice(idx, 1);
          reject(
            new Error(
              'Timed out waiting for Mosquitto $CONTROL/dynamic-security/v1/response. Verify mosquitto_dynamic_security.so is enabled and your account has dynsec-admin role.'
            )
          );
        }, 6000);
      }

      this.dynSecWaiters.push(waiter);
      activeClient.publish(DYNSEC_CONTROL_TOPIC, payload, { qos: 1 }, (err) => {
        if (err) {
          const idx = this.dynSecWaiters.indexOf(waiter);
          if (idx !== -1) this.dynSecWaiters.splice(idx, 1);
          if (waiter.timer !== null && typeof window !== 'undefined') {
            window.clearTimeout(waiter.timer);
          }
          reject(new Error(`Failed to publish DynSec command: ${err.message}`));
        }
      });
    });
  }

  /**
   * Publishes retained HomePulse user profiles (Admin-only) so both Admin views
   * and restricted User sessions receive live room/device/roommate assignments.
   */
  publishUserProfiles(
    users: readonly UserAccessProfile[],
    deletedUsername?: string
  ): boolean {
    const auth = useAuthStore.getState();
    if (auth.session?.role !== 'Admin') return false;
    if (useDeviceStore.getState().dataSourceMode === 'demo') return true;
    if (!this.client || !this.client.connected) return false;

    const directoryTopic = buildUserProfilesTopic(this.topicPrefix);
    this.client.publish(
      directoryTopic,
      serializeUserProfilesPayload(users, Date.now()),
      { qos: 1, retain: true }
    );

    for (const u of users) {
      const perUserTopic = buildUserProfileTopic(this.topicPrefix, u.username);
      this.client.publish(perUserTopic, serializeSingleUserProfile(u), {
        qos: 1,
        retain: true,
      });
    }

    if (deletedUsername) {
      const deletedTopic = buildUserProfileTopic(
        this.topicPrefix,
        deletedUsername
      );
      this.client.publish(deletedTopic, '', { qos: 1, retain: true });
    }

    return true;
  }

  /**
   * Publishes shared HomePulse overrides (widget types, sensor types, blind scale,
   * hidden rooms/devices) as a retained MQTT message on Mosquitto so all active
   * and future browser sessions converge to the same configuration.
   */
  publishSharedConfig(options?: { force?: boolean }): boolean {
    const authSession = useAuthStore.getState().session;
    if (authSession && authSession.role !== 'Admin') {
      return false;
    }

    const deviceStore = useDeviceStore.getState();
    const settings = useSettingsStore.getState();

    if (deviceStore.dataSourceMode === 'demo') {
      settings.setSharedConfigSyncState('local', null);
      return false;
    }

    if (!this.client || !this.client.connected) {
      settings.setSharedConfigSyncState('pending', null);
      return false;
    }

    // Defer automatic pushes until the initial retained check finishes so a newly
    // connected browser never overwrites a newer retained config on the broker.
    if (!options?.force && !this.sharedConfigReady) {
      settings.setSharedConfigSyncState('pending', null);
      return false;
    }

    let updatedAt = settings.sharedConfigUpdatedAt;
    if (options?.force || updatedAt <= 0) {
      updatedAt = settings.bumpSharedConfigForPush();
    }

    const latest = useSettingsStore.getState();
    if (
      !options?.force &&
      updatedAt === this.lastPublishedSharedConfigAt &&
      latest.sharedConfigSyncStatus === 'syncing'
    ) {
      return true;
    }

    const topic = buildSharedConfigTopic(this.topicPrefix);
    const data = extractSharedConfigData(latest);
    const payload = serializeSharedConfig(data, {
      updatedAt,
      clientId: this.instanceClientId,
    });

    this.lastPublishedSharedConfigAt = updatedAt;
    this.sharedConfigReady = true;
    this.clearSharedConfigTimers();

    latest.setSharedConfigSyncState('syncing', null);
    deviceStore.appendMqttLog({
      direction: 'out',
      topic,
      payload: summarizeSharedConfig(data),
      device: '_homepulse',
      reading: 'config',
    });

    const activeClient = this.client;
    activeClient.publish(topic, payload, { qos: 1, retain: true }, (err) => {
      if (err && this.client === activeClient) {
        useSettingsStore
          .getState()
          .setSharedConfigSyncState('error', `Publish failed: ${err.message}`);
      }
    });

    // Mirror global pre-login flags (e.g. Login Screen Demo Mode, Session Timeout)
    // to the container helper's `/api/public-config` so brand-new browsers honor
    // Admin changes immediately before signing in.
    if (
      this.activeRole === 'Admin' &&
      this.activeAuthMode === 'dynamic_security' &&
      this.activeUsername &&
      this.activePassword
    ) {
      void syncPublicRuntimeConfig({
        username: this.activeUsername,
        password: this.activePassword,
        loginDemoModeEnabled: data.loginDemoModeEnabled,
        hasDemoModeOverride: data.hasDemoModeOverride,
        sessionTimeoutHours: data.sessionTimeoutHours,
        hasSessionTimeoutOverride: data.hasSessionTimeoutOverride,
        totpRequiredGlobally: data.totpRequiredGlobally,
        hasTotpRequiredOverride: data.hasTotpRequiredOverride,
        updatedAt,
      });
    }

    // Confirm Mosquitto accepted & stored the retained message via subscription echo
    if (typeof window !== 'undefined') {
      const expectedAt = updatedAt;
      this.sharedConfigEchoTimer = window.setTimeout(() => {
        this.sharedConfigEchoTimer = null;
        if (this.client !== activeClient || !activeClient.connected) return;
        const cur = useSettingsStore.getState();
        if (
          cur.sharedConfigSyncStatus === 'syncing' &&
          cur.sharedConfigUpdatedAt === expectedAt
        ) {
          cur.setSharedConfigSyncState(
            'error',
            `Broker did not confirm retained write on ${topic} — verify Mosquitto ACL allows write on ${this.topicPrefix}/+/set/+`
          );
        }
      }, 4500);
    }

    return true;
  }

  publishCommand(deviceName: string, command: string, value: string): boolean {
    const authSession = useAuthStore.getState().session;
    if (authSession && authSession.role === 'User') {
      const devStore = useDeviceStore.getState();
      const setStore = useSettingsStore.getState();
      const scope = resolveUserAllowedDevices({
        profile: authSession.profile,
        devices: devStore.devices,
        visibleDeviceIds: devStore.visibleDeviceIds,
        hiddenRooms: setStore.hiddenRooms,
        hiddenDevices: setStore.hiddenDevices,
        widgetTypeOverrides: setStore.widgetTypeOverrides,
        sensorKindOverrides: setStore.sensorKindOverrides,
        roomOverrides: setStore.roomOverrides,
      });
      if (!canOperateDevice(deviceName, 'User', scope.controllableDeviceSet)) {
        devStore.setDeviceCommandFeedback(deviceName, {
          status: 'failed',
          command,
          value,
          timestamp: Date.now(),
          error: 'Permission denied by User RBAC scope',
        });
        return false;
      }
    }

    const store = useDeviceStore.getState();
    const topic = buildFhemCommandTopic(
      deviceName,
      command,
      this.topicPrefix,
      this.stateSetStyle
    );
    const cmdTimestamp = Date.now();

    const scheduleFeedbackClear = (delayMs: number) => {
      if (typeof window !== 'undefined') {
        window.setTimeout(() => {
          useDeviceStore
            .getState()
            .clearDeviceCommandFeedback(deviceName, cmdTimestamp);
        }, delayMs);
      }
    };

    store.markDevicePending(deviceName);
    store.setDeviceCommandFeedback(deviceName, {
      status: 'sending',
      command,
      value,
      timestamp: cmdTimestamp,
    });
    store.appendMqttLog({
      direction: 'out',
      topic,
      payload: value,
      device: deviceName,
      reading: command,
    });

    // Clear stale pending highlight if broker/FHEM does not echo within 5s
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        useDeviceStore.getState().clearDevicePending(deviceName);
      }, 5000);
    }

    if (store.dataSourceMode === 'demo') {
      store.setDeviceCommandFeedback(deviceName, {
        status: 'sent',
        command,
        value,
        timestamp: cmdTimestamp,
      });
      this.simulateDemoEcho(deviceName, command, value);
      scheduleFeedbackClear(2000);
      return true;
    }

    if (!this.client || !this.client.connected) {
      store.clearDevicePending(deviceName);
      store.setDeviceCommandFeedback(deviceName, {
        status: 'failed',
        command,
        value,
        timestamp: cmdTimestamp,
        error: 'MQTT broker not connected',
      });
      scheduleFeedbackClear(3000);
      return false;
    }

    // Safety timeout if QoS 1 PUBACK never arrives while connection stalls
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        const s = useDeviceStore.getState();
        const cur = s.commandFeedback[deviceName];
        if (cur && cur.timestamp === cmdTimestamp && cur.status === 'sending') {
          s.setDeviceCommandFeedback(deviceName, {
            status: 'failed',
            command,
            value,
            timestamp: cmdTimestamp,
            error: 'No MQTT broker acknowledgment (timeout)',
          });
          scheduleFeedbackClear(3000);
        }
      }, 5000);
    }

    const activeClient = this.client;
    activeClient.publish(topic, value, { qos: 1, retain: false }, (err) => {
      if (this.client !== activeClient) return;
      const s = useDeviceStore.getState();
      const cur = s.commandFeedback[deviceName];
      if (!cur || cur.timestamp !== cmdTimestamp) return;

      if (err) {
        s.clearDevicePending(deviceName);
        s.setDeviceCommandFeedback(deviceName, {
          status: 'failed',
          command,
          value,
          timestamp: cmdTimestamp,
          error: err.message || 'MQTT publish failed',
        });
        scheduleFeedbackClear(3000);
        return;
      }

      // Only promote to 'sent' if FHEM has not already echoed 'confirmed'
      if (cur.status === 'sending') {
        s.setDeviceCommandFeedback(deviceName, {
          status: 'sent',
          command,
          value,
          timestamp: cmdTimestamp,
        });
      }
      scheduleFeedbackClear(2200);
    });
    return true;
  }

  private simulateDemoEcho(deviceName: string, command: string, value: string): void {
    const apply = () => {
      const store = useDeviceStore.getState();
      const device = store.devices[deviceName];
      if (!device) return;

      const emit = (reading: string, val: string) => {
        store.updateReading(deviceName, reading, val);
        store.appendMqttLog({
          direction: 'in',
          topic: `${this.topicPrefix}/${deviceName}/${reading}`,
          payload: val,
          device: deviceName,
          reading,
        });
      };

      if (command === 'update' || command === 'reread') {
        store.clearDevicePending(deviceName);
        return;
      }

      const settingsState = useSettingsStore.getState();
      const effectiveWidgetType =
        settingsState.widgetTypeOverrides[deviceName] ?? device.widgetType;

      if (effectiveWidgetType === 'lightScene') {
        const lsMeta = getLightSceneMeta(device);
        const applyDemoScene = (sceneName: string) => {
          emit('state', sceneName);
          if (deviceName === 'wz_LightScene') {
            const sl = sceneName.trim().toLowerCase();
            const emitOther = (target: string, reading: string, val: string) => {
              if (!store.devices[target]) return;
              store.updateReading(target, reading, val);
              store.appendMqttLog({
                direction: 'in',
                topic: `${this.topicPrefix}/${target}/${reading}`,
                payload: val,
                device: target,
                reading,
              });
            };
            if (sl === 'allesaus' || sl === 'alloff' || sl === 'off') {
              emitOther('wz_Deckenlampe', 'state', 'off');
              emitOther('wz_Deckenlampe', 'pct', '0');
              emitOther('wz_Stehlampe', 'state', 'off');
              emitOther('wz_Stehlampe', 'brightness', '0');
              emitOther('wz_Hue_Ambience', 'state', 'off');
              emitOther('wz_Hue_Ambience', 'pct', '0');
            } else if (sl === 'kino' || sl === 'movie') {
              emitOther('wz_Deckenlampe', 'state', 'off');
              emitOther('wz_Deckenlampe', 'pct', '0');
              emitOther('wz_Stehlampe', 'state', 'on');
              emitOther('wz_Stehlampe', 'brightness', '55');
              emitOther('wz_Hue_Ambience', 'state', 'on');
              emitOther('wz_Hue_Ambience', 'pct', '30');
            } else if (sl === 'tag' || sl === 'bright') {
              emitOther('wz_Deckenlampe', 'state', 'on');
              emitOther('wz_Deckenlampe', 'pct', '100');
              emitOther('wz_Stehlampe', 'state', 'on');
              emitOther('wz_Stehlampe', 'brightness', '220');
              emitOther('wz_Hue_Ambience', 'state', 'on');
              emitOther('wz_Hue_Ambience', 'pct', '100');
            } else {
              emitOther('wz_Deckenlampe', 'state', 'on');
              emitOther('wz_Deckenlampe', 'pct', '50');
              emitOther('wz_Stehlampe', 'state', 'on');
              emitOther('wz_Stehlampe', 'brightness', '140');
              emitOther('wz_Hue_Ambience', 'state', 'on');
              emitOther('wz_Hue_Ambience', 'pct', '70');
            }
          }
        };

        if (command === 'scene') {
          applyDemoScene(value);
          return;
        }
        if (command === 'save') {
          emit('state', value);
          return;
        }
        if (command === 'all') {
          applyDemoScene(value.trim().toLowerCase() === 'off' ? 'AllesAus' : 'Tag');
          return;
        }
        if (command === 'state') {
          const lower = value.trim().toLowerCase();
          if (
            (lower === 'nextscene' || lower === 'previousscene' || lower === 'prevscene') &&
            lsMeta.scenes.length > 0
          ) {
            const dir = lower === 'nextscene' ? 1 : -1;
            const idx = lsMeta.activeSceneIndex >= 0 ? lsMeta.activeSceneIndex : 0;
            const next =
              lsMeta.scenes[(idx + dir + lsMeta.scenes.length) % lsMeta.scenes.length];
            if (next) {
              applyDemoScene(next.name);
              return;
            }
          }
          applyDemoScene(value);
          return;
        }
      }

      if (effectiveWidgetType === 'asc') {
        if (command === 'state') {
          if (value === 'renewAllTimer') {
            emit('state', 'created new drive timer');
          } else if (value === 'scanForShutters') {
            emit('state', 'active');
          } else {
            emit('state', value);
          }
          return;
        }
        if (command === 'shutterASCenableToggle') {
          const targetShutter = store.devices[value];
          if (targetShutter) {
            const cur = (
              targetShutter.readings.ASC_Enable?.value ||
              targetShutter.attributes.ASC_Enable ||
              'on'
            )
              .trim()
              .toLowerCase();
            const next = cur === 'off' ? 'on' : 'off';
            store.updateReading(value, 'ASC_Enable', next);
            store.appendMqttLog({
              direction: 'in',
              topic: `${this.topicPrefix}/${value}/ASC_Enable`,
              payload: next,
              device: value,
              reading: 'ASC_Enable',
            });
          }
          store.clearDevicePending(deviceName);
          return;
        }
        emit(command, value);
        if (command === 'ascEnable') {
          emit('state', value === 'on' ? 'active' : 'disabled');
        }
        return;
      }

      if (effectiveWidgetType === 'fritzSmart') {
        const lowerVal = value.trim().toLowerCase();
        const curGuest =
          (device.readings.box_guestWlan?.value || 'off').toLowerCase() === 'on'
            ? 'on'
            : 'off';
        const cur24 =
          (device.readings['box_wlanBand_2.4GHz_active']?.value || 'on').toLowerCase() ===
          'on';
        const cur5 =
          (device.readings['box_wlanBand_5GHz_active']?.value || 'on').toLowerCase() ===
          'on';

        if (command === 'state') {
          if (lowerVal === 'update' || lowerVal === 'rescanwlanneighbors') {
            emit('retStat_lastReadout', '480 values captured in 1.12 s');
          } else if (lowerVal === 'reboot') {
            emit('retStat_SetGet_nonBlocking', 'set reboot initiated');
          }
          store.clearDevicePending(deviceName);
          return;
        }
        if (command === 'wlan') {
          const next = lowerVal === 'on' ? 'on' : 'off';
          emit('box_wlanBand_2.4GHz_active', next);
          emit('box_wlanBand_5GHz_active', next);
          emit('box_wlan_Count', next === 'on' ? '6' : '0');
          emit('state', `WLAN: ${next} gWLAN: ${curGuest}`);
          return;
        }
        if (command === 'guestWlan') {
          const next = lowerVal === 'on' ? 'on' : 'off';
          const mainWlan = cur24 || cur5 ? 'on' : 'off';
          emit('box_guestWlan', next);
          emit('box_guestWlanCount', next === 'on' ? '1' : '0');
          emit('state', `WLAN: ${mainWlan} gWLAN: ${next}`);
          return;
        }
        if (command === 'wlan2.4') {
          const next = lowerVal === 'on' ? 'on' : 'off';
          emit('box_wlanBand_2.4GHz_active', next);
          emit('state', `WLAN: ${next === 'on' || cur5 ? 'on' : 'off'} gWLAN: ${curGuest}`);
          return;
        }
        if (command === 'wlan5') {
          const next = lowerVal === 'on' ? 'on' : 'off';
          emit('box_wlanBand_5GHz_active', next);
          emit('state', `WLAN: ${cur24 || next === 'on' ? 'on' : 'off'} gWLAN: ${curGuest}`);
          return;
        }
        if (command === 'dect') {
          emit('box_dect', lowerVal === 'on' ? 'on' : 'off');
          return;
        }
        if (command === 'macFilter') {
          emit('box_macFilter_active', lowerVal === 'on' ? 'on' : 'off');
          return;
        }
        if (command === 'tam') {
          const parts = value.trim().split(/\s+/);
          if (parts.length >= 2) {
            const idx = parts[0];
            const next = parts[1].toLowerCase() === 'on' ? 'on' : 'off';
            emit(`tam${idx}_state`, next);
          }
          return;
        }
        if (command === 'enableVPNshare') {
          const parts = value.trim().split(/\s+/);
          if (parts.length >= 2) {
            const idx = parts[0];
            const next = parts[1].toLowerCase() === 'on' ? 'on' : 'off';
            emit(`vpn${idx}_activated`, next);
            emit(`vpn${idx}_state`, next === 'on' ? 'ready' : 'off');
          }
          return;
        }
        if (command === 'energyMode') {
          emit('box_energyMode', value.trim());
          return;
        }
        if (command === 'dnsFilter') {
          emit('box_dnsFilter', value.trim());
          return;
        }
        emit(command, value);
        return;
      }

      if (device.type.trim().toLowerCase() === 'medialist') {
        const lowerCmd = command.toLowerCase();
        const notifyTargetPlayer = (targetName: string, title: string, artist: string, album: string) => {
          const targetDev = store.devices[targetName];
          if (!targetDev) return;
          const emitTarget = (reading: string, val: string) => {
            store.updateReading(targetName, reading, val);
            store.appendMqttLog({
              direction: 'in',
              topic: `${this.topicPrefix}/${targetName}/${reading}`,
              payload: val,
              device: targetName,
              reading,
            });
          };
          if (targetDev.type.trim().toLowerCase() === 'bosest') {
            emitTarget('state', 'online');
            emitTarget('source', 'LOCAL_MUSIC');
            emitTarget('playStatus', 'PLAY_STATE');
            emitTarget('track', title);
            emitTarget('artist', artist);
            emitTarget('album', album);
          } else {
            emitTarget('mediaPlayerState', 'PLAYING');
            emitTarget('mediaTitle', title);
            emitTarget('mediaArtist', artist);
            emitTarget('mediaAlbum', album);
          }
        };

        if (lowerCmd === 'currentdir' || lowerCmd === 'requesteddirectory' || lowerCmd === 'path') {
          emit('CurrentDir', value);
          emit('feedback', `Opened folder ${value}`);
          return;
        }
        const tokens = value.trim().split(/\s+/);
        const maybePlayer = tokens.length > 1 ? tokens[tokens.length - 1] : '';
        const targetPlayer =
          maybePlayer && store.devices[maybePlayer]
            ? maybePlayer
            : device.attributes.MediaList_PlayerDevice || '';
        const label =
          maybePlayer && store.devices[maybePlayer]
            ? tokens.slice(0, -1).join(' ')
            : value.trim();

        if (lowerCmd === 'playplaylist') {
          emit('feedback', `Playing playlist "${label}" on ${targetPlayer || 'player'}`);
          if (targetPlayer) notifyTargetPlayer(targetPlayer, label, 'MediaList Playlist', device.alias);
          return;
        }
        if (lowerCmd.startsWith('playartist')) {
          emit('feedback', `Playing artist "${label}" on ${targetPlayer || 'player'}`);
          if (targetPlayer) notifyTargetPlayer(targetPlayer, label, 'MediaList Collection', 'Artist Selection');
          return;
        }
        if (lowerCmd === 'playfolder') {
          emit('feedback', `Playing folder "${label}" on ${targetPlayer || 'player'}`);
          if (targetPlayer) notifyTargetPlayer(targetPlayer, label.split('/').pop() || label, 'MediaList Folder', label);
          return;
        }
        if (lowerCmd === 'playtrack') {
          const trackTitle = value.split('/').pop()?.replace(/\.[^.]+$/, '') || value;
          emit('feedback', `Playing track "${trackTitle}" on ${targetPlayer || 'dedicated player'}`);
          if (targetPlayer) notifyTargetPlayer(targetPlayer, trackTitle, 'MediaList Track', device.readings.CurrentDir?.value || '');
          return;
        }
        emit('feedback', `${command}: ${value}`);
        return;
      }

      if (command === 'state') {
        if (effectiveWidgetType === 'multimedia') {
          const lower = value.trim().toLowerCase();
          const isBose = device.type.trim().toLowerCase() === 'bosest';
          const isSpotify = device.type.trim().toLowerCase() === 'spotify';
          if (lower === 'play' || lower === 'playpause') {
            if (isBose) {
              const curStatus = (device.readings.playStatus?.value || '').toUpperCase();
              const nextStatus =
                lower === 'playpause' && curStatus === 'PLAY_STATE'
                  ? 'PAUSE_STATE'
                  : 'PLAY_STATE';
              emit('state', 'online');
              if ((device.readings.source?.value || '').toUpperCase() === 'STANDBY') {
                emit('source', 'INTERNET_RADIO');
              }
              emit('playStatus', nextStatus);
            } else if (isSpotify) {
              const curPlaying = (device.readings.is_playing?.value || '').toLowerCase() === 'true';
              emit('is_playing', lower === 'playpause' && curPlaying ? 'false' : 'true');
            } else {
              const curState = (
                device.readings.mediaPlayerState?.value || ''
              ).toLowerCase();
              const nextState =
                lower === 'playpause' && curState === 'playing'
                  ? 'PAUSED'
                  : 'PLAYING';
              emit('mediaPlayerState', nextState);
              if (!device.readings.mediaTitle?.value) {
                emit('display_name', 'Spotify');
                emit('mediaTitle', 'Midnight City');
                emit('mediaArtist', 'M83');
                emit('mediaAlbum', "Hurry Up, We're Dreaming");
                emit('mediaDuration', '243');
                emit('mediaCurrentPosition', '74');
                emit('mediaCurrentPosPercent', '30');
              }
            }
          } else if (lower === 'pause') {
            if (isBose) emit('playStatus', 'PAUSE_STATE');
            else if (isSpotify) emit('is_playing', 'false');
            else emit('mediaPlayerState', 'PAUSED');
          } else if (lower === 'stop' || lower === 'quitapp') {
            if (isBose) emit('playStatus', 'STOP_STATE');
            else if (isSpotify) emit('is_playing', 'false');
            else emit('mediaPlayerState', 'IDLE');
            if (lower === 'quitapp') {
              emit('display_name', '');
              emit('mediaTitle', '');
              emit('mediaArtist', '');
              emit('mediaAlbum', '');
              emit('mediaDuration', '');
              emit('mediaCurrentPosition', '');
              emit('mediaCurrentPosPercent', '');
            }
          } else if (lower === 'startspotify') {
            emit('display_name', 'Spotify');
            emit('mediaPlayerState', 'PLAYING');
            emit('mediaTitle', 'Take Five');
            emit('mediaArtist', 'The Dave Brubeck Quartet');
            emit('mediaAlbum', 'Time Out');
            emit('mediaDuration', '324');
            emit('mediaCurrentPosition', '12');
            emit('mediaCurrentPosPercent', '4');
          } else if (lower === 'next' || lower === 'skip') {
            if (isBose) {
              emit('playStatus', 'PLAY_STATE');
              emit('track', 'Personal Jesus');
              emit('artist', 'Depeche Mode');
            } else if (isSpotify) {
              emit('is_playing', 'true');
              emit('track_name', 'Time');
              emit('track_artist', 'Pink Floyd');
              emit('track_album', 'The Dark Side of the Moon');
              emit('progress_ms', '0');
            } else {
              emit('mediaPlayerState', 'PLAYING');
              emit('mediaTitle', 'Dreams');
              emit('mediaArtist', 'Fleetwood Mac');
              emit('mediaAlbum', 'Rumours');
              emit('mediaCurrentPosition', '0');
              emit('mediaCurrentPosPercent', '0');
            }
          } else if (lower === 'prev' || lower === 'previous' || lower === 'rewind') {
            if (isBose) emit('playStatus', 'PLAY_STATE');
            else if (isSpotify) emit('progress_ms', '0');
            else {
              emit('mediaPlayerState', 'PLAYING');
              emit('mediaCurrentPosition', '0');
              emit('mediaCurrentPosPercent', '0');
            }
          } else if (lower === 'volup' || lower === 'volumeup') {
            const curVol = Number(device.readings.volume?.value ?? 40);
            const nextVol = Math.min(100, (Number.isFinite(curVol) ? curVol : 40) + 5);
            emit('volume', String(nextVol));
            if (nextVol > 0) emit('mute', '0');
          } else if (lower === 'voldown' || lower === 'volumedown') {
            const curVol = Number(device.readings.volume?.value ?? 40);
            const nextVol = Math.max(0, (Number.isFinite(curVol) ? curVol : 40) - 5);
            emit('volume', String(nextVol));
          } else if (lower === 'on' || lower === 'off' || lower === 'standby') {
            if (isBose) {
              if (lower === 'on') {
                emit('state', 'online');
                emit('source', 'INTERNET_RADIO');
                emit('playStatus', 'PLAY_STATE');
              } else {
                emit('state', 'standby');
                emit('source', 'STANDBY');
                emit('playStatus', 'STOP_STATE');
              }
            } else {
              emit('state', lower);
              if (lower !== 'on') emit('mediaPlayerState', 'IDLE');
            }
          } else {
            emit('state', value);
          }
          return;
        }
        if (effectiveWidgetType === 'lock') {
          const lower = value.trim().toLowerCase();
          const usesNukiNumeric =
            device.readings.lockActionEvent !== undefined ||
            /^\d+$/.test((device.readings.state?.value || '').trim());
          if (usesNukiNumeric) {
            if (lower === 'lock') {
              emit('state', '1');
              emit('lockActionEvent', '2,172,0,0,0');
            } else if (lower === 'unlock') {
              emit('state', '3');
              emit('lockActionEvent', '1,172,0,0,0');
            } else if (lower === 'unlatch' || lower === 'open') {
              emit('state', '5');
              emit('lockActionEvent', '3,172,0,0,0');
            } else {
              emit('state', value);
            }
            emit('commandResponse', '0');
          } else {
            emit(
              'state',
              lower === 'lock'
                ? 'locked'
                : lower === 'unlock'
                  ? 'unlocked'
                  : lower === 'unlatch' || lower === 'open'
                    ? 'unlatched'
                    : value
            );
          }
          return;
        }
        if (effectiveWidgetType === 'blind') {
          const invOverride = resolveBlindInversionOverride(
            device.name,
            settingsState.blindScaleDefault,
            settingsState.blindScaleOverrides
          );
          const meta = getBlindMeta(device, invOverride);
          const lower = value.trim().toLowerCase();
          if (lower === 'stop' || lower === 'halt') {
            emit('state', 'stop');
            if (device.readings.motor) emit('motor', 'stop');
            return;
          }
          const targetOpenPct =
            lower === 'open' || lower === 'up' || lower === 'on'
              ? 100
              : lower === 'close' || lower === 'closed' || lower === 'down' || lower === 'off'
                ? 0
                : lower === 'half' || lower === 'shade' || lower === 'my' || lower === 'go-my'
                  ? 50
                  : null;
          if (targetOpenPct !== null && meta.positionCommand) {
            const raw = blindOpenPercentToRaw(meta, targetOpenPct);
            emit(meta.positionCommand, String(raw));
            emit('state', lower === 'open' || lower === 'closed' ? lower : String(raw));
            if (device.readings.motor) emit('motor', `stop:${raw}`);
            return;
          }
          emit('state', value);
          return;
        }
        emit('state', value);
        if (effectiveWidgetType === 'presence') {
          const isPresent = ['home', 'gotosleep', 'asleep', 'awoken'].includes(
            value.toLowerCase()
          );
          emit('presence', isPresent ? 'present' : 'absent');
        }
        if (effectiveWidgetType === 'dimmer' || effectiveWidgetType === 'lamp') {
          const levelKey = device.possibleSets.brightness
            ? 'brightness'
            : device.possibleSets.bri
              ? 'bri'
              : device.possibleSets.position
                ? 'position'
                : device.possibleSets.pct
                  ? 'pct'
                  : null;
          if (levelKey) {
            const max = device.possibleSets[levelKey]?.max ?? 100;
            if (value === 'off' || value === 'OFF') {
              emit(levelKey, '0');
            } else if (value === 'on' || value === 'ON') {
              const currentNum = Number(device.readings[levelKey]?.value || 0);
              if (currentNum <= 0) emit(levelKey, String(Math.round(max * 0.75)));
            }
          }
        }
        if (deviceName === 'bu_DeskPlug') {
          emit('power', value === 'on' ? '142.4' : '0.3');
        }
        if (deviceName === 'ku_Kaffeemaschine') {
          emit('power', value === 'on' ? '1180.0' : '0.4');
        }
        if (deviceName === 'ku_Arbeitslicht') {
          emit('power', value === 'on' ? '18.4' : '0.0');
        }
        return;
      }

      emit(command, value);

      if (effectiveWidgetType === 'multimedia') {
        const lowerCmd = command.toLowerCase();
        if (lowerCmd === 'volume' || lowerCmd === 'vol') {
          const num = Number(value);
          if (Number.isFinite(num)) {
            emit('mute', num <= 0 ? '1' : '0');
          }
        } else if (
          lowerCmd === 'playfavorite' ||
          lowerCmd === 'playfavourite' ||
          lowerCmd === 'preset'
        ) {
          const customLabel =
            device.attributes[`favorite_${value}`] ||
            device.attributes[`favourite_${value}`] ||
            device.attributes[`preset_${value}`] ||
            `Favorite ${value}`;
          if (device.type.trim().toLowerCase() === 'bosest') {
            emit('state', 'online');
            emit('source', 'INTERNET_RADIO');
            emit('playStatus', 'PLAY_STATE');
            emit('stationName', customLabel);
            emit('preset', value);
          } else {
            emit('display_name', 'Default Media Receiver');
            emit('mediaPlayerState', 'PLAYING');
            emit('mediaTitle', customLabel);
            emit('mediaArtist', 'Web Radio');
          }
        } else if (lowerCmd === 'transferplayback' || lowerCmd === 'transfer_playback' || lowerCmd === 'setplaybackdevice') {
          emit('device_active_name', value);
          emit('error', '');
        } else if (lowerCmd === 'playplaylistbyname' || lowerCmd === 'playplaylist' || lowerCmd === 'playcontextbyuri') {
          emit('is_playing', 'true');
          emit('track_name', value.replace(/^spotify:[a-z]+:/i, ''));
          emit('error', '');
        } else if (lowerCmd === 'search') {
          const [rawType, ...rest] = value.trim().split(/\s+/);
          const q = (rest.length > 0 ? rest.join(' ') : rawType).trim();
          const st = ['track', 'album', 'artist', 'playlist'].includes(rawType.toLowerCase())
            ? rawType.toLowerCase()
            : 'track';
          emit(
            'searchResults',
            JSON.stringify([
              { id: 'sr1', type: st, title: `${q} (Studio Mix)`, artist: 'Demo Artist', uri: `spotify:${st}:demo1` },
              { id: 'sr2', type: st, title: `${q} (Live)`, artist: 'Demo Artist', uri: `spotify:${st}:demo2` },
            ])
          );
        } else if (lowerCmd === 'startapp' || lowerCmd === 'launchapp') {
          emit('display_name', value);
        } else if (lowerCmd === 'speak' || lowerCmd === 'tts') {
          emit('status_text', `Spoke: ${value}`);
        } else if (lowerCmd === 'seek') {
          const targetSec = Math.max(0, Math.floor(Number(value) || 0));
          emit('current_time', String(targetSec));
          emit('mediaCurrentPosition', String(targetSec));
        }
        return;
      }

      if (effectiveWidgetType === 'button') {
        emit('state', value);
        return;
      }

      if (
        effectiveWidgetType === 'blind' &&
        ['pct', 'dim', 'level', 'position', 'pos', 'LEVEL'].includes(command)
      ) {
        emit('state', value);
        if (device.readings.motor) emit('motor', `stop:${value}`);
        return;
      }

      if (['pct', 'dim', 'brightness', 'bri', 'level', 'position'].includes(command)) {
        const numeric = Number(value);
        if (Number.isFinite(numeric)) {
          emit('state', numeric > 0 ? 'on' : 'off');
        }
      }

      if (effectiveWidgetType === 'lamp' && ['ct', 'color_temp', 'kelvin', 'rgb', 'color'].includes(command)) {
        if (device.readings.state?.value?.toLowerCase() === 'off') {
          emit('state', 'on');
        }
      }

      if (command === 'desired-temp' || command === 'desiredTemperature') {
        const target = Number(value);
        const measured = Number(device.readings['measured-temp']?.value || 20);
        if (Number.isFinite(target) && Number.isFinite(measured)) {
          const valve =
            target > measured
              ? Math.min(100, Math.round((target - measured) * 35))
              : 0;
          emit('actuator', String(valve));
        }
      }
    };

    if (typeof window !== 'undefined') {
      window.setTimeout(apply, 90);
    } else {
      apply();
    }
  }
}

export const mqttService = new HomePulseMqttService();
