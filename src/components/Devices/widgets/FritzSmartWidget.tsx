import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Globe,
  Lock,
  Phone,
  Power,
  Radio,
  RefreshCw,
  Router,
  Search,
  Shield,
  ShieldCheck,
  Users,
  Voicemail,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import {
  formatFritzLiveRate,
  getFritzSmartMeta,
  type FritzSmartClient,
  type FritzSmartToggle,
} from '../../../lib/fhem/fritzSmart';
import type { FhemDevice } from '../../../types/fhem';

interface FritzSmartWidgetProps {
  device: FhemDevice;
  readOnlyConfig?: boolean;
  onCommand: (device: string, command: string, value: string) => void;
}

type FritzDetailTab = 'clients' | 'telephony' | 'vpn' | 'tools' | null;
type ClientFilter = 'all' | 'wlan' | 'lan';

function ToggleIcon({ toggleKey }: { toggleKey: string }) {
  switch (toggleKey) {
    case 'wlan':
    case 'wlan2.4':
    case 'wlan5':
    case 'wlan6':
      return <Wifi size={13} />;
    case 'guestWlan':
      return <Users size={13} />;
    case 'dect':
      return <Phone size={13} />;
    case 'macFilter':
      return <Shield size={13} />;
    default:
      return <Radio size={13} />;
  }
}

function getToggleToneClass(toggle: FritzSmartToggle): string {
  if (!toggle.isOn) return '';
  if (toggle.tone === 'warn') return 'tone-warn';
  if (toggle.tone === 'accent') return 'tone-accent';
  return 'tone-good';
}

function clientConnLabel(client: FritzSmartClient): string {
  if (client.connectionType === 'wlan') return 'WLAN';
  if (client.connectionType === 'lan') return client.lanPort || 'LAN';
  return 'Local';
}

export function FritzSmartWidget({
  device,
  readOnlyConfig = false,
  onCommand,
}: FritzSmartWidgetProps) {
  const meta = useMemo(() => getFritzSmartMeta(device), [device]);

  const [activeTab, setActiveTab] = useState<FritzDetailTab>(null);
  const [clientFilter, setClientFilter] = useState<ClientFilter>('all');
  const [clientQuery, setClientQuery] = useState('');
  const [confirmReboot, setConfirmReboot] = useState(false);

  const liveDownLabel = formatFritzLiveRate(meta.rateDownKbps);
  const liveUpLabel = formatFritzLiveRate(meta.rateUpKbps);

  const filteredClients = useMemo(() => {
    const q = clientQuery.trim().toLowerCase();
    return meta.clients.filter((client) => {
      if (clientFilter === 'wlan' && client.connectionType !== 'wlan') {
        return false;
      }
      if (clientFilter === 'lan' && client.connectionType !== 'lan') {
        return false;
      }
      if (!q) return true;
      return (
        client.name.toLowerCase().includes(q) ||
        client.mac.toLowerCase().includes(q) ||
        (client.lanPort || '').toLowerCase().includes(q) ||
        (client.speedLabel || '').toLowerCase().includes(q)
      );
    });
  }, [meta.clients, clientFilter, clientQuery]);

  const toggleTab = (tab: Exclude<FritzDetailTab, null>) => {
    setActiveTab((prev) => (prev === tab ? null : tab));
  };

  const handleToggle = (toggle: FritzSmartToggle) => {
    if (!toggle.controllable) return;
    onCommand(device.name, toggle.command, toggle.isOn ? 'off' : 'on');
  };

  const hasTelemetryTiles =
    meta.dslDownMbps !== null ||
    meta.rateDownKbps !== null ||
    meta.dslUpMbps !== null ||
    meta.rateUpKbps !== null ||
    meta.externalIpv4 !== null ||
    meta.externalIpv6 !== null ||
    meta.powerRatePercent !== null ||
    meta.boxUptimeLabel !== null ||
    meta.cpuTempC !== null;

  const hasToolsTab =
    !readOnlyConfig &&
    (meta.supportsRescanWlan ||
      meta.energyModeOptions.length > 0 ||
      meta.dnsFilterOptions.length > 0);

  const showServicesRow = meta.tams.length > 0 || meta.vpns.length > 0;

  return (
    <div
      className="fritz-widget"
      data-wan-status={
        meta.wanConnected === true
          ? 'connected'
          : meta.wanConnected === false
            ? 'disconnected'
            : 'unknown'
      }
    >
      {/* Hero Header */}
      <div className="fritz-hero">
        <div
          className={`fritz-icon-badge ${
            meta.wanConnected === false
              ? 'tone-offline'
              : meta.wanConnected === true
                ? 'tone-online'
                : 'tone-idle'
          }`}
          aria-hidden="true"
        >
          <Router size={20} />
        </div>

        <div className="fritz-hero-body">
          <div className="fritz-hero-top">
            <span className="fritz-model" title={meta.model}>
              {meta.model}
            </span>
            <span
              className={`fritz-status-pill ${
                meta.wanConnected === true
                  ? 'is-online'
                  : meta.wanConnected === false
                    ? 'is-offline'
                    : ''
              }`}
            >
              <span className="fritz-status-dot" aria-hidden="true" />
              {meta.wanStateLabel}
              {meta.wanAccessType ? ` · ${meta.wanAccessType}` : ''}
            </span>
            {meta.fwUpdateAvailable && meta.fwUpdateLabel && (
              <span className="fritz-update-pill" title="FRITZ!OS firmware update available">
                <Download size={10} />
                {meta.fwUpdateLabel}
              </span>
            )}
          </div>

          <div className="fritz-hero-sub">
            {meta.fritzOsLabel && (
              <span title={meta.fwVersion || undefined}>{meta.fritzOsLabel}</span>
            )}
            {meta.meshRole && (
              <>
                <span className="fritz-sep">·</span>
                <span className="fritz-mesh-tag">
                  Mesh {meta.meshRole}
                </span>
              </>
            )}
            {meta.host && (
              <>
                <span className="fritz-sep">·</span>
                <span className="mono">{meta.host}</span>
              </>
            )}
          </div>
        </div>

        <div className="fritz-hero-actions">
          {meta.supportsUpdate && (
            <button
              type="button"
              className="btn btn-sm fritz-icon-action"
              onClick={() => onCommand(device.name, 'state', 'update')}
              title="Trigger immediate FritzSmart readout (set update)"
              aria-label={`Refresh ${device.alias}`}
            >
              <RefreshCw size={12} />
            </button>
          )}
          {!readOnlyConfig && meta.supportsReboot && !confirmReboot && (
            <button
              type="button"
              className="btn btn-sm fritz-icon-action"
              onClick={() => setConfirmReboot(true)}
              title="Reboot FRITZ!Box"
              aria-label={`Reboot ${device.alias}`}
            >
              <Power size={12} />
            </button>
          )}
        </div>
      </div>

      {/* Inline Reboot Confirmation Banner */}
      {confirmReboot && (
        <div className="fritz-confirm-bar" role="alert">
          <span className="fritz-confirm-text">
            <AlertTriangle size={13} />
            Reboot {meta.model}? Internet &amp; Wi-Fi will disconnect briefly.
          </span>
          <div className="fritz-confirm-actions">
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() => {
                onCommand(device.name, 'state', 'reboot');
                setConfirmReboot(false);
              }}
            >
              Confirm Reboot
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setConfirmReboot(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Active WAN or Readout Warning (suppressed when readout has recovered) */}
      {(meta.wanLastError || meta.readoutWarning) && (
        <div className="fritz-warning-bar" role="status">
          <AlertTriangle size={13} />
          <span>{meta.wanLastError || meta.readoutWarning}</span>
        </div>
      )}

      {/* WAN / DSL / System Telemetry Strip */}
      {hasTelemetryTiles && (
        <div className="fritz-metrics-grid">
          {(meta.dslDownMbps !== null || liveDownLabel !== null) && (
            <div className="fritz-metric-tile">
              <div className="fritz-metric-label">
                <ArrowDown size={11} color="var(--accent-sky)" />
                Downstream
              </div>
              <div className="fritz-metric-value tabular">
                {meta.dslDownMbps !== null
                  ? `${meta.dslDownMbps.toFixed(1)} Mbit/s`
                  : liveDownLabel}
              </div>
              {meta.dslDownMbps !== null && liveDownLabel && (
                <div className="fritz-metric-sub tabular">
                  Live: {liveDownLabel}
                </div>
              )}
            </div>
          )}

          {(meta.dslUpMbps !== null || liveUpLabel !== null) && (
            <div className="fritz-metric-tile">
              <div className="fritz-metric-label">
                <ArrowUp size={11} color="var(--accent-emerald)" />
                Upstream
              </div>
              <div className="fritz-metric-value tabular">
                {meta.dslUpMbps !== null
                  ? `${meta.dslUpMbps.toFixed(1)} Mbit/s`
                  : liveUpLabel}
              </div>
              {meta.dslUpMbps !== null && liveUpLabel && (
                <div className="fritz-metric-sub tabular">
                  Live: {liveUpLabel}
                </div>
              )}
            </div>
          )}

          {(meta.externalIpv4 || meta.externalIpv6 || meta.wanUptimeLabel) && (
            <div className="fritz-metric-tile">
              <div className="fritz-metric-label">
                <Globe size={11} color="var(--accent-sky)" />
                External IP
              </div>
              <div
                className="fritz-metric-value mono"
                title={meta.externalIpv4 || meta.externalIpv6 || undefined}
              >
                {meta.externalIpv4 || meta.externalIpv6 || '—'}
              </div>
              <div className="fritz-metric-sub tabular">
                {meta.wanUptimeLabel ? `WAN ${meta.wanUptimeLabel}` : meta.wanStateLabel}
                {meta.ipv6Enabled && <span className="fritz-mini-chip">IPv6</span>}
                {meta.dnsOverTls && <span className="fritz-mini-chip">DoT</span>}
              </div>
            </div>
          )}

          {(meta.powerRatePercent !== null ||
            meta.boxUptimeLabel ||
            meta.cpuTempC !== null) && (
            <div className="fritz-metric-tile">
              <div className="fritz-metric-label">
                <Activity size={11} color="var(--accent-amber)" />
                System
              </div>
              <div className="fritz-metric-value tabular">
                {meta.powerRatePercent !== null
                  ? `Load ${Math.round(meta.powerRatePercent)}%`
                  : meta.cpuTempC !== null
                    ? `${Math.round(meta.cpuTempC)} °C`
                    : meta.boxUptimeLabel}
                {meta.powerRatePercent !== null && meta.cpuTempC !== null
                  ? ` · ${Math.round(meta.cpuTempC)} °C`
                  : ''}
              </div>
              {meta.boxUptimeLabel &&
                (meta.powerRatePercent !== null || meta.cpuTempC !== null) && (
                  <div className="fritz-metric-sub tabular">
                    <Clock size={10} /> Up {meta.boxUptimeLabel}
                  </div>
                )}
            </div>
          )}
        </div>
      )}

      {/* Primary Wireless & Radio Controls */}
      {meta.toggles.length > 0 && (
        <div
          className="fritz-toggles"
          role="group"
          aria-label={`${device.alias} wireless and service controls`}
        >
          {meta.toggles.map((toggle) => {
            const nextState = toggle.isOn ? 'off' : 'on';
            return (
              <button
                key={toggle.key}
                type="button"
                className={`fritz-toggle-btn ${
                  toggle.isOn ? 'is-on' : ''
                } ${getToggleToneClass(toggle)}`}
                disabled={!toggle.controllable}
                aria-pressed={toggle.isOn}
                onClick={() => handleToggle(toggle)}
                title={
                  toggle.controllable
                    ? `Set ${toggle.command} ${nextState}`
                    : `${toggle.label}: ${toggle.isOn ? 'on' : 'off'}`
                }
              >
                <span className="fritz-toggle-icon" aria-hidden="true">
                  <ToggleIcon toggleKey={toggle.key} />
                </span>
                <span className="fritz-toggle-label">{toggle.label}</span>
                {toggle.badge && (
                  <span className="fritz-toggle-badge tabular">
                    {toggle.badge}
                  </span>
                )}
                <span className="fritz-toggle-state">
                  {toggle.isOn ? 'ON' : 'OFF'}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Quick TAM (Answering Machines) & VPN Tunnel Toggles */}
      {showServicesRow && (
        <div className="fritz-services-row">
          {meta.tams.map((tam) => {
            const nextState = tam.isOn ? 'off' : 'on';
            return (
              <button
                key={`tam-${tam.index}`}
                type="button"
                className={`fritz-service-chip ${tam.isOn ? 'is-on' : ''} ${
                  tam.newMessages > 0 ? 'has-unread' : ''
                }`}
                disabled={!tam.controllable}
                aria-pressed={tam.isOn}
                onClick={() =>
                  onCommand(device.name, 'tam', `${tam.index} ${nextState}`)
                }
                title={
                  tam.controllable
                    ? `Toggle ${tam.name} (set tam ${tam.index} ${nextState})`
                    : `${tam.name}: ${tam.isOn ? 'on' : 'off'}`
                }
              >
                <Voicemail size={12} />
                <span className="fritz-service-name">{tam.name}</span>
                {tam.newMessages > 0 && (
                  <span className="fritz-unread-badge tabular">
                    {tam.newMessages} new
                  </span>
                )}
                <span className="fritz-service-state">
                  {tam.isOn ? 'ON' : 'OFF'}
                </span>
              </button>
            );
          })}

          {meta.vpns.map((vpn) => {
            const nextState = vpn.activated ? 'off' : 'on';
            return (
              <button
                key={`vpn-${vpn.index}`}
                type="button"
                className={`fritz-service-chip is-vpn ${
                  vpn.activated ? 'is-on' : ''
                }`}
                disabled={!vpn.controllable}
                aria-pressed={vpn.activated}
                onClick={() =>
                  onCommand(
                    device.name,
                    'enableVPNshare',
                    `${vpn.index} ${nextState}`
                  )
                }
                title={
                  vpn.controllable
                    ? `Toggle ${vpn.name} (set enableVPNshare ${vpn.index} ${nextState})`
                    : `${vpn.name}: ${vpn.state}`
                }
              >
                <ShieldCheck size={12} />
                <span className="fritz-service-name">{vpn.name}</span>
                <span className="fritz-service-state">
                  {vpn.activated ? vpn.state : 'OFF'}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Collapsible Detail Drawer Tabs */}
      {(meta.clients.length > 0 ||
        meta.dectHandsets.length > 0 ||
        meta.tams.length > 0 ||
        meta.vpns.length > 0 ||
        hasToolsTab) && (
        <div className="fritz-tabs-wrap">
          <div className="fritz-tab-bar" role="tablist" aria-label="FRITZ!Box details">
            {meta.clients.length > 0 && (
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'clients'}
                className={`fritz-tab-btn ${activeTab === 'clients' ? 'is-active' : ''}`}
                onClick={() => toggleTab('clients')}
              >
                <Users size={12} />
                <span>
                  Clients ({meta.totalClientCount})
                </span>
                <span className="fritz-tab-meta tabular">
                  {meta.wlanClientCount}W · {meta.lanClientCount}L
                </span>
                {activeTab === 'clients' ? (
                  <ChevronUp size={12} />
                ) : (
                  <ChevronDown size={12} />
                )}
              </button>
            )}

            {(meta.dectHandsets.length > 0 || meta.tams.length > 0) && (
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'telephony'}
                className={`fritz-tab-btn ${
                  activeTab === 'telephony' ? 'is-active' : ''
                }`}
                onClick={() => toggleTab('telephony')}
              >
                <Phone size={12} />
                <span>
                  Phone ({meta.dectHandsets.length + meta.tams.length})
                </span>
                {meta.totalNewMessages > 0 && (
                  <span className="fritz-unread-badge tabular">
                    {meta.totalNewMessages}
                  </span>
                )}
                {activeTab === 'telephony' ? (
                  <ChevronUp size={12} />
                ) : (
                  <ChevronDown size={12} />
                )}
              </button>
            )}

            {meta.vpns.length > 0 && (
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'vpn'}
                className={`fritz-tab-btn ${activeTab === 'vpn' ? 'is-active' : ''}`}
                onClick={() => toggleTab('vpn')}
              >
                <Lock size={12} />
                <span>VPN ({meta.vpns.length})</span>
                {activeTab === 'vpn' ? (
                  <ChevronUp size={12} />
                ) : (
                  <ChevronDown size={12} />
                )}
              </button>
            )}

            {hasToolsTab && (
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'tools'}
                className={`fritz-tab-btn ${activeTab === 'tools' ? 'is-active' : ''}`}
                onClick={() => toggleTab('tools')}
              >
                <Zap size={12} />
                <span>Tools</span>
                {activeTab === 'tools' ? (
                  <ChevronUp size={12} />
                ) : (
                  <ChevronDown size={12} />
                )}
              </button>
            )}
          </div>

          {/* Clients Drawer */}
          {activeTab === 'clients' && (
            <div className="fritz-drawer" role="tabpanel">
              <div className="fritz-clients-toolbar">
                <div className="fritz-filter-pills">
                  {(['all', 'wlan', 'lan'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      className={`fritz-filter-pill ${
                        clientFilter === mode ? 'is-active' : ''
                      }`}
                      onClick={() => setClientFilter(mode)}
                    >
                      {mode === 'all'
                        ? `All (${meta.clients.length})`
                        : mode === 'wlan'
                          ? `WLAN (${
                              meta.clients.filter(
                                (c) => c.connectionType === 'wlan'
                              ).length
                            })`
                          : `LAN (${meta.lanClientCount})`}
                    </button>
                  ))}
                </div>
                <div className="fritz-client-search">
                  <Search size={12} />
                  <input
                    type="search"
                    value={clientQuery}
                    onChange={(e) => setClientQuery(e.target.value)}
                    placeholder="Filter host or MAC…"
                    aria-label={`Filter ${device.alias} network clients`}
                  />
                </div>
              </div>

              {filteredClients.length === 0 ? (
                <div className="fritz-empty-note">
                  No matching clients found.
                </div>
              ) : (
                <div className="fritz-client-list">
                  {filteredClients.map((client) => (
                    <div
                      key={client.mac}
                      className="fritz-client-row"
                      title={`MAC: ${client.mac}${
                        client.uid ? ` · ${client.uid}` : ''
                      }`}
                    >
                      <div className="fritz-client-main">
                        <span
                          className={`fritz-conn-pill is-${client.connectionType}`}
                        >
                          {client.connectionType === 'wlan' ? (
                            <Wifi size={10} />
                          ) : client.connectionType === 'lan' ? (
                            <Activity size={10} />
                          ) : (
                            <WifiOff size={10} />
                          )}
                          {clientConnLabel(client)}
                        </span>
                        <span className="fritz-client-name">{client.name}</span>
                      </div>
                      <div className="fritz-client-meta tabular">
                        {client.speedLabel && (
                          <span className="fritz-client-speed">
                            {client.speedLabel}
                          </span>
                        )}
                        {client.rssi !== null && client.signalQuality && (
                          <span
                            className={`fritz-rssi-pill q-${client.signalQuality}`}
                            title={`Wi-Fi signal strength (${client.signalQuality})`}
                          >
                            {client.rssi} dBm
                          </span>
                        )}
                        {client.staticIp && (
                          <span className="fritz-static-chip" title="Static DHCP IP">
                            Static
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* DECT & Telephony Drawer */}
          {activeTab === 'telephony' && (
            <div className="fritz-drawer" role="tabpanel">
              {meta.dectHandsets.length > 0 && (
                <div className="fritz-sublist">
                  <div className="fritz-sublist-title">DECT Handsets</div>
                  {meta.dectHandsets.map((handset) => (
                    <div key={handset.index} className="fritz-detail-row">
                      <div className="fritz-detail-main">
                        <Phone size={13} color="var(--accent-sky)" />
                        <div>
                          <div className="fritz-detail-title">
                            {handset.name}
                            {handset.model && (
                              <span className="fritz-detail-muted">
                                {' '}
                                · {handset.model}
                              </span>
                            )}
                          </div>
                          <div className="fritz-detail-sub tabular">
                            {handset.intern && <span>**{handset.intern}</span>}
                            {handset.fwVersion && (
                              <span>FW {handset.fwVersion}</span>
                            )}
                            {handset.radio && (
                              <span>Radio: {handset.radio}</span>
                            )}
                            {handset.noRingTime && (
                              <span>
                                Quiet: {handset.noRingTime} (
                                {handset.noRingActive ? 'on' : 'off'})
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {meta.tams.length > 0 && (
                <div className="fritz-sublist">
                  <div className="fritz-sublist-title">Answering Machines</div>
                  {meta.tams.map((tam) => (
                    <div key={tam.index} className="fritz-detail-row">
                      <div className="fritz-detail-main">
                        <Voicemail size={13} color="var(--accent-emerald)" />
                        <div>
                          <div className="fritz-detail-title">
                            {tam.name}{' '}
                            <span className="mono fritz-detail-muted">
                              (tam{tam.index})
                            </span>
                          </div>
                          <div className="fritz-detail-sub tabular">
                            <span>{tam.newMessages} new</span>
                            <span>{tam.oldMessages} saved</span>
                          </div>
                        </div>
                      </div>
                      {tam.controllable && (
                        <button
                          type="button"
                          className={`btn btn-sm ${tam.isOn ? 'btn-primary' : ''}`}
                          onClick={() =>
                            onCommand(
                              device.name,
                              'tam',
                              `${tam.index} ${tam.isOn ? 'off' : 'on'}`
                            )
                          }
                        >
                          {tam.isOn ? 'Turn Off' : 'Turn On'}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* VPN Drawer */}
          {activeTab === 'vpn' && (
            <div className="fritz-drawer" role="tabpanel">
              <div className="fritz-sublist">
                {meta.vpns.map((vpn) => (
                  <div key={vpn.index} className="fritz-detail-row">
                    <div className="fritz-detail-main">
                      <ShieldCheck
                        size={14}
                        color={
                          vpn.activated
                            ? 'var(--accent-emerald)'
                            : 'var(--text-muted)'
                        }
                      />
                      <div>
                        <div className="fritz-detail-title">
                          {vpn.name}
                          <span
                            className={`fritz-mini-chip ${
                              vpn.activated ? 'is-good' : ''
                            }`}
                          >
                            {vpn.state}
                          </span>
                        </div>
                        <div className="fritz-detail-sub tabular">
                          {vpn.accessType && <span>{vpn.accessType}</span>}
                          {vpn.remoteIp && (
                            <span className="mono">{vpn.remoteIp}</span>
                          )}
                          {vpn.uid && <span className="mono">{vpn.uid}</span>}
                        </div>
                      </div>
                    </div>
                    {vpn.controllable && (
                      <button
                        type="button"
                        className={`btn btn-sm ${
                          vpn.activated ? 'btn-primary' : ''
                        }`}
                        onClick={() =>
                          onCommand(
                            device.name,
                            'enableVPNshare',
                            `${vpn.index} ${vpn.activated ? 'off' : 'on'}`
                          )
                        }
                      >
                        {vpn.activated ? 'Disable' : 'Enable'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Tools Drawer (Admin only) */}
          {activeTab === 'tools' && hasToolsTab && (
            <div className="fritz-drawer" role="tabpanel">
              <div className="fritz-tools-grid">
                {meta.supportsRescanWlan && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() =>
                      onCommand(device.name, 'state', 'rescanWLANneighbors')
                    }
                  >
                    <Wifi size={12} />
                    Rescan WLAN Neighbors
                  </button>
                )}

                {meta.energyModeOptions.length > 0 && (
                  <div className="fritz-tool-group">
                    <span className="fritz-tool-label">Energy Mode</span>
                    <div className="fritz-filter-pills">
                      {meta.energyModeOptions.map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          className={`fritz-filter-pill ${
                            meta.currentEnergyMode?.toLowerCase() ===
                            opt.toLowerCase()
                              ? 'is-active'
                              : ''
                          }`}
                          onClick={() =>
                            onCommand(device.name, 'energyMode', opt)
                          }
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {meta.dnsFilterOptions.length > 0 && (
                  <div className="fritz-tool-group">
                    <span className="fritz-tool-label">DNS Filter</span>
                    <div className="fritz-filter-pills">
                      {meta.dnsFilterOptions
                        .filter((opt) =>
                          ['on', 'off', 'updnow'].includes(opt.toLowerCase())
                        )
                        .map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            className={`fritz-filter-pill ${
                              meta.currentDnsFilter?.toLowerCase() ===
                              opt.toLowerCase()
                                ? 'is-active'
                                : ''
                            }`}
                            onClick={() =>
                              onCommand(device.name, 'dnsFilter', opt)
                            }
                          >
                            {opt}
                          </button>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
