// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeFhemDevice } from '../../../lib/fhem/normalizer';
import type { FhemDevice } from '../../../types/fhem';
import { FritzSmartWidget } from './FritzSmartWidget';

function buildFritzSampleDevice(): FhemDevice {
  return normalizeFhemDevice({
    Name: 'FritzboxMarkoHome',
    PossibleSets:
      'checkAPIs:basic,full update:noArg reboot tam macFilter:on,off enableVPNshare wlan:on,off guestWlan:on,off wlan2.4:on,off wlan5:on,off dect:on,off energyMode:default,eco dnsFilter:on,off,updNow rescanWLANneighbors:noArg',
    Internals: {
      DEF: '192.168.240.254',
      HOST: '192.168.240.254',
      MODEL: 'FRITZ!Box 7590 AX (UI)',
      MODEL_OS: '259.08.51',
      NAME: 'FritzboxMarkoHome',
      STATE: 'WLAN: on gWLAN: off',
      STATUS: 'active',
      TYPE: 'FritzSmart',
      WAN_ACCESS_TYPE: 'DSL',
    },
    Readings: {
      state: { Value: 'WLAN: on gWLAN: off', Time: '2026-12-26 05:45:40' },
      box_fwVersion: { Value: '259.08.51', Time: '2026-12-25 20:24:43' },
      box_fwUpdate: { Value: '0', Time: '2026-12-26 05:45:40' },
      box_meshRole: { Value: 'master', Time: '2026-12-26 05:45:40' },
      box_meshed: { Value: 'yes', Time: '2026-12-26 05:45:40' },
      box_ppp_connect: { Value: 'Connected', Time: '2026-12-26 05:45:40' },
      box_ppp_IPv4_Extern: { Value: '46.142.14.10', Time: '2026-12-26 05:45:40' },
      box_ppp_last_connect_err: { Value: 'ERROR_NONE', Time: '2026-12-26 05:45:40' },
      box_ppp_uptimeConnect: { Value: '13338 sec = 0T 03:42:18', Time: '2026-12-26 05:45:40' },
      box_uptime: { Value: '2471340 sec = 28T 14:29:00', Time: '2026-12-26 05:45:40' },
      box_dsl_downStream: { Value: '232.989', Time: '2026-12-26 05:45:40' },
      box_dsl_upStream: { Value: '45.504', Time: '2026-12-26 05:45:40' },
      box_rateDown: { Value: '80.507', Time: '2026-12-26 05:45:40' },
      box_rateUp: { Value: '216.894', Time: '2026-12-26 05:45:40' },
      box_powerRate: { Value: '40', Time: '2026-12-26 05:45:40' },
      box_dect: { Value: 'on', Time: '2026-12-26 05:45:40' },
      box_guestWlan: { Value: 'off', Time: '2026-12-26 05:45:40' },
      box_macFilter_active: { Value: 'on', Time: '2026-12-26 05:45:40' },
      'box_wlanBand_2.4GHz_active': { Value: 'on', Time: '2026-12-26 05:45:40' },
      'box_wlanBand_2.4GHz_useable': { Value: 'yes', Time: '2026-12-26 05:45:40' },
      'box_wlanBand_5GHz_active': { Value: 'on', Time: '2026-12-26 05:45:40' },
      'box_wlanBand_5GHz_useable': { Value: 'yes', Time: '2026-12-26 05:45:40' },
      box_wlan_Count: { Value: '21', Time: '2026-12-26 05:45:40' },
      dect1: { Value: 'Wohnzimmer', Time: '2026-12-26 05:45:40' },
      dect1_intern: { Value: '611', Time: '2026-12-26 05:45:40' },
      dect1_model: { Value: 'FRITZ!Fon C6', Time: '2026-12-26 05:45:40' },
      dect1_fwVersion: { Value: '5.39', Time: '2026-12-26 05:45:40' },
      dect1_radio: { Value: 'Deutschlandfunk', Time: '2026-12-26 05:45:40' },
      tam0: { Value: 'Anrufbeantworter', Time: '2026-12-26 05:45:40' },
      tam0_state: { Value: 'on', Time: '2026-12-26 05:45:40' },
      tam0_newMsg: { Value: '1', Time: '2026-12-26 05:45:40' },
      tam0_oldMsg: { Value: '0', Time: '2026-12-26 05:45:40' },
      vpn0_UID: { Value: 'vpnconnection6264', Time: '2026-12-26 05:45:40' },
      vpn0_name: { Value: 'VPN zu opnsense', Time: '2026-12-26 05:45:40' },
      vpn0_access_type: { Value: 'Lan2Lan VPN', Time: '2026-12-26 05:45:40' },
      vpn0_activated: { Value: 'on', Time: '2026-12-26 05:45:40' },
      vpn0_state: { Value: 'ready', Time: '2026-12-26 05:45:40' },
      vpn0_remote_ip: { Value: '65.108.239.174', Time: '2026-12-26 05:45:40' },
      mac_24_95_2F_7D_AA_73: {
        Value: 'tablet-marko [landevice9367] (WLAN: 960 / 1134 Mbit/s, RSSI: -48)  statIP:on',
        Time: '2026-12-26 05:45:40',
      },
      mac_B8_27_EB_90_6B_5A: {
        Value: 'h-hmlangw [landevice4360] (LAN:2: 1 Gbit/s)  statIP:on',
        Time: '2026-12-26 05:45:40',
      },
      retStat_lastReadout: {
        Value: '510 values captured in 54.21 s',
        Time: '2026-12-26 05:45:40',
      },
    },
    Attributes: {
      alias: 'FRITZ!Box 7590 AX',
      room: 'EDV',
      group: 'Fritzbox',
    },
  });
}

describe('FritzSmartWidget UI & controls', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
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
  });

  it('renders telemetry, dispatches toggle/TAM/VPN/update commands, expands drawers, and guards reboot behind 2-step confirmation', async () => {
    const device = buildFritzSampleDevice();
    const onCommand = vi.fn();

    root = createRoot(container);
    await act(async () => {
      root!.render(
        <FritzSmartWidget device={device} onCommand={onCommand} />
      );
    });

    // 1. Hero and telemetry strip
    expect(container.textContent).toContain('FRITZ!Box 7590 AX (UI)');
    expect(container.textContent).toContain('Connected · DSL');
    expect(container.textContent).toContain('FRITZ!OS 8.51');
    expect(container.textContent).toContain('192.168.240.254');
    expect(container.textContent).toContain('233.0 Mbit/s');
    expect(container.textContent).toContain('45.5 Mbit/s');
    expect(container.textContent).toContain('46.142.14.10');
    expect(container.textContent).toContain('Load 40%');
    expect(container.textContent).toContain('Up 28d 14h');

    // 2. Toggle Guest WLAN (off -> on), Main WLAN (on -> off), TAM 0, VPN 0, Refresh
    const buttons = () =>
      Array.from(container.querySelectorAll<HTMLButtonElement>('button'));

    const guestBtn = buttons().find((b) => b.textContent?.includes('Guest WLAN'));
    expect(guestBtn).toBeDefined();
    await act(async () => {
      guestBtn!.click();
    });
    expect(onCommand).toHaveBeenCalledWith('FritzboxMarkoHome', 'guestWlan', 'on');

    const wlanBtn = buttons().find(
      (b) => b.getAttribute('title') === 'Set wlan off'
    );
    expect(wlanBtn).toBeDefined();
    await act(async () => {
      wlanBtn!.click();
    });
    expect(onCommand).toHaveBeenCalledWith('FritzboxMarkoHome', 'wlan', 'off');

    const tamBtn = buttons().find((b) =>
      b.textContent?.includes('Anrufbeantworter')
    );
    expect(tamBtn).toBeDefined();
    expect(tamBtn!.textContent).toContain('1 new');
    await act(async () => {
      tamBtn!.click();
    });
    expect(onCommand).toHaveBeenCalledWith('FritzboxMarkoHome', 'tam', '0 off');

    const vpnBtn = buttons().find((b) =>
      b.textContent?.includes('VPN zu opnsense')
    );
    expect(vpnBtn).toBeDefined();
    await act(async () => {
      vpnBtn!.click();
    });
    expect(onCommand).toHaveBeenCalledWith(
      'FritzboxMarkoHome',
      'enableVPNshare',
      '0 off'
    );

    const refreshBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Refresh FRITZ!Box 7590 AX"]'
    );
    expect(refreshBtn).not.toBeNull();
    await act(async () => {
      refreshBtn!.click();
    });
    expect(onCommand).toHaveBeenCalledWith('FritzboxMarkoHome', 'state', 'update');

    // 3. Expand Clients tab and filter to LAN
    const clientsTab = buttons().find((b) =>
      b.getAttribute('role') === 'tab' && b.textContent?.includes('Clients')
    );
    expect(clientsTab).toBeDefined();
    await act(async () => {
      clientsTab!.click();
    });
    expect(container.textContent).toContain('tablet-marko');
    expect(container.textContent).toContain('h-hmlangw');

    const lanFilterBtn = buttons().find(
      (b) =>
        b.classList.contains('fritz-filter-pill') &&
        b.textContent?.startsWith('LAN')
    );
    expect(lanFilterBtn).toBeDefined();
    await act(async () => {
      lanFilterBtn!.click();
    });
    expect(container.textContent).toContain('h-hmlangw');
    expect(container.textContent).not.toContain('tablet-marko');

    // 4. Expand Phone & VPN tabs
    const phoneTab = buttons().find(
      (b) => b.getAttribute('role') === 'tab' && b.textContent?.includes('Phone')
    );
    expect(phoneTab).toBeDefined();
    await act(async () => {
      phoneTab!.click();
    });
    expect(container.textContent).toContain('FRITZ!Fon C6');
    expect(container.textContent).toContain('**611');

    const vpnTab = buttons().find(
      (b) => b.getAttribute('role') === 'tab' && b.textContent?.includes('VPN')
    );
    expect(vpnTab).toBeDefined();
    await act(async () => {
      vpnTab!.click();
    });
    expect(container.textContent).toContain('65.108.239.174');
    expect(container.textContent).toContain('Lan2Lan VPN');

    // 5. Two-step reboot confirmation
    const rebootBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Reboot FRITZ!Box 7590 AX"]'
    );
    expect(rebootBtn).not.toBeNull();
    await act(async () => {
      rebootBtn!.click();
    });
    expect(onCommand).not.toHaveBeenCalledWith(
      'FritzboxMarkoHome',
      'state',
      'reboot'
    );
    const confirmBtn = buttons().find((b) =>
      b.textContent?.includes('Confirm Reboot')
    );
    expect(confirmBtn).toBeDefined();
    await act(async () => {
      confirmBtn!.click();
    });
    expect(onCommand).toHaveBeenCalledWith('FritzboxMarkoHome', 'state', 'reboot');
  });

  it('hides Admin-only Reboot and Tools controls when readOnlyConfig is enabled for standard Users', async () => {
    const device = buildFritzSampleDevice();
    const onCommand = vi.fn();

    root = createRoot(container);
    await act(async () => {
      root!.render(
        <FritzSmartWidget
          device={device}
          readOnlyConfig
          onCommand={onCommand}
        />
      );
    });

    expect(
      container.querySelector('button[aria-label="Reboot FRITZ!Box 7590 AX"]')
    ).toBeNull();
    const toolsTab = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button[role="tab"]')
    ).find((b) => b.textContent?.includes('Tools'));
    expect(toolsTab).toBeUndefined();
  });
});
