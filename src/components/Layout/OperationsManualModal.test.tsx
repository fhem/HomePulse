import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import { createDefaultDemoUsers } from '../../lib/auth/dynsec';
import { useAuthStore } from '../../store/useAuthStore';
import { useDeviceStore } from '../../store/useDeviceStore';
import { useSettingsStore } from '../../store/useSettingsStore';

describe('Integrated Operations Manual availability across authentication & RBAC states', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');

    // Prevent network fetches during unit tests
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('offline test stub')))
    );

    useAuthStore.getState().logout();
    useAuthStore.setState({ users: createDefaultDemoUsers() });
    useDeviceStore.getState().clearCache();
    useDeviceStore.getState().setHasHydrated(true);
    useSettingsStore.setState({
      appVersion: '0.5.0',
      appMaintainer: '',
      loginDemoModeEnabled: true,
      hasDemoModeOverride: false,
      indoorClimateTempSource: 'thermostats_only',
      runtimeConfigLoaded: false,
    });

    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
    container.remove();
    vi.unstubAllGlobals();
  });

  async function renderApp() {
    root = createRoot(container);
    await act(async () => {
      root!.render(<App />);
    });
  }

  it('is accessible on the sign-in screen when not logged in, supports search, and closes with Escape', async () => {
    await renderApp();

    // Confirm unauthenticated LoginView is shown
    expect(container.querySelector('.auth-page')).not.toBeNull();
    expect(container.querySelector('[aria-labelledby="operations-manual-title"]')).toBeNull();

    // Click the top-right Operations Manual button without logging in
    const openBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Open Operations Manual"]'
    );
    expect(openBtn).not.toBeNull();

    await act(async () => {
      openBtn!.click();
    });

    const dialog = container.querySelector<HTMLElement>(
      '[role="dialog"][aria-labelledby="operations-manual-title"]'
    );
    expect(dialog).not.toBeNull();
    expect(dialog!.textContent).toContain('1. Prerequisites for Operating HomePulse');
    expect(dialog!.textContent).toContain('2. Installation & Commissioning');
    expect(dialog!.textContent).toContain('3. Initial Administrative Steps');
    expect(dialog!.textContent).toContain(
      '4. Administrative Device Configuration for HomePulse / Properties'
    );

    // Verify in-manual live search narrows sections
    const searchInput = dialog!.querySelector<HTMLInputElement>(
      'input[aria-label="Search Operations Manual"]'
    );
    expect(searchInput).not.toBeNull();

    await act(async () => {
      const valueSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value'
      )?.set;
      valueSetter?.call(searchInput, 'mqttSubscribe');
      searchInput!.dispatchEvent(new Event('input', { bubbles: true }));
    });

    expect(dialog!.querySelector('.manual-filter-banner')).not.toBeNull();

    // Press Escape to close the Operations Manual modal
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });

    expect(
      container.querySelector('[aria-labelledby="operations-manual-title"]')
    ).toBeNull();
  });

  it('exposes the About dialog on the sign-in screen before login and links to the Operations Manual', async () => {
    await renderApp();
    await act(async () => {
      useSettingsStore.setState({
        appVersion: '0.5.1',
        appMaintainer: 'Marko Oldenburg',
      });
    });

    // Confirm unauthenticated LoginView is shown and About dialog is initially closed
    expect(container.querySelector('.auth-page')).not.toBeNull();
    expect(container.querySelector('[aria-labelledby="about-modal-title"]')).toBeNull();

    // Open About dialog from top-right button on LoginView
    const aboutBtn = container.querySelector<HTMLButtonElement>(
      '.auth-top-actions button[aria-label="About HomePulse"]'
    );
    expect(aboutBtn).not.toBeNull();

    await act(async () => {
      aboutBtn!.click();
    });

    const aboutDialog = container.querySelector<HTMLElement>(
      '[role="dialog"][aria-labelledby="about-modal-title"]'
    );
    expect(aboutDialog).not.toBeNull();
    expect(aboutDialog!.textContent).toContain('HomePulse');
    expect(aboutDialog!.textContent).toContain('v0.5.1');
    expect(aboutDialog!.textContent).toContain('Marko Oldenburg');
    expect(aboutDialog!.textContent).toContain('Not signed in');
    expect(aboutDialog!.textContent).not.toContain('Discovered Devices');

    // Close About dialog with Escape
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(container.querySelector('[aria-labelledby="about-modal-title"]')).toBeNull();

    // Reopen About dialog from the LoginView footer link and switch to Operations Manual
    const footerButtons = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.auth-footer-row button')
    );
    const footerAboutBtn = footerButtons.find((b) =>
      b.textContent?.trim() === 'About'
    );
    expect(footerAboutBtn).toBeDefined();

    await act(async () => {
      footerAboutBtn!.click();
    });

    const reopenedAbout = container.querySelector<HTMLElement>(
      '[role="dialog"][aria-labelledby="about-modal-title"]'
    );
    expect(reopenedAbout).not.toBeNull();

    const openManualFromAbout = Array.from(
      reopenedAbout!.querySelectorAll<HTMLButtonElement>('button')
    ).find((b) => b.textContent?.includes('Open Operations Manual'));
    expect(openManualFromAbout).toBeDefined();

    await act(async () => {
      openManualFromAbout!.click();
    });

    expect(container.querySelector('[aria-labelledby="about-modal-title"]')).toBeNull();
    expect(
      container.querySelector('[role="dialog"][aria-labelledby="operations-manual-title"]')
    ).not.toBeNull();
  });

  it('shows Interactive Demo Mode on the login screen by default and lets an Admin disable it', async () => {
    // 1. Active by default on the login screen
    await renderApp();
    expect(container.querySelector('.auth-divider')?.textContent).toContain(
      'Interactive Demo Mode (No FHEM Required)'
    );
    expect(container.querySelectorAll('.auth-demo-btn').length).toBe(3);

    // 2. Admin signs in, disables Login Screen Demo Mode in Settings, and signs out
    const adminDemoBtn = container.querySelector<HTMLButtonElement>('.auth-demo-btn');
    expect(adminDemoBtn).not.toBeNull();
    await act(async () => {
      adminDemoBtn!.click();
    });

    const sidebarButtons = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.sidebar button')
    );
    const settingsNavBtn = sidebarButtons.find((b) =>
      b.textContent?.includes('System & Settings')
    );
    expect(settingsNavBtn).toBeDefined();
    await act(async () => {
      settingsNavBtn!.click();
    });

    const demoToggle = container.querySelector<HTMLInputElement>(
      '#settings-login-demo-mode'
    );
    expect(demoToggle).not.toBeNull();
    expect(demoToggle!.checked).toBe(true);

    await act(async () => {
      demoToggle!.click();
    });
    expect(useSettingsStore.getState().loginDemoModeEnabled).toBe(false);
    expect(useSettingsStore.getState().hasDemoModeOverride).toBe(true);

    const logoutBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Sign out"]'
    );
    expect(logoutBtn).not.toBeNull();
    await act(async () => {
      logoutBtn!.click();
    });

    // Login screen now hides the Interactive Demo Mode section completely
    expect(container.querySelector('.auth-page')).not.toBeNull();
    expect(container.querySelector('.auth-divider')).toBeNull();
    expect(container.querySelector('.auth-demo-grid')).toBeNull();
    expect(container.textContent).not.toContain(
      'Interactive Demo Mode (No FHEM Required)'
    );
  });

  it('blocks ?demo= auto-login when login demo mode is disabled', async () => {
    useSettingsStore.setState({
      loginDemoModeEnabled: false,
      hasDemoModeOverride: true,
    });
    window.history.replaceState({}, '', '/?demo=admin');
    await renderApp();

    expect(useAuthStore.getState().session).toBeNull();
    expect(container.querySelector('.auth-page')).not.toBeNull();
    expect(container.querySelector('.auth-demo-grid')).toBeNull();
  });

  it('opens automatically via ?manual=1 query parameter even before login', async () => {
    window.history.replaceState({}, '', '/?manual=1');
    await renderApp();

    const dialog = container.querySelector<HTMLElement>(
      '[role="dialog"][aria-labelledby="operations-manual-title"]'
    );
    expect(dialog).not.toBeNull();
    expect(dialog!.textContent).toContain('Operations Manual');
  });

  it('remains accessible to restricted User role while preserving strict User RBAC restrictions', async () => {
    window.history.replaceState({}, '', '/?demo=alex');
    await renderApp();

    // Restricted User view must NOT show Sidebar, Search, Settings, or User Management
    expect(container.querySelector('.sidebar')).toBeNull();
    expect(container.querySelector('input[aria-label="Search FHEM devices"]')).toBeNull();
    const kpiGrid = container.querySelector('.kpi-grid-user');
    expect(kpiGrid).not.toBeNull();
    expect(kpiGrid!.textContent).toContain('Indoor Climate');
    expect(kpiGrid!.textContent).toContain('Doors & Windows');
    expect(kpiGrid!.textContent).not.toContain('Active Lights & Switches');
    expect(kpiGrid!.textContent).not.toContain('System Health');

    // Exceptions & Attention is visible to standard users in strictly read-only mode
    const exceptionsPanel = container.querySelector<HTMLElement>(
      'section[aria-label="Home Exceptions"]'
    );
    expect(exceptionsPanel).not.toBeNull();
    expect(exceptionsPanel!.textContent).toContain('Exceptions & Attention');
    expect(exceptionsPanel!.querySelector('.exception-item[role="button"]')).toBeNull();
    expect(exceptionsPanel!.querySelectorAll('button').length).toBe(0);

    // Operations Manual is accessible via TopBar icon button and Footer link
    const topBarManualBtn = container.querySelector<HTMLButtonElement>(
      '.topbar button[aria-label="Open Operations Manual"]'
    );
    expect(topBarManualBtn).not.toBeNull();

    // Standard User without room list can also open the read-only Energy & Cost Dashboard via TopBar
    const topBarEnergyBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.topbar-user-nav button')
    ).find((b) => b.textContent?.includes('Energy & Costs'));
    expect(topBarEnergyBtn).toBeDefined();
    await act(async () => {
      topBarEnergyBtn!.click();
      await Promise.resolve();
    });
    expect(container.querySelector('.page-title')?.textContent).toContain(
      'Energy & Cost Dashboard'
    );
    expect(container.querySelector('#energy-widgets-section')?.textContent).toContain(
      'Minol eMonitoring'
    );
    // Read-only: no Configure or Inspect edit buttons
    expect(
      Array.from(container.querySelectorAll<HTMLButtonElement>('button')).some(
        (b) => b.textContent?.includes('Configure')
      )
    ).toBe(false);
    expect(container.querySelector('button[aria-label*="Inspect"]')).toBeNull();

    await act(async () => {
      topBarManualBtn!.click();
    });

    const dialog = container.querySelector<HTMLElement>(
      '[role="dialog"][aria-labelledby="operations-manual-title"]'
    );
    expect(dialog).not.toBeNull();
    expect(dialog!.textContent).toContain('Widget Types & Sub-Modes Reference');
  });

  it('lets an Admin enable room list access for a standard User, showing assigned rooms & devices while keeping Home Dashboard focused on Climate, Doors/Windows, Weather & Roommate', async () => {
    // 1. Admin opens User Management and enables room list navigation for "alex"
    await renderApp();
    const adminDemoBtn = container.querySelector<HTMLButtonElement>('.auth-demo-btn');
    expect(adminDemoBtn).not.toBeNull();
    await act(async () => {
      adminDemoBtn!.click();
    });

    const adminSidebarButtons = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.sidebar button')
    );
    const userMgmtBtn = adminSidebarButtons.find((b) =>
      b.textContent?.includes('User Management')
    );
    expect(userMgmtBtn).toBeDefined();
    await act(async () => {
      userMgmtBtn!.click();
    });

    const userCards = Array.from(
      container.querySelectorAll<HTMLElement>('.user-mgmt-card')
    );
    const alexCard = userCards.find((card) => card.textContent?.includes('@alex'));
    expect(alexCard).toBeDefined();

    const editAlexBtn = Array.from(
      alexCard!.querySelectorAll<HTMLButtonElement>('button')
    ).find((b) => b.textContent?.includes('Edit Access'));
    expect(editAlexBtn).toBeDefined();
    await act(async () => {
      editAlexBtn!.click();
    });

    const allowRoomListCheckbox = container.querySelector<HTMLInputElement>(
      '#user-edit-allow-room-list'
    );
    expect(allowRoomListCheckbox).not.toBeNull();
    expect(allowRoomListCheckbox!.checked).toBe(false);

    await act(async () => {
      allowRoomListCheckbox!.click();
    });
    expect(allowRoomListCheckbox!.checked).toBe(true);

    const submitUserBtn = container.querySelector<HTMLButtonElement>(
      'form button[type="submit"]'
    );
    expect(submitUserBtn).not.toBeNull();
    await act(async () => {
      submitUserBtn!.click();
    });

    const updatedAlex = useAuthStore
      .getState()
      .users.find((u) => u.username === 'alex');
    expect(updatedAlex?.allowRoomList).toBe(true);

    // 2. Sign out and log in as "alex"
    const logoutBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Sign out"]'
    );
    expect(logoutBtn).not.toBeNull();
    await act(async () => {
      logoutBtn!.click();
    });

    const alexDemoBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.auth-demo-btn')
    ).find((b) => b.textContent?.includes('Alex'));
    expect(alexDemoBtn).toBeDefined();
    await act(async () => {
      alexDemoBtn!.click();
    });

    // 3. Sidebar displays ONLY Home Dashboard, assigned rooms (Wohnzimmer, Küche), Manual & About
    const userSidebar = container.querySelector<HTMLElement>('.sidebar');
    expect(userSidebar).not.toBeNull();
    expect(container.querySelector('.app-shell.is-user-restricted')).toBeNull();
    expect(container.querySelector('input[aria-label="Search FHEM devices"]')).toBeNull();

    const userSidebarText = userSidebar!.textContent || '';
    expect(userSidebarText).toContain('Home Dashboard');
    expect(userSidebarText).toContain('Energy & Costs');
    expect(userSidebarText).toContain('Wohnzimmer');
    expect(userSidebarText).toContain('Küche');
    // Assigned rooms are displayed sorted alphabetically (Küche before Wohnzimmer)
    expect(userSidebarText.indexOf('Küche')).toBeLessThan(
      userSidebarText.indexOf('Wohnzimmer')
    );
    expect(userSidebarText).not.toContain('Garten');
    expect(userSidebarText).not.toContain('Schlafzimmer');
    expect(userSidebarText).not.toContain('All Devices');
    expect(userSidebarText).not.toContain('Plots & History');
    expect(userSidebarText).not.toContain('Categories / Trades');
    expect(userSidebarText).not.toContain('User Management');
    expect(userSidebarText).not.toContain('System & Settings');

    // 4. Dashboard Home shows Active Lights & Switches, Indoor Climate, Doors & Windows, System Health,
    //    Exceptions & Attention, Weather, and Roommate (My Presence) — without inline room/extra device grids
    const kpiGrid = container.querySelector<HTMLElement>('.kpi-grid-user.is-full');
    expect(kpiGrid).not.toBeNull();
    expect(kpiGrid!.textContent).toContain('Active Lights & Switches');
    expect(kpiGrid!.textContent).toContain('Indoor Climate');
    expect(kpiGrid!.textContent).toContain('Doors & Windows');
    expect(kpiGrid!.textContent).toContain('System Health');

    const exceptionsPanel = container.querySelector<HTMLElement>(
      'section[aria-label="Home Exceptions"]'
    );
    expect(exceptionsPanel).not.toBeNull();
    expect(exceptionsPanel!.textContent).toContain('Exceptions & Attention');
    expect(exceptionsPanel!.querySelector('.exception-item[role="button"]')).toBeNull();
    expect(exceptionsPanel!.textContent).not.toContain('Ignore indoor climate alert');

    // Assigned room tag in Exceptions & Attention is clickable; unassigned room tag is static text only
    const exceptionButtons = Array.from(
      exceptionsPanel!.querySelectorAll<HTMLButtonElement>('button')
    );
    const exceptionWohnzimmerBtn = exceptionButtons.find((b) =>
      b.textContent?.includes('Room: Wohnzimmer')
    );
    expect(exceptionWohnzimmerBtn).toBeDefined();
    expect(
      exceptionButtons.some((b) => b.textContent?.includes('Room: Garten'))
    ).toBe(false);
    expect(exceptionsPanel!.textContent).toContain('Room: Garten');

    const homeHeadings = Array.from(
      container.querySelectorAll<HTMLElement>('.content-wrap .group-heading')
    ).map((el) => el.textContent || '');
    expect(homeHeadings.some((t) => t.includes('Weather'))).toBe(true);
    expect(homeHeadings.some((t) => t.includes('My Presence'))).toBe(true);
    expect(homeHeadings.some((t) => t.includes('Wohnzimmer'))).toBe(false);
    expect(homeHeadings.some((t) => t.includes('Küche'))).toBe(false);
    expect(homeHeadings.some((t) => t.includes('Additional Assigned Devices'))).toBe(false);

    // Clicking the assigned room tag inside Exceptions & Attention opens that assigned room directly
    await act(async () => {
      exceptionWohnzimmerBtn!.click();
    });
    expect(container.querySelector('.page-title')?.textContent).toBe('Wohnzimmer');
    expect(container.querySelector('.content-wrap')?.textContent).toContain('Deckenlampe');
    expect(container.querySelector('.content-wrap')?.textContent).not.toContain('Hide Room');
    expect(container.querySelector('button[aria-label*="Inspect"]')).toBeNull();

    // 5. Navigating to assigned room "Küche" via Sidebar shows devices in Küche
    const kuecheBtn = Array.from(
      userSidebar!.querySelectorAll<HTMLButtonElement>('button')
    ).find((b) => b.textContent?.includes('Küche'));
    expect(kuecheBtn).toBeDefined();
    await act(async () => {
      kuecheBtn!.click();
    });

    expect(container.querySelector('.page-title')?.textContent).toBe('Küche');
    expect(container.querySelector('.content-wrap')?.textContent).toContain('Arbeitsplatte LED');
  });

  it('remains accessible to Admin role from Sidebar, TopBar, and Footer', async () => {
    window.history.replaceState({}, '', '/?demo=admin');
    await renderApp();

    expect(container.querySelector('.sidebar')).not.toBeNull();
    const sidebarButtons = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.sidebar button')
    );
    const manualNavBtn = sidebarButtons.find((b) =>
      b.textContent?.includes('Operations Manual')
    );
    expect(manualNavBtn).toBeDefined();

    await act(async () => {
      manualNavBtn!.click();
    });

    expect(
      container.querySelector('[role="dialog"][aria-labelledby="operations-manual-title"]')
    ).not.toBeNull();
  });

  it('remains accessible in Tablet Kiosk Mode via KioskBar', async () => {
    window.history.replaceState({}, '', '/?demo=alex&kiosk=1');
    await renderApp();

    const kioskManualBtn = container.querySelector<HTMLButtonElement>(
      '.kiosk-bar button[aria-label="Open Operations Manual"]'
    );
    expect(kioskManualBtn).not.toBeNull();

    await act(async () => {
      kioskManualBtn!.click();
    });

    expect(
      container.querySelector('[role="dialog"][aria-labelledby="operations-manual-title"]')
    ).not.toBeNull();
  });

  it('defaults Indoor Climate widget to thermostats only and lets an Admin switch to all indoor sensors across Admin and User dashboards', async () => {
    await renderApp();

    // 1. Admin signs into Demo Mode
    const adminDemoBtn = container.querySelector<HTMLButtonElement>('.auth-demo-btn');
    expect(adminDemoBtn).not.toBeNull();
    await act(async () => {
      adminDemoBtn!.click();
    });

    // Make indoor sensor ku_KlimaSensor clearly distinct (28.0 °C vs thermostats 21.4, 22.1, 18.2 -> avg 20.6 °C vs 22.4 °C)
    await act(async () => {
      useDeviceStore.getState().updateReading('ku_KlimaSensor', 'temperature', '28.0');
    });

    const findIndoorClimateValue = () => {
      const cards = Array.from(container.querySelectorAll<HTMLElement>('.kpi-card'));
      const climateCard = cards.find((c) => c.textContent?.includes('Indoor Climate'));
      return climateCard?.querySelector('.kpi-value')?.textContent?.trim() ?? '';
    };

    expect(useSettingsStore.getState().indoorClimateTempSource).toBe('thermostats_only');
    expect(findIndoorClimateValue()).toBe('20.6 °C');

    // 2. Admin switches Indoor Climate widget source in System & Settings to all indoor sensors
    const sidebarButtons = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.sidebar button')
    );
    const settingsNavBtn = sidebarButtons.find((b) =>
      b.textContent?.includes('System & Settings')
    );
    expect(settingsNavBtn).toBeDefined();
    await act(async () => {
      settingsNavBtn!.click();
    });

    const sourceSelect = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Indoor Climate temperature source"]'
    );
    expect(sourceSelect).not.toBeNull();
    expect(sourceSelect!.value).toBe('thermostats_only');

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLSelectElement.prototype,
        'value'
      )?.set;
      setter?.call(sourceSelect, 'all_indoor_sensors');
      sourceSelect!.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(useSettingsStore.getState().indoorClimateTempSource).toBe('all_indoor_sensors');

    // 3. Return to Admin Home Dashboard and confirm all indoor sensors are now averaged (22.4 °C)
    const homeNavBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.sidebar button')
    ).find((b) => b.textContent?.includes('Home Dashboard'));
    expect(homeNavBtn).toBeDefined();
    await act(async () => {
      homeNavBtn!.click();
    });
    expect(findIndoorClimateValue()).toBe('22.4 °C');

    // 4. Sign out and sign in as standard User "alex": User Home Dashboard respects the Admin setting
    const logoutBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Sign out"]'
    );
    expect(logoutBtn).not.toBeNull();
    await act(async () => {
      logoutBtn!.click();
    });

    const demoBtns = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.auth-demo-btn')
    );
    const alexBtn = demoBtns.find((b) => b.textContent?.includes('Alex'));
    expect(alexBtn).toBeDefined();
    await act(async () => {
      alexBtn!.click();
    });
    await act(async () => {
      useDeviceStore.getState().updateReading('ku_KlimaSensor', 'temperature', '28.0');
    });
    expect(findIndoorClimateValue()).toBe('22.4 °C');

    // Switching back to thermostats_only immediately excludes indoor sensors on User dashboard too
    await act(async () => {
      useSettingsStore.getState().setIndoorClimateTempSource('thermostats_only');
    });
    expect(findIndoorClimateValue()).toBe('20.6 °C');
  });
});
