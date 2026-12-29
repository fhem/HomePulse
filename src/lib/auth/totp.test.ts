import { describe, expect, it } from 'vitest';
import { encodeQrCodeMatrix } from './qrcode';
import {
  base32DecodeBrowser,
  base32EncodeBrowser,
  buildClientOtpAuthUri,
  clearDemoTotpRecord,
  confirmTotpEnable,
  disableOwnTotp,
  formatSecretForDisplay,
  generateBrowserTotpCode,
  startTotpSetup,
  verifyBrowserTotpCode,
  verifyTotpLoginCode,
} from './totpService';

describe('Browser TOTP (RFC 6238) and ISO/IEC 18004 QR Code encoder', () => {
  it('matches official RFC 6238 Appendix B SHA-1 test vectors and Base32 round-trip', async () => {
    const rawBytes = new TextEncoder().encode('12345678901234567890');
    const secret = base32EncodeBrowser(rawBytes);
    expect(secret).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(new TextDecoder().decode(base32DecodeBrowser(secret))).toBe(
      '12345678901234567890'
    );
    expect(formatSecretForDisplay('JBSWY3DPEHPK3PXP')).toBe(
      'JBSW Y3DP EHPK 3PXP'
    );

    expect(await generateBrowserTotpCode(secret, 59 * 1000)).toBe('287082');
    expect(await generateBrowserTotpCode(secret, 1111111109 * 1000)).toBe('081804');
    expect(await generateBrowserTotpCode(secret, 1234567890 * 1000)).toBe('005924');

    const ok = await verifyBrowserTotpCode(secret, '287082', {
      timestampMs: 59 * 1000,
    });
    expect(ok).toEqual({ valid: true, matchedStep: 1 });

    const replay = await verifyBrowserTotpCode(secret, '287082', {
      timestampMs: 59 * 1000,
      lastUsedStep: 1,
    });
    expect(replay).toEqual({ valid: false, matchedStep: null, replayed: true });
  });

  it('generates valid ISO 18004 QR code matrices with finder patterns, dark module, and SVG paths for otpauth URIs', () => {
    const uri = buildClientOtpAuthUri({
      secret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      username: 'administrator',
      issuer: 'HomePulse',
    });
    const qr = encodeQrCodeMatrix(uri, 4);

    // Typical ~105-byte otpauth URI selects Version 6-M (41x41) or 7-M (45x45)
    expect(qr.version).toBeGreaterThanOrEqual(5);
    expect(qr.version).toBeLessThanOrEqual(8);
    expect(qr.size).toBe(17 + qr.version * 4);
    expect(qr.viewBoxSize).toBe(qr.size + 8);
    expect(qr.modules).toHaveLength(qr.size);

    // Verify all 3 finder pattern centers & borders + always-dark fixed module (size-8, 8)
    expect(qr.modules[0][0]).toBe(true);
    expect(qr.modules[3][3]).toBe(true);
    expect(qr.modules[0][qr.size - 1]).toBe(true);
    expect(qr.modules[qr.size - 1][0]).toBe(true);
    expect(qr.modules[qr.size - 8][8]).toBe(true);

    // SVG path contains valid dark module rectangles
    expect(qr.svgPath.startsWith('M')).toBe(true);
    expect(qr.svgPath).toContain('h1v1h-1z');
  });

  it('supports Demo Mode TOTP enrollment, recovery code sign-in, and voluntary disable', async () => {
    localStorage.clear();
    clearDemoTotpRecord('alex');

    const challenge = await startTotpSetup({
      username: 'alex',
      password: '',
      isDemo: true,
      issuer: 'HomePulse',
    });
    const code = await generateBrowserTotpCode(challenge.secret);
    const enabled = await confirmTotpEnable({
      username: 'alex',
      password: '',
      code,
      isDemo: true,
    });
    expect(enabled.recoveryCodes).toHaveLength(8);

    // Recovery code sign-in succeeds once and cannot be reused
    const [rec] = enabled.recoveryCodes;
    const verifyRes = await verifyTotpLoginCode({
      username: 'alex',
      password: '',
      code: rec,
      isDemo: true,
    });
    expect(verifyRes.usedRecoveryCode).toBe(true);
    expect(verifyRes.remainingRecoveryCodes).toBe(7);

    await expect(
      verifyTotpLoginCode({
        username: 'alex',
        password: '',
        code: rec,
        isDemo: true,
      })
    ).rejects.toThrow(/invalid/i);

    // Disabling is blocked when global enforcement is active
    await expect(
      disableOwnTotp({
        username: 'alex',
        password: '',
        code: enabled.recoveryCodes[1],
        isDemo: true,
        totpRequiredGlobally: true,
      })
    ).rejects.toThrow(/enforced globally/i);

    // Disabling succeeds when optional
    await disableOwnTotp({
      username: 'alex',
      password: '',
      code: enabled.recoveryCodes[1],
      isDemo: true,
      totpRequiredGlobally: false,
    });
    clearDemoTotpRecord('alex');
  });
});
