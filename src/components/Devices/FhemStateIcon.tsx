import {
  AlertTriangle,
  CheckCircle2,
  DoorClosed,
  DoorOpen,
  Droplets,
  Lightbulb,
  Lock,
  Power,
  Thermometer,
  Unlock,
  Wind,
  Zap,
} from 'lucide-react';
import type { ResolvedDevStateIcon } from '../../lib/fhem/readingsGroup';

interface IconSvgProps {
  size?: number;
  color?: string;
  className?: string;
}

/** Crisp vector glyph for FHEM's `scene_dishwasher` icon. */
export function DishwasherIcon({ size = 22, color, className }: IconSvgProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={color ? { color } : undefined}
      aria-hidden="true"
    >
      <rect x="3" y="2.5" width="18" height="19" rx="2.5" />
      <line x1="3" y1="7.5" x2="21" y2="7.5" />
      <line x1="6.5" y1="5" x2="10.5" y2="5" />
      <circle cx="15" cy="5" r="0.6" fill="currentColor" stroke="none" />
      <circle cx="17.5" cy="5" r="0.6" fill="currentColor" stroke="none" />
      <line x1="6.5" y1="18" x2="17.5" y2="18" />
      <path d="M8.5 18v-5.5a2 2 0 0 1 2-2h0" />
      <path d="M12 18v-5.5a2 2 0 0 1 2-2h0" />
      <path d="M15.5 18v-5.5" />
      <path d="M8 14.5h8" opacity="0.6" />
    </svg>
  );
}

/** Crisp vector glyph for FHEM's `scene_washing_machine` icon. */
export function WashingMachineIcon({
  size = 22,
  color,
  className,
}: IconSvgProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={color ? { color } : undefined}
      aria-hidden="true"
    >
      <rect x="3" y="2.5" width="18" height="19" rx="2.5" />
      <line x1="3" y1="7.5" x2="21" y2="7.5" />
      <line x1="6.5" y1="5" x2="10" y2="5" />
      <circle cx="15" cy="5" r="0.6" fill="currentColor" stroke="none" />
      <circle cx="17.5" cy="5" r="0.6" fill="currentColor" stroke="none" />
      <circle cx="12" cy="14.5" r="4.6" />
      <path d="M8.4 15.2c1.1-.8 2.2-.8 3.3 0s2.2.8 3.9 0" />
    </svg>
  );
}

/** Crisp vector glyph for FHEM's `Ventilator_wind` / drying airflow icon. */
export function VentilatorWindIcon({
  size = 22,
  color,
  className,
}: IconSvgProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={color ? { color } : undefined}
      aria-hidden="true"
    >
      <circle cx="9.5" cy="12" r="1.5" />
      <path d="M9.5 10.5C9.5 7.4 11.4 5.5 13 6.3c1.3.7.5 3.1-2.1 4.4" />
      <path d="M8.1 12.6C5.3 13.7 4 11.6 5.1 10.2c.9-1.2 3.1-.3 3.9 1.7" />
      <path d="M10.4 13.2c1.3 2.7-.6 4.7-2.2 3.9-1.3-.7-.4-3.1 1.6-4.1" />
      <path d="M15.5 8.5h4.2a1.3 1.3 0 1 0-1.3-1.3" />
      <path d="M15.5 12h5.2" />
      <path d="M15.5 15.5h3.6a1.3 1.3 0 1 1-1.3 1.3" />
    </svg>
  );
}

interface FhemStateIconProps {
  icon: ResolvedDevStateIcon;
  size?: number;
  animate?: boolean;
}

/**
 * Renders a resolved FHEM `devStateIcon` (such as `scene_dishwasher@orange`,
 * `Ventilator_wind@darkyellow`, `scene_washing_machine@green`, etc.) using
 * crisp inline SVGs and theme-aware accent colors.
 */
export function FhemStateIcon({
  icon,
  size = 22,
  animate = false,
}: FhemStateIconProps) {
  const lower = icon.name.trim().toLowerCase();
  const color = icon.color;

  if (lower.includes('dishwasher') || lower.includes('geschirrsp')) {
    return <DishwasherIcon size={size} color={color} />;
  }

  if (
    lower.includes('washing_machine') ||
    lower.includes('washingmachine') ||
    lower.includes('waschmaschine') ||
    lower.includes('scene_laundry')
  ) {
    return <WashingMachineIcon size={size} color={color} />;
  }

  if (
    lower.includes('ventilator') ||
    lower.includes('trockner') ||
    lower.includes('dryer')
  ) {
    return (
      <VentilatorWindIcon
        size={size}
        color={color}
        className={animate ? 'sensor-icon-breeze' : undefined}
      />
    );
  }

  if (lower.includes('wind') || lower.includes('air') || lower.includes('fan')) {
    return (
      <Wind
        size={size}
        style={color ? { color } : undefined}
        className={animate ? 'sensor-icon-breeze' : undefined}
      />
    );
  }

  if (lower.includes('light') || lower.includes('lamp') || lower.includes('li_wht')) {
    return <Lightbulb size={size} style={color ? { color } : undefined} />;
  }

  if (lower.includes('power') || lower.includes('energy') || lower.includes('strom')) {
    return <Zap size={size} style={color ? { color } : undefined} />;
  }

  if (lower.includes('water') || lower.includes('wasser') || lower.includes('humidity')) {
    return <Droplets size={size} style={color ? { color } : undefined} />;
  }

  if (lower.includes('heating') || lower.includes('temp_')) {
    return <Thermometer size={size} style={color ? { color } : undefined} />;
  }

  if (lower.includes('locked')) {
    return <Lock size={size} style={color ? { color } : undefined} />;
  }

  if (lower.includes('unlocked') || lower.includes('secur_open')) {
    return <Unlock size={size} style={color ? { color } : undefined} />;
  }

  if (lower.includes('window') || lower.includes('door') || lower.includes('fts_')) {
    return lower.includes('open') || lower.includes('tilt') ? (
      <DoorOpen size={size} style={color ? { color } : undefined} />
    ) : (
      <DoorClosed size={size} style={color ? { color } : undefined} />
    );
  }

  if (lower.includes('ok') || lower.includes('check')) {
    return <CheckCircle2 size={size} style={color ? { color } : undefined} />;
  }

  if (lower.includes('warn') || lower.includes('alarm') || lower.includes('error')) {
    return <AlertTriangle size={size} style={color ? { color } : undefined} />;
  }

  return <Power size={size} style={color ? { color } : undefined} />;
}
