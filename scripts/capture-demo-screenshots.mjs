#!/usr/bin/env node
/**
 * Captures the 10 canonical demo screenshots referenced in SCREENSHOTS.md
 * exclusively from HomePulse Demo Mode (3 Admin views + 7 restricted User views)
 * into `docs/screenshots/`.
 *
 * Requirements:
 *   - Built app (`npm run build`) or Vite preview server
 *   - Playwright (`npx playwright install chromium`)
 *
 * Usage:
 *   npm run screenshots
 */
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const outDir = path.join(repoRoot, 'docs', 'screenshots');
const PORT = Number(process.env.SCREENSHOT_PORT || 4173);
const BASE_URL = `http://127.0.0.1:${PORT}`;

async function waitForServer(url, timeoutMs = 20_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Server still starting
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for Vite server at ${url}`);
}

async function main() {
  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    console.error(
      'Playwright is required to capture demo screenshots.\n' +
        'Install once with: npm install -D playwright && npx playwright install chromium'
    );
    process.exit(1);
  }

  await mkdir(outDir, { recursive: true });

  const server = spawn(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['vite', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
    { cwd: repoRoot, stdio: 'ignore' }
  );

  try {
    await waitForServer(BASE_URL);
    const browser = await playwright.chromium.launch();

    try {
      // -----------------------------------------------------------------------
      // Admin Role Screenshots (3)
      // -----------------------------------------------------------------------
      const adminCtx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 2,
      });
      const adminPage = await adminCtx.newPage();

      // 1. Admin Home Dashboard
      await adminPage.goto(`${BASE_URL}/?demo=admin`, { waitUntil: 'networkidle' });
      await adminPage.waitForSelector('.kpi-grid');
      await adminPage.screenshot({
        path: path.join(outDir, '01-admin-dashboard.png'),
      });

      // 2. Admin Device Property & Configuration Inspector
      await adminPage.locator('.device-icon-btn[title*="Inspect"]').first().click();
      await adminPage.waitForSelector('.modal-card');
      await adminPage.screenshot({
        path: path.join(outDir, '02-admin-device-config.png'),
      });
      await adminPage.keyboard.press('Escape');

      // 3. Admin User Management & Dynamic Security RBAC
      await adminPage.getByRole('button', { name: /User Management/i }).click();
      await adminPage.waitForSelector('.user-cards-grid');
      await adminPage.screenshot({
        path: path.join(outDir, '03-admin-user-management.png'),
      });
      await adminCtx.close();

      // -----------------------------------------------------------------------
      // Restricted User Role Screenshots (7)
      // -----------------------------------------------------------------------
      const userCtx = await browser.newContext({
        viewport: { width: 1366, height: 860 },
        deviceScaleFactor: 2,
      });
      const userPage = await userCtx.newPage();

      // 4. User Home Dashboard Overview (Indoor Climate, Doors & Windows, Weather)
      await userPage.goto(`${BASE_URL}/?demo=alex`, { waitUntil: 'networkidle' });
      await userPage.waitForSelector('.kpi-grid-user');
      await userPage.waitForSelector('[data-widget-type="weather"]');
      await userPage.screenshot({
        path: path.join(outDir, '04-user-home-overview.png'),
      });

      // 5. User Roommate Presence Control
      const roommateCard = userPage.locator('[data-widget-type="presence"]').first();
      await roommateCard.scrollIntoViewIfNeeded();
      await roommateCard.screenshot({
        path: path.join(outDir, '05-user-roommate-presence.png'),
      });

      // 6. User Assigned Room — Wohnzimmer
      const wzSection = userPage.locator('section', { hasText: 'Wohnzimmer' }).first();
      await wzSection.scrollIntoViewIfNeeded();
      await wzSection.screenshot({
        path: path.join(outDir, '06-user-assigned-room-living.png'),
      });

      // 7. User Thermostat Operation (Circular Dial)
      const thermoCard = userPage.locator('[data-widget-type="thermostat"]').first();
      await thermoCard.scrollIntoViewIfNeeded();
      await thermoCard.screenshot({
        path: path.join(outDir, '07-user-thermostat-control.png'),
      });

      // 8. User Assigned Room — Küche
      const kitchenSection = userPage.locator('section', { hasText: 'Küche' }).first();
      await kitchenSection.scrollIntoViewIfNeeded();
      await kitchenSection.screenshot({
        path: path.join(outDir, '08-user-assigned-room-kitchen.png'),
      });

      // 9. User Additional Individually Assigned Devices
      const extraSection = userPage
        .locator('section', { hasText: 'Additional Assigned Devices' })
        .first();
      await extraSection.scrollIntoViewIfNeeded();
      await extraSection.screenshot({
        path: path.join(outDir, '09-user-additional-devices.png'),
      });

      // 10. User Home Dashboard — Light Theme & Tablet Viewport
      await userPage.setViewportSize({ width: 1024, height: 768 });
      await userPage.evaluate(() => window.scrollTo(0, 0));
      await userPage.getByRole('button', { name: /Toggle color theme/i }).click();
      await userPage.waitForTimeout(250);
      await userPage.screenshot({
        path: path.join(outDir, '10-user-light-mode-tablet.png'),
      });

      await userCtx.close();
      console.log(`Captured 10 demo screenshots in ${outDir}`);
    } finally {
      await browser.close();
    }
  } finally {
    server.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
