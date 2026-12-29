import { create } from 'zustand';

export interface AbsChapter {
  id: number;
  start: number;
  end: number;
  title: string;
}

export interface AbsActiveSession {
  sessionId: string;
  itemId: string;
  episodeId?: string;
  username: string;
  title: string;
  author: string;
  duration: number;
  chapters: AbsChapter[];
  lastSyncedTime: number;
  lastSyncedAt: number;
  /** Strictly token-free proxied cover path (/api/audiobookshelf/api/items/:id/cover?width=300) */
  coverUrl?: string;
  /** Pending resume seek target (seconds) dispatched once upon first PLAYING transition */
  pendingResumeSeekTime?: number | null;
}

export interface AudiobookshelfState {
  /** Keyed by FHEM cast device name */
  activeSessions: Record<string, AbsActiveSession>;

  setActiveSession: (castDevice: string, session: AbsActiveSession) => void;
  applyRemoteSession: (castDevice: string, rawPayload: string) => void;
  hydrateRemoteSessions: (
    sessions: Record<string, unknown>
  ) => void;
  updateSessionSync: (
    castDevice: string,
    currentTime: number,
    syncedAt?: number
  ) => void;
  clearPendingResumeSeek: (castDevice: string) => void;
  clearActiveSession: (castDevice: string) => void;
  clearAllSessions: () => void;
}

export function sanitizeAbsChapters(raw: unknown): AbsChapter[] {
  if (!Array.isArray(raw)) return [];
  const out: AbsChapter[] = [];
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (!ch || typeof ch !== 'object') continue;
    const rec = ch as Record<string, unknown>;
    const start = Number(rec.start);
    const end = Number(rec.end);
    if (!Number.isFinite(start) || start < 0) continue;
    const safeEnd = Number.isFinite(end) && end >= start ? end : start;
    const idNum = Number(rec.id);
    const title =
      typeof rec.title === 'string' && rec.title.trim()
        ? rec.title.trim()
        : `Chapter ${out.length + 1}`;
    out.push({
      id: Number.isFinite(idNum) ? idNum : i,
      start,
      end: safeEnd,
      title,
    });
  }
  return out;
}

function sanitizeSafeCoverPath(raw: unknown, itemId: string): string {
  if (
    typeof raw === 'string' &&
    raw.startsWith('/api/audiobookshelf/api/items/') &&
    !raw.includes('token=')
  ) {
    return raw;
  }
  return `/api/audiobookshelf/api/items/${encodeURIComponent(itemId)}/cover?width=300`;
}

/**
 * Parses and strictly sanitizes an incoming retained MQTT JSON payload from
 * `<prefix>/_homepulse/state/abs/<castDevice>`. Whitelists only safe metadata
 * fields so tokens or signed URLs can never enter Zustand state.
 */
export function sanitizeAbsActiveSession(
  raw: unknown
): AbsActiveSession | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const sessionId =
    typeof rec.sessionId === 'string' ? rec.sessionId.trim() : '';
  const itemId = typeof rec.itemId === 'string' ? rec.itemId.trim() : '';
  const username =
    typeof rec.username === 'string' ? rec.username.trim() : '';
  const title = typeof rec.title === 'string' ? rec.title.trim() : '';

  if (!sessionId || !itemId || !username) return null;

  const durationRaw = Number(rec.duration);
  const duration =
    Number.isFinite(durationRaw) && durationRaw >= 0 ? durationRaw : 0;
  const syncedTimeRaw = Number(rec.lastSyncedTime ?? rec.currentTime ?? 0);
  const lastSyncedTime =
    Number.isFinite(syncedTimeRaw) && syncedTimeRaw >= 0 ? syncedTimeRaw : 0;
  const syncedAtRaw = Number(rec.lastSyncedAt);
  const lastSyncedAt =
    Number.isFinite(syncedAtRaw) && syncedAtRaw > 0 ? syncedAtRaw : Date.now();
  const episodeId =
    typeof rec.episodeId === 'string' && rec.episodeId.trim()
      ? rec.episodeId.trim()
      : undefined;

  return {
    sessionId,
    itemId,
    ...(episodeId ? { episodeId } : {}),
    username,
    title: title || 'Audiobook',
    author: typeof rec.author === 'string' ? rec.author.trim() : '',
    duration,
    chapters: sanitizeAbsChapters(rec.chapters),
    lastSyncedTime,
    lastSyncedAt,
    coverUrl: sanitizeSafeCoverPath(rec.coverUrl, itemId),
  };
}

export const useAudiobookshelfStore = create<AudiobookshelfState>()((set) => ({
  activeSessions: {},

  setActiveSession: (castDevice, session) => {
    const cleanDev = castDevice.trim();
    if (!cleanDev) return;
    set((state) => ({
      activeSessions: {
        ...state.activeSessions,
        [cleanDev]: {
          ...session,
          coverUrl: sanitizeSafeCoverPath(session.coverUrl, session.itemId),
        },
      },
    }));
  },

  applyRemoteSession: (castDevice, rawPayload) => {
    const cleanDev = castDevice.trim();
    if (!cleanDev) return;
    const trimmed = rawPayload.trim();
    if (!trimmed) {
      set((state) => {
        if (!(cleanDev in state.activeSessions)) return state;
        const next = { ...state.activeSessions };
        delete next[cleanDev];
        return { activeSessions: next };
      });
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return;
    }

    const sanitized = sanitizeAbsActiveSession(parsed);
    if (!sanitized) return;

    set((state) => {
      const existing = state.activeSessions[cleanDev];
      const preservedPendingSeek =
        existing && existing.sessionId === sanitized.sessionId
          ? existing.pendingResumeSeekTime
          : undefined;
      return {
        activeSessions: {
          ...state.activeSessions,
          [cleanDev]: {
            ...sanitized,
            ...(preservedPendingSeek !== undefined
              ? { pendingResumeSeekTime: preservedPendingSeek }
              : {}),
          },
        },
      };
    });
  },

  hydrateRemoteSessions: (sessions) => {
    if (!sessions || typeof sessions !== 'object') return;
    set((state) => {
      const next = { ...state.activeSessions };
      let changed = false;
      for (const [dev, raw] of Object.entries(sessions)) {
        const cleanDev = dev.trim();
        if (!cleanDev) continue;
        const sanitized = sanitizeAbsActiveSession(raw);
        if (!sanitized) continue;
        const existing = next[cleanDev];
        next[cleanDev] = {
          ...sanitized,
          ...(existing && existing.sessionId === sanitized.sessionId
            ? { pendingResumeSeekTime: existing.pendingResumeSeekTime }
            : {}),
        };
        changed = true;
      }
      return changed ? { activeSessions: next } : state;
    });
  },

  updateSessionSync: (castDevice, currentTime, syncedAt = Date.now()) => {
    const cleanDev = castDevice.trim();
    if (!cleanDev || !Number.isFinite(currentTime) || currentTime < 0) return;
    set((state) => {
      const existing = state.activeSessions[cleanDev];
      if (!existing) return state;
      return {
        activeSessions: {
          ...state.activeSessions,
          [cleanDev]: {
            ...existing,
            lastSyncedTime: currentTime,
            lastSyncedAt: syncedAt,
          },
        },
      };
    });
  },

  clearPendingResumeSeek: (castDevice) => {
    const cleanDev = castDevice.trim();
    if (!cleanDev) return;
    set((state) => {
      const existing = state.activeSessions[cleanDev];
      if (!existing || existing.pendingResumeSeekTime == null) return state;
      return {
        activeSessions: {
          ...state.activeSessions,
          [cleanDev]: {
            ...existing,
            pendingResumeSeekTime: null,
          },
        },
      };
    });
  },

  clearActiveSession: (castDevice) => {
    const cleanDev = castDevice.trim();
    if (!cleanDev) return;
    set((state) => {
      if (!(cleanDev in state.activeSessions)) return state;
      const next = { ...state.activeSessions };
      delete next[cleanDev];
      return { activeSessions: next };
    });
  },

  clearAllSessions: () => {
    set({ activeSessions: {} });
  },
}));
