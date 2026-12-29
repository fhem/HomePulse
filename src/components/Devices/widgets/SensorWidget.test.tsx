// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultDemoUsers } from '../../../lib/auth/dynsec';
import { normalizeJsonList2 } from '../../../lib/fhem/normalizer';
import { useAuthStore } from '../../../store/useAuthStore';
import { useDeviceStore } from '../../../store/useDeviceStore';
import { useSettingsStore } from '../../../store/useSettingsStore';
import type { FhemJsonList2Response } from '../../../types/fhem';
import { DeviceDetailModal } from '../DeviceDetailModal';
import { SensorWidget } from './SensorWidget';
import { SwitchWidget } from './SwitchWidget';

function setSelectValue(select: HTMLSelectElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLSelectElement.prototype,
    'value'
  )?.set;
  setter?.call(select, value);
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

function buildApplianceFixtures(): FhemJsonList2Response {
  return {
    Results: [
      {
        Name: 'dummyGeschirrspuelerBetrieb',
        PossibleSets: 'on off',
        Internals: {
          NAME: 'dummyGeschirrspuelerBetrieb',
          STATE: 'dry',
          TYPE: 'dummy',
        },
        Readings: {
          state: { Value: 'dry', Time: '2026-12-25 09:55:41' },
          Verbrauch_Zyklus: { Value: '1.184', Time: '2026-12-25 09:55:41' },
        },
        Attributes: {
          alias: 'Betrieb',
          devStateIcon:
            "{\n ReadingsVal( $name, 'state', 0) eq 'on' ? '.:scene_dishwasher@orange'\n : ReadingsVal( $name, 'state', 0) eq 'dry' ? '.:Ventilator_wind@darkyellow'\n : '*.:scene_dishwasher@green'\n}",
          gassistantName: 'Geschirrspüler',
          group: 'Geschirrspüler',
          room: 'GoogleAssistant,Küche',
          setList: 'on off',
          webCmd: ':',
        },
      },
      {
        Name: 'dummyWaschmaschineBetrieb',
        PossibleSets: 'on off',
        Internals: {
          NAME: 'dummyWaschmaschineBetrieb',
          STATE: 'off',
          TYPE: 'dummy',
        },
        Readings: {
          state: { Value: 'off', Time: '2026-12-19 17:16:42' },
        },
        Attributes: {
          alias: 'Betrieb',
          devStateIcon:
            "{ \n      ReadingsVal( $name, 'state', 0) eq 'on' ? '*.:scene_washing_machine@orange'\n    : '*.:scene_washing_machine@green'\n}",
          gassistantName: 'Waschmaschine',
          group: 'Waschmaschine',
          room: 'Badezimmer,GoogleAssistant',
          setList: 'on off',
          webCmd: ':',
        },
      },
      {
        Name: 'ku_Steckdose',
        PossibleSets: 'on:noArg off:noArg',
        Internals: { NAME: 'ku_Steckdose', STATE: 'on', TYPE: 'Shelly' },
        Readings: {
          state: { Value: 'on', Time: '2026-12-25 10:00:00' },
          power: { Value: '124.5', Time: '2026-12-25 10:00:00' },
        },
        Attributes: { alias: 'Steckdose Küche', room: 'Küche' },
      },
      {
        Name: 'hm_EnergieSensor',
        PossibleSets: '',
        Internals: { NAME: 'hm_EnergieSensor', STATE: 'active', TYPE: 'CUL_HM' },
        Readings: {
          state: { Value: 'active', Time: '2026-12-26 09:00:00' },
          energy: { Value: '18420', Time: '2026-12-26 09:00:00' },
          statEnergyDay: { Value: '1.842', Time: '2026-12-26 09:00:00' },
        },
        Attributes: { alias: 'Leistungsmesser', room: 'Küche' },
      },
    ],
  };
}

describe('SensorWidget appliance status (dishwasher & washing machine) and binary SwitchWidget', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    useAuthStore.getState().logout();
    useAuthStore.setState({ users: createDefaultDemoUsers() });
    useSettingsStore.setState({
      sensorKindOverrides: {},
      sensorEnergyReadingOverrides: {},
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
    useAuthStore.getState().logout();
  });

  it('renders dishwasher 3-state (on/dry/off) read-only indicators and devStateIcon glyphs in SensorWidget', () => {
    const normalized = normalizeJsonList2(buildApplianceFixtures());
    const dwDry = normalized.devices.dummyGeschirrspuelerBetrieb;

    // 1. Drying phase -> Ventilator_wind@darkyellow + animated breeze + read-only 3-phase bar
    act(() => {
      root!.render(<SensorWidget device={dwDry} />);
    });
    expect(
      container.querySelector('[data-sensor-kind="appliance"]')?.getAttribute('data-appliance-phase')
    ).toBe('dry');
    expect(container.textContent).toContain('Drying');
    expect(container.textContent).toContain('DRY');
    expect(container.textContent).toContain('Drying phase');
    expect(container.querySelector('.sensor-icon-badge')?.getAttribute('title')).toBe(
      'Ventilator_wind@darkyellow'
    );
    expect(container.querySelector('.sensor-icon-breeze')).not.toBeNull();
    expect(container.querySelector('.sensor-phase-bar')).not.toBeNull();
    expect(
      container.querySelector('.sensor-phase-step.step-dry.is-current')
    ).not.toBeNull();
    // Sensor widget is strictly read-only (no toggle or command buttons)
    expect(container.querySelectorAll('button')).toHaveLength(0);

    // 2. Running ('on') phase -> scene_dishwasher@orange
    const dwOn = {
      ...dwDry,
      readings: { state: { value: 'on', time: '2026-12-25 10:05:00' } },
    };
    act(() => {
      root!.render(<SensorWidget device={dwOn} />);
    });
    expect(container.textContent).toContain('Running');
    expect(container.textContent).toContain('ON');
    expect(container.textContent).toContain('Dishwasher');
    expect(container.querySelector('.sensor-icon-badge')?.getAttribute('title')).toBe(
      'scene_dishwasher@orange'
    );
    expect(
      container.querySelector('.sensor-phase-step.step-on.is-current')
    ).not.toBeNull();

    // 3. Ready ('off') phase -> scene_dishwasher@green
    const dwOff = {
      ...dwDry,
      readings: { state: { value: 'off', time: '2026-12-25 10:45:00' } },
    };
    act(() => {
      root!.render(<SensorWidget device={dwOff} />);
    });
    expect(container.textContent).toContain('Ready');
    expect(container.textContent).toContain('OFF');
    expect(container.querySelector('.sensor-icon-badge')?.getAttribute('title')).toBe(
      'scene_dishwasher@green'
    );
    expect(
      container.querySelector('.sensor-phase-step.step-off.is-current')
    ).not.toBeNull();
  });

  it('renders washing machine 2-state (off/on) indicators without a drying bar in SensorWidget', () => {
    const normalized = normalizeJsonList2(buildApplianceFixtures());
    const wmOff = normalized.devices.dummyWaschmaschineBetrieb;

    act(() => {
      root!.render(<SensorWidget device={wmOff} />);
    });
    expect(
      container.querySelector('[data-sensor-kind="appliance"]')?.getAttribute('data-appliance-phase')
    ).toBe('off');
    expect(container.textContent).toContain('Ready');
    expect(container.textContent).toContain('OFF');
    expect(container.textContent).toContain('Washing Machine');
    expect(container.querySelector('.sensor-icon-badge')?.getAttribute('title')).toBe(
      'scene_washing_machine@green'
    );
    expect(container.querySelector('.sensor-phase-bar')).toBeNull();

    const wmOn = {
      ...wmOff,
      readings: { state: { value: 'on', time: '2026-12-25 11:00:00' } },
    };
    act(() => {
      root!.render(<SensorWidget device={wmOn} />);
    });
    expect(container.textContent).toContain('Running');
    expect(container.textContent).toContain('ON');
    expect(container.querySelector('.sensor-icon-badge')?.getAttribute('title')).toBe(
      'scene_washing_machine@orange'
    );
  });

  it('keeps SwitchWidget strictly binary with no appliance phase bar or devStateIcon layout', () => {
    const normalized = normalizeJsonList2(buildApplianceFixtures());
    const plug = normalized.devices.ku_Steckdose;
    const onCommand = vi.fn();

    act(() => {
      root!.render(<SwitchWidget device={plug} onCommand={onCommand} />);
    });
    expect(container.textContent).toContain('ON');
    expect(container.textContent).toContain('125 W');
    expect(container.querySelector('.switch-phase-bar')).toBeNull();
    expect(container.querySelector('.switch-rich')).toBeNull();

    const toggle = container.querySelector<HTMLButtonElement>('button[role="switch"]');
    expect(toggle).not.toBeNull();
    act(() => {
      toggle!.click();
    });
    expect(onCommand).toHaveBeenCalledWith('ku_Steckdose', 'state', 'off');
  });

  it('displays a selected custom energy reading alongside state in SensorWidget and lets Admins pick it in Inspect', () => {
    const fixtures = buildApplianceFixtures();
    const normalized = normalizeJsonList2(fixtures);
    useDeviceStore.getState().applyDiscovery(fixtures);
    const sensorDev = normalized.devices.hm_EnergieSensor;
    const dwDev = normalized.devices.dummyGeschirrspuelerBetrieb;

    // 1. Generic sensor with custom energy reading shows BOTH State and Energy (statEnergyDay)
    act(() => {
      useSettingsStore
        .getState()
        .setSensorEnergyReadingOverride('hm_EnergieSensor', 'statEnergyDay');
      root!.render(<SensorWidget device={sensorDev} />);
    });
    expect(container.textContent).toContain('State');
    expect(container.textContent).toContain('active');
    expect(container.textContent).toContain('Energy');
    expect(container.textContent).toContain('statEnergyDay');
    expect(container.textContent).toContain('1.84');
    expect(container.textContent).toContain('kWh');
    expect(container.textContent).not.toContain('18420');

    // 2. Appliance sensor shows its Drying hero AND custom Energy secondary chip
    act(() => {
      useSettingsStore
        .getState()
        .setSensorEnergyReadingOverride(
          'dummyGeschirrspuelerBetrieb',
          'Verbrauch_Zyklus'
        );
      root!.render(<SensorWidget device={dwDev} />);
    });
    expect(container.textContent).toContain('Drying');
    expect(container.textContent).toContain('Energy (Verbrauch_Zyklus)');
    expect(container.textContent).toContain('1.18 kWh');

    // 3. Admin Inspect modal lists all device readings under Energy Reading and updates/resets the override
    act(() => {
      useAuthStore.getState().loginAsDemoUser('admin');
      useSettingsStore
        .getState()
        .setSensorEnergyReadingOverride('hm_EnergieSensor', null);
      root!.render(
        <DeviceDetailModal
          deviceName="hm_EnergieSensor"
          onClose={() => undefined}
        />
      );
    });
    const select = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Sensor energy reading override"]'
    );
    expect(select).not.toBeNull();
    expect(select!.value).toBe('__auto__');
    const optionValues = Array.from(select!.options).map((o) => o.value);
    expect(optionValues).toContain('statEnergyDay');
    expect(optionValues).toContain('energy');
    expect(optionValues).toContain('state');

    act(() => {
      setSelectValue(select!, 'statEnergyDay');
    });
    expect(
      useSettingsStore.getState().sensorEnergyReadingOverrides.hm_EnergieSensor
    ).toBe('statEnergyDay');

    const resetBtn = container.querySelector<HTMLButtonElement>(
      'button[title="Reset energy reading back to automatic detection"]'
    );
    expect(resetBtn).not.toBeNull();
    act(() => {
      resetBtn!.click();
    });
    expect(
      useSettingsStore.getState().sensorEnergyReadingOverrides.hm_EnergieSensor
    ).toBeUndefined();
  });
});
