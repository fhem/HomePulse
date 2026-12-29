import {
  Bed,
  Home,
  LogOut,
  MapPin,
  Moon,
  Plane,
  Sunrise,
  User,
  Users,
} from 'lucide-react';
import { getPresenceMeta } from '../../../lib/fhem/widgetMapper';
import type { FhemDevice } from '../../../types/fhem';

interface PresenceWidgetProps {
  device: FhemDevice;
  onCommand: (device: string, command: string, value: string) => void;
}

interface StateVisual {
  label: string;
  pillClass: string;
  chipTone: string;
}

const STATE_VISUALS: Record<string, StateVisual> = {
  home: { label: 'Home', pillClass: 'pill-good', chipTone: 'tone-home' },
  gotosleep: { label: 'Go to sleep', pillClass: 'pill-accent', chipTone: 'tone-sleep' },
  asleep: { label: 'Asleep', pillClass: 'pill-accent', chipTone: 'tone-sleep' },
  awoken: { label: 'Awoken', pillClass: 'pill-warn', chipTone: 'tone-awoken' },
  absent: { label: 'Absent', pillClass: '', chipTone: 'tone-away' },
  gone: { label: 'Gone', pillClass: '', chipTone: 'tone-away' },
};

function renderStateIcon(state: string, size = 13) {
  switch (state.toLowerCase()) {
    case 'home':
      return <Home size={size} />;
    case 'gotosleep':
      return <Moon size={size} />;
    case 'asleep':
      return <Bed size={size} />;
    case 'awoken':
      return <Sunrise size={size} />;
    case 'absent':
      return <LogOut size={size} />;
    case 'gone':
      return <Plane size={size} />;
    default:
      return <User size={size} />;
  }
}

function getStateVisual(state: string): StateVisual {
  return (
    STATE_VISUALS[state.toLowerCase()] ?? {
      label: state,
      pillClass: '',
      chipTone: 'tone-away',
    }
  );
}

export function PresenceWidget({ device, onCommand }: PresenceWidgetProps) {
  const meta = getPresenceMeta(device);
  const currentKey = meta.state.toLowerCase();
  const currentVisual = getStateVisual(meta.state);

  const groupParts: string[] = [];
  if (meta.isGroup) {
    if (meta.residentsHome !== null) groupParts.push(`Home ${meta.residentsHome}`);
    if (meta.residentsAsleep !== null && meta.residentsAsleep > 0) {
      groupParts.push(`Asleep ${meta.residentsAsleep}`);
    }
    if (meta.residentsAbsent !== null) groupParts.push(`Absent ${meta.residentsAbsent}`);
  }

  return (
    <div className="presence-widget">
      <div className="presence-status-row">
        <span
          className={`pill ${currentVisual.pillClass}`}
          style={{ fontWeight: 600 }}
        >
          {renderStateIcon(currentKey, 13)}
          {currentVisual.label}
        </span>

        {meta.isGroup &&
        meta.residentsTotal !== null &&
        meta.residentsPresent !== null ? (
          <span className="presence-meta-pill tabular">
            <Users size={13} />
            {meta.residentsPresent}/{meta.residentsTotal} present
          </span>
        ) : meta.location && meta.location.toLowerCase() !== currentKey ? (
          <span className="presence-meta-pill">
            <MapPin size={13} />
            {meta.location}
          </span>
        ) : null}
      </div>

      <div
        className="presence-state-grid"
        role="group"
        aria-label={`Presence state for ${device.alias}`}
      >
        {meta.states.map((stateOption) => {
          const optKey = stateOption.toLowerCase();
          const visual = getStateVisual(stateOption);
          const isSelected = currentKey === optKey;

          return (
            <button
              key={stateOption}
              type="button"
              aria-pressed={isSelected}
              title={`Set ${device.alias} to ${stateOption}`}
              className={`presence-btn ${isSelected ? `active ${visual.chipTone}` : ''}`}
              onClick={() => onCommand(device.name, 'state', stateOption)}
            >
              {renderStateIcon(optKey, 13)}
              <span>{visual.label}</span>
            </button>
          );
        })}
      </div>

      {(groupParts.length > 0 || meta.mood) && (
        <div className="presence-footnote tabular">
          {groupParts.length > 0 && <span>{groupParts.join(' · ')}</span>}
          {meta.mood && <span>Mood: {meta.mood}</span>}
        </div>
      )}
    </div>
  );
}
