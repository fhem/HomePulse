import {
  Activity,
  DoorClosed,
  DoorOpen,
  Droplets,
  Moon,
  Power,
  Sun,
  Wind,
} from 'lucide-react';
import { resolveDevStateIcon } from '../../../lib/fhem/readingsGroup';
import {
  getSensorMeta,
  type SensorContactState,
} from '../../../lib/fhem/widgetMapper';
import { useSettingsStore } from '../../../store/useSettingsStore';
import type { FhemDevice } from '../../../types/fhem';
import {
  DishwasherIcon,
  FhemStateIcon,
  WashingMachineIcon,
} from '../FhemStateIcon';

interface SensorWidgetProps {
  device: FhemDevice;
}

function WindowContactIcon({ state }: { state: SensorContactState }) {
  if (state === 'open') {
    return (
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <path d="M12 3v18" strokeDasharray="2 2" opacity="0.45" />
        <path d="M12 3l6 3v12l-6 3" fill="currentColor" fillOpacity="0.16" />
        <line x1="8" y1="12" x2="8" y2="12.01" />
      </svg>
    );
  }

  if (state === 'tilted') {
    return (
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <path d="M5 20L8 6h8l3 14" fill="currentColor" fillOpacity="0.14" />
        <line x1="12" y1="6" x2="12" y2="20" opacity="0.55" />
      </svg>
    );
  }

  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <line x1="12" y1="3" x2="12" y2="21" />
      <line x1="3" y1="12" x2="21" y2="12" />
    </svg>
  );
}

export function SensorWidget({ device }: SensorWidgetProps) {
  const sensorKindOverride = useSettingsStore(
    (s) => s.sensorKindOverrides[device.name]
  );
  const sensorEnergyReadingOverride = useSettingsStore(
    (s) => s.sensorEnergyReadingOverrides[device.name]
  );
  const meta = getSensorMeta(
    device,
    sensorKindOverride,
    sensorEnergyReadingOverride
  );
  const devIcon =
    meta.kind === 'appliance' ? resolveDevStateIcon(device) : null;

  if (meta.kind === 'generic') {
    return (
      <div className={`sensor-metrics ${meta.metrics.length === 1 ? 'single' : ''}`}>
        {meta.metrics.map((metric) => {
          const toneClass =
            metric.tone && metric.tone !== 'default' ? `tone-${metric.tone}` : '';
          return (
            <div
              key={`${metric.kind}:${metric.key}`}
              className="metric-box"
              title={`Reading: ${metric.key}`}
            >
              <div className="metric-label">
                <span>{metric.label}</span>
                {metric.sublabel && (
                  <span className="metric-sublabel">{metric.sublabel}</span>
                )}
              </div>
              <div className={`metric-val tabular ${toneClass}`}>
                {metric.value}
                {metric.unit && <span className="metric-unit">{metric.unit}</span>}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  let badgeToneClass = 'tone-idle';
  if (meta.kind === 'brightness') {
    if (meta.luxValue !== null && meta.luxValue >= 300) {
      badgeToneClass = 'tone-sun';
    } else if (meta.luxValue !== null && meta.luxValue >= 50) {
      badgeToneClass = 'tone-sun-dim';
    } else {
      badgeToneClass = 'tone-idle';
    }
  } else if (meta.kind === 'motion') {
    badgeToneClass = meta.motionActive ? 'tone-motion-active' : 'tone-idle';
  } else if (meta.kind === 'door' || meta.kind === 'window') {
    if (meta.contactState === 'open') {
      badgeToneClass = 'tone-warn';
    } else if (meta.contactState === 'tilted') {
      badgeToneClass = 'tone-tilted';
    } else if (meta.contactState === 'closed') {
      badgeToneClass = 'tone-good';
    }
  } else if (meta.kind === 'water') {
    if (meta.waterState === 'wet') {
      badgeToneClass = 'tone-alert';
    } else if (meta.waterState === 'damp') {
      badgeToneClass = 'tone-warn';
    } else if (meta.waterState === 'dry') {
      badgeToneClass = 'tone-good';
    }
  } else if (meta.kind === 'appliance') {
    if (meta.appliancePhase === 'dry') {
      badgeToneClass = 'tone-dry';
    } else if (meta.appliancePhase === 'on') {
      badgeToneClass = 'tone-warn';
    } else if (
      meta.appliancePhase === 'off' ||
      devIcon?.color === 'var(--accent-emerald)'
    ) {
      badgeToneClass = 'tone-good';
    }
  }

  const applianceBadgeStyle =
    meta.kind === 'appliance' && devIcon?.color
      ? {
          color: devIcon.color,
          borderColor: `color-mix(in srgb, ${devIcon.color} 44%, transparent)`,
          background: `color-mix(in srgb, ${devIcon.color} 15%, transparent)`,
        }
      : undefined;

  const valueToneClass =
    meta.kind === 'appliance' && meta.appliancePhase === 'dry'
      ? 'tone-dry'
      : meta.tone && meta.tone !== 'default'
        ? `tone-${meta.tone}`
        : '';

  const renderApplianceFallbackIcon = () => {
    if (meta.appliancePhase === 'dry') {
      return <Wind size={21} className="sensor-icon-breeze" />;
    }
    const hint = `${meta.applianceSubtitle || ''} ${device.group} ${device.alias} ${device.name}`.toLowerCase();
    if (hint.includes('dishwasher') || hint.includes('geschirrsp')) {
      return <DishwasherIcon size={22} />;
    }
    if (hint.includes('washing') || hint.includes('waschmasch')) {
      return <WashingMachineIcon size={22} />;
    }
    return <Power size={21} />;
  };

  return (
    <div
      className="sensor-specialized"
      data-sensor-kind={meta.kind}
      data-appliance-phase={
        meta.kind === 'appliance' ? meta.appliancePhase : undefined
      }
    >
      <div className="sensor-hero">
        <div
          className={`sensor-icon-badge ${badgeToneClass}`}
          style={applianceBadgeStyle}
          title={
            devIcon
              ? `${devIcon.name}${devIcon.rawColor ? `@${devIcon.rawColor}` : ''}`
              : undefined
          }
          aria-hidden="true"
        >
          {meta.kind === 'brightness' &&
            (meta.luxValue !== null && meta.luxValue < 5 ? (
              <Moon size={20} />
            ) : (
              <Sun size={22} />
            ))}
          {meta.kind === 'motion' && <Activity size={22} />}
          {meta.kind === 'door' &&
            (meta.contactState === 'open' || meta.contactState === 'tilted' ? (
              <DoorOpen size={22} />
            ) : (
              <DoorClosed size={22} />
            ))}
          {meta.kind === 'window' && (
            <WindowContactIcon state={meta.contactState} />
          )}
          {meta.kind === 'water' && <Droplets size={22} />}
          {meta.kind === 'appliance' &&
            (devIcon ? (
              <FhemStateIcon
                icon={devIcon}
                size={22}
                animate={meta.appliancePhase === 'dry'}
              />
            ) : (
              renderApplianceFallbackIcon()
            ))}
        </div>

        <div className="sensor-hero-body">
          <div className="sensor-hero-value-row">
            <span className={`sensor-hero-val tabular ${valueToneClass}`}>
              {meta.primaryValue}
              {meta.primaryUnit && (
                <span className="sensor-hero-unit">{meta.primaryUnit}</span>
              )}
            </span>

            {meta.kind === 'brightness' && meta.luxLevelLabel && (
              <span className={`sensor-level-badge ${badgeToneClass}`}>
                {meta.luxLevelLabel}
              </span>
            )}
            {meta.kind === 'water' && meta.waterState !== 'unknown' && (
              <span className={`sensor-level-badge ${badgeToneClass}`}>
                {meta.waterState === 'wet'
                  ? 'Alarm'
                  : meta.waterState === 'damp'
                    ? 'Moisture'
                    : 'OK'}
              </span>
            )}
            {meta.kind === 'appliance' && meta.applianceStateLabel && (
              <span className={`sensor-level-badge ${badgeToneClass}`}>
                {meta.applianceStateLabel}
              </span>
            )}
          </div>
          <div className="sensor-hero-sub">
            {meta.kind === 'appliance' && meta.applianceSubtitle
              ? meta.applianceSubtitle
              : meta.kindLabel}
          </div>
        </div>
      </div>

      {meta.kind === 'appliance' && meta.applianceHasDryState && (
        <div
          className="sensor-phase-bar"
          role="status"
          aria-label={`${device.alias} operating phases`}
        >
          <span
            className={`sensor-phase-step step-off ${
              meta.appliancePhase === 'off' ? 'is-current' : ''
            }`}
          >
            Off
          </span>
          <span
            className={`sensor-phase-step step-on ${
              meta.appliancePhase === 'on' ? 'is-current' : ''
            }`}
          >
            On
          </span>
          <span
            className={`sensor-phase-step step-dry ${
              meta.appliancePhase === 'dry' ? 'is-current' : ''
            }`}
          >
            Dry
          </span>
        </div>
      )}

      {meta.kind === 'brightness' && (
        <div className="sensor-lux-meter" aria-label={`Illuminance level ${meta.luxBarPercent}%`}>
          <div className="sensor-lux-track">
            <div
              className={`sensor-lux-fill ${badgeToneClass}`}
              style={{ width: `${meta.luxBarPercent}%` }}
            />
          </div>
          <div className="sensor-lux-scale tabular">
            <span>0</span>
            <span>100</span>
            <span>1k</span>
            <span>10k+ lx</span>
          </div>
        </div>
      )}

      {meta.secondaryMetrics.length > 0 && (
        <div className="sensor-secondary-row">
          {meta.secondaryMetrics.map((metric) => {
            const chipTone =
              metric.tone && metric.tone !== 'default' ? `tone-${metric.tone}` : '';
            return (
              <div
                key={`${metric.kind}:${metric.key}`}
                className="sensor-secondary-chip"
                title={`Reading: ${metric.key}`}
              >
                <span className="sensor-secondary-key">
                  {metric.label}
                  {metric.sublabel ? ` (${metric.sublabel})` : ''}
                </span>
                <span className={`sensor-secondary-val tabular ${chipTone}`}>
                  {metric.value}
                  {metric.unit ? ` ${metric.unit}` : ''}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
