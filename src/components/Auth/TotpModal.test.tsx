import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import { resetRuntimeConfigCache } from '../../config/runtimeConfig';
import { createDefaultDemoUsers } from '../../lib/auth/dynsec';
import { clearAllPersistedSessions } from '../../lib/auth/sessionStorage';
import {
  clearDemoTotpRecord,
  generateBrowserTotpCode,
  getDemoTotpRecord,
} from '../../lib/auth/totpService';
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

async function waitForCondition(
  predicate: () => boolean,
  timeoutMs = 2000
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 15));
    });
  }
}

describe('2FA (TOTP) user opt-in, global enforcement, and mandatory first-login setup UI', () => {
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
    clearDemoTotpRecord('alex');
    clearDemoTotpRecord('admin');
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
      totpRequiredGlobally: false,
      hasTotpRequiredOverride: false,
      totpIssuer: 'HomePulse',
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

  it('lets any user voluntarily enable 2FA from the top-right account menu and requires TOTP verification on next login', async () => {
    useAuthStore.getState().loginAsDemoUser('alex', 168);
    await renderApp();

    // Open TopBar Account Menu -> Two-Factor Auth (2FA)
    const accountBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Account menu"]'
    )!;
    await act(async () => {
      accountBtn.click();
    });

    const totpMenuItem = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
    ).find((b) => b.textContent?.includes('Two-Factor Auth'));
    expect(totpMenuItem).toBeDefined();

    await act(async () => {
      totpMenuItem!.click();
    });
    await waitForCondition(() =>
      Boolean(container.querySelector('.totp-secret-text'))
    );

    const dialog = container.querySelector<HTMLElement>(
      '[role="dialog"][aria-labelledby="totp-modal-title"]'
    );
    expect(dialog).not.toBeNull();
    expect(dialog!.querySelector('svg.totp-qr-svg')).not.toBeNull();

    const rawSecret = (
      dialog!.querySelector('.totp-secret-text')?.textContent || ''
    ).replace(/\s+/g, '');
    expect(rawSecret).toMatch(/^[A-Z2-7]{32}$/);

    // Verify with real RFC 6238 code
    const liveCode = await generateBrowserTotpCode(rawSecret);
    const codeInput = dialog!.querySelector<HTMLInputElement>('#totp-setup-code')!;
    const submitBtn = dialog!.querySelector<HTMLButtonElement>(
      'button[type="submit"]'
    )!;

    await act(async () => {
      setInputValue(codeInput, liveCode);
    });
    await act(async () => {
      submitBtn.click();
    });
    await waitForCondition(
      () => dialog!.querySelectorAll('.totp-recovery-code').length === 8
    );

    // Recovery codes grid is shown once before closing
    const recNodes = dialog!.querySelectorAll('.totp-recovery-code');
    expect(recNodes.length).toBe(8);
    const firstRecovery = recNodes[0].textContent || '';
    expect(useAuthStore.getState().session?.profile.totpEnabled).toBe(true);

    const doneBtn = Array.from(dialog!.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.includes('Done')
    )!;
    await act(async () => {
      doneBtn.click();
    });

    // Sign out and sign back in as Alex -> Step 2 TOTP Verification must appear!
    const signOutBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Sign out"]'
    )!;
    await act(async () => {
      signOutBtn.click();
    });

    const alexDemoBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.auth-demo-btn')
    ).find((b) => b.textContent?.includes('Alex'))!;

    await act(async () => {
      alexDemoBtn.click();
    });

    // Still on LoginView Step 2 (no TopBar yet!)
    expect(container.querySelector('.topbar')).toBeNull();
    const loginTotpInput = container.querySelector<HTMLInputElement>(
      '#login-totp-code'
    );
    expect(loginTotpInput).not.toBeNull();

    // Verify with one-time recovery code -> signs in cleanly
    const verifyBtn = container.querySelector<HTMLButtonElement>(
      'button[type="submit"]'
    )!;
    await act(async () => {
      setInputValue(loginTotpInput!, firstRecovery);
    });
    await act(async () => {
      verifyBtn.click();
    });
    await waitForCondition(() => container.querySelector('.topbar') !== null);

    expect(container.querySelector('.topbar')).not.toBeNull();
    expect(useAuthStore.getState().session?.username).toBe('alex');
  });

  it('forces mandatory 2FA setup upon first login after global 2FA is enabled by Admin', async () => {
    useSettingsStore.setState({
      totpRequiredGlobally: true,
      hasTotpRequiredOverride: true,
    });

    await renderApp();

    const alexDemoBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.auth-demo-btn')
    ).find((b) => b.textContent?.includes('Alex'))!;

    await act(async () => {
      alexDemoBtn.click();
    });
    await waitForCondition(() =>
      Boolean(container.querySelector('.totp-secret-text'))
    );

    // Dashboard & TopBar must be blocked by the non-dismissible mandatory 2FA setup gate
    expect(container.querySelector('.topbar')).toBeNull();
    const gate = container.querySelector<HTMLElement>(
      '[role="dialog"][aria-labelledby="totp-modal-title"]'
    );
    expect(gate).not.toBeNull();
    expect(gate!.textContent).toContain('Two-factor authentication is required');

    // Escape must NOT dismiss the mandatory 2FA setup gate
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(
      container.querySelector('[role="dialog"][aria-labelledby="totp-modal-title"]')
    ).not.toBeNull();

    const rawSecret = (
      gate!.querySelector('.totp-secret-text')?.textContent || ''
    ).replace(/\s+/g, '');
    const code = await generateBrowserTotpCode(rawSecret);

    await act(async () => {
      setInputValue(gate!.querySelector<HTMLInputElement>('#totp-setup-code')!, code);
    });
    await act(async () => {
      gate!.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    });
    await waitForCondition(
      () => gate!.querySelectorAll('.totp-recovery-code').length === 8
    );

    // Recovery codes shown first, then clicking Continue unlocks the dashboard
    expect(gate!.querySelectorAll('.totp-recovery-code').length).toBe(8);
    expect(getDemoTotpRecord('alex')?.enabled).toBe(true);

    const continueBtn = Array.from(
      gate!.querySelectorAll<HTMLButtonElement>('button')
    ).find((b) => b.textContent?.includes('Continue to HomePulse'))!;

    await act(async () => {
      continueBtn.click();
    });

    expect(container.querySelector('.topbar')).not.toBeNull();
    expect(useAuthStore.getState().session?.profile.totpEnabled).toBe(true);
    expect(useAuthStore.getState().session?.totpSetupRequired).toBe(false);
  });
});
