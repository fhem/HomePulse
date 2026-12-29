// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDeviceStore } from '../../../store/useDeviceStore';
import type { FhemJsonList2Response } from '../../../types/fhem';
import { MultimediaWidget } from './MultimediaWidget';

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value'
  )?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function buildTestInventory(): FhemJsonList2Response {
  return {
    Results: [
      {
        Name: 'Bose_Wohnzimmer',
        PossibleSets:
          'on:noArg off:noArg standby:noArg play:noArg pause:noArg stop:noArg prev:noArg next:noArg volume:slider,0,1,100 mute:on,off preset:1,2,3 source:AUX,BLUETOOTH,INTERNET_RADIO startApp',
        Internals: {
          NAME: 'Bose_Wohnzimmer',
          TYPE: 'BOSEST',
          MODEL: 'SoundTouch 30',
          STATE: 'online',
        },
        Readings: {
          state: { Value: 'online', Time: '2026-12-26 06:00:00' },
          playStatus: { Value: 'PLAY_STATE', Time: '2026-12-26 06:00:00' },
          source: { Value: 'INTERNET_RADIO', Time: '2026-12-26 06:00:00' },
          stationName: { Value: 'SWR3', Time: '2026-12-26 06:00:00' },
          track: { Value: 'Enjoy the Silence', Time: '2026-12-26 06:00:00' },
          artist: { Value: 'Depeche Mode', Time: '2026-12-26 06:00:00' },
          album: { Value: 'Violator', Time: '2026-12-26 06:00:00' },
          artStatus: { Value: 'IMAGE_PRESENT', Time: '2026-12-26 06:00:00' },
          art: { Value: 'https://cdn.example.org/violator.jpg', Time: '2026-12-26 06:00:00' },
          volume: { Value: '30', Time: '2026-12-26 06:00:00' },
          mute: { Value: 'off', Time: '2026-12-26 06:00:00' },
        },
        Attributes: { alias: 'Bose Wohnzimmer', room: 'Wohnzimmer' },
      },
      {
        Name: 'Bose_Kueche',
        PossibleSets:
          'on:noArg off:noArg standby:noArg play:noArg pause:noArg volume:slider,0,1,100 mute:on,off',
        Internals: {
          NAME: 'Bose_Kueche',
          TYPE: 'BOSEST',
          MODEL: 'SoundTouch 10',
          STATE: 'standby',
        },
        Readings: {
          state: { Value: 'standby', Time: '2026-12-26 06:00:00' },
          source: { Value: 'STANDBY', Time: '2026-12-26 06:00:00' },
          playStatus: { Value: 'PLAY_STATE', Time: '2026-12-26 06:00:00' },
          volume: { Value: '25', Time: '2026-12-26 06:00:00' },
        },
        Attributes: { alias: 'Bose Küche', room: 'Küche' },
      },
      {
        Name: 'Spotify_Home',
        PossibleSets:
          'play:noArg pause:noArg next:noArg prev:noArg volume:slider,0,1,100 playPlaylistByName playContextByURI transferPlayback search',
        Internals: {
          NAME: 'Spotify_Home',
          TYPE: 'Spotify',
          STATE: 'connected',
        },
        Readings: {
          state: { Value: 'connected', Time: '2026-12-26 06:00:00' },
          is_playing: { Value: 'true', Time: '2026-12-26 06:00:00' },
          track_name: { Value: 'Comfortably Numb', Time: '2026-12-26 06:00:00' },
          track_artist: { Value: 'Pink Floyd', Time: '2026-12-26 06:00:00' },
          lastError: { Value: 'Player command failed: No active device found', Time: '2026-12-26 06:00:00' },
          device_active_name: { Value: 'Bose Wohnzimmer', Time: '2026-12-26 06:00:00' },
          devices_json: {
            Value: JSON.stringify([
              { id: 'd1', name: 'Bose Wohnzimmer', type: 'Speaker', is_active: true },
              { id: 'd2', name: 'Bose Küche', type: 'Speaker', is_active: false },
            ]),
            Time: '2026-12-26 06:00:00',
          },
          playlists_json: {
            Value: JSON.stringify([
              { id: 'p1', name: 'Evening Chill', uri: 'spotify:playlist:chill', tracks: 32, owner: 'Alex' },
              { id: 'p2', name: '90s Rock', uri: 'spotify:playlist:rock', tracks: 58, owner: 'Alex' },
            ]),
            Time: '2026-12-26 06:00:00',
          },
          searchResults: {
            Value: JSON.stringify([
              { id: 'sr1', type: 'album', title: 'The Wall', artist: 'Pink Floyd', uri: 'spotify:album:wall' },
            ]),
            Time: '2026-12-26 06:00:00',
          },
        },
        Attributes: { alias: 'Spotify Connect', room: 'Wohnzimmer' },
      },
      {
        Name: 'myMediaList',
        PossibleSets: 'CurrentDir PlayPlaylist PlayArtist PlayFolder PlayTrack Play',
        Internals: {
          NAME: 'myMediaList',
          TYPE: 'MediaList',
          DEF: '/media/music',
          STATE: 'ready',
        },
        Readings: {
          CurrentDir: { Value: '/media/music/Pink Floyd/The Wall', Time: '2026-12-26 06:00:00' },
          playlists_json: {
            Value: JSON.stringify([
              { name: 'Favorites', trackCount: 42, protected: true },
              { name: 'Dinner Jazz', trackCount: 18, protected: false },
            ]),
            Time: '2026-12-26 06:00:00',
          },
          artists_json: {
            Value: JSON.stringify([
              { name: 'Pink Floyd', albumCount: 15, latestAlbum: 'The Endless River', folder: '/media/music/Pink Floyd' },
              { name: 'Depeche Mode', albumCount: 15, latestAlbum: 'Memento Mori', folder: '/media/music/Depeche Mode' },
            ]),
            Time: '2026-12-26 06:00:00',
          },
          FolderContent: {
            Value: JSON.stringify([
              { Type: 'Dir', Title: 'Disc 1', File: '/media/music/Pink Floyd/The Wall/Disc 1', tracks: 13 },
              { Type: 'File', Title: 'Comfortably Numb', Artist: 'Pink Floyd', Album: 'The Wall', Time: '6:22', File: '/media/music/Pink Floyd/The Wall/numb.flac' },
            ]),
            Time: '2026-12-26 06:00:00',
          },
        },
        Attributes: {
          alias: 'Musiksammlung',
          room: 'Wohnzimmer',
          MediaList_PlayerDevice: 'Bose_Wohnzimmer',
          // Omitted start command to verify feedback banner below the player
        },
      },
    ],
  };
}

describe('Expanded MultimediaWidget UI (Bose SoundTouch, Manual Selectors, Spotify & 98_MediaList)', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    useDeviceStore.getState().clearCache();
    useDeviceStore.getState().applyDiscovery(buildTestInventory(), 'demo');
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
  });

  it('renders Bose SoundTouch cover art, station, manual App input, dedicated-player tracks, and MediaList feedback below the player', async () => {
    const onCommand = vi.fn();
    const boseWz = useDeviceStore.getState().devices.Bose_Wohnzimmer;

    root = createRoot(container);
    await act(async () => {
      root!.render(<MultimediaWidget device={boseWz} onCommand={onCommand} />);
    });

    // Cover art, station name, track/artist/album, accurate Playing status
    const coverImg = container.querySelector<HTMLImageElement>('img.media-cover-img');
    expect(coverImg).not.toBeNull();
    expect(coverImg!.getAttribute('src')).toBe('https://cdn.example.org/violator.jpg');
    expect(container.textContent).toContain('Enjoy the Silence');
    expect(container.textContent).toContain('Depeche Mode · Violator');
    expect(container.textContent).toContain('SWR3');
    expect(container.textContent).toContain('Playing');

    // Missing MediaList start command notification appears below the player
    const alertBar = container.querySelector('.media-alert-bar.is-warning');
    expect(alertBar).not.toBeNull();
    expect(alertBar!.textContent).toContain('MediaList_PlayerStartCommand');

    // Manual App entry fallback (startApp has no enum list)
    const appInput = container.querySelector<HTMLInputElement>(
      'input[aria-label="Enter app for Bose Wohnzimmer"]'
    );
    expect(appInput).not.toBeNull();
    await act(async () => {
      setInputValue(appInput!, 'YouTube');
    });
    const appForm = appInput!.closest('form')!;
    await act(async () => {
      appForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(onCommand).toHaveBeenCalledWith('Bose_Wohnzimmer', 'startApp', 'YouTube');

    // Open Collection drawer -> Folders tab -> dedicated player CAN play individual tracks
    const collectionBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.includes('Collection')
    );
    expect(collectionBtn).toBeDefined();
    await act(async () => {
      collectionBtn!.click();
    });

    const foldersTab = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button[role="tab"]')
    ).find((b) => b.textContent?.includes('Folders'));
    await act(async () => {
      foldersTab!.click();
    });

    const playTrackBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Play track Comfortably Numb"]'
    );
    expect(playTrackBtn).not.toBeNull();
    expect(playTrackBtn!.disabled).toBe(false);
    await act(async () => {
      playTrackBtn!.click();
    });
    expect(onCommand).toHaveBeenCalledWith(
      'myMediaList',
      'PlayTrack',
      '/media/music/Pink Floyd/The Wall/numb.flac'
    );
  });

  it('treats Bose SoundTouch in standby as Off, plays MediaList playlists/artists/folders on the kitchen tile, and locks individual tracks to the dedicated player', async () => {
    const onCommand = vi.fn();
    const boseKu = useDeviceStore.getState().devices.Bose_Kueche;

    root = createRoot(container);
    await act(async () => {
      root!.render(<MultimediaWidget device={boseKu} onCommand={onCommand} />);
    });

    // Standby = Off (even with stale playStatus=PLAY_STATE)
    expect(container.querySelector('.media-widget')?.getAttribute('data-media-state')).toBe('off');
    expect(container.textContent).toContain('Off');
    expect(container.textContent).toContain('Standby');

    // Open Collection drawer on Bose_Kueche tile
    const collectionBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.includes('Collection')
    );
    await act(async () => {
      collectionBtn!.click();
    });

    // Playlists tab shows track counts, Protected badge, and plays on Bose_Kueche!
    expect(container.textContent).toContain('Favorites');
    expect(container.textContent).toContain('42 tracks');
    expect(container.textContent).toContain('Protected');

    const playFavBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Play playlist Favorites"]'
    );
    await act(async () => {
      playFavBtn!.click();
    });
    expect(onCommand).toHaveBeenCalledWith(
      'myMediaList',
      'PlayPlaylist',
      'Favorites Bose_Kueche'
    );

    // Artists tab: fuzzy search ("Pink Floid" -> "Pink Floyd") + Random/Latest/All targeting Bose_Kueche + Open Folder
    const artistsTab = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button[role="tab"]')
    ).find((b) => b.textContent?.includes('Artists'));
    await act(async () => {
      artistsTab!.click();
    });

    const artistInput = container.querySelector<HTMLInputElement>(
      'input[aria-label="Search MediaList artists"]'
    );
    await act(async () => {
      setInputValue(artistInput!, 'Pink Floid');
    });
    expect(container.textContent).toContain('Pink Floyd');
    expect(container.textContent).not.toContain('Depeche Mode');

    const randomBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === 'Random'
    );
    await act(async () => {
      randomBtn!.click();
    });
    expect(onCommand).toHaveBeenCalledWith(
      'myMediaList',
      'PlayArtist',
      'Pink Floyd random Bose_Kueche'
    );

    // Clicking Folder switches to Folders tab and browses to /media/music/Pink Floyd
    const folderBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === 'Folder'
    );
    await act(async () => {
      folderBtn!.click();
    });
    expect(onCommand).toHaveBeenCalledWith(
      'myMediaList',
      'CurrentDir',
      '/media/music/Pink Floyd'
    );

    // On secondary tile Bose_Kueche, Play Folder targets Bose_Kueche while individual tracks are disabled
    const playFolderBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.includes('Play Folder')
    );
    await act(async () => {
      playFolderBtn!.click();
    });
    expect(onCommand).toHaveBeenCalledWith(
      'myMediaList',
      'PlayFolder',
      '/media/music/Pink Floyd/The Wall Bose_Kueche'
    );

    const lockedTrackBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Play track Comfortably Numb"]'
    );
    expect(lockedTrackBtn).not.toBeNull();
    expect(lockedTrackBtn!.disabled).toBe(true);
    expect(container.textContent).toContain('Individual tracks can only be played via Bose_Wohnzimmer');
  });

  it('displays Spotify errors, personal playlists, multi-type search, and device playback transfer', async () => {
    const onCommand = vi.fn();
    const spotify = useDeviceStore.getState().devices.Spotify_Home;

    root = createRoot(container);
    await act(async () => {
      root!.render(<MultimediaWidget device={spotify} onCommand={onCommand} />);
    });

    // Spotify error banner is visible immediately
    expect(container.textContent).toContain(
      'Spotify: Player command failed: No active device found'
    );

    // Open Spotify drawer
    const spotifyBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === 'Spotify'
    );
    await act(async () => {
      spotifyBtn!.click();
    });

    // Redirect playback to Bose Küche
    const outputSelect = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Redirect Spotify playback to device"]'
    );
    expect(outputSelect).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLSelectElement.prototype,
        'value'
      )?.set;
      setter?.call(outputSelect, 'Bose Küche');
      outputSelect!.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(onCommand).toHaveBeenCalledWith(
      'Spotify_Home',
      'transferPlayback',
      'Bose Küche'
    );

    // Play personal playlist
    const playChillBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Play Spotify playlist Evening Chill"]'
    );
    await act(async () => {
      playChillBtn!.click();
    });
    expect(onCommand).toHaveBeenCalledWith(
      'Spotify_Home',
      'playPlaylistByName',
      'Evening Chill'
    );

    // Switch to Search tab, pick Albums, submit query, and play search result URI
    const searchTab = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button[role="tab"]')
    ).find((b) => b.textContent?.includes('Search'));
    await act(async () => {
      searchTab!.click();
    });

    const albumsPill = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === 'Albums'
    );
    await act(async () => {
      albumsPill!.click();
    });

    const searchInput = container.querySelector<HTMLInputElement>(
      'input[aria-label="Spotify search query"]'
    );
    await act(async () => {
      setInputValue(searchInput!, 'The Wall');
    });
    await act(async () => {
      searchInput!.closest('form')!.dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true })
      );
    });
    expect(onCommand).toHaveBeenCalledWith(
      'Spotify_Home',
      'search',
      'album The Wall'
    );

    const playResultBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Play The Wall"]'
    );
    await act(async () => {
      playResultBtn!.click();
    });
    expect(onCommand).toHaveBeenCalledWith(
      'Spotify_Home',
      'playContextByURI',
      'spotify:album:wall'
    );
  });
});
