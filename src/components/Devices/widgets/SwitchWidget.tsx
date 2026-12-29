import { Power, Zap } from 'lucide-react';
import { getSwitchMeta } from '../../../lib/fhem/widgetMapper';
import type { FhemDevice } from '../../../types/fhem';

interface SwitchWidgetProps {
  device: FhemDevice;
  onCommand: (device: string, command: string, value: string) => void;
}

export function SwitchWidget({ device, onCommand }: SwitchWidgetProps) {
  const meta = getSwitchMeta(device);

  const handleToggle = () => {
    const nextValue = meta.isOn ? meta.offCommand : meta.onCommand;
    onCommand(device.name, 'state', nextValue);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="switch-row">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span
            className={`pill ${meta.isOn ? 'pill-warn' : ''}`}
            style={{ fontWeight: 600 }}
          >
            <Power size={13} />
            {meta.isOn ? 'ON' : 'OFF'}
          </span>

          {meta.powerWatts !== null && (
            <span
              className="tabular"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                fontSize: 13,
                color: 'var(--text-secondary)',
              }}
            >
              <Zap size={13} color="var(--accent-sky)" />
              {meta.powerWatts.toFixed(meta.powerWatts < 10 ? 1 : 0)} W
            </span>
          )}
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={meta.isOn}
          aria-label={`Toggle ${device.alias}`}
          className={`toggle-track ${meta.isOn ? 'on' : ''}`}
          onClick={handleToggle}
        >
          <span className="toggle-thumb" />
        </button>
      </div>

      {meta.energyKwh !== null && (
        <div
          className="tabular"
          style={{ fontSize: 12, color: 'var(--text-muted)' }}
        >
          Total energy: {meta.energyKwh.toFixed(2)} kWh
        </div>
      )}
    </div>
  );
}
