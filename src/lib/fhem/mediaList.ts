import type {
  FhemDevice,
  FhemReading,
  ParsedSetCommand,
} from '../../types/fhem';
import { formatMediaDuration } from './multimedia';

export interface MediaListPlaylist {
  id: string;
  name: string;
  trackCount: number | null;
  isProtected: boolean;
  path: string | null;
}

export interface MediaListArtist {
  name: string;
  albumCount: number | null;
  latestAlbum: string | null;
  folderPath: string | null;
  albums: string[];
}

export interface MediaListFolderEntry {
  name: string;
  path: string;
  albumCount: number | null;
  trackCount: number | null;
}

export interface MediaListTrackEntry {
  index: number;
  title: string;
  artist: string | null;
  album: string | null;
  durationSec: number | null;
  durationLabel: string | null;
  file: string;
  coverUrl: string | null;
}

export interface MediaListFeedback {
  severity: 'error' | 'warning' | 'info';
  text: string;
}

export type MediaListArtistPlayMode = 'random' | 'latest' | 'all';

export interface MediaListMeta {
  deviceName: string;
  deviceAlias: string;
  dedicatedPlayer: string | null;
  isDedicatedPlayer: boolean;
  canPlayIndividualTracks: boolean;
  targetPlayerName: string;
  hasStartCommand: boolean;
  currentDir: string;
  parentDir: string | null;
  playlists: MediaListPlaylist[];
  artists: MediaListArtist[];
  folders: MediaListFolderEntry[];
  tracks: MediaListTrackEntry[];
  feedback: MediaListFeedback | null;
}

export interface MediaListCommandSpec {
  device: string;
  command: string;
  value: string;
}

function findReading(
  readings: Record<string, FhemReading>,
  candidates: readonly string[]
): { key: string; reading: FhemReading } | null {
  for (const key of candidates) {
    if (readings[key] !== undefined) {
      return { key, reading: readings[key] };
    }
  }
  const lowerMap = new Map<string, string>();
  for (const key of Object.keys(readings)) {
    lowerMap.set(key.toLowerCase(), key);
  }
  for (const candidate of candidates) {
    const matched = lowerMap.get(candidate.toLowerCase());
    if (matched && readings[matched] !== undefined) {
      return { key: matched, reading: readings[matched] };
    }
  }
  return null;
}

function findCommand(
  sets: Record<string, ParsedSetCommand>,
  candidates: readonly string[]
): ParsedSetCommand | null {
  for (const key of candidates) {
    if (sets[key]) return sets[key];
  }
  const lowerMap = new Map<string, string>();
  for (const key of Object.keys(sets)) {
    lowerMap.set(key.toLowerCase(), key);
  }
  for (const candidate of candidates) {
    const matched = lowerMap.get(candidate.toLowerCase());
    if (matched && sets[matched]) return sets[matched];
  }
  return null;
}

function parseJsonSafe(raw?: string | null): unknown {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (
    !(trimmed.startsWith('[') && trimmed.endsWith(']')) &&
    !(trimmed.startsWith('{') && trimmed.endsWith('}'))
  ) {
    return null;
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

function parseDurationToSec(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return Math.round(raw);
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const hms = trimmed.match(/^(\d+):(\d{2})(?::(\d{2}))?$/);
  if (hms) {
    if (hms[3] !== undefined) {
      return (
        Number(hms[1]) * 3600 + Number(hms[2]) * 60 + Number(hms[3])
      );
    }
    return Number(hms[1]) * 60 + Number(hms[2]);
  }
  const num = Number(trimmed.replace(',', '.'));
  return Number.isFinite(num) && num >= 0 ? Math.round(num) : null;
}

function foldForFuzzy(input: string): string {
  return input
    .toLowerCase()
    .replace(/ä/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/ü/g, 'u')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  let curr = new Array<number>(n + 1).fill(0);
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}

/**
 * Fuzzy search matcher supporting imprecise spelling, transposed letters,
 * missing characters, and German umlauts/diacritics.
 * Returns a relevance score in (0, 100] when matched, or 0 when unmatched.
 */
export function fuzzyMatchScore(query: string, candidate: string): number {
  const q = foldForFuzzy(query);
  const c = foldForFuzzy(candidate);
  if (!q) return 100;
  if (!c) return 0;

  if (c === q) return 100;
  if (c.startsWith(q)) return 92;
  if (c.includes(q)) return 82;

  // Token-wise fuzzy check so multi-word queries like "Pink Floid" match "Pink Floyd"
  const qTokens = q.split(' ').filter(Boolean);
  const cTokens = c.split(' ').filter(Boolean);

  let matchedWeight = 0;
  for (const qt of qTokens) {
    let bestTokenScore = 0;
    for (const ct of cTokens) {
      if (ct === qt) {
        bestTokenScore = Math.max(bestTokenScore, 1);
      } else if (ct.startsWith(qt) || (qt.length >= 3 && ct.includes(qt))) {
        bestTokenScore = Math.max(bestTokenScore, 0.88);
      } else {
        const dist = levenshtein(qt, ct);
        const maxLen = Math.max(qt.length, ct.length);
        const allowedDist = maxLen <= 4 ? 1 : maxLen <= 8 ? 2 : 3;
        if (dist <= allowedDist) {
          bestTokenScore = Math.max(
            bestTokenScore,
            Math.max(0.45, 1 - dist / maxLen)
          );
        }
      }
    }
    if (bestTokenScore === 0) {
      // Fallback: full-string edit distance for merged/split words (e.g. "depechemode")
      const fullDist = levenshtein(q.replace(/\s+/g, ''), c.replace(/\s+/g, ''));
      const maxFull = Math.max(q.length, c.length);
      if (fullDist <= Math.min(3, Math.ceil(maxFull * 0.3))) {
        return Math.round(65 * (1 - fullDist / maxFull));
      }
      return 0;
    }
    matchedWeight += bestTokenScore;
  }

  return Math.round((matchedWeight / qTokens.length) * 76);
}

export function isMediaListDevice(device: FhemDevice): boolean {
  return device.type.trim().toLowerCase() === 'medialist';
}

export function findMediaListDevices(
  devices: Record<string, FhemDevice>
): FhemDevice[] {
  return Object.values(devices)
    .filter(isMediaListDevice)
    .sort((a, b) =>
      a.alias.localeCompare(b.alias, undefined, { sensitivity: 'base' })
    );
}

export function getMediaListDedicatedPlayer(ml: FhemDevice): string | null {
  const fromAttr = (
    ml.attributes.MediaList_PlayerDevice ||
    ml.attributes.playerDevice ||
    ml.attributes.player ||
    ml.attributes.MediaList_Player ||
    ''
  ).trim();
  if (fromAttr) return fromAttr;
  const fromReading = (
    findReading(ml.readings, [
      'MediaList_PlayerDevice',
      'playerDevice',
      'dedicatedPlayer',
      'player',
    ])?.reading.value || ''
  ).trim();
  return fromReading || null;
}

/**
 * Picks the best FHEM `98_MediaList` device for a given multimedia player tile:
 * 1. Explicitly selected MediaList name (if present)
 * 2. Player attribute `mediaListDevice` / `mediaList`
 * 3. MediaList whose `MediaList_PlayerDevice` matches this player
 * 4. First available MediaList device (shared collection playable on any tile!)
 */
export function resolveMediaListForPlayer(
  playerDevice: FhemDevice,
  mediaLists: readonly FhemDevice[],
  preferredName?: string | null
): FhemDevice | null {
  if (mediaLists.length === 0) return null;
  if (preferredName) {
    const exact = mediaLists.find(
      (m) => m.name.toLowerCase() === preferredName.trim().toLowerCase()
    );
    if (exact) return exact;
  }
  const attrTarget = (
    playerDevice.attributes.mediaListDevice ||
    playerDevice.attributes.mediaList ||
    ''
  )
    .trim()
    .toLowerCase();
  if (attrTarget) {
    const attrHit = mediaLists.find(
      (m) => m.name.toLowerCase() === attrTarget
    );
    if (attrHit) return attrHit;
  }
  const playerLower = playerDevice.name.trim().toLowerCase();
  const dedicatedHit = mediaLists.find((m) => {
    const ded = getMediaListDedicatedPlayer(m);
    return ded !== null && ded.toLowerCase() === playerLower;
  });
  return dedicatedHit ?? mediaLists[0];
}

function parseMediaListPlaylists(ml: FhemDevice): MediaListPlaylist[] {
  const results: MediaListPlaylist[] = [];
  const seen = new Set<string>();

  const pushPlaylist = (
    name: string,
    trackCount: number | null,
    isProtected: boolean,
    path: string | null = null,
    id?: string
  ) => {
    const clean = name.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    results.push({
      id: id || clean,
      name: clean,
      trackCount,
      isProtected,
      path,
    });
  };

  const raw = findReading(ml.readings, [
    'playlists_json',
    'savedPlaylists',
    'MediaList_Playlists',
    'playlists',
    'playlistList',
  ])?.reading.value;

  if (raw) {
    const parsed = parseJsonSafe(raw);
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (typeof item === 'string') {
          pushPlaylist(item, null, false);
        } else if (item && typeof item === 'object') {
          const rec = item as Record<string, unknown>;
          const name = String(rec.name ?? rec.title ?? rec.Name ?? '').trim();
          const rawCount =
            rec.trackCount ?? rec.tracks ?? rec.count ?? rec.Tracks ?? rec.Count;
          const trackCount =
            typeof rawCount === 'number' && Number.isFinite(rawCount)
              ? Math.max(0, Math.round(rawCount))
              : typeof rawCount === 'string' && /^\d+$/.test(rawCount.trim())
                ? Number(rawCount.trim())
                : null;
          const rawProt =
            rec.protected ?? rec.isProtected ?? rec.readonly ?? rec.locked;
          const isProtected =
            rawProt === true ||
            rawProt === 1 ||
            ['1', 'true', 'yes', 'protected', 'locked'].includes(
              String(rawProt ?? '').trim().toLowerCase()
            );
          const path =
            typeof rec.path === 'string'
              ? rec.path.trim()
              : typeof rec.file === 'string'
                ? rec.file.trim()
                : null;
          pushPlaylist(
            name,
            trackCount,
            isProtected,
            path,
            typeof rec.id === 'string' ? rec.id : undefined
          );
        }
      }
    } else {
      const lines = raw
        .split(/[\r\n;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      for (const line of lines) {
        const pipeParts = line.split('|').map((s) => s.trim());
        if (pipeParts.length >= 2) {
          const name = pipeParts[0];
          const count = /^\d+$/.test(pipeParts[1]) ? Number(pipeParts[1]) : null;
          const isProtected = pipeParts
            .slice(1)
            .some((p) => /^(protected|1|true|locked)$/i.test(p));
          pushPlaylist(name, count, isProtected);
        } else {
          const m = line.match(/^(.+?)\s*\((\d+)\)\s*(\[protected\])?$/i);
          if (m) {
            pushPlaylist(m[1], Number(m[2]), Boolean(m[3]));
          } else {
            pushPlaylist(line, null, false);
          }
        }
      }
    }
  }

  return results;
}

function computeParentDir(currentDir: string): string | null {
  const clean = currentDir.trim().replace(/\/+$/, '');
  if (!clean || clean === '/' || clean === '.') return null;
  const idx = clean.lastIndexOf('/');
  if (idx <= 0) return '/';
  return clean.slice(0, idx);
}

function joinFolderPath(baseDir: string, name: string): string {
  const cleanName = name.trim().replace(/^\/+/, '');
  const cleanBase = baseDir.trim().replace(/\/+$/, '');
  if (!cleanBase || cleanBase === '/') return `/${cleanName}`;
  return `${cleanBase}/${cleanName}`;
}

function parseMediaListFolder(
  ml: FhemDevice,
  currentDir: string
): { folders: MediaListFolderEntry[]; tracks: MediaListTrackEntry[] } {
  const folders: MediaListFolderEntry[] = [];
  const tracks: MediaListTrackEntry[] = [];
  const seenFolders = new Set<string>();

  const raw = findReading(ml.readings, [
    'FolderContent',
    'folderContent',
    'MediaList_FolderContent',
    'currentdir_playlist',
    'playlist_json',
    'tracks_json',
    'playlist',
  ])?.reading.value;

  if (!raw) return { folders, tracks };

  const parsed = parseJsonSafe(raw);
  if (Array.isArray(parsed)) {
    for (let i = 0; i < parsed.length; i++) {
      const item = parsed[i];
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const itemType = String(rec.Type ?? rec.type ?? '').trim().toLowerCase();
      const title = String(
        rec.Title ?? rec.title ?? rec.Name ?? rec.name ?? ''
      ).trim();
      const file = String(
        rec.File ?? rec.file ?? rec.Path ?? rec.path ?? ''
      ).trim();

      if (title === '..' || title === '.') continue;

      if (itemType === 'dir' || itemType === 'folder' || itemType === 'directory') {
        const name = title || file.split('/').filter(Boolean).pop() || '';
        if (!name) continue;
        const path = file || joinFolderPath(currentDir, name);
        const key = path.toLowerCase();
        if (seenFolders.has(key)) continue;
        seenFolders.add(key);
        const albumCount =
          typeof rec.albums === 'number'
            ? rec.albums
            : typeof rec.albumCount === 'number'
              ? rec.albumCount
              : null;
        const trackCount =
          typeof rec.tracks === 'number'
            ? rec.tracks
            : typeof rec.trackCount === 'number'
              ? rec.trackCount
              : null;
        folders.push({ name, path, albumCount, trackCount });
      } else {
        const trackTitle =
          title || file.split('/').filter(Boolean).pop() || `Track ${i + 1}`;
        const artist = String(rec.Artist ?? rec.artist ?? '').trim() || null;
        const album = String(rec.Album ?? rec.album ?? '').trim() || null;
        const durationSec = parseDurationToSec(
          rec.Time ?? rec.time ?? rec.Duration ?? rec.duration
        );
        const cover = String(rec.Cover ?? rec.cover ?? '').trim();
        const coverUrl =
          cover && (/^https?:\/\//i.test(cover) || cover.startsWith('/'))
            ? cover
            : null;
        tracks.push({
          index: tracks.length,
          title: trackTitle,
          artist,
          album,
          durationSec,
          durationLabel: formatMediaDuration(durationSec),
          file: file || trackTitle,
          coverUrl,
        });
      }
    }
    return { folders, tracks };
  }

  // Fallback delimited format (classic 98_MediaList `:*` or newline)
  const parts = raw
    .split(/(?::\*|[\r\n])+/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const part of parts) {
    if (part === '..' || part === '.') continue;
    if (/\.(mp3|flac|ogg|m4a|wav|aac|opus|wma)$/i.test(part)) {
      const baseName = part.split('/').pop() || part;
      const cleanTitle = baseName.replace(/\.[^.]+$/, '');
      tracks.push({
        index: tracks.length,
        title: cleanTitle,
        artist: null,
        album: null,
        durationSec: null,
        durationLabel: null,
        file: part,
        coverUrl: null,
      });
    } else {
      const name = part.replace(/\/+$/, '').split('/').pop() || part;
      const path = part.startsWith('/') ? part : joinFolderPath(currentDir, name);
      if (!seenFolders.has(path.toLowerCase())) {
        seenFolders.add(path.toLowerCase());
        folders.push({ name, path, albumCount: null, trackCount: null });
      }
    }
  }

  return { folders, tracks };
}

function parseMediaListArtists(
  ml: FhemDevice,
  folders: readonly MediaListFolderEntry[],
  tracks: readonly MediaListTrackEntry[]
): MediaListArtist[] {
  const results: MediaListArtist[] = [];
  const seen = new Set<string>();

  const pushArtist = (
    name: string,
    albumCount: number | null,
    latestAlbum: string | null,
    folderPath: string | null,
    albums: string[] = []
  ) => {
    const clean = name.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    results.push({
      name: clean,
      albumCount,
      latestAlbum,
      folderPath,
      albums,
    });
  };

  const raw = findReading(ml.readings, [
    'artists_json',
    'MediaList_Artists',
    'artists',
    'artistList',
  ])?.reading.value;

  if (raw) {
    const parsed = parseJsonSafe(raw);
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (typeof item === 'string') {
          pushArtist(item, null, null, null);
        } else if (item && typeof item === 'object') {
          const rec = item as Record<string, unknown>;
          const name = String(rec.name ?? rec.artist ?? rec.Artist ?? '').trim();
          const albums = Array.isArray(rec.albums)
            ? rec.albums.map((a) => String(a).trim()).filter(Boolean)
            : [];
          const albumCount =
            typeof rec.albumCount === 'number'
              ? rec.albumCount
              : typeof rec.count === 'number'
                ? rec.count
                : albums.length > 0
                  ? albums.length
                  : null;
          const latestAlbum =
            typeof rec.latestAlbum === 'string' && rec.latestAlbum.trim()
              ? rec.latestAlbum.trim()
              : typeof rec.latest === 'string' && rec.latest.trim()
                ? rec.latest.trim()
                : null;
          const folderPath =
            typeof rec.folder === 'string' && rec.folder.trim()
              ? rec.folder.trim()
              : typeof rec.path === 'string' && rec.path.trim()
                ? rec.path.trim()
                : null;
          pushArtist(name, albumCount, latestAlbum, folderPath, albums);
        }
      }
    } else {
      const parts = raw
        .split(/[\r\n;|]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      for (const part of parts) {
        pushArtist(part, null, null, null);
      }
    }
  }

  // Fallback: derive artist entries from tracks or top-level folders if no dedicated artists reading exists
  if (results.length === 0) {
    const byArtist = new Map<string, Set<string>>();
    for (const track of tracks) {
      if (!track.artist) continue;
      const set = byArtist.get(track.artist) ?? new Set<string>();
      if (track.album) set.add(track.album);
      byArtist.set(track.artist, set);
    }
    for (const [artistName, albums] of byArtist.entries()) {
      const matchingFolder = folders.find(
        (f) => f.name.toLowerCase() === artistName.toLowerCase()
      );
      pushArtist(
        artistName,
        albums.size > 0 ? albums.size : null,
        null,
        matchingFolder?.path ?? null,
        Array.from(albums)
      );
    }
  }

  return results.sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  );
}

function hasStartCommandConfigured(
  ml: FhemDevice,
  targetPlayerName: string
): boolean {
  const genericStart = (
    ml.attributes.MediaList_PlayerStartCommand ||
    ml.attributes.playerStartCommand ||
    ml.attributes.startCommand ||
    findReading(ml.readings, [
      'MediaList_PlayerStartCommand',
      'playerStartCommand',
      'startCommand',
    ])?.reading.value ||
    ''
  ).trim();
  if (genericStart) return true;

  const perPlayer = (
    ml.attributes[`MediaList_PlayerStartCommand_${targetPlayerName}`] ||
    ml.attributes[`startCommand_${targetPlayerName}`] ||
    ''
  ).trim();
  return Boolean(perPlayer);
}

function extractMediaListFeedback(
  ml: FhemDevice,
  hasStartCommand: boolean
): MediaListFeedback | null {
  const errReading = findReading(ml.readings, [
    'lastError',
    'error',
    'MediaList_Error',
    'retStat_error',
  ])?.reading.value.trim();
  if (
    errReading &&
    !['none', 'ok', '0', '-', 'no error'].includes(errReading.toLowerCase())
  ) {
    return { severity: 'error', text: errReading };
  }

  const msgReading = findReading(ml.readings, [
    'feedback',
    'lastMessage',
    'message',
    'MediaList_Message',
    'notice',
    'warning',
  ])?.reading.value.trim();
  if (
    msgReading &&
    !['none', 'ok', '-', ''].includes(msgReading.toLowerCase())
  ) {
    const isWarn =
      /(warn|missing|fehlt|kein|not configured|start command|startbefehl|error|fehler)/i.test(
        msgReading
      );
    return {
      severity: isWarn ? 'warning' : 'info',
      text: msgReading,
    };
  }

  const stateVal = (ml.readings.state?.value || ml.internalsState || '').trim();
  if (
    /(error|fehler|missing|fehlt|start command|startbefehl|not configured)/i.test(
      stateVal
    )
  ) {
    return { severity: 'warning', text: stateVal };
  }

  if (!hasStartCommand) {
    return {
      severity: 'warning',
      text: `MediaList "${ml.alias}": start command (MediaList_PlayerStartCommand) is missing — playback cannot be started until configured in FHEM.`,
    };
  }

  return null;
}

/**
 * Extracts normalized 98_MediaList (2026) collection metadata bound to a specific
 * player tile (`targetPlayerDevice`).
 */
export function getMediaListMeta(
  mediaListDevice: FhemDevice,
  targetPlayerDevice: FhemDevice
): MediaListMeta {
  const dedicatedPlayer = getMediaListDedicatedPlayer(mediaListDevice);
  const isDedicatedPlayer = Boolean(
    dedicatedPlayer &&
      dedicatedPlayer.trim().toLowerCase() ===
        targetPlayerDevice.name.trim().toLowerCase()
  );

  const currentDir =
    (
      findReading(mediaListDevice.readings, [
        'CurrentDir',
        'currentDir',
        'currentdir',
        'MediaList_CurrentDir',
        'folder',
        'path',
      ])?.reading.value ||
      mediaListDevice.internalsDef ||
      '/'
    ).trim() || '/';

  const parentDir = computeParentDir(currentDir);
  const playlists = parseMediaListPlaylists(mediaListDevice);
  const { folders, tracks } = parseMediaListFolder(mediaListDevice, currentDir);
  const artists = parseMediaListArtists(mediaListDevice, folders, tracks);
  const hasStartCommand = hasStartCommandConfigured(
    mediaListDevice,
    targetPlayerDevice.name
  );
  const feedback = extractMediaListFeedback(mediaListDevice, hasStartCommand);

  return {
    deviceName: mediaListDevice.name,
    deviceAlias: mediaListDevice.alias,
    dedicatedPlayer,
    isDedicatedPlayer,
    canPlayIndividualTracks: isDedicatedPlayer,
    targetPlayerName: targetPlayerDevice.name,
    hasStartCommand,
    currentDir,
    parentDir,
    playlists,
    artists,
    folders,
    tracks,
    feedback,
  };
}

/**
 * Builds FHEM `98_MediaList` command payloads that ALWAYS target the specific
 * player device associated with the current multimedia tile.
 */
export function buildMediaListPlayPlaylistCmd(
  ml: FhemDevice,
  playlistName: string,
  targetPlayerName: string
): MediaListCommandSpec {
  const sets = ml.possibleSets;
  const cmd = findCommand(sets, [
    'PlayPlaylist',
    'playPlaylist',
    'Play_Playlist',
    'Playlist_Play',
  ]);
  if (cmd) {
    return {
      device: ml.name,
      command: cmd.name,
      value: `${playlistName} ${targetPlayerName}`,
    };
  }
  const playCmd = findCommand(sets, ['Play', 'play']);
  return {
    device: ml.name,
    command: playCmd?.name ?? 'Play',
    value: `playlist ${playlistName} ${targetPlayerName}`,
  };
}

export function buildMediaListPlayArtistCmd(
  ml: FhemDevice,
  artistName: string,
  mode: MediaListArtistPlayMode,
  targetPlayerName: string
): MediaListCommandSpec {
  const sets = ml.possibleSets;
  const modeCmdCandidates: Record<MediaListArtistPlayMode, string[]> = {
    random: ['PlayArtistRandom', 'playArtistRandom', 'PlayArtist', 'playArtist'],
    latest: ['PlayArtistLatest', 'playArtistLatest', 'PlayArtist', 'playArtist'],
    all: ['PlayArtistAll', 'playArtistAll', 'PlayArtist', 'playArtist'],
  };
  const specific = findCommand(sets, modeCmdCandidates[mode]);
  if (specific) {
    const isModeBakedIn = /random|latest|all/i.test(specific.name);
    return {
      device: ml.name,
      command: specific.name,
      value: isModeBakedIn
        ? `${artistName} ${targetPlayerName}`
        : `${artistName} ${mode} ${targetPlayerName}`,
    };
  }
  const playCmd = findCommand(sets, ['Play', 'play']);
  return {
    device: ml.name,
    command: playCmd?.name ?? 'Play',
    value: `artist ${mode} ${artistName} ${targetPlayerName}`,
  };
}

export function buildMediaListBrowseDirCmd(
  ml: FhemDevice,
  dirPath: string
): MediaListCommandSpec {
  const sets = ml.possibleSets;
  const cmd = findCommand(sets, [
    'CurrentDir',
    'RequestedDirectory',
    'path',
    'cd',
    'openFolder',
  ]);
  return {
    device: ml.name,
    command: cmd?.name ?? 'CurrentDir',
    value: dirPath,
  };
}

export function buildMediaListPlayFolderCmd(
  ml: FhemDevice,
  folderPath: string,
  targetPlayerName: string
): MediaListCommandSpec {
  const sets = ml.possibleSets;
  const cmd = findCommand(sets, ['PlayFolder', 'playFolder', 'Play_Folder']);
  if (cmd) {
    return {
      device: ml.name,
      command: cmd.name,
      value: `${folderPath} ${targetPlayerName}`,
    };
  }
  const playCmd = findCommand(sets, ['Play', 'play']);
  return {
    device: ml.name,
    command: playCmd?.name ?? 'Play',
    value: `currentdir ${targetPlayerName}`,
  };
}

/**
 * Plays a single track — callers MUST enforce `meta.canPlayIndividualTracks`
 * (only permitted when the tile is the MediaList's dedicated player).
 */
export function buildMediaListPlayTrackCmd(
  ml: FhemDevice,
  track: MediaListTrackEntry
): MediaListCommandSpec {
  const sets = ml.possibleSets;
  const cmd = findCommand(sets, ['PlayTrack', 'playTrack', 'PlayFile', 'playFile']);
  if (cmd) {
    return {
      device: ml.name,
      command: cmd.name,
      value: track.file || String(track.index),
    };
  }
  const playCmd = findCommand(sets, ['Play', 'play']);
  return {
    device: ml.name,
    command: playCmd?.name ?? 'Play',
    value: `track ${track.index}`,
  };
}
