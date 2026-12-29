// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDemoJsonList2 } from '../../../lib/fhem/demoData';
import { normalizeJsonList2 } from '../../../lib/fhem/normalizer';
import { EnergyWidget } from './EnergyWidget';

describe('EnergyWidget UI (Minol eMonitoring & FHEM Wiki DOIF counters)', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root!.unmount();
      });
      root = null;
    }
    container.remove();
  });

  it('renders Minol eMonitoring dashboard, medium tabs, per-room spline view, meter table, and refresh command', () => {
    const demo = normalizeJsonList2(createDemoJsonList2());
    const minolDevice = demo.devices.MinolVerbrauch;
    const onCommand = vi.fn();

    act(() => {
      root!.render(
        <EnergyWidget device={minolDevice} onCommand={onCommand} />
      );
    });

    // Dashboard overview displays all three media with hero metrics, bullet gauges, radial rings, and m³ normalization
    expect(container.textContent).toContain('01.2026 - 11.2026');
    expect(container.textContent).toContain('~99 m²');
    expect(container.textContent).toContain('Heizung (kWh)');
    expect(container.textContent).toContain('Warmwasser (kWh)');
    expect(container.textContent).toContain('Kaltwasser (m³)');
    expect(container.textContent).toContain('NE 5%');
    expect(container.textContent).toContain('Pro m² vs. Referenz');
    expect(container.querySelectorAll('.energy-bullet-marker').length).toBeGreaterThanOrEqual(6);
    expect(container.querySelectorAll('.energy-capsule-fill.is-current')).toHaveLength(3);

    // Refresh button triggers FHEM `reread` command
    const refreshBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Refresh Minol eMonitoring"]'
    );
    expect(refreshBtn).not.toBeNull();
    act(() => {
      refreshBtn!.click();
    });
    expect(onCommand).toHaveBeenCalledWith('MinolVerbrauch', 'state', 'reread');

    // Switch to Heizung tab -> 4-tile KPI strip, gradient monthly SVG chart, and meter table with share bars
    const heizungTab = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button[role="tab"]')
    ).find((b) => b.textContent?.includes('Heizung'));
    expect(heizungTab).toBeDefined();

    act(() => {
      heizungTab!.click();
    });
    expect(container.textContent).toContain('12.2025 – 11.2026');
    expect(container.textContent).toContain('Spitzenmonat (01.2026)');
    expect(container.textContent).toContain('Gesamt (4M)');
    expect(container.textContent).toContain('Je Raum (2)');
    expect(container.textContent).toContain('04B648FD81115816');
    expect(container.textContent).toContain('Summe (2 Zähler)');
    expect(container.querySelectorAll('.energy-kpi-tile').length).toBe(4);
    expect(container.querySelectorAll('.energy-meter-share-fill').length).toBe(2);

    // Toggle "Je Raum" -> per-room gradient spline chart with % share room pills & reset control
    const roomsBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button')
    ).find((b) => b.textContent?.includes('Je Raum'));
    expect(roomsBtn).toBeDefined();
    act(() => {
      roomsBtn!.click();
    });
    const roomPills = container.querySelectorAll<HTMLButtonElement>(
      '.energy-room-pill'
    );
    expect(roomPills).toHaveLength(2);
    expect(roomPills[0].textContent).toContain('%');
    act(() => {
      roomPills[0].click();
    });
    expect(roomPills[0].classList.contains('is-muted')).toBe(true);
    const resetRoomsBtn = container.querySelector<HTMLButtonElement>(
      '.energy-room-reset-btn'
    );
    expect(resetRoomsBtn).not.toBeNull();
    act(() => {
      resetRoomsBtn!.click();
    });
    expect(roomPills[0].classList.contains('is-muted')).toBe(false);

    // Switching to Kaltwasser resets detail subView cleanly and shows m³ meter table
    const kwTab = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button[role="tab"]')
    ).find((b) => b.textContent?.includes('Kaltwasser'));
    expect(kwTab).toBeDefined();
    act(() => {
      kwTab!.click();
    });
    expect(container.textContent).toContain('3310');
    expect(container.textContent).toContain('≙ m³');
  });

  it('renders FHEM Wiki DOIF multi-counter statistics with medium filters and PV-aware delta polarity', () => {
    const demo = normalizeJsonList2(createDemoJsonList2());
    const doifDevice = demo.devices.di_counter_energy;
    const onCommand = vi.fn();

    act(() => {
      root!.render(<EnergyWidget device={doifDevice} onCommand={onCommand} />);
    });

    expect(container.textContent).toContain('Tages-, Monats- & Jahresstatistik');
    expect(container.textContent).toContain('4 Zähler');

    const cards = container.querySelectorAll('.energy-counter-card');
    expect(cards).toHaveLength(4);

    // Solar/PV positive delta (+27.8% today vs yesterday) is marked green (is-good)
    const solarCard = container.querySelector(
      '.energy-counter-card[data-energy-medium="solar"]'
    );
    expect(solarCard).not.toBeNull();
    const solarFirstDelta = solarCard!.querySelector('.energy-delta-pill');
    expect(solarFirstDelta).not.toBeNull();
    expect(solarFirstDelta!.classList.contains('is-good')).toBe(true);

    // Medium filter pill narrows visible counter cards cleanly
    const gasFilterBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.energy-subtab-pill')
    ).find((b) => b.textContent?.includes('Gas'));
    expect(gasFilterBtn).toBeDefined();
    act(() => {
      gasFilterBtn!.click();
    });
    const filteredCards = container.querySelectorAll('.energy-counter-card');
    expect(filteredCards).toHaveLength(1);
    expect(filteredCards[0].getAttribute('data-energy-medium')).toBe('gas');
  });
});
