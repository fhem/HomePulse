// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import {
  buildAbsPlayRequestBody,
  buildAbsStateTopic,
  buildCastStreamUrl,
  extractAbsStreamContentUrl,
  isMultiFileAudiobook,
  isPodcastItem,
  parseAbsUserTokensList,
  redactSecret,
  resolveAbsUserToken,
  resolvePodcastEpisode,
  validateAbsProxyRoute,
} from './audiobookshelf.mjs';
import { createAuthHelperHandler } from './auth-helper.mjs';

function makeBasicAuth(username, password) {
  return `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`;
}

function createMockRequest({
  method = 'GET',
  url = '/api/audiobookshelf/api/libraries',
  body = null,
  headers = {},
  ip = '10.0.0.9',
}) {
  const chunks =
    body === null
      ? []
      : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8')];
  const req = Readable.from(chunks, { objectMode: false });
  req.method = method;
  req.url = url;
  req.headers = { 'x-real-ip': ip, ...headers };
  req.socket = { remoteAddress: ip };
  return req;
}

function createMockResponse() {
  let statusCode = 0;
  let headers = {};
  const chunks = [];
  const res = {
    headersSent: false,
    writeHead(status, hdrs) {
      statusCode = status;
      headers = hdrs || {};
      this.headersSent = true;
    },
    end(chunk) {
      if (chunk !== undefined && chunk !== null) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
      }
    },
    get result() {
      const buf = Buffer.concat(chunks);
      const text = buf.toString('utf8');
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
      return { status: statusCode, headers, buffer: buf, text, json };
    },
  };
  return res;
}

function makeMockFetchResponse({
  status = 200,
  body = {},
  headers = { 'content-type': 'application/json' },
  binaryBuffer = null,
}) {
  const hdrMap = new Map(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)])
  );
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (k) => hdrMap.get(String(k).toLowerCase()) ?? null,
      forEach: (cb) => {
        for (const [k, v] of hdrMap.entries()) cb(v, k);
      },
    },
    json: async () => body,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
    arrayBuffer: async () => {
      const b = binaryBuffer || Buffer.from('img-bytes');
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    },
  };
}

describe('Audiobookshelf server proxy & Cast playback dispatch (server/audiobookshelf.mjs)', () => {
  it('resolves per-user ABS tokens with strict 3-tier precedence and secret file priority', () => {
    const parsed = parseAbsUserTokensList('Admin:tok-admin, alex:tok-alex\n# comment\nsara:tok:with:colon');
    expect(parsed.get('admin')).toBe('tok-admin');
    expect(parsed.get('alex')).toBe('tok-alex');
    expect(parsed.get('sara')).toBe('tok:with:colon');

    const env = {
      HOMEPULSE_ABS_USER_TOKENS: 'admin:env-admin-tok,alex:env-alex-tok',
      HOMEPULSE_ABS_TOKEN_MIKE: 'env-mike-tok',
      HOMEPULSE_ABS_TOKEN_ALEX: 'env-alex-lower-prio',
      HOMEPULSE_ABS_API_KEY: 'fallback-key',
    };
    const readFile = (p) =>
      p === '/run/secrets/homepulse_abs_user_tokens'
        ? 'alex:secret-file-alex-tok\n'
        : null;

    // Tier 1 secret file overrides env var & HOMEPULSE_ABS_TOKEN_<USERNAME>
    expect(resolveAbsUserToken('Alex', env, readFile)).toEqual({
      token: 'secret-file-alex-tok',
      source: 'user_tokens',
    });
    // Tier 1 env var
    expect(resolveAbsUserToken('ADMIN', env, readFile)).toEqual({
      token: 'env-admin-tok',
      source: 'user_tokens',
    });
    // Tier 2 HOMEPULSE_ABS_TOKEN_<USERNAME> (case-insensitive)
    expect(resolveAbsUserToken('mike', env, readFile)).toEqual({
      token: 'env-mike-tok',
      source: 'env_user',
    });
    // Tier 3 optional fallback HOMEPULSE_ABS_API_KEY
    expect(resolveAbsUserToken('guest', env, readFile)).toEqual({
      token: 'fallback-key',
      source: 'fallback_api_key',
    });
    // No fallback configured -> returns null
    expect(
      resolveAbsUserToken('guest', { HOMEPULSE_ABS_USER_TOKENS: 'alex:tok-a' }, () => null)
    ).toBeNull();
  });

  it('validates allowed ABS proxy paths and rejects path traversal or admin ABS endpoints', () => {
    expect(validateAbsProxyRoute('GET', '/api/audiobookshelf/api/me/items-in-progress').ok).toBe(true);
    expect(validateAbsProxyRoute('GET', '/api/audiobookshelf/api/libraries').ok).toBe(true);
    expect(validateAbsProxyRoute('GET', '/api/audiobookshelf/api/libraries/lib_1/items?limit=50').ok).toBe(true);
    expect(validateAbsProxyRoute('GET', '/api/audiobookshelf/api/libraries/lib_1/search?q=dune').ok).toBe(true);
    expect(validateAbsProxyRoute('GET', '/api/audiobookshelf/api/items/li_123?expanded=1').ok).toBe(true);
    expect(validateAbsProxyRoute('GET', '/api/audiobookshelf/api/items/li_123/cover?width=300')).toMatchObject({
      ok: true,
      binary: true,
    });
    expect(validateAbsProxyRoute('POST', '/api/audiobookshelf/api/session/sess_1/sync').ok).toBe(true);
    expect(validateAbsProxyRoute('POST', '/api/audiobookshelf/api/session/sess_1/close').ok).toBe(true);

    // Disallowed ABS admin endpoints, traversal, and methods
    expect(validateAbsProxyRoute('GET', '/api/audiobookshelf/api/users').ok).toBe(false);
    expect(validateAbsProxyRoute('GET', '/api/audiobookshelf/api/items/../users').ok).toBe(false);
    expect(validateAbsProxyRoute('DELETE', '/api/audiobookshelf/api/items/li_123')).toMatchObject({
      ok: false,
      status: 405,
    });

    // Helper checks for Direct Play vs HLS transcode & podcasts
    expect(isMultiFileAudiobook({ media: { audioFiles: [{ ino: '1' }] } })).toBe(false);
    expect(isMultiFileAudiobook({ media: { audioFiles: [{ ino: '1' }, { ino: '2' }] } })).toBe(true);
    expect(isPodcastItem({ mediaType: 'podcast', media: { episodes: [] } })).toBe(true);
    expect(
      isMultiFileAudiobook({
        mediaType: 'podcast',
        media: { episodes: [{ id: 'ep1', audioFile: { ino: '1' } }] },
      })
    ).toBe(false);
    expect(
      resolvePodcastEpisode({
        mediaType: 'podcast',
        media: {
          episodes: [
            { id: 'ep_old', publishedAt: 1000, audioFile: { ino: '1' } },
            { id: 'ep_new', publishedAt: 2000, audioFile: { ino: '2' } },
            { id: 'ep_nodl', publishedAt: 3000 },
          ],
        },
      })
    ).toMatchObject({ ok: true, episode: { id: 'ep_new' } });
    expect(buildAbsPlayRequestBody({ castDevice: 'wz_Nest', multiFile: false })).toMatchObject({
      forceDirectPlay: false,
      forceTranscode: false,
    });
    expect(buildAbsPlayRequestBody({ castDevice: 'wz_Nest', multiFile: true })).toMatchObject({
      forceTranscode: true,
    });
    expect(
      extractAbsStreamContentUrl(
        { audioTracks: [{ contentUrl: '/hls/s1/output.m3u8' }] },
        true
      )
    ).toBe('/hls/s1/output.m3u8');
    expect(
      buildCastStreamUrl('http://192.168.1.50:13378/', '/public/session/s1/track/1', 'secret-tok-123')
    ).toBe('http://192.168.1.50:13378/public/session/s1/track/1?token=secret-tok-123');
    expect(redactSecret('Failed url=http://abs/t?token=secret-tok-123', 'secret-tok-123')).not.toContain(
      'secret-tok-123'
    );
  });

  it('disables all Audiobookshelf endpoints and returns audiobookshelfEnabled=false when HOMEPULSE_ABS_ENABLED=false', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hp-abs-off-'));
    try {
      const handler = createAuthHelperHandler({
        env: {
          HOMEPULSE_MQTT_TOPIC_PREFIX: 'fhem',
          HOMEPULSE_ABS_ENABLED: 'false',
        },
        readSecretFile: () => null,
        publicConfigFile: path.join(tmpDir, 'public-config.json'),
      });

      const pubRes = createMockResponse();
      await handler(createMockRequest({ method: 'GET', url: '/api/public-config' }), pubRes);
      expect(pubRes.result.status).toBe(200);
      expect(pubRes.result.json.audiobookshelfEnabled).toBe(false);

      const absRes = createMockResponse();
      await handler(
        createMockRequest({
          method: 'GET',
          url: '/api/audiobookshelf/api/libraries',
          headers: { authorization: makeBasicAuth('alex', 'pw') },
        }),
        absRes
      );
      expect(absRes.result.status).toBe(404);
      expect(absRes.result.json.code).toBe('AUDIOBOOKSHELF_DISABLED');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('enforces anti-spoofing, RBAC, zero secret leakage, Direct Play vs HLS, CSRF dispatch, and MQTT retained state', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hp-abs-on-'));
    const publishedMqtt = [];
    const fetchCalls = [];
    const ALEX_TOKEN = 'eyJ_SUPER_SECRET_ALEX_TOKEN_999';
    const ADMIN_TOKEN = 'eyJ_SUPER_SECRET_ADMIN_TOKEN_777';

    const mockFetch = vi.fn(async (url, opts = {}) => {
      fetchCalls.push({ url: String(url), opts });
      const u = String(url);

      // Internal FHEM proxy CSRF probe & command dispatch
      if (u === 'http://127.0.0.1:8080/fhem?XHR=1') {
        return makeMockFetchResponse({
          status: 200,
          body: '',
          headers: { 'x-fhem-csrftoken': 'csrf_42' },
        });
      }
      if (u.startsWith('http://127.0.0.1:8080/fhem?cmd=')) {
        return makeMockFetchResponse({ status: 200, body: '' });
      }

      // Single-file .m4b audiobook
      if (u === 'http://abs:80/api/items/li_m4b?expanded=1') {
        return makeMockFetchResponse({
          status: 200,
          body: {
            id: 'li_m4b',
            media: {
              duration: 7200,
              audioFiles: [{ ino: '1', metadata: { filename: 'dune.m4b' } }],
              metadata: { title: 'Dune', authorName: 'Frank Herbert' },
              chapters: [
                { id: 0, start: 0, end: 1800, title: 'Book One' },
                { id: 1, start: 1800, end: 7200, title: 'MuadDib' },
              ],
            },
            userMediaProgress: { currentTime: 642 },
          },
        });
      }
      if (u === 'http://abs:80/api/items/li_m4b/play') {
        return makeMockFetchResponse({
          status: 200,
          body: {
            id: 'sess_m4b_1',
            libraryItemId: 'li_m4b',
            displayTitle: 'Dune',
            displayAuthor: 'Frank Herbert',
            duration: 7200,
            currentTime: 642,
            chapters: [
              { id: 0, start: 0, end: 1800, title: 'Book One' },
              { id: 1, start: 1800, end: 7200, title: 'MuadDib' },
            ],
            audioTracks: [{ contentUrl: '/public/session/sess_m4b_1/track/1' }],
          },
        });
      }

      // Multi-file .mp3 audiobook
      if (u === 'http://abs:80/api/items/li_mp3multi?expanded=1') {
        return makeMockFetchResponse({
          status: 200,
          body: {
            id: 'li_mp3multi',
            media: {
              duration: 5400,
              audioFiles: [
                { ino: '1', metadata: { filename: '01.mp3' } },
                { ino: '2', metadata: { filename: '02.mp3' } },
              ],
              metadata: { title: 'The Hobbit', authorName: 'J.R.R. Tolkien' },
              chapters: [
                { id: 0, start: 0, end: 2700, title: 'An Unexpected Party' },
                { id: 1, start: 2700, end: 5400, title: 'Roast Mutton' },
              ],
            },
          },
        });
      }
      if (u === 'http://abs:80/api/items/li_mp3multi/play') {
        return makeMockFetchResponse({
          status: 200,
          body: {
            id: 'sess_hls_2',
            libraryItemId: 'li_mp3multi',
            displayTitle: 'The Hobbit',
            displayAuthor: 'J.R.R. Tolkien',
            duration: 5400,
            currentTime: 0,
            chapters: [
              { id: 0, start: 0, end: 2700, title: 'An Unexpected Party' },
              { id: 1, start: 2700, end: 5400, title: 'Roast Mutton' },
            ],
            audioTracks: [{ contentUrl: '/hls/sess_hls_2/output.m3u8' }],
          },
        });
      }
      if (u === 'http://abs:80/hls/sess_hls_2/output.m3u8') {
        return makeMockFetchResponse({
          status: 200,
          body: '#EXTM3U\n#EXT-X-VERSION:3\n',
          headers: { 'content-type': 'application/vnd.apple.mpegurl' },
        });
      }

      if (u === 'http://abs:80/api/me/items-in-progress') {
        return makeMockFetchResponse({
          status: 200,
          body: {
            libraryItems: [
              { id: 'li_m4b', media: { metadata: { title: 'Dune' } } },
            ],
          },
          headers: {
            'content-type': 'application/json',
            'set-cookie': 'secret-cookie=must-strip',
          },
        });
      }

      if (u === 'http://abs:80/api/items/li_m4b/cover?width=300') {
        return makeMockFetchResponse({
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
          binaryBuffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
        });
      }

      if (u.includes('/api/session/')) {
        return makeMockFetchResponse({ status: 200, body: { ok: true } });
      }

      return makeMockFetchResponse({ status: 404, body: { error: 'not found' } });
    });

    try {
      const handler = createAuthHelperHandler({
        env: {
          HOMEPULSE_MQTT_TOPIC_PREFIX: 'fhem',
          HOMEPULSE_ABS_ENABLED: 'true',
          HOMEPULSE_ABS_URL: 'http://abs:80',
          HOMEPULSE_ABS_CAST_URL: 'http://192.168.1.50:13378',
          HOMEPULSE_ABS_USER_TOKENS: `admin:${ADMIN_TOKEN}`,
          HOMEPULSE_ABS_TOKEN_ALEX: ALEX_TOKEN,
          HOMEPULSE_DYNSEC_ADMIN_USER: 'admin',
          HOMEPULSE_DYNSEC_ADMIN_PASSWORD: 'admin-dynsec-password',
        },
        readSecretFile: () => null,
        publicConfigFile: path.join(tmpDir, 'public-config.json'),
        fetchSharedConfig: vi.fn(async () => null),
        verifyCredentials: vi.fn(async ({ username, password }) => ({
          ok:
            (username === 'alex' && password === 'alexPass1') ||
            (username === 'unmapped' && password === 'unmappedPass1') ||
            (username === 'admin' && password === 'adminPass1'),
        })),
        verifyAdminCredentials: vi.fn(async ({ username, password }) =>
          username === 'admin' && password === 'adminPass1'
            ? { ok: true, isAdmin: true }
            : { ok: false, reason: 'forbidden' }
        ),
        fetchRetainedTopic: vi.fn(async ({ topic }) => {
          if (topic === 'fhem/_homepulse/set/profile/alex') {
            return JSON.stringify({
              username: 'alex',
              role: 'User',
              enabled: true,
              assignedRooms: ['Wohnzimmer'],
              assignedDevices: [],
            });
          }
          return null;
        }),
        fetchDeviceRooms: vi.fn(async ({ deviceName }) =>
          deviceName === 'wz_NestAudio' ? ['Wohnzimmer'] : ['Schlafzimmer']
        ),
        publishRetainedTopic: vi.fn(async (entry) => {
          publishedMqtt.push(entry);
          return { ok: true };
        }),
        absFetchImpl: mockFetch,
      });

      // 1. /api/public-config advertises audiobookshelfEnabled=true
      const pubRes = createMockResponse();
      await handler(createMockRequest({ method: 'GET', url: '/api/public-config' }), pubRes);
      expect(pubRes.result.status).toBe(200);
      expect(pubRes.result.json.audiobookshelfEnabled).toBe(true);

      // 2. Unmapped user receives 403 ABS_TOKEN_NOT_CONFIGURED
      const unmappedRes = createMockResponse();
      await handler(
        createMockRequest({
          method: 'GET',
          url: '/api/audiobookshelf/api/me/items-in-progress',
          headers: { authorization: makeBasicAuth('unmapped', 'unmappedPass1') },
        }),
        unmappedRes
      );
      expect(unmappedRes.result.status).toBe(403);
      expect(unmappedRes.result.json).toEqual({
        error: 'ABS_TOKEN_NOT_CONFIGURED',
        username: 'unmapped',
      });

      // 3. Proxied Continue Listening injects Alex's ABS token server-side & strips client auth / set-cookie
      const progRes = createMockResponse();
      await handler(
        createMockRequest({
          method: 'GET',
          url: '/api/audiobookshelf/api/me/items-in-progress',
          headers: { authorization: makeBasicAuth('alex', 'alexPass1') },
        }),
        progRes
      );
      expect(progRes.result.status).toBe(200);
      expect(progRes.result.headers['set-cookie']).toBeUndefined();
      expect(progRes.result.text).not.toContain(ALEX_TOKEN);
      const upstreamCall = fetchCalls.find((c) => c.url.includes('items-in-progress'));
      expect(upstreamCall.opts.headers.Authorization).toBe(`Bearer ${ALEX_TOKEN}`);

      // 4. Proxied binary cover image
      const coverRes = createMockResponse();
      await handler(
        createMockRequest({
          method: 'GET',
          url: '/api/audiobookshelf/api/items/li_m4b/cover?width=300',
          headers: { authorization: makeBasicAuth('alex', 'alexPass1') },
        }),
        coverRes
      );
      expect(coverRes.result.status).toBe(200);
      expect(coverRes.result.headers['content-type']).toBe('image/jpeg');
      expect(coverRes.result.buffer).toEqual(Buffer.from([0xff, 0xd8, 0xff, 0xe0]));

      // 5. Anti-spoofing: Alex cannot spoof username="admin"
      const spoofRes = createMockResponse();
      await handler(
        createMockRequest({
          method: 'POST',
          url: '/api/audiobookshelf/play',
          headers: { authorization: makeBasicAuth('alex', 'alexPass1') },
          body: { itemId: 'li_m4b', castDevice: 'wz_NestAudio', username: 'admin' },
        }),
        spoofRes
      );
      expect(spoofRes.result.status).toBe(403);
      expect(spoofRes.result.json.code).toBe('USER_MISMATCH');

      // 6. RBAC: Alex cannot control Cast device in unassigned room Schlafzimmer
      const deniedDevRes = createMockResponse();
      await handler(
        createMockRequest({
          method: 'POST',
          url: '/api/audiobookshelf/play',
          headers: { authorization: makeBasicAuth('alex', 'alexPass1') },
          body: { itemId: 'li_m4b', castDevice: 'sz_NestMini', username: 'alex' },
        }),
        deniedDevRes
      );
      expect(deniedDevRes.result.status).toBe(403);
      expect(deniedDevRes.result.json.code).toBe('DEVICE_ACCESS_DENIED');

      // 7. Single-file .m4b Direct Play by Alex on permitted Cast device wz_NestAudio
      const playM4bRes = createMockResponse();
      await handler(
        createMockRequest({
          method: 'POST',
          url: '/api/audiobookshelf/play',
          headers: { authorization: makeBasicAuth('alex', 'alexPass1') },
          body: { itemId: 'li_m4b', castDevice: 'wz_NestAudio', username: 'alex' },
        }),
        playM4bRes
      );
      expect(playM4bRes.result.status).toBe(200);
      expect(playM4bRes.result.json).toEqual({
        sessionId: 'sess_m4b_1',
        itemId: 'li_m4b',
        username: 'alex',
        title: 'Dune',
        author: 'Frank Herbert',
        duration: 7200,
        currentTime: 642,
        chapters: [
          { id: 0, start: 0, end: 1800, title: 'Book One' },
          { id: 1, start: 1800, end: 7200, title: 'MuadDib' },
        ],
        coverUrl: '/api/audiobookshelf/api/items/li_m4b/cover?width=300',
      });
      // Zero secret exposure in response body & headers
      expect(playM4bRes.result.text).not.toContain(ALEX_TOKEN);
      expect(playM4bRes.result.text).not.toContain('192.168.1.50');
      expect(JSON.stringify(playM4bRes.result.headers)).not.toContain(ALEX_TOKEN);

      // Verify ABS /play requested Direct Play (forceTranscode: false)
      const absPlayCall = fetchCalls.find((c) => c.url === 'http://abs:80/api/items/li_m4b/play');
      expect(JSON.parse(absPlayCall.opts.body)).toMatchObject({
        forceDirectPlay: false,
        forceTranscode: false,
      });

      // Verify FHEM Cast dispatch included CSRF token and server-side signed Cast URL
      const fhemPlayCall = fetchCalls.find((c) => c.url.includes('set+wz_NestAudio+play+url'));
      expect(fhemPlayCall).toBeDefined();
      expect(fhemPlayCall.url).toContain('fwcsrf=csrf_42');
      expect(decodeURIComponent(fhemPlayCall.url)).toContain(
        `http://192.168.1.50:13378/public/session/sess_m4b_1/track/1?token=${ALEX_TOKEN}`
      );

      // Verify retained MQTT state published WITHOUT token or Cast URL
      expect(publishedMqtt).toHaveLength(1);
      expect(publishedMqtt[0].topic).toBe(buildAbsStateTopic('fhem', 'wz_NestAudio'));
      expect(publishedMqtt[0].payload).not.toContain(ALEX_TOKEN);
      expect(publishedMqtt[0].payload).not.toContain('192.168.1.50');
      expect(JSON.parse(publishedMqtt[0].payload)).toMatchObject({
        sessionId: 'sess_m4b_1',
        itemId: 'li_m4b',
        username: 'alex',
        title: 'Dune',
      });

      // 8. Multi-file .mp3 by Admin requests HLS transcoding (forceTranscode: true) & .m3u8 URL
      const playHlsRes = createMockResponse();
      await handler(
        createMockRequest({
          method: 'POST',
          url: '/api/audiobookshelf/play',
          headers: { authorization: makeBasicAuth('admin', 'adminPass1') },
          body: { itemId: 'li_mp3multi', castDevice: 'sz_NestMini', username: 'admin' },
        }),
        playHlsRes
      );
      expect(playHlsRes.result.status).toBe(200);
      expect(playHlsRes.result.text).not.toContain(ADMIN_TOKEN);
      const absHlsCall = fetchCalls.find(
        (c) => c.url === 'http://abs:80/api/items/li_mp3multi/play'
      );
      expect(JSON.parse(absHlsCall.opts.body)).toMatchObject({
        forceTranscode: true,
      });
      const fhemHlsCall = fetchCalls.find((c) => c.url.includes('set+sz_NestMini+play+url'));
      expect(decodeURIComponent(fhemHlsCall.url)).toContain(
        `http://192.168.1.50:13378/hls/sess_hls_2/output.m3u8?token=${ADMIN_TOKEN}`
      );

      // 9. Closing session forwards to ABS and clears retained MQTT topic
      const closeRes = createMockResponse();
      await handler(
        createMockRequest({
          method: 'POST',
          url: '/api/audiobookshelf/api/session/sess_m4b_1/close',
          headers: { authorization: makeBasicAuth('alex', 'alexPass1') },
          body: { currentTime: 700, timeListened: 58, duration: 7200 },
        }),
        closeRes
      );
      expect(closeRes.result.status).toBe(200);
      const clearPub = publishedMqtt[publishedMqtt.length - 1];
      expect(clearPub.topic).toBe('fhem/_homepulse/state/abs/wz_NestAudio');
      expect(clearPub.payload).toBe('');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('supports OIDC Bearer JWT verification for /api/audiobookshelf/* endpoints', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hp-abs-oidc-'));
    const OIDC_USER_ABS_TOKEN = 'abs_oidc_secret_sara_555';
    const absCalls = [];

    try {
      const handler = createAuthHelperHandler({
        env: {
          HOMEPULSE_AUTH_MODE: 'oidc',
          HOMEPULSE_MQTT_TOPIC_PREFIX: 'fhem',
          HOMEPULSE_ABS_ENABLED: 'true',
          HOMEPULSE_ABS_URL: 'http://abs:80',
          HOMEPULSE_ABS_CAST_URL: 'http://192.168.1.50:13378',
          HOMEPULSE_ABS_USER_TOKENS: `sara:${OIDC_USER_ABS_TOKEN}`,
        },
        readSecretFile: () => null,
        publicConfigFile: path.join(tmpDir, 'public-config.json'),
        verifyOidcToken: vi.fn(async (token) =>
          token === 'valid-oidc-jwt'
            ? {
                ok: true,
                identity: {
                  username: 'sara',
                  role: 'User',
                  assignedRooms: ['Wohnzimmer'],
                  assignedDevices: [],
                },
              }
            : { ok: false, status: 401, error: 'Bad JWT' }
        ),
        absFetchImpl: vi.fn(async (url, opts) => {
          absCalls.push({ url: String(url), opts });
          return makeMockFetchResponse({
            status: 200,
            body: { libraries: [{ id: 'lib1', name: 'Audiobooks', mediaType: 'book' }] },
          });
        }),
      });

      const res = createMockResponse();
      await handler(
        createMockRequest({
          method: 'GET',
          url: '/api/audiobookshelf/api/libraries',
          headers: { authorization: 'Bearer valid-oidc-jwt' },
        }),
        res
      );
      expect(res.result.status).toBe(200);
      expect(res.result.json.libraries).toHaveLength(1);
      expect(absCalls[0].opts.headers.Authorization).toBe(
        `Bearer ${OIDC_USER_ABS_TOKEN}`
      );
      expect(res.result.text).not.toContain(OIDC_USER_ABS_TOKEN);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('plays Podcast episodes via /play/:episodeId (explicit & newest auto-select), rejects empty podcasts, verifies HLS readiness, and catches FHEM 200 errors', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hp-abs-pod-'));
    const ALEX_TOKEN = 'eyJ_PODCAST_SECRET_TOKEN_12345';
    const fetchCalls = [];
    let fhemErrorReply = '';

    const mockFetch = vi.fn(async (url, opts = {}) => {
      const u = String(url);
      fetchCalls.push({ url: u, opts });

      if (u === 'http://127.0.0.1:8080/fhem?XHR=1') {
        return makeMockFetchResponse({
          status: 200,
          body: '',
          headers: { 'x-fhem-csrftoken': 'csrf_pod' },
        });
      }
      if (u.startsWith('http://127.0.0.1:8080/fhem?cmd=')) {
        return makeMockFetchResponse({ status: 200, body: fhemErrorReply });
      }

      if (u === 'http://abs:80/api/items/li_pod_1?expanded=1') {
        return makeMockFetchResponse({
          status: 200,
          body: {
            id: 'li_pod_1',
            mediaType: 'podcast',
            media: {
              metadata: { title: 'Tech Talk', author: 'Jane Doe' },
              episodes: [
                {
                  id: 'ep_old',
                  title: 'Older Episode',
                  publishedAt: 1700000000000,
                  duration: 1800,
                  audioFile: { ino: '901', mimeType: 'audio/mpeg' },
                },
                {
                  id: 'ep_new',
                  title: 'Latest Episode',
                  publishedAt: 1710000000000,
                  duration: 2400,
                  audioFile: { ino: '902', mimeType: 'audio/mpeg' },
                },
                {
                  id: 'ep_nodl',
                  title: 'Not Downloaded Yet',
                  publishedAt: 1720000000000,
                },
              ],
            },
          },
        });
      }
      if (u === 'http://abs:80/api/items/li_pod_1/play/ep_new') {
        return makeMockFetchResponse({
          status: 200,
          body: {
            id: 'sess_pod_new',
            libraryItemId: 'li_pod_1',
            episodeId: 'ep_new',
            displayTitle: 'Latest Episode',
            displayAuthor: 'Jane Doe',
            duration: 2400,
            currentTime: 120,
            audioTracks: [{ contentUrl: '/api/items/li_pod_1/file/902' }],
          },
        });
      }
      if (u === 'http://abs:80/api/items/li_pod_1/play/ep_old') {
        return makeMockFetchResponse({
          status: 200,
          body: {
            id: 'sess_pod_old',
            libraryItemId: 'li_pod_1',
            episodeId: 'ep_old',
            displayTitle: 'Older Episode',
            displayAuthor: 'Jane Doe',
            duration: 1800,
            currentTime: 0,
            audioTracks: [{ contentUrl: '/api/items/li_pod_1/file/901' }],
          },
        });
      }
      if (u === 'http://abs:80/api/items/li_pod_empty?expanded=1') {
        return makeMockFetchResponse({
          status: 200,
          body: {
            id: 'li_pod_empty',
            mediaType: 'podcast',
            media: { metadata: { title: 'Empty Show' }, episodes: [] },
          },
        });
      }
      if (u === 'http://abs:80/api/items/li_hls_broken?expanded=1') {
        return makeMockFetchResponse({
          status: 200,
          body: {
            id: 'li_hls_broken',
            mediaType: 'book',
            media: {
              audioFiles: [{ ino: '1' }, { ino: '2' }],
              metadata: { title: 'Broken Multi' },
            },
          },
        });
      }
      if (u === 'http://abs:80/api/items/li_hls_broken/play') {
        return makeMockFetchResponse({
          status: 200,
          body: {
            id: 'sess_hls_broken',
            libraryItemId: 'li_hls_broken',
            audioTracks: [{ contentUrl: '/hls/sess_hls_broken/output.m3u8' }],
          },
        });
      }
      if (u === 'http://abs:80/hls/sess_hls_broken/output.m3u8') {
        return makeMockFetchResponse({
          status: 404,
          body: 'Not Found',
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        });
      }
      return makeMockFetchResponse({ status: 404, body: { error: 'not found' } });
    });

    try {
      const handler = createAuthHelperHandler({
        env: {
          NODE_ENV: 'test',
          HOMEPULSE_MQTT_TOPIC_PREFIX: 'fhem',
          HOMEPULSE_ABS_ENABLED: 'true',
          HOMEPULSE_ABS_URL: 'http://abs:80',
          HOMEPULSE_ABS_CAST_URL: 'https://audiobooks.example.net',
          HOMEPULSE_ABS_TOKEN_ALEX: ALEX_TOKEN,
          HOMEPULSE_DYNSEC_ADMIN_USER: 'admin',
          HOMEPULSE_DYNSEC_ADMIN_PASSWORD: 'admin-dynsec-password',
        },
        readSecretFile: () => null,
        publicConfigFile: path.join(tmpDir, 'public-config.json'),
        fetchSharedConfig: vi.fn(async () => null),
        verifyCredentials: vi.fn(async () => ({ ok: true })),
        verifyAdminCredentials: vi.fn(async () => ({ ok: false })),
        fetchRetainedTopic: vi.fn(async () =>
          JSON.stringify({
            username: 'alex',
            role: 'User',
            enabled: true,
            assignedRooms: ['Wohnzimmer'],
            assignedDevices: [],
          })
        ),
        fetchDeviceRooms: vi.fn(async () => ['Wohnzimmer']),
        publishRetainedTopic: vi.fn(async () => ({ ok: true })),
        absFetchImpl: mockFetch,
      });

      // 1. Podcast without explicit episodeId auto-selects newest playable episode (Direct Play)
      const latestRes = createMockResponse();
      await handler(
        createMockRequest({
          method: 'POST',
          url: '/api/audiobookshelf/play',
          headers: { authorization: makeBasicAuth('alex', 'pw') },
          body: { itemId: 'li_pod_1', castDevice: 'wz_NestAudio', username: 'alex' },
        }),
        latestRes
      );
      expect(latestRes.result.status).toBe(200);
      expect(latestRes.result.json).toMatchObject({
        sessionId: 'sess_pod_new',
        itemId: 'li_pod_1',
        episodeId: 'ep_new',
        title: 'Latest Episode',
        author: 'Jane Doe',
        currentTime: 120,
      });
      expect(latestRes.result.text).not.toContain(ALEX_TOKEN);
      const podLatestPlay = fetchCalls.find(
        (c) => c.url === 'http://abs:80/api/items/li_pod_1/play/ep_new'
      );
      expect(podLatestPlay).toBeDefined();
      expect(JSON.parse(podLatestPlay.opts.body)).toMatchObject({
        forceTranscode: false,
      });
      const fhemPodCall = fetchCalls.find((c) =>
        decodeURIComponent(c.url).includes('/api/items/li_pod_1/file/902')
      );
      expect(fhemPodCall).toBeDefined();

      // 2. Podcast with explicit episodeId dispatches that exact episode
      const explicitRes = createMockResponse();
      await handler(
        createMockRequest({
          method: 'POST',
          url: '/api/audiobookshelf/play',
          headers: { authorization: makeBasicAuth('alex', 'pw') },
          body: {
            itemId: 'li_pod_1',
            episodeId: 'ep_old',
            castDevice: 'wz_NestAudio',
            username: 'alex',
          },
        }),
        explicitRes
      );
      expect(explicitRes.result.status).toBe(200);
      expect(explicitRes.result.json).toMatchObject({
        sessionId: 'sess_pod_old',
        episodeId: 'ep_old',
        title: 'Older Episode',
      });
      expect(
        fetchCalls.some((c) => c.url === 'http://abs:80/api/items/li_pod_1/play/ep_old')
      ).toBe(true);

      // 3. Empty podcast returns 404 ABS_NO_EPISODES cleanly
      const emptyRes = createMockResponse();
      await handler(
        createMockRequest({
          method: 'POST',
          url: '/api/audiobookshelf/play',
          headers: { authorization: makeBasicAuth('alex', 'pw') },
          body: { itemId: 'li_pod_empty', castDevice: 'wz_NestAudio', username: 'alex' },
        }),
        emptyRes
      );
      expect(emptyRes.result.status).toBe(404);
      expect(emptyRes.result.json.code).toBe('ABS_NO_EPISODES');

      // 4. Unready HLS playlist (404 text/plain) returns 502 ABS_HLS_NOT_READY without dispatching to FHEM
      const fhemCountBeforeHls = fetchCalls.filter((c) => c.url.includes('set+wz_NestAudio')).length;
      const brokenHlsRes = createMockResponse();
      await handler(
        createMockRequest({
          method: 'POST',
          url: '/api/audiobookshelf/play',
          headers: { authorization: makeBasicAuth('alex', 'pw') },
          body: { itemId: 'li_hls_broken', castDevice: 'wz_NestAudio', username: 'alex' },
        }),
        brokenHlsRes
      );
      expect(brokenHlsRes.result.status).toBe(502);
      expect(brokenHlsRes.result.json.code).toBe('ABS_HLS_NOT_READY');
      expect(fetchCalls.filter((c) => c.url.includes('set+wz_NestAudio')).length).toBe(
        fhemCountBeforeHls
      );

      // 5. Synchronous FHEM HTTP 200 error reply is caught and redacted
      fhemErrorReply = `Unknown error for url=https://audiobooks.example.net/x?token=${ALEX_TOKEN}`;
      const fhemErrRes = createMockResponse();
      await handler(
        createMockRequest({
          method: 'POST',
          url: '/api/audiobookshelf/play',
          headers: { authorization: makeBasicAuth('alex', 'pw') },
          body: {
            itemId: 'li_pod_1',
            episodeId: 'ep_old',
            castDevice: 'wz_NestAudio',
            username: 'alex',
          },
        }),
        fhemErrRes
      );
      expect(fhemErrRes.result.status).toBe(502);
      expect(fhemErrRes.result.json.code).toBe('FHEM_DISPATCH_FAILED');
      expect(fhemErrRes.result.text).not.toContain(ALEX_TOKEN);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('clears /state immediately on close and handles upstream 404 on /session/:id/close and /sync via PATCH /api/me/progress fallback', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hp-abs-close404-'));
    const ALEX_TOKEN = 'eyJ_CLOSE404_SECRET_TOKEN_987';
    const fetchCalls = [];
    const publishedMqtt = [];
    let stateDuringClose = null;
    let handlerRef = null;

    const mockFetch = vi.fn(async (url, opts = {}) => {
      const u = String(url);
      fetchCalls.push({ url: u, opts });

      if (u === 'http://127.0.0.1:8080/fhem?XHR=1') {
        return makeMockFetchResponse({
          status: 200,
          body: '',
          headers: { 'x-fhem-csrftoken': 'csrf_c404' },
        });
      }
      if (u.startsWith('http://127.0.0.1:8080/fhem?cmd=')) {
        return makeMockFetchResponse({ status: 200, body: '' });
      }
      if (u === 'http://abs:80/api/items/li_pod_1?expanded=1') {
        return makeMockFetchResponse({
          status: 200,
          body: {
            id: 'li_pod_1',
            mediaType: 'podcast',
            media: {
              metadata: { title: 'Tech Talk', author: 'Jane Doe' },
              episodes: [
                {
                  id: 'ep_9',
                  title: 'Episode 9',
                  publishedAt: 1710000000000,
                  duration: 3600,
                  audioFile: { ino: '909', mimeType: 'audio/mpeg' },
                },
              ],
            },
          },
        });
      }
      if (u === 'http://abs:80/api/items/li_pod_1/play/ep_9') {
        return makeMockFetchResponse({
          status: 200,
          body: {
            id: 'sess_ephemeral_1',
            libraryItemId: 'li_pod_1',
            episodeId: 'ep_9',
            displayTitle: 'Episode 9',
            displayAuthor: 'Jane Doe',
            duration: 3600,
            currentTime: 0,
            audioTracks: [{ contentUrl: '/api/items/li_pod_1/file/909' }],
          },
        });
      }
      // Simulate ABS returning 404 Not Found (text/plain) on close/sync for already-expired session
      if (u === 'http://abs:80/api/session/sess_ephemeral_1/close') {
        // Verify /api/audiobookshelf/state is ALREADY cleared while close is in-flight!
        const probeRes = createMockResponse();
        await handlerRef(
          createMockRequest({
            method: 'GET',
            url: '/api/audiobookshelf/state',
            headers: { authorization: makeBasicAuth('alex', 'pw') },
          }),
          probeRes
        );
        stateDuringClose = probeRes.result.json;
        return makeMockFetchResponse({
          status: 404,
          body: 'Not Found',
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        });
      }
      if (u === 'http://abs:80/api/session/sess_ephemeral_1/sync') {
        return makeMockFetchResponse({
          status: 404,
          body: 'Not Found',
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        });
      }
      if (u === 'http://abs:80/api/me/progress/li_pod_1/ep_9') {
        return makeMockFetchResponse({
          status: 200,
          body: 'OK',
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        });
      }
      return makeMockFetchResponse({ status: 404, body: 'Not Found' });
    });

    try {
      const handler = createAuthHelperHandler({
        env: {
          NODE_ENV: 'test',
          HOMEPULSE_MQTT_TOPIC_PREFIX: 'fhem',
          HOMEPULSE_ABS_ENABLED: 'true',
          HOMEPULSE_ABS_URL: 'http://abs:80',
          HOMEPULSE_ABS_CAST_URL: 'https://audiobooks.example.net',
          HOMEPULSE_ABS_TOKEN_ALEX: ALEX_TOKEN,
          HOMEPULSE_DYNSEC_ADMIN_USER: 'admin',
          HOMEPULSE_DYNSEC_ADMIN_PASSWORD: 'admin-dynsec-password',
        },
        readSecretFile: () => null,
        publicConfigFile: path.join(tmpDir, 'public-config.json'),
        fetchSharedConfig: vi.fn(async () => null),
        verifyCredentials: vi.fn(async () => ({ ok: true })),
        verifyAdminCredentials: vi.fn(async () => ({ ok: false })),
        fetchRetainedTopic: vi.fn(async () =>
          JSON.stringify({
            username: 'alex',
            role: 'User',
            enabled: true,
            assignedRooms: ['Wohnzimmer'],
            assignedDevices: [],
          })
        ),
        fetchDeviceRooms: vi.fn(async () => ['Wohnzimmer']),
        publishRetainedTopic: vi.fn(async (entry) => {
          publishedMqtt.push(entry);
          return { ok: true };
        }),
        absFetchImpl: mockFetch,
      });
      handlerRef = handler;

      // Start playback to populate activeSessionsByDevice
      const playRes = createMockResponse();
      await handler(
        createMockRequest({
          method: 'POST',
          url: '/api/audiobookshelf/play',
          headers: { authorization: makeBasicAuth('alex', 'pw') },
          body: {
            itemId: 'li_pod_1',
            episodeId: 'ep_9',
            castDevice: 'wz_NestAudio',
            username: 'alex',
          },
        }),
        playRes
      );
      expect(playRes.result.status).toBe(200);

      // Sync when ABS session expired (404) falls back to PATCH /api/me/progress/li_pod_1/ep_9
      const syncRes = createMockResponse();
      await handler(
        createMockRequest({
          method: 'POST',
          url: '/api/audiobookshelf/api/session/sess_ephemeral_1/sync',
          headers: { authorization: makeBasicAuth('alex', 'pw') },
          body: {
            itemId: 'li_pod_1',
            episodeId: 'ep_9',
            currentTime: 420,
            timeListened: 30,
            duration: 3600,
          },
        }),
        syncRes
      );
      expect(syncRes.result.status).toBe(200);
      expect(syncRes.result.json).toEqual({ ok: true, syncedViaProgress: true });

      // Close when ABS returns 404 clears /state BEFORE upstream finishes, persists progress, and returns 200 idempotently
      const closeRes = createMockResponse();
      await handler(
        createMockRequest({
          method: 'POST',
          url: '/api/audiobookshelf/api/session/sess_ephemeral_1/close',
          headers: { authorization: makeBasicAuth('alex', 'pw') },
          body: {
            castDevice: 'wz_NestAudio',
            itemId: 'li_pod_1',
            episodeId: 'ep_9',
            currentTime: 450,
            timeListened: 30,
            duration: 3600,
          },
        }),
        closeRes
      );
      expect(closeRes.result.status).toBe(200);
      expect(closeRes.result.json).toEqual({
        ok: true,
        alreadyClosed: true,
        progressSaved: true,
      });
      // Concurrent /state read during close MUST NOT see the closing session!
      expect(stateDuringClose).toEqual({ activeSessions: {} });

      // Verify PATCH /api/me/progress/li_pod_1/ep_9 was sent with currentTime=450
      const patchCalls = fetchCalls.filter(
        (c) => c.url === 'http://abs:80/api/me/progress/li_pod_1/ep_9'
      );
      expect(patchCalls.length).toBeGreaterThanOrEqual(2);
      expect(JSON.parse(patchCalls[patchCalls.length - 1].opts.body)).toMatchObject({
        currentTime: 450,
        duration: 3600,
      });
      expect(publishedMqtt[publishedMqtt.length - 1]?.payload).toBe('');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
