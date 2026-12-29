import { useEffect, useRef, useState } from 'react';
import {
  Lightbulb,
  Palette,
  Sparkles,
  Sun,
  Zap,
} from 'lucide-react';
import {
  getLampMeta,
  lampKelvinToRawCt,
} from '../../../lib/fhem/widgetMapper';
import type { FhemDevice } from '../../../types/fhem';

interface LampWidgetProps {
  device: FhemDevice;
  onCommand: (device: string, command: string, value: string) => void;
}

const BRIGHTNESS_PRESETS = [25, 50, 75, 100];

const CT_PRESETS: Array<{ label: string; kelvin: number }> = [
  { label: 'Warm', kelvin: 2700 },
  { label: 'Neutral', kelvin: 4000 },
  { label: 'Daylight', kelvin: 6000 },
];

const RGB_SWATCHES: Array<{ label: string; hex: string }> = [
  { label: 'Warm Amber', hex: '#FFB347' },
  { label: 'Coral', hex: '#FF6B4A' },
  { label: 'Rose', hex: '#F43F5E' },
  { label: 'Violet', hex: '#A855F7' },
  { label: 'Sky Blue', hex: '#38BDF8' },
  { label: 'Mint', hex: '#34D399' },
  { label: 'Soft White', hex: '#FFF4DC' },
];

function getKelvinTintColor(kelvin: number): string {
  if (kelvin <= 3000) return '#f59e0b';
  if (kelvin <= 4500) return '#fbbf24';
  return '#38bdf8';
}

export function LampWidget({ device, onCommand }: LampWidgetProps) {
  const meta = getLampMeta(device);

  const [draftBriPct, setDraftBriPct] = useState<number>(meta.brightnessPercent);
  const briDraggingRef = useRef(false);

  const defaultKelvin =
    meta.kelvin ?? Math.round((meta.minKelvin + meta.maxKelvin) / 2);
  const [draftKelvin, setDraftKelvin] = useState<number>(defaultKelvin);
  const ctDraggingRef = useRef(false);

  useEffect(() => {
    if (!briDraggingRef.current) {
      setDraftBriPct(meta.brightnessPercent);
    }
  }, [meta.brightnessPercent]);

  useEffect(() => {
    if (!ctDraggingRef.current && meta.kelvin !== null) {
      setDraftKelvin(meta.kelvin);
    }
  }, [meta.kelvin]);

  const briSpan = meta.brightnessMax - meta.brightnessMin || 100;

  const commitBrightnessPercent = (pct: number) => {
    if (!meta.brightnessCommand) return;
    const clampedPct = Math.min(100, Math.max(0, Math.round(pct)));
    const rawTarget = meta.brightnessMin + (clampedPct / 100) * briSpan;
    const stepped =
      meta.brightnessMin +
      Math.round((rawTarget - meta.brightnessMin) / meta.brightnessStep) *
        meta.brightnessStep;
    const clampedRaw = Math.min(
      meta.brightnessMax,
      Math.max(meta.brightnessMin, stepped)
    );
    const normalizedPct = Math.round(
      ((clampedRaw - meta.brightnessMin) / briSpan) * 100
    );
    setDraftBriPct(normalizedPct);
    onCommand(device.name, meta.brightnessCommand, String(clampedRaw));
  };

  const commitKelvin = (kelvin: number) => {
    if (!meta.ctCommand) return;
    const clamped = Math.min(
      meta.maxKelvin,
      Math.max(meta.minKelvin, Math.round(kelvin))
    );
    setDraftKelvin(clamped);
    const rawCt = lampKelvinToRawCt(meta, clamped);
    onCommand(device.name, meta.ctCommand, String(rawCt));
  };

  const commitRgb = (hexWithHash: string) => {
    if (!meta.rgbCommand) return;
    const clean = hexWithHash.trim().toUpperCase();
    const formatted = meta.rgbUsesHash ? clean : clean.replace(/^#/, '');
    onCommand(device.name, meta.rgbCommand, formatted);
  };

  const handleTogglePower = () => {
    if (meta.supportsOnOff) {
      onCommand(device.name, 'state', meta.isOn ? meta.offCommand : meta.onCommand);
    } else if (meta.brightnessCommand) {
      commitBrightnessPercent(meta.isOn ? 0 : 100);
    }
  };

  const activeAccentColor = !meta.isOn
    ? undefined
    : meta.rgbHex
      ? meta.rgbHex
      : meta.kelvin !== null
        ? getKelvinTintColor(draftKelvin)
        : '#f59e0b';

  const showEnergy = meta.powerWatts !== null || meta.energyKwh !== null;

  return (
    <div className="lamp-widget">
      {/* Top Row: Illuminated Bulb Button, Status/Brightness Readout & Power Switch */}
      <div className="lamp-top">
        <button
          type="button"
          className={`lamp-bulb-btn ${meta.isOn ? 'is-on' : ''}`}
          style={
            activeAccentColor
              ? {
                  borderColor: `${activeAccentColor}66`,
                  background: `${activeAccentColor}22`,
                  color: activeAccentColor,
                  boxShadow: `0 0 16px ${activeAccentColor}33`,
                }
              : undefined
          }
          onClick={handleTogglePower}
          title={meta.isOn ? `Turn off ${device.alias}` : `Turn on ${device.alias}`}
          aria-label={`Toggle ${device.alias}`}
        >
          <Lightbulb size={21} />
        </button>

        <div className="lamp-readout">
          <div className="lamp-value-line">
            {meta.supportsDimming ? (
              <>
                <span className="lamp-pct tabular">
                  {meta.isOn ? `${draftBriPct}%` : 'Off'}
                </span>
                {meta.isOn && (
                  <span className="lamp-sub-unit">brightness</span>
                )}
              </>
            ) : (
              <span className="lamp-pct" style={{ fontSize: 20 }}>
                {meta.isOn ? 'On' : 'Off'}
              </span>
            )}
          </div>

          <div className="lamp-meta-line tabular">
            {meta.ctCommand !== null && (
              <span>{draftKelvin} K</span>
            )}
            {meta.rgbHex && (
              <span className="mono">{meta.rgbHex}</span>
            )}
            {meta.powerWatts !== null && (
              <span className="lamp-power-chip">
                <Zap size={11} color="var(--accent-amber)" />
                {meta.powerWatts.toFixed(meta.powerWatts < 10 ? 1 : 0)} W
              </span>
            )}
            {meta.energyKwh !== null && (
              <span>{meta.energyKwh.toFixed(1)} kWh</span>
            )}
            {!meta.ctCommand && !meta.rgbHex && !showEnergy && (
              <span>{meta.isOn ? 'Illuminated' : 'Standby'}</span>
            )}
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={meta.isOn}
          aria-label={`Power ${device.alias}`}
          className={`toggle-track ${meta.isOn ? 'on' : ''}`}
          onClick={handleTogglePower}
        >
          <span className="toggle-thumb" />
        </button>
      </div>

      {/* Brightness Slider & Presets */}
      {meta.supportsDimming && (
        <div className="lamp-control-block">
          <input
            type="range"
            className="range-slider lamp-bri-slider"
            aria-label={`${device.alias} brightness`}
            min={0}
            max={100}
            step={1}
            value={draftBriPct}
            style={{
              background: `linear-gradient(to right, ${activeAccentColor || 'var(--accent-amber)'} 0%, ${activeAccentColor || 'var(--accent-amber)'} ${draftBriPct}%, var(--bg-input) ${draftBriPct}%, var(--bg-input) 100%)`,
            }}
            onPointerDown={() => {
              briDraggingRef.current = true;
            }}
            onChange={(e) => setDraftBriPct(Number(e.target.value))}
            onPointerUp={(e) => {
              briDraggingRef.current = false;
              commitBrightnessPercent(Number(e.currentTarget.value));
            }}
            onPointerCancel={() => {
              briDraggingRef.current = false;
              setDraftBriPct(meta.brightnessPercent);
            }}
            onKeyUp={(e) => {
              commitBrightnessPercent(Number(e.currentTarget.value));
            }}
          />

          <div className="preset-row">
            {BRIGHTNESS_PRESETS.map((pct) => (
              <button
                key={pct}
                type="button"
                className={`chip-btn tabular ${
                  meta.isOn && Math.abs(draftBriPct - pct) <= 3 ? 'active' : ''
                }`}
                onClick={() => commitBrightnessPercent(pct)}
              >
                {pct}%
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Color Temperature Control (Warm -> Cool Daylight) */}
      {meta.ctCommand !== null && (
        <div className="lamp-section-box">
          <div className="lamp-section-head">
            <span className="lamp-section-label">
              <Sun size={12} color="var(--accent-amber)" />
              Color Temp
            </span>
            <span className="tabular lamp-section-val">{draftKelvin} K</span>
          </div>
          <input
            type="range"
            className="range-slider lamp-ct-slider"
            aria-label={`${device.alias} color temperature`}
            min={meta.minKelvin}
            max={meta.maxKelvin}
            step={50}
            value={Math.min(meta.maxKelvin, Math.max(meta.minKelvin, draftKelvin))}
            onPointerDown={() => {
              ctDraggingRef.current = true;
            }}
            onChange={(e) => setDraftKelvin(Number(e.target.value))}
            onPointerUp={(e) => {
              ctDraggingRef.current = false;
              commitKelvin(Number(e.currentTarget.value));
            }}
            onPointerCancel={() => {
              ctDraggingRef.current = false;
              if (meta.kelvin !== null) setDraftKelvin(meta.kelvin);
            }}
            onKeyUp={(e) => {
              commitKelvin(Number(e.currentTarget.value));
            }}
          />
          <div className="preset-row">
            {CT_PRESETS.map((preset) => {
              const targetK = Math.min(
                meta.maxKelvin,
                Math.max(meta.minKelvin, preset.kelvin)
              );
              const isSelected = Math.abs(draftKelvin - targetK) <= 250;
              return (
                <button
                  key={preset.label}
                  type="button"
                  className={`chip-btn ${isSelected ? 'active' : ''}`}
                  onClick={() => commitKelvin(targetK)}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* RGB Color Swatches & Custom Picker */}
      {meta.rgbCommand !== null && (
        <div className="lamp-section-box">
          <div className="lamp-section-head">
            <span className="lamp-section-label">
              <Palette size={12} color="var(--accent-sky)" />
              Color
            </span>
            {meta.rgbHex && (
              <span className="mono lamp-section-val">{meta.rgbHex}</span>
            )}
          </div>
          <div className="lamp-swatch-row">
            {RGB_SWATCHES.map((swatch) => {
              const isSelected = meta.rgbHex === swatch.hex;
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  className={`lamp-swatch ${isSelected ? 'active' : ''}`}
                  style={{ backgroundColor: swatch.hex }}
                  title={`${swatch.label} (${swatch.hex})`}
                  aria-label={`Set color ${swatch.label}`}
                  onClick={() => commitRgb(swatch.hex)}
                />
              );
            })}
            <label
              className="lamp-color-picker-wrap"
              title="Choose custom RGB color"
            >
              <input
                type="color"
                className="lamp-color-input"
                aria-label={`${device.alias} custom color`}
                value={meta.rgbHex || '#FFB347'}
                onChange={(e) => commitRgb(e.target.value)}
              />
              <span className="lamp-color-plus">+</span>
            </label>
          </div>
        </div>
      )}

      {/* Optional Scene / Effect Selector */}
      {meta.effectCommand !== null && meta.effectOptions.length > 0 && (
        <div className="lamp-effect-row">
          <span className="lamp-section-label">
            <Sparkles size={12} color="var(--accent-amber)" />
            Effect
          </span>
          <select
            className="field-select lamp-effect-select"
            aria-label={`${device.alias} effect`}
            value={meta.currentEffect || ''}
            onChange={(e) => {
              if (meta.effectCommand && e.target.value) {
                onCommand(device.name, meta.effectCommand, e.target.value);
              }
            }}
          >
            {!meta.currentEffect && <option value="">Select effect…</option>}
            {meta.effectOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
