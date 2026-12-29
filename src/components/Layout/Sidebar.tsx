import { useMemo } from 'react';
import {
  Activity,
  Blinds,
  BookOpen,
  Box,
  DoorClosed,
  Gauge,
  Home,
  Info,
  LayoutGrid,
  Lightbulb,
  LineChart,
  Music,
  Plug,
  Settings,
  Shield,
  Thermometer,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { compareRoomNames } from '../../lib/fhem/normalizer';
import { computeVisibleInventory } from '../../lib/fhem/visibility';
import { resolveEffectiveWidgetType } from '../../lib/fhem/widgetMapper';
import { useAuthStore } from '../../store/useAuthStore';
import { useDeviceStore } from '../../store/useDeviceStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { DeviceCategory } from '../../types/fhem';

export type NavView =
  | { kind: 'home' }
  | { kind: 'room'; room: string }
  | { kind: 'category'; category: DeviceCategory }
  | { kind: 'all' }
  | { kind: 'plots' }
  | { kind: 'energy' }
  | { kind: 'users' }
  | { kind: 'settings' };

export const CATEGORY_META: Array<{
  id: DeviceCategory;
  label: string;
  icon: typeof Lightbulb;
}> = [
  { id: 'lighting', label: 'Lighting', icon: Lightbulb },
  { id: 'climate', label: 'Climate', icon: Thermometer },
  { id: 'power', label: 'Power & Outlets', icon: Plug },
  { id: 'security', label: 'Security & Contacts', icon: Shield },
  { id: 'shading', label: 'Shading', icon: Blinds },
  { id: 'media', label: 'Multimedia', icon: Music },
  { id: 'sensors', label: 'Sensors', icon: Gauge },
  { id: 'other', label: 'Other', icon: Box },
];

interface SidebarProps {
  isAdmin?: boolean;
  allowedRooms?: readonly string[];
  allowedRoomIndex?: Record<string, string[]>;
  activeView: NavView;
  mobileOpen: boolean;
  onSelectView: (view: NavView) => void;
  onOpenManual: () => void;
  onOpenAbout: () => void;
  onCloseMobile: () => void;
}

export function Sidebar({
  isAdmin = true,
  allowedRooms,
  allowedRoomIndex,
  activeView,
  mobileOpen,
  onSelectView,
  onOpenManual,
  onOpenAbout,
  onCloseMobile,
}: SidebarProps) {
  const deviceIds = useDeviceStore((s) => s.deviceIds);
  const baseVisibleIds = useDeviceStore((s) => s.visibleDeviceIds);
  const rooms = useDeviceStore((s) => s.rooms);
  const roomIndex = useDeviceStore((s) => s.roomIndex);
  const categoryIndex = useDeviceStore((s) => s.categoryIndex);
  const hiddenRooms = useSettingsStore((s) => s.hiddenRooms);
  const hiddenDevices = useSettingsStore((s) => s.hiddenDevices);
  const showSystemDevices = useSettingsStore((s) => s.showSystemDevices);
  const widgetTypeOverrides = useSettingsStore((s) => s.widgetTypeOverrides);
  const sensorKindOverrides = useSettingsStore((s) => s.sensorKindOverrides);
  const roomOverrides = useSettingsStore((s) => s.roomOverrides);
  const plotCount = useSettingsStore((s) => s.plotWidgets.length);
  const energySourceCount = useSettingsStore(
    (s) => s.energyDashboardConfig.sources.length
  );
  const userCount = useAuthStore((s) => s.users.length);

  const inventory = useMemo(
    () =>
      computeVisibleInventory(
        useDeviceStore.getState().devices,
        deviceIds,
        baseVisibleIds,
        rooms,
        roomIndex,
        categoryIndex,
        {
          hiddenRooms,
          hiddenDevices,
          showSystemDevices,
          widgetTypeOverrides,
          sensorKindOverrides,
          roomOverrides,
        }
      ),
    [
      deviceIds,
      baseVisibleIds,
      rooms,
      roomIndex,
      categoryIndex,
      hiddenRooms,
      hiddenDevices,
      showSystemDevices,
      widgetTypeOverrides,
      sensorKindOverrides,
      roomOverrides,
    ]
  );

  const visibleCount = inventory.allVisibleDeviceIds.length;
  const visibleRooms = useMemo(
    () =>
      [...(isAdmin ? inventory.visibleRooms : (allowedRooms ?? []))].sort(
        compareRoomNames
      ),
    [isAdmin, inventory.visibleRooms, allowedRooms]
  );
  const visibleRoomIndex = isAdmin
    ? inventory.visibleRoomIndex
    : (allowedRoomIndex ?? {});
  const visibleCategoryIndex = inventory.visibleCategoryIndex;
  const energyWidgetCount = useMemo(() => {
    const devicesMap = useDeviceStore.getState().devices;
    return Object.values(devicesMap).filter(
      (dev) =>
        Boolean(dev) &&
        resolveEffectiveWidgetType(dev, widgetTypeOverrides) === 'energy'
    ).length;
  }, [deviceIds, widgetTypeOverrides]);
  const energyNavCount = energyWidgetCount + energySourceCount;
  const hiddenTotal = hiddenRooms.length + hiddenDevices.length;

  const select = (view: NavView) => {
    onSelectView(view);
    onCloseMobile();
  };

  return (
    <>
      <div
        className={`drawer-overlay ${mobileOpen ? 'open' : ''}`}
        onClick={onCloseMobile}
      />
      <aside className={`sidebar ${mobileOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <div className="brand-mark">
            <div className="brand-logo">
              <Activity size={19} />
            </div>
            <div>
              <div className="brand-title">HomePulse</div>
              <div className="brand-sub">
                {isAdmin ? 'FHEM · MQTT Live' : 'Home Dashboard'}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="menu-btn"
            aria-label="Close navigation"
            onClick={onCloseMobile}
          >
            <X size={16} />
          </button>
        </div>

        <nav className="sidebar-scroll" aria-label="Main Navigation">
          {/* Primary Overview */}
          <div>
            <div className="nav-list">
              <button
                type="button"
                className={`nav-item ${activeView.kind === 'home' ? 'active' : ''}`}
                onClick={() => select({ kind: 'home' })}
              >
                <span className="nav-item-left">
                  <Home size={16} />
                  <span className="nav-item-label">Home Dashboard</span>
                </span>
              </button>

              <button
                type="button"
                className={`nav-item ${activeView.kind === 'energy' ? 'active' : ''}`}
                onClick={() => select({ kind: 'energy' })}
              >
                <span className="nav-item-left">
                  <Zap size={16} />
                  <span className="nav-item-label">Energy &amp; Costs</span>
                </span>
                {energyNavCount > 0 && (
                  <span className="nav-count">{energyNavCount}</span>
                )}
              </button>

              {isAdmin && (
                <>
                  <button
                    type="button"
                    className={`nav-item ${activeView.kind === 'all' ? 'active' : ''}`}
                    onClick={() => select({ kind: 'all' })}
                  >
                    <span className="nav-item-left">
                      <LayoutGrid size={16} />
                      <span className="nav-item-label">All Devices</span>
                    </span>
                    <span className="nav-count">{visibleCount}</span>
                  </button>

                  <button
                    type="button"
                    className={`nav-item ${activeView.kind === 'plots' ? 'active' : ''}`}
                    onClick={() => select({ kind: 'plots' })}
                  >
                    <span className="nav-item-left">
                      <LineChart size={16} />
                      <span className="nav-item-label">Plots &amp; History</span>
                    </span>
                    {plotCount > 0 && <span className="nav-count">{plotCount}</span>}
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Primary Grouping: FHEM Rooms */}
          <div>
            <h2 className="nav-section-title">
              <span>Rooms</span>
              <span className="tabular">{visibleRooms.length}</span>
            </h2>
            <div className="nav-list">
              {visibleRooms.length === 0 ? (
                <div
                  style={{
                    fontSize: 12,
                    color: 'var(--text-muted)',
                    padding: '6px 10px',
                  }}
                >
                  {isAdmin
                    ? rooms.length > 0
                      ? 'All rooms hidden'
                      : 'No rooms discovered yet'
                    : 'No rooms assigned yet'}
                </div>
              ) : (
                visibleRooms.map((room) => {
                  const count = visibleRoomIndex[room]?.length ?? 0;
                  const isActive =
                    activeView.kind === 'room' &&
                    activeView.room.trim().toLowerCase() ===
                      room.trim().toLowerCase();
                  return (
                    <button
                      key={room}
                      type="button"
                      className={`nav-item ${isActive ? 'active' : ''}`}
                      onClick={() => select({ kind: 'room', room })}
                    >
                      <span className="nav-item-left">
                        <DoorClosed size={15} />
                        <span className="nav-item-label">{room}</span>
                      </span>
                      <span className="nav-count">{count}</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Supplementary Grouping: Categories / Trades (Admin only) */}
          {isAdmin && (
            <div>
              <h2 className="nav-section-title">
                <span>Categories / Trades</span>
              </h2>
              <div className="nav-list">
                {CATEGORY_META.map(({ id, label, icon: Icon }) => {
                  const count = visibleCategoryIndex[id]?.length ?? 0;
                  if (count === 0) return null;
                  const isActive =
                    activeView.kind === 'category' && activeView.category === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`nav-item ${isActive ? 'active' : ''}`}
                      onClick={() => select({ kind: 'category', category: id })}
                    >
                      <span className="nav-item-left">
                        <Icon size={15} />
                        <span className="nav-item-label">{label}</span>
                      </span>
                      <span className="nav-count">{count}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* System & Settings + User Management + Manual + About */}
          <div
            className="nav-list"
            style={{ marginTop: 'auto', paddingTop: 10, borderTop: '1px solid var(--border-subtle)' }}
          >
            {isAdmin && (
              <>
                <button
                  type="button"
                  className={`nav-item ${activeView.kind === 'users' ? 'active' : ''}`}
                  onClick={() => select({ kind: 'users' })}
                >
                  <span className="nav-item-left">
                    <Users size={16} />
                    <span className="nav-item-label">User Management</span>
                  </span>
                  {userCount > 0 && <span className="nav-count">{userCount}</span>}
                </button>

                <button
                  type="button"
                  className={`nav-item ${activeView.kind === 'settings' ? 'active' : ''}`}
                  onClick={() => select({ kind: 'settings' })}
                >
                  <span className="nav-item-left">
                    <Settings size={16} />
                    <span className="nav-item-label">System &amp; Settings</span>
                  </span>
                  {hiddenTotal > 0 && (
                    <span className="nav-count" title={`${hiddenTotal} hidden rule(s)`}>
                      {hiddenTotal}
                    </span>
                  )}
                </button>
              </>
            )}
            <button
              type="button"
              className="nav-item"
              onClick={() => {
                onOpenManual();
                onCloseMobile();
              }}
            >
              <span className="nav-item-left">
                <BookOpen size={16} />
                <span className="nav-item-label">Operations Manual</span>
              </span>
            </button>

            <button
              type="button"
              className="nav-item"
              onClick={() => {
                onOpenAbout();
                onCloseMobile();
              }}
            >
              <span className="nav-item-left">
                <Info size={16} />
                <span className="nav-item-label">About</span>
              </span>
            </button>
          </div>
        </nav>
      </aside>
    </>
  );
}
