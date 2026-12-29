import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdventWreathWidget } from '../../components/Home/AdventWreathWidget';
import { HomeDashboard } from '../../components/Home/HomeDashboard';
import { UserHomeDashboard } from '../../components/Home/UserHomeDashboard';
import { useDeviceStore } from '../../store/useDeviceStore';
import { createDefaultDemoUsers } from '../auth/dynsec';
import { createDemoJsonList2 } from '../fhem/demoData';
import {
  FIFTH_CANDLE_HIDDEN_MESSAGE,
  FIFTH_CANDLE_REVEALED_MESSAGE,
  getAdventSeasonBounds,
  getAdventSundays,
  getAdventWreathState,
  isWithinAdventSeason,
} from './adventWreath';

function fmt(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

describe('Advent Wreath calendar calculation & seasonal visibility', () => {
  it('computes all four Sundays of Advent from December 24 across all weekday alignments', () => {
    const cases: Array<{
      year: number;
      expectedSundays: [string, string, string, string];
    }> = [
      // Dec 24 is Sunday -> 4th Sunday of Advent coincides with Dec 24
      {
        year: 2023,
        expectedSundays: ['2023-12-03', '2023-12-10', '2023-12-17', '2023-12-24'],
      },
      // Dec 24 is Tuesday -> 4th Sunday of Advent is Dec 22
      {
        year: 2024,
        expectedSundays: ['2024-12-01', '2024-12-08', '2024-12-15', '2024-12-22'],
      },
      // Dec 24 is Wednesday -> 1st Sunday of Advent falls in November (Nov 30)
      {
        year: 2025,
        expectedSundays: ['2025-11-30', '2025-12-07', '2025-12-14', '2025-12-21'],
      },
      // Dec 24 is Thursday -> 1st Advent Nov 29, 4th Advent Dec 20
      {
        year: 2026,
        expectedSundays: ['2026-11-29', '2026-12-06', '2026-12-13', '2026-12-20'],
      },
      // Dec 24 is Friday -> 1st Advent Nov 28, 4th Advent Dec 19
      {
        year: 2027,
        expectedSundays: ['2027-11-28', '2027-12-05', '2027-12-12', '2027-12-19'],
      },
      // Dec 24 is Monday -> 1st Advent Dec 2, 4th Advent Dec 23
      {
        year: 2029,
        expectedSundays: ['2029-12-02', '2029-12-09', '2029-12-16', '2029-12-23'],
      },
      // Dec 24 is Saturday -> earliest possible 1st Advent (Nov 27), 4th Advent Dec 18
      {
        year: 2033,
        expectedSundays: ['2033-11-27', '2033-12-04', '2033-12-11', '2033-12-18'],
      },
    ];

    for (const { year, expectedSundays } of cases) {
      const sundays = getAdventSundays(year);
      expect(sundays.map(fmt)).toEqual(expectedSundays);
      for (const sunday of sundays) {
        expect(sunday.getDay()).toBe(0);
      }

      const bounds = getAdventSeasonBounds(year);
      expect(fmt(bounds.start)).toBe(expectedSundays[0]);
      expect(fmt(bounds.end)).toBe(`${year}-12-26`);
    }
  });

  it('restricts visibility strictly to the 1st Sunday of Advent through December 26', () => {
    // Day before 1st Advent 2026 (Nov 28) -> hidden
    expect(isWithinAdventSeason(new Date(2026, 10, 28, 23, 59))).toBe(false);
    expect(getAdventWreathState(new Date(2026, 10, 28)).isVisible).toBe(false);

    // 1st Sunday of Advent 2026 (Nov 29) -> visible, 1 candle
    expect(getAdventWreathState(new Date(2026, 10, 29))).toMatchObject({
      isVisible: true,
      litCandles: 1,
      title: '1. Advent',
      defaultSnow: false,
    });

    // 2nd Sunday of Advent 2026 (Dec 6) -> visible, 2 candles
    expect(getAdventWreathState(new Date(2026, 11, 6))).toMatchObject({
      isVisible: true,
      litCandles: 2,
      title: '2. Advent',
      defaultSnow: false,
    });

    // 3rd Sunday of Advent 2026 (Dec 13) -> visible, 3 candles
    expect(getAdventWreathState(new Date(2026, 11, 13))).toMatchObject({
      isVisible: true,
      litCandles: 3,
      title: '3. Advent',
      defaultSnow: false,
    });

    // 4th Sunday of Advent 2026 (Dec 20) -> visible, 4 candles
    expect(getAdventWreathState(new Date(2026, 11, 20))).toMatchObject({
      isVisible: true,
      litCandles: 4,
      title: '4. Advent',
      defaultSnow: false,
    });

    // Christmas Eve (Dec 24) -> visible, 4 candles, snow on by default
    expect(getAdventWreathState(new Date(2026, 11, 24))).toMatchObject({
      isVisible: true,
      litCandles: 4,
      title: 'Frohen Heiligabend!',
      message: 'Alle vier Kerzen brennen.',
      defaultSnow: true,
    });

    // Christmas Eve coinciding with 4th Sunday of Advent (2023-12-24)
    expect(getAdventWreathState(new Date(2023, 11, 24))).toMatchObject({
      isVisible: true,
      litCandles: 4,
      title: 'Frohen Heiligabend!',
      defaultSnow: true,
    });

    // Dec 25 & Dec 26 -> visible, 4 candles, snow on by default
    expect(getAdventWreathState(new Date(2026, 11, 25))).toMatchObject({
      isVisible: true,
      litCandles: 4,
      title: 'Frohe Weihnachten!',
      defaultSnow: true,
    });
    expect(getAdventWreathState(new Date(2026, 11, 26, 23, 59))).toMatchObject({
      isVisible: true,
      litCandles: 4,
      title: 'Frohe Weihnachten!',
      defaultSnow: true,
    });

    // Dec 27 and non-Advent dates -> hidden
    expect(isWithinAdventSeason(new Date(2026, 11, 27))).toBe(false);
    expect(getAdventWreathState(new Date(2026, 11, 27)).isVisible).toBe(false);
    expect(isWithinAdventSeason(new Date(2026, 0, 1))).toBe(false);
    expect(isWithinAdventSeason(new Date(2026, 6, 15))).toBe(false);
  });
});

describe('AdventWreathWidget UI & Dashboard Home integration', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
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
    vi.useRealTimers();
  });

  it('hides outside the Advent season and supports interactive candles, snowfall bow, and 5th-candle star inside Advent', async () => {
    root = createRoot(container);

    // Outside season (Nov 28, 2026) -> nothing rendered
    await act(async () => {
      root!.render(<AdventWreathWidget dateOverride={new Date(2026, 10, 28)} />);
    });
    expect(container.querySelector('.advent-wreath-card')).toBeNull();

    // 2nd Sunday of Advent (Dec 6, 2026) -> 2 candles lit, snowfall off initially
    await act(async () => {
      root!.render(<AdventWreathWidget dateOverride={new Date(2026, 11, 6)} />);
    });

    const card = container.querySelector<HTMLElement>('.advent-wreath-card');
    expect(card).not.toBeNull();
    expect(card!.textContent).toContain('2. Advent');
    expect(card!.classList.contains('is-snowing')).toBe(false);
    expect(
      card!.querySelector('[data-candle-nr="1"]')?.classList.contains('is-lit')
    ).toBe(true);
    expect(
      card!.querySelector('[data-candle-nr="2"]')?.classList.contains('is-lit')
    ).toBe(true);
    expect(
      card!.querySelector('[data-candle-nr="3"]')?.classList.contains('is-lit')
    ).toBe(false);
    expect(
      card!.querySelector('[data-candle-nr="4"]')?.classList.contains('is-lit')
    ).toBe(false);
    expect(card!.querySelector('[data-candle-nr="5"]')).toBeNull();

    // Clicking candle 3 lights it and updates live status text
    const candle3 = card!.querySelector<SVGElement>('[data-candle-nr="3"]');
    await act(async () => {
      candle3!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(candle3!.classList.contains('is-lit')).toBe(true);
    expect(card!.querySelector('[role="status"]')?.textContent).toBe(
      'Kerze 3 angezündet.'
    );

    // Clicking bow toggles snowfall
    const bow = card!.querySelector<SVGElement>(
      '[aria-label="Schneefall ein- oder ausschalten"]'
    );
    await act(async () => {
      bow!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(card!.classList.contains('is-snowing')).toBe(true);

    // Activating secret Christmas star via keyboard reveals 5th golden candle
    const star = card!.querySelector<SVGElement>(
      '[aria-label="Geheimer Weihnachtsstern"]'
    );
    await act(async () => {
      star!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
      );
    });
    expect(card!.querySelector('[data-candle-nr="5"]')).not.toBeNull();
    expect(card!.querySelector('[role="status"]')?.textContent).toBe(
      FIFTH_CANDLE_REVEALED_MESSAGE
    );

    // Clicking the 5th candle hides it again
    const candle5 = card!.querySelector<SVGElement>('[data-candle-nr="5"]');
    await act(async () => {
      candle5!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(card!.querySelector('[data-candle-nr="5"]')).toBeNull();
    expect(card!.querySelector('[role="status"]')?.textContent).toBe(
      FIFTH_CANDLE_HIDDEN_MESSAGE
    );
  });

  it('is visible to both Admin and standard User roles on Dashboard Home during Advent and hidden after Dec 26', async () => {
    useDeviceStore.getState().applyDiscovery(createDemoJsonList2(), 'demo');
    const alexProfile = createDefaultDemoUsers().find(
      (u) => u.username === 'alex'
    )!;
    const noop = () => {};

    // Pin system clock to 4th Sunday of Advent 2026 (Dec 20, 2026)
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 20, 12, 0, 0));

    root = createRoot(container);

    // Visible on Admin HomeDashboard
    await act(async () => {
      root!.render(
        <HomeDashboard
          onSelectRoom={noop}
          onSelectCategory={noop}
          onOpenPlots={noop}
          onCommand={noop}
          onInspect={noop}
          onOpenHistory={noop}
        />
      );
    });
    expect(container.querySelector('.advent-wreath-card')).not.toBeNull();
    expect(container.querySelector('.advent-wreath-title')?.textContent).toBe(
      '4. Advent'
    );

    // Visible on standard User UserHomeDashboard (including with allowRoomList enabled)
    await act(async () => {
      root!.render(
        <UserHomeDashboard
          profile={{ ...alexProfile, allowRoomList: true }}
          onCommand={noop}
        />
      );
    });
    expect(container.querySelector('.advent-wreath-card')).not.toBeNull();
    expect(container.querySelector('.advent-wreath-title')?.textContent).toBe(
      '4. Advent'
    );

    // Pin system clock to Dec 27, 2026 -> hidden for all users
    vi.setSystemTime(new Date(2026, 11, 27, 12, 0, 0));

    await act(async () => {
      root!.render(
        <UserHomeDashboard key="dec-27-user" profile={alexProfile} onCommand={noop} />
      );
    });
    expect(container.querySelector('.advent-wreath-card')).toBeNull();

    await act(async () => {
      root!.render(
        <HomeDashboard
          key="dec-27-admin"
          onSelectRoom={noop}
          onSelectCategory={noop}
          onOpenPlots={noop}
          onCommand={noop}
          onInspect={noop}
          onOpenHistory={noop}
        />
      );
    });
    expect(container.querySelector('.advent-wreath-card')).toBeNull();
  });
});
