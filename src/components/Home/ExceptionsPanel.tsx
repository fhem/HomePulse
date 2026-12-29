import {
  AlertTriangle,
  BatteryLow,
  BellOff,
  CheckCircle2,
  DoorOpen,
  Flame,
  ShieldAlert,
  WifiOff,
} from 'lucide-react';
import type { HomeException } from '../../types/fhem';

interface ExceptionsPanelProps {
  exceptions: HomeException[];
  onSelectDevice?: (deviceName: string) => void;
  onSelectRoom?: (room: string) => void;
  onIgnoreClimateDevice?: (deviceName: string) => void;
  /** Optional set of lowercased room names the current user is allowed to open */
  navigableRooms?: ReadonlySet<string>;
}

function ExceptionIcon({ kind }: { kind: HomeException['kind'] }) {
  switch (kind) {
    case 'alarm':
      return <ShieldAlert size={16} color="var(--accent-rose)" />;
    case 'offline':
      return <WifiOff size={16} color="var(--accent-rose)" />;
    case 'battery':
      return <BatteryLow size={16} color="var(--accent-amber)" />;
    case 'open_contact':
      return <DoorOpen size={16} color="var(--accent-amber)" />;
    case 'climate':
      return <Flame size={16} color="var(--accent-sky)" />;
  }
}

export function ExceptionsPanel({
  exceptions,
  onSelectDevice,
  onSelectRoom,
  onIgnoreClimateDevice,
  navigableRooms,
}: ExceptionsPanelProps) {
  const criticalCount = exceptions.filter((e) => e.severity === 'critical').length;
  const warningCount = exceptions.filter((e) => e.severity === 'warning').length;

  return (
    <section className="panel" aria-label="Home Exceptions">
      <div className="panel-header">
        <h2 className="panel-title">
          {exceptions.length > 0 ? (
            <AlertTriangle size={17} color={criticalCount > 0 ? 'var(--accent-rose)' : 'var(--accent-amber)'} />
          ) : (
            <CheckCircle2 size={17} color="var(--accent-emerald)" />
          )}
          Exceptions &amp; Attention
        </h2>

        <div style={{ display: 'flex', gap: 6 }}>
          {criticalCount > 0 && (
            <span className="pill pill-critical tabular">
              {criticalCount} critical
            </span>
          )}
          {warningCount > 0 && (
            <span className="pill pill-warn tabular">
              {warningCount} warning
            </span>
          )}
          {exceptions.length === 0 && (
            <span className="pill pill-good">All clear</span>
          )}
        </div>
      </div>

      {exceptions.length === 0 ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '12px 14px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--accent-emerald-soft)',
            color: 'var(--accent-emerald)',
            fontSize: 13.5,
          }}
        >
          <CheckCircle2 size={18} />
          <span>
            No alarms, offline devices, low batteries, or open contacts detected.
          </span>
        </div>
      ) : (
        <div className="exception-list">
          {exceptions.map((ex) => {
            const canInspect = Boolean(onSelectDevice);
            const firstRoom = ex.rooms[0];
            const canOpenRoom =
              Boolean(firstRoom && onSelectRoom) &&
              (!navigableRooms ||
                navigableRooms.has(firstRoom.trim().toLowerCase()));

            return (
              <div
                key={ex.id}
                className={`exception-item sev-${ex.severity} ${
                  canInspect ? '' : 'is-static'
                }`}
                role={canInspect ? 'button' : undefined}
                tabIndex={canInspect ? 0 : undefined}
                onClick={
                  canInspect
                    ? () => onSelectDevice?.(ex.deviceName)
                    : undefined
                }
                onKeyDown={
                  canInspect
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectDevice?.(ex.deviceName);
                        }
                      }
                    : undefined
                }
              >
                <div style={{ display: 'flex', gap: 10, minWidth: 0 }}>
                  <div style={{ marginTop: 2, flexShrink: 0 }}>
                    <ExceptionIcon kind={ex.kind} />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div className="exception-title">{ex.title}</div>
                    <div className="exception-detail">{ex.detail}</div>
                    {(firstRoom ||
                      (ex.kind === 'climate' && onIgnoreClimateDevice)) && (
                      <div
                        style={{
                          marginTop: 6,
                          display: 'flex',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: 6,
                        }}
                      >
                        {firstRoom &&
                          (canOpenRoom ? (
                            <button
                              type="button"
                              className="mini-tag"
                              style={{ cursor: 'pointer' }}
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectRoom?.(firstRoom);
                              }}
                            >
                              Room: {firstRoom}
                            </button>
                          ) : (
                            <span className="mini-tag">Room: {firstRoom}</span>
                          ))}
                        {ex.kind === 'climate' && onIgnoreClimateDevice && (
                          <button
                            type="button"
                            className="mini-tag"
                            style={{
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                            }}
                            title="Exclude this sensor from indoor temperature & humidity alerts (e.g. freezer, fridge, garage)"
                            onClick={(e) => {
                              e.stopPropagation();
                              onIgnoreClimateDevice(ex.deviceName);
                            }}
                          >
                            <BellOff size={11} />
                            Ignore indoor climate alert
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <span
                  className={`pill ${
                    ex.severity === 'critical'
                      ? 'pill-critical'
                      : ex.severity === 'warning'
                        ? 'pill-warn'
                        : 'pill-accent'
                  }`}
                  style={{ fontSize: 11, padding: '2px 8px' }}
                >
                  {ex.value}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
