import crypto from 'node:crypto';
import fs from 'node:fs';

export const DEFAULT_ABS_USER_TOKENS_FILE =
  '/run/secrets/homepulse_abs_user_tokens';
export const DEFAULT_ABS_API_KEY_FILE = '/run/secrets/homepulse_abs_api_key';
export const DEFAULT_INTERNAL_FHEM_URL = 'http://127.0.0.1:8080/fhem';
export const ABS_MAX_REQUEST_BYTES = 32 * 1024;

export const ABS_SAFE_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;
export const ABS_DEVICE_NAME_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

const AUTH_CACHE_TTL_MS = 30 * 1000;
const AUTH_CACHE_MAX_ENTRIES = 200;

const ALLOWED_RESPONSE_HEADERS = new Set([
  'content-type',
  'etag',
  'last-modified',
]);

function normalizeBool(raw, fallback = false) {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') {
    if (raw === 1) return true;
    if (raw === 0) return false;
    return fallback;
  }
  if (typeof raw === 'string') {
    const clean = raw.trim().toLowerCase();
    if (clean === 'true' || clean === '1' || clean === 'yes' || clean === 'on') {
      return true;
    }
    if (clean === 'false' || clean === '0' || clean === 'no' || clean === 'off') {
      return false;
    }
  }
  return fallback;
}

function normalizePrefix(prefix) {
  return (
    String(prefix || '')
      .trim()
      .replace(/^\/+|\/+$/g, '') || 'fhem'
  );
}

export function isAudiobookshelfEnabled(env = process.env) {
  return normalizeBool(env.HOMEPULSE_ABS_ENABLED, false);
}

export function buildAbsStateTopic(prefix, castDevice) {
  const cleanDev = String(castDevice || '').trim();
  return `${normalizePrefix(prefix)}/_homepulse/state/abs/${cleanDev}`;
}

export function redactSecret(text, secret) {
  const input = String(text ?? '');
  if (!secret || typeof secret !== 'string' || secret.length < 4) {
    return input;
  }
  const encoded = encodeURIComponent(secret);
  let out = input.split(secret).join('[REDACTED]');
  if (encoded && encoded !== secret) {
    out = out.split(encoded).join('[REDACTED]');
  }
  return out;
}

/**
 * Parses comma- or newline-separated `<username>:<token>` mappings.
 */
export function parseAbsUserTokensList(raw) {
  const map = new Map();
  if (typeof raw !== 'string' || !raw.trim()) {
    return map;
  }
  const entries = raw.split(/[,\r\n]+/);
  for (const entry of entries) {
    const trimmed = entry.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const sepIdx = trimmed.indexOf(':');
    if (sepIdx <= 0) continue;
    const user = trimmed.slice(0, sepIdx).trim().toLowerCase();
    const token = trimmed.slice(sepIdx + 1).trim();
    if (user && token) {
      map.set(user, token);
    }
  }
  return map;
}

/**
 * Resolves the Audiobookshelf API token for a verified HomePulse username
 * following SYSTEM_SPEC.md Section 2.1 lookup precedence:
 *   1. Exact / case-insensitive match in `HOMEPULSE_ABS_USER_TOKENS`
 *      (with `/run/secrets/homepulse_abs_user_tokens` taking precedence).
 *   2. Match via `HOMEPULSE_ABS_TOKEN_<USERNAME>` (case-insensitive).
 *   3. Optional fallback `HOMEPULSE_ABS_API_KEY`
 *      (with `/run/secrets/homepulse_abs_api_key` taking precedence).
 */
export function resolveAbsUserToken(
  username,
  env = process.env,
  readSecretFile = (filePath) => {
    try {
      return fs.readFileSync(filePath, 'utf8');
    } catch {
      return null;
    }
  }
) {
  const cleanUser = String(username || '').trim();
  if (!cleanUser) return null;
  const lowerUser = cleanUser.toLowerCase();
  const sanitizedUser = lowerUser.replace(/[^a-z0-9]/g, '_');

  // Tier 1: HOMEPULSE_ABS_USER_TOKENS (secret file takes precedence over env var)
  const tier1Map = parseAbsUserTokensList(env.HOMEPULSE_ABS_USER_TOKENS || '');
  const tokensFilePath =
    String(env.HOMEPULSE_ABS_USER_TOKENS_FILE || '').trim() ||
    DEFAULT_ABS_USER_TOKENS_FILE;
  const fileRaw = readSecretFile(tokensFilePath);
  if (typeof fileRaw === 'string' && fileRaw.trim()) {
    const fileMap = parseAbsUserTokensList(fileRaw);
    for (const [k, v] of fileMap.entries()) {
      tier1Map.set(k, v);
    }
  }
  const tier1Match = tier1Map.get(lowerUser);
  if (tier1Match) {
    return { token: tier1Match, source: 'user_tokens' };
  }

  // Tier 2: HOMEPULSE_ABS_TOKEN_<USERNAME> (case-insensitive)
  for (const [envKey, envVal] of Object.entries(env)) {
    if (!envKey || typeof envVal !== 'string') continue;
    const m = envKey.match(/^HOMEPULSE_ABS_TOKEN_(.+)$/i);
    if (!m) continue;
    const suffix = m[1].trim().toLowerCase();
    if (!suffix || suffix.endsWith('_file')) continue;
    const tokenVal = envVal.trim();
    if (!tokenVal) continue;
    if (suffix === lowerUser || suffix === sanitizedUser) {
      return { token: tokenVal, source: 'env_user' };
    }
  }

  // Tier 3: Optional fallback HOMEPULSE_ABS_API_KEY (or mounted secret file)
  const apiKeyFilePath =
    String(env.HOMEPULSE_ABS_API_KEY_FILE || '').trim() ||
    DEFAULT_ABS_API_KEY_FILE;
  const apiKeyFileRaw = readSecretFile(apiKeyFilePath);
  if (typeof apiKeyFileRaw === 'string') {
    const fileKey = apiKeyFileRaw.replace(/[\r\n]+$/, '').trim();
    if (fileKey) {
      return { token: fileKey, source: 'fallback_api_key' };
    }
  }
  const envApiKey = String(env.HOMEPULSE_ABS_API_KEY || '').trim();
  if (envApiKey) {
    return { token: envApiKey, source: 'fallback_api_key' };
  }

  return null;
}

export function resolveAbsBaseUrl(raw) {
  const clean = String(raw || '').trim().replace(/\/+$/, '');
  if (!clean) return null;
  if (!/^https?:\/\/[^/\s]+/i.test(clean)) return null;
  return clean;
}

/**
 * Strictly allowlists consumed Audiobookshelf REST endpoints under `/api/audiobookshelf/*`.
 */
export function validateAbsProxyRoute(method, rawUrl) {
  const upperMethod = String(method || 'GET').toUpperCase();
  if (upperMethod !== 'GET' && upperMethod !== 'POST') {
    return { ok: false, status: 405, code: 'METHOD_NOT_ALLOWED' };
  }

  const qIdx = rawUrl.indexOf('?');
  const rawPathname = qIdx === -1 ? rawUrl : rawUrl.slice(0, qIdx);
  const rawSearch = qIdx === -1 ? '' : rawUrl.slice(qIdx);

  if (!rawPathname.startsWith('/api/audiobookshelf/')) {
    return { ok: false, status: 404, code: 'NOT_FOUND' };
  }

  const upstreamPath = rawPathname.slice('/api/audiobookshelf'.length);
  if (
    !upstreamPath.startsWith('/api/') ||
    upstreamPath.includes('..') ||
    /%2e/i.test(upstreamPath) ||
    upstreamPath.includes('\\') ||
    upstreamPath.includes('//') ||
    /[\r\n\0]/.test(upstreamPath)
  ) {
    return { ok: false, status: 403, code: 'DISALLOWED_PATH' };
  }

  const segments = upstreamPath.split('/').filter(Boolean);
  // GET /api/me/items-in-progress
  if (
    upperMethod === 'GET' &&
    segments.length === 3 &&
    segments[0] === 'api' &&
    segments[1] === 'me' &&
    segments[2] === 'items-in-progress'
  ) {
    return { ok: true, kind: 'items_in_progress', upstreamPath, rawSearch };
  }

  // GET /api/libraries
  if (
    upperMethod === 'GET' &&
    segments.length === 2 &&
    segments[0] === 'api' &&
    segments[1] === 'libraries'
  ) {
    return { ok: true, kind: 'libraries', upstreamPath, rawSearch };
  }

  // GET /api/libraries/:id/items | /api/libraries/:id/search
  if (
    upperMethod === 'GET' &&
    segments.length === 4 &&
    segments[0] === 'api' &&
    segments[1] === 'libraries' &&
    ABS_SAFE_ID_PATTERN.test(segments[2]) &&
    (segments[3] === 'items' || segments[3] === 'search')
  ) {
    return {
      ok: true,
      kind: segments[3] === 'search' ? 'library_search' : 'library_items',
      upstreamPath,
      rawSearch,
    };
  }

  // GET /api/items/:id | /api/items/:id/cover
  if (
    upperMethod === 'GET' &&
    segments[0] === 'api' &&
    segments[1] === 'items' &&
    ABS_SAFE_ID_PATTERN.test(segments[2] || '')
  ) {
    if (segments.length === 3) {
      return { ok: true, kind: 'item_details', upstreamPath, rawSearch };
    }
    if (segments.length === 4 && segments[3] === 'cover') {
      return {
        ok: true,
        kind: 'item_cover',
        upstreamPath,
        rawSearch,
        binary: true,
      };
    }
  }

  // POST /api/session/:sessionId/sync | /api/session/:sessionId/close
  if (
    upperMethod === 'POST' &&
    segments.length === 4 &&
    segments[0] === 'api' &&
    segments[1] === 'session' &&
    ABS_SAFE_ID_PATTERN.test(segments[2]) &&
    (segments[3] === 'sync' || segments[3] === 'close')
  ) {
    return {
      ok: true,
      kind: segments[3] === 'close' ? 'session_close' : 'session_sync',
      sessionId: segments[2],
      upstreamPath,
      rawSearch,
    };
  }

  return { ok: false, status: 403, code: 'DISALLOWED_PATH' };
}

export function isPodcastItem(itemData) {
  return (
    itemData?.mediaType === 'podcast' ||
    Array.isArray(itemData?.media?.episodes)
  );
}

/**
 * Resolves the target podcast episode from an expanded Audiobookshelf podcast
 * item. If `requestedEpisodeId` is given, matches it explicitly; otherwise
 * selects the newest episode with a playable `audioFile`.
 */
export function resolvePodcastEpisode(itemData, requestedEpisodeId = '') {
  const episodes = Array.isArray(itemData?.media?.episodes)
    ? itemData.media.episodes
    : [];
  const wantedId = String(requestedEpisodeId || '').trim();
  if (wantedId) {
    const matched = episodes.find(
      (ep) => ep && (String(ep.id || '') === wantedId || String(ep.oldEpisodeId || '') === wantedId)
    );
    if (!matched) {
      return { ok: false, status: 404, code: 'ABS_EPISODE_NOT_FOUND', error: `Podcast episode "${wantedId}" was not found.` };
    }
    if (!matched.audioFile) {
      return { ok: false, status: 404, code: 'ABS_EPISODE_NO_AUDIO', error: 'Selected podcast episode has no downloaded audio file.' };
    }
    return { ok: true, episode: matched };
  }

  const playable = episodes.filter((ep) => ep && ep.audioFile);
  if (playable.length === 0) {
    return {
      ok: false,
      status: 404,
      code: 'ABS_NO_EPISODES',
      error: 'This podcast has no downloaded episodes available to play.',
    };
  }
  playable.sort((a, b) => {
    const tsA = Number(a.publishedAt ?? a.addedAt ?? 0) || 0;
    const tsB = Number(b.publishedAt ?? b.addedAt ?? 0) || 0;
    return tsB - tsA;
  });
  return { ok: true, episode: playable[0] };
}

export function isMultiFileAudiobook(itemData) {
  if (isPodcastItem(itemData)) return false;
  const files = itemData?.media?.audioFiles ?? itemData?.media?.tracks;
  return Array.isArray(files) && files.length > 1;
}

export function buildAbsPlayRequestBody({ castDevice, multiFile }) {
  const deviceId = `homepulse-cast-${String(castDevice || 'device').trim()}`;
  if (multiFile) {
    return {
      deviceInfo: {
        clientName: 'HomePulse',
        clientVersion: '1.0.0',
        deviceId,
      },
      supportedMimeTypes: ['application/vnd.apple.mpegurl'],
      mediaPlayer: 'chromecast',
      forceDirectPlay: false,
      forceTranscode: true,
    };
  }
  return {
    deviceInfo: {
      clientName: 'HomePulse',
      clientVersion: '1.0.0',
      deviceId,
    },
    supportedMimeTypes: [
      'audio/mp4',
      'audio/x-m4a',
      'audio/mpeg',
      'audio/mp3',
      'audio/aac',
      'audio/ogg',
      'audio/opus',
      'audio/flac',
      'audio/webm',
      'audio/wav',
    ],
    mediaPlayer: 'chromecast',
    forceDirectPlay: false,
    forceTranscode: false,
  };
}

export function extractAbsStreamContentUrl(playData, multiFile) {
  const audioTracks = Array.isArray(playData?.audioTracks)
    ? playData.audioTracks
    : [];

  if (multiFile) {
    const hlsTrack = audioTracks.find(
      (t) =>
        t &&
        typeof t.contentUrl === 'string' &&
        /\.m3u8(\?|$)/i.test(t.contentUrl)
    );
    if (hlsTrack?.contentUrl) {
      return normalizeLeadingSlash(hlsTrack.contentUrl);
    }
    if (
      typeof playData?.videoTrack?.contentUrl === 'string' &&
      playData.videoTrack.contentUrl.trim()
    ) {
      return normalizeLeadingSlash(playData.videoTrack.contentUrl);
    }
  }

  if (
    typeof audioTracks[0]?.contentUrl === 'string' &&
    audioTracks[0].contentUrl.trim()
  ) {
    return normalizeLeadingSlash(audioTracks[0].contentUrl);
  }
  if (
    typeof playData?.contentUrl === 'string' &&
    playData.contentUrl.trim()
  ) {
    return normalizeLeadingSlash(playData.contentUrl);
  }
  if (
    typeof playData?.streamUrl === 'string' &&
    playData.streamUrl.trim()
  ) {
    return normalizeLeadingSlash(playData.streamUrl);
  }
  return null;
}

function normalizeLeadingSlash(rawPath) {
  const trimmed = String(rawPath || '').trim();
  if (!trimmed) return '';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

export function buildCastStreamUrl(castBaseUrl, contentUrl, userToken) {
  const cleanBase = resolveAbsBaseUrl(castBaseUrl);
  if (!cleanBase) {
    throw Object.assign(
      new Error('HOMEPULSE_ABS_CAST_URL is not configured or invalid.'),
      { code: 'ABS_CAST_URL_MISSING' }
    );
  }
  const cleanPath = normalizeLeadingSlash(contentUrl);
  if (!cleanPath) {
    throw Object.assign(
      new Error('Audiobookshelf did not return a playable stream URL.'),
      { code: 'ABS_STREAM_URL_MISSING' }
    );
  }
  const separator = cleanPath.includes('?') ? '&' : '?';
  return `${cleanBase}${cleanPath}${separator}token=${encodeURIComponent(userToken)}`;
}

export function sanitizeChapters(rawChapters) {
  if (!Array.isArray(rawChapters)) return [];
  const out = [];
  for (let i = 0; i < rawChapters.length; i++) {
    const ch = rawChapters[i];
    if (!ch || typeof ch !== 'object') continue;
    const start = Number(ch.start);
    const end = Number(ch.end);
    if (!Number.isFinite(start) || start < 0) continue;
    const safeEnd =
      Number.isFinite(end) && end >= start ? end : start;
    const idNum = Number(ch.id);
    const title =
      typeof ch.title === 'string' && ch.title.trim()
        ? ch.title.trim()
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

export function extractSanitizedSessionMetadata({
  playData,
  itemData,
  itemId,
  episodeData = null,
  username,
  startTime,
}) {
  const sessionId = String(playData?.id || playData?.sessionId || '').trim();
  const resolvedItemId = String(
    playData?.libraryItemId || itemData?.id || itemId || ''
  ).trim();
  const resolvedEpisodeId = String(
    playData?.episodeId || episodeData?.id || ''
  ).trim();
  const meta =
    playData?.mediaMetadata || itemData?.media?.metadata || {};

  const title =
    (typeof playData?.displayTitle === 'string' &&
      playData.displayTitle.trim()) ||
    (typeof episodeData?.title === 'string' && episodeData.title.trim()) ||
    (typeof meta.title === 'string' && meta.title.trim()) ||
    'Audiobook';

  let author =
    (typeof playData?.displayAuthor === 'string' &&
      playData.displayAuthor.trim()) ||
    (typeof meta.authorName === 'string' && meta.authorName.trim()) ||
    (typeof meta.author === 'string' && meta.author.trim()) ||
    '';
  if (!author && Array.isArray(meta.authors)) {
    author = meta.authors
      .map((a) => (typeof a?.name === 'string' ? a.name.trim() : ''))
      .filter(Boolean)
      .join(', ');
  }

  const rawDuration = Number(
    playData?.duration ??
      episodeData?.duration ??
      episodeData?.audioFile?.duration ??
      itemData?.media?.duration ??
      0
  );
  const duration =
    Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : 0;

  let currentTime = 0;
  if (
    typeof startTime === 'number' &&
    Number.isFinite(startTime) &&
    startTime >= 0
  ) {
    currentTime = startTime;
  } else {
    const rawPos = Number(
      playData?.currentTime ?? itemData?.userMediaProgress?.currentTime ?? 0
    );
    if (Number.isFinite(rawPos) && rawPos >= 0) {
      currentTime = rawPos;
    }
  }
  if (duration > 0 && currentTime > duration) {
    currentTime = duration;
  }

  const chapters = sanitizeChapters(
    Array.isArray(playData?.chapters) && playData.chapters.length > 0
      ? playData.chapters
      : Array.isArray(episodeData?.chapters) && episodeData.chapters.length > 0
        ? episodeData.chapters
        : itemData?.media?.chapters
  );

  const coverUrl = `/api/audiobookshelf/api/items/${encodeURIComponent(resolvedItemId)}/cover?width=300`;

  return {
    sessionId,
    itemId: resolvedItemId,
    ...(resolvedEpisodeId ? { episodeId: resolvedEpisodeId } : {}),
    username,
    title,
    author,
    duration,
    currentTime,
    chapters,
    coverUrl,
  };
}

function parseBasicAuthHeader(headerValue) {
  if (typeof headerValue !== 'string') return null;
  const trimmed = headerValue.trim();
  if (!trimmed.toLowerCase().startsWith('basic ')) return null;
  const encoded = trimmed.slice(6).trim();
  if (!encoded) return null;
  try {
    const decoded = Buffer.from(encoded, 'base64').toString('utf8');
    const sepIdx = decoded.indexOf(':');
    if (sepIdx <= 0) return null;
    const username = decoded.slice(0, sepIdx).trim();
    const password = decoded.slice(sepIdx + 1);
    if (!username || !password) return null;
    return { username, password };
  } catch {
    return null;
  }
}

function parseBearerAuthHeader(headerValue) {
  if (typeof headerValue !== 'string') return null;
  const trimmed = headerValue.trim();
  if (!trimmed.toLowerCase().startsWith('bearer ')) return null;
  const token = trimmed.slice(7).trim();
  return token || null;
}

export function decodeJwtPayloadUnverified(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length < 2) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const json = Buffer.from(padded, 'base64').toString('utf8');
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed
      : null;
  } catch {
    return null;
  }
}

function collectClaimStrings(value) {
  if (Array.isArray(value)) {
    return value
      .filter((v) => typeof v === 'string')
      .map((s) => s.trim().replace(/^\/+/, ''))
      .filter(Boolean);
  }
  if (typeof value === 'string') {
    return value
      .split(/[,\s]+/)
      .map((s) => s.trim().replace(/^\/+/, ''))
      .filter(Boolean);
  }
  return [];
}

function extractOidcIdentityFromClaims(claims, env = process.env) {
  const username =
    (typeof claims?.preferred_username === 'string' &&
      claims.preferred_username.trim()) ||
    (typeof claims?.email === 'string' && claims.email.trim()) ||
    (typeof claims?.sub === 'string' && claims.sub.trim()) ||
    '';

  const candidates = new Set();
  const groupsClaim =
    String(env.HOMEPULSE_OIDC_GROUPS_CLAIM || 'groups').trim() || 'groups';
  const clientId =
    String(env.HOMEPULSE_OIDC_CLIENT_ID || 'homepulse').trim() || 'homepulse';
  const adminGroup = (
    String(env.HOMEPULSE_OIDC_ADMIN_GROUP || 'Admin').trim() || 'Admin'
  )
    .replace(/^\/+/, '')
    .toLowerCase();

  for (const s of collectClaimStrings(claims?.[groupsClaim])) {
    candidates.add(s.toLowerCase());
  }
  for (const s of collectClaimStrings(claims?.groups)) {
    candidates.add(s.toLowerCase());
  }
  for (const s of collectClaimStrings(claims?.roles)) {
    candidates.add(s.toLowerCase());
  }
  if (claims?.realm_access && typeof claims.realm_access === 'object') {
    for (const s of collectClaimStrings(claims.realm_access.roles)) {
      candidates.add(s.toLowerCase());
    }
  }
  if (
    claims?.resource_access &&
    typeof claims.resource_access === 'object' &&
    claims.resource_access[clientId]
  ) {
    for (const s of collectClaimStrings(
      claims.resource_access[clientId].roles
    )) {
      candidates.add(s.toLowerCase());
    }
  }

  const isAdmin =
    candidates.has(adminGroup) ||
    candidates.has('admin') ||
    candidates.has('homepulse-admin');

  return {
    username,
    role: isAdmin ? 'Admin' : 'User',
    assignedRooms: collectClaimStrings(claims?.homepulse_rooms),
    assignedDevices: collectClaimStrings(claims?.homepulse_devices),
  };
}

/**
 * Dispatches an FHEM command through the internal `/fhem` proxy with automatic
 * `X-FHEM-csrfToken` challenge handling.
 */
export async function executeInternalFhemCommand({
  fhemUrl = DEFAULT_INTERNAL_FHEM_URL,
  cmd,
  oidcAuthHeader = null,
  secretToRedact = '',
  fetchImpl = globalThis.fetch,
}) {
  const cleanBase = String(fhemUrl || DEFAULT_INTERNAL_FHEM_URL).replace(
    /\/+$/,
    ''
  );
  const headers = {};
  if (oidcAuthHeader) {
    headers.Authorization = oidcAuthHeader;
  }

  const buildUrl = (csrfToken) => {
    const params = new URLSearchParams({ cmd, XHR: '1' });
    if (csrfToken) params.set('fwcsrf', csrfToken);
    return `${cleanBase}?${params.toString()}`;
  };

  let csrfToken = null;
  try {
    const probeRes = await fetchImpl(`${cleanBase}?XHR=1`, {
      method: 'GET',
      headers,
    });
    csrfToken = probeRes.headers?.get?.('x-fhem-csrftoken') || null;
  } catch {
    // Proceed directly and let command request report connectivity error
  }

  let response;
  try {
    response = await fetchImpl(buildUrl(csrfToken), {
      method: 'GET',
      headers,
    });
  } catch (err) {
    const safeMsg = redactSecret(
      err instanceof Error ? err.message : 'Unable to reach internal FHEM proxy.',
      secretToRedact
    );
    throw Object.assign(new Error(`FHEM Cast dispatch failed: ${safeMsg}`), {
      code: 'FHEM_DISPATCH_FAILED',
    });
  }

  if (response.status === 400 || response.status === 403) {
    const freshToken = response.headers?.get?.('x-fhem-csrftoken') || null;
    if (freshToken && freshToken !== csrfToken) {
      response = await fetchImpl(buildUrl(freshToken), {
        method: 'GET',
        headers,
      });
    }
  }

  if (!response.ok) {
    const bodyText = redactSecret(
      await response.text().catch(() => ''),
      secretToRedact
    ).slice(0, 200);
    throw Object.assign(
      new Error(
        `FHEM rejected Cast command (HTTP ${response.status})${bodyText ? `: ${bodyText}` : ''}`
      ),
      { code: 'FHEM_DISPATCH_FAILED', status: response.status }
    );
  }

  return response.text();
}

/**
 * Waits briefly for an Audiobookshelf HLS playlist (`.m3u8`) to exist on disk
 * before notifying `fhempy`, preventing `fhempy` from reading a premature 404
 * `Content-Type: text/plain; charset=utf-8` header and sending it to Google Cast.
 */
export async function waitForHlsPlaylistReady({
  absBaseUrl,
  contentUrl,
  authHeaders,
  fetchImpl = globalThis.fetch,
  maxAttempts = 12,
  delayMs = 150,
}) {
  if (!/\.m3u8(\?|$)/i.test(String(contentUrl || ''))) {
    return { ready: true };
  }
  const target = `${absBaseUrl}${normalizeLeadingSlash(contentUrl)}`;
  let lastStatus = 0;
  let lastContentType = '';
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const res = await fetchImpl(target, {
        method: 'GET',
        headers: authHeaders,
      });
      lastStatus = res.status;
      lastContentType = String(res.headers?.get?.('content-type') || '').toLowerCase();
      if (res.ok && !lastContentType.startsWith('text/plain')) {
        return { ready: true };
      }
    } catch {
      // Retry until timeout
    }
    if (attempt < maxAttempts - 1 && delayMs > 0) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  return { ready: false, status: lastStatus, contentType: lastContentType };
}

export async function fetchFhemDeviceRooms({
  fhemUrl = DEFAULT_INTERNAL_FHEM_URL,
  deviceName,
  oidcAuthHeader = null,
  fetchImpl = globalThis.fetch,
}) {
  const raw = await executeInternalFhemCommand({
    fhemUrl,
    cmd: `jsonlist2 ${deviceName}`,
    oidcAuthHeader,
    fetchImpl,
  });
  try {
    const parsed = JSON.parse(raw);
    const first = Array.isArray(parsed?.Results) ? parsed.Results[0] : null;
    const roomAttr = first?.Attributes?.room;
    if (typeof roomAttr !== 'string' || !roomAttr.trim()) return [];
    return roomAttr
      .split(',')
      .map((r) => r.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = ABS_MAX_REQUEST_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      total += chunk.length;
      if (total > maxBytes) {
        aborted = true;
        reject(
          Object.assign(new Error('Request body too large.'), {
            code: 'PAYLOAD_TOO_LARGE',
          })
        );
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (aborted) return;
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(
          Object.assign(new Error('Malformed JSON request body.'), {
            code: 'INVALID_JSON',
          })
        );
      }
    });

    req.on('error', (err) => {
      if (!aborted) reject(err);
    });
  });
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex');
}

/**
 * Creates the server-side Audiobookshelf authenticated proxy & playback
 * dispatch handler mounted at `/api/audiobookshelf/*`.
 */
export function createAudiobookshelfHandler({
  env = process.env,
  readSecretFile,
  topicPrefix = 'fhem',
  authMode = 'dynamic_security',
  resolveMosquittoTarget,
  getDynSecAdminCredentials,
  verifyCredentials,
  verifyAdminCredentials,
  fetchRetainedTopic,
  publishRetainedTopic,
  fetchDeviceRooms: injectedFetchDeviceRooms,
  verifyOidcToken: injectedVerifyOidcToken,
  fetchImpl = globalThis.fetch,
} = {}) {
  const normalizedAuthMode = String(authMode || 'dynamic_security')
    .trim()
    .toLowerCase();
  const fhemInternalUrl =
    String(env.HOMEPULSE_INTERNAL_FHEM_URL || '').trim() ||
    DEFAULT_INTERNAL_FHEM_URL;

  // Short-lived credential verification caches (never store plaintext secrets)
  const credCache = new Map(); // sha256 -> { expiresAt, identity }
  const activeSessionsByDevice = new Map(); // castDevice -> sanitized AbsActiveSession
  const sessionIdToDevice = new Map(); // sessionId -> { castDevice, username }

  function pruneCache(now = Date.now()) {
    for (const [k, entry] of credCache.entries()) {
      if (now > entry.expiresAt) credCache.delete(k);
    }
    while (credCache.size > AUTH_CACHE_MAX_ENTRIES) {
      const oldest = credCache.keys().next().value;
      if (oldest === undefined) break;
      credCache.delete(oldest);
    }
  }

  function invalidateUserCache(username) {
    const target = String(username || '').trim().toLowerCase();
    if (!target) return;
    for (const [k, entry] of credCache.entries()) {
      if (entry.identity?.username?.toLowerCase() === target) {
        credCache.delete(k);
      }
    }
  }

  async function defaultVerifyOidcToken(bearerToken, idTokenHeader) {
    const accessClaims = decodeJwtPayloadUnverified(bearerToken);
    const idClaims = idTokenHeader
      ? decodeJwtPayloadUnverified(idTokenHeader)
      : null;

    const nowSec = Math.floor(Date.now() / 1000);
    if (
      accessClaims &&
      typeof accessClaims.exp === 'number' &&
      accessClaims.exp < nowSec
    ) {
      return { ok: false, status: 401, error: 'OIDC access token has expired.' };
    }

    const hasNginxAuthRequest = Boolean(
      String(env.HOMEPULSE_OIDC_AUTH_REQUEST_URL || '').trim()
    );
    const issuer = String(env.HOMEPULSE_OIDC_ISSUER || '')
      .trim()
      .replace(/\/+$/, '');

    let userinfoClaims = null;
    if (!hasNginxAuthRequest) {
      if (!issuer) {
        return {
          ok: false,
          status: 401,
          error:
            'OIDC token verification requires HOMEPULSE_OIDC_AUTH_REQUEST_URL or HOMEPULSE_OIDC_ISSUER.',
        };
      }
      try {
        const uiRes = await fetchImpl(
          `${issuer}/protocol/openid-connect/userinfo`,
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${bearerToken}`,
              Accept: 'application/json',
            },
          }
        );
        if (!uiRes.ok) {
          return {
            ok: false,
            status: 401,
            error: 'OIDC access token was rejected by the Identity Provider.',
          };
        }
        userinfoClaims = await uiRes.json();
      } catch {
        return {
          ok: false,
          status: 502,
          error: 'Unable to validate OIDC token with Identity Provider.',
        };
      }
    }

    const merged = {
      ...(accessClaims || {}),
      ...(idClaims || {}),
      ...(userinfoClaims || {}),
    };
    const identity = extractOidcIdentityFromClaims(merged, env);
    if (!identity.username) {
      return {
        ok: false,
        status: 401,
        error: 'OIDC token does not contain an identifiable username claim.',
      };
    }
    return { ok: true, identity };
  }

  async function authenticateRequest(req) {
    const rawAuthHeader =
      typeof req.headers?.authorization === 'string'
        ? req.headers.authorization
        : '';

    if (normalizedAuthMode === 'oidc' || normalizedAuthMode === 'keycloak') {
      const bearer = parseBearerAuthHeader(rawAuthHeader);
      if (!bearer) {
        return {
          ok: false,
          status: 401,
          code: 'UNAUTHORIZED',
          error: 'Missing OIDC Bearer token.',
        };
      }
      const idTokenHeader =
        typeof req.headers?.['x-homepulse-id-token'] === 'string'
          ? req.headers['x-homepulse-id-token'].trim()
          : '';
      const cacheKey = `oidc:${sha256Hex(`${bearer}\0${idTokenHeader}`)}`;
      const now = Date.now();
      const cached = credCache.get(cacheKey);
      if (cached && now <= cached.expiresAt) {
        return {
          ok: true,
          identity: cached.identity,
          oidcAuthHeader: `Bearer ${bearer}`,
        };
      }

      const verifier = injectedVerifyOidcToken || defaultVerifyOidcToken;
      const result = await verifier(bearer, idTokenHeader);
      if (!result?.ok || !result.identity?.username) {
        return {
          ok: false,
          status: result?.status || 401,
          code: 'UNAUTHORIZED',
          error: result?.error || 'Invalid OIDC session token.',
        };
      }
      pruneCache(now);
      credCache.set(cacheKey, {
        expiresAt: now + AUTH_CACHE_TTL_MS,
        identity: result.identity,
      });
      return {
        ok: true,
        identity: result.identity,
        oidcAuthHeader: `Bearer ${bearer}`,
      };
    }

    // Dynamic Security mode: verify Basic credentials directly against Mosquitto
    const basic = parseBasicAuthHeader(rawAuthHeader);
    if (!basic) {
      return {
        ok: false,
        status: 401,
        code: 'UNAUTHORIZED',
        error: 'Active HomePulse session credentials are required.',
      };
    }

    const cacheKey = `dynsec:${sha256Hex(`${basic.username.toLowerCase()}\0${basic.password}`)}`;
    const now = Date.now();
    const cached = credCache.get(cacheKey);
    if (cached && now <= cached.expiresAt) {
      return {
        ok: true,
        identity: cached.identity,
        callerCreds: basic,
        oidcAuthHeader: null,
      };
    }

    const target = resolveMosquittoTarget();
    let credCheck;
    try {
      credCheck = await verifyCredentials({
        host: target.host,
        port: target.port,
        username: basic.username,
        password: basic.password,
      });
    } catch (err) {
      return {
        ok: false,
        status: 502,
        code: err?.code || 'BROKER_ERROR',
        error: 'Unable to verify HomePulse session with Mosquitto broker.',
      };
    }

    if (!credCheck?.ok) {
      return {
        ok: false,
        status: 401,
        code: 'INVALID_CREDENTIALS',
        error: 'HomePulse session credentials were rejected.',
      };
    }

    // Determine Admin vs User role authoritatively via Mosquitto DynSec
    let role = 'User';
    try {
      const adminCheck = await verifyAdminCredentials({
        host: target.host,
        port: target.port,
        username: basic.username,
        password: basic.password,
      });
      if (adminCheck?.ok && adminCheck.isAdmin) {
        role = 'Admin';
      }
    } catch {
      role = 'User';
    }

    const identity = {
      username: basic.username,
      role,
    };
    pruneCache(now);
    credCache.set(cacheKey, {
      expiresAt: now + AUTH_CACHE_TTL_MS,
      identity,
    });
    return {
      ok: true,
      identity,
      callerCreds: basic,
      oidcAuthHeader: null,
    };
  }

  async function verifyCastDeviceRbac({
    identity,
    callerCreds,
    oidcAuthHeader,
    castDevice,
  }) {
    if (identity.role === 'Admin') {
      return { ok: true };
    }

    let profile = null;
    const assignedDevices = new Set();
    const assignedRooms = new Set();

    if (Array.isArray(identity.assignedDevices)) {
      for (const d of identity.assignedDevices) {
        assignedDevices.add(String(d).trim().toLowerCase());
      }
    }
    if (Array.isArray(identity.assignedRooms)) {
      for (const r of identity.assignedRooms) {
        assignedRooms.add(String(r).trim().toLowerCase());
      }
    }

    // Load retained per-user profile from Mosquitto if available
    if (fetchRetainedTopic) {
      const target = resolveMosquittoTarget();
      const safeUser = identity.username
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9._-]/g, '_');
      const profileTopic = `${normalizePrefix(topicPrefix)}/_homepulse/set/profile/${safeUser}`;
      const adminInfo = getDynSecAdminCredentials
        ? getDynSecAdminCredentials()
        : { creds: null };
      const readCreds = callerCreds || adminInfo?.creds || null;
      if (readCreds) {
        try {
          const rawProfile = await fetchRetainedTopic({
            host: target.host,
            port: target.port,
            username: readCreds.username,
            password: readCreds.password,
            topic: profileTopic,
          });
          if (rawProfile) {
            const parsed = JSON.parse(rawProfile);
            if (parsed && typeof parsed === 'object') {
              profile = parsed;
            }
          }
        } catch {
          // Continue with OIDC claim assignments if any
        }
      }
    }

    if (profile && profile.enabled === false) {
      return {
        ok: false,
        status: 403,
        code: 'ACCOUNT_DISABLED',
        error: 'This user account is disabled.',
      };
    }

    if (profile) {
      if (Array.isArray(profile.assignedDevices)) {
        for (const d of profile.assignedDevices) {
          assignedDevices.add(String(d).trim().toLowerCase());
        }
      }
      if (Array.isArray(profile.assignedRooms)) {
        for (const r of profile.assignedRooms) {
          assignedRooms.add(String(r).trim().toLowerCase());
        }
      }
    }

    if (assignedDevices.has(castDevice.trim().toLowerCase())) {
      return { ok: true };
    }

    if (assignedRooms.size > 0) {
      try {
        const roomFetcher = injectedFetchDeviceRooms || fetchFhemDeviceRooms;
        const deviceRooms = await roomFetcher({
          fhemUrl: fhemInternalUrl,
          deviceName: castDevice,
          oidcAuthHeader,
          fetchImpl,
        });
        const matched = deviceRooms.some((room) =>
          assignedRooms.has(String(room).trim().toLowerCase())
        );
        if (matched) {
          return { ok: true };
        }
      } catch {
        // Deny on lookup failure for non-Admin Users
      }
    }

    return {
      ok: false,
      status: 403,
      code: 'DEVICE_ACCESS_DENIED',
      error: `User "${identity.username}" does not have permission to control Cast device "${castDevice}".`,
    };
  }

  async function publishSanitizedAbsState(castDevice, payloadOrEmpty, callerCreds, callerRole) {
    if (!publishRetainedTopic) return false;
    const adminInfo = getDynSecAdminCredentials
      ? getDynSecAdminCredentials()
      : { creds: null };
    const publishCreds =
      adminInfo?.creds || (callerRole === 'Admin' ? callerCreds : null);
    if (!publishCreds) return false;

    const target = resolveMosquittoTarget();
    const topic = buildAbsStateTopic(topicPrefix, castDevice);
    try {
      await publishRetainedTopic({
        host: target.host,
        port: target.port,
        username: publishCreds.username,
        password: publishCreds.password,
        topic,
        payload:
          payloadOrEmpty === '' ? '' : JSON.stringify(payloadOrEmpty),
      });
      return true;
    } catch {
      return false;
    }
  }

  async function handleRequest(req, res) {
    if (!isAudiobookshelfEnabled(env)) {
      sendJson(res, 404, {
        code: 'AUDIOBOOKSHELF_DISABLED',
        error: 'Audiobookshelf integration is disabled.',
      });
      return;
    }

    const rawUrl = String(req.url || '');
    const urlPath = rawUrl.split('?')[0];

    // 1. Authenticate caller (never trust an unverified username header alone!)
    const auth = await authenticateRequest(req);
    if (!auth.ok) {
      sendJson(res, auth.status, {
        code: auth.code,
        error: auth.error,
      });
      return;
    }

    const { identity, callerCreds, oidcAuthHeader } = auth;

    // 2. Read-only fallback endpoint returning sanitized active Cast sessions
    if (urlPath === '/api/audiobookshelf/state') {
      if (req.method !== 'GET') {
        sendJson(
          res,
          405,
          { code: 'METHOD_NOT_ALLOWED', error: 'Use GET for /api/audiobookshelf/state.' },
          { Allow: 'GET' }
        );
        return;
      }
      const sessions = {};
      for (const [dev, sess] of activeSessionsByDevice.entries()) {
        sessions[dev] = sess;
      }
      sendJson(res, 200, { activeSessions: sessions });
      return;
    }

    // 3. Resolve user's Audiobookshelf token strictly server-side
    const resolvedToken = resolveAbsUserToken(
      identity.username,
      env,
      readSecretFile
    );
    if (!resolvedToken) {
      sendJson(res, 403, {
        error: 'ABS_TOKEN_NOT_CONFIGURED',
        username: identity.username,
      });
      return;
    }

    const absBaseUrl = resolveAbsBaseUrl(env.HOMEPULSE_ABS_URL);
    if (!absBaseUrl) {
      sendJson(res, 503, {
        code: 'ABS_URL_NOT_CONFIGURED',
        error: 'HOMEPULSE_ABS_URL is not configured on the HomePulse container.',
      });
      return;
    }

    // 4. Playback Dispatch Endpoint: POST /api/audiobookshelf/play
    if (urlPath === '/api/audiobookshelf/play') {
      if (req.method !== 'POST') {
        sendJson(
          res,
          405,
          { code: 'METHOD_NOT_ALLOWED', error: 'Use POST for /api/audiobookshelf/play.' },
          { Allow: 'POST' }
        );
        return;
      }

      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        sendJson(res, err?.code === 'PAYLOAD_TOO_LARGE' ? 413 : 400, {
          code: err?.code || 'INVALID_JSON',
          error: 'Request body must be valid JSON.',
        });
        return;
      }

      const itemId = typeof body?.itemId === 'string' ? body.itemId.trim() : '';
      const episodeId =
        typeof body?.episodeId === 'string' ? body.episodeId.trim() : '';
      const castDevice =
        typeof body?.castDevice === 'string' ? body.castDevice.trim() : '';
      const requestedUsername =
        typeof body?.username === 'string' ? body.username.trim() : '';
      const startTime =
        typeof body?.startTime === 'number' &&
        Number.isFinite(body.startTime) &&
        body.startTime >= 0
          ? body.startTime
          : undefined;

      if (!ABS_SAFE_ID_PATTERN.test(itemId)) {
        sendJson(res, 400, {
          code: 'INVALID_ITEM_ID',
          error: 'A valid Audiobookshelf itemId is required.',
        });
        return;
      }
      if (episodeId && !ABS_SAFE_ID_PATTERN.test(episodeId)) {
        sendJson(res, 400, {
          code: 'INVALID_EPISODE_ID',
          error: 'Invalid Audiobookshelf episodeId.',
        });
        return;
      }
      if (!ABS_DEVICE_NAME_PATTERN.test(castDevice)) {
        sendJson(res, 400, {
          code: 'INVALID_CAST_DEVICE',
          error: 'A valid FHEM Google Cast device name is required.',
        });
        return;
      }

      // Anti-Spoofing: verify requested username matches authenticated session
      if (
        !requestedUsername ||
        requestedUsername.toLowerCase() !== identity.username.toLowerCase()
      ) {
        sendJson(res, 403, {
          code: 'USER_MISMATCH',
          error:
            'Requested username does not match the authenticated HomePulse session.',
        });
        return;
      }

      // RBAC: verify user (Admin or User) has permission to operate castDevice
      const rbacCheck = await verifyCastDeviceRbac({
        identity,
        callerCreds,
        oidcAuthHeader,
        castDevice,
      });
      if (!rbacCheck.ok) {
        sendJson(res, rbacCheck.status || 403, {
          code: rbacCheck.code || 'DEVICE_ACCESS_DENIED',
          error: rbacCheck.error || 'Permission denied for target Cast device.',
        });
        return;
      }

      const userToken = resolvedToken.token;
      const absAuthHeaders = {
        Authorization: `Bearer ${userToken}`,
        Accept: 'application/json',
      };

      // Step 3a: Inspect item audio files to choose Direct Play (single-file) vs HLS (multi-file)
      let itemData = null;
      try {
        const itemRes = await fetchImpl(
          `${absBaseUrl}/api/items/${encodeURIComponent(itemId)}?expanded=1`,
          { method: 'GET', headers: absAuthHeaders }
        );
        if (!itemRes.ok) {
          sendJson(res, itemRes.status === 404 ? 404 : 502, {
            code: 'ABS_ITEM_FETCH_FAILED',
            error: `Audiobookshelf item lookup failed (HTTP ${itemRes.status}).`,
          });
          return;
        }
        itemData = await itemRes.json();
      } catch (err) {
        sendJson(res, 502, {
          code: 'ABS_UNREACHABLE',
          error: redactSecret(
            err instanceof Error
              ? `Unable to reach Audiobookshelf: ${err.message}`
              : 'Unable to reach Audiobookshelf.',
            userToken
          ),
        });
        return;
      }

      const podcastMode = isPodcastItem(itemData);
      let resolvedEpisode = null;
      if (podcastMode) {
        const epCheck = resolvePodcastEpisode(itemData, episodeId);
        if (!epCheck.ok) {
          sendJson(res, epCheck.status || 404, {
            code: epCheck.code,
            error: epCheck.error,
          });
          return;
        }
        resolvedEpisode = epCheck.episode;
      }

      const multiFile = isMultiFileAudiobook(itemData);
      const playBody = buildAbsPlayRequestBody({ castDevice, multiFile });
      const playEndpoint = resolvedEpisode
        ? `${absBaseUrl}/api/items/${encodeURIComponent(itemId)}/play/${encodeURIComponent(resolvedEpisode.id)}`
        : `${absBaseUrl}/api/items/${encodeURIComponent(itemId)}/play`;

      // Step 3b: Open Audiobookshelf playback session
      let playData;
      try {
        const playRes = await fetchImpl(playEndpoint, {
          method: 'POST',
          headers: {
            ...absAuthHeaders,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(playBody),
        });
        if (!playRes.ok) {
          sendJson(res, playRes.status === 404 ? 404 : 502, {
            code: 'ABS_PLAY_FAILED',
            error: `Audiobookshelf playback session failed (HTTP ${playRes.status}).`,
          });
          return;
        }
        playData = await playRes.json();
      } catch (err) {
        sendJson(res, 502, {
          code: 'ABS_UNREACHABLE',
          error: redactSecret(
            err instanceof Error
              ? `Unable to start Audiobookshelf playback: ${err.message}`
              : 'Unable to start Audiobookshelf playback.',
            userToken
          ),
        });
        return;
      }

      // Step 4: Build Cast stream URL strictly server-side (never returned to browser)
      let contentUrl;
      let castUrl;
      try {
        contentUrl = extractAbsStreamContentUrl(playData, multiFile);
        castUrl = buildCastStreamUrl(
          env.HOMEPULSE_ABS_CAST_URL,
          contentUrl,
          userToken
        );
      } catch (err) {
        sendJson(res, 502, {
          code: err?.code || 'ABS_CAST_URL_ERROR',
          error: redactSecret(
            err instanceof Error
              ? err.message
              : 'Unable to construct Google Cast stream URL.',
            userToken
          ),
        });
        return;
      }

      // If ABS returned an HLS transcode playlist, wait briefly for output.m3u8 to become ready
      if (contentUrl && /\.m3u8(\?|$)/i.test(contentUrl)) {
        const hlsCheck = await waitForHlsPlaylistReady({
          absBaseUrl,
          contentUrl,
          authHeaders: absAuthHeaders,
          fetchImpl,
          delayMs:
            env.NODE_ENV === 'test' || process.env.NODE_ENV === 'test'
              ? 0
              : 150,
        });
        if (!hlsCheck.ready) {
          sendJson(res, 502, {
            code: 'ABS_HLS_NOT_READY',
            error: `Audiobookshelf HLS stream did not become ready (HTTP ${hlsCheck.status || 'unreachable'}).`,
          });
          return;
        }
      }

      // Step 5: Dispatch `set <castDevice> play url=<castUrl>` via internal `/fhem` proxy
      try {
        const fhemReply = await executeInternalFhemCommand({
          fhemUrl: fhemInternalUrl,
          cmd: `set ${castDevice} play url=${castUrl}`,
          oidcAuthHeader,
          secretToRedact: userToken,
          fetchImpl,
        });
        const trimmedReply = redactSecret(
          String(fhemReply || '').trim(),
          userToken
        );
        if (trimmedReply) {
          sendJson(res, 502, {
            code: 'FHEM_DISPATCH_FAILED',
            error: `FHEM rejected Cast command: ${trimmedReply.slice(0, 200)}`,
          });
          return;
        }
      } catch (err) {
        sendJson(res, 502, {
          code: err?.code || 'FHEM_DISPATCH_FAILED',
          error: redactSecret(
            err instanceof Error
              ? err.message
              : 'Unable to dispatch stream to FHEM Cast device.',
            userToken
          ),
        });
        return;
      }

      // Step 6: Build sanitized metadata & publish retained MQTT state
      const sanitized = extractSanitizedSessionMetadata({
        playData,
        itemData,
        itemId,
        episodeData: resolvedEpisode,
        username: identity.username,
        startTime,
      });

      const now = Date.now();
      const retainedState = {
        sessionId: sanitized.sessionId,
        itemId: sanitized.itemId,
        ...(sanitized.episodeId ? { episodeId: sanitized.episodeId } : {}),
        username: sanitized.username,
        title: sanitized.title,
        author: sanitized.author,
        duration: sanitized.duration,
        chapters: sanitized.chapters,
        coverUrl: sanitized.coverUrl,
        lastSyncedTime: sanitized.currentTime,
        lastSyncedAt: now,
      };

      activeSessionsByDevice.set(castDevice, retainedState);
      if (sanitized.sessionId) {
        sessionIdToDevice.set(sanitized.sessionId, {
          castDevice,
          username: identity.username,
        });
      }
      await publishSanitizedAbsState(
        castDevice,
        retainedState,
        callerCreds,
        identity.role
      );

      // Step 7: Return strictly sanitized metadata (zero token, zero castUrl)
      sendJson(res, 200, sanitized);
      return;
    }

    // 5. Authenticated Proxy for consumed Audiobookshelf REST endpoints
    const route = validateAbsProxyRoute(req.method, rawUrl);
    if (!route.ok) {
      sendJson(res, route.status, {
        code: route.code,
        error:
          route.status === 405
            ? 'Method not allowed on Audiobookshelf proxy.'
            : 'Requested Audiobookshelf endpoint is not permitted.',
      });
      return;
    }

    const userToken = resolvedToken.token;
    const targetUrl = `${absBaseUrl}${route.upstreamPath}${route.rawSearch}`;
    const upstreamHeaders = {
      Authorization: `Bearer ${userToken}`,
      Accept: route.binary ? 'image/*, */*' : 'application/json',
    };

    let forwardBody = undefined;
    let closeCastDevice = null;
    let fallbackItemId = null;
    let fallbackEpisodeId = null;
    let syncPayload = null;

    if (req.method === 'POST') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        sendJson(res, err?.code === 'PAYLOAD_TOO_LARGE' ? 413 : 400, {
          code: err?.code || 'INVALID_JSON',
          error: 'Request body must be valid JSON.',
        });
        return;
      }

      if (route.kind === 'session_sync' || route.kind === 'session_close') {
        const cleanBody = {};
        if (
          typeof body?.currentTime === 'number' &&
          Number.isFinite(body.currentTime) &&
          body.currentTime >= 0
        ) {
          cleanBody.currentTime = body.currentTime;
        }
        if (
          typeof body?.timeListened === 'number' &&
          Number.isFinite(body.timeListened) &&
          body.timeListened >= 0
        ) {
          cleanBody.timeListened = body.timeListened;
        }
        if (
          typeof body?.duration === 'number' &&
          Number.isFinite(body.duration) &&
          body.duration >= 0
        ) {
          cleanBody.duration = body.duration;
        }
        if (
          typeof body?.castDevice === 'string' &&
          ABS_DEVICE_NAME_PATTERN.test(body.castDevice.trim())
        ) {
          closeCastDevice = body.castDevice.trim();
        }
        if (
          typeof body?.itemId === 'string' &&
          ABS_SAFE_ID_PATTERN.test(body.itemId.trim())
        ) {
          fallbackItemId = body.itemId.trim();
        }
        if (
          typeof body?.episodeId === 'string' &&
          ABS_SAFE_ID_PATTERN.test(body.episodeId.trim())
        ) {
          fallbackEpisodeId = body.episodeId.trim();
        }
        syncPayload = cleanBody;
        if (Object.keys(cleanBody).length > 0) {
          upstreamHeaders['Content-Type'] = 'application/json';
          forwardBody = JSON.stringify(cleanBody);
        }
      }
    }

    // Snapshot tracked session metadata and clear local/retained state immediately
    // BEFORE awaiting upstream ABS on session_close so concurrent /state polls
    // cannot resurrect a closing session.
    const trackedSession = route.sessionId
      ? sessionIdToDevice.get(route.sessionId)
      : null;
    const deviceForSession = closeCastDevice || trackedSession?.castDevice || null;
    const rawSnapshot = deviceForSession
      ? activeSessionsByDevice.get(deviceForSession) || null
      : null;
    const trackedSnapshot =
      rawSnapshot && rawSnapshot.sessionId === route.sessionId
        ? rawSnapshot
        : null;

    if (route.kind === 'session_close' && route.sessionId && deviceForSession) {
      const existing = activeSessionsByDevice.get(deviceForSession);
      if (
        !existing ||
        existing.sessionId === route.sessionId ||
        existing.username.toLowerCase() === identity.username.toLowerCase() ||
        identity.role === 'Admin'
      ) {
        activeSessionsByDevice.delete(deviceForSession);
        sessionIdToDevice.delete(route.sessionId);
        await publishSanitizedAbsState(
          deviceForSession,
          '',
          callerCreds,
          identity.role
        );
      }
    }

    let upstreamRes;
    try {
      upstreamRes = await fetchImpl(targetUrl, {
        method: req.method,
        headers: upstreamHeaders,
        ...(forwardBody !== undefined ? { body: forwardBody } : {}),
      });
    } catch (err) {
      sendJson(res, 502, {
        code: 'ABS_UNREACHABLE',
        error: redactSecret(
          err instanceof Error
            ? `Unable to reach Audiobookshelf: ${err.message}`
            : 'Unable to reach Audiobookshelf.',
          userToken
        ),
      });
      return;
    }

    // Helper for persisting progress directly when an ephemeral in-memory ABS
    // session has already been closed/expired (upstream HTTP 404).
    const tryFallbackProgressPatch = async () => {
      const targetItemId = fallbackItemId || trackedSnapshot?.itemId || '';
      const targetEpisodeId =
        fallbackEpisodeId || trackedSnapshot?.episodeId || '';
      if (
        !targetItemId ||
        !ABS_SAFE_ID_PATTERN.test(targetItemId) ||
        typeof syncPayload?.currentTime !== 'number' ||
        syncPayload.currentTime <= 0
      ) {
        return false;
      }
      const patchPath = targetEpisodeId
        ? `/api/me/progress/${encodeURIComponent(targetItemId)}/${encodeURIComponent(targetEpisodeId)}`
        : `/api/me/progress/${encodeURIComponent(targetItemId)}`;
      const dur =
        typeof syncPayload.duration === 'number' && syncPayload.duration > 0
          ? syncPayload.duration
          : Number(trackedSnapshot?.duration || 0);
      const patchBody = {
        currentTime: syncPayload.currentTime,
        ...(dur > 0
          ? {
              duration: dur,
              progress: Math.min(1, Math.max(0, syncPayload.currentTime / dur)),
              ...(dur > 5 && syncPayload.currentTime >= dur - 5
                ? { isFinished: true }
                : {}),
            }
          : {}),
      };
      try {
        const patchRes = await fetchImpl(`${absBaseUrl}${patchPath}`, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${userToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(patchBody),
        });
        return Boolean(patchRes?.ok);
      } catch {
        return false;
      }
    };

    // Update retained MQTT state on sync, and treat 404 on session_close idempotently
    if (route.kind === 'session_sync' && route.sessionId) {
      if (upstreamRes.ok) {
        if (
          trackedSession &&
          syncPayload &&
          typeof syncPayload.currentTime === 'number'
        ) {
          const cur = activeSessionsByDevice.get(trackedSession.castDevice);
          if (cur && cur.sessionId === route.sessionId) {
            const updated = {
              ...cur,
              lastSyncedTime: syncPayload.currentTime,
              lastSyncedAt: Date.now(),
            };
            activeSessionsByDevice.set(trackedSession.castDevice, updated);
            await publishSanitizedAbsState(
              trackedSession.castDevice,
              updated,
              callerCreds,
              identity.role
            );
          }
        }
      } else if (upstreamRes.status === 404) {
        const patched = await tryFallbackProgressPatch();
        if (patched) {
          sendJson(res, 200, { ok: true, syncedViaProgress: true });
          return;
        }
        sendJson(res, 404, {
          code: 'ABS_SESSION_NOT_FOUND',
          error: 'Audiobookshelf playback session is no longer active.',
        });
        return;
      }
    } else if (route.kind === 'session_close' && upstreamRes.status === 404) {
      const progressSaved = await tryFallbackProgressPatch();
      sendJson(res, 200, {
        ok: true,
        alreadyClosed: true,
        progressSaved,
      });
      return;
    }

    const outHeaders = {
      'Cache-Control': route.binary ? 'private, max-age=300' : 'no-store',
    };
    if (upstreamRes.headers && typeof upstreamRes.headers.forEach === 'function') {
      upstreamRes.headers.forEach((value, key) => {
        const lower = String(key).toLowerCase();
        if (ALLOWED_RESPONSE_HEADERS.has(lower)) {
          outHeaders[key] = redactSecret(value, userToken);
        }
      });
    } else if (upstreamRes.headers?.get) {
      const ct = upstreamRes.headers.get('content-type');
      if (ct) outHeaders['Content-Type'] = ct;
    }

    if (route.binary) {
      const buf = Buffer.from(await upstreamRes.arrayBuffer());
      outHeaders['Content-Length'] = String(buf.length);
      res.writeHead(upstreamRes.status, outHeaders);
      res.end(buf);
      return;
    }

    const rawText = await upstreamRes.text();
    const safeText = redactSecret(rawText, userToken);
    if (!outHeaders['Content-Type'] && !outHeaders['content-type']) {
      outHeaders['Content-Type'] = 'application/json; charset=utf-8';
    }
    outHeaders['Content-Length'] = String(Buffer.byteLength(safeText, 'utf8'));
    res.writeHead(upstreamRes.status, outHeaders);
    res.end(safeText);
  }

  return {
    handleRequest,
    invalidateUserCache,
    getActiveSessionsSnapshot() {
      const out = {};
      for (const [k, v] of activeSessionsByDevice.entries()) {
        out[k] = v;
      }
      return out;
    },
  };
}
