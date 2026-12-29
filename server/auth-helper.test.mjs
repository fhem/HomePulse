// @vitest-environment node
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  base32Decode,
  base32Encode,
  buildOtpAuthUri,
  consumeRecoveryCode,
  decryptTotpRecord,
  encryptTotpRecord,
  generateRecoveryCodes,
  generateTotpCode,
  hashRecoveryCode,
  verifyTotpCode,
} from './totp.mjs';
import {
  AUTH_HELPER_SERVICE_ROLE,
  AUTH_HELPER_SERVICE_USER,
  buildProvisionHelperCommands,
  buildSharedConfigTopic,
  buildUserProfilesTopic,
  buildUserProfileTopic,
  buildUserTotpTopic,
  createAuthHelperHandler,
  createRateLimiter,
  decodeRemainingLength,
  encodeMqttConnect,
  encodeMqttPingreq,
  encodeMqttPuback,
  encodeMqttPublish,
  encodeMqttSubscribe,
  encodeRemainingLength,
  extractPublicConfigFromPayload,
  getEnvPublicConfigDefaults,
  parseMqttConnackPacket,
  parseMqttPackets,
  parseMqttPubackPacket,
  parseMqttPublishPacket,
  resolveDynSecAdminCredentials,
  resolveMosquittoTcpTarget,
  updateProfileAfterPasswordChange,
  updateUserDirectoryAfterPasswordChange,
  validatePasswordChangePayload,
} from './auth-helper.mjs';

function createMockRequest({ method = 'POST', url = '/api/auth/change-password', body = null, ip = '10.0.0.5' }) {
  const req = new EventEmitter();
  req.method = method;
  req.url = url;
  req.headers = { 'x-real-ip': ip };
  req.socket = { remoteAddress: ip };
  req.destroy = vi.fn();

  queueMicrotask(() => {
    if (body !== null) {
      const payload = typeof body === 'string' ? body : JSON.stringify(body);
      req.emit('data', Buffer.from(payload, 'utf8'));
    }
    req.emit('end');
  });

  return req;
}

function createMockResponse() {
  let statusCode = 0;
  let headers = {};
  let rawBody = '';
  const res = {
    headersSent: false,
    writeHead(status, hdrs) {
      statusCode = status;
      headers = hdrs || {};
      this.headersSent = true;
    },
    end(chunk) {
      if (chunk) rawBody += chunk.toString();
    },
    get result() {
      return {
        status: statusCode,
        headers,
        json: rawBody ? JSON.parse(rawBody) : null,
      };
    },
  };
  return res;
}

describe('HomePulse container self-service password helper (server/auth-helper.mjs)', () => {
  it('resolves Mosquitto TCP target and DynSec admin credentials safely', () => {
    expect(resolveMosquittoTcpTarget({ MOSQUITTO_UPSTREAM: 'mosquitto:9001' })).toEqual({
      host: 'mosquitto',
      port: 1883,
    });
    expect(
      resolveMosquittoTcpTarget({
        MOSQUITTO_UPSTREAM: 'mosquitto:9001',
        MOSQUITTO_TCP_UPSTREAM: 'homepulse-mosquitto:1884',
      })
    ).toEqual({
      host: 'homepulse-mosquitto',
      port: 1884,
    });
    expect(resolveMosquittoTcpTarget({ MOSQUITTO_UPSTREAM: '[::1]:9001' })).toEqual({
      host: '::1',
      port: 1883,
    });

    // Mounted combined secret file takes precedence over env vars
    const fromCombinedFile = resolveDynSecAdminCredentials(
      { HOMEPULSE_DYNSEC_ADMIN_PASSWORD: 'env-password' },
      (filePath) =>
        filePath === '/run/secrets/mosquitto_dynsec_admin'
          ? 'svc-dynsec:file:secret:123\n'
          : null
    );
    expect(fromCombinedFile).toEqual({
      username: 'svc-dynsec',
      password: 'file:secret:123',
    });

    // JSON secret file also supported
    const fromJsonFile = resolveDynSecAdminCredentials(
      {},
      (filePath) =>
        filePath === '/run/secrets/mosquitto_dynsec_admin'
          ? JSON.stringify({ username: 'admin', password: 'json-secret' })
          : null
    );
    expect(fromJsonFile).toEqual({
      username: 'admin',
      password: 'json-secret',
    });

    // Falls back to env variables when no secret file exists
    const fromEnv = resolveDynSecAdminCredentials(
      {
        HOMEPULSE_DYNSEC_ADMIN_USER: 'rootadmin',
        HOMEPULSE_DYNSEC_ADMIN_PASSWORD: 'env-password',
      },
      () => null
    );
    expect(fromEnv).toEqual({
      username: 'rootadmin',
      password: 'env-password',
    });
  });

  it('encodes and decodes MQTT 3.1.1 packets accurately', () => {
    for (const len of [0, 1, 127, 128, 16383, 16384, 2097151]) {
      const encoded = encodeRemainingLength(len);
      const decoded = decodeRemainingLength(encoded, 0);
      expect(decoded?.length).toBe(len);
      expect(decoded?.bytesRead).toBe(encoded.length);
    }

    const connectPkt = encodeMqttConnect({
      clientId: 'hp_test',
      username: 'mike',
      password: 'secret',
    });
    expect(connectPkt[0]).toBe(0x10);

    const subPkt = encodeMqttSubscribe({
      packetId: 7,
      subscriptions: [{ topic: '$CONTROL/dynamic-security/v1/response', qos: 1 }],
    });
    expect(subPkt[0]).toBe(0x82);

    const pubPkt = encodeMqttPublish({
      topic: 'fhem/_homepulse/set/profile/mike',
      payload: JSON.stringify({ username: 'mike', mustChangePassword: false }),
      qos: 1,
      retain: true,
      packetId: 42,
    });
    const pubackPkt = encodeMqttPuback(42);
    const connackBuf = Buffer.from([0x20, 0x02, 0x00, 0x00]);

    const { packets, remaining } = parseMqttPackets(
      Buffer.concat([connackBuf, pubPkt, pubackPkt])
    );
    expect(remaining.length).toBe(0);
    expect(packets).toHaveLength(3);

    expect(parseMqttConnackPacket(packets[0])).toEqual({
      sessionPresent: false,
      returnCode: 0,
    });
    expect(parseMqttPublishPacket(packets[1])).toEqual({
      topic: 'fhem/_homepulse/set/profile/mike',
      payload: JSON.stringify({ username: 'mike', mustChangePassword: false }),
      qos: 1,
      retain: true,
      packetId: 42,
    });
    expect(parseMqttPubackPacket(packets[2])).toEqual({ packetId: 42 });
  });

  it('validates payloads and clears mustChangePassword in retained profile & directory JSON', () => {
    expect(buildUserProfilesTopic('fhem')).toBe('fhem/_homepulse/set/users');
    expect(buildUserProfileTopic('/fhem/', 'Mike.One')).toBe(
      'fhem/_homepulse/set/profile/mike.one'
    );

    expect(
      validatePasswordChangePayload({
        username: 'mike',
        currentPassword: 'oldPassword',
        newPassword: 'oldPassword',
      })
    ).toMatchObject({ ok: false, status: 400, code: 'PASSWORD_UNCHANGED' });

    expect(
      validatePasswordChangePayload({
        username: 'mike',
        currentPassword: 'oldPassword',
        newPassword: 'short',
      })
    ).toMatchObject({ ok: false, status: 400, code: 'INVALID_NEW_PASSWORD' });

    const now = 1_770_000_123_456;
    const profRes = updateProfileAfterPasswordChange(
      JSON.stringify({
        username: 'mike',
        displayName: 'Mike',
        role: 'User',
        mustChangePassword: true,
        updatedAt: 1000,
      }),
      'mike',
      now
    );
    expect(profRes?.profile.mustChangePassword).toBe(false);
    expect(profRes?.profile.passwordChangedAt).toBe(now);

    const dirRes = updateUserDirectoryAfterPasswordChange(
      JSON.stringify({
        version: 1,
        updatedAt: now + 500,
        users: [
          { username: 'admin', role: 'Admin', mustChangePassword: false },
          { username: 'mike', role: 'User', mustChangePassword: true },
        ],
      }),
      'mike',
      now
    );
    expect(dirRes?.profile.mustChangePassword).toBe(false);
    const parsedDir = JSON.parse(dirRes.json);
    expect(parsedDir.updatedAt).toBe(now + 501);
    expect(parsedDir.users[1].mustChangePassword).toBe(false);
  });

  it('handles HTTP password change requests, rate limits bad passwords, and surfaces missing secret cleanly', async () => {
    const verifyCredentials = vi.fn(async ({ password }) => ({
      ok: password === 'correctOld1',
    }));
    const applyPasswordChange = vi.fn(async ({ username }) => ({
      ok: true,
      profile: { username, role: 'User', mustChangePassword: false },
    }));
    const rateLimiter = createRateLimiter({ maxFailures: 2, windowMs: 60_000 });

    const handler = createAuthHelperHandler({
      env: {
        HOMEPULSE_MQTT_TOPIC_PREFIX: 'fhem',
        HOMEPULSE_DYNSEC_ADMIN_USER: 'admin',
        HOMEPULSE_DYNSEC_ADMIN_PASSWORD: 'broker-admin-secret',
      },
      readSecretFile: () => null,
      verifyCredentials,
      applyPasswordChange,
      rateLimiter,
    });

    // 1. Valid password change succeeds
    const okRes = createMockResponse();
    await handler(
      createMockRequest({
        body: {
          username: 'mike',
          currentPassword: 'correctOld1',
          newPassword: 'betterNewPassword2',
        },
      }),
      okRes
    );
    expect(okRes.result.status).toBe(200);
    expect(okRes.result.json).toEqual({
      ok: true,
      profile: { username: 'mike', role: 'User', mustChangePassword: false },
    });
    expect(applyPasswordChange).toHaveBeenCalledWith(
      expect.objectContaining({
        adminUsername: 'admin',
        adminPassword: 'broker-admin-secret',
        username: 'mike',
        newPassword: 'betterNewPassword2',
      })
    );

    // 2. Wrong current password returns 401 and triggers 429 after maxFailures
    for (let i = 0; i < 2; i++) {
      const badRes = createMockResponse();
      await handler(
        createMockRequest({
          body: {
            username: 'mike',
            currentPassword: 'wrongPassword',
            newPassword: 'betterNewPassword2',
          },
        }),
        badRes
      );
      expect(badRes.result.status).toBe(401);
    }
    const blockedRes = createMockResponse();
    await handler(
      createMockRequest({
        body: {
          username: 'mike',
          currentPassword: 'correctOld1',
          newPassword: 'betterNewPassword2',
        },
      }),
      blockedRes
    );
    expect(blockedRes.result.status).toBe(429);

    // 3. Missing admin secret returns 503 HELPER_NOT_CONFIGURED for standard User
    const unconfiguredHandler = createAuthHelperHandler({
      env: { HOMEPULSE_MQTT_TOPIC_PREFIX: 'fhem' },
      readSecretFile: () => null,
      verifyCredentials: vi.fn(async () => ({ ok: true })),
      applyPasswordChange: vi.fn(async () => {
        throw Object.assign(new Error('not authorized'), {
          code: 'DYNSEC_NOT_AUTHORIZED',
        });
      }),
    });
    const uncfgRes = createMockResponse();
    await unconfiguredHandler(
      createMockRequest({
        ip: '10.0.0.9',
        body: {
          username: 'mike',
          currentPassword: 'correctOld1',
          newPassword: 'betterNewPassword2',
        },
      }),
      uncfgRes
    );
    expect(uncfgRes.result.status).toBe(503);
    expect(uncfgRes.result.json.code).toBe('HELPER_NOT_CONFIGURED');
  });

  it('serves global /api/public-config from Mosquitto retained shared config and Admin POST sync', async () => {
    expect(buildSharedConfigTopic('fhem')).toBe('fhem/_homepulse/set/config');
    expect(encodeMqttPingreq()).toEqual(Buffer.from([0xc0, 0x00]));

    const defaults = getEnvPublicConfigDefaults({
      HOMEPULSE_DEMO_MODE_ENABLED: 'true',
      HOMEPULSE_SESSION_TIMEOUT_HOURS: '168',
    });
    expect(defaults).toEqual({
      loginDemoModeEnabled: true,
      hasDemoModeOverride: false,
      sessionTimeoutHours: 168,
      hasSessionTimeoutOverride: false,
      totpRequiredGlobally: false,
      hasTotpRequiredOverride: false,
      audiobookshelfEnabled: false,
      updatedAt: 0,
    });

    const extracted = extractPublicConfigFromPayload(
      JSON.stringify({
        version: 1,
        updatedAt: 1_770_000_001_000,
        loginDemoModeEnabled: false,
        hasDemoModeOverride: true,
        sessionTimeoutHours: 72,
        hasSessionTimeoutOverride: true,
        totpRequiredGlobally: true,
        hasTotpRequiredOverride: true,
        hiddenRooms: ['SecretRoom'],
      }),
      defaults
    );
    expect(extracted).toEqual({
      loginDemoModeEnabled: false,
      hasDemoModeOverride: true,
      sessionTimeoutHours: 72,
      hasSessionTimeoutOverride: true,
      totpRequiredGlobally: true,
      hasTotpRequiredOverride: true,
      audiobookshelfEnabled: false,
      updatedAt: 1_770_000_001_000,
    });

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hp-pubcfg-'));
    const pubFile = path.join(tmpDir, 'public-config.json');

    try {
      // 1. Broker-backed GET /api/public-config reflects retained Mosquitto shared config before login
      const brokerHandler = createAuthHelperHandler({
        env: {
          HOMEPULSE_MQTT_TOPIC_PREFIX: 'fhem',
          HOMEPULSE_DEMO_MODE_ENABLED: 'true',
          HOMEPULSE_DYNSEC_ADMIN_USER: 'admin',
          HOMEPULSE_DYNSEC_ADMIN_PASSWORD: 'admin-secret',
        },
        readSecretFile: () => null,
        publicConfigFile: pubFile,
        fetchSharedConfig: vi.fn(async () =>
          JSON.stringify({
            version: 1,
            updatedAt: 1_770_000_005_000,
            loginDemoModeEnabled: false,
            hasDemoModeOverride: true,
            sessionTimeoutHours: 48,
            hasSessionTimeoutOverride: true,
          })
        ),
      });

      const getFromBroker = createMockResponse();
      await brokerHandler(
        createMockRequest({ method: 'GET', url: '/api/public-config' }),
        getFromBroker
      );
      expect(getFromBroker.result.status).toBe(200);
      expect(getFromBroker.result.json).toEqual({
        loginDemoModeEnabled: false,
        hasDemoModeOverride: true,
        sessionTimeoutHours: 48,
        hasSessionTimeoutOverride: true,
        totpRequiredGlobally: false,
        hasTotpRequiredOverride: false,
        audiobookshelfEnabled: false,
        updatedAt: 1_770_000_005_000,
      });

      // 2. Without HOMEPULSE_DYNSEC_ADMIN_PASSWORD, Admin POST /api/public-config updates global pre-login config
      const noSecretHandler = createAuthHelperHandler({
        env: {
          HOMEPULSE_MQTT_TOPIC_PREFIX: 'fhem',
          HOMEPULSE_DEMO_MODE_ENABLED: 'true',
        },
        readSecretFile: () => null,
        publicConfigFile: path.join(tmpDir, 'public-config-local.json'),
        verifyAdminCredentials: vi.fn(async ({ username, password }) => {
          if (username === 'admin' && password === 'admin-pass') {
            return { ok: true, isAdmin: true };
          }
          if (username === 'mike' && password === 'user-pass') {
            return { ok: false, reason: 'forbidden' };
          }
          return { ok: false, reason: 'bad_credentials' };
        }),
      });

      // Standard User is forbidden (403)
      const userPost = createMockResponse();
      await noSecretHandler(
        createMockRequest({
          method: 'POST',
          url: '/api/public-config',
          body: {
            username: 'mike',
            password: 'user-pass',
            loginDemoModeEnabled: false,
            hasDemoModeOverride: true,
          },
        }),
        userPost
      );
      expect(userPost.result.status).toBe(403);

      // Admin POST succeeds and immediately updates GET /api/public-config for new visitors
      const adminPost = createMockResponse();
      await noSecretHandler(
        createMockRequest({
          method: 'POST',
          url: '/api/public-config',
          body: {
            username: 'admin',
            password: 'admin-pass',
            loginDemoModeEnabled: false,
            hasDemoModeOverride: true,
            sessionTimeoutHours: 168,
            hasSessionTimeoutOverride: false,
            updatedAt: 1_770_000_010_000,
          },
        }),
        adminPost
      );
      expect(adminPost.result.status).toBe(200);
      expect(adminPost.result.json.config.loginDemoModeEnabled).toBe(false);

      const getAfterPost = createMockResponse();
      await noSecretHandler(
        createMockRequest({ method: 'GET', url: '/api/public-config' }),
        getAfterPost
      );
      expect(getAfterPost.result.status).toBe(200);
      expect(getAfterPost.result.json).toEqual({
        loginDemoModeEnabled: false,
        hasDemoModeOverride: true,
        sessionTimeoutHours: 168,
        hasSessionTimeoutOverride: false,
        totpRequiredGlobally: false,
        hasTotpRequiredOverride: false,
        audiobookshelfEnabled: false,
        updatedAt: 1_770_000_010_000,
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('auto-provisions least-privilege hp-auth-helper on Admin bootstrap so standard Users can change passwords without env secrets', async () => {
    const cmds = buildProvisionHelperCommands('fhem', 'rand-secret-xyz');
    expect(cmds.map((c) => c.command)).toEqual([
      'deleteRole',
      'createRole',
      'createClient',
      'modifyClient',
      'enableClient',
    ]);
    const createRoleCmd = cmds.find((c) => c.command === 'createRole');
    expect(createRoleCmd.rolename).toBe(AUTH_HELPER_SERVICE_ROLE);
    expect(createRoleCmd.acls.some((a) => a.topic === '$CONTROL/dynamic-security/v1')).toBe(true);
    expect(createRoleCmd.acls.some((a) => a.topic === 'fhem/_homepulse/set/#')).toBe(true);
    expect(createRoleCmd.acls.some((a) => a.topic === 'fhem/_homepulse/state/abs/#')).toBe(true);
    // Least privilege: zero FHEM device telemetry or command access
    expect(createRoleCmd.acls.some((a) => a.topic === 'fhem/#')).toBe(false);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hp-boot-'));
    const credFile = path.join(tmpDir, '.auth-helper-cred');

    try {
      const applyPasswordChange = vi.fn(async ({ adminUsername, adminPassword, username }) => {
        if (adminUsername !== AUTH_HELPER_SERVICE_USER) {
          throw Object.assign(new Error('not authorized'), {
            code: 'DYNSEC_NOT_AUTHORIZED',
          });
        }
        return {
          ok: true,
          profile: {
            username,
            role: 'User',
            mustChangePassword: false,
            helperUsed: Boolean(adminPassword),
          },
        };
      });

      const provisionHelperClient = vi.fn(async ({ helperPassword }) => ({
        username: AUTH_HELPER_SERVICE_USER,
        password: helperPassword,
      }));

      const handler = createAuthHelperHandler({
        env: { HOMEPULSE_MQTT_TOPIC_PREFIX: 'fhem' },
        readSecretFile: () => null,
        provisionedCredFile: credFile,
        publicConfigFile: path.join(tmpDir, 'public-config.json'),
        verifyCredentials: vi.fn(async ({ password }) => ({
          ok: password === 'userOldPass1',
        })),
        verifyAdminCredentials: vi.fn(async ({ username, password }) => {
          if (username === 'admin' && password === 'adminSecret1') {
            return { ok: true, isAdmin: true };
          }
          if (username === 'mike' && password === 'userOldPass1') {
            return { ok: false, reason: 'forbidden' };
          }
          return { ok: false, reason: 'bad_credentials' };
        }),
        provisionHelperClient,
        applyPasswordChange,
      });

      // 1. Before bootstrap, helper-status reports unconfigured
      const statusBefore = createMockResponse();
      await handler(
        createMockRequest({ method: 'GET', url: '/api/auth/helper-status' }),
        statusBefore
      );
      expect(statusBefore.result.status).toBe(200);
      expect(statusBefore.result.json).toEqual({
        configured: false,
        mode: 'unconfigured',
      });

      // 2. Standard User cannot bootstrap helper (403)
      const userBoot = createMockResponse();
      await handler(
        createMockRequest({
          method: 'POST',
          url: '/api/auth/bootstrap-helper',
          body: { username: 'mike', password: 'userOldPass1' },
        }),
        userBoot
      );
      expect(userBoot.result.status).toBe(403);

      // 3. Verified Admin automatically provisions hp-auth-helper (200)
      const adminBoot = createMockResponse();
      await handler(
        createMockRequest({
          method: 'POST',
          url: '/api/auth/bootstrap-helper',
          body: { username: 'admin', password: 'adminSecret1' },
        }),
        adminBoot
      );
      expect(adminBoot.result.status).toBe(200);
      expect(adminBoot.result.json).toEqual({
        ok: true,
        configured: true,
        mode: 'provisioned',
      });
      expect(provisionHelperClient).toHaveBeenCalledTimes(1);

      // 4. helper-status now reports configured (provisioned)
      const statusAfter = createMockResponse();
      await handler(
        createMockRequest({ method: 'GET', url: '/api/auth/helper-status' }),
        statusAfter
      );
      expect(statusAfter.result.json).toEqual({
        configured: true,
        mode: 'provisioned',
      });

      // 5. Standard User self-service password change now succeeds with zero env secrets!
      const pwRes = createMockResponse();
      await handler(
        createMockRequest({
          method: 'POST',
          url: '/api/auth/change-password',
          body: {
            username: 'mike',
            currentPassword: 'userOldPass1',
            newPassword: 'userNewPass2',
          },
        }),
        pwRes
      );
      expect(pwRes.result.status).toBe(200);
      expect(pwRes.result.json.ok).toBe(true);
      expect(applyPasswordChange).toHaveBeenCalledWith(
        expect.objectContaining({
          adminUsername: AUTH_HELPER_SERVICE_USER,
          username: 'mike',
          newPassword: 'userNewPass2',
        })
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('validates RFC 6238 TOTP vectors, AES-256-GCM encryption, recovery codes, and full /api/auth/totp/* lifecycle', async () => {
    // Official RFC 6238 Appendix B SHA-1 test vectors (secret = ASCII "12345678901234567890")
    const rfcSecret = base32Encode(Buffer.from('12345678901234567890', 'ascii'));
    expect(rfcSecret).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(base32Decode(rfcSecret).toString('ascii')).toBe('12345678901234567890');
    expect(generateTotpCode(rfcSecret, 59 * 1000)).toBe('287082');
    expect(generateTotpCode(rfcSecret, 1111111109 * 1000)).toBe('081804');
    expect(generateTotpCode(rfcSecret, 1234567890 * 1000)).toBe('005924');

    expect(
      verifyTotpCode(rfcSecret, '287082', { timestampMs: 59 * 1000 })
    ).toEqual({ valid: true, matchedStep: 1 });
    expect(
      verifyTotpCode(rfcSecret, '287082', {
        timestampMs: 59 * 1000,
        lastUsedStep: 1,
      })
    ).toEqual({ valid: false, matchedStep: null, replayed: true });

    const uri = buildOtpAuthUri({
      secret: rfcSecret,
      username: 'mike',
      issuer: 'HomePulse',
    });
    expect(uri).toContain('otpauth://totp/HomePulse:mike?');
    expect(uri).toContain(`secret=${rfcSecret}`);
    expect(buildUserTotpTopic('fhem', 'Mike.1')).toBe('fhem/_homepulse/set/totp/mike.1');

    // AES-256-GCM envelope binds ciphertext to username via AAD
    const masterKey = 'super-strong-master-encryption-key-2026';
    const encrypted = encryptTotpRecord(
      { username: 'mike', secret: rfcSecret, enabled: true, enrolledAt: 1000, recoveryCodes: [] },
      masterKey,
      'mike'
    );
    expect(encrypted).not.toContain(rfcSecret);
    expect(decryptTotpRecord(encrypted, masterKey, 'mike')?.secret).toBe(rfcSecret);
    expect(decryptTotpRecord(encrypted, masterKey, 'otheruser')).toBeNull();
    expect(decryptTotpRecord(encrypted, 'wrong-master-key-xxxx', 'mike')).toBeNull();

    // Recovery code hashing & single-use consumption
    const recCodes = generateRecoveryCodes(4);
    expect(recCodes).toHaveLength(4);
    const recHashes = recCodes.map((c) => hashRecoveryCode('mike', c));
    const consumed = consumeRecoveryCode('mike', recCodes[1].toLowerCase(), recHashes);
    expect(consumed.matched).toBe(true);
    expect(consumed.remainingHashes).toHaveLength(3);
    expect(
      consumeRecoveryCode('mike', recCodes[1], consumed.remainingHashes).matched
    ).toBe(false);

    // End-to-end HTTP TOTP lifecycle (setup -> enable -> status -> verify + replay + recovery -> global disable block -> admin-reset)
    const records = new Map();
    const mockTotpStore = {
      async readRecord(u) {
        return records.get(u.toLowerCase()) || null;
      },
      async saveRecord(u, rec) {
        records.set(u.toLowerCase(), rec);
        return { ok: true, profile: { username: u, totpEnabled: rec.enabled } };
      },
      async clearRecord(u) {
        records.delete(u.toLowerCase());
        return { ok: true, profile: { username: u, totpEnabled: false } };
      },
    };

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hp-totp-api-'));
    let globalRequired = false;

    try {
      const handler = createAuthHelperHandler({
        env: {
          HOMEPULSE_MQTT_TOPIC_PREFIX: 'fhem',
          HOMEPULSE_TOTP_REQUIRED: 'false',
          HOMEPULSE_DYNSEC_ADMIN_USER: 'admin',
          HOMEPULSE_DYNSEC_ADMIN_PASSWORD: 'admin-secret',
        },
        readSecretFile: () => null,
        publicConfigFile: path.join(tmpDir, 'public-config.json'),
        publicConfigCacheTtlMs: 0,
        fetchSharedConfig: vi.fn(async () =>
          JSON.stringify({
            version: 1,
            updatedAt: Date.now(),
            totpRequiredGlobally: globalRequired,
            hasTotpRequiredOverride: true,
          })
        ),
        verifyCredentials: vi.fn(async ({ username, password }) => ({
          ok:
            (username === 'mike' && password === 'mikePass1') ||
            (username === 'admin' && password === 'adminPass1'),
        })),
        verifyAdminCredentials: vi.fn(async ({ username, password }) =>
          username === 'admin' && password === 'adminPass1'
            ? { ok: true, isAdmin: true }
            : { ok: false, reason: 'forbidden' }
        ),
        totpStore: mockTotpStore,
      });

      // 1. Setup generates Base32 secret & otpauth URI
      const setupRes = createMockResponse();
      await handler(
        createMockRequest({
          url: '/api/auth/totp/setup',
          body: { username: 'mike', password: 'mikePass1' },
        }),
        setupRes
      );
      expect(setupRes.result.status).toBe(200);
      const { secret, otpauthUri } = setupRes.result.json;
      expect(secret).toMatch(/^[A-Z2-7]{32}$/);
      expect(otpauthUri).toContain('otpauth://totp/HomePulse:mike?');

      // 2. Enable verifies live 6-digit code and returns 8 one-time recovery codes
      const liveCode = generateTotpCode(secret);
      const enableRes = createMockResponse();
      await handler(
        createMockRequest({
          url: '/api/auth/totp/enable',
          body: { username: 'mike', password: 'mikePass1', code: liveCode },
        }),
        enableRes
      );
      expect(enableRes.result.status).toBe(200);
      expect(enableRes.result.json.recoveryCodes).toHaveLength(8);
      const [firstRecovery] = enableRes.result.json.recoveryCodes;

      // 3. Replaying the exact same step code immediately is rejected
      const replayRes = createMockResponse();
      await handler(
        createMockRequest({
          url: '/api/auth/totp/verify',
          body: { username: 'mike', password: 'mikePass1', code: liveCode },
        }),
        replayRes
      );
      expect(replayRes.result.status).toBe(401);
      expect(replayRes.result.json.code).toBe('TOTP_REPLAYED');

      // 4. Recovery code works once and decrements remaining count to 7
      const recVerifyRes = createMockResponse();
      await handler(
        createMockRequest({
          url: '/api/auth/totp/verify',
          body: { username: 'mike', password: 'mikePass1', code: firstRecovery },
        }),
        recVerifyRes
      );
      expect(recVerifyRes.result.status).toBe(200);
      expect(recVerifyRes.result.json.usedRecoveryCode).toBe(true);
      expect(recVerifyRes.result.json.remainingRecoveryCodes).toBe(7);

      // 5. When global 2FA is enforced, self-service disable is blocked with 403
      globalRequired = true;
      const blockedDisableRes = createMockResponse();
      await handler(
        createMockRequest({
          url: '/api/auth/totp/disable',
          body: { username: 'mike', password: 'mikePass1', code: liveCode },
        }),
        blockedDisableRes
      );
      expect(blockedDisableRes.result.status).toBe(403);
      expect(blockedDisableRes.result.json.code).toBe('TOTP_ENFORCED_GLOBALLY');

      // 6. Admin can reset user's 2FA enrollment -> next login status requires setup!
      const resetRes = createMockResponse();
      await handler(
        createMockRequest({
          url: '/api/auth/totp/admin-reset',
          body: {
            adminUsername: 'admin',
            adminPassword: 'adminPass1',
            targetUsername: 'mike',
          },
        }),
        resetRes
      );
      expect(resetRes.result.status).toBe(200);

      const statusAfterReset = createMockResponse();
      await handler(
        createMockRequest({
          url: '/api/auth/totp/status',
          body: { username: 'mike', password: 'mikePass1' },
        }),
        statusAfterReset
      );
      expect(statusAfterReset.result.status).toBe(200);
      expect(statusAfterReset.result.json).toMatchObject({
        totpEnabled: false,
        totpRequiredGlobally: true,
        requiresVerification: false,
        requiresSetup: true,
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
