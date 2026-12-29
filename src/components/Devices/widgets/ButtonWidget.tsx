import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CircleDot,
  Loader2,
  Play,
  Power,
  RotateCcw,
  Square,
} from 'lucide-react';
import {
  getButtonMeta,
  resolveButtonDisplayMode,
  type ButtonAction,
} from '../../../lib/fhem/widgetMapper';
import { useDeviceStore } from '../../../store/useDeviceStore';
import { useSettingsStore } from '../../../store/useSettingsStore';
import type { DeviceCommandFeedback, FhemDevice } from '../../../types/fhem';

interface ButtonWidgetProps {
  device: FhemDevice;
  onCommand: (device: string, command: string, value: string) => void;
}

function getFeedbackVisual(feedback: DeviceCommandFeedback | undefined) {
  if (!feedback) return null;
  switch (feedback.status) {
    case 'sending':
      return {
        className: 'is-sending',
        label: 'Sending…',
        shortLabel: 'Sending…',
        title: `Sending "${feedback.value}" via MQTT…`,
        icon: <Loader2 size={16} className="spin" />,
        smallIcon: <Loader2 size={12} className="spin" />,
      };
    case 'sent':
      return {
        className: 'is-triggered',
        label: 'Sent to broker',
        shortLabel: 'Sent',
        title: `MQTT broker confirmed receipt of "${feedback.value}" (QoS 1)`,
        icon: <Check size={16} />,
        smallIcon: <Check size={12} />,
      };
    case 'confirmed':
      return {
        className: 'is-confirmed',
        label: 'FHEM confirmed',
        shortLabel: 'Confirmed',
        title: `FHEM echoed status update after "${feedback.value}"`,
        icon: <CheckCircle2 size={16} />,
        smallIcon: <CheckCircle2 size={12} />,
      };
    case 'failed':
      return {
        className: 'is-failed',
        label: feedback.error?.includes('not connected')
          ? 'Not connected'
          : 'Send failed',
        shortLabel: 'Failed',
        title: feedback.error || 'Command could not be transmitted to FHEM',
        icon: <AlertTriangle size={16} />,
        smallIcon: <AlertTriangle size={12} />,
      };
  }
}

export function ButtonWidget({ device, onCommand }: ButtonWidgetProps) {
  const buttonModeDefault = useSettingsStore((s) => s.buttonModeDefault);
  const buttonModeOverride = useSettingsStore(
    (s) => s.buttonModeOverrides[device.name]
  );
  const commandFeedback = useDeviceStore(
    (s) => s.commandFeedback[device.name]
  );

  const displayMode = resolveButtonDisplayMode(
    device.name,
    buttonModeDefault,
    buttonModeOverride ? { [device.name]: buttonModeOverride } : undefined
  );

  const meta = getButtonMeta(device);
  const fb = getFeedbackVisual(commandFeedback);

  const isResetLikeAction = (value: string): boolean =>
    ['reset', 'reboot', 'restart', 'reload', 'reconnect', 'reopen'].includes(
      value.trim().toLowerCase()
    );

  const isStopLikeAction = (value: string): boolean =>
    ['stop', 'halt'].includes(value.trim().toLowerCase());

  const fireAction = (action: ButtonAction) => {
    onCommand(device.name, action.command, action.value);
  };

  const matchesFeedback = (action: ButtonAction): boolean =>
    Boolean(
      commandFeedback &&
        commandFeedback.command === action.command &&
        commandFeedback.value === action.value
    );

  if (displayMode === 'press') {
    const action = meta.pressAction;

    return (
      <div className="button-widget" data-button-mode="press">
        <button
          type="button"
          className={`button-hero-btn button-press-btn ${fb ? fb.className : ''}`}
          onClick={() => fireAction(action)}
          title={fb ? fb.title : `Press ${device.alias} (sends "${action.value}")`}
          aria-live="polite"
        >
          <span className="button-hero-icon" aria-hidden="true">
            {fb ? fb.icon : <CircleDot size={17} />}
          </span>
          <span className="button-hero-label">
            {fb ? fb.label : 'Press'}
          </span>
        </button>
      </div>
    );
  }

  if (displayMode === 'toggle') {
    const action = meta.toggleAction;
    const isToggleOn = meta.isBinary && meta.isOn;

    return (
      <div className="button-widget" data-button-mode="toggle">
        <button
          type="button"
          className={`button-hero-btn button-toggle-btn ${
            isToggleOn ? 'is-on' : ''
          } ${fb ? fb.className : ''}`}
          aria-pressed={meta.isBinary ? meta.isOn : undefined}
          onClick={() => fireAction(action)}
          title={fb ? fb.title : `Send "${action.value}" to ${device.alias}`}
          aria-live="polite"
        >
          <span className="button-toggle-main">
            <span className="button-hero-icon" aria-hidden="true">
              {fb ? (
                fb.icon
              ) : meta.isBinary ? (
                <Power size={17} />
              ) : isResetLikeAction(action.value) ? (
                <RotateCcw size={16} />
              ) : (
                <CircleDot size={16} />
              )}
            </span>
            <span className="button-hero-label">
              {fb ? fb.label : meta.toggleLabel}
            </span>
          </span>
          {!fb && (
            <span className="button-toggle-hint">
              {meta.isBinary
                ? meta.isOn
                  ? 'Tap to turn off'
                  : 'Tap to turn on'
                : meta.actions.length >= 2
                  ? `Next: ${action.label}`
                  : 'Tap to trigger'}
            </span>
          )}
        </button>

        {!meta.isBinary && meta.stateValue && (
          <div className="button-status-line">
            <span className="button-status-key">Last state</span>
            <span className="button-status-val mono" title={meta.stateValue}>
              {meta.stateValue}
            </span>
          </div>
        )}
      </div>
    );
  }

  const isSingle = meta.actions.length === 1;
  const primary = meta.actions[0];

  return (
    <div className="button-widget" data-button-mode="actions">
      {isSingle && primary ? (
        <button
          type="button"
          className={`button-hero-btn ${fb ? fb.className : ''}`}
          onClick={() => fireAction(primary)}
          title={fb ? fb.title : `Send "${primary.value}" to ${device.alias}`}
          aria-live="polite"
        >
          <span className="button-hero-icon" aria-hidden="true">
            {fb ? (
              fb.icon
            ) : isResetLikeAction(primary.value) ? (
              <RotateCcw size={16} />
            ) : (
              <CircleDot size={16} />
            )}
          </span>
          <span className="button-hero-label">
            {fb ? fb.label : primary.label}
          </span>
        </button>
      ) : (
        <div
          className={`button-pad-grid ${
            meta.actions.length >= 5 ? 'is-dense' : ''
          }`}
          role="group"
          aria-label={`${device.alias} actions`}
        >
          {meta.actions.map((action) => {
            const actionFb = fb && matchesFeedback(action) ? fb : null;
            return (
              <button
                key={action.id}
                type="button"
                className={`button-pad-btn ${action.isActive ? 'is-active' : ''} ${
                  actionFb ? actionFb.className : ''
                }`}
                onClick={() => fireAction(action)}
                title={
                  actionFb
                    ? actionFb.title
                    : `Send "${action.value}" to ${device.alias}`
                }
              >
                {actionFb ? (
                  actionFb.smallIcon
                ) : isResetLikeAction(action.value) ? (
                  <RotateCcw size={11} />
                ) : isStopLikeAction(action.value) ? (
                  <Square size={10} />
                ) : (
                  <Play size={11} />
                )}
                <span className="button-pad-label">
                  {actionFb ? actionFb.shortLabel : action.label}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {meta.stateValue && (
        <div className="button-status-line">
          <span className="button-status-key">Last state</span>
          <span className="button-status-val mono" title={meta.stateValue}>
            {meta.stateValue}
          </span>
        </div>
      )}
    </div>
  );
}
