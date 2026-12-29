import { useMemo } from 'react';
import { useDeviceStore } from '../../store/useDeviceStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import { DeviceCard } from './DeviceCard';

interface DeviceGridProps {
  deviceIds: string[];
  groupByFhemGroup?: boolean;
  /** Sort devices (and FHEM groups) alphabetically by effective display alias */
  sortAlphabetically?: boolean;
  showRoomBadge?: boolean;
  readOnlyConfig?: boolean;
  onCommand: (device: string, command: string, value: string) => void;
  onInspect?: (deviceName: string) => void;
  onOpenHistory?: (deviceName: string) => void;
}

/**
 * Renders device cards strictly from an array of device IDs without subscribing
 * to the global `devices` dictionary, preserving granular per-card MQTT re-renders.
 */
export function DeviceGrid({
  deviceIds,
  groupByFhemGroup = false,
  sortAlphabetically = groupByFhemGroup,
  showRoomBadge = false,
  readOnlyConfig = false,
  onCommand,
  onInspect,
  onOpenHistory,
}: DeviceGridProps) {
  const aliasOverrides = useSettingsStore((s) => s.aliasOverrides);

  const orderedIds = useMemo(() => {
    if (!sortAlphabetically) return deviceIds;
    const devicesMap = useDeviceStore.getState().devices;
    return [...deviceIds].sort((idA, idB) => {
      const labelA = aliasOverrides[idA] || devicesMap[idA]?.alias || idA;
      const labelB = aliasOverrides[idB] || devicesMap[idB]?.alias || idB;
      return labelA.localeCompare(labelB, undefined, {
        sensitivity: 'base',
        numeric: true,
      });
    });
  }, [deviceIds, sortAlphabetically, aliasOverrides]);

  const grouped = useMemo(() => {
    if (!groupByFhemGroup) return null;
    const devicesMap = useDeviceStore.getState().devices;
    const buckets = new Map<string, string[]>();

    for (const id of orderedIds) {
      const groupName = devicesMap[id]?.group || 'General';
      const list = buckets.get(groupName) ?? [];
      list.push(id);
      buckets.set(groupName, list);
    }

    if (buckets.size <= 1) return null;

    return Array.from(buckets.entries()).sort(([a], [b]) => {
      if (a === 'General') return 1;
      if (b === 'General') return -1;
      return a.localeCompare(b, undefined, {
        sensitivity: 'base',
        numeric: true,
      });
    });
  }, [orderedIds, groupByFhemGroup]);

  if (orderedIds.length === 0) {
    return (
      <div className="empty-state">
        <div style={{ fontWeight: 600 }}>No devices match this view</div>
        <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
          Try adjusting your search or triggering a manual FHEM discovery sync.
        </div>
      </div>
    );
  }

  if (grouped) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
        {grouped.map(([groupName, ids]) => (
          <section key={groupName} className="group-block">
            <div className="group-heading">
              <span>{groupName}</span>
              <span className="tabular">({ids.length})</span>
            </div>
            <div className="device-grid">
              {ids.map((id) => (
                <DeviceCard
                  key={id}
                  deviceName={id}
                  showRoomBadge={showRoomBadge}
                  readOnlyConfig={readOnlyConfig}
                  onCommand={onCommand}
                  onInspect={onInspect}
                  onOpenHistory={onOpenHistory}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
    );
  }

  return (
    <div className="device-grid">
      {orderedIds.map((id) => (
        <DeviceCard
          key={id}
          deviceName={id}
          showRoomBadge={showRoomBadge}
          readOnlyConfig={readOnlyConfig}
          onCommand={onCommand}
          onInspect={onInspect}
          onOpenHistory={onOpenHistory}
        />
      ))}
    </div>
  );
}
