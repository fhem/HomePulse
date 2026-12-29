// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDemoJsonList2 } from '../../lib/fhem/demoData';
import { DEFAULT_ENERGY_DASHBOARD_CONFIG } from '../../lib/fhem/energyDashboard';
import { useDeviceStore } from '../../store/useDeviceStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import { EnergyDashboardView } from './EnergyDashboardView';

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value'
  )?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('EnergyDashboardView (Automated 93_DbLog Energy & Cost Dashboard without FHEM device)', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    useDeviceStore.getState().clearCache();
    useDeviceStore.setState({ dataSourceMode: 'demo' });
    useSettingsStore.setState({
      energyDashboardConfig: { ...DEFAULT_ENERGY_DASHBOARD_CONFIG, sources: [] },
    });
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

  it('renders full kWh, PV autarky, and cost analytics in Demo Mode even with zero discovered FHEM devices', async () => {
    await act(async () => {
      root!.render(<EnergyDashboardView />);
      await Promise.resolve();
    });

    expect(container.textContent).toContain('Energy & Cost Dashboard');
    expect(container.textContent).toContain('no helper FHEM device required');
    expect(container.textContent).toContain('Total Consumption');
    expect(container.textContent).toContain('PV Yield & Autarky');
    expect(container.textContent).toContain('Net Energy Cost');
    expect(container.textContent).toContain('PV Savings & Revenue');
    expect(container.textContent).toContain('Autarky');
    expect(container.textContent).toContain('Stromzaehler:total_in');

    // Switch period to 12 Months
    const monthsTab = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button[role="tab"]')
    ).find((b) => b.textContent?.includes('12 Months'));
    expect(monthsTab).toBeDefined();
    await act(async () => {
      monthsTab!.click();
      await Promise.resolve();
    });
    expect(monthsTab!.getAttribute('aria-selected')).toBe('true');

    // Switch chart mode to Costs (€)
    const costsBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.edash-seg-btn')
    ).find((b) => b.textContent?.includes('Costs'));
    expect(costsBtn).toBeDefined();
    await act(async () => {
      costsBtn!.click();
      await Promise.resolve();
    });
    expect(container.textContent).toContain('Grid Cost (€)');
  });

  it('allows configuring a raw DbLog device:reading source without any FHEM device and persists it to useSettingsStore', async () => {
    await act(async () => {
      root!.render(<EnergyDashboardView />);
      await Promise.resolve();
    });

    // Open Configure drawer
    const configBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button')
    ).find((b) => b.textContent?.includes('Configure'));
    expect(configBtn).toBeDefined();
    await act(async () => {
      configBtn!.click();
    });

    const devInput = container.querySelector<HTMLInputElement>(
      'input[placeholder="e.g. Stromzaehler"]'
    );
    const readInput = container.querySelector<HTMLInputElement>(
      'input[placeholder="e.g. total_in or power"]'
    );
    const labelInput = container.querySelector<HTMLInputElement>(
      'input[placeholder="e.g. PV Dachanlage"]'
    );
    expect(devInput).not.toBeNull();
    expect(readInput).not.toBeNull();

    await act(async () => {
      setInputValue(devInput!, 'SQL_HeatPump');
      setInputValue(readInput!, 'energy_kwh');
      setInputValue(labelInput!, 'Heat Pump Meter');
    });

    const form = container.querySelector<HTMLFormElement>('form.edash-add-form');
    expect(form).not.toBeNull();
    await act(async () => {
      form!.dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true })
      );
      await Promise.resolve();
    });

    const stored = useSettingsStore.getState().energyDashboardConfig.sources;
    expect(
      stored.some(
        (s) =>
          s.device === 'SQL_HeatPump' &&
          s.reading === 'energy_kwh' &&
          s.label === 'Heat Pump Meter'
      )
    ).toBe(true);
    expect(container.textContent).toContain('SQL_HeatPump:energy_kwh');
  });

  it('displays discovered Energy widgets (Minol eMonitoring & DOIF counters) directly inside the Energy & Cost Dashboard', async () => {
    useDeviceStore.getState().applyDiscovery(createDemoJsonList2());
    useDeviceStore.setState({ dataSourceMode: 'live' });
    const onCommand = vi.fn();

    await act(async () => {
      root!.render(<EnergyDashboardView onCommand={onCommand} />);
      await Promise.resolve();
    });

    const widgetsSection = container.querySelector('#energy-widgets-section');
    expect(widgetsSection).not.toBeNull();
    expect(widgetsSection!.textContent).toContain('Energy & Metering Widgets');
    expect(widgetsSection!.textContent).toContain('(2)');
    expect(widgetsSection!.textContent).toContain('Minol eMonitoring');
    expect(widgetsSection!.textContent).toContain('Zählerstatistik (DOIF)');
    expect(widgetsSection!.textContent).toContain('Heizung (kWh)');
    expect(widgetsSection!.textContent).toContain('Kaltwasser (m³)');
  });

  it('always shows Energy widgets regardless of FHEM room (hiddenRooms, room=hidden, Unsorted) and enforces read-only mode for standard Users', async () => {
    const baseDemo = createDemoJsonList2();
    // Move MinolVerbrauch into FHEM `room=hidden` and hide `Büro` globally in hiddenRooms
    const mutated = {
      ...baseDemo,
      Results: baseDemo.Results.map((d) =>
        d.Name === 'MinolVerbrauch'
          ? { ...d, Attributes: { ...d.Attributes, room: 'hidden' } }
          : d
      ),
    };
    useDeviceStore.getState().applyDiscovery(mutated);
    useDeviceStore.setState({ dataSourceMode: 'live' });
    useSettingsStore.setState({ hiddenRooms: ['Büro'] });

    await act(async () => {
      root!.render(<EnergyDashboardView readOnly />);
      await Promise.resolve();
    });

    // Both Energy widgets remain visible regardless of FHEM room (`hidden` / hidden room `Büro`)
    const widgetsSection = container.querySelector('#energy-widgets-section');
    expect(widgetsSection).not.toBeNull();
    expect(widgetsSection!.textContent).toContain('Minol eMonitoring');
    expect(widgetsSection!.textContent).toContain('Zählerstatistik (DOIF)');

    // Read-only enforcement: no Configure button, no source setup buttons, no Inspect/Pin/History buttons, no FHEM reread button
    const allBtnTexts = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button')
    ).map((b) => b.textContent || '');
    expect(allBtnTexts.some((t) => t.includes('Configure'))).toBe(false);
    expect(allBtnTexts.some((t) => t.includes('Auto-Detect'))).toBe(false);
    expect(allBtnTexts.some((t) => t.includes('Add DbLog Source'))).toBe(false);
    expect(container.querySelector('button[aria-label*="Inspect"]')).toBeNull();
    expect(container.querySelector('button[aria-label*="Pin"]')).toBeNull();
    expect(
      container.querySelector('button[aria-label="Refresh Minol eMonitoring"]')
    ).toBeNull();

    // Viewing tabs inside the Minol widget remain interactive in read-only mode
    const heizungTab = Array.from(
      widgetsSection!.querySelectorAll<HTMLButtonElement>('button[role="tab"]')
    ).find((b) => b.textContent?.includes('Heizung'));
    expect(heizungTab).toBeDefined();
    await act(async () => {
      heizungTab!.click();
    });
    expect(widgetsSection!.textContent).toContain('04B648FD81115816');
  });
});
