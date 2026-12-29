import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Moon,
  Power,
  Save,
  Sparkles,
  Sun,
  Sunset,
  Tv,
} from 'lucide-react';
import {
  classifyLightSceneTone,
  getLightSceneMeta,
  type LightSceneEntry,
  type LightSceneTone,
} from '../../../lib/fhem/widgetMapper';
import { useDeviceStore } from '../../../store/useDeviceStore';
import type { FhemDevice } from '../../../types/fhem';

interface LightSceneWidgetProps {
  device: FhemDevice;
  readOnlyConfig?: boolean;
  onCommand: (device: string, command: string, value: string) => void;
  onInspect?: (deviceName: string) => void;
}

function SceneToneIcon({
  tone,
  size = 14,
}: {
  tone: LightSceneTone;
  size?: number;
}) {
  switch (tone) {
    case 'off':
      return <Power size={size} />;
    case 'warm':
      return <Sunset size={size} />;
    case 'cinema':
      return <Tv size={size} />;
    case 'bright':
      return <Sun size={size} />;
    case 'night':
      return <Moon size={size} />;
    default:
      return <Sparkles size={size} />;
  }
}

export function LightSceneWidget({
  device,
  readOnlyConfig = false,
  onCommand,
  onInspect,
}: LightSceneWidgetProps) {
  const allDevices = useDeviceStore((s) => s.devices);
  const commandFeedback = useDeviceStore(
    (s) => s.commandFeedback[device.name]
  );
  const meta = getLightSceneMeta(device, allDevices);

  const [showSave, setShowSave] = useState(false);
  const [saveSceneName, setSaveSceneName] = useState('');

  const heroTone: LightSceneTone = meta.activeScene
    ? classifyLightSceneTone(meta.activeScene)
    : 'off';

  const handleSelectScene = (scene: LightSceneEntry) => {
    onCommand(device.name, meta.sceneCommand, scene.name);
  };

  const handleStepScene = (direction: -1 | 1) => {
    if (direction === -1 && meta.prevCommand) {
      onCommand(device.name, 'state', meta.prevCommand);
      return;
    }
    if (direction === 1 && meta.nextCommand) {
      onCommand(device.name, 'state', meta.nextCommand);
      return;
    }
    if (meta.scenes.length < 2) return;
    const baseIdx = meta.activeSceneIndex >= 0 ? meta.activeSceneIndex : 0;
    const nextIdx =
      (baseIdx + direction + meta.scenes.length) % meta.scenes.length;
    const target = meta.scenes[nextIdx];
    if (target) {
      onCommand(device.name, meta.sceneCommand, target.name);
    }
  };

  const handleToggleSave = () => {
    setShowSave((prev) => {
      const opening = !prev;
      if (opening && !saveSceneName && meta.activeScene) {
        setSaveSceneName(meta.activeScene);
      }
      return opening;
    });
  };

  const handleSaveSubmit = (e: FormEvent) => {
    e.preventDefault();
    const target = saveSceneName.trim();
    if (!target || !meta.saveCommand) return;
    onCommand(device.name, meta.saveCommand, target);
    setShowSave(false);
  };

  const canSave = !readOnlyConfig && meta.supportsSave;
  const showFooterActions = canSave || meta.supportsAllOff;

  return (
    <div
      className="lightscene-widget"
      data-scene-tone={heroTone}
      data-active-scene={meta.activeScene ?? ''}
    >
      {/* Active Scene Hero + Prev/Next Cycling */}
      <div className="lightscene-hero">
        <div
          className={`lightscene-icon-badge tone-${heroTone}`}
          aria-hidden="true"
        >
          <SceneToneIcon tone={heroTone} size={20} />
        </div>

        <div className="lightscene-hero-body">
          <div
            className="lightscene-active-name"
            title={meta.activeSceneLabel}
          >
            {meta.activeSceneLabel}
          </div>
          <div className="lightscene-sub">
            {meta.members.length > 0 ? (
              <span className="tabular">
                {meta.membersOnCount} / {meta.members.length} lights on
              </span>
            ) : (
              <span className="tabular">
                {meta.scenes.length}{' '}
                {meta.scenes.length === 1 ? 'scene' : 'scenes'}
              </span>
            )}
            {meta.followDevices && (
              <span className="lightscene-follow-tag">Follow</span>
            )}
          </div>
        </div>

        {meta.supportsNextPrev && (
          <div
            className="lightscene-step-group"
            role="group"
            aria-label={`Cycle ${device.alias} scenes`}
          >
            <button
              type="button"
              className="lightscene-step-btn"
              onClick={() => handleStepScene(-1)}
              title="Previous scene"
              aria-label="Previous scene"
            >
              <ChevronLeft size={15} />
            </button>
            <button
              type="button"
              className="lightscene-step-btn"
              onClick={() => handleStepScene(1)}
              title="Next scene"
              aria-label="Next scene"
            >
              <ChevronRight size={15} />
            </button>
          </div>
        )}
      </div>

      {/* Scene Preset Grid */}
      {meta.scenes.length > 0 ? (
        <div
          className={`lightscene-grid ${
            meta.scenes.length === 1
              ? 'is-single'
              : meta.scenes.length >= 7
                ? 'is-dense'
                : ''
          }`}
          role="group"
          aria-label={`${device.alias} scenes`}
        >
          {meta.scenes.map((scene) => {
            const isTargetFb = Boolean(
              commandFeedback &&
                commandFeedback.command === meta.sceneCommand &&
                commandFeedback.value === scene.name
            );
            const fbStatus = isTargetFb ? commandFeedback?.status : null;

            return (
              <button
                key={scene.name}
                type="button"
                className={`lightscene-tile tone-${scene.tone} ${
                  scene.isActive ? 'is-active' : ''
                } ${fbStatus === 'sending' ? 'is-sending' : ''} ${
                  fbStatus === 'failed' ? 'is-failed' : ''
                }`}
                aria-pressed={scene.isActive}
                onClick={() => handleSelectScene(scene)}
                title={`Activate scene "${scene.name}"`}
              >
                <span className="lightscene-tile-icon" aria-hidden="true">
                  {fbStatus === 'sending' ? (
                    <Loader2 size={13} className="spin" />
                  ) : fbStatus === 'failed' ? (
                    <AlertTriangle size={13} />
                  ) : (
                    <SceneToneIcon tone={scene.tone} size={13} />
                  )}
                </span>
                <span className="lightscene-tile-label">{scene.label}</span>
                {scene.isActive && (
                  <span className="lightscene-tile-check" aria-hidden="true">
                    <Check size={12} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="lightscene-empty">
          No scenes defined in FHEM <code>PossibleSets</code> yet.
        </div>
      )}

      {/* Linked Member Devices (resolved from Internals.DEF) */}
      {meta.members.length > 0 && (
        <div
          className="lightscene-members"
          aria-label="Member devices in LightScene"
        >
          {meta.members.map((member) => {
            const dotClass =
              member.isOn === true
                ? 'is-on'
                : member.isOn === false
                  ? 'is-off'
                  : '';
            const content = (
              <>
                <span className={`lightscene-member-dot ${dotClass}`} />
                <span className="lightscene-member-name">{member.alias}</span>
                <span className="lightscene-member-state tabular">
                  {member.stateLabel}
                </span>
              </>
            );
            if (onInspect && !readOnlyConfig) {
              return (
                <button
                  key={member.name}
                  type="button"
                  className="lightscene-member-chip is-clickable"
                  onClick={() => onInspect(member.name)}
                  title={`Inspect ${member.alias} (${member.stateLabel})`}
                >
                  {content}
                </button>
              );
            }
            return (
              <span
                key={member.name}
                className="lightscene-member-chip"
                title={`${member.alias}: ${member.stateLabel}`}
              >
                {content}
              </span>
            );
          })}
        </div>
      )}

      {/* Admin Save & All-Off Actions */}
      {showFooterActions && (
        <div className="lightscene-actions">
          {canSave && (
            <button
              type="button"
              className={`lightscene-action-btn ${showSave ? 'is-active' : ''}`}
              onClick={handleToggleSave}
              aria-expanded={showSave}
              title="Save current device states into a scene"
            >
              <Save size={12} />
              <span>Save Scene</span>
            </button>
          )}
          {meta.supportsAllOff && meta.allCommand && (
            <button
              type="button"
              className="lightscene-action-btn"
              onClick={() => onCommand(device.name, meta.allCommand!, 'off')}
              title="Turn off all devices in this LightScene"
            >
              <Power size={12} />
              <span>All Off</span>
            </button>
          )}
        </div>
      )}

      {/* Expandable Admin Save Form */}
      {canSave && showSave && meta.saveCommand && (
        <form className="lightscene-save-form" onSubmit={handleSaveSubmit}>
          <input
            type="text"
            className="lightscene-save-input"
            value={saveSceneName}
            onChange={(e) => setSaveSceneName(e.target.value)}
            placeholder="Scene name (e.g. Evening)…"
            maxLength={64}
            aria-label={`Scene name to save on ${device.alias}`}
          />
          <button
            type="submit"
            className="lightscene-save-submit"
            disabled={!saveSceneName.trim()}
            title={`Save current states to "${saveSceneName.trim() || 'scene'}"`}
          >
            <Save size={13} />
            <span>Save</span>
          </button>
        </form>
      )}
    </div>
  );
}
