import type { UserAccessProfile } from '../../types/auth';
import { sanitizeUserProfile } from './dynsec';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const RECOVERY_CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DEMO_TOTP_STORAGE_KEY = 'homepulse:demo_totp:v1';

export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DIGITS = 6;

export interface TotpStatusResponse {
  totpEnabled: boolean;
  totpEnrolledAt: number | null;
  remainingRecoveryCodes: number;
  totpRequiredGlobally: boolean;
  requiresVerification: boolean;
  requiresSetup: boolean;
  via: 'helper' | 'demo' | 'unavailable';
}

export interface TotpSetupChallenge {
  secret: string;
  otpauthUri: string;
  issuer: string;
  accountName: string;
}

export interface TotpEnableResponse {
  recoveryCodes: string[];
  totpEnrolledAt: number;
  profile: UserAccessProfile | null;
}

export interface TotpVerifyResponse {
  ok: true;
  usedRecoveryCode: boolean;
  remainingRecoveryCodes: number;
}

interface DemoTotpRecord {
  username: string;
  secret: string;
  enabled: boolean;
  enrolledAt: number;
  recoveryCodes: string[];
  lastUsedStep?: number;
}

// =============================================================================
// Browser-Native RFC 4648 Base32 & RFC 6238 TOTP (Web Crypto HMAC-SHA1)
// Used for Interactive Demo Mode and local verification unit tests
// =============================================================================

export function base32EncodeBrowser(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

export function base32DecodeBrowser(input: string): Uint8Array {
  const clean = input.toUpperCase().replace(/[\s=-]+/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) throw new Error(`Invalid Base32 character at ${i}`);
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

function generateRandomBytes(length: number): Uint8Array {
  const buf = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < length; i++) {
      buf[i] = Math.floor(Math.random() * 256);
    }
  }
  return buf;
}

export function buildClientOtpAuthUri(params: {
  secret: string;
  username: string;
  issuer?: string;
}): string {
  const issuer = (params.issuer || 'HomePulse').trim() || 'HomePulse';
  const account = params.username.trim();
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const search = new URLSearchParams({
    secret: params.secret.toUpperCase().replace(/\s+/g, ''),
    issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${search.toString()}`;
}

export async function generateBrowserTotpCode(
  secretBase32: string,
  timestampMs = Date.now(),
  periodSeconds = TOTP_PERIOD_SECONDS,
  digits = TOTP_DIGITS
): Promise<string> {
  const step = Math.floor(timestampMs / 1000 / periodSeconds);
  const counter = new ArrayBuffer(8);
  const view = new DataView(counter);
  const high = Math.floor(step / 0x1_0000_0000);
  const low = step >>> 0;
  view.setUint32(0, high, false);
  view.setUint32(4, low, false);

  const keyBytes = base32DecodeBrowser(secretBase32);
  const keyCopy = new Uint8Array(keyBytes.length);
  keyCopy.set(keyBytes);

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyCopy,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, counter));
  const offset = sig[sig.length - 1] & 0x0f;
  const binary =
    ((sig[offset] & 0x7f) << 24) |
    ((sig[offset + 1] & 0xff) << 16) |
    ((sig[offset + 2] & 0xff) << 8) |
    (sig[offset + 3] & 0xff);
  return String(binary % 10 ** digits).padStart(digits, '0');
}

export async function verifyBrowserTotpCode(
  secretBase32: string,
  rawCode: string,
  opts?: { timestampMs?: number; windowSteps?: number; lastUsedStep?: number }
): Promise<{ valid: boolean; matchedStep: number | null; replayed?: boolean }> {
  const clean = rawCode.replace(/[\s-]+/g, '');
  if (!/^[0-9]{6}$/.test(clean)) {
    return { valid: false, matchedStep: null };
  }
  const now = opts?.timestampMs ?? Date.now();
  const windowSteps = opts?.windowSteps ?? 1;
  const currentStep = Math.floor(now / 1000 / TOTP_PERIOD_SECONDS);

  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const step = currentStep + delta;
    if (step < 0) continue;
    const expected = await generateBrowserTotpCode(
      secretBase32,
      step * TOTP_PERIOD_SECONDS * 1000
    );
    if (expected === clean) {
      if (opts?.lastUsedStep !== undefined && step <= opts.lastUsedStep) {
        return { valid: false, matchedStep: null, replayed: true };
      }
      return { valid: true, matchedStep: step };
    }
  }
  return { valid: false, matchedStep: null };
}

function normalizeRecoveryInput(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function generateDemoRecoveryCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const rnd = generateRandomBytes(8);
    let raw = '';
    for (let j = 0; j < 8; j++) {
      raw += RECOVERY_CHARSET[rnd[j] % RECOVERY_CHARSET.length];
    }
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4)}`);
  }
  return codes;
}

function readDemoTotpMap(): Record<string, DemoTotpRecord> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(DEMO_TOTP_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, DemoTotpRecord>;
  } catch {
    return {};
  }
}

function writeDemoTotpMap(map: Record<string, DemoTotpRecord>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(DEMO_TOTP_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore quota errors
  }
}

const demoPendingSecrets = new Map<string, string>();

export function getDemoTotpRecord(username: string): DemoTotpRecord | null {
  const map = readDemoTotpMap();
  return map[username.trim().toLowerCase()] ?? null;
}

export function clearDemoTotpRecord(username: string): void {
  const map = readDemoTotpMap();
  const key = username.trim().toLowerCase();
  if (key in map) {
    delete map[key];
    writeDemoTotpMap(map);
  }
  demoPendingSecrets.delete(key);
}

export function formatSecretForDisplay(secret: string): string {
  return secret
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/(.{4})/g, '$1 ')
    .trim();
}

// =============================================================================
// Unified Helper-Backed & Demo-Backed TOTP API
// =============================================================================

async function postJson<T>(
  url: string,
  payload: Record<string, unknown>
): Promise<{ status: number; ok: boolean; body: (T & { error?: string; code?: string }) | null }> {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    cache: 'no-store',
    body: JSON.stringify(payload),
  });
  const ct = res.headers.get('content-type') || '';
  let body: (T & { error?: string; code?: string }) | null = null;
  if (ct.includes('application/json')) {
    try {
      body = (await res.json()) as T & { error?: string; code?: string };
    } catch {
      body = null;
    }
  }
  return { status: res.status, ok: res.ok, body };
}

export async function fetchTotpStatus(params: {
  username: string;
  password: string;
  isDemo: boolean;
  fallbackTotpEnabled?: boolean;
  fallbackTotpRequiredGlobally?: boolean;
}): Promise<TotpStatusResponse> {
  if (params.isDemo) {
    const rec = getDemoTotpRecord(params.username);
    const totpEnabled = Boolean(rec?.enabled);
    const totpRequiredGlobally = Boolean(params.fallbackTotpRequiredGlobally);
    return {
      totpEnabled,
      totpEnrolledAt: rec?.enrolledAt ?? null,
      remainingRecoveryCodes: rec?.recoveryCodes.length ?? 0,
      totpRequiredGlobally,
      requiresVerification: totpEnabled,
      requiresSetup: !totpEnabled && totpRequiredGlobally,
      via: 'demo',
    };
  }

  try {
    const { status, ok, body } = await postJson<{
      ok?: boolean;
      totpEnabled?: boolean;
      totpEnrolledAt?: number | null;
      remainingRecoveryCodes?: number;
      totpRequiredGlobally?: boolean;
      requiresVerification?: boolean;
      requiresSetup?: boolean;
    }>('/api/auth/totp/status', {
      username: params.username.trim(),
      password: params.password,
    });

    if (ok && body?.ok) {
      const totpEnabled = Boolean(body.totpEnabled);
      const totpRequiredGlobally = Boolean(body.totpRequiredGlobally);
      return {
        totpEnabled,
        totpEnrolledAt:
          typeof body.totpEnrolledAt === 'number' ? body.totpEnrolledAt : null,
        remainingRecoveryCodes:
          typeof body.remainingRecoveryCodes === 'number'
            ? body.remainingRecoveryCodes
            : 0,
        totpRequiredGlobally,
        requiresVerification: Boolean(body.requiresVerification ?? totpEnabled),
        requiresSetup: Boolean(
          body.requiresSetup ?? (!totpEnabled && totpRequiredGlobally)
        ),
        via: 'helper',
      };
    }

    if (status === 401 || status === 429) {
      throw new Error(body?.error || 'Authentication failed.');
    }

    // Fail closed if the user's broker profile indicates 2FA is enabled or globally required
    if (params.fallbackTotpEnabled || params.fallbackTotpRequiredGlobally) {
      throw new Error(
        body?.error ||
          'Two-factor authentication service is currently unavailable. Please contact your administrator.'
      );
    }
  } catch (err) {
    if (
      !(err instanceof TypeError) &&
      (params.fallbackTotpEnabled || params.fallbackTotpRequiredGlobally)
    ) {
      throw err;
    }
    if (
      err instanceof TypeError &&
      (params.fallbackTotpEnabled || params.fallbackTotpRequiredGlobally)
    ) {
      throw new Error(
        'Two-factor authentication service (/api/auth/totp/status) is unreachable.'
      );
    }
    if (err instanceof Error && !(err instanceof TypeError)) {
      throw err;
    }
  }

  return {
    totpEnabled: Boolean(params.fallbackTotpEnabled),
    totpEnrolledAt: null,
    remainingRecoveryCodes: 0,
    totpRequiredGlobally: Boolean(params.fallbackTotpRequiredGlobally),
    requiresVerification: Boolean(params.fallbackTotpEnabled),
    requiresSetup:
      !params.fallbackTotpEnabled && Boolean(params.fallbackTotpRequiredGlobally),
    via: 'unavailable',
  };
}

export async function startTotpSetup(params: {
  username: string;
  password: string;
  isDemo: boolean;
  issuer?: string;
}): Promise<TotpSetupChallenge> {
  const cleanUser = params.username.trim();
  const issuer = (params.issuer || 'HomePulse').trim() || 'HomePulse';

  if (params.isDemo) {
    const secret = base32EncodeBrowser(generateRandomBytes(20));
    demoPendingSecrets.set(cleanUser.toLowerCase(), secret);
    return {
      secret,
      otpauthUri: buildClientOtpAuthUri({ secret, username: cleanUser, issuer }),
      issuer,
      accountName: cleanUser,
    };
  }

  const { ok, body } = await postJson<{
    ok?: boolean;
    secret?: string;
    otpauthUri?: string;
    issuer?: string;
    accountName?: string;
  }>('/api/auth/totp/setup', {
    username: cleanUser,
    password: params.password,
  });

  if (!ok || !body?.ok || !body.secret || !body.otpauthUri) {
    throw new Error(
      body?.error || 'Unable to initialize two-factor authentication setup.'
    );
  }

  return {
    secret: body.secret,
    otpauthUri: body.otpauthUri,
    issuer: body.issuer || issuer,
    accountName: body.accountName || cleanUser,
  };
}

export async function confirmTotpEnable(params: {
  username: string;
  password: string;
  code: string;
  isDemo: boolean;
}): Promise<TotpEnableResponse> {
  const cleanUser = params.username.trim();

  if (params.isDemo) {
    const lower = cleanUser.toLowerCase();
    const secret = demoPendingSecrets.get(lower);
    if (!secret) {
      throw new Error('2FA setup session expired. Please generate a new QR code.');
    }
    const check = await verifyBrowserTotpCode(secret, params.code);
    if (!check.valid) {
      throw new Error(
        'Invalid 6-digit authenticator code. Verify your device clock and try again.'
      );
    }
    const recoveryCodes = generateDemoRecoveryCodes(8);
    const now = Date.now();
    const map = readDemoTotpMap();
    map[lower] = {
      username: cleanUser,
      secret,
      enabled: true,
      enrolledAt: now,
      recoveryCodes,
      lastUsedStep: check.matchedStep ?? undefined,
    };
    writeDemoTotpMap(map);
    demoPendingSecrets.delete(lower);
    return {
      recoveryCodes,
      totpEnrolledAt: now,
      profile: null,
    };
  }

  const { ok, body } = await postJson<{
    ok?: boolean;
    recoveryCodes?: string[];
    totpEnrolledAt?: number;
    profile?: unknown;
  }>('/api/auth/totp/enable', {
    username: cleanUser,
    password: params.password,
    code: params.code,
  });

  if (!ok || !body?.ok) {
    throw new Error(
      body?.error || 'Unable to verify authenticator code and enable 2FA.'
    );
  }

  return {
    recoveryCodes: Array.isArray(body.recoveryCodes) ? body.recoveryCodes : [],
    totpEnrolledAt:
      typeof body.totpEnrolledAt === 'number' ? body.totpEnrolledAt : Date.now(),
    profile: body.profile ? sanitizeUserProfile(body.profile) : null,
  };
}

export async function verifyTotpLoginCode(params: {
  username: string;
  password: string;
  code: string;
  isDemo: boolean;
}): Promise<TotpVerifyResponse> {
  const cleanUser = params.username.trim();

  if (params.isDemo) {
    const lower = cleanUser.toLowerCase();
    const map = readDemoTotpMap();
    const rec = map[lower];
    if (!rec || !rec.enabled) {
      return { ok: true, usedRecoveryCode: false, remainingRecoveryCodes: 0 };
    }
    const check = await verifyBrowserTotpCode(rec.secret, params.code, {
      lastUsedStep: rec.lastUsedStep,
    });
    if (check.valid) {
      rec.lastUsedStep = check.matchedStep ?? rec.lastUsedStep;
      map[lower] = rec;
      writeDemoTotpMap(map);
      return {
        ok: true,
        usedRecoveryCode: false,
        remainingRecoveryCodes: rec.recoveryCodes.length,
      };
    }
    if (check.replayed) {
      throw new Error(
        'This authenticator code was already used. Please wait for the next 30-second code.'
      );
    }

    const normInput = normalizeRecoveryInput(params.code);
    const matchIdx = rec.recoveryCodes.findIndex(
      (rc) => normalizeRecoveryInput(rc) === normInput
    );
    if (matchIdx !== -1) {
      rec.recoveryCodes = rec.recoveryCodes.filter((_, idx) => idx !== matchIdx);
      map[lower] = rec;
      writeDemoTotpMap(map);
      return {
        ok: true,
        usedRecoveryCode: true,
        remainingRecoveryCodes: rec.recoveryCodes.length,
      };
    }

    throw new Error('Invalid authenticator code or recovery code.');
  }

  const { ok, body } = await postJson<{
    ok?: boolean;
    usedRecoveryCode?: boolean;
    remainingRecoveryCodes?: number;
  }>('/api/auth/totp/verify', {
    username: cleanUser,
    password: params.password,
    code: params.code,
  });

  if (!ok || !body?.ok) {
    throw new Error(body?.error || 'Invalid authenticator code or recovery code.');
  }

  return {
    ok: true,
    usedRecoveryCode: Boolean(body.usedRecoveryCode),
    remainingRecoveryCodes:
      typeof body.remainingRecoveryCodes === 'number'
        ? body.remainingRecoveryCodes
        : 0,
  };
}

export async function disableOwnTotp(params: {
  username: string;
  password: string;
  code: string;
  isDemo: boolean;
  totpRequiredGlobally: boolean;
}): Promise<{ profile: UserAccessProfile | null }> {
  const cleanUser = params.username.trim();
  if (params.totpRequiredGlobally) {
    throw new Error(
      'Two-factor authentication is enforced globally by an administrator and cannot be disabled.'
    );
  }

  if (params.isDemo) {
    const rec = getDemoTotpRecord(cleanUser);
    if (rec?.enabled) {
      const check = await verifyBrowserTotpCode(rec.secret, params.code);
      const norm = normalizeRecoveryInput(params.code);
      const isRec = rec.recoveryCodes.some(
        (rc) => normalizeRecoveryInput(rc) === norm
      );
      if (!check.valid && !isRec) {
        throw new Error(
          'Enter a valid 6-digit authenticator code (or recovery code) to disable 2FA.'
        );
      }
    }
    clearDemoTotpRecord(cleanUser);
    return { profile: null };
  }

  const { ok, body } = await postJson<{ ok?: boolean; profile?: unknown }>(
    '/api/auth/totp/disable',
    {
      username: cleanUser,
      password: params.password,
      code: params.code,
    }
  );

  if (!ok || !body?.ok) {
    throw new Error(body?.error || 'Unable to disable two-factor authentication.');
  }

  return {
    profile: body.profile ? sanitizeUserProfile(body.profile) : null,
  };
}

export async function regenerateOwnRecoveryCodes(params: {
  username: string;
  password: string;
  code: string;
  isDemo: boolean;
}): Promise<string[]> {
  const cleanUser = params.username.trim();

  if (params.isDemo) {
    const lower = cleanUser.toLowerCase();
    const map = readDemoTotpMap();
    const rec = map[lower];
    if (!rec?.enabled) {
      throw new Error('Two-factor authentication is not enabled for this account.');
    }
    const check = await verifyBrowserTotpCode(rec.secret, params.code);
    if (!check.valid) {
      throw new Error(
        'Enter a valid 6-digit authenticator code to regenerate recovery codes.'
      );
    }
    const fresh = generateDemoRecoveryCodes(8);
    rec.recoveryCodes = fresh;
    map[lower] = rec;
    writeDemoTotpMap(map);
    return fresh;
  }

  const { ok, body } = await postJson<{ ok?: boolean; recoveryCodes?: string[] }>(
    '/api/auth/totp/recovery-codes',
    {
      username: cleanUser,
      password: params.password,
      code: params.code,
    }
  );

  if (!ok || !body?.ok || !Array.isArray(body.recoveryCodes)) {
    throw new Error(body?.error || 'Unable to regenerate recovery codes.');
  }
  return body.recoveryCodes;
}

export async function adminResetUserTotp(params: {
  adminUsername: string;
  adminPassword: string;
  targetUsername: string;
  isDemo: boolean;
}): Promise<void> {
  if (params.isDemo) {
    clearDemoTotpRecord(params.targetUsername);
    return;
  }

  const { ok, body } = await postJson<{ ok?: boolean }>(
    '/api/auth/totp/admin-reset',
    {
      adminUsername: params.adminUsername.trim(),
      adminPassword: params.adminPassword,
      targetUsername: params.targetUsername.trim(),
    }
  );

  if (!ok || !body?.ok) {
    throw new Error(body?.error || 'Unable to reset user 2FA enrollment.');
  }
}
