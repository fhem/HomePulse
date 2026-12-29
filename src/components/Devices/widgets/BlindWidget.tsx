import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  Lock,
  SlidersHorizontal,
  Square,
  Star,
  Sunrise,
  Sunset,
  Zap,
} from 'lucide-react';
import {
  blindOpenPercentToRaw,
  getBlindMeta,
  resolveBlindInversionOverride,
} from '../../../lib/fhem/widgetMapper';
import { useSettingsStore } from '../../../store/useSettingsStore';
import type { FhemDevice } from '../../../types/fhem';

interface BlindWidgetProps {
  device: FhemDevice;
  onCommand: (device: string, command: string, value: string) => void;
}

const POSITION_PRESETS: Array<{ pct: number; label: string }> = [
  { pct: 0, label: 'Closed' },
  { pct: 25, label: '25%' },
  { pct: 50, label: '50%' },
  { pct: 75, label: '75%' },
  { pct: 100, label: 'Open' },
];

export function BlindWidget({ device, onCommand }: BlindWidgetProps) {
  const blindScaleDefault = useSettingsStore((s) => s.blindScaleDefault);
  const blindScaleOverride = useSettingsStore(
    (s) => s.blindScaleOverrides[device.name]
  );
  const setBlindScaleOverride = useSettingsStore(
    (s) => s.setBlindScaleOverride
  );

  const invertedOverride = resolveBlindInversionOverride(
    device.name,
    blindScaleDefault,
    blindScaleOverride ? { [device.name]: blindScaleOverride } : {}
  );
  const meta = getBlindMeta(device, invertedOverride);
  const [draftOpenPct, setDraftOpenPct] = useState<number>(meta.openPercent);
  const [isDragging, setIsDragging] = useState(false);
  const draggingRef = useRef(false);

  const initialTilt = meta.tiltRawValue ?? Math.round((meta.tiltMin + meta.tiltMax) / 2);
  const [draftTiltRaw, setDraftTiltRaw] = useState<number>(initialTilt);
  const tiltDraggingRef = useRef(false);

  useEffect(() => {
    if (!draggingRef.current) {
      setDraftOpenPct(meta.openPercent);
    }
  }, [meta.openPercent]);

  useEffect(() => {
    if (!tiltDraggingRef.current && meta.tiltRawValue !== null) {
      setDraftTiltRaw(meta.tiltRawValue);
    }
  }, [meta.tiltRawValue]);

  const span = meta.max - meta.min || 100;
  const pctStep = Math.max(1, Math.min(25, Math.round((meta.step / span) * 100) || 1));

  const displayOpenPct = meta.supportsPosition ? draftOpenPct : meta.openPercent;
  const displayClosedPct = Math.min(100, Math.max(0, 100 - displayOpenPct));

  const tiltSpan = meta.tiltMax - meta.tiltMin || 100;
  const displayTiltPct =
    meta.tiltCommand !== null
      ? Math.min(
          100,
          Math.max(0, Math.round(((draftTiltRaw - meta.tiltMin) / tiltSpan) * 100))
        )
      : null;

  // Slat openness 0 (solid/vertical) .. 1 (horizontal/daylight gap) when tilt exists
  const slatGapAlpha =
    displayTiltPct !== null
      ? Number((0.15 + (1 - Math.abs(displayTiltPct - 50) / 50) * 0.48).toFixed(2))
      : 0.18;

  const commitOpenPercent = (openPct: number) => {
    if (!meta.positionCommand) return;
    const clampedPct = Math.min(100, Math.max(0, Math.round(openPct)));
    const rawVal = blindOpenPercentToRaw(meta, clampedPct);
    const normalizedPct = Math.round(
      meta.isInverted
        ? 100 - ((rawVal - meta.min) / span) * 100
        : ((rawVal - meta.min) / span) * 100
    );
    setDraftOpenPct(normalizedPct);
    onCommand(device.name, meta.positionCommand, String(rawVal));
  };

  const commitTiltValue = (rawVal: number) => {
    if (!meta.tiltCommand) return;
    const stepped =
      meta.tiltMin +
      Math.round((rawVal - meta.tiltMin) / meta.tiltStep) * meta.tiltStep;
    const clamped = Math.min(meta.tiltMax, Math.max(meta.tiltMin, stepped));
    setDraftTiltRaw(clamped);
    onCommand(device.name, meta.tiltCommand, String(clamped));
  };

  const handleOpen = () => {
    if (meta.openCommand) {
      onCommand(device.name, 'state', meta.openCommand);
    } else if (meta.positionCommand) {
      commitOpenPercent(100);
    }
  };

  const handleClose = () => {
    if (meta.closeCommand) {
      onCommand(device.name, 'state', meta.closeCommand);
    } else if (meta.positionCommand) {
      commitOpenPercent(0);
    }
  };

  const handleStop = () => {
    if (meta.stopCommand) {
      onCommand(device.name, 'state', meta.stopCommand);
    }
  };

  const handleFavorite = () => {
    if (meta.favoriteCommand) {
      onCommand(device.name, 'state', meta.favoriteCommand);
    }
  };

  const handleToggleScale = () => {
    setBlindScaleOverride(
      device.name,
      meta.isInverted ? '100_open' : '100_closed'
    );
  };

  const statusLabel =
    meta.motion === 'opening'
      ? 'Opening…'
      : meta.motion === 'closing'
        ? 'Closing…'
        : displayOpenPct >= 98
          ? 'Open'
          : displayOpenPct <= 2
            ? 'Closed'
            : `${displayOpenPct}% open`;

  const showFavoriteChip =
    Boolean(meta.favoriteCommand) &&
    (!meta.supportsPosition || meta.favoriteLabel !== 'Half');

  const showPower = meta.powerWatts !== null && meta.powerWatts >= 0.5;
  const hasFootnote =
    meta.supportsPosition ||
    Boolean(meta.lastDrive) ||
    Boolean(meta.nextDriveUp) ||
    Boolean(meta.nextDriveDown) ||
    showPower;

  return (
    <div className="blind-widget">
      {/* Top Row: Animated Window Visual, Position Readout & Transport Buttons */}
      <div className="blind-top">
        <div
          className={`blind-visual ${meta.motion !== 'stopped' ? 'is-moving' : ''}`}
          aria-hidden="true"
        >
          <div className="blind-window-glass">
            <div className="blind-mullion-v" />
            <div className="blind-mullion-h" />
          </div>
          <div className="blind-headrail" />
          <div
            className={`blind-curtain ${isDragging ? 'is-dragging' : ''}`}
            style={{
              height: `${displayClosedPct}%`,
              backgroundImage: `repeating-linear-gradient(
                to bottom,
                var(--blind-slat-top) 0px,
                var(--blind-slat-top) 4px,
                rgba(15, 23, 42, ${slatGapAlpha}) 4px,
                rgba(15, 23, 42, ${slatGapAlpha}) 5.5px
              )`,
            }}
          >
            {displayClosedPct > 4 && <div className="blind-bottom-bar" />}
          </div>
          {meta.motion === 'opening' && (
            <span className="blind-motion-indicator">
              <ArrowUp size={13} />
            </span>
          )}
          {meta.motion === 'closing' && (
            <span className="blind-motion-indicator">
              <ArrowDown size={13} />
            </span>
          )}
        </div>

        <div className="blind-readout">
          <div className="blind-value-line">
            {meta.supportsPosition ? (
              <>
                <span className="blind-pct tabular">{displayOpenPct}%</span>
                <span className="blind-pct-sub">
                  {displayOpenPct <= 2 ? 'closed' : 'open'}
                </span>
              </>
            ) : (
              <span className="blind-pct" style={{ fontSize: 20 }}>
                {statusLabel}
              </span>
            )}
          </div>

          <div className="blind-badges">
            {meta.motion !== 'stopped' && (
              <span className="pill pill-accent" style={{ padding: '2px 7px', fontSize: 11 }}>
                {meta.motion === 'opening' ? 'Opening…' : 'Closing…'}
              </span>
            )}
            {meta.isLocked && (
              <span
                className="pill pill-warn"
                style={{ padding: '2px 7px', fontSize: 11 }}
                title={meta.lockOut ? `Lockout: ${meta.lockOut}` : 'Shutter locked'}
              >
                <Lock size={10} />
                Locked
              </span>
            )}
            {meta.motion === 'stopped' && !meta.isLocked && (
              <span className="blind-status-hint tabular">
                {meta.supportsPosition
                  ? displayOpenPct >= 98
                    ? 'Fully open'
                    : displayOpenPct <= 2
                      ? 'Fully closed'
                      : `${displayClosedPct}% shaded`
                  : 'Manual motor control'}
              </span>
            )}
          </div>
        </div>

        <div className="blind-transport" role="group" aria-label={`${device.alias} controls`}>
          <button
            type="button"
            className={`blind-ctrl-btn ${
              meta.motion === 'opening' ||
              (meta.motion === 'stopped' && displayOpenPct >= 98)
                ? 'active'
                : ''
            }`}
            onClick={handleOpen}
            disabled={!meta.openCommand && !meta.positionCommand}
            title={`Open ${device.alias}`}
            aria-label={`Open ${device.alias}`}
          >
            <ChevronUp size={16} />
          </button>

          {meta.stopCommand && (
            <button
              type="button"
              className={`blind-ctrl-btn blind-stop-btn ${
                meta.motion !== 'stopped' ? 'is-active-stop' : ''
              }`}
              onClick={handleStop}
              title={`Stop ${device.alias}`}
              aria-label={`Stop ${device.alias}`}
            >
              <Square size={11} fill="currentColor" />
            </button>
          )}

          <button
            type="button"
            className={`blind-ctrl-btn ${
              meta.motion === 'closing' ||
              (meta.motion === 'stopped' && displayOpenPct <= 2)
                ? 'active'
                : ''
            }`}
            onClick={handleClose}
            disabled={!meta.closeCommand && !meta.positionCommand}
            title={`Close ${device.alias}`}
            aria-label={`Close ${device.alias}`}
          >
            <ChevronDown size={16} />
          </button>
        </div>
      </div>

      {/* Position Slider & Quick Presets */}
      {meta.supportsPosition && (
        <>
          <div className="blind-slider-wrap">
            <input
              type="range"
              className="range-slider blind-slider"
              aria-label={`${device.alias} openness`}
              min={0}
              max={100}
              step={pctStep}
              value={displayOpenPct}
              style={{
                background: `linear-gradient(to right, var(--accent-sky) 0%, var(--accent-sky) ${displayOpenPct}%, var(--bg-input) ${displayOpenPct}%, var(--bg-input) 100%)`,
              }}
              onPointerDown={() => {
                draggingRef.current = true;
                setIsDragging(true);
              }}
              onChange={(e) => setDraftOpenPct(Number(e.target.value))}
              onPointerUp={(e) => {
                draggingRef.current = false;
                setIsDragging(false);
                commitOpenPercent(Number(e.currentTarget.value));
              }}
              onPointerCancel={() => {
                draggingRef.current = false;
                setIsDragging(false);
                setDraftOpenPct(meta.openPercent);
              }}
              onKeyUp={(e) => {
                commitOpenPercent(Number(e.currentTarget.value));
              }}
            />
          </div>

          <div className="preset-row blind-presets">
            {POSITION_PRESETS.map((preset) => (
              <button
                key={preset.pct}
                type="button"
                className={`chip-btn tabular ${
                  Math.abs(displayOpenPct - preset.pct) <= 3 ? 'active' : ''
                }`}
                onClick={() => commitOpenPercent(preset.pct)}
              >
                {preset.label}
              </button>
            ))}
            {showFavoriteChip && (
              <button
                type="button"
                className="chip-btn blind-fav-btn"
                onClick={handleFavorite}
                title={`Move ${device.alias} to favorite position (${meta.favoriteCommand})`}
              >
                <Star size={11} />
                {meta.favoriteLabel}
              </button>
            )}
          </div>
        </>
      )}

      {!meta.supportsPosition && showFavoriteChip && (
        <div className="preset-row">
          <button
            type="button"
            className="chip-btn blind-fav-btn"
            onClick={handleFavorite}
          >
            <Star size={11} />
            {meta.favoriteLabel}
          </button>
        </div>
      )}

      {/* Optional Venetian Blind Slat Tilt Slider */}
      {meta.tiltCommand !== null && displayTiltPct !== null && (
        <div className="blind-tilt-box">
          <div className="blind-tilt-head">
            <span className="blind-tilt-label">
              <SlidersHorizontal size={12} color="var(--accent-sky)" />
              Slat Tilt
            </span>
            <span className="tabular blind-tilt-val">{displayTiltPct}%</span>
          </div>
          <input
            type="range"
            className="range-slider blind-slider blind-tilt-slider"
            aria-label={`${device.alias} slat tilt`}
            min={meta.tiltMin}
            max={meta.tiltMax}
            step={meta.tiltStep}
            value={draftTiltRaw}
            onPointerDown={() => {
              tiltDraggingRef.current = true;
            }}
            onChange={(e) => setDraftTiltRaw(Number(e.target.value))}
            onPointerUp={(e) => {
              tiltDraggingRef.current = false;
              commitTiltValue(Number(e.currentTarget.value));
            }}
            onPointerCancel={() => {
              tiltDraggingRef.current = false;
              if (meta.tiltRawValue !== null) setDraftTiltRaw(meta.tiltRawValue);
            }}
            onKeyUp={(e) => {
              commitTiltValue(Number(e.currentTarget.value));
            }}
          />
        </div>
      )}

      {/* Optional ASC Schedule / Drive / Power & Scale Mode Footnote */}
      {hasFootnote && (
        <div className="blind-footnote tabular">
          <div className="blind-footnote-left">
            {meta.nextDriveUp && (
              <span className="blind-footnote-item" title="Scheduled drive up (ASC)">
                <Sunrise size={11} color="var(--accent-amber)" />
                {meta.nextDriveUp}
              </span>
            )}
            {meta.nextDriveDown && (
              <span className="blind-footnote-item" title="Scheduled drive down (ASC)">
                <Sunset size={11} color="var(--accent-orange)" />
                {meta.nextDriveDown}
              </span>
            )}
            {meta.lastDrive && (
              <span className="blind-footnote-item" title={`Last drive: ${meta.lastDrive}`}>
                {meta.lastDrive}
              </span>
            )}
            {showPower && meta.powerWatts !== null && (
              <span className="blind-footnote-item">
                <Zap size={11} color="var(--accent-amber)" />
                {meta.powerWatts.toFixed(0)} W
              </span>
            )}
          </div>
          {meta.supportsPosition && (
            <button
              type="button"
              className={`blind-scale-btn ${meta.isInverted ? 'is-inverted' : ''}`}
              onClick={handleToggleScale}
              title={
                meta.isInverted
                  ? '100% = Closed (0% = Open). Click to switch to 100% = Open.'
                  : '100% = Open (0% = Closed). Click to switch to 100% = Closed.'
              }
            >
              <ArrowUpDown size={10} />
              {meta.isInverted ? '100% = Closed' : '100% = Open'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
