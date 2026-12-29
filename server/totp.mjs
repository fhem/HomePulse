import crypto from 'node:crypto';

export const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DIGITS = 6;
export const TOTP_WINDOW_STEPS = 1; // +/- 30 seconds clock skew tolerance
export const RECOVERY_CODE_COUNT = 8;
export const TOTP_KEYSTORE_ROLE = 'hp-totp-keystore';
export const TOTP_KEYSTORE_PREFIX = 'hp-totp-key-v1:';

const ENVELOPE_VERSION = 1;
const ENVELOPE_ALG = 'aes-256-gcm';

/**
 * Encodes raw bytes to unpadded RFC 4648 Base32 (uppercase A-Z, 2-7).
 */
export function base32Encode(buffer) {
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  let bits = 0;
  let value = 0;
  let output = '';

  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

/**
 * Decodes an RFC 4648 Base32 string (ignoring whitespace, hyphens, and `=` padding).
 */
export function base32Decode(input) {
  const clean = String(input || '')
    .toUpperCase()
    .replace(/[\s=-]+/g, '');
  if (!clean) {
    throw new Error('Base32 secret must not be empty.');
  }

  let bits = 0;
  let value = 0;
  const out = [];

  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) {
      throw new Error(`Invalid Base32 character at position ${i}.`);
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/**
 * Generates a fresh 160-bit (20-byte) Base32 TOTP secret (RFC 6238 recommended).
 */
export function generateTotpSecret(numBytes = 20) {
  return base32Encode(crypto.randomBytes(numBytes));
}

/**
 * Generates an RFC 4226 / RFC 6238 HOTP/TOTP code for a given time step counter.
 */
export function generateHotpForStep(
  secretBase32,
  stepCounter,
  digits = TOTP_DIGITS
) {
  const key = base32Decode(secretBase32);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(stepCounter), 0);

  const digest = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);

  const mod = 10 ** digits;
  return String(binary % mod).padStart(digits, '0');
}

/**
 * Generates the current 6-digit RFC 6238 TOTP code for `timestampMs`.
 */
export function generateTotpCode(
  secretBase32,
  timestampMs = Date.now(),
  periodSeconds = TOTP_PERIOD_SECONDS,
  digits = TOTP_DIGITS
) {
  const step = Math.floor(timestampMs / 1000 / periodSeconds);
  return generateHotpForStep(secretBase32, step, digits);
}

/**
 * Verifies a 6-digit TOTP code in constant time within `+/- windowSteps`,
 * optionally rejecting replayed steps (`<= lastUsedStep`).
 */
export function verifyTotpCode(
  secretBase32,
  rawCode,
  {
    timestampMs = Date.now(),
    periodSeconds = TOTP_PERIOD_SECONDS,
    digits = TOTP_DIGITS,
    windowSteps = TOTP_WINDOW_STEPS,
    lastUsedStep = -1,
  } = {}
) {
  const cleanCode = String(rawCode || '').replace(/[\s-]+/g, '');
  if (!new RegExp(`^[0-9]{${digits}}$`).test(cleanCode)) {
    return { valid: false, matchedStep: null };
  }

  const candidateBuf = Buffer.from(cleanCode, 'utf8');
  const currentStep = Math.floor(timestampMs / 1000 / periodSeconds);

  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const step = currentStep + delta;
    if (step < 0) continue;
    const expected = generateHotpForStep(secretBase32, step, digits);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (
      expectedBuf.length === candidateBuf.length &&
      crypto.timingSafeEqual(expectedBuf, candidateBuf)
    ) {
      if (typeof lastUsedStep === 'number' && step <= lastUsedStep) {
        return { valid: false, matchedStep: null, replayed: true };
      }
      return { valid: true, matchedStep: step };
    }
  }

  return { valid: false, matchedStep: null };
}

/**
 * Builds an RFC-standard `otpauth://totp/...` URI compatible with Google
 * Authenticator, Authy, 1Password, Bitwarden, FreeOTP, KeepassXC, and Aegis.
 */
export function buildOtpAuthUri({
  secret,
  username,
  issuer = 'HomePulse',
  digits = TOTP_DIGITS,
  period = TOTP_PERIOD_SECONDS,
}) {
  const cleanIssuer = String(issuer || 'HomePulse').trim() || 'HomePulse';
  const cleanAccount = String(username || '').trim();
  const label = `${encodeURIComponent(cleanIssuer)}:${encodeURIComponent(cleanAccount)}`;
  const params = new URLSearchParams({
    secret: String(secret).toUpperCase().replace(/\s+/g, ''),
    issuer: cleanIssuer,
    algorithm: 'SHA1',
    digits: String(digits),
    period: String(period),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

// =============================================================================
// One-Time Recovery Codes (stored strictly as salted/scoped SHA-256 hashes)
// =============================================================================

const RECOVERY_CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Ambiguity-free

export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT) {
  const codes = [];
  for (let i = 0; i < count; i++) {
    const bytes = crypto.randomBytes(8);
    let raw = '';
    for (let j = 0; j < 8; j++) {
      raw += RECOVERY_CHARSET[bytes[j] % RECOVERY_CHARSET.length];
    }
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4)}`);
  }
  return codes;
}

export function normalizeRecoveryCode(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export function hashRecoveryCode(username, rawCode) {
  const cleanUser = String(username || '').trim().toLowerCase();
  const cleanCode = normalizeRecoveryCode(rawCode);
  return crypto
    .createHash('sha256')
    .update(`homepulse-recovery-v1:${cleanUser}:${cleanCode}`)
    .digest('hex');
}

export function consumeRecoveryCode(username, rawCode, storedHashes) {
  if (!Array.isArray(storedHashes) || storedHashes.length === 0) {
    return { matched: false, remainingHashes: storedHashes || [] };
  }
  const normalized = normalizeRecoveryCode(rawCode);
  if (normalized.length < 8) {
    return { matched: false, remainingHashes: storedHashes };
  }
  const candidateHash = Buffer.from(
    hashRecoveryCode(username, normalized),
    'utf8'
  );

  let matchedIdx = -1;
  for (let i = 0; i < storedHashes.length; i++) {
    const entry = storedHashes[i];
    if (typeof entry !== 'string') continue;
    const entryBuf = Buffer.from(entry, 'utf8');
    if (
      entryBuf.length === candidateHash.length &&
      crypto.timingSafeEqual(entryBuf, candidateHash)
    ) {
      matchedIdx = i;
    }
  }

  if (matchedIdx === -1) {
    return { matched: false, remainingHashes: storedHashes };
  }

  const remainingHashes = storedHashes.filter((_, idx) => idx !== matchedIdx);
  return { matched: true, remainingHashes };
}

// =============================================================================
// AES-256-GCM Envelope Encryption for Retained MQTT TOTP Records
// =============================================================================

export function deriveAes256Key(rawKeyMaterial) {
  const clean = String(rawKeyMaterial || '').trim();
  if (!clean) {
    throw new Error('TOTP encryption key material must not be empty.');
  }
  return crypto
    .createHash('sha256')
    .update(`homepulse-totp-aes256-v1:${clean}`)
    .digest();
}

export function encryptTotpRecord(record, rawKeyMaterial, username) {
  const key = deriveAes256Key(rawKeyMaterial);
  const iv = crypto.randomBytes(12);
  const aad = Buffer.from(
    `homepulse-totp-v1:${String(username || '').trim().toLowerCase()}`,
    'utf8'
  );
  const cipher = crypto.createCipheriv(ENVELOPE_ALG, key, iv);
  cipher.setAAD(aad);
  const plaintext = Buffer.from(JSON.stringify(record), 'utf8');
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  return JSON.stringify({
    v: ENVELOPE_VERSION,
    alg: ENVELOPE_ALG,
    iv: iv.toString('base64url'),
    tag: tag.toString('base64url'),
    ct: ct.toString('base64url'),
    updatedAt: Date.now(),
  });
}

export function decryptTotpRecord(rawEnvelopeJson, rawKeyMaterial, username) {
  if (!rawEnvelopeJson || typeof rawEnvelopeJson !== 'string') return null;
  let env;
  try {
    env = JSON.parse(rawEnvelopeJson);
  } catch {
    return null;
  }
  if (
    !env ||
    typeof env !== 'object' ||
    env.v !== ENVELOPE_VERSION ||
    env.alg !== ENVELOPE_ALG ||
    typeof env.iv !== 'string' ||
    typeof env.tag !== 'string' ||
    typeof env.ct !== 'string'
  ) {
    return null;
  }

  const key = deriveAes256Key(rawKeyMaterial);
  const iv = Buffer.from(env.iv, 'base64url');
  const tag = Buffer.from(env.tag, 'base64url');
  const ct = Buffer.from(env.ct, 'base64url');
  const aad = Buffer.from(
    `homepulse-totp-v1:${String(username || '').trim().toLowerCase()}`,
    'utf8'
  );

  try {
    const decipher = crypto.createDecipheriv(ENVELOPE_ALG, key, iv);
    decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    const pt = Buffer.concat([decipher.update(ct), decipher.final()]).toString(
      'utf8'
    );
    const parsed = JSON.parse(pt);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.secret !== 'string' ||
      !parsed.secret
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
