import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertCircle,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  Shield,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  User,
  X,
} from 'lucide-react';
import { isSafeHttpUrl } from '../../config/runtimeConfig';
import { encodeQrCodeMatrix } from '../../lib/auth/qrcode';
import { DEFAULT_DEMO_PASSWORD } from '../../lib/auth/sessionStorage';
import {
  confirmTotpEnable,
  disableOwnTotp,
  fetchTotpStatus,
  formatSecretForDisplay,
  regenerateOwnRecoveryCodes,
  startTotpSetup,
  type TotpSetupChallenge,
} from '../../lib/auth/totpService';
import { useAuthStore } from '../../store/useAuthStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { AuthMode, UserAccessProfile, UserRole } from '../../types/auth';

interface TotpSetupModalProps {
  open: boolean;
  mandatory?: boolean;
  username: string;
  displayName: string;
  role: UserRole;
  authMode: AuthMode;
  oidcIssuer?: string;
  isDemo: boolean;
  totpEnabled: boolean;
  totpEnrolledAt?: number;
  totpRequiredGlobally: boolean;
  onClose: () => void;
  onLogout: () => void;
}

export function TotpSetupModal({
  open,
  mandatory = false,
  username,
  displayName,
  role,
  authMode,
  oidcIssuer,
  isDemo,
  totpEnabled,
  totpEnrolledAt,
  totpRequiredGlobally,
  onClose,
  onLogout,
}: TotpSetupModalProps) {
  const storedMqttPassword = useSettingsStore((s) => s.mqttPassword);
  const totpIssuer = useSettingsStore((s) => s.totpIssuer);
  const completeOwnTotpChange = useAuthStore((s) => s.completeOwnTotpChange);

  const [challenge, setChallenge] = useState<TotpSetupChallenge | null>(null);
  const [loadingSetup, setLoadingSetup] = useState(false);
  const [setupPassword, setSetupPassword] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Recovery codes revealed once after enabling or regenerating
  const [revealedRecoveryCodes, setRevealedRecoveryCodes] = useState<
    string[] | null
  >(null);
  const [pendingEnableCompletion, setPendingEnableCompletion] = useState<{
    enrolledAt: number;
    profile: UserAccessProfile | null;
  } | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedRecovery, setCopiedRecovery] = useState(false);

  // Management view state when already enabled
  const [remainingRecoveryCodes, setRemainingRecoveryCodes] = useState<
    number | null
  >(null);
  const [manageAction, setManageAction] = useState<
    'none' | 'disable' | 'regenerate'
  >('none');
  const [managePassword, setManagePassword] = useState('');
  const [manageCode, setManageCode] = useState('');

  const isOidcManaged = authMode === 'oidc' && !isDemo;
  const cleanIssuer = (oidcIssuer || '').trim().replace(/\/+$/, '');
  const idpAccountUrl = isSafeHttpUrl(cleanIssuer)
    ? `${cleanIssuer}/account`
    : '';

  const effectivePassword = isDemo
    ? setupPassword || DEFAULT_DEMO_PASSWORD
    : setupPassword || storedMqttPassword;

  // Reset modal state on open
  useEffect(() => {
    if (!open) return;
    setChallenge(null);
    setCodeInput('');
    setSetupPassword('');
    setError(null);
    setSuccessMsg(null);
    setSubmitting(false);
    setRevealedRecoveryCodes(null);
    setPendingEnableCompletion(null);
    setCopiedSecret(false);
    setCopiedRecovery(false);
    setManageAction('none');
    setManagePassword('');
    setManageCode('');
    setRemainingRecoveryCodes(null);
  }, [open, username, mandatory]);

  // Automatically initialize QR challenge when opening in enrollment state
  useEffect(() => {
    if (!open || isOidcManaged || totpEnabled || revealedRecoveryCodes) return;
    const pwd = isDemo ? DEFAULT_DEMO_PASSWORD : storedMqttPassword;
    if (!isDemo && !pwd) return;

    let cancelled = false;
    setLoadingSetup(true);
    setError(null);
    void startTotpSetup({
      username,
      password: pwd,
      isDemo,
      issuer: totpIssuer,
    })
      .then((res) => {
        if (!cancelled) {
          setChallenge(res);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to initialize 2FA setup.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSetup(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    open,
    isOidcManaged,
    totpEnabled,
    revealedRecoveryCodes,
    isDemo,
    storedMqttPassword,
    username,
    totpIssuer,
  ]);

  // Fetch remaining recovery code count when viewing enrolled management panel
  useEffect(() => {
    if (!open || isOidcManaged || !totpEnabled || revealedRecoveryCodes) return;
    const pwd = isDemo ? DEFAULT_DEMO_PASSWORD : storedMqttPassword;
    if (!isDemo && !pwd) return;

    let cancelled = false;
    void fetchTotpStatus({
      username,
      password: pwd,
      isDemo,
      fallbackTotpEnabled: totpEnabled,
      fallbackTotpRequiredGlobally: totpRequiredGlobally,
    })
      .then((st) => {
        if (!cancelled) {
          setRemainingRecoveryCodes(st.remainingRecoveryCodes);
        }
      })
      .catch(() => {
        // Ignore transient status lookup errors in management view
      });
    return () => {
      cancelled = true;
    };
  }, [
    open,
    isOidcManaged,
    totpEnabled,
    revealedRecoveryCodes,
    isDemo,
    storedMqttPassword,
    username,
    totpRequiredGlobally,
  ]);

  // Escape closes voluntary dialog only (never dismisses mandatory gate or unsaved recovery codes)
  useEffect(() => {
    if (!open || mandatory || revealedRecoveryCodes) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, mandatory, revealedRecoveryCodes, submitting, onClose]);

  const qrMatrix = useMemo(() => {
    if (!challenge?.otpauthUri) return null;
    try {
      return encodeQrCodeMatrix(challenge.otpauthUri, 4);
    } catch {
      return null;
    }
  }, [challenge?.otpauthUri]);

  if (!open) return null;

  const handleStartManualSetup = async (e: FormEvent) => {
    e.preventDefault();
    if (!isDemo && !effectivePassword) {
      setError('Please enter your account password to start 2FA setup.');
      return;
    }
    setLoadingSetup(true);
    setError(null);
    try {
      const res = await startTotpSetup({
        username,
        password: effectivePassword,
        isDemo,
        issuer: totpIssuer,
      });
      setChallenge(res);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to start 2FA setup.'
      );
    } finally {
      setLoadingSetup(false);
    }
  };

  const handleConfirmEnable = async (e: FormEvent) => {
    e.preventDefault();
    const cleanCode = codeInput.replace(/[\s-]+/g, '');
    if (!/^[0-9]{6}$/.test(cleanCode)) {
      setError('Please enter the 6-digit code shown in your authenticator app.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await confirmTotpEnable({
        username,
        password: effectivePassword,
        code: cleanCode,
        isDemo,
      });
      setCodeInput('');
      setRevealedRecoveryCodes(result.recoveryCodes);
      setPendingEnableCompletion({
        enrolledAt: result.totpEnrolledAt,
        profile: result.profile,
      });
      if (!mandatory) {
        completeOwnTotpChange({
          enabled: true,
          enrolledAt: result.totpEnrolledAt,
          updatedProfile: result.profile,
          isDemo,
        });
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to verify authenticator code.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleFinishRecoveryStep = () => {
    if (pendingEnableCompletion) {
      completeOwnTotpChange({
        enabled: true,
        enrolledAt: pendingEnableCompletion.enrolledAt,
        updatedProfile: pendingEnableCompletion.profile,
        isDemo,
      });
      setPendingEnableCompletion(null);
    }
    setRevealedRecoveryCodes(null);
    if (!mandatory) {
      onClose();
    }
  };

  const handleDisableTotp = async (e: FormEvent) => {
    e.preventDefault();
    const pwd = isDemo
      ? managePassword || DEFAULT_DEMO_PASSWORD
      : managePassword || storedMqttPassword;
    if (!isDemo && !pwd) {
      setError('Please enter your current password.');
      return;
    }
    if (!manageCode.trim()) {
      setError('Please enter a 6-digit authenticator code or recovery code.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await disableOwnTotp({
        username,
        password: pwd,
        code: manageCode.trim(),
        isDemo,
        totpRequiredGlobally,
      });
      completeOwnTotpChange({
        enabled: false,
        updatedProfile: res.profile,
        isDemo,
      });
      setManageAction('none');
      setManagePassword('');
      setManageCode('');
      setSuccessMsg('Two-factor authentication has been disabled for your account.');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to disable 2FA.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegenerateCodes = async (e: FormEvent) => {
    e.preventDefault();
    const pwd = isDemo
      ? managePassword || DEFAULT_DEMO_PASSWORD
      : managePassword || storedMqttPassword;
    const cleanCode = manageCode.replace(/[\s-]+/g, '');
    if (!/^[0-9]{6}$/.test(cleanCode)) {
      setError('Please enter a valid 6-digit authenticator code.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const freshCodes = await regenerateOwnRecoveryCodes({
        username,
        password: pwd,
        code: cleanCode,
        isDemo,
      });
      setManageAction('none');
      setManageCode('');
      setRevealedRecoveryCodes(freshCodes);
      setRemainingRecoveryCodes(freshCodes.length);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to regenerate recovery codes.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const copyText = async (text: string, kind: 'secret' | 'recovery') => {
    try {
      await navigator.clipboard.writeText(text);
      if (kind === 'secret') {
        setCopiedSecret(true);
        window.setTimeout(() => setCopiedSecret(false), 2000);
      } else {
        setCopiedRecovery(true);
        window.setTimeout(() => setCopiedRecovery(false), 2000);
      }
    } catch {
      // Clipboard API unavailable in non-secure context
    }
  };

  const accountBanner = (
    <div className="change-password-account">
      <div className={`user-avatar ${role === 'Admin' ? 'is-admin' : 'is-user'}`}>
        {role === 'Admin' ? <Shield size={15} /> : <User size={15} />}
      </div>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontWeight: 600, fontSize: 13.5 }}>{displayName}</div>
        <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
          @{username}
        </div>
      </div>
      <span
        className={`pill ${totpEnabled || revealedRecoveryCodes ? 'pill-good' : 'pill-warn'}`}
        style={{ padding: '2px 8px', fontSize: 11 }}
      >
        {totpEnabled || revealedRecoveryCodes ? '2FA Active' : '2FA Off'}
      </span>
    </div>
  );

  let bodyContent;

  if (isOidcManaged) {
    bodyContent = (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
          This HomePulse instance uses <strong>OIDC / Keycloak Single Sign-On</strong>.
          Two-factor authentication (TOTP / WebAuthn) is managed directly by your Identity Provider.
        </p>
        {cleanIssuer && (
          <div className="auth-issuer mono" title={cleanIssuer}>
            Issuer: {cleanIssuer}
          </div>
        )}
        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 8,
            paddingTop: 6,
            borderTop: '1px solid var(--border-subtle)',
          }}
        >
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
          {idpAccountUrl && (
            <a
              href={idpAccountUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary"
            >
              <ExternalLink size={14} />
              Open Identity Provider Account
            </a>
          )}
        </div>
      </div>
    );
  } else if (revealedRecoveryCodes) {
    bodyContent = (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {accountBanner}
        <div className="change-password-success" role="status">
          <ShieldCheck size={16} color="var(--accent-emerald)" style={{ flexShrink: 0 }} />
          <span>
            <strong>Two-factor authentication is now enabled.</strong> Save these one-time
            recovery codes in a safe place—each code can be used once if you lose access
            to your authenticator app, and they will not be shown again.
          </span>
        </div>

        <div className="totp-recovery-grid" aria-label="One-time recovery codes">
          {revealedRecoveryCodes.map((rc) => (
            <code key={rc} className="totp-recovery-code mono">
              {rc}
            </code>
          ))}
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
            paddingTop: 8,
            borderTop: '1px solid var(--border-subtle)',
          }}
        >
          <button
            type="button"
            className="btn"
            onClick={() =>
              void copyText(revealedRecoveryCodes.join('\n'), 'recovery')
            }
          >
            {copiedRecovery ? <Check size={14} /> : <Copy size={14} />}
            {copiedRecovery ? 'Copied Codes' : 'Copy Recovery Codes'}
          </button>

          <button
            type="button"
            className="btn btn-primary"
            onClick={handleFinishRecoveryStep}
          >
            <Check size={14} />
            {mandatory ? 'Continue to HomePulse' : 'Done'}
          </button>
        </div>
      </div>
    );
  } else if (totpEnabled) {
    bodyContent = (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {accountBanner}

        {error && (
          <div className="plot-error-banner" role="alert">
            <AlertCircle size={15} color="var(--accent-rose)" style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="change-password-success" role="status">
            <Check size={15} color="var(--accent-emerald)" style={{ flexShrink: 0 }} />
            <span>{successMsg}</span>
          </div>
        )}

        <div className="totp-status-box">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
            <ShieldCheck size={16} color="var(--accent-emerald)" />
            <span>Authenticator App (TOTP) Active</span>
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            {totpEnrolledAt
              ? `Enrolled on ${new Date(totpEnrolledAt).toLocaleString()}. `
              : ''}
            {remainingRecoveryCodes !== null
              ? `${remainingRecoveryCodes} one-time recovery code${remainingRecoveryCodes === 1 ? '' : 's'} remaining.`
              : '6-digit verification codes are required on sign-in.'}
          </div>
        </div>

        {totpRequiredGlobally && (
          <div className="change-password-notice" role="status">
            <Lock size={15} color="var(--accent-amber)" style={{ flexShrink: 0 }} />
            <span>
              Two-factor authentication is enforced globally by an administrator and
              cannot be disabled.
            </span>
          </div>
        )}

        {manageAction === 'none' && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setError(null);
                setSuccessMsg(null);
                setManageCode('');
                setManageAction('regenerate');
              }}
            >
              <RefreshCw size={14} />
              Regenerate Recovery Codes
            </button>

            {!totpRequiredGlobally && (
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  setError(null);
                  setSuccessMsg(null);
                  setManageCode('');
                  setManagePassword('');
                  setManageAction('disable');
                }}
              >
                <ShieldOff size={14} />
                Disable 2FA
              </button>
            )}
          </div>
        )}

        {manageAction === 'regenerate' && (
          <form className="auth-form" onSubmit={(e) => void handleRegenerateCodes(e)}>
            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label" htmlFor="totp-regen-code">
                Current 6-Digit Authenticator Code
              </label>
              <input
                id="totp-regen-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                className="field-input totp-otp-input mono"
                value={manageCode}
                onChange={(e) => setManageCode(e.target.value)}
                placeholder="000000"
                disabled={submitting}
                required
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="btn"
                disabled={submitting}
                onClick={() => setManageAction('none')}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                <RefreshCw size={14} />
                {submitting ? 'Generating…' : 'Generate New Codes'}
              </button>
            </div>
          </form>
        )}

        {manageAction === 'disable' && !totpRequiredGlobally && (
          <form className="auth-form" onSubmit={(e) => void handleDisableTotp(e)}>
            {!isDemo && !storedMqttPassword && (
              <div className="field-group" style={{ marginBottom: 0 }}>
                <label className="field-label" htmlFor="totp-disable-pwd">
                  Account Password
                </label>
                <input
                  id="totp-disable-pwd"
                  type="password"
                  autoComplete="current-password"
                  className="field-input"
                  value={managePassword}
                  onChange={(e) => setManagePassword(e.target.value)}
                  disabled={submitting}
                  required
                />
              </div>
            )}
            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label" htmlFor="totp-disable-code">
                Authenticator Code (or Recovery Code)
              </label>
              <input
                id="totp-disable-code"
                type="text"
                autoComplete="one-time-code"
                className="field-input totp-otp-input mono"
                value={manageCode}
                onChange={(e) => setManageCode(e.target.value)}
                placeholder="000000 or XXXX-XXXX"
                disabled={submitting}
                required
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="btn"
                disabled={submitting}
                onClick={() => setManageAction('none')}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-danger" disabled={submitting}>
                <ShieldOff size={14} />
                {submitting ? 'Disabling…' : 'Confirm Disable 2FA'}
              </button>
            </div>
          </form>
        )}

        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            paddingTop: 8,
            borderTop: '1px solid var(--border-subtle)',
          }}
        >
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    );
  } else {
    // Enrollment Wizard (Voluntary OR Mandatory First-Login Setup)
    bodyContent = (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {accountBanner}

        {mandatory && (
          <div className="change-password-notice" role="status">
            <Smartphone size={15} color="var(--accent-amber)" style={{ flexShrink: 0 }} />
            <span>
              <strong>Two-factor authentication is required.</strong> An administrator has
              enabled 2FA globally. Scan the QR code below with an authenticator app
              (Google Authenticator, Authy, 1Password, Bitwarden, FreeOTP, or Aegis) to
              continue.
            </span>
          </div>
        )}

        {error && (
          <div className="plot-error-banner" role="alert">
            <AlertCircle size={15} color="var(--accent-rose)" style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="change-password-success" role="status">
            <Check size={15} color="var(--accent-emerald)" style={{ flexShrink: 0 }} />
            <span>{successMsg}</span>
          </div>
        )}

        {!challenge && !loadingSetup && !isDemo && !storedMqttPassword ? (
          <form className="auth-form" onSubmit={(e) => void handleStartManualSetup(e)}>
            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label" htmlFor="totp-init-pwd">
                Confirm Account Password
              </label>
              <input
                id="totp-init-pwd"
                type="password"
                autoComplete="current-password"
                className="field-input"
                value={setupPassword}
                onChange={(e) => setSetupPassword(e.target.value)}
                placeholder="Enter your password to generate a QR code"
                required
              />
            </div>
            <button type="submit" className="btn btn-primary">
              <KeyRound size={14} />
              Generate Authenticator QR Code
            </button>
          </form>
        ) : loadingSetup ? (
          <div
            style={{
              padding: '24px 12px',
              textAlign: 'center',
              fontSize: 13,
              color: 'var(--text-secondary)',
            }}
          >
            Generating two-factor setup key…
          </div>
        ) : challenge ? (
          <form className="auth-form" onSubmit={(e) => void handleConfirmEnable(e)}>
            <div className="totp-setup-stage">
              {qrMatrix && (
                <div className="totp-qr-wrap" aria-label="2FA QR Code">
                  <svg
                    className="totp-qr-svg"
                    viewBox={`0 0 ${qrMatrix.viewBoxSize} ${qrMatrix.viewBoxSize}`}
                    role="img"
                    aria-label={`QR code for ${challenge.issuer} (${challenge.accountName})`}
                    shapeRendering="crispEdges"
                  >
                    <rect
                      width={qrMatrix.viewBoxSize}
                      height={qrMatrix.viewBoxSize}
                      fill="#ffffff"
                    />
                    <path d={qrMatrix.svgPath} fill="#0f172a" />
                  </svg>
                </div>
              )}

              <div className="totp-secret-col">
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.48 }}>
                  <strong>1. Scan the QR code</strong> with your authenticator app, or enter
                  this manual setup key:
                </div>

                <div className="totp-secret-box">
                  <code className="mono totp-secret-text">
                    {formatSecretForDisplay(challenge.secret)}
                  </code>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void copyText(challenge.secret, 'secret')}
                    title="Copy Base32 secret key"
                  >
                    {copiedSecret ? <Check size={12} /> : <Copy size={12} />}
                    {copiedSecret ? 'Copied' : 'Copy'}
                  </button>
                </div>

                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                  Issuer: <code className="mono">{challenge.issuer}</code> · Type: Time-based
                  (TOTP, 6 digits, 30 s)
                </div>
              </div>
            </div>

            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label" htmlFor="totp-setup-code">
                2. Enter the 6-digit verification code from your app
              </label>
              <input
                id="totp-setup-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                className="field-input totp-otp-input mono"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                disabled={submitting}
                placeholder="000000"
                maxLength={12}
                required
              />
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: mandatory ? 'space-between' : 'flex-end',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 8,
                paddingTop: 8,
                borderTop: '1px solid var(--border-subtle)',
              }}
            >
              {mandatory ? (
                <button
                  type="button"
                  className="btn"
                  disabled={submitting}
                  onClick={onLogout}
                >
                  <LogOut size={14} />
                  Sign Out
                </button>
              ) : (
                <button
                  type="button"
                  className="btn"
                  disabled={submitting}
                  onClick={onClose}
                >
                  Cancel
                </button>
              )}

              <button
                type="submit"
                className="btn btn-primary"
                disabled={submitting}
              >
                <ShieldCheck size={14} />
                {submitting ? 'Verifying…' : 'Verify & Enable 2FA'}
              </button>
            </div>
          </form>
        ) : (
          <div
            style={{
              display: 'flex',
              justifyContent: mandatory ? 'space-between' : 'flex-end',
              gap: 8,
              paddingTop: 8,
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            {mandatory ? (
              <button type="button" className="btn" onClick={onLogout}>
                <LogOut size={14} />
                Sign Out
              </button>
            ) : (
              <button type="button" className="btn" onClick={onClose}>
                Close
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setError(null);
                setLoadingSetup(true);
                void startTotpSetup({
                  username,
                  password: effectivePassword,
                  isDemo,
                  issuer: totpIssuer,
                })
                  .then((res) => setChallenge(res))
                  .catch((err) =>
                    setError(
                      err instanceof Error
                        ? err.message
                        : 'Unable to start 2FA setup.'
                    )
                  )
                  .finally(() => setLoadingSetup(false));
              }}
            >
              <RefreshCw size={14} />
              Retry
            </button>
          </div>
        )}
      </div>
    );
  }

  if (mandatory) {
    return (
      <div
        className="auth-page"
        role="dialog"
        aria-modal="true"
        aria-labelledby="totp-modal-title"
      >
        <div className="auth-card totp-gate-card">
          <div className="auth-brand">
            <div className="brand-logo auth-brand-logo">
              <Activity size={24} />
            </div>
            <div>
              <h1 id="totp-modal-title" className="auth-title">
                Set Up Two-Factor Auth
              </h1>
              <p className="auth-subtitle">HomePulse Account Security</p>
            </div>
          </div>
          {bodyContent}
        </div>
      </div>
    );
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="totp-modal-title"
      onClick={() => {
        if (!submitting && !revealedRecoveryCodes) onClose();
      }}
    >
      <div
        className="modal-card totp-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ minWidth: 0 }}>
            <h2
              id="totp-modal-title"
              style={{
                margin: 0,
                fontSize: 17,
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <ShieldCheck size={17} color="var(--accent-sky)" />
              Two-Factor Authentication (2FA)
            </h2>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
              Protect your HomePulse account with a TOTP authenticator app
            </div>
          </div>
          {!revealedRecoveryCodes && (
            <button
              type="button"
              className="btn btn-icon"
              onClick={onClose}
              disabled={submitting}
              aria-label="Close two-factor authentication dialog"
            >
              <X size={16} />
            </button>
          )}
        </div>

        <div className="modal-body">{bodyContent}</div>
      </div>
    </div>
  );
}
