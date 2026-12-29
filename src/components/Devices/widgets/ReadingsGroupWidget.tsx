import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  Activity,
  AlertTriangle,
  BatteryFull,
  BatteryLow,
  BatteryMedium,
  Blinds,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  Clock,
  Cloud,
  CloudRain,
  DoorClosed,
  DoorOpen,
  Droplets,
  Flame,
  Gauge,
  Hourglass,
  LayoutList,
  Lightbulb,
  Lock,
  Pause,
  Play,
  Power,
  ShieldAlert,
  Snowflake,
  Square,
  Sun,
  Table2,
  Thermometer,
  Unlock,
  Volume2,
  VolumeX,
  Wifi,
  Wind,
  Zap,
} from 'lucide-react';
import {
  buildReadingsGroupMobileFields,
  getReadingsGroupMeta,
  getReadingsGroupValueColumnLabels,
  type ReadingsGroupCell,
  type ReadingsGroupCellTone,
  type ReadingsGroupIconSpec,
  type ReadingsGroupInlineStyle,
} from '../../../lib/fhem/readingsGroup';
import { useDeviceStore } from '../../../store/useDeviceStore';
import type { FhemDevice } from '../../../types/fhem';
import {
  DishwasherIcon,
  VentilatorWindIcon,
  WashingMachineIcon,
} from '../FhemStateIcon';

interface ReadingsGroupWidgetProps {
  device: FhemDevice;
  onCommand: (device: string, command: string, value: string) => void;
  onInspect?: (deviceName: string) => void;
}

function getTonePillClass(tone: ReadingsGroupCellTone): string {
  switch (tone) {
    case 'good':
      return 'pill-good';
    case 'warn':
      return 'pill-warn';
    case 'critical':
      return 'pill-critical';
    case 'accent':
      return 'pill-accent';
    default:
      return '';
  }
}

function getToneTextClass(tone: ReadingsGroupCellTone): string {
  switch (tone) {
    case 'good':
      return 'rg-val-good';
    case 'warn':
      return 'rg-val-warn';
    case 'critical':
      return 'rg-val-critical';
    case 'accent':
      return 'rg-val-accent';
    case 'muted':
      return 'rg-val-muted';
    default:
      return '';
  }
}

function toCssStyle(inline?: ReadingsGroupInlineStyle): CSSProperties | undefined {
  if (!inline) return undefined;
  const out: CSSProperties = {};
  if (inline.color) out.color = inline.color;
  if (inline.fontWeight) out.fontWeight = inline.fontWeight;
  if (inline.fontStyle) out.fontStyle = inline.fontStyle;
  if (inline.textAlign) out.textAlign = inline.textAlign;
  if (inline.backgroundColor) out.backgroundColor = inline.backgroundColor;
  if (inline.opacity !== undefined) out.opacity = inline.opacity;
  return out;
}

function ValveLevelIcon({ level, color }: { level: number; color?: string }) {
  const filledFins = level <= 0 ? 0 : Math.min(4, Math.max(1, Math.ceil(level / 25)));
  const stroke =
    color || (level > 0 ? 'var(--accent-orange)' : 'var(--thermo-cold-strong)');
  return (
    <svg
      width="22"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke={stroke}
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {/* Top & bottom radiator manifold pipes */}
      <line x1="2.2" y1="7.5" x2="18.2" y2="7.5" />
      <line x1="2.2" y1="16.5" x2="18.2" y2="16.5" />
      {/* Four vertical radiator fins filled progressively by valve opening */}
      <rect
        x="3.6"
        y="4.5"
        width="2.5"
        height="15"
        rx="1.2"
        fill={filledFins >= 1 ? stroke : 'none'}
        fillOpacity={filledFins >= 1 ? 0.35 : 0}
      />
      <rect
        x="7.3"
        y="4.5"
        width="2.5"
        height="15"
        rx="1.2"
        fill={filledFins >= 2 ? stroke : 'none'}
        fillOpacity={filledFins >= 2 ? 0.45 : 0}
      />
      <rect
        x="11"
        y="4.5"
        width="2.5"
        height="15"
        rx="1.2"
        fill={filledFins >= 3 ? stroke : 'none'}
        fillOpacity={filledFins >= 3 ? 0.58 : 0}
      />
      <rect
        x="14.7"
        y="4.5"
        width="2.5"
        height="15"
        rx="1.2"
        fill={filledFins >= 4 ? stroke : 'none'}
        fillOpacity={filledFins >= 4 ? 0.72 : 0}
      />
      {/* Thermostatic radiator valve head */}
      <line x1="18.2" y1="7.5" x2="20" y2="7.5" />
      <rect x="20" y="5.5" width="2.4" height="4" rx="0.9" fill={stroke} fillOpacity="0.25" />
    </svg>
  );
}

function WallRegulatorIcon({ color }: { color?: string }) {
  const stroke = color || 'var(--text-secondary)';
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke={stroke}
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3.5" y="3.5" width="17" height="17" rx="3.5" />
      <circle cx="12" cy="13" r="4.2" />
      <line x1="12" y1="13" x2="14.4" y2="10.8" />
      <line x1="8" y1="6.8" x2="16" y2="6.8" />
    </svg>
  );
}

function HeatingModeIcon({
  mode,
  color,
}: {
  mode: 'auto' | 'manual' | 'boost' | 'temp';
  color?: string;
}) {
  const accent =
    color ||
    (mode === 'boost'
      ? 'var(--accent-rose)'
      : mode === 'manual'
        ? 'var(--accent-sky)'
        : mode === 'temp'
          ? 'var(--accent-emerald)'
          : 'var(--accent-amber)');
  const badgeText =
    mode === 'auto'
      ? 'AUTO'
      : mode === 'manual'
        ? 'MANU'
        : mode === 'boost'
          ? 'BST'
          : 'OK';

  return (
    <span className="rg-mode-icon" style={{ color: accent }}>
      {mode === 'boost' ? (
        <Flame size={15} />
      ) : mode === 'temp' ? (
        <CalendarCheck size={15} />
      ) : (
        <Thermometer size={15} />
      )}
      <span className="rg-mode-badge">{badgeText}</span>
    </span>
  );
}

function FhemIcon({
  icon,
  fallbackText,
}: {
  icon: ReadingsGroupIconSpec;
  fallbackText?: string;
}) {
  const lower = icon.name.toLowerCase();
  const color = icon.color;

  // FHEM general_an / general_aus state pill buttons
  if (lower === 'general_an' || lower === 'an') {
    return (
      <span
        className="rg-icon-pill"
        style={{
          color: color || 'var(--accent-rose)',
          borderColor: color || 'var(--accent-rose)',
        }}
      >
        AN
      </span>
    );
  }
  if (lower === 'general_aus' || lower === 'aus') {
    return (
      <span
        className="rg-icon-pill"
        style={{
          color: color || 'var(--text-muted)',
          borderColor: color || 'var(--border-strong)',
        }}
      >
        AUS
      </span>
    );
  }

  // FHEM colored status dots (10px-kreis-gruen / rot / gelb / grau)
  if (lower.includes('kreis') || lower.includes('dot')) {
    const dotColor =
      color ||
      (lower.includes('gruen') || lower.includes('green')
        ? 'var(--accent-emerald)'
        : lower.includes('rot') || lower.includes('red')
          ? 'var(--accent-rose)'
          : lower.includes('gelb') || lower.includes('orange') || lower.includes('yellow')
            ? 'var(--accent-amber)'
            : 'var(--text-muted)');
    return (
      <span
        className="rg-status-dot"
        style={{ backgroundColor: dotColor }}
        aria-hidden="true"
      />
    );
  }

  // Homematic / FHEM heating valve level icons: sani_heating_level_0..100
  const valveMatch = lower.match(/sani_heating_level_?(\d+)/);
  if (valveMatch) {
    return <ValveLevelIcon level={Number(valveMatch[1])} color={color} />;
  }

  // FHEM wall thermostat / regulator icon (`hc_wht_regler`)
  if (lower.includes('hc_wht') || lower.includes('regler')) {
    return <WallRegulatorIcon color={color} />;
  }

  // Pending / syncing hourglass icon (`hourglass`)
  if (lower.includes('hourglass') || lower.includes('sanduhr')) {
    return <Hourglass size={16} style={{ color: color || 'var(--accent-amber)' }} />;
  }

  // Heating mode & schedule icons
  if (lower.includes('sani_heating_automatic') || lower.includes('heating_auto')) {
    return <HeatingModeIcon mode="auto" color={color} />;
  }
  if (lower.includes('sani_heating_manual') || lower.includes('heating_manu')) {
    return <HeatingModeIcon mode="manual" color={color} />;
  }
  if (lower.includes('sani_heating_boost') || lower.includes('heating_boost')) {
    return <HeatingModeIcon mode="boost" color={color} />;
  }
  if (lower.includes('sani_heating_calendar') || lower.includes('time_calendar')) {
    return <CalendarCheck size={17} style={{ color: color || 'var(--accent-emerald)' }} />;
  }
  if (lower.includes('sani_heating_temp') || lower.includes('templist')) {
    return <HeatingModeIcon mode="temp" color={color} />;
  }
  if (lower.includes('sani_heating') || lower.includes('temp_')) {
    return <Thermometer size={17} style={{ color: color || 'var(--accent-sky)' }} />;
  }

  // Appliances & ventilation (dishwasher, washing machine, ventilator/dryer)
  if (lower.includes('dishwasher') || lower.includes('geschirrsp')) {
    return <DishwasherIcon size={17} color={color || 'var(--accent-emerald)'} />;
  }
  if (
    lower.includes('washing_machine') ||
    lower.includes('washingmachine') ||
    lower.includes('waschmaschine')
  ) {
    return <WashingMachineIcon size={17} color={color || 'var(--accent-emerald)'} />;
  }
  if (lower.includes('ventilator')) {
    return <VentilatorWindIcon size={17} color={color || 'var(--accent-gold)'} />;
  }

  // Weather, humidity, climate, light & air icons
  if (
    lower.includes('humidity') ||
    lower.includes('feucht') ||
    lower.includes('hygro') ||
    lower.includes('water') ||
    lower.includes('wasser')
  ) {
    return <Droplets size={17} style={{ color: color || 'var(--accent-sky)' }} />;
  }
  if (lower.includes('rain') || lower.includes('regen') || lower.includes('shower')) {
    return <CloudRain size={17} style={{ color: color || 'var(--accent-sky)' }} />;
  }
  if (lower.includes('wind') || lower.includes('storm')) {
    return <Wind size={17} style={{ color: color || 'var(--accent-sky)' }} />;
  }
  if (lower.includes('frost') || lower.includes('snow') || lower.includes('ice')) {
    return <Snowflake size={17} style={{ color: color || 'var(--accent-sky)' }} />;
  }
  if (lower.includes('sun') || lower.includes('lux') || lower.includes('bright')) {
    return <Sun size={17} style={{ color: color || 'var(--accent-amber)' }} />;
  }
  if (lower.includes('cloud') || lower.includes('wolke')) {
    return <Cloud size={17} style={{ color: color || 'var(--text-secondary)' }} />;
  }
  if (lower.includes('baromet') || lower.includes('pressure') || lower.includes('druck')) {
    return <Gauge size={17} style={{ color: color || 'var(--accent-sky)' }} />;
  }

  // Power / Energy / Electrical
  if (
    lower.includes('measure_power') ||
    lower.includes('measure_current') ||
    lower.includes('energy') ||
    lower.includes('strom')
  ) {
    return <Zap size={16} style={{ color: color || 'var(--accent-amber)' }} />;
  }

  // Shutters / Blinds
  if (lower.includes('shutter') || lower.includes('blade') || lower.includes('rollo') || lower.includes('blind')) {
    return <Blinds size={16} style={{ color: color || 'var(--accent-sky)' }} />;
  }

  // Clocks & Calendars
  if (lower.includes('calendar')) {
    return <Calendar size={16} style={{ color: color || 'var(--accent-emerald)' }} />;
  }
  if (lower.includes('clock') || lower.includes('timer') || lower.includes('time_')) {
    return <Clock size={16} style={{ color: color || 'var(--text-secondary)' }} />;
  }

  // Motion / Presence / Connectivity / Audio
  if (lower.includes('motion') || lower.includes('presence') || lower.includes('bewegung')) {
    return <Activity size={16} style={{ color: color || 'var(--accent-sky)' }} />;
  }
  if (lower.includes('wifi') || lower.includes('wlan')) {
    return <Wifi size={16} style={{ color: color || 'var(--accent-emerald)' }} />;
  }
  if (lower.includes('mute')) {
    return <VolumeX size={16} style={{ color: color || 'var(--text-muted)' }} />;
  }
  if (lower.includes('volume') || lower.includes('audio')) {
    return <Volume2 size={16} style={{ color: color || 'var(--accent-sky)' }} />;
  }
  if (lower.includes('smoke') || lower.includes('fire') || lower.includes('secur_alarm')) {
    return <ShieldAlert size={16} style={{ color: color || 'var(--accent-rose)' }} />;
  }

  // Lock / Unlock icons
  if (lower.includes('secur_locked') || lower === 'lock' || lower.includes('_locked')) {
    return <Lock size={16} style={{ color: color || 'var(--accent-rose)' }} />;
  }
  if (
    lower.includes('secur_open') ||
    lower.includes('unlocked') ||
    lower === 'unlock'
  ) {
    return <Unlock size={16} style={{ color: color || 'var(--accent-emerald)' }} />;
  }

  // Battery icons: measure_battery_0 / 25 / 50 / 75 / 100
  const battMatch = lower.match(/battery_?(\d+)/);
  if (battMatch) {
    const pct = Number(battMatch[1]);
    if (pct <= 25) {
      return <BatteryLow size={17} style={{ color: color || 'var(--accent-rose)' }} />;
    }
    if (pct <= 60) {
      return <BatteryMedium size={17} style={{ color: color || 'var(--accent-amber)' }} />;
    }
    return <BatteryFull size={17} style={{ color: color || 'var(--accent-emerald)' }} />;
  }
  if (lower.includes('battery') || lower.includes('batterie')) {
    return <BatteryMedium size={17} style={{ color: color || 'var(--accent-emerald)' }} />;
  }

  // Windows & Doors
  if (lower.includes('window') || lower.includes('door') || lower.includes('fts_')) {
    if (lower.includes('open') || lower.includes('tilt')) {
      return <DoorOpen size={16} style={{ color: color || 'var(--accent-amber)' }} />;
    }
    return <DoorClosed size={16} style={{ color: color || 'var(--accent-emerald)' }} />;
  }

  // Lights & Switches
  if (lower.includes('light') || lower.includes('lamp') || lower.includes('li_wht')) {
    return (
      <Lightbulb
        size={16}
        style={{
          color:
            color ||
            (lower.includes('off') || lower.includes('_0')
              ? 'var(--text-muted)'
              : 'var(--accent-amber)'),
        }}
      />
    );
  }
  if (lower.includes('standby') || lower.includes('power') || lower.includes('switch')) {
    return <Power size={16} style={{ color: color || 'var(--text-secondary)' }} />;
  }

  // Media / playback
  if (lower.includes('play')) {
    return <Play size={15} style={{ color: color || 'var(--accent-emerald)' }} />;
  }
  if (lower.includes('pause')) {
    return <Pause size={15} style={{ color: color || 'var(--accent-amber)' }} />;
  }
  if (lower.includes('stop')) {
    return <Square size={14} style={{ color: color || 'var(--text-muted)' }} />;
  }

  // Generic status icons
  if (lower.includes('ok') || lower.includes('check') || lower.includes('verified')) {
    return <CheckCircle2 size={16} style={{ color: color || 'var(--accent-emerald)' }} />;
  }
  if (lower.includes('attention') || lower.includes('warn') || lower.includes('alarm') || lower.includes('error')) {
    return <AlertTriangle size={16} style={{ color: color || 'var(--accent-amber)' }} />;
  }

  // Fallback for unknown FHEM icon names: render compact readable text or badge
  if (fallbackText) {
    return <span style={color ? { color } : undefined}>{fallbackText}</span>;
  }
  return (
    <span className="rg-icon-fallback" style={color ? { color } : undefined}>
      {icon.name}
    </span>
  );
}

export function ReadingsGroupWidget({
  device,
  onCommand,
  onInspect,
}: ReadingsGroupWidgetProps) {
  const allDevices = useDeviceStore((s) => s.devices);
  const [optimisticSelects, setOptimisticSelects] = useState<
    Record<string, { deviceName: string; command: string; value: string; prevValue: string }>
  >({});
  const [mobileLayout, setMobileLayout] = useState<'cards' | 'table'>('cards');

  // Clear optimistic dropdown overrides once live FHEM/MQTT state reflects an update
  useEffect(() => {
    const keys = Object.keys(optimisticSelects);
    if (keys.length === 0) return;
    let changed = false;
    const next: typeof optimisticSelects = {};
    for (const k of keys) {
      const entry = optimisticSelects[k];
      const liveVal = allDevices[entry.deviceName]?.readings[entry.command]?.value ?? '';
      if (liveVal === entry.value || (entry.prevValue !== '' && liveVal !== entry.prevValue)) {
        changed = true;
      } else {
        next[k] = entry;
      }
    }
    if (changed) {
      setOptimisticSelects(next);
    }
  }, [allDevices, optimisticSelects]);

  const effectiveDevices = useMemo(() => {
    const entries = Object.values(optimisticSelects);
    if (entries.length === 0) return allDevices;
    const overlay: Record<string, FhemDevice> = { ...allDevices };
    for (const entry of entries) {
      const base = overlay[entry.deviceName];
      if (!base) continue;
      overlay[entry.deviceName] = {
        ...base,
        readings: {
          ...base.readings,
          [entry.command]: {
            value: entry.value,
            time: base.readings[entry.command]?.time ?? '',
          },
        },
      };
    }
    return overlay;
  }, [allDevices, optimisticSelects]);

  const meta = useMemo(
    () => getReadingsGroupMeta(device, effectiveDevices),
    [device, effectiveDevices]
  );

  const totalColSpan =
    Math.max(1, meta.maxColumns) + (meta.showDeviceNames ? 1 : 0);

  const valueColumnLabels = useMemo(
    () => getReadingsGroupValueColumnLabels(meta),
    [meta]
  );

  const maxPopulatedColumns = useMemo(() => {
    let max = 0;
    for (const row of meta.rows) {
      if (row.kind !== 'device') continue;
      let count = 0;
      for (const cell of row.cells) {
        if (
          !cell.isEmpty &&
          (cell.select ||
            cell.command ||
            cell.icon ||
            cell.displayValue.trim().length > 0)
        ) {
          count += 1;
        }
      }
      if (count > max) max = count;
    }
    return max;
  }, [meta.rows]);

  const canUseMobileCards =
    (meta.showDeviceNames && maxPopulatedColumns >= 3) ||
    (!meta.showDeviceNames && maxPopulatedColumns >= 4);

  const renderCellContent = (cell: ReadingsGroupCell) => {
    if (cell.isEmpty && !cell.icon && !cell.command && !cell.select) {
      return null;
    }

    const tooltipParts: string[] = [];
    if (cell.readingName && !cell.isStatic) {
      tooltipParts.push(`${cell.readingName}: ${cell.rawValue || '—'}`);
    }
    if (meta.showTime && cell.timestamp) {
      tooltipParts.push(cell.timestamp);
    }
    const title = tooltipParts.join(' · ') || undefined;
    const inlineCss = toCssStyle(cell.style);

    // Interactive FHEMWEB dropdown selector (e.g. `Soll neu` -> `desired-temp:5.0,12.0,...`)
    if (cell.select) {
      const sel = cell.select;
      return (
        <select
          className="rg-select tabular"
          aria-label={`${sel.command} for ${sel.deviceName}`}
          value={sel.currentValue}
          title={title || `Set ${sel.command} on ${sel.deviceName}`}
          onChange={(e) => {
            const nextVal = e.target.value;
            const prevValue =
              allDevices[sel.deviceName]?.readings[sel.command]?.value ?? '';
            setOptimisticSelects((prev) => ({
              ...prev,
              [`${sel.deviceName}:${sel.command}`]: {
                deviceName: sel.deviceName,
                command: sel.command,
                value: nextVal,
                prevValue,
              },
            }));
            onCommand(sel.deviceName, sel.command, nextVal);
          }}
        >
          {sel.options.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      );
    }

    // Clickable command button (with icon or text)
    if (cell.command) {
      const cmd = cell.command;
      if (cell.icon) {
        return (
          <button
            type="button"
            className="rg-icon-btn"
            onClick={() => onCommand(cmd.deviceName, cmd.command, cmd.value)}
            title={title || `Send "${cmd.command} ${cmd.value}" to ${cmd.deviceName}`}
          >
            {cell.iconPrefix && (
              <span className="rg-icon-affix tabular">{cell.iconPrefix}</span>
            )}
            <FhemIcon icon={cell.icon} fallbackText={cell.displayValue} />
            {cell.iconSuffix && (
              <span className="rg-icon-affix tabular">{cell.iconSuffix}</span>
            )}
          </button>
        );
      }
      return (
        <button
          type="button"
          className={`rg-cmd-btn ${getTonePillClass(cell.tone)}`}
          style={inlineCss}
          onClick={() => onCommand(cmd.deviceName, cmd.command, cmd.value)}
          title={`Send "${cmd.command} ${cmd.value}" to ${cmd.deviceName}`}
        >
          {cell.displayValue || cell.rawValue || cmd.value}
        </button>
      );
    }

    // Icon cell (from `valueIcon` or `<%icon>`, with optional FHEM valuePrefix / valueSuffix)
    if (cell.icon) {
      return (
        <span className="rg-icon-wrap" style={inlineCss} title={title}>
          {cell.iconPrefix && (
            <span className="rg-icon-affix tabular">{cell.iconPrefix}</span>
          )}
          <FhemIcon icon={cell.icon} fallbackText={cell.displayValue} />
          {cell.iconSuffix && (
            <span className="rg-icon-affix tabular">{cell.iconSuffix}</span>
          )}
        </span>
      );
    }

    // Status pill badge
    if (cell.isBadge) {
      return (
        <span
          className={`pill rg-badge ${getTonePillClass(cell.tone)}`}
          style={inlineCss}
          title={title}
        >
          {cell.displayValue}
        </span>
      );
    }

    const valueStyleCss = inlineCss?.color
      ? { fontWeight: 600, ...inlineCss }
      : inlineCss;

    return (
      <span
        className={`rg-cell-val tabular ${inlineCss?.color ? '' : getToneTextClass(cell.tone)}`}
        style={valueStyleCss}
        title={title}
      >
        {cell.displayValue}
      </span>
    );
  };

  if (meta.rows.length === 0) {
    return (
      <div className="rg-widget">
        <div className="rg-empty">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
            <Table2 size={14} color="var(--text-muted)" />
            No matching devices or readings
          </div>
          {meta.rawDef && (
            <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', wordBreak: 'break-word' }}>
              DEF: {meta.rawDef}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`rg-widget${meta.showDeviceNames ? ' has-device-names' : ''}${
        canUseMobileCards ? ` is-mobile-${mobileLayout}` : ''
      }`}
    >
      <div className="rg-table-wrap">
        <table className="rg-table" aria-label={device.alias}>
          {meta.showHeaders && (
            <thead>
              <tr>
                {meta.headerCells.map((hc, idx) => (
                  <th
                    key={`${hc.label}-${idx}`}
                    colSpan={hc.colSpan > 1 ? hc.colSpan : undefined}
                    style={{
                      textAlign:
                        hc.style?.textAlign ??
                        (idx === 0 && meta.showDeviceNames
                          ? 'left'
                          : hc.colSpan > 1
                            ? 'center'
                            : 'right'),
                    }}
                  >
                    {hc.icon ? (
                      <span className="rg-header-icon">
                        <FhemIcon icon={hc.icon} />
                        {hc.label && <span>{hc.label}</span>}
                      </span>
                    ) : (
                      hc.label
                    )}
                  </th>
                ))}
              </tr>
            </thead>
          )}
          <tbody>
            {meta.rows.map((row) => {
              if (row.kind === 'divider') {
                return (
                  <tr key={row.id} className="rg-divider-row" aria-hidden="true">
                    <td colSpan={totalColSpan}>
                      <div className="rg-divider-line" />
                    </td>
                  </tr>
                );
              }

              if (row.kind === 'section') {
                return (
                  <tr key={row.id} className="rg-section-row">
                    <td colSpan={totalColSpan}>{row.label}</td>
                  </tr>
                );
              }

              const rowColSpan = row.cells.reduce(
                (sum, c) => sum + (c.colSpan ?? 1),
                0
              );
              const trailingEmptyCount = Math.max(0, meta.maxColumns - rowColSpan);
              const nameCss = toCssStyle(row.nameStyle);
              const indentPx = row.indentLevel ? row.indentLevel * 14 : 0;

              return (
                <tr key={row.id}>
                  {meta.showDeviceNames && (
                    <td
                      className="rg-name-cell"
                      style={{
                        paddingLeft: indentPx > 0 ? `${10 + indentPx}px` : undefined,
                      }}
                    >
                      <span className="rg-name-inner">
                        {row.nameIcon && <FhemIcon icon={row.nameIcon} />}
                        {row.existsInStore && row.deviceName && onInspect ? (
                          <button
                            type="button"
                            className={`rg-device-link ${row.indentLevel ? 'is-indented' : ''}`}
                            style={{
                              ...nameCss,
                              fontWeight:
                                nameCss?.fontWeight ??
                                (row.isBold
                                  ? 700
                                  : row.indentLevel
                                    ? 500
                                    : 600),
                            }}
                            onClick={() => onInspect(row.deviceName!)}
                            title={`Inspect ${row.deviceName}`}
                          >
                            {row.label}
                          </button>
                        ) : (
                          <span
                            className="rg-device-label"
                            style={nameCss}
                          >
                            {row.label}
                          </span>
                        )}
                      </span>
                    </td>
                  )}

                  {row.cells.map((cell) => {
                    const defaultAlign = cell.icon || cell.select
                      ? 'center'
                      : !meta.showDeviceNames && row.cells.length === 1
                        ? 'left'
                        : 'right';
                    return (
                      <td
                        key={cell.key}
                        colSpan={cell.colSpan && cell.colSpan > 1 ? cell.colSpan : undefined}
                        className={`rg-value-cell ${cell.icon ? 'is-icon-cell' : ''}`}
                        style={{
                          textAlign: cell.style?.textAlign ?? defaultAlign,
                        }}
                      >
                        {renderCellContent(cell)}
                      </td>
                    );
                  })}

                  {trailingEmptyCount > 0 && (
                    <td
                      colSpan={trailingEmptyCount > 1 ? trailingEmptyCount : undefined}
                      className="rg-value-cell"
                    />
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {canUseMobileCards && (
        <div className="rg-mobile-cards" aria-label={`${device.alias} (mobile view)`}>
          {meta.rows.map((row) => {
            if (row.kind === 'divider') {
              return (
                <div key={row.id} className="rg-mobile-divider" aria-hidden="true" />
              );
            }

            if (row.kind === 'section') {
              return (
                <div key={row.id} className="rg-mobile-section">
                  {row.label}
                </div>
              );
            }

            const fields = buildReadingsGroupMobileFields(row, valueColumnLabels);
            const nameCss = toCssStyle(row.nameStyle);

            // For `nonames` tables whose first cell is a pure static text label,
            // promote that label to the mobile card header cleanly.
            const firstIsStaticTitle =
              !meta.showDeviceNames &&
              fields.length > 1 &&
              Boolean(fields[0].cell.isStatic) &&
              !fields[0].cell.icon &&
              !fields[0].cell.command &&
              !fields[0].cell.select &&
              fields[0].cell.displayValue.trim().length > 0;

            const cardTitleText = firstIsStaticTitle
              ? fields[0].cell.displayValue
              : null;
            const displayFields = firstIsStaticTitle ? fields.slice(1) : fields;

            if (!meta.showDeviceNames && !cardTitleText && displayFields.length === 0) {
              return null;
            }

            return (
              <div
                key={row.id}
                className={`rg-mobile-card${row.indentLevel ? ' is-indented' : ''}`}
              >
                {meta.showDeviceNames ? (
                  <div className="rg-mobile-card-head">
                    <span className="rg-name-inner">
                      {row.nameIcon && <FhemIcon icon={row.nameIcon} />}
                      {row.existsInStore && row.deviceName && onInspect ? (
                        <button
                          type="button"
                          className={`rg-device-link ${row.indentLevel ? 'is-indented' : ''}`}
                          style={{
                            ...nameCss,
                            fontWeight:
                              nameCss?.fontWeight ??
                              (row.isBold
                                ? 700
                                : row.indentLevel
                                  ? 500
                                  : 600),
                          }}
                          onClick={() => onInspect(row.deviceName!)}
                          title={`Inspect ${row.deviceName}`}
                        >
                          {row.label}
                        </button>
                      ) : (
                        <span className="rg-device-label" style={nameCss}>
                          {row.label}
                        </span>
                      )}
                    </span>
                  </div>
                ) : cardTitleText ? (
                  <div className="rg-mobile-card-head">
                    <span className="rg-device-label">{cardTitleText}</span>
                  </div>
                ) : null}

                {displayFields.length > 0 && (
                  <div className="rg-mobile-grid">
                    {displayFields.map((field) => {
                      const isWide =
                        displayFields.length === 1 ||
                        (!field.cell.icon &&
                          !field.cell.select &&
                          field.cell.displayValue.length > 18);
                      return (
                        <div
                          key={field.key}
                          className={`rg-mobile-field${isWide ? ' is-wide' : ''}`}
                        >
                          {field.label && (
                            <span className="rg-mobile-key">{field.label}</span>
                          )}
                          <div className="rg-mobile-val">
                            {renderCellContent(field.cell)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {(meta.matchedDeviceCount > 0 || canUseMobileCards) && (
        <div className="rg-footer tabular">
          <div className="rg-footer-meta">
            {meta.matchedDeviceCount > 0 && (
              <span>
                {meta.matchedDeviceCount} device
                {meta.matchedDeviceCount === 1 ? '' : 's'}
              </span>
            )}
            {meta.maxColumns > 0 && (
              <span
                className="rg-def-hint"
                title={meta.rawDef ? `DEF: ${meta.rawDef}` : undefined}
              >
                {meta.maxColumns} col{meta.maxColumns === 1 ? '' : 's'}
              </span>
            )}
          </div>

          {canUseMobileCards && (
            <button
              type="button"
              className="rg-view-toggle"
              onClick={() =>
                setMobileLayout((prev) => (prev === 'cards' ? 'table' : 'cards'))
              }
              title={
                mobileLayout === 'cards'
                  ? 'Switch to scrollable table layout'
                  : 'Switch to mobile card layout'
              }
              aria-pressed={mobileLayout === 'table'}
            >
              {mobileLayout === 'cards' ? (
                <>
                  <Table2 size={12} />
                  <span>Table</span>
                </>
              ) : (
                <>
                  <LayoutList size={12} />
                  <span>Cards</span>
                </>
              )}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
