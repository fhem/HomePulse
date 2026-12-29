import { useEffect, useRef, useState } from 'react';
import { Blinds, Power, Sun } from 'lucide-react';
import { getDimmerMeta } from '../../../lib/fhem/widgetMapper';
import type { FhemDevice } from '../../../types/fhem';

interface DimmerWidgetProps {
  device: FhemDevice;
  onCommand: (device: string, command: string, value: string) => void;
}

export function DimmerWidget({ device, onCommand }: DimmerWidgetProps) {
  const meta = getDimmerMeta(device);
  const [draftValue, setDraftValue] = useState<number>(meta.rawValue);
  const draggingRef = useRef(false);

  useEffect(() => {
    if (!draggingRef.current) {
      setDraftValue(meta.rawValue);
    }
  }, [meta.rawValue]);

  const span = meta.max - meta.min || 100;
  const displayPercent = Math.round(((draftValue - meta.min) / span) * 100);

  const commitValue = (rawVal: number) => {
    const rounded = Math.round(rawVal / meta.step) * meta.step;
    const clamped = Math.min(meta.max, Math.max(meta.min, rounded));
    setDraftValue(clamped);
    onCommand(device.name, meta.command, String(clamped));
  };

  const setPercentPreset = (pct: number) => {
    const rawVal = meta.min + (pct / 100) * span;
    commitValue(rawVal);
  };

  const togglePower = () => {
    if (meta.supportsOnOff && !meta.isShading) {
      onCommand(device.name, 'state', meta.isOn ? 'off' : 'on');
    } else {
      setPercentPreset(meta.percent > 0 ? 0 : 100);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="switch-row">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {meta.isShading ? (
            <Blinds size={18} color="var(--accent-sky)" />
          ) : (
            <Sun
              size={18}
              color={meta.isOn ? 'var(--accent-amber)' : 'var(--text-muted)'}
            />
          )}
          <span
            className="tabular"
            style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em' }}
          >
            {displayPercent}%
          </span>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {meta.isShading ? 'open' : meta.isOn ? 'brightness' : 'off'}
          </span>
        </div>

        <button
          type="button"
          className={`device-icon-btn ${meta.isOn ? 'active' : ''}`}
          onClick={togglePower}
          title={meta.isOn ? 'Turn off' : 'Turn on'}
          aria-label={`Toggle ${device.alias}`}
        >
          <Power size={15} />
        </button>
      </div>

      <input
        type="range"
        className="range-slider"
        aria-label={`${device.alias} level`}
        min={meta.min}
        max={meta.max}
        step={meta.step}
        value={draftValue}
        onPointerDown={() => {
          draggingRef.current = true;
        }}
        onChange={(e) => setDraftValue(Number(e.target.value))}
        onPointerUp={(e) => {
          draggingRef.current = false;
          commitValue(Number(e.currentTarget.value));
        }}
        onKeyUp={(e) => {
          commitValue(Number(e.currentTarget.value));
        }}
      />

      <div className="preset-row">
        {[0, 25, 50, 100].map((pct) => (
          <button
            key={pct}
            type="button"
            className={`chip-btn tabular ${
              Math.abs(displayPercent - pct) <= 3 ? 'active' : ''
            }`}
            onClick={() => setPercentPreset(pct)}
          >
            {pct === 0 ? (meta.isShading ? 'Closed' : 'Off') : `${pct}%`}
          </button>
        ))}
      </div>
    </div>
  );
}
