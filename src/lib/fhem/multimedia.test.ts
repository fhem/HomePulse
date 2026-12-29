import { describe, expect, it } from 'vitest';
import type { FhemJsonList2Response } from '../../types/fhem';
import {
  buildMediaListBrowseDirCmd,
  buildMediaListPlayArtistCmd,
  buildMediaListPlayFolderCmd,
  buildMediaListPlayPlaylistCmd,
  buildMediaListPlayTrackCmd,
  fuzzyMatchScore,
  getMediaListMeta,
  resolveMediaListForPlayer,
} from './mediaList';
import { getMultimediaMeta } from './multimedia';
import { normalizeFhemDevice, normalizeJsonList2 } from './normalizer';

describe('Expanded Multimedia detection, Bose SoundTouch, Selectors, Spotify & 98_MediaList', () => {
  it('auto-detects all major FHEM A/V modules and generic devices exposing playback readings', () => {
    const moduleTypes = [
      'SONOSPLAYER',
      'DENON_AVR',
      'YAMAHA_AVR',
      'ONKYO_AVR',
      'PIONEERAVR',
      'KODI',
      'SB_PLAYER',
      'MPD',
      'HEOSPLAYER',
      'MUSICCAST',
      'CHROMECAST',
      'PLEX',
      'ECHODEVICE',
      'Spotify',
      'LGTV_WEBOS',
      'SAMSUNGAV',
      'SONY_BRAVIA',
      'PANASONIC',
      'ENIGMA2',
      'HARMONY',
      'BOSEST',
    ];

    for (const modType of moduleTypes) {
      const dev = normalizeFhemDevice({
        Name: `dev_${modType}`,
        PossibleSets: 'play:noArg pause:noArg volume:slider,0,1,100',
        Internals: { NAME: `dev_${modType}`, TYPE: modType, STATE: 'online' },
        Readings: { state: { Value: 'online', Time: '' } },
        Attributes: { room: 'Media' },
      });
      expect(dev.widgetType, `TYPE=${modType}`).toBe('multimedia');
      expect(dev.category, `TYPE=${modType}`).toBe('media');
    }

    // Generic MQTT2_DEVICE with playback readings like transportState / currentTitle
    const mqttPlayer = normalizeFhemDevice({
      Name: 'custom_Streamer',
      PossibleSets: 'play:noArg pause:noArg',
      Internals: { NAME: 'custom_Streamer', TYPE: 'MQTT2_DEVICE', STATE: 'playing' },
      Readings: {
        transportState: { Value: 'PLAYING', Time: '' },
        currentTitle: { Value: 'Time', Time: '' },
      },
      Attributes: { room: 'Media' },
    });
    expect(mqttPlayer.widgetType).toBe('multimedia');

    // 98_MediaList helper must NOT classify as a standalone multimedia player tile
    const ml = normalizeFhemDevice({
      Name: 'myMediaList',
      PossibleSets: 'CurrentDir PlayPlaylist Play',
      Internals: { NAME: 'myMediaList', TYPE: 'MediaList', STATE: 'ready' },
      Readings: { CurrentDir: { Value: '/media/music', Time: '' } },
      Attributes: { room: 'Media' },
    });
    expect(ml.widgetType).not.toBe('multimedia');
  });

  it('handles Bose SoundTouch cover art, station name, accurate play/pause status, and treats standby as Off', () => {
    const bosePlaying = normalizeFhemDevice({
      Name: 'Bose_Wohnzimmer',
      PossibleSets:
        'on:noArg off:noArg standby:noArg play:noArg pause:noArg stop:noArg prev:noArg next:noArg volume:slider,0,1,100 mute:on,off preset:1,2,3,4,5,6 source:AUX,BLUETOOTH,INTERNET_RADIO,SPOTIFY',
      Internals: {
        NAME: 'Bose_Wohnzimmer',
        TYPE: 'BOSEST',
        MODEL: 'SoundTouch 30',
        STATE: 'online',
      },
      Readings: {
        state: { Value: 'online', Time: '' },
        playStatus: { Value: 'PLAY_STATE', Time: '' },
        source: { Value: 'INTERNET_RADIO', Time: '' },
        stationName: { Value: 'SWR3', Time: '' },
        track: { Value: 'Enjoy the Silence', Time: '' },
        artist: { Value: 'Depeche Mode', Time: '' },
        album: { Value: 'Violator', Time: '' },
        artStatus: { Value: 'IMAGE_PRESENT', Time: '' },
        art: { Value: 'https://cdn.example.org/cover.jpg', Time: '' },
        volume: { Value: '35', Time: '' },
        mute: { Value: 'off', Time: '' },
      },
      Attributes: { alias: 'Bose Wohnzimmer', room: 'Wohnzimmer' },
    });

    const playingMeta = getMultimediaMeta(bosePlaying);
    expect(playingMeta).toMatchObject({
      isBoseSoundTouch: true,
      playbackState: 'playing',
      stateLabel: 'Playing',
      isPlaying: true,
      isPowerOn: true,
      title: 'Enjoy the Silence',
      artist: 'Depeche Mode',
      album: 'Violator',
      station: 'SWR3',
      coverArtUrl: 'https://cdn.example.org/cover.jpg',
    });

    // PAUSE_STATE maps accurately to paused
    const bosePaused = {
      ...bosePlaying,
      readings: {
        ...bosePlaying.readings,
        playStatus: { value: 'PAUSE_STATE', time: '' },
      },
    };
    expect(getMultimediaMeta(bosePaused)).toMatchObject({
      playbackState: 'paused',
      stateLabel: 'Paused',
      isPlaying: false,
      isPowerOn: true,
    });

    // Standby mode (source=STANDBY or state=standby) MUST treat device as Off even if playStatus is stale
    const boseStandby = {
      ...bosePlaying,
      readings: {
        ...bosePlaying.readings,
        state: { value: 'standby', time: '' },
        source: { value: 'STANDBY', time: '' },
        playStatus: { value: 'PLAY_STATE', time: '' },
      },
    };
    expect(getMultimediaMeta(boseStandby)).toMatchObject({
      playbackState: 'off',
      stateLabel: 'Off',
      isPlaying: false,
      isActive: false,
      isPowerOn: false,
      coverArtUrl: null,
    });

    // Rejects invalid artStatus and unsafe cover URLs
    const boseBadArt = {
      ...bosePlaying,
      readings: {
        ...bosePlaying.readings,
        artStatus: { value: 'INVALID', time: '' },
        art: { value: 'javascript:alert(1)', time: '' },
      },
    };
    expect(getMultimediaMeta(boseBadArt).coverArtUrl).toBeNull();
  });

  it('exposes Source, Station, Favorite, Scene, and App selectors with manual-entry fallback when no option list exists', () => {
    const avr = normalizeFhemDevice({
      Name: 'wz_Yamaha',
      PossibleSets:
        'on:noArg off:noArg volume:slider,-80,0.5,16 mute:on,off input:HDMI1,HDMI2,NET_RADIO LoadRadio scene startApp playFavorite:1,2,3',
      Internals: { NAME: 'wz_Yamaha', TYPE: 'YAMAHA_AVR', STATE: 'on' },
      Readings: {
        state: { Value: 'on', Time: '' },
        input: { Value: 'HDMI1', Time: '' },
        volume: { Value: '-32', Time: '' },
      },
      Attributes: { room: 'Wohnzimmer' },
    });

    const meta = getMultimediaMeta(avr);
    expect(meta.selectors.map((s) => [s.kind, s.command, s.allowManualEntry])).toEqual([
      ['source', 'input', false],
      ['station', 'LoadRadio', true],
      ['favorite', 'playFavorite', false],
      ['scene', 'scene', true],
      ['app', 'startApp', true],
    ]);
    // Negative dB scale normalized cleanly to 0..100% (-32 in -80..16 -> 50%)
    expect(meta.volumePercent).toBe(50);
  });

  it('extracts Spotify playlists, search results, Connect devices, and error messages', () => {
    const sp = normalizeFhemDevice({
      Name: 'Spotify_Home',
      PossibleSets:
        'play:noArg pause:noArg next:noArg prev:noArg playPlaylistByName playContextByURI transferPlayback search updatePlaylists:noArg',
      Internals: { NAME: 'Spotify_Home', TYPE: 'Spotify', STATE: 'connected' },
      Readings: {
        state: { Value: 'connected', Time: '' },
        is_playing: { Value: 'false', Time: '' },
        track_name: { Value: 'Wish You Were Here', Time: '' },
        track_artist: { Value: 'Pink Floyd', Time: '' },
        progress_ms: { Value: '60000', Time: '' },
        duration_ms: { Value: '334000', Time: '' },
        lastError: { Value: 'Player command failed: No active device found', Time: '' },
        device_active_name: { Value: 'Living Room Sonos', Time: '' },
        devices_json: {
          Value: JSON.stringify([
            { id: 'd1', name: 'Living Room Sonos', type: 'Speaker', is_active: true },
            { id: 'd2', name: 'Kitchen Bose', type: 'Speaker', is_active: false },
          ]),
          Time: '',
        },
        playlists_json: {
          Value: JSON.stringify([
            { id: 'p1', name: 'Evening Chill', uri: 'spotify:playlist:1', tracks: 24, owner: 'Alex' },
          ]),
          Time: '',
        },
        searchResults: {
          Value: JSON.stringify([
            { id: 'r1', type: 'album', title: 'The Wall', artist: 'Pink Floyd', uri: 'spotify:album:wall' },
          ]),
          Time: '',
        },
      },
      Attributes: { room: 'Wohnzimmer' },
    });

    const meta = getMultimediaMeta(sp);
    expect(meta.positionSec).toBe(60);
    expect(meta.durationSec).toBe(334);
    expect(meta.spotify).not.toBeNull();
    expect(meta.spotify!.errorMessage).toBe(
      'Player command failed: No active device found'
    );
    expect(meta.spotify!.playlists).toHaveLength(1);
    expect(meta.spotify!.playlists[0]).toMatchObject({
      name: 'Evening Chill',
      trackCount: 24,
      owner: 'Alex',
    });
    expect(meta.spotify!.devices).toHaveLength(2);
    expect(meta.spotify!.devices[0].isActive).toBe(true);
    expect(meta.spotify!.searchResults).toHaveLength(1);
    expect(meta.spotify!.searchResults[0]).toMatchObject({
      type: 'album',
      title: 'The Wall',
      uri: 'spotify:album:wall',
    });
  });

  it('supports 98_MediaList (2026) playlists, fuzzy artist search, folder browsing, tile-specific playback targeting, dedicated-player track guard, and missing start-command feedback', () => {
    const payload: FhemJsonList2Response = {
      Results: [
        {
          Name: 'Bose_Wohnzimmer',
          PossibleSets: 'play:noArg pause:noArg volume:slider,0,1,100',
          Internals: { NAME: 'Bose_Wohnzimmer', TYPE: 'BOSEST', STATE: 'online' },
          Readings: { state: { Value: 'online', Time: '' } },
          Attributes: { alias: 'Bose Wohnzimmer', room: 'Wohnzimmer' },
        },
        {
          Name: 'Bose_Kueche',
          PossibleSets: 'play:noArg pause:noArg volume:slider,0,1,100',
          Internals: { NAME: 'Bose_Kueche', TYPE: 'BOSEST', STATE: 'online' },
          Readings: { state: { Value: 'online', Time: '' } },
          Attributes: { alias: 'Bose Küche', room: 'Küche' },
        },
        {
          Name: 'myMediaList',
          PossibleSets: 'CurrentDir PlayPlaylist PlayArtist PlayFolder PlayTrack Play',
          Internals: { NAME: 'myMediaList', TYPE: 'MediaList', DEF: '/media/music', STATE: 'ready' },
          Readings: {
            CurrentDir: { Value: '/media/music/Pink Floyd', Time: '' },
            playlists_json: {
              Value: JSON.stringify([
                { name: 'Favorites', trackCount: 42, protected: true },
                { name: 'Dinner Jazz', trackCount: 18, protected: false },
              ]),
              Time: '',
            },
            artists_json: {
              Value: JSON.stringify([
                { name: 'Pink Floyd', albumCount: 15, latestAlbum: 'The Endless River', folder: '/media/music/Pink Floyd' },
                { name: 'Depeche Mode', albumCount: 15, latestAlbum: 'Memento Mori', folder: '/media/music/Depeche Mode' },
                { name: 'Rammstein', albumCount: 8, latestAlbum: 'Zeit', folder: '/media/music/Rammstein' },
              ]),
              Time: '',
            },
            FolderContent: {
              Value: JSON.stringify([
                { Type: 'Dir', Title: 'The Wall', File: '/media/music/Pink Floyd/The Wall', tracks: 26 },
                { Type: 'File', Title: 'Time', Artist: 'Pink Floyd', Album: 'DSOTM', Time: '6:53', File: '/media/music/Pink Floyd/time.flac' },
              ]),
              Time: '',
            },
          },
          Attributes: {
            alias: 'Musiksammlung',
            room: 'Medien',
            MediaList_PlayerDevice: 'Bose_Wohnzimmer',
            // Intentionally omitting MediaList_PlayerStartCommand to test missing-command notification
          },
        },
      ],
    };

    const normalized = normalizeJsonList2(payload);
    const boseWz = normalized.devices.Bose_Wohnzimmer;
    const boseKu = normalized.devices.Bose_Kueche;
    const ml = normalized.devices.myMediaList;

    expect(resolveMediaListForPlayer(boseKu, [ml])?.name).toBe('myMediaList');

    // Dedicated player (Bose_Wohnzimmer) CAN play individual tracks
    const wzMeta = getMediaListMeta(ml, boseWz);
    expect(wzMeta.isDedicatedPlayer).toBe(true);
    expect(wzMeta.canPlayIndividualTracks).toBe(true);
    expect(wzMeta.parentDir).toBe('/media/music');
    expect(wzMeta.playlists).toEqual([
      { id: 'Favorites', name: 'Favorites', trackCount: 42, isProtected: true, path: null },
      { id: 'Dinner Jazz', name: 'Dinner Jazz', trackCount: 18, isProtected: false, path: null },
    ]);
    expect(wzMeta.tracks[0]).toMatchObject({
      title: 'Time',
      artist: 'Pink Floyd',
      album: 'DSOTM',
      durationLabel: '6:53',
    });
    // Missing MediaList_PlayerStartCommand surfaces a clear warning notification
    expect(wzMeta.feedback).toMatchObject({
      severity: 'warning',
    });
    expect(wzMeta.feedback?.text).toContain('MediaList_PlayerStartCommand');

    // Secondary player (Bose_Kueche) CANNOT play individual tracks, but playlists/artists/folders target Bose_Kueche!
    const kuMeta = getMediaListMeta(ml, boseKu);
    expect(kuMeta.isDedicatedPlayer).toBe(false);
    expect(kuMeta.canPlayIndividualTracks).toBe(false);
    expect(kuMeta.targetPlayerName).toBe('Bose_Kueche');

    expect(buildMediaListPlayPlaylistCmd(ml, 'Favorites', 'Bose_Kueche')).toEqual({
      device: 'myMediaList',
      command: 'PlayPlaylist',
      value: 'Favorites Bose_Kueche',
    });
    expect(buildMediaListPlayArtistCmd(ml, 'Pink Floyd', 'random', 'Bose_Kueche')).toEqual({
      device: 'myMediaList',
      command: 'PlayArtist',
      value: 'Pink Floyd random Bose_Kueche',
    });
    expect(buildMediaListPlayArtistCmd(ml, 'Pink Floyd', 'latest', 'Bose_Kueche')).toEqual({
      device: 'myMediaList',
      command: 'PlayArtist',
      value: 'Pink Floyd latest Bose_Kueche',
    });
    expect(buildMediaListPlayArtistCmd(ml, 'Pink Floyd', 'all', 'Bose_Kueche')).toEqual({
      device: 'myMediaList',
      command: 'PlayArtist',
      value: 'Pink Floyd all Bose_Kueche',
    });
    expect(buildMediaListPlayFolderCmd(ml, '/media/music/Pink Floyd', 'Bose_Kueche')).toEqual({
      device: 'myMediaList',
      command: 'PlayFolder',
      value: '/media/music/Pink Floyd Bose_Kueche',
    });
    expect(buildMediaListBrowseDirCmd(ml, '/media/music/Depeche Mode')).toEqual({
      device: 'myMediaList',
      command: 'CurrentDir',
      value: '/media/music/Depeche Mode',
    });
    expect(buildMediaListPlayTrackCmd(ml, wzMeta.tracks[0])).toEqual({
      device: 'myMediaList',
      command: 'PlayTrack',
      value: '/media/music/Pink Floyd/time.flac',
    });

    // Fuzzy artist matching tolerates typos & imprecise spelling
    expect(fuzzyMatchScore('Pink Floid', 'Pink Floyd')).toBeGreaterThan(0);
    expect(fuzzyMatchScore('Rammstien', 'Rammstein')).toBeGreaterThan(0);
    expect(fuzzyMatchScore('Depech Mod', 'Depeche Mode')).toBeGreaterThan(0);
    expect(fuzzyMatchScore('Completely Different', 'Pink Floyd')).toBe(0);
  });
});
