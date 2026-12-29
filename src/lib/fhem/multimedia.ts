import type {
  FhemDevice,
  FhemReading,
  ParsedSetCommand,
} from '../../types/fhem';

export type MultimediaPlaybackState =
  | 'playing'
  | 'paused'
  | 'buffering'
  | 'stopped'
  | 'idle'
  | 'off'
  | 'offline';

export type MultimediaDeviceKind =
  | 'speaker'
  | 'cast'
  | 'tv'
  | 'avr'
  | 'generic';

export interface MultimediaFavoriteOption {
  value: string;
  label: string;
  tooltip?: string;
}

export type MultimediaSelectorKind =
  | 'source'
  | 'station'
  | 'favorite'
  | 'scene'
  | 'app';

export interface MultimediaSelectOption {
  value: string;
  label: string;
  tooltip?: string;
}

export interface MultimediaSelector {
  kind: MultimediaSelectorKind;
  label: string;
  command: string;
  options: MultimediaSelectOption[];
  currentValue: string | null;
  allowManualEntry: boolean;
  placeholder: string;
}

export type SpotifySearchType = 'track' | 'album' | 'artist' | 'playlist';

export interface SpotifyPlaylist {
  id: string;
  name: string;
  uri: string;
  trackCount: number | null;
  owner: string | null;
}

export interface SpotifyDeviceOption {
  id: string;
  name: string;
  type: string | null;
  isActive: boolean;
}

export interface SpotifySearchItem {
  id: string;
  type: SpotifySearchType;
  title: string;
  subtitle: string | null;
  uri: string;
  coverUrl: string | null;
}

export interface MultimediaSpotifyMeta {
  isSpotifyDevice: boolean;
  errorMessage: string | null;
  playlists: SpotifyPlaylist[];
  devices: SpotifyDeviceOption[];
  activeDeviceName: string | null;
  activeDeviceId: string | null;
  searchResults: SpotifySearchItem[];
  playlistCommand: string | null;
  playUriCommand: string | null;
  transferCommand: string | null;
  searchCommand: string | null;
  searchTypeCommands: Partial<Record<SpotifySearchType, string>>;
  refreshPlaylistsCommand: string | null;
  canSearch: boolean;
  canTransfer: boolean;
  canSelectPlaylist: boolean;
}

export interface MultimediaMeta {
  playbackState: MultimediaPlaybackState;
  stateLabel: string;
  deviceKind: MultimediaDeviceKind;
  isBoseSoundTouch: boolean;
  isGoogleCast: boolean;
  isOnline: boolean;
  isPlaying: boolean;
  isActive: boolean;
  modelName: string | null;
  appName: string | null;
  station: string | null;
  title: string | null;
  artist: string | null;
  album: string | null;
  coverArtUrl: string | null;
  statusText: string | null;
  positionSec: number | null;
  durationSec: number | null;
  progressPercent: number | null;
  volumeCommand: string | null;
  volumeMin: number;
  volumeMax: number;
  volumeStep: number;
  volumeRaw: number | null;
  volumePercent: number | null;
  volUpCommand: string | null;
  volDownCommand: string | null;
  muteCommand: string | null;
  muteOnValue: string;
  muteOffValue: string;
  isMuted: boolean;
  powerOnCommand: string | null;
  powerOffCommand: string | null;
  isPowerOn: boolean | null;
  playCommand: string | null;
  pauseCommand: string | null;
  stopCommand: string | null;
  prevCommand: string | null;
  nextCommand: string | null;
  rewindCommand: string | null;
  skipCommand: string | null;
  seekCommand: string | null;
  startSpotifyCommand: string | null;
  quitAppCommand: string | null;
  favoriteCommand: string | null;
  favorites: MultimediaFavoriteOption[];
  currentFavorite: string | null;
  inputCommand: string | null;
  inputs: string[];
  currentInput: string | null;
  selectors: MultimediaSelector[];
  speakCommand: string | null;
  spotify: MultimediaSpotifyMeta | null;
}

export const MULTIMEDIA_FHEM_TYPES = new Set([
  'sonosplayer',
  'sonos',
  'chromecast',
  'googlecast',
  'pychromecast',
  'denon_avr',
  'denon_avr_zone',
  'onkyo_avr',
  'onkyo_avr_zone',
  'yamaha_avr',
  'yamaha_np',
  'yamaha_mc',
  'pioneeravr',
  'pioneeravrzone',
  'marantz',
  'kodi',
  'xbmc',
  'mpd',
  'mopidy',
  'sb_player',
  'sb_server',
  'lms',
  'squeezebox',
  'enigma2',
  'vuplus',
  'vdr',
  'dreambox',
  'echodevice',
  'alexa',
  'spotify',
  'itunes',
  'dlna',
  'dlna_renderer',
  'upnp',
  'snapcast',
  'volumio',
  'plex',
  'jellyfin',
  'airplay',
  'musiccast',
  'heos',
  'heosplayer',
  'heosgroup',
  'heosmaster',
  'bosest',
  'bose',
  'soundtouch',
  'teufel',
  'lgtv',
  'lgtv_webos',
  'lgtv_ip12',
  'lgtv_rs232',
  'webostv',
  'samsungav',
  'samsungtv',
  'sttv',
  'panasonic',
  'panasonic_tv',
  'viera',
  'sony_bravia',
  'bravia',
  'braviatv',
  'philipstv',
  'appletv',
  'harmony',
]);

export const MULTIMEDIA_INTERNAL_TYPES = new Set([
  'googlecast',
  'chromecast',
  'pychromecast',
  'spotify',
  'sonos',
  'kodi',
  'lgtv',
  'webostv',
  'samsungtv',
  'bravia',
  'heos',
  'musiccast',
  'denon',
  'yamaha',
  'onkyo',
  'pioneer',
  'dlna',
  'volumio',
  'airplay',
  'snapcast',
  'plex',
  'alexa',
  'bosest',
  'soundtouch',
  'harmony',
  'mpd',
  'squeezebox',
]);

export const MULTIMEDIA_GENERIC_TYPES = new Set([
  'audio_video_receiver',
  'speaker',
  'streaming_box',
  'streaming_stick',
  'streaming_soundbar',
  'soundbar',
  'tv',
  'settop',
  'media',
  'multimedia',
  'mediaplayer',
  'media_player',
  'avr',
  'radio',
]);

const MULTIMEDIA_NON_MEDIA_GENERIC_TYPES = new Set([
  'blind',
  'shutter',
  'lamp',
  'light',
  'switch',
  'outlet',
  'lock',
  'smartlock',
  'thermostat',
  'weather',
  'sensor',
  'contact',
  'router',
  'network',
]);

/**
 * Playback-specific reading keys that reliably identify a multimedia player
 * even when its FHEM TYPE is generic (e.g. MQTT2_DEVICE, HTTPMOD, dummy).
 */
export const MULTIMEDIA_PLAYBACK_READINGS = [
  'transportState',
  'currentTitle',
  'mediaPlayerState',
  'playStatus',
  'playbackState',
  'playback_state',
  'playerState',
  'currentTrack',
  'currentArtist',
  'currentAlbum',
  'currentStation',
  'stationName',
  'mediaTitle',
  'track_name',
  'nowPlaying',
  'is_playing',
];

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

function parseNumeric(value?: string | null): number | null {
  if (!value) return null;
  const cleaned = value.trim().replace(',', '.');
  const match = cleaned.match(/-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const num = Number(match[0]);
  return Number.isFinite(num) ? num : null;
}

function cleanMediaString(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (
    !trimmed ||
    [
      'none',
      'unknown',
      'n/a',
      'na',
      'null',
      'undefined',
      '-',
      '—',
      'invalid',
      'invalid_source',
      'invalid_play_status',
      'empty',
    ].includes(trimmed.toLowerCase())
  ) {
    return null;
  }
  return trimmed;
}

export function extractSafeCoverArtUrl(
  readings: Record<string, FhemReading>
): string | null {
  const artStatus = (
    findReading(readings, ['artStatus', 'art_status', 'coverStatus'])?.reading
      .value || ''
  )
    .trim()
    .toLowerCase();
  if (
    artStatus === 'invalid' ||
    artStatus === 'image_not_present' ||
    artStatus === 'none'
  ) {
    return null;
  }

  const candidate = findReading(readings, [
    'art',
    'cover',
    'coverUrl',
    'cover_url',
    'albumArt',
    'albumArtUrl',
    'albumArtURI',
    'currentAlbumArtURL',
    'mediaImageUrl',
    'imageUrl',
    'artwork',
    'artworkUrl',
    'thumbnail',
    'iconUrl',
    'track_image',
    'track_album_image',
    'stationLogo',
    'logoUrl',
  ])?.reading.value.trim();

  if (!candidate) return null;
  const lower = candidate.toLowerCase();
  if (
    lower === 'none' ||
    lower === 'n/a' ||
    lower === 'invalid' ||
    lower === 'unknown' ||
    lower === '-'
  ) {
    return null;
  }
  if (
    /^https?:\/\/[^\s"'<>]+$/i.test(candidate) ||
    /^\/[^\s"'<>]+$/.test(candidate)
  ) {
    return candidate;
  }
  return null;
}

export function formatMediaDuration(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) {
    return null;
  }
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${pad(mins)}:${pad(secs)}`;
  }
  return `${mins}:${pad(secs)}`;
}

/**
 * Classifies whether an FHEM device should render as a Multimedia widget.
 * Matches dedicated FHEM audio/video modules (Sonos, Denon/Yamaha/Onkyo/Pioneer,
 * Kodi, LMS/Squeezebox, MPD, HEOS, MusicCast, Chromecast, Plex, Echo, Spotify,
 * LG/Samsung/Sony/Panasonic/Enigma2 TVs, Harmony, Bose SoundTouch) as well as
 * any device exposing playback-related readings (`transportState`, `currentTitle`, etc.).
 */
export function isMultimediaDevice(
  possibleSets: Record<string, ParsedSetCommand>,
  readings: Record<string, FhemReading>,
  attributes: Record<string, string>,
  fhemType: string,
  internalsType = ''
): boolean {
  const normalizedType = fhemType.trim().toLowerCase();
  // 98_MediaList helper devices power the collection browser inside player tiles, not standalone player cards
  if (normalizedType === 'medialist') {
    return false;
  }

  const genericType = (attributes.genericDeviceType || '').trim().toLowerCase();
  if (MULTIMEDIA_NON_MEDIA_GENERIC_TYPES.has(genericType)) {
    return false;
  }

  if (MULTIMEDIA_FHEM_TYPES.has(normalizedType)) {
    return true;
  }

  const normalizedInternalType = internalsType.trim().toLowerCase();
  if (
    normalizedInternalType &&
    MULTIMEDIA_INTERNAL_TYPES.has(normalizedInternalType)
  ) {
    return true;
  }

  if (MULTIMEDIA_GENERIC_TYPES.has(genericType)) {
    return true;
  }

  // Any device providing explicit playback-related readings (e.g. transportState, currentTitle, playStatus)
  if (findReading(readings, MULTIMEDIA_PLAYBACK_READINGS) !== null) {
    return true;
  }

  // Harmony-like activity devices
  if (
    findReading(readings, ['currentActivity']) !== null &&
    findCommand(possibleSets, ['activity']) !== null
  ) {
    return true;
  }

  const hasPlay = Boolean(
    findCommand(possibleSets, [
      'play',
      'Play',
      'playpause',
      'play_pause',
      'startSpotify',
      'playFavorite',
      'playFavourite',
      'loadRadio',
      'loadFavourite',
      'startFavourite',
      'playPlaylistByName',
      'playPlaylist',
    ])
  );
  const hasTransportSecondary = Boolean(
    findCommand(possibleSets, [
      'pause',
      'Pause',
      'stop',
      'Stop',
      'next',
      'Next',
      'prev',
      'Prev',
      'previous',
      'Previous',
      'rewind',
      'skip',
      'seek',
      'quitApp',
    ])
  );
  const hasVolume = Boolean(
    findCommand(possibleSets, [
      'volume',
      'Volume',
      'vol',
      'volUp',
      'volDown',
      'volumeUp',
      'volumeDown',
    ])
  );
  const hasMute = Boolean(
    findCommand(possibleSets, ['mute', 'Mute', 'muteT'])
  );
  const hasInput = Boolean(
    findCommand(possibleSets, ['input', 'source', 'Input', 'Source', 'channel'])
  );

  if (hasPlay && (hasTransportSecondary || hasVolume)) {
    return true;
  }
  if (hasVolume && (hasMute || hasInput)) {
    return true;
  }

  return false;
}

function cleanEnumOptions(cmd: ParsedSetCommand | null, max = 32): string[] {
  if (!cmd?.options) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of cmd.options) {
    const clean = raw.trim();
    const lower = clean.toLowerCase();
    if (!clean || lower === 'noarg' || clean === '?' || seen.has(lower)) {
      continue;
    }
    seen.add(lower);
    out.push(clean);
    if (out.length >= max) break;
  }
  return out;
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

function extractSpotifyPlaylists(
  readings: Record<string, FhemReading>,
  playlistCmd: ParsedSetCommand | null
): SpotifyPlaylist[] {
  const results: SpotifyPlaylist[] = [];
  const seen = new Set<string>();

  const pushPlaylist = (
    name: string,
    uri?: string | null,
    trackCount?: number | null,
    owner?: string | null,
    id?: string | null
  ) => {
    const cleanName = name.trim();
    if (!cleanName) return;
    const key = (uri || cleanName).toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    results.push({
      id: id?.trim() || uri?.trim() || cleanName,
      name: cleanName,
      uri: uri?.trim() || cleanName,
      trackCount:
        trackCount !== undefined && trackCount !== null && Number.isFinite(trackCount)
          ? Math.max(0, Math.round(trackCount))
          : null,
      owner: owner?.trim() || null,
    });
  };

  // 1. JSON or delimited reading (playlists_json, playlists, user_playlists, playlistList)
  const rawList = findReading(readings, [
    'playlists_json',
    'user_playlists',
    'playlists',
    'playlistList',
    'spotify_playlists',
  ])?.reading.value;

  if (rawList) {
    const parsed = parseJsonSafe(rawList);
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (typeof item === 'string') {
          pushPlaylist(item);
        } else if (item && typeof item === 'object') {
          const rec = item as Record<string, unknown>;
          const name = String(rec.name ?? rec.title ?? rec.label ?? '').trim();
          const uri =
            typeof rec.uri === 'string'
              ? rec.uri
              : typeof rec.id === 'string'
                ? rec.id
                : name;
          const tracksObj =
            rec.tracks && typeof rec.tracks === 'object'
              ? (rec.tracks as Record<string, unknown>)
              : null;
          const count =
            typeof rec.trackCount === 'number'
              ? rec.trackCount
              : typeof rec.tracks === 'number'
                ? rec.tracks
                : typeof tracksObj?.total === 'number'
                  ? tracksObj.total
                  : typeof rec.count === 'number'
                    ? rec.count
                    : null;
          const ownerObj =
            rec.owner && typeof rec.owner === 'object'
              ? (rec.owner as Record<string, unknown>)
              : null;
          const owner =
            typeof rec.owner === 'string'
              ? rec.owner
              : typeof ownerObj?.display_name === 'string'
                ? ownerObj.display_name
                : null;
          pushPlaylist(
            name,
            uri,
            count,
            owner,
            typeof rec.id === 'string' ? rec.id : null
          );
        }
      }
    } else if (parsed && typeof parsed === 'object') {
      for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof val === 'string') {
          pushPlaylist(val, key);
        }
      }
    } else {
      const parts = rawList
        .split(/[\r\n;|]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      for (const part of parts) {
        const m = part.match(/^(.+?)\s*\((\d+)\)\s*$/);
        if (m) {
          pushPlaylist(m[1], m[1], Number(m[2]));
        } else {
          pushPlaylist(part);
        }
      }
    }
  }

  // 2. Indexed readings (playlist_0_name / playlist_0_uri / playlist_0_tracks)
  const idxSet = new Set<string>();
  for (const key of Object.keys(readings)) {
    const m = key.match(/^playlist_(\d+)_name$/i);
    if (m) idxSet.add(m[1]);
  }
  for (const idx of Array.from(idxSet).sort((a, b) => Number(a) - Number(b))) {
    const name = readings[`playlist_${idx}_name`]?.value || '';
    const uri =
      readings[`playlist_${idx}_uri`]?.value ||
      readings[`playlist_${idx}_id`]?.value ||
      name;
    const count = parseNumeric(
      readings[`playlist_${idx}_tracks`]?.value ||
        readings[`playlist_${idx}_count`]?.value
    );
    const owner = readings[`playlist_${idx}_owner`]?.value || null;
    pushPlaylist(name, uri, count, owner, `playlist_${idx}`);
  }

  // 3. Fallback enum options on playPlaylist / playPlaylistByName
  if (results.length === 0 && playlistCmd) {
    for (const opt of cleanEnumOptions(playlistCmd, 40)) {
      pushPlaylist(opt, opt);
    }
  }

  return results;
}

function extractSpotifyDevices(
  readings: Record<string, FhemReading>,
  transferCmd: ParsedSetCommand | null,
  activeDeviceId: string | null,
  activeDeviceName: string | null
): SpotifyDeviceOption[] {
  const results: SpotifyDeviceOption[] = [];
  const seen = new Set<string>();

  const pushDevice = (
    name: string,
    id?: string | null,
    type?: string | null,
    isActive?: boolean
  ) => {
    const cleanName = name.trim();
    if (!cleanName) return;
    const cleanId = id?.trim() || cleanName;
    const key = cleanId.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    const active =
      isActive !== undefined
        ? isActive
        : (activeDeviceId !== null &&
            cleanId.toLowerCase() === activeDeviceId.toLowerCase()) ||
          (activeDeviceName !== null &&
            cleanName.toLowerCase() === activeDeviceName.toLowerCase());
    results.push({
      id: cleanId,
      name: cleanName,
      type: type?.trim() || null,
      isActive: active,
    });
  };

  const rawDevices = findReading(readings, [
    'devices_json',
    'availableDevices',
    'deviceList',
    'devices',
    'spotify_devices',
  ])?.reading.value;

  if (rawDevices) {
    const parsed = parseJsonSafe(rawDevices);
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (typeof item === 'string') {
          pushDevice(item);
        } else if (item && typeof item === 'object') {
          const rec = item as Record<string, unknown>;
          const name = String(rec.name ?? rec.device_name ?? '').trim();
          const id =
            typeof rec.id === 'string'
              ? rec.id
              : typeof rec.device_id === 'string'
                ? rec.device_id
                : name;
          const type = typeof rec.type === 'string' ? rec.type : null;
          const active =
            typeof rec.is_active === 'boolean'
              ? rec.is_active
              : typeof rec.active === 'boolean'
                ? rec.active
                : undefined;
          pushDevice(name, id, type, active);
        }
      }
    } else {
      const parts = rawDevices
        .split(/[\r\n,;|]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      for (const part of parts) {
        pushDevice(part);
      }
    }
  }

  // Indexed readings: device_0_name, device_0_id, device_0_is_active, device_0_type
  const idxSet = new Set<string>();
  for (const key of Object.keys(readings)) {
    const m = key.match(/^device_(\d+)_name$/i);
    if (m) idxSet.add(m[1]);
  }
  for (const idx of Array.from(idxSet).sort((a, b) => Number(a) - Number(b))) {
    const name = readings[`device_${idx}_name`]?.value || '';
    const id = readings[`device_${idx}_id`]?.value || name;
    const type = readings[`device_${idx}_type`]?.value || null;
    const activeVal = (
      readings[`device_${idx}_is_active`]?.value ||
      readings[`device_${idx}_active`]?.value ||
      ''
    )
      .trim()
      .toLowerCase();
    const active = activeVal
      ? ['1', 'true', 'yes', 'on'].includes(activeVal)
      : undefined;
    pushDevice(name, id, type, active);
  }

  // Fallback enum options on transferPlayback / device command
  if (results.length === 0 && transferCmd) {
    for (const opt of cleanEnumOptions(transferCmd, 24)) {
      pushDevice(opt, opt);
    }
  }

  return results;
}

function extractSpotifySearchResults(
  readings: Record<string, FhemReading>
): SpotifySearchItem[] {
  const results: SpotifySearchItem[] = [];
  const raw = findReading(readings, [
    'searchResults',
    'search_results',
    'search_json',
    'lastSearchResult',
    'search_result',
  ])?.reading.value;

  const normalizeType = (rawType?: unknown): SpotifySearchType => {
    const lower = String(rawType ?? '').trim().toLowerCase();
    if (lower === 'album' || lower === 'albums') return 'album';
    if (lower === 'artist' || lower === 'artists') return 'artist';
    if (lower === 'playlist' || lower === 'playlists') return 'playlist';
    return 'track';
  };

  if (raw) {
    const parsed = parseJsonSafe(raw);
    if (Array.isArray(parsed)) {
      for (let i = 0; i < parsed.length && results.length < 30; i++) {
        const item = parsed[i];
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const title = String(rec.title ?? rec.name ?? '').trim();
        if (!title) continue;
        const uri = String(rec.uri ?? rec.id ?? title).trim();
        const subtitleParts = [
          typeof rec.artist === 'string' ? rec.artist.trim() : '',
          typeof rec.album === 'string' ? rec.album.trim() : '',
          typeof rec.subtitle === 'string' ? rec.subtitle.trim() : '',
        ].filter(Boolean);
        const cover =
          typeof rec.coverUrl === 'string'
            ? rec.coverUrl
            : typeof rec.image === 'string'
              ? rec.image
              : typeof rec.art === 'string'
                ? rec.art
                : null;
        results.push({
          id: String(rec.id ?? uri ?? `sr-${i}`),
          type: normalizeType(rec.type),
          title,
          subtitle: subtitleParts.join(' · ') || null,
          uri,
          coverUrl: cover && /^https?:\/\//i.test(cover) ? cover : null,
        });
      }
    }
  }

  return results;
}

function extractSpotifyMeta(
  device: FhemDevice
): MultimediaSpotifyMeta | null {
  const r = device.readings;
  const sets = device.possibleSets;

  const typeLower = device.type.trim().toLowerCase();
  const internalLower = (device.internalsType || '').trim().toLowerCase();
  const isSpotifyDevice =
    typeLower === 'spotify' || internalLower === 'spotify';

  const playlistCmd = findCommand(sets, [
    'playPlaylistByName',
    'playPlaylist',
    'playlist',
    'startPlaylist',
  ]);
  const playUriCmd = findCommand(sets, [
    'playContextByURI',
    'playURI',
    'playUri',
    'play_uri',
    'playTrackByURI',
    'play',
  ]);
  const transferCmd = findCommand(sets, [
    'transferPlayback',
    'transfer_playback',
    'setPlaybackDevice',
    'playbackDevice',
    'selectDevice',
    'device',
  ]);
  const searchCmd = findCommand(sets, ['search', 'spotifySearch', 'playSearch']);
  const searchTrackCmd = findCommand(sets, ['searchTrack', 'playTrack']);
  const searchAlbumCmd = findCommand(sets, ['searchAlbum', 'playAlbum']);
  const searchArtistCmd = findCommand(sets, ['searchArtist', 'playArtist']);
  const searchPlaylistCmd = findCommand(sets, [
    'searchPlaylist',
    'playPlaylistByName',
    'playPlaylist',
  ]);
  const refreshPlaylistsCmd = findCommand(sets, [
    'updatePlaylists',
    'getPlaylists',
    'refreshPlaylists',
    'update',
  ]);

  const activeDeviceName = cleanMediaString(
    findReading(r, [
      'device_active_name',
      'activeDeviceName',
      'activeDevice',
      'playback_device',
      'playbackDevice',
      'device_name',
    ])?.reading.value
  );
  const activeDeviceId = cleanMediaString(
    findReading(r, [
      'device_active_id',
      'activeDeviceId',
      'playback_device_id',
    ])?.reading.value
  );

  // Error message detection (e.g. "Player command failed: No active device found", expired token, API 403/404)
  let errorMessage = cleanMediaString(
    findReading(r, [
      'spotify_error',
      'lastError',
      'last_error',
      'errorMessage',
      'error',
      'status_error',
    ])?.reading.value
  );
  if (
    errorMessage &&
    ['ok', '0', 'no error', 'no_error', 'error_none'].includes(
      errorMessage.toLowerCase()
    )
  ) {
    errorMessage = null;
  }
  const stateVal = (r.state?.value || device.internalsState || '').trim();
  if (
    !errorMessage &&
    isSpotifyDevice &&
    /(error|failed|expired|no active device|unauthorized|forbidden|401|403|404)/i.test(
      stateVal
    )
  ) {
    errorMessage = stateVal;
  }

  const playlists = extractSpotifyPlaylists(r, playlistCmd);
  const devices = extractSpotifyDevices(
    r,
    transferCmd,
    activeDeviceId,
    activeDeviceName
  );
  const searchResults = extractSpotifySearchResults(r);

  const searchTypeCommands: Partial<Record<SpotifySearchType, string>> = {};
  if (searchTrackCmd) searchTypeCommands.track = searchTrackCmd.name;
  if (searchAlbumCmd) searchTypeCommands.album = searchAlbumCmd.name;
  if (searchArtistCmd) searchTypeCommands.artist = searchArtistCmd.name;
  if (searchPlaylistCmd) searchTypeCommands.playlist = searchPlaylistCmd.name;

  const hasSpotifySignals =
    isSpotifyDevice ||
    Boolean(playlistCmd) ||
    Boolean(transferCmd) ||
    Boolean(searchCmd) ||
    playlists.length > 0 ||
    devices.length > 0 ||
    searchResults.length > 0 ||
    Boolean(errorMessage && isSpotifyDevice);

  if (!hasSpotifySignals) {
    return null;
  }

  const canSearch = Boolean(
    searchCmd ||
      searchTrackCmd ||
      searchAlbumCmd ||
      searchArtistCmd ||
      searchPlaylistCmd ||
      isSpotifyDevice
  );
  const canTransfer = Boolean(transferCmd || devices.length > 0);
  const canSelectPlaylist = Boolean(
    playlistCmd || playUriCmd || playlists.length > 0
  );

  return {
    isSpotifyDevice,
    errorMessage,
    playlists,
    devices,
    activeDeviceName,
    activeDeviceId,
    searchResults,
    playlistCommand: playlistCmd?.name ?? null,
    playUriCommand: playUriCmd?.name ?? null,
    transferCommand: transferCmd?.name ?? null,
    searchCommand: searchCmd?.name ?? null,
    searchTypeCommands,
    refreshPlaylistsCommand: refreshPlaylistsCmd?.name ?? null,
    canSearch,
    canTransfer,
    canSelectPlaylist,
  };
}

/**
 * Extracts normalized playback state, cover art, station/track metadata,
 * volume/mute controls, transport commands, 5-category selectors (with manual
 * entry fallback), Bose SoundTouch standby/playStatus semantics, and Spotify
 * playlist/search/transfer/error metadata.
 */
export function getMultimediaMeta(device: FhemDevice): MultimediaMeta {
  const r = device.readings;
  const sets = device.possibleSets;
  const attrs = device.attributes;

  const typeLower = device.type.trim().toLowerCase();
  const internalLower = (device.internalsType || '').trim().toLowerCase();
  const isBoseSoundTouch =
    typeLower === 'bosest' ||
    typeLower === 'bose' ||
    typeLower === 'soundtouch' ||
    internalLower === 'bosest' ||
    internalLower === 'soundtouch';
  const defLower = (device.internalsDef || '').trim().toLowerCase();
  const isGoogleCast =
    typeLower === 'googlecast' ||
    internalLower === 'googlecast' ||
    (typeLower === 'fhempy' &&
      (internalLower === 'googlecast' ||
        /^googlecast(?:\s|$)/.test(defLower)));

  const connectionVal = (
    findReading(r, ['connection', 'Activity', 'availability', 'LWT', 'presence'])
      ?.reading.value || ''
  )
    .trim()
    .toLowerCase();
  const reachableVal = (
    findReading(r, ['reachable', 'connected'])?.reading.value || ''
  )
    .trim()
    .toLowerCase();
  const rawState = (r.state?.value || device.internalsState || '').trim();
  const stateLower = rawState.toLowerCase();

  const isOffline =
    ['disconnected', 'offline', 'dead', 'absent', 'disappeared'].includes(
      connectionVal
    ) ||
    ['0', 'false', 'no'].includes(reachableVal) ||
    [
      'offline',
      'disconnected',
      'dead',
      'absent',
      'disappeared',
      'unreachable',
    ].includes(stateLower);
  const isOnline = !isOffline;

  // Standby detection (critical for Bose SoundTouch: standby mode = Off!)
  const sourceValLower = (
    findReading(r, ['source', 'Source', 'currentSource'])?.reading.value || ''
  )
    .trim()
    .toLowerCase();
  const standbyReadingLower = (
    findReading(r, ['standby', 'isStandby'])?.reading.value || ''
  )
    .trim()
    .toLowerCase();
  const powerReadingLower = (
    findReading(r, ['power', 'Power'])?.reading.value || ''
  )
    .trim()
    .toLowerCase();

  const isStandby =
    stateLower === 'standby' ||
    stateLower === 'off' ||
    stateLower === 'power off' ||
    powerReadingLower === 'standby' ||
    powerReadingLower === 'off' ||
    powerReadingLower === '0' ||
    powerReadingLower === 'false' ||
    ['1', 'true', 'yes', 'on', 'standby'].includes(standbyReadingLower) ||
    sourceValLower === 'standby';

  const rawPlayerState = (
    findReading(r, [
      'mediaPlayerState',
      'transportState',
      'playStatus',
      'playbackState',
      'playback_state',
      'playerState',
    ])?.reading.value || ''
  )
    .trim()
    .toLowerCase();

  const isPlayingFlagRaw = (
    findReading(r, ['is_playing', 'isPlaying'])?.reading.value || ''
  )
    .trim()
    .toLowerCase();

  let playbackState: MultimediaPlaybackState;
  if (!isOnline) {
    playbackState = 'offline';
  } else if (isStandby) {
    // Bose SoundTouch and AVRs in standby are strictly treated as Off
    playbackState = 'off';
  } else if (
    rawPlayerState === 'playing' ||
    rawPlayerState === 'play' ||
    rawPlayerState === 'play_state' ||
    isPlayingFlagRaw === 'true' ||
    isPlayingFlagRaw === '1' ||
    isPlayingFlagRaw === 'yes'
  ) {
    playbackState = 'playing';
  } else if (
    rawPlayerState === 'paused' ||
    rawPlayerState === 'paused_playback' ||
    rawPlayerState === 'pause' ||
    rawPlayerState === 'pause_state'
  ) {
    playbackState = 'paused';
  } else if (
    rawPlayerState === 'buffering' ||
    rawPlayerState === 'buffering_state' ||
    rawPlayerState === 'transitioning' ||
    rawPlayerState === 'loading'
  ) {
    playbackState = 'buffering';
  } else if (
    rawPlayerState === 'stopped' ||
    rawPlayerState === 'stop' ||
    rawPlayerState === 'stop_state'
  ) {
    playbackState = 'stopped';
  } else if (rawPlayerState === 'off' || rawPlayerState === 'standby') {
    playbackState = 'off';
  } else if (stateLower === 'playing' || stateLower === 'play') {
    playbackState = 'playing';
  } else if (stateLower === 'paused' || stateLower === 'pause') {
    playbackState = 'paused';
  } else if (stateLower === 'buffering') {
    playbackState = 'buffering';
  } else if (stateLower === 'stopped' || stateLower === 'stop') {
    playbackState = 'stopped';
  } else if (isPlayingFlagRaw === 'false' || isPlayingFlagRaw === '0') {
    playbackState = 'paused';
  } else {
    playbackState = 'idle';
  }

  const isPlaying =
    playbackState === 'playing' || playbackState === 'buffering';
  const isActive = isPlaying || playbackState === 'paused';

  const stateLabel =
    playbackState === 'playing'
      ? 'Playing'
      : playbackState === 'paused'
        ? 'Paused'
        : playbackState === 'buffering'
          ? 'Buffering'
          : playbackState === 'stopped'
            ? 'Stopped'
            : playbackState === 'off'
              ? 'Off'
              : playbackState === 'offline'
                ? 'Offline'
                : 'Idle';

  const modelName = cleanMediaString(
    findReading(r, ['model_name', 'modelName', 'deviceModel', 'type'])?.reading
      .value ||
      device.internalsModel ||
      attrs.model
  );
  const castType = (
    findReading(r, ['cast_type', 'castType'])?.reading.value || ''
  )
    .trim()
    .toLowerCase();
  const kindHaystack = [
    device.genericDeviceType,
    device.type,
    device.internalsType,
    castType,
    modelName,
    device.alias,
    device.name,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  let deviceKind: MultimediaDeviceKind = 'generic';
  if (
    /(lgtv|webostv|samsungav|samsungtv|bravia|philipstv|panasonic|viera|sttv|settop|enigma2|vuplus|dreambox|appletv|harmony|fernseher|\btv\b|video)/.test(
      kindHaystack
    )
  ) {
    deviceKind = 'tv';
  } else if (
    /(audio_video_receiver|\bavr\b|denon|yamaha|onkyo|marantz|pioneer|receiver|musiccast)/.test(
      kindHaystack
    )
  ) {
    deviceKind = 'avr';
  } else if (
    castType === 'audio' ||
    /(speaker|soundbar|sonos|home mini|nest audio|nest mini|google home|echo|alexa|heos|bose|bosest|soundtouch|teufel|spotify|mpd|mopidy|sb_player|squeezebox|lms|snapcast|volumio|lautsprecher|radio)/.test(
      kindHaystack
    )
  ) {
    deviceKind = 'speaker';
  } else if (/(cast|chromecast|googlecast|airplay|plex|kodi|xbmc)/.test(kindHaystack)) {
    deviceKind = 'cast';
  }

  const station = cleanMediaString(
    findReading(r, [
      'stationName',
      'currentStation',
      'station',
      'currentRadio',
      'currentSender',
      'currentChannel',
      'radioStation',
      'serviceName',
    ])?.reading.value
  );

  const appName = cleanMediaString(
    findReading(r, [
      'display_name',
      'appName',
      'app_name',
      'currentApp',
      'currentActivity',
      'currentSender',
      'currentRadio',
      'source',
      'input',
    ])?.reading.value
  );
  const effectiveAppName =
    appName && appName.toLowerCase() === 'standby' ? null : appName;

  const title = cleanMediaString(
    findReading(r, [
      'mediaTitle',
      'currentTitle',
      'title',
      'track_name',
      'currentTrack',
      'track',
      'currentSong',
      'song',
      'currentEventTitle',
      'nowPlaying',
    ])?.reading.value
  );
  const artist = cleanMediaString(
    findReading(r, [
      'mediaArtist',
      'currentArtist',
      'artist',
      'track_artist',
      'artist_name',
      'currentInterpreter',
      'interpreter',
    ])?.reading.value
  );
  const album = cleanMediaString(
    findReading(r, [
      'mediaAlbum',
      'currentAlbum',
      'album',
      'track_album',
      'album_name',
    ])?.reading.value
  );
  const coverArtUrl =
    playbackState === 'off' ? null : extractSafeCoverArtUrl(r);

  const rawStatusText = cleanMediaString(
    findReading(r, ['status_text', 'statusText', 'info'])?.reading.value
  );
  const statusText =
    rawStatusText &&
    rawStatusText !== effectiveAppName &&
    rawStatusText !== title &&
    rawStatusText !== station
      ? rawStatusText
      : null;

  // Progress / duration (supports fhempy googlecast current_time/media_position, standard seconds, and Spotify ms)
  let positionSec = parseNumeric(
    findReading(r, [
      'current_time',
      'media_position',
      'mediaCurrentPosition',
      'currentPosition',
      'position_sec',
      'elapsed',
      'time',
    ])?.reading.value
  );
  if (positionSec === null) {
    const posMs = parseNumeric(
      findReading(r, ['progress_ms', 'position_ms'])?.reading.value
    );
    if (posMs !== null) positionSec = Math.floor(posMs / 1000);
  }

  let durationSec = parseNumeric(
    findReading(r, [
      'mediaDuration',
      'duration',
      'currentTrackDuration',
      'totalDuration',
    ])?.reading.value
  );
  if (durationSec === null) {
    const durMs = parseNumeric(
      findReading(r, ['duration_ms', 'track_duration_ms'])?.reading.value
    );
    if (durMs !== null) durationSec = Math.floor(durMs / 1000);
  }

  const posPctRaw = parseNumeric(
    findReading(r, [
      'mediaCurrentPosPercent',
      'progress',
      'progressPercent',
    ])?.reading.value
  );
  let progressPercent: number | null = null;
  if (posPctRaw !== null) {
    progressPercent = Math.min(100, Math.max(0, Math.round(posPctRaw)));
  } else if (
    positionSec !== null &&
    durationSec !== null &&
    durationSec > 0
  ) {
    progressPercent = Math.min(
      100,
      Math.max(0, Math.round((positionSec / durationSec) * 100))
    );
  }

  // Volume & Mute
  const volCmd = findCommand(sets, ['volume', 'Volume', 'vol']);
  const volumeMin = volCmd?.min ?? 0;
  const volumeMax = volCmd?.max ?? 100;
  const volumeStep = volCmd?.step ?? 1;
  const volSpan = volumeMax - volumeMin || 100;
  const volumeRaw = parseNumeric(
    findReading(r, ['volume', 'Volume', 'vol', 'currentVolume'])?.reading.value
  );
  const volumePercent =
    volumeRaw !== null
      ? Math.min(
          100,
          Math.max(0, Math.round(((volumeRaw - volumeMin) / volSpan) * 100))
        )
      : null;

  const volUpCommand =
    findCommand(sets, ['volUp', 'volumeUp', 'VolumeUp', 'vol+'])?.name ?? null;
  const volDownCommand =
    findCommand(sets, ['volDown', 'volumeDown', 'VolumeDown', 'vol-'])?.name ??
    null;

  const muteCmd = findCommand(sets, ['mute', 'Mute', 'muteT']);
  const muteOptionsLower = (muteCmd?.options ?? []).map((o) =>
    o.trim().toLowerCase()
  );
  let muteOnValue = 'on';
  let muteOffValue = 'off';
  if (muteOptionsLower.includes('1') && muteOptionsLower.includes('0')) {
    muteOnValue = '1';
    muteOffValue = '0';
  } else if (
    muteOptionsLower.includes('true') &&
    muteOptionsLower.includes('false')
  ) {
    muteOnValue = 'true';
    muteOffValue = 'false';
  } else if (muteCmd?.name.toLowerCase() === 'mutet') {
    muteOnValue = 'muteT';
    muteOffValue = 'muteT';
  }

  const muteReading = findReading(r, ['mute', 'Mute', 'isMuted']);
  const isMuted = Boolean(
    muteReading &&
      ['1', 'true', 'on', 'yes', 'muted'].includes(
        muteReading.reading.value.trim().toLowerCase()
      )
  );

  // Power (handles on/off/standby, including Bose SoundTouch standby = Off!)
  const powerOnCommand =
    findCommand(sets, ['on', 'ON', 'powerOn'])?.name ?? null;
  const powerOffCommand =
    findCommand(sets, ['off', 'OFF', 'standby', 'powerOff'])?.name ?? null;
  let isPowerOn: boolean | null = null;
  if (powerOnCommand && powerOffCommand) {
    if (isStandby || playbackState === 'off' || playbackState === 'offline') {
      isPowerOn = false;
    } else if (['on', '1', 'true'].includes(powerReadingLower)) {
      isPowerOn = true;
    } else {
      isPowerOn = true;
    }
  } else if (isBoseSoundTouch && powerOffCommand) {
    isPowerOn = !isStandby && playbackState !== 'off' && playbackState !== 'offline';
  }

  // Transport commands
  const playCommand =
    findCommand(sets, ['play', 'Play', 'playpause', 'play_pause', 'PlayPause'])
      ?.name ?? null;
  const pauseCommand = findCommand(sets, ['pause', 'Pause'])?.name ?? null;
  const stopCommand = findCommand(sets, ['stop', 'Stop'])?.name ?? null;
  const prevCommand =
    findCommand(sets, ['prev', 'Prev', 'previous', 'Previous', 'previousTrack'])
      ?.name ?? null;
  const nextCommand =
    findCommand(sets, ['next', 'Next', 'nextTrack'])?.name ?? null;
  const rewindCommand = findCommand(sets, ['rewind', 'Rewind'])?.name ?? null;
  const skipCommand = findCommand(sets, ['skip', 'Skip'])?.name ?? null;
  const seekCommand = findCommand(sets, ['seek', 'Seek'])?.name ?? null;

  const startSpotifyCommand =
    findCommand(sets, ['startSpotify'])?.name ?? null;
  const quitAppCommand =
    findCommand(sets, ['quitApp', 'quit', 'closeApp'])?.name ?? null;
  const speakCommand = findCommand(sets, ['speak', 'Speak', 'tts'])?.name ?? null;

  // Favorites (also exported directly for backward compatibility)
  const favCmd = findCommand(sets, [
    'playFavorite',
    'playFavourite',
    'LoadFavourite',
    'StartFavourite',
    'favorite',
    'favourite',
    'preset',
  ]);
  const favRawOptions = cleanEnumOptions(favCmd, 12);
  const favorites: MultimediaFavoriteOption[] = favRawOptions.map((opt) => {
    const attrName = (
      attrs[`favorite_${opt}`] ||
      attrs[`favourite_${opt}`] ||
      attrs[`preset_${opt}`] ||
      ''
    ).trim();
    if (attrName) {
      if (/^(https?:\/\/|spotify:|media:)/i.test(attrName)) {
        return {
          value: opt,
          label: opt,
          tooltip: `Favorite ${opt}: ${attrName}`,
        };
      }
      const shortLabel =
        attrName.length > 20 ? `${attrName.slice(0, 19)}…` : attrName;
      return {
        value: opt,
        label: shortLabel,
        tooltip: `Favorite ${opt}: ${attrName}`,
      };
    }
    return {
      value: opt,
      label: opt,
      tooltip: `Play favorite ${opt}`,
    };
  });
  const currentFavorite = cleanMediaString(
    findReading(r, ['currentFavorite', 'favorite', 'favourite', 'preset'])
      ?.reading.value
  );

  // Source / Input (also exported directly for backward compatibility)
  const inputCmd = findCommand(sets, [
    'input',
    'source',
    'Input',
    'Source',
    'selectSource',
    'selectInput',
    'activity',
  ]);
  const inputs = cleanEnumOptions(inputCmd, 24);
  const currentInput = cleanMediaString(
    findReading(r, [
      'input',
      'source',
      'Input',
      'Source',
      'currentSource',
      'currentActivity',
    ])?.reading.value
  );

  // Unified 5-category Selectors (Source/Input, Station, Favorites, Scenes, Apps)
  // Any available command lacking an enum option list supports manual entry!
  const selectors: MultimediaSelector[] = [];
  const usedCmdNames = new Set<string>();

  if (inputCmd) {
    usedCmdNames.add(inputCmd.name.toLowerCase());
    selectors.push({
      kind: 'source',
      label: inputCmd.name.toLowerCase() === 'activity' ? 'Activity' : 'Source',
      command: inputCmd.name,
      options: inputs.map((inp) => ({ value: inp, label: inp })),
      currentValue:
        currentInput && currentInput.toLowerCase() !== 'standby'
          ? currentInput
          : null,
      allowManualEntry: inputs.length === 0,
      placeholder:
        inputCmd.name.toLowerCase() === 'activity'
          ? 'Enter activity name…'
          : 'Enter source / input…',
    });
  }

  const stationCmd = findCommand(sets, [
    'LoadRadio',
    'playRadio',
    'station',
    'radio',
    'tune',
    'channel',
  ]);
  if (stationCmd && !usedCmdNames.has(stationCmd.name.toLowerCase())) {
    usedCmdNames.add(stationCmd.name.toLowerCase());
    const stationOpts = cleanEnumOptions(stationCmd, 24);
    selectors.push({
      kind: 'station',
      label: 'Station',
      command: stationCmd.name,
      options: stationOpts.map((opt) => ({ value: opt, label: opt })),
      currentValue: station,
      allowManualEntry: stationOpts.length === 0,
      placeholder: 'Enter radio station or channel…',
    });
  }

  if (favCmd && !usedCmdNames.has(favCmd.name.toLowerCase())) {
    usedCmdNames.add(favCmd.name.toLowerCase());
    selectors.push({
      kind: 'favorite',
      label: favCmd.name.toLowerCase() === 'preset' ? 'Preset' : 'Favorite',
      command: favCmd.name,
      options: favorites,
      currentValue: currentFavorite,
      allowManualEntry: favorites.length === 0,
      placeholder: 'Enter favorite or preset name…',
    });
  }

  const sceneCmd = findCommand(sets, [
    'scene',
    'Scene',
    'soundMode',
    'surroundMode',
    'soundProgram',
    'listeningMode',
    'dsp',
  ]);
  if (sceneCmd && !usedCmdNames.has(sceneCmd.name.toLowerCase())) {
    usedCmdNames.add(sceneCmd.name.toLowerCase());
    const sceneOpts = cleanEnumOptions(sceneCmd, 24);
    const currentScene = cleanMediaString(
      findReading(r, [
        'scene',
        'Scene',
        'soundMode',
        'surroundMode',
        'soundProgram',
        'listeningMode',
        'dsp',
      ])?.reading.value
    );
    selectors.push({
      kind: 'scene',
      label: 'Scene',
      command: sceneCmd.name,
      options: sceneOpts.map((opt) => ({ value: opt, label: opt })),
      currentValue: currentScene,
      allowManualEntry: sceneOpts.length === 0,
      placeholder: 'Enter scene or sound mode…',
    });
  }

  const appCmd = findCommand(sets, [
    'startApp',
    'launchApp',
    'openApp',
    'app',
    'application',
  ]);
  if (appCmd && !usedCmdNames.has(appCmd.name.toLowerCase())) {
    usedCmdNames.add(appCmd.name.toLowerCase());
    const appOpts = cleanEnumOptions(appCmd, 24);
    selectors.push({
      kind: 'app',
      label: 'App',
      command: appCmd.name,
      options: appOpts.map((opt) => ({ value: opt, label: opt })),
      currentValue: effectiveAppName,
      allowManualEntry: appOpts.length === 0,
      placeholder: 'Enter app name (e.g. YouTube, Spotify)…',
    });
  }

  const spotify = extractSpotifyMeta(device);

  return {
    playbackState,
    stateLabel,
    deviceKind,
    isBoseSoundTouch,
    isGoogleCast,
    isOnline,
    isPlaying,
    isActive,
    modelName,
    appName: effectiveAppName,
    station,
    title,
    artist,
    album,
    coverArtUrl,
    statusText,
    positionSec,
    durationSec,
    progressPercent,
    volumeCommand: volCmd?.name ?? null,
    volumeMin,
    volumeMax,
    volumeStep,
    volumeRaw,
    volumePercent,
    volUpCommand,
    volDownCommand,
    muteCommand: muteCmd?.name ?? null,
    muteOnValue,
    muteOffValue,
    isMuted,
    powerOnCommand,
    powerOffCommand,
    isPowerOn,
    playCommand,
    pauseCommand,
    stopCommand,
    prevCommand,
    nextCommand,
    rewindCommand,
    skipCommand,
    seekCommand,
    startSpotifyCommand,
    quitAppCommand,
    favoriteCommand: favCmd?.name ?? null,
    favorites,
    currentFavorite,
    inputCommand: inputCmd?.name ?? null,
    inputs,
    currentInput,
    selectors,
    speakCommand,
    spotify,
  };
}
