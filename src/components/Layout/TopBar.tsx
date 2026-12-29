import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  ChevronDown,
  Clock,
  Download,
  Home,
  Info,
  KeyRound,
  LogOut,
  Maximize2,
  Menu,
  Moon,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Sun,
  User,
  Wifi,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import {
  formatRelativeAge,
  formatTtlRemaining,
  useNowTick,
} from '../../hooks/useRelativeTime';
import {
  canManualSync,
  canSearchDevices,
  isAdminRole,
} from '../../lib/auth/rbac';
import { formatSessionRemaining } from '../../lib/auth/sessionStorage';
import { useDeviceStore } from '../../store/useDeviceStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { AuthMode, UserRole } from '../../types/auth';
import type { NavView } from './Sidebar';

interface TopBarProps {
  userRole: UserRole;
  username: string;
  userDisplayName: string;
  authMode: AuthMode;
  sessionExpiresAt?: number;
  totpEnabled?: boolean;
  showNavigationMenu?: boolean;
  activeView?: NavView;
  onSelectView?: (view: NavView) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onOpenMobileMenu: () => void;
  onManualSync: () => void;
  onOpenSettings: () => void;
  onOpenManual: () => void;
  onOpenAbout: () => void;
  onOpenChangePassword: () => void;
  onOpenTotp: () => void;
  onEnterKiosk: () => void;
  onLogout: () => void;
  canInstallApp: boolean;
  onInstallApp: () => void;
}

export function TopBar({
  userRole,
  username,
  userDisplayName,
  authMode,
  sessionExpiresAt,
  totpEnabled = false,
  showNavigationMenu = false,
  activeView,
  onSelectView,
  searchQuery,
  onSearchChange,
  onOpenMobileMenu,
  onManualSync,
  onOpenSettings,
  onOpenManual,
  onOpenAbout,
  onOpenChangePassword,
  onOpenTotp,
  onEnterKiosk,
  onLogout,
  canInstallApp,
  onInstallApp,
}: TopBarProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const userMenuRef = useRef<HTMLDivElement | null>(null);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const now = useNowTick(15000);
  const isAdmin = isAdminRole(userRole);
  const allowSearch = canSearchDevices(userRole);
  const allowSync = canManualSync(userRole);

  const syncStatus = useDeviceStore((s) => s.syncStatus);
  const lastSyncedAt = useDeviceStore((s) => s.lastSyncedAt);
  const mqttStatus = useDeviceStore((s) => s.mqttStatus);
  const mqttError = useDeviceStore((s) => s.mqttError);
  const dataSourceMode = useDeviceStore((s) => s.dataSourceMode);

  const cacheTtlMs = useSettingsStore((s) => s.cacheTtlMs);
  const theme = useSettingsStore((s) => s.theme);
  const toggleTheme = useSettingsStore((s) => s.toggleTheme);

  // Global keyboard shortcut ("/" or Ctrl+K) to focus search — Admin only
  useEffect(() => {
    if (!allowSearch) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
      } else if (!isEditable && e.key === '/') {
        e.preventDefault();
        inputRef.current?.focus();
      } else if (e.key === 'Escape' && document.activeElement === inputRef.current) {
        onSearchChange('');
        inputRef.current?.blur();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [allowSearch, onSearchChange]);

  // Close account dropdown menu on outside click or Escape
  useEffect(() => {
    if (!userMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        userMenuRef.current &&
        !userMenuRef.current.contains(e.target as Node)
      ) {
        setUserMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [userMenuOpen]);

  const sessionRemainingLabel = formatSessionRemaining(sessionExpiresAt, now);

  const mqttPillClass =
    mqttStatus === 'connected'
      ? 'pill-good'
      : mqttStatus === 'connecting' || mqttStatus === 'reconnecting'
        ? 'pill-warn'
        : 'pill-critical';

  const mqttLabel =
    dataSourceMode === 'demo'
      ? 'MQTT Demo'
      : mqttStatus === 'connected'
        ? 'MQTT Live'
        : mqttStatus === 'connecting'
          ? 'Connecting'
          : mqttStatus === 'reconnecting'
            ? 'Reconnecting'
            : 'MQTT Offline';

  const ageLabel = formatRelativeAge(lastSyncedAt, now);
  const ttlLabel = formatTtlRemaining(lastSyncedAt, cacheTtlMs, now);

  return (
    <header className="topbar">
      <div className="topbar-left">
        {isAdmin ? (
          <>
            <button
              type="button"
              className="menu-btn"
              aria-label="Open navigation menu"
              onClick={onOpenMobileMenu}
            >
              <Menu size={18} />
            </button>

            {allowSearch && (
              <div className="search-box">
                <Search size={15} className="search-icon" />
                <input
                  ref={inputRef}
                  type="search"
                  className="search-input"
                  placeholder="Search devices, rooms, groups, readings..."
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  aria-label="Search FHEM devices"
                />
                {searchQuery ? (
                  <button
                    type="button"
                    className="search-clear"
                    aria-label="Clear search"
                    onClick={() => onSearchChange('')}
                  >
                    <X size={15} />
                  </button>
                ) : (
                  <span className="search-kbd hide-mobile">/</span>
                )}
              </div>
            )}
          </>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {showNavigationMenu && (
              <button
                type="button"
                className="menu-btn"
                aria-label="Open navigation menu"
                onClick={onOpenMobileMenu}
              >
                <Menu size={18} />
              </button>
            )}
            <div className="brand-mark">
              <div className="brand-logo" style={{ width: 32, height: 32 }}>
                <Activity size={17} />
              </div>
              <div>
                <div className="brand-title" style={{ fontSize: 15 }}>
                  HomePulse
                </div>
                <div className="brand-sub">Home Dashboard</div>
              </div>
            </div>
            {!showNavigationMenu && onSelectView && (
              <nav
                className="topbar-user-nav"
                aria-label="User views"
              >
                <button
                  type="button"
                  className={`topbar-nav-pill ${
                    activeView?.kind !== 'energy' ? 'active' : ''
                  }`}
                  onClick={() => onSelectView({ kind: 'home' })}
                >
                  <Home size={13} />
                  <span>Home</span>
                </button>
                <button
                  type="button"
                  className={`topbar-nav-pill ${
                    activeView?.kind === 'energy' ? 'active' : ''
                  }`}
                  onClick={() => onSelectView({ kind: 'energy' })}
                >
                  <Zap size={13} />
                  <span>Energy &amp; Costs</span>
                </button>
              </nav>
            )}
          </div>
        )}
      </div>

      <div className="topbar-right">
        {isAdmin ? (
          <button
            type="button"
            className={`pill ${mqttPillClass}`}
            style={{ cursor: 'pointer' }}
            onClick={onOpenSettings}
            title={
              mqttError
                ? `MQTT error: ${mqttError}`
                : 'Inspect MQTT connection settings & live messages'
            }
          >
            {mqttStatus === 'connected' ? <Wifi size={13} /> : <WifiOff size={13} />}
            <span>{mqttLabel}</span>
          </button>
        ) : (
          <span
            className={`pill ${mqttPillClass}`}
            title={
              mqttError
                ? `MQTT: ${mqttError}`
                : mqttStatus === 'connected'
                  ? 'Connected to live MQTT updates'
                  : `MQTT status: ${mqttStatus}`
            }
          >
            {mqttStatus === 'connected' ? <Wifi size={13} /> : <WifiOff size={13} />}
            <span>{mqttLabel}</span>
          </span>
        )}

        {isAdmin && (
          <span
            className="pill hide-mobile tabular"
            title={`Last jsonlist2 sync: ${
              lastSyncedAt ? new Date(lastSyncedAt).toLocaleString() : 'never'
            }`}
          >
            {ageLabel} · {ttlLabel}
          </span>
        )}

        {allowSync && (
          <button
            type="button"
            className="btn"
            onClick={onManualSync}
            disabled={syncStatus === 'syncing'}
            title="Force manual FHEM jsonlist2 sync now"
          >
            <RefreshCw size={14} className={syncStatus === 'syncing' ? 'spin' : ''} />
            <span className="hide-mobile">
              {syncStatus === 'syncing' ? 'Syncing…' : 'Sync'}
            </span>
          </button>
        )}

        <div className="topbar-user-menu" ref={userMenuRef}>
          <button
            type="button"
            className={`pill topbar-user-btn ${isAdmin ? 'pill-accent' : ''}`}
            aria-haspopup="menu"
            aria-expanded={userMenuOpen}
            aria-label="Account menu"
            title={`Account menu: ${userDisplayName} (${userRole})`}
            onClick={() => setUserMenuOpen((prev) => !prev)}
          >
            {isAdmin ? <Shield size={12} /> : <User size={12} />}
            <span className="topbar-user-name">{userDisplayName}</span>
            <ChevronDown
              size={12}
              className={`topbar-user-chevron ${userMenuOpen ? 'is-open' : ''}`}
            />
          </button>

          {userMenuOpen && (
            <div className="topbar-user-dropdown" role="menu" aria-label="User account actions">
              <div className="topbar-user-dropdown-head">
                <div className="topbar-user-dropdown-title-row">
                  <span className="topbar-user-dropdown-name">{userDisplayName}</span>
                  <span
                    className={`pill ${isAdmin ? 'pill-accent' : 'pill-good'}`}
                    style={{ padding: '1px 7px', fontSize: 10.5 }}
                  >
                    {userRole}
                  </span>
                </div>
                <div className="mono topbar-user-dropdown-handle">@{username}</div>
                <div
                  className="topbar-user-dropdown-session tabular"
                  title="Sliding session timeout automatically resets whenever you access HomePulse"
                >
                  <Clock size={11} />
                  <span>Session expires in {sessionRemainingLabel}</span>
                </div>
              </div>

              <div className="topbar-user-dropdown-divider" />

              <button
                type="button"
                role="menuitem"
                className="topbar-user-dropdown-item"
                onClick={() => {
                  setUserMenuOpen(false);
                  onOpenChangePassword();
                }}
              >
                <KeyRound size={14} />
                <span>
                  {authMode === 'oidc' ? 'Account & Password' : 'Change Password'}
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                className="topbar-user-dropdown-item"
                onClick={() => {
                  setUserMenuOpen(false);
                  onOpenTotp();
                }}
              >
                <ShieldCheck size={14} />
                <span style={{ flex: 1 }}>
                  {authMode === 'oidc' ? 'Two-Factor Auth (SSO)' : 'Two-Factor Auth (2FA)'}
                </span>
                {authMode !== 'oidc' && (
                  <span
                    className={`pill topbar-user-dropdown-badge ${totpEnabled ? 'pill-good' : ''}`}
                  >
                    {totpEnabled ? 'On' : 'Off'}
                  </span>
                )}
              </button>

              <button
                type="button"
                role="menuitem"
                className="topbar-user-dropdown-item is-danger"
                onClick={() => {
                  setUserMenuOpen(false);
                  onLogout();
                }}
              >
                <LogOut size={14} />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>

        {canInstallApp && (
          <button
            type="button"
            className="btn btn-icon"
            onClick={onInstallApp}
            title="Install HomePulse App"
            aria-label="Install HomePulse App"
          >
            <Download size={15} />
          </button>
        )}

        <button
          type="button"
          className="btn btn-icon"
          onClick={onEnterKiosk}
          title="Enter Kiosk Mode (Fullscreen · Shift+K)"
          aria-label="Enter Kiosk Mode"
        >
          <Maximize2 size={15} />
        </button>

        <button
          type="button"
          className="btn btn-icon"
          onClick={onOpenManual}
          title="Operations Manual"
          aria-label="Open Operations Manual"
        >
          <BookOpen size={15} />
        </button>

        <button
          type="button"
          className="btn btn-icon"
          onClick={onOpenAbout}
          title="About HomePulse"
          aria-label="About HomePulse"
        >
          <Info size={15} />
        </button>

        <button
          type="button"
          className="btn btn-icon"
          onClick={toggleTheme}
          title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          aria-label="Toggle color theme"
        >
          {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
        </button>

        <button
          type="button"
          className="btn btn-icon"
          onClick={onLogout}
          title="Sign out"
          aria-label="Sign out"
        >
          <LogOut size={15} />
        </button>
      </div>
    </header>
  );
}
