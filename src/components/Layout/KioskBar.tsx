import { useMemo } from 'react';
import {
  BookOpen,
  Home,
  LayoutGrid,
  LineChart,
  Maximize2,
  Minimize2,
  Sun,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import { useNowTick } from '../../hooks/useRelativeTime';
import { compareRoomNames } from '../../lib/fhem/normalizer';
import { useDeviceStore } from '../../store/useDeviceStore';
import type { NavView } from './Sidebar';

interface KioskBarProps {
  isAdmin: boolean;
  activeView: NavView;
  visibleRooms: string[];
  onSelectView: (view: NavView) => void;
  isFullscreen: boolean;
  isStandalone: boolean;
  fullscreenSupported: boolean;
  wakeLockActive: boolean;
  onToggleFullscreen: () => void;
  onOpenManual: () => void;
  onExitKiosk: () => void;
}

export function KioskBar({
  isAdmin,
  activeView,
  visibleRooms,
  onSelectView,
  isFullscreen,
  isStandalone,
  fullscreenSupported,
  wakeLockActive,
  onToggleFullscreen,
  onOpenManual,
  onExitKiosk,
}: KioskBarProps) {
  const now = useNowTick(15000);
  const mqttStatus = useDeviceStore((s) => s.mqttStatus);
  const dataSourceMode = useDeviceStore((s) => s.dataSourceMode);

  const dateObj = new Date(now);
  const timeText = dateObj.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
  const dateText = dateObj.toLocaleDateString([], {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

  const mqttOnline = mqttStatus === 'connected';
  const sortedRooms = useMemo(
    () => [...visibleRooms].sort(compareRoomNames),
    [visibleRooms]
  );

  return (
    <header className="kiosk-bar" aria-label="Kiosk navigation">
      <div className="kiosk-clock tabular">
        <span className="kiosk-clock-time">{timeText}</span>
        <span className="kiosk-clock-date hide-mobile">{dateText}</span>
      </div>

      <nav className="kiosk-nav" aria-label="Rooms">
        <button
          type="button"
          className={`kiosk-nav-pill ${activeView.kind === 'home' ? 'active' : ''}`}
          onClick={() => onSelectView({ kind: 'home' })}
        >
          <Home size={13} />
          Home
        </button>

        <button
          type="button"
          className={`kiosk-nav-pill ${activeView.kind === 'energy' ? 'active' : ''}`}
          onClick={() => onSelectView({ kind: 'energy' })}
        >
          <Zap size={13} />
          Energy
        </button>

        {sortedRooms.map((room) => (
          <button
            key={room}
            type="button"
            className={`kiosk-nav-pill ${
              activeView.kind === 'room' &&
              activeView.room.trim().toLowerCase() === room.trim().toLowerCase()
                ? 'active'
                : ''
            }`}
            onClick={() => onSelectView({ kind: 'room', room })}
          >
            {room}
          </button>
        ))}

        {isAdmin && (
          <>
            <button
              type="button"
              className={`kiosk-nav-pill ${activeView.kind === 'all' ? 'active' : ''}`}
              onClick={() => onSelectView({ kind: 'all' })}
            >
              <LayoutGrid size={13} />
              All
            </button>

            <button
              type="button"
              className={`kiosk-nav-pill ${activeView.kind === 'plots' ? 'active' : ''}`}
              onClick={() => onSelectView({ kind: 'plots' })}
            >
              <LineChart size={13} />
              Plots
            </button>
          </>
        )}
      </nav>

      <div className="kiosk-controls">
        <span
          className={`kiosk-status-dot ${mqttOnline ? 'is-online' : 'is-offline'}`}
          title={
            dataSourceMode === 'demo'
              ? 'Demo Simulation Mode'
              : `MQTT: ${mqttStatus}`
          }
          aria-label={`MQTT status ${mqttStatus}`}
        >
          {mqttOnline ? <Wifi size={13} /> : <WifiOff size={13} />}
        </span>

        {wakeLockActive && (
          <span
            className="kiosk-awake-pill hide-mobile"
            title="Screen Wake Lock active — display kept awake"
          >
            <Sun size={12} />
            Awake
          </span>
        )}

        <button
          type="button"
          className="btn btn-icon kiosk-icon-btn"
          onClick={onOpenManual}
          title="Operations Manual"
          aria-label="Open Operations Manual"
        >
          <BookOpen size={15} />
        </button>

        {fullscreenSupported && !isFullscreen && !isStandalone && (
          <button
            type="button"
            className="btn btn-icon kiosk-icon-btn"
            onClick={onToggleFullscreen}
            title="Enter browser fullscreen"
            aria-label="Enter browser fullscreen"
          >
            <Maximize2 size={15} />
          </button>
        )}

        <button
          type="button"
          className="btn btn-icon kiosk-icon-btn"
          onClick={onExitKiosk}
          title="Exit Kiosk Mode (Shift+K)"
          aria-label="Exit Kiosk Mode"
        >
          <Minimize2 size={15} />
        </button>
      </div>
    </header>
  );
}
