import { useMemo } from 'react';
import {
  Activity,
  CloudSun,
  DoorClosed,
  DoorOpen,
  Layers,
  Lightbulb,
  Thermometer,
  UserCheck,
} from 'lucide-react';
import { resolveUserAllowedDevices } from '../../lib/auth/rbac';
import { computeIndoorClimateOverview } from '../../lib/fhem/dashboard';
import { detectHomeExceptions } from '../../lib/fhem/exceptions';
import { computeVisibleInventory } from '../../lib/fhem/visibility';
import {
  getDimmerMeta,
  getLampMeta,
  getOpenContactInfo,
  getSwitchMeta,
  resolveEffectiveWidgetType,
} from '../../lib/fhem/widgetMapper';
import { useDeviceStore } from '../../store/useDeviceStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { UserAccessProfile } from '../../types/auth';
import { DeviceCard } from '../Devices/DeviceCard';
import { DeviceGrid } from '../Devices/DeviceGrid';
import { AdventWreathWidget } from './AdventWreathWidget';
import { ExceptionsPanel } from './ExceptionsPanel';

interface UserHomeDashboardProps {
  profile: UserAccessProfile;
  onSelectRoom?: (room: string) => void;
  onCommand: (device: string, command: string, value: string) => void;
}

/**
 * Strictly restricted Home Dashboard rendered exclusively for the `User` role
 * (SYSTEM_SPEC.md Section 6):
 *   1. Indoor Climate overview widget
 *   2. Doors & Windows overview widget
 *   3. Weather widgets
 *   4. Assigned roommate widget
 *   5. All devices belonging to rooms explicitly assigned to the user
 *   6. All individual devices additionally assigned to the user
 *
 * Users may operate/switch visible devices, but have zero access to device
 * property editors, navigation, search, settings, or admin sections.
 */
export function UserHomeDashboard({
  profile,
  onSelectRoom,
  onCommand,
}: UserHomeDashboardProps) {
  const devices = useDeviceStore((s) => s.devices);
  const deviceIds = useDeviceStore((s) => s.deviceIds);
  const baseVisibleDeviceIds = useDeviceStore((s) => s.visibleDeviceIds);
  const rooms = useDeviceStore((s) => s.rooms);
  const roomIndex = useDeviceStore((s) => s.roomIndex);
  const categoryIndex = useDeviceStore((s) => s.categoryIndex);

  const hiddenRooms = useSettingsStore((s) => s.hiddenRooms);
  const hiddenDevices = useSettingsStore((s) => s.hiddenDevices);
  const widgetTypeOverrides = useSettingsStore((s) => s.widgetTypeOverrides);
  const sensorKindOverrides = useSettingsStore((s) => s.sensorKindOverrides);
  const roomOverrides = useSettingsStore((s) => s.roomOverrides);
  const aliasOverrides = useSettingsStore((s) => s.aliasOverrides);
  const indoorClimateTempSource = useSettingsStore(
    (s) => s.indoorClimateTempSource
  );
  const climateAlertIgnoredDevices = useSettingsStore(
    (s) => s.climateAlertIgnoredDevices
  );

  const data = useMemo(() => {
    const inventory = computeVisibleInventory(
      devices,
      deviceIds,
      baseVisibleDeviceIds,
      rooms,
      roomIndex,
      categoryIndex,
      {
        hiddenRooms,
        hiddenDevices,
        widgetTypeOverrides,
        sensorKindOverrides,
        roomOverrides,
      }
    );

    const visibleDevices = inventory.visibleDeviceIds
      .map((id) => inventory.visibleDevicesMap[id])
      .filter(Boolean);

    const exceptions = detectHomeExceptions(
      inventory.visibleDevicesMap,
      widgetTypeOverrides,
      sensorKindOverrides,
      climateAlertIgnoredDevices
    );
    const offlineCount = exceptions.filter((e) => e.kind === 'offline').length;

    let activeCount = 0;
    let totalControllablePower = 0;
    let totalWatts = 0;
    const openContactAliases: string[] = [];

    for (const dev of visibleDevices) {
      const effectiveType = resolveEffectiveWidgetType(dev, widgetTypeOverrides);
      const displayAlias = aliasOverrides[dev.name] || dev.alias;

      if (effectiveType === 'lamp') {
        totalControllablePower += 1;
        const meta = getLampMeta(dev);
        if (meta.isOn) activeCount += 1;
        if (meta.powerWatts !== null) totalWatts += meta.powerWatts;
      } else if (effectiveType === 'switch') {
        totalControllablePower += 1;
        const meta = getSwitchMeta(dev);
        if (meta.isOn) activeCount += 1;
        if (meta.powerWatts !== null) totalWatts += meta.powerWatts;
      } else if (effectiveType === 'dimmer' && dev.category !== 'shading') {
        totalControllablePower += 1;
        const meta = getDimmerMeta(dev);
        if (meta.isOn) activeCount += 1;
      }

      const contactInfo = getOpenContactInfo(
        dev,
        effectiveType,
        sensorKindOverrides[dev.name]
      );
      if (contactInfo.isOpen) {
        openContactAliases.push(
          contactInfo.contactState === 'tilted'
            ? `${displayAlias} (tilted)`
            : displayAlias
        );
      }
    }

    const indoorClimate = computeIndoorClimateOverview({
      visibleDevices,
      widgetTypeOverrides,
      sensorKindOverrides,
      climateAlertIgnoredDevices,
      tempSource: indoorClimateTempSource,
    });
    const avgTemp = indoorClimate.avgTemp;
    const heatingCount = indoorClimate.heatingCount;

    const scope = resolveUserAllowedDevices({
      profile,
      devices,
      visibleDeviceIds: baseVisibleDeviceIds,
      hiddenRooms,
      hiddenDevices,
      widgetTypeOverrides,
      sensorKindOverrides,
      roomOverrides,
      aliasOverrides,
    });

    const allowedRoomSet = new Set(
      scope.assignedRoomNames.map((room) => room.trim().toLowerCase())
    );

    return {
      activeCount,
      totalControllablePower,
      totalWatts,
      avgTemp,
      heatingCount,
      openContacts: openContactAliases.length,
      openContactAliases,
      offlineCount,
      exceptions,
      scope,
      allowedRoomSet,
    };
  }, [
    devices,
    deviceIds,
    baseVisibleDeviceIds,
    rooms,
    roomIndex,
    categoryIndex,
    hiddenRooms,
    hiddenDevices,
    widgetTypeOverrides,
    sensorKindOverrides,
    roomOverrides,
    aliasOverrides,
    indoorClimateTempSource,
    climateAlertIgnoredDevices,
    profile,
  ]);

  const showInlineAssignedDevices = !profile.allowRoomList;

  const assignedDeviceCount =
    (data.scope.roommateDeviceId ? 1 : 0) +
    data.scope.assignedRoomGroups.reduce(
      (sum, group) => sum + group.deviceIds.length,
      0
    ) +
    data.scope.extraDeviceIds.length;

  const hasAssignedContent = profile.allowRoomList
    ? Boolean(
        data.scope.roommateDeviceId ||
          data.scope.weatherDeviceIds.length > 0 ||
          data.scope.assignedRoomNames.length > 0
      )
    : assignedDeviceCount > 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Home Dashboard</h1>
          <p className="page-subtitle">
            Welcome, {profile.displayName} ·{' '}
            {profile.allowRoomList
              ? `${data.scope.assignedRoomNames.length} assigned room${
                  data.scope.assignedRoomNames.length === 1 ? '' : 's'
                }`
              : `${assignedDeviceCount} assigned device${
                  assignedDeviceCount === 1 ? '' : 's'
                }`}
            {data.scope.weatherDeviceIds.length > 0 &&
              ` · ${data.scope.weatherDeviceIds.length} weather widget${
                data.scope.weatherDeviceIds.length === 1 ? '' : 's'
              }`}
          </p>
        </div>
      </div>

      {/* Status Overview KPI Strip (2 cards standard; 4 cards with Active Lights & System Health when room list is enabled) */}
      <section
        className={`kpi-grid kpi-grid-user ${profile.allowRoomList ? 'is-full' : ''}`}
        aria-label="Home Status Overview"
      >
        {profile.allowRoomList && (
          <div className="kpi-card is-static">
            <div className="kpi-top">
              <span>Active Lights &amp; Switches</span>
              <Lightbulb
                size={16}
                color={
                  data.activeCount > 0 ? 'var(--accent-amber)' : 'var(--text-muted)'
                }
              />
            </div>
            <div className="kpi-value tabular">
              {data.activeCount}{' '}
              <span style={{ fontSize: 15, fontWeight: 500, color: 'var(--text-muted)' }}>
                / {data.totalControllablePower}
              </span>
            </div>
            <div className="kpi-meta tabular">
              {data.totalWatts > 0
                ? `Measured load: ${data.totalWatts.toFixed(0)} W`
                : data.activeCount > 0
                  ? `${data.activeCount} currently active`
                  : 'All lights & switches off'}
            </div>
          </div>
        )}

        <div
          className="kpi-card is-static"
          title={
            indoorClimateTempSource === 'all_indoor_sensors'
              ? 'Average temperature across thermostats and indoor sensors'
              : 'Average temperature across thermostats only'
          }
        >
          <div className="kpi-top">
            <span>Indoor Climate</span>
            <Thermometer size={16} color="var(--accent-sky)" />
          </div>
          <div className="kpi-value tabular">
            {data.avgTemp !== null ? `${data.avgTemp.toFixed(1)} °C` : '—'}
          </div>
          <div className="kpi-meta tabular">
            {data.heatingCount > 0
              ? `${data.heatingCount} thermostat${data.heatingCount > 1 ? 's' : ''} heating`
              : 'All valves idle'}
          </div>
        </div>

        <div className="kpi-card is-static">
          <div className="kpi-top">
            <span>Doors &amp; Windows</span>
            <DoorOpen
              size={16}
              color={
                data.openContacts > 0
                  ? 'var(--accent-amber)'
                  : 'var(--accent-emerald)'
              }
            />
          </div>
          <div
            className="kpi-value tabular"
            style={{
              color: data.openContacts > 0 ? 'var(--accent-amber)' : undefined,
            }}
          >
            {data.openContacts > 0 ? `${data.openContacts} Open` : 'All Closed'}
          </div>
          <div className="kpi-meta">
            {data.openContacts > 0
              ? data.openContactAliases.length <= 2
                ? data.openContactAliases.join(', ')
                : `${data.openContactAliases.slice(0, 2).join(', ')} +${data.openContactAliases.length - 2} more`
              : 'Perimeter secured'}
          </div>
        </div>

        {profile.allowRoomList && (
          <div className="kpi-card is-static">
            <div className="kpi-top">
              <span>System Health</span>
              <Activity
                size={16}
                color={
                  data.offlineCount > 0
                    ? 'var(--accent-rose)'
                    : 'var(--accent-emerald)'
                }
              />
            </div>
            <div className="kpi-value tabular">
              {data.offlineCount === 0
                ? 'Healthy'
                : `${data.offlineCount} Offline`}
            </div>
            <div className="kpi-meta tabular">
              {data.exceptions.length === 0
                ? 'Zero open exceptions'
                : `${data.exceptions.length} exception${data.exceptions.length === 1 ? '' : 's'} flagged`}
            </div>
          </div>
        )}
      </section>

      {/* Seasonal Advent Wreath (1st Sunday of Advent through Dec 26) */}
      <AdventWreathWidget />

      {/* Exceptions & Attention (read-only for standard users; room jump enabled only for assigned rooms) */}
      <ExceptionsPanel
        exceptions={data.exceptions}
        onSelectRoom={profile.allowRoomList ? onSelectRoom : undefined}
        navigableRooms={profile.allowRoomList ? data.allowedRoomSet : undefined}
      />

      {/* 3. Weather widgets */}
      {data.scope.weatherDeviceIds.length > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="group-heading">
            <CloudSun size={13} color="var(--accent-sky)" />
            <span>Weather</span>
            <span className="tabular">({data.scope.weatherDeviceIds.length})</span>
          </div>
          <DeviceGrid
            deviceIds={data.scope.weatherDeviceIds}
            readOnlyConfig
            onCommand={onCommand}
          />
        </section>
      )}

      {/* 4. Specific Roommate Widget assigned to this user */}
      {data.scope.roommateDeviceId && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="group-heading">
            <UserCheck size={13} color="var(--accent-emerald)" />
            <span>My Presence</span>
          </div>
          <div className="device-grid">
            <DeviceCard
              deviceName={data.scope.roommateDeviceId}
              readOnlyConfig
              onCommand={onCommand}
            />
          </div>
        </section>
      )}

      {/* 5. All devices belonging to explicitly assigned rooms (inline when room list is disabled) */}
      {showInlineAssignedDevices &&
        data.scope.assignedRoomGroups.map((group) => (
          <section
            key={group.room}
            style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
          >
            <div className="group-heading">
              <DoorClosed size={13} color="var(--accent-sky)" />
              <span>{group.room}</span>
              <span className="tabular">({group.deviceIds.length})</span>
            </div>
            <DeviceGrid
              deviceIds={group.deviceIds}
              sortAlphabetically
              readOnlyConfig
              onCommand={onCommand}
            />
          </section>
        ))}

      {/* 6. All individual devices additionally assigned to this user (inline when room list is disabled) */}
      {showInlineAssignedDevices && data.scope.extraDeviceIds.length > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="group-heading">
            <Layers size={13} color="var(--accent-amber)" />
            <span>Additional Assigned Devices</span>
            <span className="tabular">({data.scope.extraDeviceIds.length})</span>
          </div>
          <DeviceGrid
            deviceIds={data.scope.extraDeviceIds}
            showRoomBadge
            readOnlyConfig
            onCommand={onCommand}
          />
        </section>
      )}

      {!hasAssignedContent && (
        <div className="empty-state">
          <div style={{ fontWeight: 600 }}>No rooms or devices assigned yet</div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', maxWidth: 420 }}>
            Ask a HomePulse administrator to assign your roommate widget, rooms, or
            individual devices in User Management.
          </div>
        </div>
      )}
    </div>
  );
}
