import type {
  FhemDevice,
  FhemReading,
  ParsedSetCommand,
} from '../../types/fhem';

export type FritzSmartSignalQuality = 'excellent' | 'good' | 'fair' | 'weak';

export interface FritzSmartToggle {
  key: string;
  label: string;
  command: string;
  isOn: boolean;
  controllable: boolean;
  badge?: string;
  tone: 'good' | 'accent' | 'warn';
}

export interface FritzSmartTam {
  index: string;
  name: string;
  isOn: boolean;
  newMessages: number;
  oldMessages: number;
  controllable: boolean;
}

export interface FritzSmartVpn {
  index: string;
  name: string;
  uid: string | null;
  accessType: string | null;
  activated: boolean;
  state: string;
  remoteIp: string | null;
  controllable: boolean;
}

export interface FritzSmartDectHandset {
  index: string;
  name: string;
  model: string | null;
  manufacturer: string | null;
  intern: string | null;
  fwVersion: string | null;
  radio: string | null;
  noRingTime: string | null;
  noRingActive: boolean;
}

export interface FritzSmartClient {
  mac: string;
  name: string;
  uid: string | null;
  connectionType: 'wlan' | 'lan' | 'other';
  lanPort: string | null;
  speedLabel: string | null;
  rssi: number | null;
  signalQuality: FritzSmartSignalQuality | null;
  staticIp: boolean | null;
}

export interface FritzSmartMeta {
  model: string;
  oem: string | null;
  fwVersion: string | null;
  fritzOsLabel: string | null;
  fwUpdateAvailable: boolean;
  fwUpdateLabel: string | null;
  host: string | null;
  wanAccessType: string | null;
  meshRole: string | null;
  isMeshed: boolean;
  wanConnected: boolean | null;
  wanStateLabel: string;
  externalIpv4: string | null;
  externalIpv6: string | null;
  wanUptimeLabel: string | null;
  wanLastError: string | null;
  boxUptimeLabel: string | null;
  dslDownMbps: number | null;
  dslUpMbps: number | null;
  rateDownKbps: number | null;
  rateUpKbps: number | null;
  powerRatePercent: number | null;
  cpuTempC: number | null;
  dnsOverTls: boolean;
  ipv6Enabled: boolean;
  isWlanOn: boolean;
  isGuestWlanOn: boolean;
  wlanClientCount: number;
  guestWlanCount: number;
  guestWlanRemainMin: number;
  lanClientCount: number;
  totalClientCount: number;
  toggles: FritzSmartToggle[];
  tams: FritzSmartTam[];
  totalNewMessages: number;
  vpns: FritzSmartVpn[];
  dectHandsets: FritzSmartDectHandset[];
  clients: FritzSmartClient[];
  readoutWarning: string | null;
  supportsUpdate: boolean;
  supportsReboot: boolean;
  supportsRescanWlan: boolean;
  energyModeOptions: string[];
  currentEnergyMode: string | null;
  dnsFilterOptions: string[];
  currentDnsFilter: string | null;
}

const FRITZ_SIGNAL_READINGS = [
  'box_fwVersion',
  'box_guestWlan',
  'box_wlan_Count',
  'box_dsl_downStream',
  'box_dect',
  'box_powerRate',
  'box_uptime',
  'box_ppp_connect',
];

const FRITZ_SIGNAL_SETS = [
  'guestWlan',
  'wlan2.4',
  'wlan5',
  'dect',
  'tam',
  'enableVPNshare',
];

function getReading(
  readings: Record<string, FhemReading>,
  keys: readonly string[]
): { key: string; reading: FhemReading } | null {
  for (const key of keys) {
    if (readings[key] !== undefined) {
      return { key, reading: readings[key] };
    }
  }
  const lowerMap = new Map<string, string>();
  for (const existing of Object.keys(readings)) {
    lowerMap.set(existing.toLowerCase(), existing);
  }
  for (const key of keys) {
    const match = lowerMap.get(key.toLowerCase());
    if (match && readings[match] !== undefined) {
      return { key: match, reading: readings[match] };
    }
  }
  return null;
}

function parseNum(raw?: string | null): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(',', '.');
  const match = cleaned.match(/-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const num = Number(match[0]);
  return Number.isFinite(num) ? num : null;
}

function parseBoolOnOff(raw?: string | null): boolean | null {
  if (!raw) return null;
  const lower = raw.trim().toLowerCase();
  if (['on', '1', 'true', 'yes', 'active', 'enabled'].includes(lower)) {
    return true;
  }
  if (['off', '0', 'false', 'no', 'inactive', 'disabled'].includes(lower)) {
    return false;
  }
  return null;
}

/**
 * Detects FHEM `FritzSmart` (72_FritzSmart.pm) and compatible `FRITZBOX` (72_FRITZBOX.pm)
 * router devices.
 */
export function isFritzSmartDevice(
  possibleSets: Record<string, ParsedSetCommand>,
  readings: Record<string, FhemReading>,
  attributes: Record<string, string>,
  fhemType = ''
): boolean {
  const normalizedType = fhemType.trim().toLowerCase();
  if (normalizedType === 'fritzsmart' || normalizedType === 'fritzbox') {
    return true;
  }

  const genericType = (attributes.genericDeviceType || '').trim().toLowerCase();
  if (genericType === 'router' || genericType === 'network') {
    let signals = 0;
    for (const key of FRITZ_SIGNAL_READINGS) {
      if (getReading(readings, [key])) signals += 1;
    }
    for (const cmd of FRITZ_SIGNAL_SETS) {
      if (possibleSets[cmd]) signals += 1;
    }
    if (signals >= 2) return true;
  }

  return false;
}

/**
 * Converts an AVM build version string (e.g. "259.08.51") into a concise
 * FRITZ!OS label (e.g. "FRITZ!OS 8.51").
 */
export function formatFritzOsVersion(fwVersion?: string | null): string | null {
  if (!fwVersion || !fwVersion.trim()) return null;
  const trimmed = fwVersion.trim();
  const buildMatch = trimmed.match(/^\d+\.(\d{2})\.(\d{2,}(?:-\d+)?)$/);
  if (buildMatch) {
    const major = Number.parseInt(buildMatch[1], 10);
    return `FRITZ!OS ${major}.${buildMatch[2]}`;
  }
  const shortMatch = trimmed.match(/^(\d{1,2})\.(\d{2,}(?:-\d+)?)$/);
  if (shortMatch) {
    const major = Number.parseInt(shortMatch[1], 10);
    return `FRITZ!OS ${major}.${shortMatch[2]}`;
  }
  return trimmed;
}

/**
 * Formats FritzSmart uptime readings such as "2471340 sec = 28T 14:29:00"
 * or "13338 sec = 0T 03:42:18" into a compact duration label ("28d 14h", "3h 42m").
 */
export function formatFritzUptime(raw?: string | null): string | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();

  const secMatch = trimmed.match(/^(\d+)\s*sec\b/i);
  let totalSeconds: number | null = null;
  if (secMatch) {
    totalSeconds = Number.parseInt(secMatch[1], 10);
  } else if (/^\d+$/.test(trimmed)) {
    totalSeconds = Number.parseInt(trimmed, 10);
  } else {
    const dtMatch = trimmed.match(/(\d+)\s*[Td]\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (dtMatch) {
      const days = Number.parseInt(dtMatch[1], 10);
      const hours = Number.parseInt(dtMatch[2], 10);
      const mins = Number.parseInt(dtMatch[3], 10);
      const secs = dtMatch[4] ? Number.parseInt(dtMatch[4], 10) : 0;
      totalSeconds = days * 86400 + hours * 3600 + mins * 60 + secs;
    }
  }

  if (totalSeconds === null || !Number.isFinite(totalSeconds) || totalSeconds < 0) {
    return trimmed;
  }

  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);

  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }
  if (hours > 0) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  if (mins > 0) {
    return `${mins}m`;
  }
  return '<1m';
}

/**
 * Parses DSL / WAN sync speed readings. FritzSmart reports Mbit/s with decimals
 * (e.g. "232.989"), while older FRITZBOX readings may report integer kbit/s
 * (e.g. "232989").
 */
export function parseFritzSyncMbps(raw?: string | null): number | null {
  if (!raw) return null;
  const num = parseNum(raw);
  if (num === null || num < 0) return null;
  // Pure integer >= 10,000 without decimal separator indicates kbit/s
  if (!raw.includes('.') && !raw.includes(',') && num >= 10000) {
    return num / 1000;
  }
  return num;
}

/**
 * Formats live WAN traffic rate reported in kbit/s into a readable label.
 */
export function formatFritzLiveRate(kbps: number | null): string | null {
  if (kbps === null || !Number.isFinite(kbps) || kbps < 0) return null;
  if (kbps >= 1000) {
    return `${(kbps / 1000).toFixed(1)} Mbit/s`;
  }
  if (kbps >= 10) {
    return `${Math.round(kbps)} kbit/s`;
  }
  return `${kbps.toFixed(1)} kbit/s`;
}

export function classifyWifiRssi(rssi: number): FritzSmartSignalQuality {
  if (rssi >= -55) return 'excellent';
  if (rssi >= -67) return 'good';
  if (rssi >= -76) return 'fair';
  return 'weak';
}

/**
 * Parses a FritzSmart `mac_XX_XX_XX_XX_XX_XX` client reading into structured
 * hostname, link type (WLAN / LAN), link speed, RSSI, and static-IP flags.
 */
export function parseFritzMacClient(
  readingKey: string,
  rawValue: string
): FritzSmartClient | null {
  const macMatch = readingKey.match(
    /^mac_([0-9a-f]{2}(?:_[0-9a-f]{2}){5})$/i
  );
  if (!macMatch) return null;
  const mac = macMatch[1].replace(/_/g, ':').toUpperCase();
  const val = rawValue.trim();
  if (!val) return null;

  const uidMatch = val.match(/\[([^\]]+)\]/);
  const uid = uidMatch ? uidMatch[1].trim() : null;

  const statIpMatch = val.match(/\bstatIP:(on|off|1|0)\b/i);
  const staticIp = statIpMatch
    ? statIpMatch[1].toLowerCase() === 'on' || statIpMatch[1] === '1'
    : null;

  const parenMatch = val.match(/\(([^)]+)\)/);
  const detail = parenMatch ? parenMatch[1].trim() : '';

  let connectionType: FritzSmartClient['connectionType'] = 'other';
  let lanPort: string | null = null;
  let speedLabel: string | null = null;
  let rssi: number | null = null;

  if (detail) {
    const wlanMatch = detail.match(/^WLAN\s*[:,\s]\s*(.+)$/i);
    const lanMatch = detail.match(/^(LAN(?::\d+)?)\s*[:,\s]\s*(.+)$/i);
    if (wlanMatch) {
      connectionType = 'wlan';
      const inner = wlanMatch[1];
      const rssiMatch = inner.match(/RSSI:\s*(-?\d+)/i);
      if (rssiMatch) {
        rssi = Number.parseInt(rssiMatch[1], 10);
      } else {
        const bareRssi = inner.match(/,\s*(-\d+)\s*$/);
        if (bareRssi) rssi = Number.parseInt(bareRssi[1], 10);
      }
      const speedPart = inner
        .replace(/,?\s*RSSI:\s*-?\d+/i, '')
        .replace(/,\s*-\d+\s*$/, '')
        .trim();
      if (speedPart) speedLabel = speedPart;
    } else if (lanMatch) {
      connectionType = 'lan';
      lanPort = lanMatch[1].toUpperCase();
      const speedPart = lanMatch[2].trim();
      if (speedPart) speedLabel = speedPart;
    } else if (/^LAN\b/i.test(detail)) {
      connectionType = 'lan';
      lanPort = detail.toUpperCase();
    } else if (/^WLAN\b/i.test(detail)) {
      connectionType = 'wlan';
    }
  }

  let name = val
    .replace(/\[[^\]]+\]/g, ' ')
    .replace(/\([^)]+\)/g, ' ')
    .replace(/\bstatIP:(?:on|off|1|0)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!name) name = mac;

  return {
    mac,
    name,
    uid,
    connectionType,
    lanPort,
    speedLabel,
    rssi,
    signalQuality: rssi !== null ? classifyWifiRssi(rssi) : null,
    staticIp,
  };
}

/**
 * Extracts structured FRITZ!Box router telemetry, wireless/DECT/TAM/VPN toggles,
 * DECT handsets, and connected network clients from an FHEM `FritzSmart` / `FRITZBOX` device.
 */
export function getFritzSmartMeta(device: FhemDevice): FritzSmartMeta {
  const r = device.readings;
  const sets = device.possibleSets;

  const oem = getReading(r, ['box_oem'])?.reading.value.trim() || null;
  const model = device.internalsModel || oem || 'FRITZ!Box';
  const fwVersion =
    getReading(r, ['box_fwVersion'])?.reading.value.trim() || null;
  const fritzOsLabel = formatFritzOsVersion(fwVersion);

  const fwUpdateRaw =
    getReading(r, ['box_fwUpdate'])?.reading.value.trim() || '';
  const fwUpdateLower = fwUpdateRaw.toLowerCase();
  const fwUpdateAvailable =
    Boolean(fwUpdateRaw) &&
    !['0', 'off', 'false', 'no', 'none', 'ok'].includes(fwUpdateLower);
  const fwUpdateLabel = fwUpdateAvailable
    ? fwUpdateLower === '1' || fwUpdateLower === 'on' || fwUpdateLower === 'yes'
      ? 'Update available'
      : `Update ${fwUpdateRaw}`
    : null;

  const host =
    device.internalsHost ||
    (device.internalsDef && !device.internalsDef.includes(' ')
      ? device.internalsDef
      : null);

  const wanAccessType =
    device.internalsWanType ||
    (getReading(r, ['box_dsl_downStream', 'box_dsl_upStream']) ? 'DSL' : null);

  const meshRole =
    getReading(r, ['box_meshRole'])?.reading.value.trim() || null;
  const isMeshed =
    parseBoolOnOff(getReading(r, ['box_meshed'])?.reading.value) === true;

  // WAN Connection Status
  const wanConnectRaw =
    getReading(r, ['box_ppp_connect', 'box_ip_connect', 'box_connect'])?.reading
      .value.trim() || '';
  const wanConnectLower = wanConnectRaw.toLowerCase();
  let wanConnected: boolean | null = null;
  if (
    ['connected', '5', 'online', 'up', 'ready'].includes(wanConnectLower)
  ) {
    wanConnected = true;
  } else if (
    ['disconnected', '0', 'offline', 'down', 'unconfigured'].includes(
      wanConnectLower
    )
  ) {
    wanConnected = false;
  }
  const wanStateLabel =
    wanConnected === true
      ? 'Connected'
      : wanConnected === false
        ? 'Disconnected'
        : wanConnectRaw || 'Unknown';

  const externalIpv4 =
    getReading(r, ['box_ppp_IPv4_Extern', 'box_ip_IPv4_Extern'])?.reading.value.trim() ||
    null;
  const externalIpv6 =
    getReading(r, ['box_IPv6_Extern'])?.reading.value.trim() || null;
  const ipv6Enabled =
    parseBoolOnOff(getReading(r, ['box_IPv6'])?.reading.value) === true ||
    Boolean(externalIpv6);
  const dnsOverTls =
    parseBoolOnOff(
      getReading(r, ['box_dns_over_tls', 'box_DNS_over_TLS'])?.reading.value
    ) === true;

  const wanUptimeLabel = formatFritzUptime(
    getReading(r, ['box_ppp_uptimeConnect', 'box_ip_uptimeConnect'])?.reading
      .value
  );
  const boxUptimeLabel = formatFritzUptime(
    getReading(r, ['box_uptime'])?.reading.value
  );

  const wanErrRaw =
    getReading(r, ['box_ppp_last_connect_err', 'box_ip_last_connect_err'])
      ?.reading.value.trim() || '';
  const wanLastError =
    wanErrRaw &&
    !['error_none', 'none', 'ok', '0', '-'].includes(wanErrRaw.toLowerCase())
      ? wanErrRaw
      : null;

  const dslDownMbps = parseFritzSyncMbps(
    getReading(r, ['box_dsl_downStream'])?.reading.value
  );
  const dslUpMbps = parseFritzSyncMbps(
    getReading(r, ['box_dsl_upStream'])?.reading.value
  );
  const rateDownKbps = parseNum(getReading(r, ['box_rateDown'])?.reading.value);
  const rateUpKbps = parseNum(getReading(r, ['box_rateUp'])?.reading.value);
  const powerRatePercent = parseNum(
    getReading(r, ['box_powerRate'])?.reading.value
  );
  const cpuTempC = parseNum(getReading(r, ['box_cpuTemp'])?.reading.value);

  // Connected network clients from mac_* readings
  const clients: FritzSmartClient[] = [];
  for (const [key, entry] of Object.entries(r)) {
    if (!key.toLowerCase().startsWith('mac_')) continue;
    const parsed = parseFritzMacClient(key, entry.value);
    if (parsed) clients.push(parsed);
  }
  const connRank: Record<FritzSmartClient['connectionType'], number> = {
    lan: 0,
    wlan: 1,
    other: 2,
  };
  clients.sort((a, b) => {
    const rankDiff = connRank[a.connectionType] - connRank[b.connectionType];
    if (rankDiff !== 0) return rankDiff;
    if (a.rssi !== null && b.rssi !== null && a.rssi !== b.rssi) {
      return b.rssi - a.rssi;
    }
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });

  const countedWlanClients = clients.filter(
    (c) => c.connectionType === 'wlan'
  ).length;
  const lanClientCount = clients.filter(
    (c) => c.connectionType === 'lan'
  ).length;
  const reportedWlanCount = parseNum(
    getReading(r, ['box_wlan_Count'])?.reading.value
  );
  const wlanClientCount =
    reportedWlanCount !== null ? Math.round(reportedWlanCount) : countedWlanClients;
  const guestWlanCount = Math.round(
    parseNum(getReading(r, ['box_guestWlanCount'])?.reading.value) ?? 0
  );
  const guestWlanRemainMin = Math.round(
    parseNum(getReading(r, ['box_guestWlanRemain'])?.reading.value) ?? 0
  );
  const totalClientCount =
    clients.length > 0 ? clients.length : wlanClientCount + guestWlanCount;

  // DECT handsets from dect<N> readings
  const dectIndices = new Set<string>();
  for (const key of Object.keys(r)) {
    const m = key.match(/^dect(\d+)$/i);
    if (m) dectIndices.add(m[1]);
  }
  const dectHandsets: FritzSmartDectHandset[] = Array.from(dectIndices)
    .sort((a, b) => Number(a) - Number(b))
    .map((idx) => {
      const prefix = `dect${idx}`;
      return {
        index: idx,
        name: r[prefix]?.value.trim() || `DECT ${idx}`,
        model: r[`${prefix}_model`]?.value.trim() || null,
        manufacturer: r[`${prefix}_manufacturer`]?.value.trim() || null,
        intern: r[`${prefix}_intern`]?.value.trim() || null,
        fwVersion: r[`${prefix}_fwVersion`]?.value.trim() || null,
        radio: r[`${prefix}_radio`]?.value.trim() || null,
        noRingTime: r[`${prefix}_NoRingTime`]?.value.trim() || null,
        noRingActive:
          parseBoolOnOff(r[`${prefix}_NoRingTimeFlags`]?.value) === true,
      };
    });

  // Answering machines (TAM) from tam<N> readings
  const tamIndices = new Set<string>();
  for (const key of Object.keys(r)) {
    const m = key.match(/^tam(\d+)(?:_state)?$/i);
    if (m) tamIndices.add(m[1]);
  }
  const tams: FritzSmartTam[] = Array.from(tamIndices)
    .sort((a, b) => Number(a) - Number(b))
    .map((idx) => {
      const prefix = `tam${idx}`;
      return {
        index: idx,
        name: r[prefix]?.value.trim() || `TAM ${idx}`,
        isOn: parseBoolOnOff(r[`${prefix}_state`]?.value) === true,
        newMessages: Math.max(
          0,
          Math.round(parseNum(r[`${prefix}_newMsg`]?.value) ?? 0)
        ),
        oldMessages: Math.max(
          0,
          Math.round(parseNum(r[`${prefix}_oldMsg`]?.value) ?? 0)
        ),
        controllable: Boolean(sets.tam),
      };
    });
  const totalNewMessages = tams.reduce((sum, t) => sum + t.newMessages, 0);

  // VPN Tunnels from vpn<N>_* readings
  const vpnIndices = new Set<string>();
  for (const key of Object.keys(r)) {
    const m = key.match(/^vpn(\d+)_/i);
    if (m) vpnIndices.add(m[1]);
  }
  const vpns: FritzSmartVpn[] = Array.from(vpnIndices)
    .sort((a, b) => Number(a) - Number(b))
    .map((idx) => {
      const prefix = `vpn${idx}`;
      const stateVal = r[`${prefix}_state`]?.value.trim() || 'unknown';
      const activated =
        parseBoolOnOff(r[`${prefix}_activated`]?.value) ??
        ['ready', 'connected', 'active', 'on'].includes(stateVal.toLowerCase());
      return {
        index: idx,
        name: r[`${prefix}_name`]?.value.trim() || `VPN ${idx}`,
        uid: r[`${prefix}_UID`]?.value.trim() || null,
        accessType: r[`${prefix}_access_type`]?.value.trim() || null,
        activated,
        state: stateVal,
        remoteIp: r[`${prefix}_remote_ip`]?.value.trim() || null,
        controllable: Boolean(sets.enableVPNshare),
      };
    });

  // Wireless & Service Toggles
  const band24Useable =
    parseBoolOnOff(
      getReading(r, ['box_wlanBand_2.4GHz_useable'])?.reading.value
    ) !== false;
  const band5Useable =
    parseBoolOnOff(
      getReading(r, ['box_wlanBand_5GHz_useable'])?.reading.value
    ) !== false;
  const band6Useable =
    parseBoolOnOff(
      getReading(r, ['box_wlanBand_6GHz_useable'])?.reading.value
    ) !== false;

  const band24State = parseBoolOnOff(
    getReading(r, ['box_wlanBand_2.4GHz_active', 'box_wlan_2.4GHz'])?.reading
      .value
  );
  const band5State = parseBoolOnOff(
    getReading(r, ['box_wlanBand_5GHz_active', 'box_wlan_5GHz'])?.reading.value
  );
  const band6State = parseBoolOnOff(
    getReading(r, ['box_wlanBand_6GHz_active', 'box_wlan_6GHz'])?.reading.value
  );

  const stateText = r.state?.value || device.internalsState || '';
  const stateWlanMatch = stateText.match(/\bWLAN:\s*(on|off)\b/i);
  const stateGuestMatch = stateText.match(/\bgWLAN:\s*(on|off)\b/i);

  const explicitWlan = parseBoolOnOff(
    getReading(r, ['box_wlan_Active', 'box_wlan_2.4GHz'])?.reading.value
  );
  const anyBandPresent =
    band24State !== null || band5State !== null || band6State !== null;
  const anyBandOn =
    band24State === true || band5State === true || band6State === true;

  const isWlanOn =
    explicitWlan !== null
      ? explicitWlan
      : anyBandPresent
        ? anyBandOn
        : stateWlanMatch
          ? stateWlanMatch[1].toLowerCase() === 'on'
          : wlanClientCount > 0;

  const explicitGuest = parseBoolOnOff(
    getReading(r, ['box_guestWlan'])?.reading.value
  );
  const isGuestWlanOn =
    explicitGuest !== null
      ? explicitGuest
      : stateGuestMatch
        ? stateGuestMatch[1].toLowerCase() === 'on'
        : false;

  const dectState = parseBoolOnOff(getReading(r, ['box_dect'])?.reading.value);
  const macFilterState = parseBoolOnOff(
    getReading(r, ['box_macFilter_active'])?.reading.value
  );

  const toggles: FritzSmartToggle[] = [];

  if (sets.wlan || anyBandPresent || explicitWlan !== null || stateWlanMatch) {
    toggles.push({
      key: 'wlan',
      label: 'WLAN',
      command: 'wlan',
      isOn: isWlanOn,
      controllable: Boolean(sets.wlan),
      badge: isWlanOn && wlanClientCount > 0 ? String(wlanClientCount) : undefined,
      tone: 'good',
    });
  }

  if (sets.guestWlan || explicitGuest !== null || stateGuestMatch) {
    const guestBadge =
      isGuestWlanOn && guestWlanRemainMin > 0
        ? `${guestWlanRemainMin}m`
        : isGuestWlanOn && guestWlanCount > 0
          ? String(guestWlanCount)
          : undefined;
    toggles.push({
      key: 'guestWlan',
      label: 'Guest WLAN',
      command: 'guestWlan',
      isOn: isGuestWlanOn,
      controllable: Boolean(sets.guestWlan),
      badge: guestBadge,
      tone: 'accent',
    });
  }

  if (band24State !== null && band24Useable) {
    toggles.push({
      key: 'wlan2.4',
      label: '2.4 GHz',
      command: 'wlan2.4',
      isOn: band24State,
      controllable: Boolean(sets['wlan2.4']),
      tone: 'good',
    });
  }

  if (band5State !== null && band5Useable) {
    toggles.push({
      key: 'wlan5',
      label: '5 GHz',
      command: 'wlan5',
      isOn: band5State,
      controllable: Boolean(sets.wlan5),
      tone: 'good',
    });
  }

  if (band6State !== null && band6Useable) {
    toggles.push({
      key: 'wlan6',
      label: '6 GHz',
      command: 'wlan6',
      isOn: band6State,
      controllable: Boolean(sets.wlan6),
      tone: 'good',
    });
  }

  if (dectState !== null || sets.dect) {
    toggles.push({
      key: 'dect',
      label: 'DECT',
      command: 'dect',
      isOn: dectState === true,
      controllable: Boolean(sets.dect),
      badge:
        dectState === true && dectHandsets.length > 0
          ? String(dectHandsets.length)
          : undefined,
      tone: 'accent',
    });
  }

  if (macFilterState !== null || sets.macFilter) {
    toggles.push({
      key: 'macFilter',
      label: 'MAC Filter',
      command: 'macFilter',
      isOn: macFilterState === true,
      controllable: Boolean(sets.macFilter),
      tone: 'warn',
    });
  }

  // Only surface readout errors if the error is newer than or equal to the last successful readout
  const lastReadout = getReading(r, ['retStat_lastReadout']);
  const lastReadoutErr = getReading(r, ['retStat_lastReadoutError']);
  let readoutWarning: string | null = null;
  if (lastReadoutErr && lastReadoutErr.reading.value.trim()) {
    const errVal = lastReadoutErr.reading.value.trim();
    const isBenign = ['none', 'ok', 'no warnings', '-'].includes(
      errVal.toLowerCase()
    );
    const errTime = lastReadoutErr.reading.time || '';
    const okTime = lastReadout?.reading.time || '';
    if (!isBenign && (!okTime || (errTime && errTime >= okTime))) {
      readoutWarning = errVal;
    }
  }

  const energyModeOptions =
    sets.energyMode?.type === 'enum' ? sets.energyMode.options ?? [] : [];
  const currentEnergyMode =
    getReading(r, ['box_energyMode'])?.reading.value.trim() || null;

  const dnsFilterOptions =
    sets.dnsFilter?.type === 'enum' ? sets.dnsFilter.options ?? [] : [];
  const currentDnsFilter =
    getReading(r, ['box_dnsFilter', 'box_globalFilter'])?.reading.value.trim() ||
    null;

  return {
    model,
    oem,
    fwVersion,
    fritzOsLabel,
    fwUpdateAvailable,
    fwUpdateLabel,
    host,
    wanAccessType,
    meshRole,
    isMeshed,
    wanConnected,
    wanStateLabel,
    externalIpv4,
    externalIpv6,
    wanUptimeLabel,
    wanLastError,
    boxUptimeLabel,
    dslDownMbps,
    dslUpMbps,
    rateDownKbps,
    rateUpKbps,
    powerRatePercent,
    cpuTempC,
    dnsOverTls,
    ipv6Enabled,
    isWlanOn,
    isGuestWlanOn,
    wlanClientCount,
    guestWlanCount,
    guestWlanRemainMin,
    lanClientCount,
    totalClientCount,
    toggles,
    tams,
    totalNewMessages,
    vpns,
    dectHandsets,
    clients,
    readoutWarning,
    supportsUpdate: Boolean(sets.update),
    supportsReboot: Boolean(sets.reboot),
    supportsRescanWlan: Boolean(sets.rescanWLANneighbors),
    energyModeOptions,
    currentEnergyMode,
    dnsFilterOptions,
    currentDnsFilter,
  };
}
