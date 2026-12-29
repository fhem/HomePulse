import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Droplets,
  Flame,
  Minus,
  Plus,
  Wind,
} from 'lucide-react';
import {
  dialOffsetToThermostatValue,
  getThermostatDeviation,
  getThermostatMeta,
  resolveThermostatDisplayMode,
  THERMOSTAT_DIAL_START_DEG,
  THERMOSTAT_DIAL_SWEEP_DEG,
  thermostatValueToDialAngle,
} from '../../../lib/fhem/widgetMapper';
import { useSettingsStore } from '../../../store/useSettingsStore';
import type { FhemDevice } from '../../../types/fhem';

interface ThermostatWidgetProps {
  device: FhemDevice;
  onCommand: (device: string, command: string, value: string) => void;
}

const DIAL_SIZE = 156;
const DIAL_CENTER = DIAL_SIZE / 2;
const DIAL_RADIUS = 58;
const DIAL_END_DEG = THERMOSTAT_DIAL_START_DEG + THERMOSTAT_DIAL_SWEEP_DEG;
const DIAL_TICK_ANGLES = [180, 225, 270, 315, 360] as const;

function polarToCartesian(
  cx: number,
  cy: number,
  r: number,
  angleDeg: number
): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number
): string {
  const sweep = endDeg - startDeg;
  if (sweep <= 0.1) return '';
  const start = polarToCartesian(cx, cy, r, startDeg);
  const end = polarToCartesian(cx, cy, r, endDeg);
  const largeArc = sweep > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

const FULL_TRACK_ARC = describeArc(
  DIAL_CENTER,
  DIAL_CENTER,
  DIAL_RADIUS,
  THERMOSTAT_DIAL_START_DEG,
  DIAL_END_DEG
);

export function ThermostatWidget({ device, onCommand }: ThermostatWidgetProps) {
  const meta = getThermostatMeta(device);
  const initialTarget = meta.targetTemp ?? 20;
  const [draftTarget, setDraftTarget] = useState<number>(initialTarget);
  const [isDraggingDial, setIsDraggingDial] = useState(false);
  const draggingRef = useRef(false);
  const latestDraftRef = useRef<number>(initialTarget);
  const dialSvgRef = useRef<SVGSVGElement | null>(null);
  const gradientId = useId();

  const thermostatModeDefault = useSettingsStore(
    (s) => s.thermostatModeDefault
  );
  const thermostatModeOverride = useSettingsStore(
    (s) => s.thermostatModeOverrides[device.name]
  );
  const displayMode = resolveThermostatDisplayMode(
    device.name,
    thermostatModeDefault,
    thermostatModeOverride
      ? { [device.name]: thermostatModeOverride }
      : undefined
  );

  useEffect(() => {
    if (!draggingRef.current && meta.targetTemp !== null) {
      setDraftTarget(meta.targetTemp);
      latestDraftRef.current = meta.targetTemp;
    }
  }, [meta.targetTemp]);

  const commitTarget = (next: number) => {
    const clamped = Math.min(meta.max, Math.max(meta.min, next));
    const rounded = Number(
      (Math.round(clamped / meta.step) * meta.step).toFixed(1)
    );
    setDraftTarget(rounded);
    latestDraftRef.current = rounded;
    onCommand(device.name, meta.setpointCommand, rounded.toFixed(1));
  };

  const updateDraftFromPointer = (clientX: number, clientY: number): number | null => {
    const svg = dialSvgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const dx = clientX - (rect.left + rect.width / 2);
    const dy = clientY - (rect.top + rect.height / 2);
    const next = dialOffsetToThermostatValue(dx, dy, meta.min, meta.max, meta.step);
    setDraftTarget(next);
    latestDraftRef.current = next;
    return next;
  };

  const handleDialPointerDown = (e: PointerEvent<SVGSVGElement>) => {
    const svg = dialSvgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    const dist = Math.hypot(dx, dy);
    // Ignore clicks in the dead center text area; allow clicks anywhere near the arc or knob
    if (dist < rect.width * 0.16) return;

    e.preventDefault();
    draggingRef.current = true;
    setIsDraggingDial(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer events without capture support
    }
    updateDraftFromPointer(e.clientX, e.clientY);
  };

  const handleDialPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    if (!draggingRef.current) return;
    e.preventDefault();
    updateDraftFromPointer(e.clientX, e.clientY);
  };

  const finishDialDrag = (e: PointerEvent<SVGSVGElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setIsDraggingDial(false);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }
    commitTarget(latestDraftRef.current);
  };

  const handleDialKeyDown = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      commitTarget(draftTarget + meta.step);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      commitTarget(draftTarget - meta.step);
    } else if (e.key === 'Home') {
      e.preventDefault();
      commitTarget(meta.min);
    } else if (e.key === 'End') {
      e.preventDefault();
      commitTarget(meta.max);
    }
  };

  const deviation = getThermostatDeviation(
    meta.currentTemp,
    meta.targetTemp !== null ? draftTarget : null
  );

  const isHeating =
    (meta.valvePercent !== null && meta.valvePercent >= 10) ||
    (meta.currentTemp !== null && draftTarget - meta.currentTemp >= 0.5);

  const deviationTooltip =
    deviation.delta !== null && meta.currentTemp !== null
      ? `${deviation.statusLabel} · Measured ${meta.currentTemp.toFixed(1)} °C vs desired ${draftTarget.toFixed(1)} °C`
      : deviation.statusLabel;

  const targetAngle = thermostatValueToDialAngle(draftTarget, meta.min, meta.max);
  const activeArcPath = describeArc(
    DIAL_CENTER,
    DIAL_CENTER,
    DIAL_RADIUS,
    THERMOSTAT_DIAL_START_DEG,
    targetAngle
  );
  const knobPos = polarToCartesian(
    DIAL_CENTER,
    DIAL_CENTER,
    DIAL_RADIUS,
    targetAngle
  );

  const renderStatusChips = () => (
    <div className="thermostat-status-row">
      {meta.valvePercent !== null && (
        <span
          className={`pill ${isHeating ? 'pill-warn' : ''}`}
          style={{ padding: '2px 8px', fontSize: 11.5 }}
        >
          <Flame size={12} />
          Valve {Math.round(meta.valvePercent)}%
        </span>
      )}
      {meta.humidity !== null && (
        <span
          className="tabular"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
        >
          <Droplets size={13} color="var(--accent-sky)" />
          {Math.round(meta.humidity)}%
        </span>
      )}
      {meta.windowOpen && (
        <span
          className="pill pill-warn"
          style={{ padding: '2px 8px', fontSize: 11 }}
        >
          <Wind size={12} /> Window open
        </span>
      )}
    </div>
  );

  const renderDeltaBadge = () =>
    deviation.tone !== 'unknown' ? (
      <span
        className="thermostat-delta-badge tabular"
        title={deviationTooltip}
      >
        {deviation.tone === 'target' ? (
          <Check size={11} />
        ) : deviation.tone === 'cold' || deviation.tone === 'cold_strong' ? (
          <ArrowDown size={11} />
        ) : (
          <ArrowUp size={11} />
        )}
        {deviation.badgeLabel}
      </span>
    ) : null;

  return (
    <div
      className={`thermostat-widget tone-${deviation.tone} mode-${displayMode}`}
      data-deviation-tone={deviation.tone}
      data-display-mode={displayMode}
    >
      {displayMode === 'dial' ? (
        <div className="thermostat-dial-layout">
          <div className="thermostat-dial-left">
            <div className="thermostat-current-col">
              <span className="thermostat-current-label">Current</span>
              {renderDeltaBadge()}
              <div
                className="thermostat-temp tabular"
                title={deviationTooltip}
              >
                {meta.currentTemp !== null
                  ? `${meta.currentTemp.toFixed(1)}°`
                  : '—'}
              </div>
            </div>
            {renderStatusChips()}
          </div>

          <div
            className={`thermostat-dial-wrap ${isDraggingDial ? 'is-dragging' : ''}`}
          >
            <svg
              ref={dialSvgRef}
              className="thermostat-dial-svg"
              viewBox={`0 0 ${DIAL_SIZE} ${DIAL_SIZE}`}
              role="slider"
              tabIndex={0}
              aria-label={`${device.alias} target temperature`}
              aria-valuemin={meta.min}
              aria-valuemax={meta.max}
              aria-valuenow={draftTarget}
              aria-valuetext={`${draftTarget.toFixed(1)} °C`}
              onPointerDown={handleDialPointerDown}
              onPointerMove={handleDialPointerMove}
              onPointerUp={finishDialDrag}
              onPointerCancel={finishDialDrag}
              onKeyDown={handleDialKeyDown}
            >
              <defs>
                <linearGradient
                  id={gradientId}
                  x1="15%"
                  y1="88%"
                  x2="86%"
                  y2="18%"
                >
                  <stop
                    offset="0%"
                    stopColor="var(--thermo-accent)"
                    stopOpacity="0.22"
                  />
                  <stop
                    offset="58%"
                    stopColor="var(--thermo-accent)"
                    stopOpacity="0.52"
                  />
                  <stop
                    offset="100%"
                    stopColor="var(--thermo-accent)"
                    stopOpacity="0.85"
                  />
                </linearGradient>
              </defs>

              {/* Recessed circular arc track */}
              <path
                d={FULL_TRACK_ARC}
                fill="none"
                stroke="var(--thermo-dial-track-border)"
                strokeWidth="17"
                strokeLinecap="round"
              />
              <path
                d={FULL_TRACK_ARC}
                fill="none"
                stroke="var(--thermo-dial-track-bg)"
                strokeWidth="14.5"
                strokeLinecap="round"
              />

              {/* Active temperature band + crisp centerline */}
              {activeArcPath && (
                <>
                  <path
                    d={activeArcPath}
                    fill="none"
                    stroke={`url(#${gradientId})`}
                    strokeWidth="13.5"
                    strokeLinecap="round"
                  />
                  <path
                    d={activeArcPath}
                    fill="none"
                    stroke="var(--thermo-accent)"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    opacity="0.92"
                  />
                </>
              )}

              {/* Subtle radial scale tick marks */}
              {DIAL_TICK_ANGLES.map((angle) => {
                const inner = polarToCartesian(
                  DIAL_CENTER,
                  DIAL_CENTER,
                  DIAL_RADIUS - 5.2,
                  angle
                );
                const outer = polarToCartesian(
                  DIAL_CENTER,
                  DIAL_CENTER,
                  DIAL_RADIUS + 5.2,
                  angle
                );
                const isActiveTick = angle <= targetAngle + 0.5;
                return (
                  <line
                    key={angle}
                    x1={inner.x.toFixed(2)}
                    y1={inner.y.toFixed(2)}
                    x2={outer.x.toFixed(2)}
                    y2={outer.y.toFixed(2)}
                    stroke={
                      isActiveTick
                        ? 'var(--thermo-accent)'
                        : 'var(--thermo-dial-tick)'
                    }
                    strokeWidth={isActiveTick ? '2' : '1.6'}
                    strokeLinecap="round"
                    opacity={isActiveTick ? '0.88' : '0.6'}
                  />
                );
              })}

              {/* Draggable circular target knob */}
              <g
                className="thermostat-dial-knob"
                transform={`translate(${knobPos.x.toFixed(2)}, ${knobPos.y.toFixed(2)})`}
              >
                <circle
                  r="12"
                  fill="var(--bg-surface)"
                  stroke="var(--thermo-accent)"
                  strokeWidth="1.2"
                  strokeOpacity="0.38"
                />
                <circle r="9.2" fill="var(--thermo-accent)" />
              </g>
            </svg>

            <div className="thermostat-dial-center" aria-hidden="true">
              <span className="thermostat-dial-readout">
                <span className="thermostat-dial-target tabular">
                  {draftTarget.toFixed(1)}
                </span>
                <span className="thermostat-dial-unit">°C</span>
              </span>
            </div>

            <div className="thermostat-dial-steppers">
              <button
                type="button"
                className="thermostat-dial-step-btn"
                aria-label="Decrease target temperature"
                onClick={() => commitTarget(draftTarget - meta.step)}
              >
                <Minus size={14} />
              </button>
              <button
                type="button"
                className="thermostat-dial-step-btn"
                aria-label="Increase target temperature"
                onClick={() => commitTarget(draftTarget + meta.step)}
              >
                <Plus size={14} />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="thermostat-main">
            <div className="thermostat-current-col">
              <div className="thermostat-current-head">
                <span className="thermostat-current-label">Current</span>
                {renderDeltaBadge()}
              </div>
              <div
                className="thermostat-temp tabular"
                title={deviationTooltip}
              >
                {meta.currentTemp !== null
                  ? `${meta.currentTemp.toFixed(1)}°`
                  : '—'}
              </div>
            </div>

            <div
              className="stepper-group"
              aria-label={`Target temperature for ${device.alias}`}
            >
              <button
                type="button"
                className="stepper-btn"
                aria-label="Decrease target temperature"
                onClick={() => commitTarget(draftTarget - meta.step)}
              >
                <Minus size={14} />
              </button>
              <span className="stepper-val tabular">
                {draftTarget.toFixed(1)}°C
              </span>
              <button
                type="button"
                className="stepper-btn"
                aria-label="Increase target temperature"
                onClick={() => commitTarget(draftTarget + meta.step)}
              >
                <Plus size={14} />
              </button>
            </div>
          </div>

          <input
            type="range"
            className="range-slider thermostat-slider"
            aria-label={`${device.alias} target temperature`}
            min={meta.min}
            max={meta.max}
            step={meta.step}
            value={draftTarget}
            onPointerDown={() => {
              draggingRef.current = true;
            }}
            onChange={(e) => {
              const next = Number(e.target.value);
              setDraftTarget(next);
              latestDraftRef.current = next;
            }}
            onPointerUp={(e) => {
              draggingRef.current = false;
              commitTarget(Number(e.currentTarget.value));
            }}
            onKeyUp={(e) => {
              commitTarget(Number(e.currentTarget.value));
            }}
          />

          {renderStatusChips()}
        </>
      )}

      {meta.modeCommand && meta.modeOptions.length > 0 && (
        <div className="preset-row">
          {meta.modeOptions.map((mode) => (
            <button
              key={mode}
              type="button"
              className={`chip-btn ${
                meta.currentMode?.toLowerCase() === mode.toLowerCase()
                  ? 'active'
                  : ''
              }`}
              onClick={() => onCommand(device.name, meta.modeCommand!, mode)}
            >
              {mode}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
