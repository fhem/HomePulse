import { useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertCircle,
  Check,
  ExternalLink,
  KeyRound,
  LogOut,
  Shield,
  User,
  X,
} from 'lucide-react';
import { isSafeHttpUrl } from '../../config/runtimeConfig';
import {
  changeOwnPassword,
  MIN_USER_PASSWORD_LENGTH,
  validateNewPasswordInput,
} from '../../lib/auth/passwordService';
import { DEFAULT_DEMO_PASSWORD } from '../../lib/auth/sessionStorage';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { AuthMode, UserRole } from '../../types/auth';

interface ChangePasswordModalProps {
  open: boolean;
  mandatory?: boolean;
  username: string;
  displayName: string;
  role: UserRole;
  authMode: AuthMode;
  oidcIssuer?: string;
  isDemo: boolean;
  onClose: () => void;
  onLogout: () => void;
}

export function ChangePasswordModal({
  open,
  mandatory = false,
  username,
  displayName,
  role,
  authMode,
  oidcIssuer,
  isDemo,
  onClose,
  onLogout,
}: ChangePasswordModalProps) {
  const mqttWsPath = useSettingsStore((s) => s.mqttWsPath);
  const mqttTopicPrefix = useSettingsStore((s) => s.mqttTopicPrefix);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setError(null);
    setSuccessMessage(null);
    setSubmitting(false);
  }, [open, username, mandatory]);

  useEffect(() => {
    if (!open || mandatory) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, mandatory, submitting, onClose]);

  if (!open) return null;

  const isOidcManaged = authMode === 'oidc' && !isDemo;
  const cleanIssuer = (oidcIssuer || '').trim().replace(/\/+$/, '');
  const idpAccountUrl = isSafeHttpUrl(cleanIssuer)
    ? `${cleanIssuer}/account`
    : '';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    const validationError = validateNewPasswordInput({
      currentPassword,
      newPassword,
      confirmPassword,
    });
    if (validationError) {
      setError(validationError);
      return;
    }

    setSubmitting(true);
    try {
      await changeOwnPassword({
        username,
        currentPassword,
        newPassword,
        role,
        isDemo,
        wsPathOrUrl: mqttWsPath,
        topicPrefix: mqttTopicPrefix,
      });

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccessMessage(
        isDemo
          ? 'Demo password updated successfully.'
          : 'Password updated successfully. Your live Mosquitto session has been refreshed.'
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to update password.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const formContent = isOidcManaged ? (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
        This HomePulse instance uses <strong>OIDC / Keycloak Single Sign-On</strong>.
        Account passwords are managed directly by your Identity Provider.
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
  ) : (
    <form className="auth-form" onSubmit={(e) => void handleSubmit(e)}>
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
          className={`pill ${role === 'Admin' ? 'pill-accent' : 'pill-good'}`}
          style={{ padding: '2px 8px', fontSize: 11 }}
        >
          {role}
        </span>
      </div>

      {mandatory && (
        <div className="change-password-notice" role="status">
          <KeyRound size={15} color="var(--accent-amber)" style={{ flexShrink: 0 }} />
          <span>
            <strong>First-login password change required.</strong> Please choose a
            personal password before accessing your HomePulse dashboard.
          </span>
        </div>
      )}

      {isDemo && (
        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          Interactive Demo Mode: enter <code className="mono">{DEFAULT_DEMO_PASSWORD}</code> as
          your current password unless you already changed it.
        </div>
      )}

      {error && (
        <div className="plot-error-banner" role="alert">
          <AlertCircle size={15} color="var(--accent-rose)" style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      {successMessage && (
        <div className="change-password-success" role="status">
          <Check size={15} color="var(--accent-emerald)" style={{ flexShrink: 0 }} />
          <span>{successMessage}</span>
        </div>
      )}

      <div className="field-group" style={{ marginBottom: 0 }}>
        <label className="field-label" htmlFor="change-pw-current">
          Current Password
        </label>
        <input
          id="change-pw-current"
          type="password"
          className="field-input"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          disabled={submitting}
          placeholder="Enter your current password"
          required
        />
      </div>

      <div className="field-group" style={{ marginBottom: 0 }}>
        <label className="field-label" htmlFor="change-pw-new">
          New Password
        </label>
        <input
          id="change-pw-new"
          type="password"
          className="field-input"
          autoComplete="new-password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          disabled={submitting}
          placeholder={`At least ${MIN_USER_PASSWORD_LENGTH} characters`}
          minLength={MIN_USER_PASSWORD_LENGTH}
          required
        />
      </div>

      <div className="field-group" style={{ marginBottom: 0 }}>
        <label className="field-label" htmlFor="change-pw-confirm">
          Confirm New Password
        </label>
        <input
          id="change-pw-confirm"
          type="password"
          className="field-input"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          disabled={submitting}
          placeholder="Re-enter your new password"
          minLength={MIN_USER_PASSWORD_LENGTH}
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
            {successMessage ? 'Done' : 'Cancel'}
          </button>
        )}

        <button
          type="submit"
          className="btn btn-primary"
          disabled={submitting}
        >
          <KeyRound size={14} />
          {submitting
            ? 'Updating Password…'
            : mandatory
              ? 'Set Password & Continue'
              : 'Update Password'}
        </button>
      </div>
    </form>
  );

  if (mandatory) {
    return (
      <div
        className="auth-page"
        role="dialog"
        aria-modal="true"
        aria-labelledby="change-pw-title"
      >
        <div className="auth-card change-password-gate-card">
          <div className="auth-brand">
            <div className="brand-logo auth-brand-logo">
              <Activity size={24} />
            </div>
            <div>
              <h1 id="change-pw-title" className="auth-title">
                Change Your Password
              </h1>
              <p className="auth-subtitle">
                HomePulse Account Security
              </p>
            </div>
          </div>
          {formContent}
        </div>
      </div>
    );
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="change-pw-title"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="modal-card change-password-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ minWidth: 0 }}>
            <h2
              id="change-pw-title"
              style={{
                margin: 0,
                fontSize: 17,
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <KeyRound size={17} color="var(--accent-sky)" />
              Change Password
            </h2>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
              Update your personal HomePulse login credentials
            </div>
          </div>
          <button
            type="button"
            className="btn btn-icon"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close change password dialog"
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">{formContent}</div>
      </div>
    </div>
  );
}
