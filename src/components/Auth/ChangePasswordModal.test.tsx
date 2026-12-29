import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import { resetRuntimeConfigCache } from '../../config/runtimeConfig';
import { createDefaultDemoUsers } from '../../lib/auth/dynsec';
import {
  clearAllPersistedSessions,
  DEFAULT_DEMO_PASSWORD,
  verifyDemoPassword,
} from '../../lib/auth/sessionStorage';
import { useAuthStore } from '../../store/useAuthStore';
import { useDeviceStore } from '../../store/useDeviceStore';
import { useSettingsStore } from '../../store/useSettingsStore';

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value'
  )?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('TopBar account menu, voluntary password change, and mandatory first-login password gate', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    sessionStorage.clear();
    clearAllPersistedSessions();
    resetRuntimeConfigCache();
    window.history.replaceState({}, '', '/');

    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('offline test stub')))
    );

    useAuthStore.getState().logout();
    useAuthStore.setState({ users: createDefaultDemoUsers() });
    useDeviceStore.getState().clearCache();
    useDeviceStore.getState().setHasHydrated(true);
    useSettingsStore.setState({
      appVersion: '0.5.12',
      loginDemoModeEnabled: true,
      hasDemoModeOverride: false,
      sessionTimeoutHours: 168,
      hasSessionTimeoutOverride: false,
      runtimeConfigLoaded: true,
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
    resetRuntimeConfigCache();
    vi.unstubAllGlobals();
  });

  async function renderApp() {
    root = createRoot(container);
    await act(async () => {
      root!.render(<App />);
    });
  }

  it('opens the top-right account menu for any signed-in user and lets them change their password', async () => {
    useAuthStore.getState().loginAsDemoUser('alex', 168);
    await renderApp();

    const accountBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Account menu"]'
    );
    expect(accountBtn).not.toBeNull();
    expect(accountBtn?.textContent).toContain('Alex');

    await act(async () => {
      accountBtn!.click();
    });

    const menu = container.querySelector<HTMLElement>('[role="menu"]');
    expect(menu).not.toBeNull();
    expect(menu?.textContent).toContain('@alex');
    expect(menu?.textContent).toContain('Session expires in');

    const changePwMenuItem = Array.from(
      menu!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
    ).find((btn) => btn.textContent?.includes('Change Password'));
    expect(changePwMenuItem).toBeDefined();

    await act(async () => {
      changePwMenuItem!.click();
    });

    const dialog = container.querySelector<HTMLElement>(
      '[role="dialog"][aria-labelledby="change-pw-title"]'
    );
    expect(dialog).not.toBeNull();

    const curInput = dialog!.querySelector<HTMLInputElement>('#change-pw-current')!;
    const newInput = dialog!.querySelector<HTMLInputElement>('#change-pw-new')!;
    const cfmInput = dialog!.querySelector<HTMLInputElement>('#change-pw-confirm')!;
    const submitBtn = dialog!.querySelector<HTMLButtonElement>(
      'button[type="submit"]'
    )!;

    await act(async () => {
      setInputValue(curInput, DEFAULT_DEMO_PASSWORD);
      setInputValue(newInput, 'alexSecret2026');
      setInputValue(cfmInput, 'alexSecret2026');
    });

    await act(async () => {
      submitBtn.click();
    });

    expect(dialog!.textContent).toContain('updated successfully');
    expect(verifyDemoPassword('alex', 'alexSecret2026')).toBe(true);
  });

  it('blocks dashboard access on first login until the user changes their password', async () => {
    useAuthStore.getState().upsertLocalUser(
      {
        username: 'firstlogin',
        displayName: 'First Login User',
        role: 'User',
        enabled: true,
        roommateDevice: '',
        assignedRooms: ['Wohnzimmer'],
        assignedDevices: [],
        allowRoomList: false,
        mustChangePassword: true,
      },
      true
    );
    useAuthStore.getState().loginAsDemoUser('firstlogin', 168);

    await renderApp();

    // Dashboard and TopBar must NOT be visible while password change is mandatory
    expect(container.querySelector('.topbar')).toBeNull();
    const gate = container.querySelector<HTMLElement>(
      '[role="dialog"][aria-labelledby="change-pw-title"]'
    );
    expect(gate).not.toBeNull();
    expect(gate!.textContent).toContain('First-login password change required');

    // Escape must NOT dismiss the mandatory password change gate
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(
      container.querySelector('[role="dialog"][aria-labelledby="change-pw-title"]')
    ).not.toBeNull();

    const curInput = gate!.querySelector<HTMLInputElement>('#change-pw-current')!;
    const newInput = gate!.querySelector<HTMLInputElement>('#change-pw-new')!;
    const cfmInput = gate!.querySelector<HTMLInputElement>('#change-pw-confirm')!;
    const submitBtn = gate!.querySelector<HTMLButtonElement>(
      'button[type="submit"]'
    )!;

    await act(async () => {
      setInputValue(curInput, DEFAULT_DEMO_PASSWORD);
      setInputValue(newInput, 'personalPass99');
      setInputValue(cfmInput, 'personalPass99');
    });

    await act(async () => {
      submitBtn.click();
    });

    // Gate unlocks immediately and renders the normal authenticated TopBar + Dashboard
    expect(useAuthStore.getState().session?.profile.mustChangePassword).toBe(false);
    expect(container.querySelector('.topbar')).not.toBeNull();
    expect(
      container.querySelector('button[aria-label="Account menu"]')?.textContent
    ).toContain('First Login User');
  });

  it('hides Interactive Demo Mode globally on first visit before login when /api/public-config reports it disabled', async () => {
    resetRuntimeConfigCache();
    useAuthStore.getState().logout();
    useSettingsStore.setState({
      loginDemoModeEnabled: true,
      hasDemoModeOverride: false,
      sharedConfigUpdatedAt: 0,
      sharedConfigPendingPush: false,
      runtimeConfigLoaded: false,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url === '/config.json') {
          return new Response(
            JSON.stringify({
              loginDemoModeEnabled: true,
              sessionTimeoutHours: 168,
              authMode: 'dynamic_security',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url === '/api/public-config') {
          return new Response(
            JSON.stringify({
              loginDemoModeEnabled: false,
              hasDemoModeOverride: true,
              sessionTimeoutHours: 168,
              hasSessionTimeoutOverride: false,
              updatedAt: 1_770_000_050_000,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response('', { status: 404 });
      })
    );

    await renderApp();

    // Wait one microtask flush for boot loadRuntimeConfig() to settle
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.querySelector('.auth-page')).not.toBeNull();
    expect(container.textContent).not.toContain(
      'Interactive Demo Mode (No FHEM Required)'
    );
    expect(useSettingsStore.getState().loginDemoModeEnabled).toBe(false);
    expect(useSettingsStore.getState().hasDemoModeOverride).toBe(true);
  });
});
