import { useState, type FormEvent } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Info,
  KeyRound,
  LogIn,
  Moon,
  Play,
  Shield,
  ShieldCheck,
  Sun,
  User,
} from 'lucide-react';
import { formatVersionBadge } from '../../config/runtimeConfig';
import { getAuthProvider } from '../../lib/auth/authProvider';
import {
  fetchTotpStatus,
  getDemoTotpRecord,
  verifyTotpLoginCode,
} from '../../lib/auth/totpService';
import { mqttService } from '../../lib/mqtt/mqttService';
import { useAuthStore } from '../../store/useAuthStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { UserAccessProfile, UserRole } from '../../types/auth';

interface LoginViewProps {
  demoModeEnabled?: boolean;
  onDemoLogin: (
    username: string,
    opts?: { totpSetupRequired?: boolean }
  ) => void;
  onOpenManual: () => void;
  onOpenAbout: () => void;
}

type PendingTotpChallenge =
  | {
      kind: 'live';
      username: string;
      password: string;
      role: UserRole;
      profile: UserAccessProfile | null;
    }
  | {
      kind: 'demo';
      username: string;
    };

export function LoginView({
  demoModeEnabled = true,
  onDemoLogin,
  onOpenManual,
  onOpenAbout,
}: LoginViewProps) {
  const authMode = useAuthStore((s) => s.authMode);
  const oidcConfig = useAuthStore((s) => s.oidcConfig);
  const authStatus = useAuthStore((s) => s.authStatus);
  const authError = useAuthStore((s) => s.authError);
  const setAuthStatus = useAuthStore((s) => s.setAuthStatus);
  const establishLiveSession = useAuthStore((s) => s.establishLiveSession);

  const appVersion = useSettingsStore((s) => s.appVersion);
  const mqttWsPath = useSettingsStore((s) => s.mqttWsPath);
  const mqttTopicPrefix = useSettingsStore((s) => s.mqttTopicPrefix);
  const defaultUsername = useSettingsStore((s) => s.mqttUsername);
  const totpRequiredGlobally = useSettingsStore((s) => s.totpRequiredGlobally);
  const theme = useSettingsStore((s) => s.theme);
  const toggleTheme = useSettingsStore((s) => s.toggleTheme);

  const [username, setUsername] = useState(defaultUsername || '');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [pendingTotp, setPendingTotp] = useState<PendingTotpChallenge | null>(
    null
  );
  const [localError, setLocalError] = useState<string | null>(null);

  const isBusy = authStatus === 'authenticating';
  const displayedError = localError || authError;

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanUser = username.trim();
    if (!cleanUser || !password) {
      setLocalError('Please enter both username and password.');
      return;
    }

    setLocalError(null);
    setAuthStatus('authenticating', null);

    try {
      const result = await mqttService.authenticateWithBroker({
        wsPathOrUrl: mqttWsPath,
        topicPrefix: mqttTopicPrefix,
        username: cleanUser,
        password,
      });

      const totpStatus = await fetchTotpStatus({
        username: cleanUser,
        password,
        isDemo: false,
        fallbackTotpEnabled: Boolean(result.profile?.totpEnabled),
        fallbackTotpRequiredGlobally: totpRequiredGlobally,
      });

      if (totpStatus.totpRequiredGlobally !== totpRequiredGlobally) {
        useSettingsStore.setState({
          totpRequiredGlobally: totpStatus.totpRequiredGlobally,
        });
      }

      const resolvedProfile: UserAccessProfile | null = result.profile
        ? {
            ...result.profile,
            totpEnabled: totpStatus.totpEnabled,
            ...(totpStatus.totpEnrolledAt
              ? { totpEnrolledAt: totpStatus.totpEnrolledAt }
              : {}),
          }
        : totpStatus.totpEnabled
          ? {
              username: cleanUser,
              displayName: cleanUser,
              role: result.role,
              enabled: true,
              roommateDevice: '',
              assignedRooms: [],
              assignedDevices: [],
              allowRoomList: false,
              mustChangePassword: false,
              totpEnabled: true,
              ...(totpStatus.totpEnrolledAt
                ? { totpEnrolledAt: totpStatus.totpEnrolledAt }
                : {}),
              updatedAt: Date.now(),
            }
          : null;

      if (totpStatus.requiresVerification) {
        setTotpCode('');
        setPendingTotp({
          kind: 'live',
          username: cleanUser,
          password,
          role: result.role,
          profile: resolvedProfile,
        });
        setAuthStatus('unauthenticated', null);
        return;
      }

      useSettingsStore.getState().updateSettings({
        mqttUsername: cleanUser,
        mqttPassword: password,
      });

      establishLiveSession({
        username: cleanUser,
        role: result.role,
        mode: 'dynamic_security',
        profileOverride: resolvedProfile,
        mqttPassword: password,
        sessionTimeoutHours: useSettingsStore.getState().sessionTimeoutHours,
        totpSetupRequired: totpStatus.requiresSetup,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to authenticate with Mosquitto.';
      setLocalError(msg);
      setAuthStatus('error', msg);
    }
  };

  const handleDemoButtonClick = (demoUsername: string) => {
    setLocalError(null);
    const demoRec = getDemoTotpRecord(demoUsername);
    const totpEnabled = Boolean(demoRec?.enabled);
    if (totpEnabled) {
      setTotpCode('');
      setPendingTotp({ kind: 'demo', username: demoUsername });
      return;
    }
    onDemoLogin(demoUsername, {
      totpSetupRequired: totpRequiredGlobally && !totpEnabled,
    });
  };

  const handleTotpVerifySubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!pendingTotp) return;
    const cleanCode = totpCode.trim();
    if (!cleanCode) {
      setLocalError('Please enter your 6-digit authenticator code or a recovery code.');
      return;
    }

    setLocalError(null);
    setAuthStatus('authenticating', null);

    try {
      await verifyTotpLoginCode({
        username: pendingTotp.username,
        password: pendingTotp.kind === 'live' ? pendingTotp.password : '',
        code: cleanCode,
        isDemo: pendingTotp.kind === 'demo',
      });

      if (pendingTotp.kind === 'demo') {
        const targetUser = pendingTotp.username;
        setPendingTotp(null);
        setTotpCode('');
        setAuthStatus('unauthenticated', null);
        onDemoLogin(targetUser, { totpSetupRequired: false });
        return;
      }

      useSettingsStore.getState().updateSettings({
        mqttUsername: pendingTotp.username,
        mqttPassword: pendingTotp.password,
      });

      establishLiveSession({
        username: pendingTotp.username,
        role: pendingTotp.role,
        mode: 'dynamic_security',
        profileOverride: pendingTotp.profile,
        mqttPassword: pendingTotp.password,
        sessionTimeoutHours: useSettingsStore.getState().sessionTimeoutHours,
        totpSetupRequired: false,
      });
      setPendingTotp(null);
      setTotpCode('');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Invalid authenticator code or recovery code.';
      setLocalError(msg);
      setAuthStatus('error', msg);
    }
  };

  const handleOidcLogin = async () => {
    setLocalError(null);
    setAuthStatus('authenticating', null);
    try {
      const provider = getAuthProvider('oidc');
      if (provider.startSsoLogin) {
        await provider.startSsoLogin(oidcConfig);
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to start OIDC login.';
      setLocalError(msg);
      setAuthStatus('error', msg);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-top-actions">
        <button
          type="button"
          className="btn"
          onClick={onOpenManual}
          title="Open Operations Manual"
          aria-label="Open Operations Manual"
        >
          <BookOpen size={15} />
          <span className="auth-manual-btn-label">Operations Manual</span>
        </button>
        <button
          type="button"
          className="btn"
          onClick={onOpenAbout}
          title="About HomePulse"
          aria-label="About HomePulse"
        >
          <Info size={15} />
          <span className="auth-about-btn-label">About</span>
        </button>
        <button
          type="button"
          className="btn btn-icon"
          onClick={toggleTheme}
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          aria-label="Toggle color theme"
        >
          {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>
      </div>

      <div className="auth-card">
        <div className="auth-brand">
          <div className="brand-logo auth-brand-logo">
            <Activity size={24} />
          </div>
          <div>
            <h1 className="auth-title">HomePulse</h1>
            <p className="auth-subtitle">
              Smart Home Control for FHEM · {formatVersionBadge(appVersion)}
            </p>
          </div>
        </div>

        <div className="auth-mode-row">
          <span className="pill pill-accent">
            <KeyRound size={12} />
            {authMode === 'oidc'
              ? 'Auth: OIDC / Keycloak SSO'
              : 'Auth: Mosquitto Dynamic Security'}
          </span>
        </div>

        {displayedError && (
          <div className="plot-error-banner" role="alert">
            <AlertCircle size={15} color="var(--accent-rose)" style={{ flexShrink: 0 }} />
            <span>{displayedError}</span>
          </div>
        )}

        {pendingTotp ? (
          <form
            className="auth-form"
            onSubmit={(e) => void handleTotpVerifySubmit(e)}
          >
            <div className="change-password-account">
              <div className="user-avatar is-admin">
                <ShieldCheck size={16} />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontWeight: 600, fontSize: 13.5 }}>
                  Two-Factor Verification
                </div>
                <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                  @{pendingTotp.username}
                </div>
              </div>
            </div>

            <p className="auth-hint" style={{ margin: 0 }}>
              Enter the 6-digit code from your authenticator app, or one of your
              saved one-time recovery codes.
            </p>

            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label" htmlFor="login-totp-code">
                Verification Code
              </label>
              <input
                id="login-totp-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                className="field-input totp-otp-input mono"
                placeholder="000000 or XXXX-XXXX"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                disabled={isBusy}
                required
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary auth-submit-btn"
              disabled={isBusy}
            >
              <ShieldCheck size={15} />
              {isBusy ? 'Verifying Code…' : 'Verify & Sign In'}
            </button>

            <button
              type="button"
              className="btn auth-submit-btn"
              disabled={isBusy}
              onClick={() => {
                setPendingTotp(null);
                setTotpCode('');
                setPassword('');
                setLocalError(null);
                setAuthStatus('unauthenticated', null);
              }}
            >
              <ArrowLeft size={14} />
              Back to Sign In
            </button>
          </form>
        ) : authMode === 'oidc' ? (
          <div className="auth-oidc-box">
            <p className="auth-hint">
              Sign in with your configured Identity Provider. Your group membership
              (<code className="mono">{oidcConfig.adminGroup}</code> or{' '}
              <code className="mono">{oidcConfig.userGroup}</code>) determines your access scope.
            </p>
            {oidcConfig.issuer && (
              <div className="auth-issuer mono" title={oidcConfig.issuer}>
                Issuer: {oidcConfig.issuer}
              </div>
            )}
            <button
              type="button"
              className="btn btn-primary auth-submit-btn"
              disabled={isBusy}
              onClick={() => void handleOidcLogin()}
            >
              <LogIn size={15} />
              {isBusy ? 'Redirecting to SSO…' : 'Sign in with Keycloak / OIDC'}
            </button>
          </div>
        ) : (
          <form className="auth-form" onSubmit={(e) => void handlePasswordSubmit(e)}>
            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label" htmlFor="login-username">
                Username
              </label>
              <input
                id="login-username"
                type="text"
                className="field-input"
                autoComplete="username"
                placeholder="admin or username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={isBusy}
                required
              />
            </div>

            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label" htmlFor="login-password">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                className="field-input"
                autoComplete="current-password"
                placeholder="Mosquitto Dynamic Security password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={isBusy}
                required
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary auth-submit-btn"
              disabled={isBusy}
            >
              <LogIn size={15} />
              {isBusy ? 'Authenticating via Mosquitto…' : 'Sign In'}
            </button>
          </form>
        )}

        {!pendingTotp && demoModeEnabled && (
          <>
            <div className="auth-divider">
              <span>Interactive Demo Mode (No FHEM Required)</span>
            </div>

            <div className="auth-demo-grid">
              <button
                type="button"
                className="auth-demo-btn"
                onClick={() => handleDemoButtonClick('admin')}
                disabled={isBusy}
              >
                <div className="auth-demo-head">
                  <Shield size={15} color="var(--accent-sky)" />
                  <strong>Admin Demo</strong>
                  <span className="pill pill-accent" style={{ padding: '1px 7px', fontSize: 10.5 }}>
                    Admin
                  </span>
                </div>
                <span className="auth-demo-desc">
                  Full rooms, categories, search, plots, device editing &amp; user management
                </span>
              </button>

              <button
                type="button"
                className="auth-demo-btn"
                onClick={() => handleDemoButtonClick('alex')}
                disabled={isBusy}
              >
                <div className="auth-demo-head">
                  <User size={15} color="var(--accent-emerald)" />
                  <strong>Alex (Restricted User)</strong>
                  <span className="pill pill-good" style={{ padding: '1px 7px', fontSize: 10.5 }}>
                    User
                  </span>
                </div>
                <span className="auth-demo-desc">
                  Home Dashboard only: Climate, Doors/Windows, Weather, Roommate &amp; assigned rooms/devices
                </span>
              </button>

              <button
                type="button"
                className="auth-demo-btn auth-demo-btn-compact"
                onClick={() => handleDemoButtonClick('guest')}
                disabled={isBusy}
              >
                <div className="auth-demo-head">
                  <Play size={14} color="var(--accent-amber)" />
                  <strong>Guest (Wohnzimmer only)</strong>
                  <span className="pill" style={{ padding: '1px 7px', fontSize: 10.5 }}>
                    User
                  </span>
                </div>
              </button>
            </div>
          </>
        )}

        <div className="auth-footer-row">
          <button
            type="button"
            className="auth-manual-link"
            onClick={onOpenManual}
          >
            <BookOpen size={14} aria-hidden="true" />
            <span>Operations Manual</span>
          </button>
          <span className="app-footer-sep" aria-hidden="true">
            ·
          </span>
          <button
            type="button"
            className="auth-manual-link"
            onClick={onOpenAbout}
          >
            <Info size={14} aria-hidden="true" />
            <span>About</span>
          </button>
        </div>
      </div>
    </div>
  );
}
