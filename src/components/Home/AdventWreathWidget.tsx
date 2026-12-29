import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { Flame, Snowflake, Sparkles } from 'lucide-react';
import { useNowTick } from '../../hooks/useRelativeTime';
import {
  FIFTH_CANDLE_HIDDEN_MESSAGE,
  FIFTH_CANDLE_REVEALED_MESSAGE,
  getAdventWreathState,
} from '../../lib/seasonal/adventWreath';

interface AdventWreathWidgetProps {
  /** Optional date override for deterministic testing */
  dateOverride?: Date;
}

interface CandleSpec {
  nr: 1 | 2 | 3 | 4 | 5;
  x: number;
  y: number;
  height: number;
  tilt: number;
  wax: 'wachs' | 'gold';
}

const CANDLES: readonly CandleSpec[] = [
  { nr: 2, x: 122, y: 80, height: 52, tilt: -1, wax: 'wachs' },
  { nr: 3, x: 198, y: 80, height: 52, tilt: 1, wax: 'wachs' },
  { nr: 1, x: 76, y: 112, height: 48, tilt: -2, wax: 'wachs' },
  { nr: 4, x: 244, y: 112, height: 48, tilt: 2, wax: 'wachs' },
  { nr: 5, x: 160, y: 136, height: 42, tilt: 0, wax: 'gold' },
];

const BERRIES: ReadonlyArray<readonly [number, number]> = [
  [54, 152],
  [61, 158],
  [52, 161],
  [264, 150],
  [270, 156],
  [261, 159],
  [104, 178],
  [111, 182],
  [210, 181],
  [218, 176],
  [158, 72],
  [165, 76],
  [89, 86],
  [231, 86],
];

const SNOWFLAKES: ReadonlyArray<{
  left: string;
  size: number;
  duration: string;
  delay: string;
}> = [
  { left: '5%', size: 4.2, duration: '6.8s', delay: '-1.2s' },
  { left: '12%', size: 3.4, duration: '8.1s', delay: '-4.9s' },
  { left: '19%', size: 5.1, duration: '6.4s', delay: '-2.7s' },
  { left: '26%', size: 3.8, duration: '7.5s', delay: '-6.3s' },
  { left: '33%', size: 4.6, duration: '8.7s', delay: '-0.8s' },
  { left: '41%', size: 3.2, duration: '6.2s', delay: '-5.4s' },
  { left: '48%', size: 5.5, duration: '7.9s', delay: '-3.1s' },
  { left: '55%', size: 3.6, duration: '6.6s', delay: '-7.2s' },
  { left: '63%', size: 4.9, duration: '8.4s', delay: '-1.9s' },
  { left: '70%', size: 3.5, duration: '7.1s', delay: '-4.2s' },
  { left: '77%', size: 5.2, duration: '6.3s', delay: '-6.8s' },
  { left: '84%', size: 3.9, duration: '8.8s', delay: '-2.4s' },
  { left: '90%', size: 4.4, duration: '7.3s', delay: '-5.7s' },
  { left: '95%', size: 3.3, duration: '6.9s', delay: '-0.5s' },
];

function handleActivateKey(
  event: KeyboardEvent<SVGElement>,
  action: () => void
): void {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    action();
  }
}

/**
 * Interactive seasonal Advent Wreath widget ported from `adventskranz.html`.
 * Automatically visible to all users on Dashboard Home strictly from the
 * 1st Sunday of Advent through December 26 (inclusive).
 */
export function AdventWreathWidget({ dateOverride }: AdventWreathWidgetProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const nowMs = useNowTick(60000);
  const effectiveDate = dateOverride ?? new Date(nowMs);
  const state = getAdventWreathState(effectiveDate);

  const [syncedDayKey, setSyncedDayKey] = useState(state.dayKey);
  const [litFlags, setLitFlags] = useState<[boolean, boolean, boolean, boolean]>(
    () => [
      state.litCandles >= 1,
      state.litCandles >= 2,
      state.litCandles >= 3,
      state.litCandles >= 4,
    ]
  );
  const [fifthVisible, setFifthVisible] = useState(false);
  const [statusMessage, setStatusMessage] = useState(state.message);
  const [snowing, setSnowing] = useState(state.defaultSnow);

  // Preserve manual candle/snow toggles within the same day; reset cleanly on day rollover
  useEffect(() => {
    if (syncedDayKey === state.dayKey) return;
    setSyncedDayKey(state.dayKey);
    setLitFlags([
      state.litCandles >= 1,
      state.litCandles >= 2,
      state.litCandles >= 3,
      state.litCandles >= 4,
    ]);
    setFifthVisible(false);
    setStatusMessage(state.message);
    setSnowing(state.defaultSnow);
  }, [
    syncedDayKey,
    state.dayKey,
    state.litCandles,
    state.message,
    state.defaultSnow,
  ]);

  if (!state.isVisible) {
    return null;
  }

  const toggleCandle = (nr: 1 | 2 | 3 | 4) => {
    setLitFlags((prev) => {
      const next: [boolean, boolean, boolean, boolean] = [...prev];
      const nextLit = !next[nr - 1];
      next[nr - 1] = nextLit;
      setStatusMessage(`Kerze ${nr} ${nextLit ? 'angezündet' : 'ausgepustet'}.`);
      return next;
    });
  };

  const toggleFifthCandle = () => {
    setFifthVisible((prev) => {
      const next = !prev;
      setStatusMessage(
        next ? FIFTH_CANDLE_REVEALED_MESSAGE : FIFTH_CANDLE_HIDDEN_MESSAGE
      );
      return next;
    });
  };

  const toggleSnow = () => {
    setSnowing((prev) => !prev);
  };

  const litCount = litFlags.filter(Boolean).length + (fifthVisible ? 1 : 0);

  return (
    <section
      className={`panel advent-wreath-card ${snowing ? 'is-snowing' : ''}`}
      aria-label="Adventskranz"
    >
      <div className="advent-snow-layer" aria-hidden="true">
        {SNOWFLAKES.map((flake, idx) => (
          <span
            key={idx}
            className="advent-flake"
            style={{
              left: flake.left,
              width: `${flake.size}px`,
              height: `${flake.size}px`,
              animationDuration: flake.duration,
              animationDelay: flake.delay,
            }}
          />
        ))}
      </div>

      <div className="advent-wreath-layout">
        <div className="advent-wreath-stage">
          <svg
            viewBox="0 0 320 220"
            role="group"
            aria-label="Adventskranz"
            className="advent-wreath-svg"
          >
            <defs>
              <radialGradient id={`${uid}-schein`}>
                <stop offset="0" stopColor="#ffdf73" stopOpacity="0.82" />
                <stop offset="0.48" stopColor="#ff9b2f" stopOpacity="0.28" />
                <stop offset="1" stopColor="#ff9b2f" stopOpacity="0" />
              </radialGradient>
              <linearGradient id={`${uid}-wachs`}>
                <stop offset="0" stopColor="#9f1d28" />
                <stop offset="0.35" stopColor="#d43542" />
                <stop offset="0.72" stopColor="#b92531" />
                <stop offset="1" stopColor="#7f1520" />
              </linearGradient>
              <linearGradient id={`${uid}-gold`}>
                <stop offset="0" stopColor="#b08328" />
                <stop offset="0.5" stopColor="#f3d277" />
                <stop offset="1" stopColor="#9c711f" />
              </linearGradient>
              <linearGradient
                id={`${uid}-feuer`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0" stopColor="#fff7cc" />
                <stop offset="0.52" stopColor="#ffb732" />
                <stop offset="1" stopColor="#e8581c" />
              </linearGradient>
              <radialGradient id={`${uid}-kranz`} cy="0.46" r="0.54">
                <stop offset="0.56" stopColor="#1b4d2e" />
                <stop offset="0.82" stopColor="#2c6e42" />
                <stop offset="1" stopColor="#143a22" />
              </radialGradient>
            </defs>

            {/* Kranz */}
            <ellipse cx="160" cy="164" rx="126" ry="42" fill="#0000003d" />
            <g fill="none" strokeLinecap="round">
              <ellipse
                cx="160"
                cy="144"
                rx="118"
                ry="52"
                stroke="#184227"
                strokeWidth="36"
              />
              <ellipse
                cx="160"
                cy="142"
                rx="116"
                ry="50"
                stroke={`url(#${uid}-kranz)`}
                strokeWidth="28"
              />
              <ellipse
                cx="160"
                cy="140"
                rx="112"
                ry="47"
                stroke="#36804d"
                strokeWidth="10"
                strokeDasharray="11 9"
                opacity="0.72"
              />
              <ellipse
                cx="160"
                cy="146"
                rx="122"
                ry="54"
                stroke="#245d37"
                strokeWidth="8"
                strokeDasharray="7 11"
                opacity="0.8"
              />
            </g>

            {/* Beeren */}
            <g fill="#d93848" stroke="#7d1320" strokeWidth="0.8">
              {BERRIES.map(([cx, cy], idx) => (
                <circle key={idx} cx={cx} cy={cy} r="3.6" />
              ))}
            </g>

            {/* Geheimer Weihnachtsstern */}
            <polygon
              className="advent-klick"
              role="button"
              tabIndex={0}
              aria-label="Geheimer Weihnachtsstern"
              aria-pressed={fifthVisible}
              fill="#d9b04a"
              stroke="#8f671c"
              points="160,126 163.5,134 172,134.8 165.4,140.4 167.4,148.8 160,144.2 152.6,148.8 154.6,140.4 148,134.8 156.5,134"
              onClick={toggleFifthCandle}
              onKeyDown={(e) => handleActivateKey(e, toggleFifthCandle)}
            />

            {/* Kerzen */}
            <g>
              {CANDLES.map((candle) => {
                const isFifth = candle.nr === 5;
                if (isFifth && !fifthVisible) return null;
                const isLit = isFifth ? true : litFlags[candle.nr - 1];
                const top = candle.y - candle.height;
                const onActivate = isFifth
                  ? toggleFifthCandle
                  : () => toggleCandle(candle.nr as 1 | 2 | 3 | 4);

                return (
                  <g
                    key={candle.nr}
                    className={`advent-kerze advent-klick ${isLit ? 'is-lit' : ''}`}
                    data-candle-nr={candle.nr}
                    role="button"
                    tabIndex={0}
                    aria-label={`Kerze ${candle.nr}`}
                    aria-pressed={isLit}
                    transform={`rotate(${candle.tilt} ${candle.x} ${candle.y})`}
                    onClick={onActivate}
                    onKeyDown={(e) => handleActivateKey(e, onActivate)}
                  >
                    <ellipse
                      cx={candle.x}
                      cy={candle.y + 4}
                      rx="18"
                      ry="5.5"
                      fill={`url(#${uid}-gold)`}
                      stroke="#7c5714"
                    />
                    <rect
                      x={candle.x - 11}
                      y={top}
                      width="22"
                      height={candle.height + 2}
                      rx="4"
                      fill={`url(#${uid}-${candle.wax})`}
                      stroke="#6b1019"
                      strokeWidth="0.9"
                    />
                    <ellipse
                      cx={candle.x}
                      cy={top + 1}
                      rx="10.6"
                      ry="3.2"
                      fill={candle.wax === 'gold' ? '#fff0b5' : '#ea6772'}
                    />
                    <path
                      d={`M${candle.x} ${top + 1}V${top - 7}`}
                      stroke="#2a1f1d"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                    <g className="advent-flamme">
                      <circle
                        cx={candle.x}
                        cy={top - 17}
                        r="25"
                        fill={`url(#${uid}-schein)`}
                      />
                      <path
                        fill={`url(#${uid}-feuer)`}
                        d={`M${candle.x} ${top - 30}C${candle.x + 8} ${top - 19} ${candle.x + 6} ${top - 8} ${candle.x} ${top - 6}C${candle.x - 6} ${top - 8} ${candle.x - 8} ${top - 19} ${candle.x} ${top - 30}Z`}
                      />
                      <ellipse
                        cx={candle.x}
                        cy={top - 13}
                        rx="2.6"
                        ry="5.5"
                        fill="#fffbe2"
                      />
                    </g>
                  </g>
                );
              })}
            </g>

            {/* Schleife: ein Klick lässt es schneien */}
            <g
              className="advent-klick"
              role="button"
              tabIndex={0}
              aria-label="Schneefall ein- oder ausschalten"
              aria-pressed={snowing}
              stroke="#7a111b"
              onClick={toggleSnow}
              onKeyDown={(e) => handleActivateKey(e, toggleSnow)}
            >
              <path
                fill="#b31d2a"
                d="M155 186L138 210L149 205L158 212L160 188ZM165 186L182 210L171 205L162 212L160 188Z"
              />
              <path
                fill="#d92b3a"
                d="M157 184C134 168 122 186 134 196C144 202 154 192 158 187ZM163 184C186 168 198 186 186 196C176 202 166 192 162 187Z"
              />
              <circle cx="160" cy="186" r="7" fill="#ef4452" />
            </g>
          </svg>
        </div>

        <div className="advent-wreath-info">
          <div className="advent-wreath-badges">
            <span className="pill pill-warn" style={{ padding: '2px 9px', fontSize: 11 }}>
              <Sparkles size={11} aria-hidden="true" />
              Adventskranz
            </span>
            <span className="pill tabular" style={{ padding: '2px 9px', fontSize: 11 }}>
              <Flame size={11} color="var(--accent-amber)" aria-hidden="true" />
              {litCount} / {fifthVisible ? 5 : 4} Kerzen
            </span>
            {snowing && (
              <span className="pill pill-accent" style={{ padding: '2px 9px', fontSize: 11 }}>
                <Snowflake size={11} aria-hidden="true" />
                Schnee
              </span>
            )}
          </div>

          <h2 className="advent-wreath-title">{state.title}</h2>
          <p className="advent-wreath-text" role="status" aria-live="polite">
            {statusMessage}
          </p>
          <p className="advent-wreath-hint">
            Kerzen anklicken zum Anzünden oder Auspusten · Schleife für Schneefall
          </p>
        </div>
      </div>
    </section>
  );
}
