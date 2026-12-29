import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { normalizeJsonList2 } from '../lib/fhem/normalizer';
import type {
  DeviceCategory,
  DeviceCommandFeedback,
  FhemDevice,
  FhemJsonList2Response,
  MqttConnectionStatus,
  MqttLogEntry,
} from '../types/fhem';

const MAX_MQTT_LOGS = 60;

export function formatFhemTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(
    date.getSeconds()
  )}`;
}

const EMPTY_CATEGORY_INDEX: Record<DeviceCategory, string[]> = {
  lighting: [],
  climate: [],
  power: [],
  security: [],
  shading: [],
  media: [],
  sensors: [],
  other: [],
};

export interface DeviceStoreState {
  // Flat normalized device dictionary (persisted in localStorage)
  devices: Record<string, FhemDevice>;
  // Structural indices kept stable across MQTT updateReading calls for granular re-rendering
  deviceIds: string[];
  visibleDeviceIds: string[];
  rooms: string[];
  roomIndex: Record<string, string[]>;
  categoryIndex: Record<DeviceCategory, string[]>;

  // Cache metadata (persisted in localStorage)
  lastSyncedAt: number | null;
  dataSourceMode: 'live' | 'demo';

  // Transient runtime state (excluded from localStorage persistence)
  hasHydrated: boolean;
  syncStatus: 'idle' | 'syncing' | 'error';
  syncError: string | null;
  mqttStatus: MqttConnectionStatus;
  mqttError: string | null;
  pendingDevices: Record<string, number>;
  commandFeedback: Record<string, DeviceCommandFeedback>;
  mqttLogs: MqttLogEntry[];

  // Actions
  applyDiscovery: (
    payload: FhemJsonList2Response,
    mode?: 'live' | 'demo'
  ) => void;
  updateReading: (
    device: string,
    reading: string,
    value: string,
    time?: string
  ) => void;
  setSyncState: (
    status: 'idle' | 'syncing' | 'error',
    error?: string | null
  ) => void;
  setMqttState: (status: MqttConnectionStatus, error?: string | null) => void;
  markDevicePending: (device: string) => void;
  clearDevicePending: (device: string) => void;
  setDeviceCommandFeedback: (
    device: string,
    feedback: DeviceCommandFeedback
  ) => void;
  clearDeviceCommandFeedback: (device: string, expectedTimestamp?: number) => void;
  appendMqttLog: (entry: Omit<MqttLogEntry, 'id' | 'timestamp'>) => void;
  clearMqttLogs: () => void;
  clearCache: () => void;
  isCacheStale: (ttlMs: number, now?: number) => boolean;
  setHasHydrated: (hydrated: boolean) => void;
}

export const useDeviceStore = create<DeviceStoreState>()(
  persist(
    (set, get) => ({
      devices: {},
      deviceIds: [],
      visibleDeviceIds: [],
      rooms: [],
      roomIndex: {},
      categoryIndex: EMPTY_CATEGORY_INDEX,
      lastSyncedAt: null,
      dataSourceMode: 'live',

      hasHydrated: false,
      syncStatus: 'idle',
      syncError: null,
      mqttStatus: 'disconnected',
      mqttError: null,
      pendingDevices: {},
      commandFeedback: {},
      mqttLogs: [],

      applyDiscovery: (payload, mode = 'live') => {
        const normalized = normalizeJsonList2(payload);
        set({
          devices: normalized.devices,
          deviceIds: normalized.deviceIds,
          visibleDeviceIds: normalized.visibleDeviceIds,
          rooms: normalized.rooms,
          roomIndex: normalized.roomIndex,
          categoryIndex: normalized.categoryIndex,
          lastSyncedAt: Date.now(),
          dataSourceMode: mode,
          syncStatus: 'idle',
          syncError: null,
        });
      },

      /**
       * Granular reading update called on every incoming MQTT message.
       * Only replaces the single affected FhemDevice object and its reading entry,
       * leaving all sibling device references and structural indices intact.
       */
      updateReading: (deviceName, readingName, value, time) => {
        set((state) => {
          const existing = state.devices[deviceName];
          if (!existing) return state;

          const prev = existing.readings[readingName];
          const wasPending = Boolean(state.pendingDevices[deviceName]);
          const activeFeedback = state.commandFeedback[deviceName];
          const canConfirmFeedback =
            activeFeedback !== undefined &&
            (activeFeedback.status === 'sending' ||
              activeFeedback.status === 'sent');
          if (
            prev &&
            prev.value === value &&
            !time &&
            !wasPending &&
            !canConfirmFeedback
          ) {
            return state;
          }

          const timestamp = time ?? formatFhemTimestamp(new Date());
          const updatedDevice: FhemDevice = {
            ...existing,
            internalsState:
              readingName === 'state' ? value : existing.internalsState,
            readings: {
              ...existing.readings,
              [readingName]: { value, time: timestamp },
            },
          };

          let nextPending = state.pendingDevices;
          if (wasPending) {
            nextPending = { ...state.pendingDevices };
            delete nextPending[deviceName];
          }

          let nextFeedback = state.commandFeedback;
          if (canConfirmFeedback) {
            nextFeedback = {
              ...state.commandFeedback,
              [deviceName]: {
                ...activeFeedback,
                status: 'confirmed',
              },
            };
          }

          return {
            devices: {
              ...state.devices,
              [deviceName]: updatedDevice,
            },
            pendingDevices: nextPending,
            commandFeedback: nextFeedback,
          };
        });
      },

      setSyncState: (syncStatus, syncError = null) => {
        set({ syncStatus, syncError });
      },

      setMqttState: (mqttStatus, mqttError = null) => {
        set({ mqttStatus, mqttError });
      },

      markDevicePending: (deviceName) => {
        set((state) => ({
          pendingDevices: {
            ...state.pendingDevices,
            [deviceName]: Date.now(),
          },
        }));
      },

      clearDevicePending: (deviceName) => {
        set((state) => {
          if (!state.pendingDevices[deviceName]) return state;
          const next = { ...state.pendingDevices };
          delete next[deviceName];
          return { pendingDevices: next };
        });
      },

      setDeviceCommandFeedback: (deviceName, feedback) => {
        set((state) => ({
          commandFeedback: {
            ...state.commandFeedback,
            [deviceName]: feedback,
          },
        }));
      },

      clearDeviceCommandFeedback: (deviceName, expectedTimestamp) => {
        set((state) => {
          const cur = state.commandFeedback[deviceName];
          if (!cur) return state;
          if (
            expectedTimestamp !== undefined &&
            cur.timestamp !== expectedTimestamp
          ) {
            return state;
          }
          const next = { ...state.commandFeedback };
          delete next[deviceName];
          return { commandFeedback: next };
        });
      },

      appendMqttLog: (entry) => {
        set((state) => {
          const log: MqttLogEntry = {
            ...entry,
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            timestamp: Date.now(),
          };
          return {
            mqttLogs: [log, ...state.mqttLogs].slice(0, MAX_MQTT_LOGS),
          };
        });
      },

      clearMqttLogs: () => set({ mqttLogs: [] }),

      clearCache: () => {
        set({
          devices: {},
          deviceIds: [],
          visibleDeviceIds: [],
          rooms: [],
          roomIndex: {},
          categoryIndex: EMPTY_CATEGORY_INDEX,
          lastSyncedAt: null,
          syncError: null,
        });
      },

      isCacheStale: (ttlMs, now = Date.now()) => {
        const { lastSyncedAt, deviceIds } = get();
        if (!lastSyncedAt || deviceIds.length === 0) return true;
        return now - lastSyncedAt > ttlMs;
      },

      setHasHydrated: (hasHydrated) => set({ hasHydrated }),
    }),
    {
      name: 'homepulse:devices:v1',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        devices: state.devices,
        deviceIds: state.deviceIds,
        visibleDeviceIds: state.visibleDeviceIds,
        rooms: state.rooms,
        roomIndex: state.roomIndex,
        categoryIndex: state.categoryIndex,
        lastSyncedAt: state.lastSyncedAt,
        dataSourceMode: state.dataSourceMode,
      }),
      onRehydrateStorage: () => (state) => {
        if (state) {
          state.setHasHydrated(true);
        } else {
          queueMicrotask(() => useDeviceStore.getState().setHasHydrated(true));
        }
      },
    }
  )
);
