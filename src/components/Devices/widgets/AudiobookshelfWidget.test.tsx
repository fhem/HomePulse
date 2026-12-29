// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAbsCoverCache } from '../../../lib/fhem/audiobookshelf';
import { buildAbsStateTopic, parseAbsStateTopic } from '../../../lib/mqtt/topics';
import { useAudiobookshelfStore } from '../../../store/useAudiobookshelfStore';
import { useAuthStore } from '../../../store/useAuthStore';
import { useDeviceStore } from '../../../store/useDeviceStore';
import { useSettingsStore } from '../../../store/useSettingsStore';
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

async function flushMicrotasks(turns = 8): Promise<void> {
  for (let i = 0; i < turns; i++) {
    await Promise.resolve();
  }
}

function makeInventory(): FhemJsonList2Response {
  return {
    Results: [
      {
        Name: 'wz_NestAudio',
        PossibleSets:
          'play:noArg pause:noArg stop:noArg seek volume:slider,0,1,100 volUp:noArg volDown:noArg quitApp:noArg',
        Internals: {
          NAME: 'wz_NestAudio',
          TYPE: 'fhempy',
          FHEMPYTYPE: 'googlecast',
          PYTHONTYPE: 'googlecast',
          DEF: 'googlecast "Wohnzimmer"',
          STATE: 'online',
        },
        Readings: {
          state: { Value: 'online', Time: '2026-12-27 10:00:00' },
          connection: { Value: 'connected', Time: '2026-12-27 10:00:00' },
          cast_type: { Value: 'audio', Time: '2026-12-27 10:00:00' },
          model_name: { Value: 'Nest Audio', Time: '2026-12-27 10:00:00' },
          mediaPlayerState: { Value: 'IDLE', Time: '2026-12-27 10:00:00' },
          current_time: { Value: '0', Time: '2026-12-27 10:00:00' },
          volume: { Value: '45', Time: '2026-12-27 10:00:00' },
        },
        Attributes: { alias: 'Nest Audio Wohnzimmer', room: 'Wohnzimmer' },
      },
      {
        Name: 'Bose_Wohnzimmer',
        PossibleSets: 'on:noArg off:noArg play:noArg pause:noArg volume:slider,0,1,100',
        Internals: {
          NAME: 'Bose_Wohnzimmer',
          TYPE: 'BOSEST',
          MODEL: 'SoundTouch 30',
          STATE: 'online',
        },
        Readings: {
          state: { Value: 'online', Time: '2026-12-27 10:00:00' },
          playStatus: { Value: 'PAUSE_STATE', Time: '2026-12-27 10:00:00' },
          volume: { Value: '30', Time: '2026-12-27 10:00:00' },
        },
        Attributes: { alias: 'Bose Wohnzimmer', room: 'Wohnzimmer' },
      },
    ],
  };
}

function mockJsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

describe('Audiobookshelf integration in MultimediaWidget (fhempy googlecast)', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    clearAbsCoverCache();
    useAudiobookshelfStore.getState().clearAllSessions();
    useDeviceStore.getState().clearCache();
    useDeviceStore.getState().applyDiscovery(makeInventory(), 'live');
    useSettingsStore.setState({ audiobookshelfEnabled: false, mqttPassword: 'alexPassword1' });
    useAuthStore.getState().establishLiveSession({
      username: 'alex',
      role: 'User',
      mode: 'dynamic_security',
      mqttPassword: 'alexPassword1',
    });
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(async () => {
    vi.useRealTimers();
    globalThis.fetch = origFetch;
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
    container.remove();
  });

  it('hides all Audiobookshelf UI and triggers zero API calls when audiobookshelfEnabled is false', async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const castDev = useDeviceStore.getState().devices.wz_NestAudio;
    root = createRoot(container);
    await act(async () => {
      root!.render(<MultimediaWidget device={castDev} onCommand={vi.fn()} />);
    });

    expect(container.textContent).not.toContain('Audiobookshelf');
    expect(fetchSpy).not.toHaveBeenCalled();

    // Even when enabled, non-googlecast devices (like BOSEST) do not render Audiobookshelf drawer
    const boseDev = useDeviceStore.getState().devices.Bose_Wohnzimmer;
    await act(async () => {
      useSettingsStore.setState({ audiobookshelfEnabled: true });
      root!.render(<MultimediaWidget device={boseDev} onCommand={vi.fn()} />);
    });
    expect(container.textContent).not.toContain('Audiobookshelf');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('displays non-blocking informational notice when backend returns ABS_TOKEN_NOT_CONFIGURED', async () => {
    useSettingsStore.setState({ audiobookshelfEnabled: true });
    const fetchSpy = vi.fn(async (url: string) => {
      if (url === '/api/audiobookshelf/state') {
        return mockJsonResponse({ activeSessions: {} });
      }
      return mockJsonResponse(
        { error: 'ABS_TOKEN_NOT_CONFIGURED', username: 'alex' },
        403
      );
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const castDev = useDeviceStore.getState().devices.wz_NestAudio;
    root = createRoot(container);
    await act(async () => {
      root!.render(<MultimediaWidget device={castDev} onCommand={vi.fn()} />);
    });

    const absBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.includes('Audiobookshelf')
    );
    expect(absBtn).toBeDefined();

    await act(async () => {
      absBtn!.click();
    });
    await act(async () => {
      await flushMicrotasks();
    });

    const notice = container.querySelector('.abs-unmapped-notice');
    expect(notice).not.toBeNull();
    expect(notice!.textContent).toContain('Audiobookshelf account not linked for alex');
    expect(notice!.textContent).toContain('HOMEPULSE_ABS_TOKEN_ALEX');
  });

  it('supports Continue Listening resume with auto-seek on PLAYING, Library search, chapter jump, -15s/+30s seek, 30s/pause sync, and stop close for standard User', async () => {
    vi.useFakeTimers();
    useSettingsStore.setState({ audiobookshelfEnabled: true });
    const onCommand = vi.fn();
    const apiLog: Array<{ url: string; method: string; body?: unknown }> = [];

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      apiLog.push({ url, method, body });

      if (url === '/api/audiobookshelf/state') {
        return mockJsonResponse({ activeSessions: {} });
      }
      if (url === '/api/audiobookshelf/api/me/items-in-progress') {
        return mockJsonResponse({
          libraryItems: [
            {
              id: 'li_dune',
              media: {
                duration: 7200,
                metadata: { title: 'Dune', authorName: 'Frank Herbert' },
              },
              userMediaProgress: {
                currentTime: 642.8,
                duration: 7200,
                progress: 0.089,
                lastUpdate: 1700000000000,
              },
            },
          ],
        });
      }
      if (url === '/api/audiobookshelf/api/libraries') {
        return mockJsonResponse({
          libraries: [{ id: 'lib_books', name: 'Audiobooks', mediaType: 'book' }],
        });
      }
      if (url.startsWith('/api/audiobookshelf/api/libraries/lib_books/items')) {
        return mockJsonResponse({
          results: [
            {
              id: 'li_hobbit',
              media: {
                duration: 5400,
                metadata: { title: 'The Hobbit', authorName: 'J.R.R. Tolkien' },
              },
            },
          ],
        });
      }
      if (url.startsWith('/api/audiobookshelf/api/libraries/lib_books/search?q=hobbit')) {
        return mockJsonResponse({
          book: [
            {
              libraryItem: {
                id: 'li_hobbit',
                media: {
                  duration: 5400,
                  metadata: { title: 'The Hobbit', authorName: 'J.R.R. Tolkien' },
                },
              },
            },
          ],
        });
      }
      if (url === '/api/audiobookshelf/play') {
        return mockJsonResponse({
          sessionId: 'sess_alex_1',
          itemId: 'li_dune',
          username: 'alex',
          title: 'Dune',
          author: 'Frank Herbert',
          duration: 7200,
          currentTime: 642.8,
          chapters: [
            { id: 0, start: 0, end: 1800, title: 'Book One' },
            { id: 1, start: 1800, end: 4200, title: 'MuadDib' },
            { id: 2, start: 4200, end: 7200, title: 'The Prophet' },
          ],
          coverUrl: '/api/audiobookshelf/api/items/li_dune/cover?width=300',
        });
      }
      if (url.includes('/cover')) {
        return mockJsonResponse({}, 404);
      }
      if (url.includes('/api/session/sess_alex_1/')) {
        return mockJsonResponse({ ok: true });
      }
      return mockJsonResponse({}, 404);
    }) as unknown as typeof fetch;

    const getDev = () => useDeviceStore.getState().devices.wz_NestAudio;
    root = createRoot(container);
    await act(async () => {
      root!.render(<MultimediaWidget device={getDev()} onCommand={onCommand} />);
    });

    // Open Audiobookshelf drawer
    const absBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.includes('Audiobookshelf')
    );
    await act(async () => {
      absBtn!.click();
    });
    await act(async () => {
      await flushMicrotasks();
    });

    // Continue Listening card renders book, author, progress, and 1-click resume
    expect(container.textContent).toContain('Dune');
    expect(container.textContent).toContain('Frank Herbert');
    expect(container.textContent).toContain('9%');

    // Switch to Library & Search tab and verify debounced search
    const libTab = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button[role="tab"]')
    ).find((b) => b.textContent?.includes('Library'));
    await act(async () => {
      libTab!.click();
    });
    await act(async () => {
      await flushMicrotasks();
    });
    expect(container.textContent).toContain('The Hobbit');

    const searchInput = container.querySelector<HTMLInputElement>(
      'input[aria-label="Search Audiobookshelf library"]'
    )!;
    await act(async () => {
      setInputValue(searchInput, 'hobbit');
    });
    await act(async () => {
      vi.advanceTimersByTime(350);
    });
    await act(async () => {
      await flushMicrotasks();
    });
    expect(
      apiLog.some((c) => c.url.includes('/libraries/lib_books/search?q=hobbit'))
    ).toBe(true);

    // Switch back to Continue Listening and click Resume on Dune
    const contTab = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button[role="tab"]')
    ).find((b) => b.textContent?.includes('Continue Listening'));
    await act(async () => {
      contTab!.click();
    });
    await act(async () => {
      await flushMicrotasks();
    });

    const resumeBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Resume Dune"]'
    )!;
    await act(async () => {
      resumeBtn.click();
    });
    await act(async () => {
      await flushMicrotasks();
    });

    // Dispatched POST /api/audiobookshelf/play with logged-in user `alex`
    const playReq = apiLog.find((c) => c.url === '/api/audiobookshelf/play');
    expect(playReq?.body).toEqual({
      itemId: 'li_dune',
      castDevice: 'wz_NestAudio',
      username: 'alex',
      startTime: 642.8,
    });

    // Simulate Cast device transitioning to PLAYING -> triggers single auto-seek to Math.floor(642.8) = 642
    await act(async () => {
      useDeviceStore.getState().updateReading('wz_NestAudio', 'mediaPlayerState', 'PLAYING');
      useDeviceStore.getState().updateReading('wz_NestAudio', 'current_time', '642');
      root!.render(<MultimediaWidget device={getDev()} onCommand={onCommand} />);
    });
    expect(onCommand).toHaveBeenCalledWith('wz_NestAudio', 'seek', '642');

    // Relative seek buttons (-15s and +30s) calculate from live `current_time`
    const back15 = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Seek back 15 seconds"]'
    )!;
    const fwd30 = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Seek forward 30 seconds"]'
    )!;
    await act(async () => {
      back15.click();
    });
    expect(onCommand).toHaveBeenCalledWith('wz_NestAudio', 'seek', '627');
    await act(async () => {
      fwd30.click();
    });
    expect(onCommand).toHaveBeenCalledWith('wz_NestAudio', 'seek', '672');

    // Chapters tab automatically opened -> click chapter 2 ("MuadDib" @ 1800s) -> seek 1800 + immediate sync
    const chapterBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button.abs-chapter-row')
    ).find((b) => b.textContent?.includes('MuadDib'))!;
    await act(async () => {
      chapterBtn.click();
    });
    await act(async () => {
      await flushMicrotasks();
    });
    expect(onCommand).toHaveBeenCalledWith('wz_NestAudio', 'seek', '1800');
    expect(
      apiLog.some(
        (c) =>
          c.url === '/api/audiobookshelf/api/session/sess_alex_1/sync' &&
          (c.body as { currentTime?: number })?.currentTime === 1800
      )
    ).toBe(true);

    // Advance 30s while PLAYING -> periodic sync fires
    const syncsBeforeInterval = apiLog.filter((c) =>
      c.url.endsWith('/sync')
    ).length;
    await act(async () => {
      useDeviceStore.getState().updateReading('wz_NestAudio', 'current_time', '1830');
      root!.render(<MultimediaWidget device={getDev()} onCommand={onCommand} />);
    });
    await act(async () => {
      vi.advanceTimersByTime(30_000);
      await flushMicrotasks();
    });
    const syncsAfterInterval = apiLog.filter((c) =>
      c.url.endsWith('/sync')
    ).length;
    expect(syncsAfterInterval).toBeGreaterThan(syncsBeforeInterval);

    // Transition to PAUSED -> immediate sync with live position
    await act(async () => {
      useDeviceStore.getState().updateReading('wz_NestAudio', 'current_time', '1845');
      useDeviceStore.getState().updateReading('wz_NestAudio', 'mediaPlayerState', 'PAUSED');
      root!.render(<MultimediaWidget device={getDev()} onCommand={onCommand} />);
    });
    await act(async () => {
      await flushMicrotasks();
    });
    expect(
      apiLog.some(
        (c) =>
          c.url.endsWith('/sync') &&
          (c.body as { currentTime?: number })?.currentTime === 1845
      )
    ).toBe(true);

    // Click explicit Stop -> dispatches FHEM stop, calls /session/:id/close, and clears Zustand state
    const stopBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Stop"]')!;
    await act(async () => {
      stopBtn.click();
    });
    await act(async () => {
      await flushMicrotasks();
    });
    expect(onCommand).toHaveBeenCalledWith('wz_NestAudio', 'state', 'stop');
    expect(
      apiLog.some(
        (c) =>
          c.url === '/api/audiobookshelf/api/session/sess_alex_1/close' &&
          (c.body as { castDevice?: string })?.castDevice === 'wz_NestAudio'
      )
    ).toBe(true);
    expect(useAudiobookshelfStore.getState().activeSessions.wz_NestAudio).toBeUndefined();
  });

  it('hydrates and clears cross-session retained MQTT ABS state strictly without secret fields', () => {
    const topic = buildAbsStateTopic('fhem', 'wz_NestAudio');
    expect(topic).toBe('fhem/_homepulse/state/abs/wz_NestAudio');
    expect(parseAbsStateTopic(topic, 'fhem')).toBe('wz_NestAudio');

    useAudiobookshelfStore.getState().applyRemoteSession(
      'wz_NestAudio',
      JSON.stringify({
        sessionId: 'sess_remote_9',
        itemId: 'li_foundation',
        username: 'admin',
        title: 'Foundation',
        author: 'Isaac Asimov',
        duration: 28800,
        chapters: [{ id: 0, start: 0, end: 3600, title: 'The Psychohistorians' }],
        lastSyncedTime: 900,
        lastSyncedAt: 1700000000000,
        token: 'SHOULD_NEVER_ENTER_STORE',
        castUrl: 'http://abs/stream?token=SHOULD_NEVER_ENTER_STORE',
      })
    );

    const stored = useAudiobookshelfStore.getState().activeSessions.wz_NestAudio;
    expect(stored).toMatchObject({
      sessionId: 'sess_remote_9',
      itemId: 'li_foundation',
      username: 'admin',
      title: 'Foundation',
      author: 'Isaac Asimov',
      duration: 28800,
      lastSyncedTime: 900,
    });
    expect(JSON.stringify(stored)).not.toContain('SHOULD_NEVER_ENTER_STORE');

    // Empty retained payload clears the active session
    useAudiobookshelfStore.getState().applyRemoteSession('wz_NestAudio', '');
    expect(useAudiobookshelfStore.getState().activeSessions.wz_NestAudio).toBeUndefined();
  });

  it('supports Podcast library episode browsing, explicit episode playback, and Podcast Continue Listening resume', async () => {
    useSettingsStore.setState({ audiobookshelfEnabled: true });
    const apiLog: Array<{ url: string; method: string; body?: unknown }> = [];

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      apiLog.push({ url, method, body });

      if (url === '/api/audiobookshelf/state') {
        return mockJsonResponse({ activeSessions: {} });
      }
      if (url === '/api/audiobookshelf/api/me/items-in-progress') {
        return mockJsonResponse({
          libraryItems: [
            {
              id: 'li_lnp',
              mediaType: 'podcast',
              media: {
                metadata: { title: 'Logbuch Netzpolitik', author: 'Tim Pritlove' },
              },
              recentEpisode: {
                id: 'ep_500',
                title: 'LNP500 Jubiläum',
                audioFile: { duration: 3600 },
              },
              progressLastUpdate: 1700000000000,
            },
          ],
        });
      }
      if (url === '/api/audiobookshelf/api/libraries') {
        return mockJsonResponse({
          libraries: [{ id: 'lib_pods', name: 'Podcasts', mediaType: 'podcast' }],
        });
      }
      if (url.startsWith('/api/audiobookshelf/api/libraries/lib_pods/items')) {
        return mockJsonResponse({
          results: [
            {
              id: 'li_lnp',
              mediaType: 'podcast',
              media: {
                numEpisodes: 2,
                metadata: { title: 'Logbuch Netzpolitik', author: 'Tim Pritlove' },
              },
            },
          ],
        });
      }
      if (url === '/api/audiobookshelf/api/items/li_lnp?expanded=1') {
        return mockJsonResponse({
          id: 'li_lnp',
          mediaType: 'podcast',
          media: {
            metadata: { title: 'Logbuch Netzpolitik', author: 'Tim Pritlove' },
            episodes: [
              {
                id: 'ep_500',
                title: 'LNP500 Jubiläum',
                publishedAt: 1700000000000,
                duration: 3600,
                audioFile: { ino: '10', duration: 3600 },
              },
              {
                id: 'ep_501',
                title: 'LNP501 Nachlese',
                publishedAt: 1710000000000,
                duration: 2700,
                audioFile: { ino: '11', duration: 2700 },
              },
              {
                id: 'ep_missing',
                title: 'Not Downloaded',
                publishedAt: 1720000000000,
              },
            ],
          },
        });
      }
      if (url === '/api/audiobookshelf/play') {
        const reqBody = body as { episodeId?: string };
        return mockJsonResponse({
          sessionId: `sess_${reqBody.episodeId || 'auto'}`,
          itemId: 'li_lnp',
          episodeId: reqBody.episodeId || 'ep_501',
          username: 'alex',
          title: reqBody.episodeId === 'ep_500' ? 'LNP500 Jubiläum' : 'LNP501 Nachlese',
          author: 'Tim Pritlove',
          duration: 2700,
          currentTime: 320,
          chapters: [],
          coverUrl: '/api/audiobookshelf/api/items/li_lnp/cover?width=300',
        });
      }
      return mockJsonResponse({}, 404);
    }) as unknown as typeof fetch;

    const castDev = useDeviceStore.getState().devices.wz_NestAudio;
    root = createRoot(container);
    await act(async () => {
      root!.render(<MultimediaWidget device={castDev} onCommand={vi.fn()} />);
    });

    const absBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.includes('Audiobookshelf')
    )!;
    await act(async () => {
      absBtn.click();
    });
    await act(async () => {
      await flushMicrotasks();
    });

    // Continue Listening displays the podcast episode title and show/author
    expect(container.textContent).toContain('LNP500 Jubiläum');
    expect(container.textContent).toContain('Logbuch Netzpolitik · Tim Pritlove');

    const resumeEpBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Resume LNP500 Jubiläum"]'
    )!;
    await act(async () => {
      resumeEpBtn.click();
    });
    await act(async () => {
      await flushMicrotasks();
    });

    // Dispatches episodeId without overriding ABS progress with startTime: 0
    const resumePlayCall = apiLog.find((c) => c.url === '/api/audiobookshelf/play');
    expect(resumePlayCall?.body).toEqual({
      itemId: 'li_lnp',
      episodeId: 'ep_500',
      castDevice: 'wz_NestAudio',
      username: 'alex',
    });

    // Switch to Library & Search tab -> open Podcast episodes list -> play LNP501
    const libTab = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button[role="tab"]')
    ).find((b) => b.textContent?.includes('Library'))!;
    await act(async () => {
      libTab.click();
    });
    await act(async () => {
      await flushMicrotasks();
    });

    expect(container.textContent).toContain('Logbuch Netzpolitik');
    expect(container.textContent).toContain('2 ep.');

    const episodesBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Episodes of Logbuch Netzpolitik"]'
    )!;
    await act(async () => {
      episodesBtn.click();
    });
    await act(async () => {
      await flushMicrotasks();
    });

    expect(container.textContent).toContain('LNP501 Nachlese');
    expect(container.textContent).not.toContain('Not Downloaded');

    const playEp501Btn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Play LNP501 Nachlese"]'
    )!;
    await act(async () => {
      playEp501Btn.click();
    });
    await act(async () => {
      await flushMicrotasks();
    });

    const playCalls = apiLog.filter((c) => c.url === '/api/audiobookshelf/play');
    expect(playCalls[playCalls.length - 1]?.body).toEqual({
      itemId: 'li_lnp',
      episodeId: 'ep_501',
      castDevice: 'wz_NestAudio',
      username: 'alex',
    });

    // Clicking Stop while the Audiobookshelf drawer is open must NOT re-fetch
    // /api/audiobookshelf/state to resurrect the session, and must pass itemId/episodeId
    const stateCallsBeforeStop = apiLog.filter(
      (c) => c.url === '/api/audiobookshelf/state'
    ).length;
    const stopBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Stop"]')!;
    await act(async () => {
      stopBtn.click();
    });
    await act(async () => {
      await flushMicrotasks();
    });

    expect(
      apiLog.filter((c) => c.url === '/api/audiobookshelf/state').length
    ).toBe(stateCallsBeforeStop);
    const closeCall = apiLog.find((c) => c.url.endsWith('/close'));
    expect(closeCall?.body).toMatchObject({
      castDevice: 'wz_NestAudio',
      itemId: 'li_lnp',
      episodeId: 'ep_501',
    });
    expect(useAudiobookshelfStore.getState().activeSessions.wz_NestAudio).toBeUndefined();
    expect(container.textContent).not.toContain('Audiobookshelf session close error');
  });
});
