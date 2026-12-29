import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Eye,
  EyeOff,
  LineChart,
  Play,
  Radio,
  RefreshCw,
} from 'lucide-react';
import { UserManagementView } from './components/Admin/UserManagementView';
import { ChangePasswordModal } from './components/Auth/ChangePasswordModal';
import { LoginView } from './components/Auth/LoginView';
import { TotpSetupModal } from './components/Auth/TotpSetupModal';
import { DeviceDetailModal } from './components/Devices/DeviceDetailModal';
import { DeviceGrid } from './components/Devices/DeviceGrid';
import { EnergyDashboardView } from './components/Energy/EnergyDashboardView';
import { HomeDashboard } from './components/Home/HomeDashboard';
import { UserHomeDashboard } from './components/Home/UserHomeDashboard';
import { AboutModal } from './components/Layout/AboutModal';
import { KioskBar } from './components/Layout/KioskBar';
import { OperationsManualModal } from './components/Layout/OperationsManualModal';
import { CATEGORY_META, Sidebar, type NavView } from './components/Layout/Sidebar';
import { TopBar } from './components/Layout/TopBar';
import { DbLogPlotWidget } from './components/Plots/DbLogPlotWidget';
import { PlotEditorModal } from './components/Plots/PlotEditorModal';
import { PlotsView } from './components/Plots/PlotsView';
import { SettingsView } from './components/Settings/SettingsView';
import { formatVersionBadge, loadRuntimeConfig } from './config/runtimeConfig';
import { useHomePulseRuntime } from './hooks/useHomePulseRuntime';
import { useKioskMode } from './hooks/useKioskMode';
import { usePwaInstall } from './hooks/usePwaInstall';
import { getAuthProvider } from './lib/auth/authProvider';
import {
  canSearchDevices,
  canUserViewRoomList,
  guardNavView,
  isAdminRole,
  resolveUserAllowedDevices,
} from './lib/auth/rbac';
import { resolveManualLaunchTarget } from './lib/docs/operationsManual';
import { computeVisibleInventory, isRoomHidden } from './lib/fhem/visibility';
import { parseKioskLaunchParams } from './lib/kiosk';
import { mqttService } from './lib/mqtt/mqttService';
import { useAuthStore } from './store/useAuthStore';
import { useDeviceStore } from './store/useDeviceStore';
import { useSettingsStore } from './store/useSettingsStore';
import type { PlotWidgetConfig } from './types/fhem';

export function App() {
  const launchParams = useMemo(
    () =>
      parseKioskLaunchParams(
        typeof window !== 'undefined' ? window.location.search : ''
      ),
    []
  );

  const [activeView, setActiveView] = useState<NavView>(() => {
    if (launchParams.room) return { kind: 'room', room: launchParams.room };
    if (launchParams.category) {
      return { kind: 'category', category: launchParams.category };
    }
    if (launchParams.view === 'all') return { kind: 'all' };
    if (launchParams.view === 'plots') return { kind: 'plots' };
    if (launchParams.view === 'energy') return { kind: 'energy' };
    return { kind: 'home' };
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [inspectedDevice, setInspectedDevice] = useState<string | null>(null);
  const [inspectInitialTab, setInspectInitialTab] = useState<
    'overview' | 'history'
  >('overview');
  const [editingRoomPlot, setEditingRoomPlot] =
    useState<PlotWidgetConfig | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [totpModalOpen, setTotpModalOpen] = useState(false);

  const initialManualTarget = useMemo(
    () =>
      typeof window !== 'undefined'
        ? resolveManualLaunchTarget(window.location.search, window.location.hash)
        : { open: false, section: null },
    []
  );

  const [manualOpen, setManualOpen] = useState<boolean>(
    initialManualTarget.open
  );
  const [manualSection, setManualSection] = useState<string | null>(
    initialManualTarget.section
  );

  const handleOpenManual = (section?: string) => {
    setManualSection(section || null);
    setManualOpen(true);
  };

  const handleCloseManual = () => {
    setManualOpen(false);
    setManualSection(null);
  };

  const handleInspectDevice = (deviceName: string) => {
    setInspectInitialTab('overview');
    setInspectedDevice(deviceName);
  };

  const handleOpenDeviceHistory = (deviceName: string) => {
    setInspectInitialTab('history');
    setInspectedDevice(deviceName);
  };

  const { syncFromFhem, loadDemoHome, switchToLive, sendCommand } =
    useHomePulseRuntime();

  const session = useAuthStore((s) => s.session);
  const authMode = useAuthStore((s) => s.authMode);
  const oidcConfig = useAuthStore((s) => s.oidcConfig);
  const loginAsDemoUser = useAuthStore((s) => s.loginAsDemoUser);
  const logoutAuth = useAuthStore((s) => s.logout);

  const isAdmin = isAdminRole(session?.role);
  const canAccessRoomList = canUserViewRoomList(session?.role, session?.profile);
  const loginDemoModeEnabled = useSettingsStore((s) => s.loginDemoModeEnabled);
  const totpRequiredGlobally = useSettingsStore((s) => s.totpRequiredGlobally);
  const runtimeConfigLoaded = useSettingsStore((s) => s.runtimeConfigLoaded);

  // Support optional `?demo=admin|alex|guest` query parameter for automated demo walkthroughs & screenshots
  useEffect(() => {
    if (typeof window === 'undefined' || !runtimeConfigLoaded) return;
    if (!loginDemoModeEnabled) return;
    const params = new URLSearchParams(window.location.search);
    const demoUser = params.get('demo')?.trim();
    if (!demoUser) return;
    const current = useAuthStore.getState().session;
    if (current && !current.isDemo) return;
    if (!current || current.username.toLowerCase() !== demoUser.toLowerCase()) {
      const demoSession = useAuthStore
        .getState()
        .loginAsDemoUser(
          demoUser,
          useSettingsStore.getState().sessionTimeoutHours
        );
      if (demoSession) {
        loadDemoHome();
      }
    }
  }, [loadDemoHome, runtimeConfigLoaded, loginDemoModeEnabled]);

  // Enforce strict route guard whenever role or user profile changes
  useEffect(() => {
    if (!session) return;
    const guarded = guardNavView(activeView, session.role, session.profile);
    if (
      guarded.kind !== activeView.kind ||
      (guarded.kind === 'room' &&
        activeView.kind === 'room' &&
        guarded.room !== activeView.room)
    ) {
      setActiveView(guarded);
    }
    if (!isAdminRole(session.role)) {
      setSearchQuery('');
      setInspectedDevice(null);
      setEditingRoomPlot(null);
      if (!canUserViewRoomList(session.role, session.profile)) {
        setMobileMenuOpen(false);
      }
    }
  }, [session, activeView]);

  const handleDemoLogin = (
    username: string,
    opts?: { totpSetupRequired?: boolean }
  ) => {
    if (!loginDemoModeEnabled) return;
    const demoSession = loginAsDemoUser(
      username,
      useSettingsStore.getState().sessionTimeoutHours,
      opts
    );
    if (demoSession) {
      if (
        !demoSession.profile.mustChangePassword &&
        !demoSession.totpSetupRequired
      ) {
        loadDemoHome();
      }
      setActiveView(
        guardNavView({ kind: 'home' }, demoSession.role, demoSession.profile)
      );
    }
  };

  const handleLogout = () => {
    const current = useAuthStore.getState().session;
    mqttService.disconnect();
    useSettingsStore.getState().updateSettings({ mqttPassword: '' });
    logoutAuth();
    setChangePasswordOpen(false);
    setTotpModalOpen(false);
    setSearchQuery('');
    setInspectedDevice(null);
    setEditingRoomPlot(null);
    setActiveView({ kind: 'home' });
    void loadRuntimeConfig({ forceRefresh: true }).then((cfg) => {
      useSettingsStore.getState().applyRuntimeDefaults(cfg);
    });
    if (authMode === 'oidc' && current && !current.isDemo) {
      const provider = getAuthProvider('oidc');
      if (provider.endSession) {
        void provider.endSession(oidcConfig, current);
      }
    }
  };

  const appVersion = useSettingsStore((s) => s.appVersion);
  const kioskKeepAwake = useSettingsStore((s) => s.kioskKeepAwake);
  const kiosk = useKioskMode({
    initialKiosk: launchParams.kiosk,
    lockedByUrl: launchParams.kiosk,
    keepAwake: kioskKeepAwake,
  });
  const pwa = usePwaInstall();

  const deviceIds = useDeviceStore((s) => s.deviceIds);
  const visibleDeviceIds = useDeviceStore((s) => s.visibleDeviceIds);
  const rooms = useDeviceStore((s) => s.rooms);
  const roomIndex = useDeviceStore((s) => s.roomIndex);
  const categoryIndex = useDeviceStore((s) => s.categoryIndex);
  const syncStatus = useDeviceStore((s) => s.syncStatus);
  const syncError = useDeviceStore((s) => s.syncError);
  const dataSourceMode = useDeviceStore((s) => s.dataSourceMode);
  const showSystemDevices = useSettingsStore((s) => s.showSystemDevices);
  const hiddenRooms = useSettingsStore((s) => s.hiddenRooms);
  const hiddenDevices = useSettingsStore((s) => s.hiddenDevices);
  const widgetTypeOverrides = useSettingsStore((s) => s.widgetTypeOverrides);
  const sensorKindOverrides = useSettingsStore((s) => s.sensorKindOverrides);
  const aliasOverrides = useSettingsStore((s) => s.aliasOverrides);
  const roomOverrides = useSettingsStore((s) => s.roomOverrides);
  const toggleHiddenRoom = useSettingsStore((s) => s.toggleHiddenRoom);
  const plotWidgets = useSettingsStore((s) => s.plotWidgets);
  const savePlotWidget = useSettingsStore((s) => s.savePlotWidget);
  const deletePlotWidget = useSettingsStore((s) => s.deletePlotWidget);
  const togglePlotOnDashboard = useSettingsStore(
    (s) => s.togglePlotOnDashboard
  );

  const inventory = useMemo(
    () =>
      computeVisibleInventory(
        useDeviceStore.getState().devices,
        deviceIds,
        visibleDeviceIds,
        rooms,
        roomIndex,
        categoryIndex,
        {
          hiddenRooms,
          hiddenDevices,
          showSystemDevices,
          widgetTypeOverrides,
          sensorKindOverrides,
          roomOverrides,
        }
      ),
    [
      deviceIds,
      visibleDeviceIds,
      rooms,
      roomIndex,
      categoryIndex,
      hiddenRooms,
      hiddenDevices,
      showSystemDevices,
      widgetTypeOverrides,
      sensorKindOverrides,
      roomOverrides,
    ]
  );

  const trimmedQuery = canSearchDevices(session?.role)
    ? searchQuery.trim().toLowerCase()
    : '';

  // Search computes matching IDs directly from visible store state when query changes (Admin only)
  const searchResultIds = useMemo(() => {
    if (!trimmedQuery) return [];
    const devicesMap = useDeviceStore.getState().devices;
    const pool = inventory.allVisibleDeviceIds;
    return pool.filter((id) => {
      const d = devicesMap[id];
      if (!d) return false;
      const effWidgetType = widgetTypeOverrides[d.name] ?? d.widgetType;
      const effAlias = aliasOverrides[d.name] ?? d.alias;
      const effRooms = roomOverrides[d.name] ?? d.rooms;
      if (effAlias.toLowerCase().includes(trimmedQuery)) return true;
      if (d.name.toLowerCase().includes(trimmedQuery)) return true;
      if (d.type.toLowerCase().includes(trimmedQuery)) return true;
      if (d.group.toLowerCase().includes(trimmedQuery)) return true;
      if (effWidgetType.toLowerCase().includes(trimmedQuery)) return true;
      if (d.category.toLowerCase().includes(trimmedQuery)) return true;
      if (effRooms.some((r) => r.toLowerCase().includes(trimmedQuery))) return true;
      for (const [k, reading] of Object.entries(d.readings)) {
        if (
          k.toLowerCase().includes(trimmedQuery) ||
          reading.value.toLowerCase().includes(trimmedQuery)
        ) {
          return true;
        }
      }
      return false;
    });
  }, [
    trimmedQuery,
    inventory.allVisibleDeviceIds,
    widgetTypeOverrides,
    aliasOverrides,
    roomOverrides,
  ]);

  const userScope = useMemo(() => {
    if (!session || isAdmin) return null;
    return resolveUserAllowedDevices({
      profile: session.profile,
      devices: useDeviceStore.getState().devices,
      visibleDeviceIds,
      hiddenRooms,
      hiddenDevices,
      widgetTypeOverrides,
      sensorKindOverrides,
      roomOverrides,
      aliasOverrides,
    });
  }, [
    session,
    isAdmin,
    deviceIds,
    visibleDeviceIds,
    hiddenRooms,
    hiddenDevices,
    widgetTypeOverrides,
    sensorKindOverrides,
    roomOverrides,
    aliasOverrides,
  ]);

  const handleSelectView = (view: NavView) => {
    setSearchQuery('');
    setActiveView(guardNavView(view, session?.role, session?.profile));
  };

  const handleEnterKiosk = () => {
    setSearchQuery('');
    setMobileMenuOpen(false);
    if (
      activeView.kind === 'settings' ||
      activeView.kind === 'users' ||
      (!isAdmin && !canAccessRoomList)
    ) {
      setActiveView({ kind: 'home' });
    }
    void kiosk.enterKiosk();
  };

  // Authentication Gate (Operations Manual & About remain accessible even before sign-in)
  if (!session) {
    return (
      <>
        <LoginView
          demoModeEnabled={runtimeConfigLoaded && loginDemoModeEnabled}
          onDemoLogin={handleDemoLogin}
          onOpenManual={() => handleOpenManual()}
          onOpenAbout={() => setAboutOpen(true)}
        />
        <OperationsManualModal
          open={manualOpen}
          initialSection={manualSection}
          onClose={handleCloseManual}
        />
        <AboutModal
          open={aboutOpen}
          onClose={() => setAboutOpen(false)}
          onOpenManual={() => handleOpenManual()}
        />
      </>
    );
  }

  // Mandatory first-login / admin-enforced password change gate
  const mustChangePassword = Boolean(
    session &&
      session.profile.mustChangePassword &&
      (session.mode === 'dynamic_security' || session.isDemo)
  );
  if (mustChangePassword) {
    return (
      <>
        <ChangePasswordModal
          open
          mandatory
          username={session.username}
          displayName={session.displayName}
          role={session.role}
          authMode={authMode}
          oidcIssuer={oidcConfig.issuer}
          isDemo={session.isDemo}
          onClose={() => {}}
          onLogout={handleLogout}
        />
        <OperationsManualModal
          open={manualOpen}
          initialSection={manualSection}
          onClose={handleCloseManual}
        />
        <AboutModal
          open={aboutOpen}
          onClose={() => setAboutOpen(false)}
          onOpenManual={() => handleOpenManual()}
        />
      </>
    );
  }

  // Mandatory first-login 2FA setup gate when global 2FA is enabled
  const mustSetupTotp = Boolean(
    session &&
      session.totpSetupRequired &&
      !session.profile.totpEnabled &&
      (session.mode === 'dynamic_security' || session.isDemo)
  );
  if (mustSetupTotp) {
    return (
      <>
        <TotpSetupModal
          open
          mandatory
          username={session.username}
          displayName={session.displayName}
          role={session.role}
          authMode={authMode}
          oidcIssuer={oidcConfig.issuer}
          isDemo={session.isDemo}
          totpEnabled={Boolean(session.profile.totpEnabled)}
          totpEnrolledAt={session.profile.totpEnrolledAt}
          totpRequiredGlobally={totpRequiredGlobally}
          onClose={() => {}}
          onLogout={handleLogout}
        />
        <OperationsManualModal
          open={manualOpen}
          initialSection={manualSection}
          onClose={handleCloseManual}
        />
        <AboutModal
          open={aboutOpen}
          onClose={() => setAboutOpen(false)}
          onOpenManual={() => handleOpenManual()}
        />
      </>
    );
  }

  const safeView = guardNavView(activeView, session.role, session.profile);
  const hasDevices = deviceIds.length > 0;
  const showSidebar = isAdmin || canAccessRoomList;
  const kioskVisibleRooms = isAdmin
    ? inventory.visibleRooms
    : canAccessRoomList
      ? (userScope?.assignedRoomNames ?? [])
      : [];

  return (
    <div
      className={`app-shell ${kiosk.isKiosk ? 'is-kiosk' : ''} ${
        !showSidebar ? 'is-user-restricted' : ''
      }`}
    >
      {showSidebar && !kiosk.isKiosk && (
        <Sidebar
          isAdmin={isAdmin}
          allowedRooms={userScope?.assignedRoomNames}
          allowedRoomIndex={userScope?.assignedRoomDevices}
          activeView={safeView}
          mobileOpen={mobileMenuOpen}
          onSelectView={handleSelectView}
          onOpenManual={() => handleOpenManual()}
          onOpenAbout={() => setAboutOpen(true)}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />
      )}

      <div className="main-area">
        {kiosk.isKiosk ? (
          <KioskBar
            isAdmin={isAdmin}
            activeView={safeView}
            visibleRooms={kioskVisibleRooms}
            onSelectView={handleSelectView}
            isFullscreen={kiosk.isFullscreen}
            isStandalone={kiosk.isStandalone}
            fullscreenSupported={kiosk.fullscreenSupported}
            wakeLockActive={kiosk.wakeLockActive}
            onToggleFullscreen={() => void kiosk.toggleFullscreen()}
            onOpenManual={() => handleOpenManual()}
            onExitKiosk={() => void kiosk.exitKiosk()}
          />
        ) : (
          <TopBar
            userRole={session.role}
            username={session.username}
            userDisplayName={session.displayName}
            authMode={authMode}
            sessionExpiresAt={session.expiresAt}
            totpEnabled={Boolean(session.profile.totpEnabled)}
            showNavigationMenu={showSidebar}
            activeView={safeView}
            onSelectView={handleSelectView}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            onManualSync={() => {
              if (!isAdmin) return;
              if (dataSourceMode === 'demo') {
                loadDemoHome();
              } else {
                void syncFromFhem();
              }
            }}
            onOpenSettings={() => handleSelectView({ kind: 'settings' })}
            onOpenManual={() => handleOpenManual()}
            onOpenAbout={() => setAboutOpen(true)}
            onOpenChangePassword={() => setChangePasswordOpen(true)}
            onOpenTotp={() => setTotpModalOpen(true)}
            onEnterKiosk={handleEnterKiosk}
            onLogout={handleLogout}
            canInstallApp={pwa.canInstall}
            onInstallApp={() => void pwa.promptInstall()}
          />
        )}

        <main className="content-wrap">
          {dataSourceMode === 'demo' && isAdmin && (
            <div className="banner banner-demo">
              <div className="banner-left">
                <Play size={16} color="var(--accent-sky)" />
                <span>
                  <strong>Demo Simulation Mode</strong> — Interactive simulated FHEM devices &amp; MQTT updates active.
                </span>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void switchToLive()}
              >
                <Radio size={13} />
                Connect to Live FHEM
              </button>
            </div>
          )}

          {syncError && dataSourceMode === 'live' && (
            <div className="banner banner-error" role="alert">
              <div className="banner-left">
                <AlertCircle size={17} color="var(--accent-rose)" />
                <span>
                  <strong>FHEMWEB discovery failed:</strong> {syncError}
                </span>
              </div>
              {isAdmin && (
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void syncFromFhem()}
                  >
                    <RefreshCw size={13} />
                    Retry
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={loadDemoHome}
                  >
                    <Play size={13} />
                    Load Demo Home
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Restricted User role: Home Dashboard, read-only Energy & Cost Dashboard, or assigned Room view */}
          {!isAdmin ? (
            safeView.kind === 'energy' ? (
              <EnergyDashboardView readOnly />
            ) : safeView.kind === 'room' && canAccessRoomList && userScope ? (
              (() => {
                const matchedRoom =
                  userScope.assignedRoomNames.find(
                    (r) =>
                      r.trim().toLowerCase() ===
                      safeView.room.trim().toLowerCase()
                  ) ?? safeView.room;
                const roomDeviceIds =
                  userScope.assignedRoomDevices[matchedRoom] ?? [];
                return (
                  <section
                    style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
                  >
                    <div className="page-header">
                      <div>
                        <h1 className="page-title">{matchedRoom}</h1>
                        <p className="page-subtitle tabular">
                          {roomDeviceIds.length} device
                          {roomDeviceIds.length === 1 ? '' : 's'} in room
                        </p>
                      </div>
                    </div>
                    {roomDeviceIds.length > 0 ? (
                      <DeviceGrid
                        deviceIds={roomDeviceIds}
                        groupByFhemGroup
                        readOnlyConfig
                        onCommand={sendCommand}
                      />
                    ) : (
                      <div className="empty-state">
                        <div style={{ fontWeight: 600 }}>
                          No visible devices in &ldquo;{matchedRoom}&rdquo;
                        </div>
                        <div
                          style={{
                            fontSize: 13,
                            color: 'var(--text-secondary)',
                          }}
                        >
                          Devices assigned to this room will appear here once
                          discovered from FHEM.
                        </div>
                      </div>
                    )}
                  </section>
                );
              })()
            ) : (
              <UserHomeDashboard
                profile={session.profile}
                onSelectRoom={
                  canAccessRoomList
                    ? (room) => handleSelectView({ kind: 'room', room })
                    : undefined
                }
                onCommand={sendCommand}
              />
            )
          ) : trimmedQuery ? (
            <section style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="page-header">
                <div>
                  <h1 className="page-title">Search Results</h1>
                  <p className="page-subtitle tabular">
                    {searchResultIds.length} device
                    {searchResultIds.length === 1 ? '' : 's'} matching &ldquo;{searchQuery}&rdquo;
                  </p>
                </div>
              </div>
              <DeviceGrid
                deviceIds={searchResultIds}
                showRoomBadge
                onCommand={sendCommand}
                onInspect={handleInspectDevice}
                onOpenHistory={handleOpenDeviceHistory}
              />
            </section>
          ) : safeView.kind === 'users' ? (
            <UserManagementView />
          ) : safeView.kind === 'energy' ? (
            <EnergyDashboardView
              onCommand={sendCommand}
              onInspect={handleInspectDevice}
              onOpenHistory={handleOpenDeviceHistory}
            />
          ) : safeView.kind === 'settings' ? (
            <SettingsView
              onManualSync={() => void syncFromFhem()}
              onLoadDemo={loadDemoHome}
              onSwitchToLive={() => void switchToLive()}
              onEnterKiosk={handleEnterKiosk}
              fullscreenSupported={kiosk.fullscreenSupported}
              wakeLockSupported={kiosk.wakeLockSupported}
              isStandalone={kiosk.isStandalone || pwa.isInstalled}
              canInstallApp={pwa.canInstall}
              isSecureContext={pwa.isSecureContext}
              onInstallApp={() => void pwa.promptInstall()}
            />
          ) : !hasDevices && syncStatus !== 'syncing' ? (
            <section className="empty-state">
              <h1 style={{ margin: 0, fontSize: 20 }}>Ready to connect to FHEM</h1>
              <p
                style={{
                  margin: 0,
                  maxWidth: 520,
                  fontSize: 14,
                  color: 'var(--text-secondary)',
                }}
              >
                HomePulse discovers your FHEM devices via{' '}
                <code className="mono">/fhem?cmd=jsonlist2&amp;XHR=1</code> and streams live
                state changes over Mosquitto WebSockets (<code className="mono">/ws</code>).
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void syncFromFhem()}
                >
                  <RefreshCw size={14} />
                  Discover FHEM Devices
                </button>
                <button type="button" className="btn" onClick={loadDemoHome}>
                  <Play size={14} />
                  Explore with Demo Home
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => handleSelectView({ kind: 'settings' })}
                >
                  Configure Endpoints
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => handleOpenManual()}
                >
                  <BookOpen size={14} />
                  Operations Manual
                </button>
              </div>
            </section>
          ) : safeView.kind === 'home' ? (
            <HomeDashboard
              onSelectRoom={(room) => handleSelectView({ kind: 'room', room })}
              onSelectCategory={(category) =>
                handleSelectView({ kind: 'category', category })
              }
              onOpenPlots={() => handleSelectView({ kind: 'plots' })}
              onCommand={sendCommand}
              onInspect={handleInspectDevice}
              onOpenHistory={handleOpenDeviceHistory}
            />
          ) : safeView.kind === 'plots' ? (
            <PlotsView />
          ) : safeView.kind === 'room' ? (
            (() => {
              const roomHidden = isRoomHidden(
                safeView.room,
                inventory.hiddenRoomSet
              );
              const roomDeviceIds = inventory.visibleRoomIndex[safeView.room] ?? [];
              const roomPlots = plotWidgets.filter(
                (p) =>
                  p.room &&
                  p.room.trim().toLowerCase() ===
                    safeView.room.trim().toLowerCase()
              );
              return (
                <section style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                  <div className="page-header">
                    <div>
                      <h1 className="page-title">{safeView.room}</h1>
                      <p className="page-subtitle tabular">
                        {roomHidden
                          ? 'This room is currently hidden from view'
                          : `${roomDeviceIds.length} device${roomDeviceIds.length === 1 ? '' : 's'} in room${
                              roomPlots.length > 0
                                ? ` · ${roomPlots.length} plot${roomPlots.length === 1 ? '' : 's'}`
                                : ''
                            }`}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        toggleHiddenRoom(safeView.room);
                        if (!roomHidden) {
                          handleSelectView({ kind: 'home' });
                        }
                      }}
                      title={roomHidden ? 'Show this room again' : 'Hide this entire room from view'}
                    >
                      {roomHidden ? <Eye size={13} /> : <EyeOff size={13} />}
                      {roomHidden ? 'Show Room' : 'Hide Room'}
                    </button>
                  </div>
                  {roomHidden ? (
                    <div className="empty-state">
                      <div style={{ fontWeight: 600 }}>Room &ldquo;{safeView.room}&rdquo; is hidden</div>
                      <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                        Unhide it here or manage hidden rooms and devices in System &amp; Settings.
                      </div>
                    </div>
                  ) : (
                    <>
                      <DeviceGrid
                        deviceIds={roomDeviceIds}
                        groupByFhemGroup
                        onCommand={sendCommand}
                        onInspect={handleInspectDevice}
                        onOpenHistory={handleOpenDeviceHistory}
                      />
                      {roomPlots.length > 0 && (
                        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                          <div className="group-heading">
                            <LineChart size={13} color="var(--accent-sky)" />
                            <span>Room Plots</span>
                            <span className="tabular">({roomPlots.length})</span>
                          </div>
                          <div className="plot-grid">
                            {roomPlots.map((plot) => (
                              <DbLogPlotWidget
                                key={plot.id}
                                title={plot.title}
                                series={plot.series}
                                initialRange={plot.range}
                                dbLogDeviceOverride={plot.dbLogDevice}
                                heightVariant={plot.height ?? 'normal'}
                                isPinnedOnDashboard={plot.showOnDashboard}
                                onToggleDashboardPin={() =>
                                  togglePlotOnDashboard(plot.id)
                                }
                                onEdit={() => setEditingRoomPlot(plot)}
                                onDelete={() => deletePlotWidget(plot.id)}
                              />
                            ))}
                          </div>
                        </section>
                      )}
                    </>
                  )}
                </section>
              );
            })()
          ) : safeView.kind === 'category' ? (
            (() => {
              const meta = CATEGORY_META.find((c) => c.id === safeView.category);
              const ids = inventory.visibleCategoryIndex[safeView.category] ?? [];
              return (
                <section style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                  <div className="page-header">
                    <div>
                      <h1 className="page-title">{meta?.label ?? safeView.category}</h1>
                      <p className="page-subtitle tabular">
                        {ids.length} devices across visible rooms
                      </p>
                    </div>
                  </div>
                  <DeviceGrid
                    deviceIds={ids}
                    showRoomBadge
                    onCommand={sendCommand}
                    onInspect={handleInspectDevice}
                    onOpenHistory={handleOpenDeviceHistory}
                  />
                </section>
              );
            })()
          ) : (
            <section style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div className="page-header">
                <div>
                  <h1 className="page-title">All Devices</h1>
                  <p className="page-subtitle tabular">
                    {inventory.allVisibleDeviceIds.length} devices
                    {showSystemDevices ? ' (including FHEM system devices)' : ''}
                    {inventory.hiddenDeviceCount > 0
                      ? ` · ${inventory.hiddenDeviceCount} hidden`
                      : ''}
                  </p>
                </div>
              </div>
              <DeviceGrid
                deviceIds={inventory.allVisibleDeviceIds}
                showRoomBadge
                onCommand={sendCommand}
                onInspect={handleInspectDevice}
                onOpenHistory={handleOpenDeviceHistory}
              />
            </section>
          )}
        </main>

        {!kiosk.isKiosk && (
          <footer className="app-footer" aria-label="Application footer">
            <div className="app-footer-left">
              <span className="app-footer-brand">HomePulse</span>
              <span className="app-footer-sep" aria-hidden="true">
                ·
              </span>
              <span
                className="mono app-footer-version tabular"
                title={`HomePulse ${formatVersionBadge(appVersion)}`}
              >
                {formatVersionBadge(appVersion)}
              </span>
            </div>
            <div className="app-footer-right">
              <button
                type="button"
                className="app-footer-link"
                onClick={() => handleOpenManual()}
              >
                Operations Manual
              </button>
              <span className="app-footer-sep" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                className="app-footer-link"
                onClick={() => setAboutOpen(true)}
              >
                About
              </button>
            </div>
          </footer>
        )}
      </div>

      {isAdmin && (
        <>
          <DeviceDetailModal
            deviceName={inspectedDevice}
            initialTab={inspectInitialTab}
            onClose={() => setInspectedDevice(null)}
          />

          <PlotEditorModal
            open={editingRoomPlot !== null}
            initialPlot={editingRoomPlot}
            onSave={savePlotWidget}
            onClose={() => setEditingRoomPlot(null)}
          />
        </>
      )}

      <OperationsManualModal
        open={manualOpen}
        initialSection={manualSection}
        onClose={handleCloseManual}
      />

      <AboutModal
        open={aboutOpen}
        onClose={() => setAboutOpen(false)}
        onOpenManual={() => handleOpenManual()}
      />

      <ChangePasswordModal
        open={changePasswordOpen}
        mandatory={false}
        username={session.username}
        displayName={session.displayName}
        role={session.role}
        authMode={authMode}
        oidcIssuer={oidcConfig.issuer}
        isDemo={session.isDemo}
        onClose={() => setChangePasswordOpen(false)}
        onLogout={handleLogout}
      />

      <TotpSetupModal
        open={totpModalOpen}
        mandatory={false}
        username={session.username}
        displayName={session.displayName}
        role={session.role}
        authMode={authMode}
        oidcIssuer={oidcConfig.issuer}
        isDemo={session.isDemo}
        totpEnabled={Boolean(session.profile.totpEnabled)}
        totpEnrolledAt={session.profile.totpEnrolledAt}
        totpRequiredGlobally={totpRequiredGlobally}
        onClose={() => setTotpModalOpen(false)}
        onLogout={handleLogout}
      />
    </div>
  );
}

export default App;
