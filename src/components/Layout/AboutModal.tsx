import { useEffect } from 'react';
import { Activity, BookOpen, ExternalLink, Globe, Mail, X } from 'lucide-react';
import {
  formatDisplayUrl,
  formatVersionBadge,
  isSafeHttpUrl,
} from '../../config/runtimeConfig';
import { buildSharedConfigTopic } from '../../lib/mqtt/topics';
import { useAuthStore } from '../../store/useAuthStore';
import { useDeviceStore } from '../../store/useDeviceStore';
import { useSettingsStore } from '../../store/useSettingsStore';

interface AboutModalProps {
  open: boolean;
  onClose: () => void;
  onOpenManual?: () => void;
}

export function AboutModal({ open, onClose, onOpenManual }: AboutModalProps) {
  const session = useAuthStore((s) => s.session);
  const appVersion = useSettingsStore((s) => s.appVersion);
  const appMaintainer = useSettingsStore((s) => s.appMaintainer);
  const appContact = useSettingsStore((s) => s.appContact);
  const appUrl = useSettingsStore((s) => s.appUrl);
  const appSource = useSettingsStore((s) => s.appSource);
  const mqttTopicPrefix = useSettingsStore((s) => s.mqttTopicPrefix);
  const dataSourceMode = useDeviceStore((s) => s.dataSourceMode);
  const mqttStatus = useDeviceStore((s) => s.mqttStatus);
  const deviceIds = useDeviceStore((s) => s.deviceIds);
  const visibleDeviceIds = useDeviceStore((s) => s.visibleDeviceIds);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const versionLabel = formatVersionBadge(appVersion);
  const hasProjectInfo = Boolean(
    appMaintainer || appContact || appUrl || appSource
  );
  const hasEmailContact =
    Boolean(appContact) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(appContact);
  const validProjectUrl = isSafeHttpUrl(appUrl);
  const validSourceUrl = isSafeHttpUrl(appSource);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="about-modal-title"
      onClick={onClose}
    >
      <div
        className="modal-card about-modal-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="brand-mark">
            <div className="brand-logo" aria-hidden="true">
              <Activity size={19} />
            </div>
            <div>
              <h2
                id="about-modal-title"
                style={{
                  margin: 0,
                  fontSize: 17,
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <span>HomePulse</span>
                <span
                  className="pill pill-accent mono"
                  style={{ padding: '2px 8px', fontSize: 11 }}
                >
                  {versionLabel}
                </span>
              </h2>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                Smart Home Web Frontend for FHEM
              </div>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-icon"
            onClick={onClose}
            aria-label="Close about dialog"
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <p className="about-summary">
            HomePulse is a real-time smart home frontend for <strong>FHEM</strong> combining{' '}
            <code className="mono">FHEMWEB</code> (<code className="mono">jsonlist2</code>)
            device discovery with bidirectional{' '}
            <strong>MQTT over WebSockets</strong> via Eclipse Mosquitto, granular per-device
            rendering, native tablet kiosk mode, and cross-session retained configuration sync.
          </p>

          {onOpenManual && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  onClose();
                  onOpenManual();
                }}
              >
                <BookOpen size={14} />
                Open Operations Manual
              </button>
            </div>
          )}

          {hasProjectInfo && (
            <section>
              <h3
                style={{
                  margin: '0 0 8px',
                  fontSize: 13,
                  color: 'var(--text-secondary)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                }}
              >
                Project &amp; Maintainer
              </h3>
              <table className="kv-table">
                <tbody>
                  {appMaintainer && (
                    <tr>
                      <th>Maintainer</th>
                      <td>{appMaintainer}</td>
                    </tr>
                  )}
                  {appContact && (
                    <tr>
                      <th>Contact</th>
                      <td>
                        {hasEmailContact ? (
                          <a
                            className="about-link mono"
                            href={`mailto:${appContact}`}
                          >
                            <Mail size={13} aria-hidden="true" />
                            <span>{appContact}</span>
                          </a>
                        ) : (
                          <span className="mono">{appContact}</span>
                        )}
                      </td>
                    </tr>
                  )}
                  {appUrl && (
                    <tr>
                      <th>Project Website</th>
                      <td>
                        {validProjectUrl ? (
                          <a
                            className="about-link"
                            href={appUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <Globe size={13} aria-hidden="true" />
                            <span>{formatDisplayUrl(appUrl)}</span>
                            <ExternalLink size={12} aria-hidden="true" />
                          </a>
                        ) : (
                          <span>{appUrl}</span>
                        )}
                      </td>
                    </tr>
                  )}
                  {appSource && (
                    <tr>
                      <th>GitHub</th>
                      <td>
                        {validSourceUrl ? (
                          <a
                            className="about-link"
                            href={appSource}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <span>{formatDisplayUrl(appSource)}</span>
                            <ExternalLink size={12} aria-hidden="true" />
                          </a>
                        ) : (
                          <span>{appSource}</span>
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </section>
          )}

          <section>
            <h3
              style={{
                margin: '0 0 8px',
                fontSize: 13,
                color: 'var(--text-secondary)',
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
              }}
            >
              Application Details
            </h3>
            <table className="kv-table">
              <tbody>
                <tr>
                  <th>Version</th>
                  <td className="mono">{versionLabel}</td>
                </tr>
                <tr>
                  <th>Frontend Stack</th>
                  <td>React · TypeScript · Zustand · mqtt.js</td>
                </tr>
                <tr>
                  <th>Discovery</th>
                  <td className="mono">FHEMWEB (?cmd=jsonlist2&amp;XHR=1)</td>
                </tr>
                <tr>
                  <th>Realtime &amp; Control</th>
                  <td>Eclipse Mosquitto (MQTT over WebSockets)</td>
                </tr>
                <tr>
                  <th>Shared Config Topic</th>
                  <td className="mono">
                    {buildSharedConfigTopic(mqttTopicPrefix)}
                  </td>
                </tr>
                <tr>
                  <th>Container Runtime</th>
                  <td>Unprivileged NGINX (read-only OCI rootfs)</td>
                </tr>
                <tr>
                  <th>Active Session</th>
                  <td>
                    {session ? (
                      <>
                        <span
                          className={`pill ${dataSourceMode === 'demo' ? 'pill-accent' : 'pill-good'}`}
                          style={{ padding: '2px 8px', fontSize: 11, marginRight: 6 }}
                        >
                          {dataSourceMode === 'demo' ? 'Demo Simulation' : 'Live FHEM'}
                        </span>
                        <span
                          className={`pill ${mqttStatus === 'connected' ? 'pill-good' : 'pill-warn'}`}
                          style={{ padding: '2px 8px', fontSize: 11 }}
                        >
                          MQTT: {mqttStatus}
                        </span>
                      </>
                    ) : (
                      <span
                        className="pill"
                        style={{ padding: '2px 8px', fontSize: 11 }}
                      >
                        Not signed in
                      </span>
                    )}
                  </td>
                </tr>
                {session && (
                  <tr>
                    <th>Discovered Devices</th>
                    <td className="tabular">
                      {visibleDeviceIds.length} visible ({deviceIds.length} total)
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </section>
        </div>
      </div>
    </div>
  );
}
