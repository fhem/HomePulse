import {
  sanitizeAbsChapters,
  type AbsChapter,
} from '../../store/useAudiobookshelfStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { FhemDevice } from '../../types/fhem';

export interface AbsInProgressItem {
  itemId: string;
  mediaType?: 'book' | 'podcast';
  episodeId?: string;
  episodeTitle?: string;
  title: string;
  author: string;
  duration: number;
  currentTime: number;
  progress: number;
  remainingSec: number;
  coverUrl: string;
  lastUpdate: number;
}

export interface AbsLibrary {
  id: string;
  name: string;
  mediaType: string;
}

export interface AbsLibraryItem {
  itemId: string;
  mediaType: 'book' | 'podcast';
  title: string;
  author: string;
  series: string | null;
  duration: number;
  episodeCount?: number;
  coverUrl: string;
}

export interface AbsPodcastEpisode {
  id: string;
  title: string;
  subtitle: string | null;
  season: string | null;
  episode: string | null;
  duration: number;
  publishedAt: number | null;
  chapters: AbsChapter[];
  hasAudioFile: boolean;
}

export interface AbsPlayResponse {
  sessionId: string;
  itemId: string;
  episodeId?: string;
  username: string;
  title: string;
  author: string;
  duration: number;
  currentTime: number;
  chapters: AbsChapter[];
  coverUrl: string;
}

export class AudiobookshelfApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly username?: string;

  constructor(
    message: string,
    opts: { status: number; code: string; username?: string }
  ) {
    super(message);
    this.name = 'AudiobookshelfApiError';
    this.status = opts.status;
    this.code = opts.code;
    this.username = opts.username;
  }
}

function encodeUtf8Base64(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Builds HomePulse session authorization headers for `/api/audiobookshelf/*`.
 * Sends ONLY the user's active HomePulse session credentials (OIDC Bearer JWT
 * or Mosquitto Dynamic Security Basic credentials) to the container loopback
 * proxy, which strips them and resolves the user's Audiobookshelf token
 * strictly server-side.
 */
export function buildHomePulseAbsAuthHeaders(): Record<string, string> {
  const session = useAuthStore.getState().session;
  const headers: Record<string, string> = {};
  if (!session) return headers;

  if (session.mode === 'oidc' && session.accessToken) {
    headers.Authorization = `Bearer ${session.accessToken}`;
    if (session.idToken) {
      headers['X-HomePulse-Id-Token'] = session.idToken;
    }
    return headers;
  }

  const mqttPassword = useSettingsStore.getState().mqttPassword;
  if (session.username && mqttPassword) {
    headers.Authorization = `Basic ${encodeUtf8Base64(`${session.username}:${mqttPassword}`)}`;
  }
  return headers;
}

export function buildAbsCoverPath(itemId: string, width = 300): string {
  return `/api/audiobookshelf/api/items/${encodeURIComponent(itemId)}/cover?width=${width}`;
}

async function requestAbsJson<T>(
  path: string,
  init: {
    method?: 'GET' | 'POST';
    body?: Record<string, unknown>;
    signal?: AbortSignal;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...buildHomePulseAbsAuthHeaders(),
  };
  let serializedBody: string | undefined;
  if (init.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    serializedBody = JSON.stringify(init.body);
  }

  let response: Response;
  try {
    response = await fetch(path, {
      method: init.method ?? 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers,
      body: serializedBody,
      signal: init.signal,
    });
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    throw new AudiobookshelfApiError(
      'Unable to reach Audiobookshelf proxy endpoint.',
      { status: 0, code: 'NETWORK_ERROR' }
    );
  }

  const contentType = response.headers.get('content-type') || '';
  let parsed: Record<string, unknown> | null = null;
  if (contentType.includes('application/json')) {
    try {
      const json = (await response.json()) as unknown;
      if (json && typeof json === 'object' && !Array.isArray(json)) {
        parsed = json as Record<string, unknown>;
      }
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const errorCode =
      typeof parsed?.error === 'string' &&
      parsed.error === 'ABS_TOKEN_NOT_CONFIGURED'
        ? 'ABS_TOKEN_NOT_CONFIGURED'
        : typeof parsed?.code === 'string'
          ? parsed.code
          : `HTTP_${response.status}`;
    const errorMessage =
      errorCode === 'ABS_TOKEN_NOT_CONFIGURED'
        ? `No Audiobookshelf token is configured for user "${String(parsed?.username ?? '')}".`
        : typeof parsed?.error === 'string'
          ? parsed.error
          : `Audiobookshelf request failed (HTTP ${response.status}).`;
    throw new AudiobookshelfApiError(errorMessage, {
      status: response.status,
      code: errorCode,
      username:
        typeof parsed?.username === 'string' ? parsed.username : undefined,
    });
  }

  if (parsed !== null) {
    return parsed as unknown as T;
  }
  return {} as T;
}

function extractAuthorName(meta: Record<string, unknown> | undefined): string {
  if (!meta) return '';
  if (typeof meta.authorName === 'string' && meta.authorName.trim()) {
    return meta.authorName.trim();
  }
  if (typeof meta.author === 'string' && meta.author.trim()) {
    return meta.author.trim();
  }
  if (Array.isArray(meta.authors)) {
    const names = meta.authors
      .map((a) =>
        a && typeof a === 'object' && typeof (a as { name?: unknown }).name === 'string'
          ? ((a as { name: string }).name).trim()
          : ''
      )
      .filter(Boolean);
    if (names.length > 0) return names.join(', ');
  }
  return '';
}

function extractSeriesName(meta: Record<string, unknown> | undefined): string | null {
  if (!meta) return null;
  if (typeof meta.seriesName === 'string' && meta.seriesName.trim()) {
    return meta.seriesName.trim();
  }
  if (Array.isArray(meta.series) && meta.series.length > 0) {
    const first = meta.series[0] as { name?: unknown; sequence?: unknown } | null;
    if (first && typeof first.name === 'string' && first.name.trim()) {
      const seq =
        typeof first.sequence === 'string' && first.sequence.trim()
          ? ` #${first.sequence.trim()}`
          : '';
      return `${first.name.trim()}${seq}`;
    }
  }
  return null;
}

function normalizeLibraryItemRecord(raw: unknown): AbsLibraryItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const inner =
    rec.libraryItem && typeof rec.libraryItem === 'object'
      ? (rec.libraryItem as Record<string, unknown>)
      : rec;
  const itemId = typeof inner.id === 'string' ? inner.id.trim() : '';
  if (!itemId) return null;
  const media =
    inner.media && typeof inner.media === 'object'
      ? (inner.media as Record<string, unknown>)
      : undefined;
  const meta =
    media?.metadata && typeof media.metadata === 'object'
      ? (media.metadata as Record<string, unknown>)
      : undefined;
  const title =
    (typeof meta?.title === 'string' && meta.title.trim()) ||
    (typeof inner.title === 'string' && inner.title.trim()) ||
    itemId;
  const durationRaw = Number(media?.duration ?? inner.duration ?? 0);
  const duration =
    Number.isFinite(durationRaw) && durationRaw >= 0 ? durationRaw : 0;
  const mediaType: 'book' | 'podcast' =
    inner.mediaType === 'podcast' ||
    Array.isArray(media?.episodes) ||
    typeof media?.numEpisodes === 'number'
      ? 'podcast'
      : 'book';
  const epCountRaw =
    typeof media?.numEpisodes === 'number'
      ? media.numEpisodes
      : Array.isArray(media?.episodes)
        ? media.episodes.length
        : undefined;
  const episodeCount =
    typeof epCountRaw === 'number' && Number.isFinite(epCountRaw) && epCountRaw >= 0
      ? epCountRaw
      : undefined;

  return {
    itemId,
    mediaType,
    title,
    author: extractAuthorName(meta),
    series: extractSeriesName(meta),
    duration,
    ...(episodeCount !== undefined ? { episodeCount } : {}),
    coverUrl: buildAbsCoverPath(itemId),
  };
}

/**
 * Fetches the active HomePulse user's personal Continue Listening list via
 * `GET /api/audiobookshelf/api/me/items-in-progress`.
 */
export async function fetchAbsItemsInProgress(
  signal?: AbortSignal
): Promise<AbsInProgressItem[]> {
  const data = await requestAbsJson<{ libraryItems?: unknown[] }>(
    '/api/audiobookshelf/api/me/items-in-progress',
    { signal }
  );
  const rawList = Array.isArray(data.libraryItems) ? data.libraryItems : [];
  const items: AbsInProgressItem[] = [];

  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const itemId = typeof rec.id === 'string' ? rec.id.trim() : '';
    if (!itemId) continue;

    const media =
      rec.media && typeof rec.media === 'object'
        ? (rec.media as Record<string, unknown>)
        : undefined;
    const meta =
      media?.metadata && typeof media.metadata === 'object'
        ? (media.metadata as Record<string, unknown>)
        : undefined;
    const progObj =
      rec.userMediaProgress && typeof rec.userMediaProgress === 'object'
        ? (rec.userMediaProgress as Record<string, unknown>)
        : rec;
    const recentEpisode =
      rec.recentEpisode && typeof rec.recentEpisode === 'object'
        ? (rec.recentEpisode as Record<string, unknown>)
        : undefined;
    const recentAudioFile =
      recentEpisode?.audioFile && typeof recentEpisode.audioFile === 'object'
        ? (recentEpisode.audioFile as Record<string, unknown>)
        : undefined;
    const episodeId =
      typeof recentEpisode?.id === 'string' && recentEpisode.id.trim()
        ? recentEpisode.id.trim()
        : undefined;
    const episodeTitle =
      typeof recentEpisode?.title === 'string' && recentEpisode.title.trim()
        ? recentEpisode.title.trim()
        : undefined;
    const mediaType: 'book' | 'podcast' =
      rec.mediaType === 'podcast' || episodeId ? 'podcast' : 'book';

    const title =
      (typeof meta?.title === 'string' && meta.title.trim()) || itemId;
    const durationRaw = Number(
      progObj.duration ??
        recentEpisode?.duration ??
        recentAudioFile?.duration ??
        media?.duration ??
        0
    );
    const duration =
      Number.isFinite(durationRaw) && durationRaw > 0 ? durationRaw : 0;
    const currentTimeRaw = Number(
      progObj.currentTime ?? rec.currentTime ?? 0
    );
    const currentTime =
      Number.isFinite(currentTimeRaw) && currentTimeRaw >= 0
        ? currentTimeRaw
        : 0;
    const progressRaw = Number(progObj.progress ?? rec.progress);
    const progress = Number.isFinite(progressRaw)
      ? Math.min(1, Math.max(0, progressRaw))
      : duration > 0
        ? Math.min(1, Math.max(0, currentTime / duration))
        : 0;
    const remainingSec = Math.max(0, duration - currentTime);
    const lastUpdate = Number(progObj.lastUpdate ?? rec.progressLastUpdate ?? 0);

    items.push({
      itemId,
      mediaType,
      ...(episodeId ? { episodeId } : {}),
      ...(episodeTitle ? { episodeTitle } : {}),
      title,
      author: extractAuthorName(meta),
      duration,
      currentTime,
      progress,
      remainingSec,
      coverUrl: buildAbsCoverPath(itemId),
      lastUpdate: Number.isFinite(lastUpdate) ? lastUpdate : 0,
    });
  }

  return items;
}

/**
 * Fetches libraries accessible to the active user via
 * `GET /api/audiobookshelf/api/libraries`.
 */
export async function fetchAbsLibraries(
  signal?: AbortSignal
): Promise<AbsLibrary[]> {
  const data = await requestAbsJson<{ libraries?: unknown[] }>(
    '/api/audiobookshelf/api/libraries',
    { signal }
  );
  const raw = Array.isArray(data.libraries) ? data.libraries : [];
  const libs: AbsLibrary[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    const mediaType =
      typeof rec.mediaType === 'string' ? rec.mediaType.trim() : 'book';
    if (id && name) {
      libs.push({ id, name, mediaType });
    }
  }
  return libs;
}

/**
 * Fetches browse items for a library via
 * `GET /api/audiobookshelf/api/libraries/:id/items?limit=50&sort=addedAt&desc=1`.
 */
export async function fetchAbsLibraryItems(
  libraryId: string,
  signal?: AbortSignal
): Promise<AbsLibraryItem[]> {
  const data = await requestAbsJson<{ results?: unknown[] }>(
    `/api/audiobookshelf/api/libraries/${encodeURIComponent(libraryId)}/items?limit=50&sort=addedAt&desc=1`,
    { signal }
  );
  const raw = Array.isArray(data.results) ? data.results : [];
  return raw
    .map(normalizeLibraryItemRecord)
    .filter((i): i is AbsLibraryItem => i !== null);
}

/**
 * Searches title, author, and series inside a library via
 * `GET /api/audiobookshelf/api/libraries/:id/search?q=<query>`.
 */
export async function searchAbsLibrary(
  libraryId: string,
  query: string,
  signal?: AbortSignal
): Promise<AbsLibraryItem[]> {
  const clean = query.trim();
  if (!clean) return fetchAbsLibraryItems(libraryId, signal);

  const data = await requestAbsJson<{
    book?: unknown[];
    podcast?: unknown[];
    series?: Array<{ books?: unknown[] }>;
  }>(
    `/api/audiobookshelf/api/libraries/${encodeURIComponent(libraryId)}/search?q=${encodeURIComponent(clean)}`,
    { signal }
  );

  const seen = new Set<string>();
  const results: AbsLibraryItem[] = [];
  const push = (raw: unknown) => {
    const item = normalizeLibraryItemRecord(raw);
    if (!item || seen.has(item.itemId)) return;
    seen.add(item.itemId);
    results.push(item);
  };

  if (Array.isArray(data.book)) {
    for (const entry of data.book) push(entry);
  }
  if (Array.isArray(data.podcast)) {
    for (const entry of data.podcast) push(entry);
  }
  if (Array.isArray(data.series)) {
    for (const s of data.series) {
      if (Array.isArray(s?.books)) {
        for (const b of s.books) push(b);
      }
    }
  }
  return results;
}

function extractPodcastEpisodes(raw: unknown): AbsPodcastEpisode[] {
  if (!Array.isArray(raw)) return [];
  const pairs: Array<{ ep: AbsPodcastEpisode; sortTs: number }> = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    if (!id) continue;
    const audioFile =
      rec.audioFile && typeof rec.audioFile === 'object'
        ? (rec.audioFile as Record<string, unknown>)
        : null;
    const durationRaw = Number(rec.duration ?? audioFile?.duration ?? 0);
    const duration =
      Number.isFinite(durationRaw) && durationRaw >= 0 ? durationRaw : 0;
    const pubRaw = Number(rec.publishedAt);
    const addedRaw = Number(rec.addedAt);
    const publishedAt = Number.isFinite(pubRaw) && pubRaw > 0 ? pubRaw : null;
    const sortTs =
      publishedAt ?? (Number.isFinite(addedRaw) && addedRaw > 0 ? addedRaw : 0);
    const title =
      (typeof rec.title === 'string' && rec.title.trim()) || id;
    const subtitle =
      typeof rec.subtitle === 'string' && rec.subtitle.trim()
        ? rec.subtitle.trim()
        : null;
    const season =
      typeof rec.season === 'string' && rec.season.trim()
        ? rec.season.trim()
        : null;
    const episode =
      typeof rec.episode === 'string' && rec.episode.trim()
        ? rec.episode.trim()
        : null;
    pairs.push({
      ep: {
        id,
        title,
        subtitle,
        season,
        episode,
        duration,
        publishedAt,
        chapters: sanitizeAbsChapters(rec.chapters),
        hasAudioFile: Boolean(audioFile),
      },
      sortTs,
    });
  }
  pairs.sort((a, b) => b.sortTs - a.sortTs);
  return pairs.map((p) => p.ep);
}

/**
 * Fetches expanded item details (`media.chapters`, `media.episodes`, `userMediaProgress`) via
 * `GET /api/audiobookshelf/api/items/:id?expanded=1`.
 */
export async function fetchAbsItemDetails(
  itemId: string,
  signal?: AbortSignal
): Promise<{
  itemId: string;
  mediaType: 'book' | 'podcast';
  title: string;
  author: string;
  duration: number;
  currentTime: number;
  chapters: AbsChapter[];
  episodes: AbsPodcastEpisode[];
  coverUrl: string;
}> {
  const data = await requestAbsJson<Record<string, unknown>>(
    `/api/audiobookshelf/api/items/${encodeURIComponent(itemId)}?expanded=1`,
    { signal }
  );
  const media =
    data.media && typeof data.media === 'object'
      ? (data.media as Record<string, unknown>)
      : undefined;
  const meta =
    media?.metadata && typeof media.metadata === 'object'
      ? (media.metadata as Record<string, unknown>)
      : undefined;
  const progress =
    data.userMediaProgress && typeof data.userMediaProgress === 'object'
      ? (data.userMediaProgress as Record<string, unknown>)
      : undefined;
  const durationRaw = Number(media?.duration ?? 0);
  const currentTimeRaw = Number(progress?.currentTime ?? 0);
  const episodes = extractPodcastEpisodes(media?.episodes);
  const mediaType: 'book' | 'podcast' =
    data.mediaType === 'podcast' || Array.isArray(media?.episodes)
      ? 'podcast'
      : 'book';

  return {
    itemId,
    mediaType,
    title:
      (typeof meta?.title === 'string' && meta.title.trim()) || itemId,
    author: extractAuthorName(meta),
    duration:
      Number.isFinite(durationRaw) && durationRaw >= 0 ? durationRaw : 0,
    currentTime:
      Number.isFinite(currentTimeRaw) && currentTimeRaw >= 0
        ? currentTimeRaw
        : 0,
    chapters: sanitizeAbsChapters(media?.chapters),
    episodes,
    coverUrl: buildAbsCoverPath(itemId),
  };
}

/**
 * Dispatches playback to a Google Cast device strictly server-side via
 * `POST /api/audiobookshelf/play`. Returns sanitized metadata (never tokens).
 */
export async function startAbsPlayback(params: {
  itemId: string;
  episodeId?: string;
  castDevice: string;
  username: string;
  startTime?: number;
}): Promise<AbsPlayResponse> {
  const body: Record<string, unknown> = {
    itemId: params.itemId,
    castDevice: params.castDevice,
    username: params.username,
  };
  if (typeof params.episodeId === 'string' && params.episodeId.trim()) {
    body.episodeId = params.episodeId.trim();
  }
  if (
    typeof params.startTime === 'number' &&
    Number.isFinite(params.startTime) &&
    params.startTime >= 0
  ) {
    body.startTime = params.startTime;
  }

  const data = await requestAbsJson<Record<string, unknown>>(
    '/api/audiobookshelf/play',
    { method: 'POST', body }
  );

  const sessionId =
    typeof data.sessionId === 'string' ? data.sessionId.trim() : '';
  const itemId =
    typeof data.itemId === 'string' && data.itemId.trim()
      ? data.itemId.trim()
      : params.itemId;
  const episodeId =
    typeof data.episodeId === 'string' && data.episodeId.trim()
      ? data.episodeId.trim()
      : params.episodeId?.trim() || undefined;
  const durationRaw = Number(data.duration ?? 0);
  const currentTimeRaw = Number(data.currentTime ?? params.startTime ?? 0);

  return {
    sessionId,
    itemId,
    ...(episodeId ? { episodeId } : {}),
    username:
      typeof data.username === 'string' && data.username.trim()
        ? data.username.trim()
        : params.username,
    title:
      typeof data.title === 'string' && data.title.trim()
        ? data.title.trim()
        : 'Audiobook',
    author: typeof data.author === 'string' ? data.author.trim() : '',
    duration:
      Number.isFinite(durationRaw) && durationRaw >= 0 ? durationRaw : 0,
    currentTime:
      Number.isFinite(currentTimeRaw) && currentTimeRaw >= 0
        ? currentTimeRaw
        : 0,
    chapters: sanitizeAbsChapters(data.chapters),
    coverUrl: buildAbsCoverPath(itemId),
  };
}

/**
 * Syncs live Cast playback progress back to the user's Audiobookshelf session via
 * `POST /api/audiobookshelf/api/session/:sessionId/sync`.
 */
export async function syncAbsSession(
  sessionId: string,
  payload: {
    currentTime: number;
    timeListened: number;
    duration: number;
    itemId?: string;
    episodeId?: string;
  }
): Promise<void> {
  if (!sessionId.trim()) return;
  const body: Record<string, unknown> = {
    currentTime: Math.max(0, payload.currentTime),
    timeListened: Math.max(0, payload.timeListened),
    duration: Math.max(0, payload.duration),
  };
  if (payload.itemId) body.itemId = payload.itemId;
  if (payload.episodeId) body.episodeId = payload.episodeId;
  await requestAbsJson(
    `/api/audiobookshelf/api/session/${encodeURIComponent(sessionId)}/sync`,
    {
      method: 'POST',
      body,
    }
  );
}

/**
 * Explicitly terminates an Audiobookshelf playback session and instructs the
 * helper to clear retained `<prefix>/_homepulse/state/abs/<castDevice>`.
 */
export async function closeAbsSession(
  sessionId: string,
  opts?: {
    castDevice?: string;
    itemId?: string;
    episodeId?: string;
    currentTime?: number;
    timeListened?: number;
    duration?: number;
  }
): Promise<void> {
  if (!sessionId.trim()) return;
  const body: Record<string, unknown> = {};
  if (opts?.castDevice) body.castDevice = opts.castDevice;
  if (opts?.itemId) body.itemId = opts.itemId;
  if (opts?.episodeId) body.episodeId = opts.episodeId;
  if (
    typeof opts?.currentTime === 'number' &&
    Number.isFinite(opts.currentTime)
  ) {
    body.currentTime = Math.max(0, opts.currentTime);
  }
  if (
    typeof opts?.timeListened === 'number' &&
    Number.isFinite(opts.timeListened)
  ) {
    body.timeListened = Math.max(0, opts.timeListened);
  }
  if (typeof opts?.duration === 'number' && Number.isFinite(opts.duration)) {
    body.duration = Math.max(0, opts.duration);
  }

  await requestAbsJson(
    `/api/audiobookshelf/api/session/${encodeURIComponent(sessionId)}/close`,
    {
      method: 'POST',
      body,
    }
  );
}

/**
 * Fallback fetch for sanitized active Audiobookshelf Cast sessions from the helper.
 */
export async function fetchAbsActiveStates(
  signal?: AbortSignal
): Promise<Record<string, unknown>> {
  const data = await requestAbsJson<{
    activeSessions?: Record<string, unknown>;
  }>('/api/audiobookshelf/state', { signal });
  return data.activeSessions && typeof data.activeSessions === 'object'
    ? data.activeSessions
    : {};
}

// =============================================================================
// Authenticated Proxied Cover Art Cache (zero tokens in URLs or DOM)
// =============================================================================

const coverBlobUrlCache = new Map<string, string>();
const COVER_CACHE_MAX = 80;

export function clearAbsCoverCache(): void {
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    for (const blobUrl of coverBlobUrlCache.values()) {
      if (blobUrl.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {
          // Ignore revoke errors
        }
      }
    }
  }
  coverBlobUrlCache.clear();
}

export async function fetchAbsCoverObjectUrl(
  coverUrl: string,
  signal?: AbortSignal
): Promise<string | null> {
  if (!coverUrl.startsWith('/api/audiobookshelf/')) return null;
  const activeUser = (useAuthStore.getState().session?.username || '').trim().toLowerCase();
  const cacheKey = `${activeUser}:${coverUrl}`;
  const cached = coverBlobUrlCache.get(cacheKey);
  if (cached) return cached;

  try {
    const response = await fetch(coverUrl, {
      method: 'GET',
      credentials: 'same-origin',
      headers: {
        Accept: 'image/*',
        ...buildHomePulseAbsAuthHeaders(),
      },
      signal,
    });
    if (!response.ok) return null;
    if (
      typeof URL !== 'undefined' &&
      typeof URL.createObjectURL === 'function' &&
      typeof response.blob === 'function'
    ) {
      const blob = await response.blob();
      if (!blob || blob.size === 0) return null;
      const objUrl = URL.createObjectURL(blob);
      if (coverBlobUrlCache.size >= COVER_CACHE_MAX) {
        const oldestKey = coverBlobUrlCache.keys().next().value;
        if (oldestKey !== undefined) {
          const oldestUrl = coverBlobUrlCache.get(oldestKey);
          if (oldestUrl?.startsWith('blob:')) {
            try {
              URL.revokeObjectURL(oldestUrl);
            } catch {
              // Ignore revoke errors
            }
          }
          coverBlobUrlCache.delete(oldestKey);
        }
      }
      coverBlobUrlCache.set(cacheKey, objUrl);
      return objUrl;
    }
    return null;
  } catch {
    return null;
  }
}

// =============================================================================
// Pure Playback Position, Chapter & Remaining Time Helpers
// =============================================================================

/**
 * Extracts live playback position (seconds) from `fhempy googlecast` readings:
 * prefers `current_time` or `media_position`, falling back to `mediaCurrentPosition`.
 */
export function extractGoogleCastPosition(device: FhemDevice): number | null {
  const candidates = [
    'current_time',
    'media_position',
    'mediaCurrentPosition',
    'currentPosition',
  ];
  for (const key of candidates) {
    const raw = device.readings[key]?.value;
    if (raw === undefined || raw === null || raw.trim() === '') continue;
    const match = raw.trim().replace(',', '.').match(/-?\d+(?:\.\d+)?/);
    if (!match) continue;
    const num = Number(match[0]);
    if (Number.isFinite(num) && num >= 0) {
      return num;
    }
  }
  return null;
}

export function findCurrentChapter(
  chapters: readonly AbsChapter[],
  positionSec: number
): { chapter: AbsChapter; index: number } | null {
  if (!chapters.length) return null;
  const pos = Math.max(0, positionSec);
  for (let i = 0; i < chapters.length; i++) {
    const ch = chapters[i];
    const isLast = i === chapters.length - 1;
    if (pos >= ch.start && (pos < ch.end || isLast)) {
      return { chapter: ch, index: i };
    }
  }
  return { chapter: chapters[0], index: 0 };
}

export function computeRelativeSeekTarget(
  currentSec: number,
  deltaSec: number,
  durationSec: number | null
): number {
  const base = Number.isFinite(currentSec) && currentSec >= 0 ? currentSec : 0;
  let next = Math.floor(base + deltaSec);
  if (next < 0) next = 0;
  if (
    durationSec !== null &&
    Number.isFinite(durationSec) &&
    durationSec > 0 &&
    next > Math.floor(durationSec)
  ) {
    next = Math.floor(durationSec);
  }
  return next;
}

export function formatAbsRemaining(
  durationSec: number,
  currentTimeSec: number
): string {
  const remaining = Math.max(0, Math.floor(durationSec - currentTimeSec));
  if (remaining <= 0) return 'Finished';
  const hrs = Math.floor(remaining / 3600);
  const mins = Math.floor((remaining % 3600) / 60);
  if (hrs > 0) {
    return `${hrs}h ${mins}m left`;
  }
  if (mins > 0) {
    return `${mins}m left`;
  }
  return `${remaining}s left`;
}
