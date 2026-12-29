import {
  AlertTriangle,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Droplets,
  Eye,
  Gauge,
  Minus,
  Moon,
  Navigation2,
  RefreshCw,
  Sun,
  Sunrise,
  Sunset,
  TrendingDown,
  TrendingUp,
  Wind,
} from 'lucide-react';
import {
  getWeatherMeta,
  type WeatherConditionKind,
} from '../../../lib/fhem/widgetMapper';
import type { FhemDevice } from '../../../types/fhem';

interface WeatherWidgetProps {
  device: FhemDevice;
  onCommand: (device: string, command: string, value: string) => void;
}

function renderConditionIcon(
  kind: WeatherConditionKind,
  isNight: boolean,
  size = 24
) {
  switch (kind) {
    case 'clear':
      return isNight ? <Moon size={size} /> : <Sun size={size} />;
    case 'partly_cloudy':
      return isNight ? <Cloud size={size} /> : <CloudSun size={size} />;
    case 'cloudy':
      return <Cloud size={size} />;
    case 'fog':
      return <CloudFog size={size} />;
    case 'drizzle':
      return <CloudDrizzle size={size} />;
    case 'rain':
      return <CloudRain size={size} />;
    case 'storm':
      return <CloudLightning size={size} />;
    case 'snow':
      return <CloudSnow size={size} />;
    case 'wind':
      return <Wind size={size} />;
    default:
      return <CloudSun size={size} />;
  }
}

function getConditionToneClass(
  kind: WeatherConditionKind,
  isNight: boolean
): string {
  switch (kind) {
    case 'clear':
      return isNight ? 'tone-night' : 'tone-clear';
    case 'partly_cloudy':
      return isNight ? 'tone-night' : 'tone-partly';
    case 'rain':
    case 'drizzle':
      return 'tone-rain';
    case 'storm':
      return 'tone-storm';
    case 'snow':
      return 'tone-snow';
    default:
      return 'tone-cloudy';
  }
}

function getUvPillClass(uv: number): string {
  if (uv >= 8) return 'pill-critical';
  if (uv >= 3) return 'pill-warn';
  return 'pill-good';
}

function formatLux(lux: number): { value: string; unit: string } {
  if (lux >= 1000) {
    return { value: (lux / 1000).toFixed(lux >= 10000 ? 1 : 2), unit: 'klx' };
  }
  return { value: Math.round(lux).toString(), unit: 'lx' };
}

export function WeatherWidget({ device, onCommand }: WeatherWidgetProps) {
  const meta = getWeatherMeta(device);
  const toneClass = getConditionToneClass(meta.conditionKind, meta.isNight);

  // Global temperature bounds across the forecast for normalized range bars
  const forecastTemps: number[] = [];
  for (const day of meta.forecast) {
    if (day.tempMin !== null) forecastTemps.push(day.tempMin);
    if (day.tempMax !== null) forecastTemps.push(day.tempMax);
  }
  const weekMin = forecastTemps.length > 0 ? Math.min(...forecastTemps) : 0;
  const weekMax = forecastTemps.length > 0 ? Math.max(...forecastTemps) : 20;
  const weekSpan = Math.max(1, weekMax - weekMin);

  const luxFormatted =
    meta.illuminance !== null ? formatLux(meta.illuminance) : null;
  const hasMetrics =
    meta.humidity !== null ||
    meta.windSpeed !== null ||
    meta.pressure !== null ||
    meta.rainChance !== null ||
    meta.rainToday !== null ||
    meta.rainRate !== null ||
    meta.cloudCover !== null ||
    luxFormatted !== null ||
    meta.visibilityKm !== null;

  return (
    <div className="weather-widget">
      {meta.alertText && (
        <div className="weather-alert" role="alert">
          <AlertTriangle size={14} style={{ flexShrink: 0 }} />
          <span>{meta.alertText}</span>
        </div>
      )}

      {/* Hero: Current temperature, condition, high/low, sun times & UV */}
      <div className="weather-hero">
        <div className="weather-hero-main">
          <div className={`weather-icon-badge ${toneClass}`} aria-hidden="true">
            {renderConditionIcon(meta.conditionKind, meta.isNight, 26)}
          </div>
          <div className="weather-hero-text">
            <div className="weather-temp tabular">
              {meta.temperature !== null ? `${meta.temperature.toFixed(1)}°` : '—'}
              {meta.temperature !== null && (
                <span className="weather-temp-unit">C</span>
              )}
            </div>
            {meta.condition && (
              <div className="weather-condition" title={meta.condition}>
                {meta.condition}
              </div>
            )}
            <div className="weather-subline tabular">
              {meta.feelsLike !== null && (
                <span>Feels {meta.feelsLike.toFixed(1)}°</span>
              )}
              {meta.tempMax !== null && meta.tempMin !== null && (
                <span>
                  H {Math.round(meta.tempMax)}° · L {Math.round(meta.tempMin)}°
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="weather-hero-aside">
          {meta.uvIndex !== null && (
            <span
              className={`pill ${getUvPillClass(meta.uvIndex)} tabular`}
              style={{ padding: '2px 8px', fontSize: 11.5 }}
            >
              UV {meta.uvIndex % 1 === 0 ? meta.uvIndex : meta.uvIndex.toFixed(1)}
            </span>
          )}

          {(meta.sunrise || meta.sunset) && (
            <div className="weather-sun-times tabular">
              {meta.sunrise && (
                <span title="Sunrise">
                  <Sunrise size={12} color="var(--accent-amber)" />
                  {meta.sunrise}
                </span>
              )}
              {meta.sunset && (
                <span title="Sunset">
                  <Sunset size={12} color="var(--accent-orange)" />
                  {meta.sunset}
                </span>
              )}
            </div>
          )}

          {meta.supportsRefresh && (
            <button
              type="button"
              className="weather-refresh-btn"
              title={`Refresh ${device.alias}`}
              aria-label={`Refresh ${device.alias}`}
              onClick={() => onCommand(device.name, 'update', '')}
            >
              <RefreshCw size={12} />
            </button>
          )}
        </div>
      </div>

      {/* Live atmospheric telemetry */}
      {hasMetrics && <div className="weather-metrics">
        {meta.humidity !== null && (
          <div className="weather-tile">
            <div className="weather-tile-head">
              <Droplets size={12} color="var(--accent-sky)" />
              <span>Humidity</span>
            </div>
            <div className="weather-tile-val tabular">
              {Math.round(meta.humidity)}
              <span className="weather-tile-unit">%</span>
            </div>
            {meta.dewPoint !== null && (
              <div className="weather-tile-sub tabular">
                Dew {meta.dewPoint.toFixed(1)}°
              </div>
            )}
          </div>
        )}

        {meta.windSpeed !== null && (
          <div className="weather-tile">
            <div className="weather-tile-head">
              <Wind size={12} color="var(--accent-sky)" />
              <span>Wind</span>
            </div>
            <div className="weather-tile-val tabular">
              {Math.round(meta.windSpeed)}
              <span className="weather-tile-unit">{meta.windUnit}</span>
              {meta.windDirectionText && (
                <span className="weather-compass">
                  {meta.windDirectionDeg !== null && (
                    <Navigation2
                      size={11}
                      style={{
                        transform: `rotate(${meta.windDirectionDeg}deg)`,
                      }}
                    />
                  )}
                  {meta.windDirectionText}
                </span>
              )}
            </div>
            {meta.windGust !== null && (
              <div className="weather-tile-sub tabular">
                Gust {Math.round(meta.windGust)} {meta.windUnit}
              </div>
            )}
          </div>
        )}

        {meta.pressure !== null && (
          <div className="weather-tile">
            <div className="weather-tile-head">
              <Gauge size={12} color="var(--text-secondary)" />
              <span>Pressure</span>
            </div>
            <div className="weather-tile-val tabular">
              {Math.round(meta.pressure)}
              <span className="weather-tile-unit">hPa</span>
              {meta.pressureTrend === 'up' && (
                <TrendingUp size={13} color="var(--accent-emerald)" />
              )}
              {meta.pressureTrend === 'down' && (
                <TrendingDown size={13} color="var(--accent-amber)" />
              )}
              {meta.pressureTrend === 'steady' && (
                <Minus size={13} color="var(--text-muted)" />
              )}
            </div>
            {meta.pressureTrend && (
              <div className="weather-tile-sub">
                {meta.pressureTrend === 'up'
                  ? 'Rising'
                  : meta.pressureTrend === 'down'
                    ? 'Falling'
                    : 'Steady'}
              </div>
            )}
          </div>
        )}

        {(meta.rainChance !== null ||
          meta.rainToday !== null ||
          meta.rainRate !== null) && (
          <div className="weather-tile">
            <div className="weather-tile-head">
              <CloudRain size={12} color="var(--accent-sky)" />
              <span>Rain</span>
            </div>
            <div className="weather-tile-val tabular">
              {meta.rainChance !== null ? (
                <>
                  {Math.round(meta.rainChance)}
                  <span className="weather-tile-unit">%</span>
                </>
              ) : (
                <>
                  {(meta.rainToday ?? meta.rainRate ?? 0).toFixed(1)}
                  <span className="weather-tile-unit">mm</span>
                </>
              )}
            </div>
            {meta.rainChance !== null &&
              (meta.rainToday !== null || meta.rainRate !== null) && (
                <div className="weather-tile-sub tabular">
                  {(meta.rainToday ?? meta.rainRate ?? 0).toFixed(1)} mm
                </div>
              )}
          </div>
        )}

        {meta.cloudCover !== null && (
          <div className="weather-tile">
            <div className="weather-tile-head">
              <Cloud size={12} color="var(--text-secondary)" />
              <span>Clouds</span>
            </div>
            <div className="weather-tile-val tabular">
              {Math.round(meta.cloudCover)}
              <span className="weather-tile-unit">%</span>
            </div>
          </div>
        )}

        {luxFormatted && (
          <div className="weather-tile">
            <div className="weather-tile-head">
              <Sun size={12} color="var(--accent-amber)" />
              <span>Light</span>
            </div>
            <div className="weather-tile-val tabular">
              {luxFormatted.value}
              <span className="weather-tile-unit">{luxFormatted.unit}</span>
            </div>
          </div>
        )}

        {meta.visibilityKm !== null && (
          <div className="weather-tile">
            <div className="weather-tile-head">
              <Eye size={12} color="var(--text-secondary)" />
              <span>Visibility</span>
            </div>
            <div className="weather-tile-val tabular">
              {meta.visibilityKm}
              <span className="weather-tile-unit">km</span>
            </div>
          </div>
        )}
      </div>}

      {/* Multi-day forecast with normalized temperature range bars */}
      {meta.forecast.length > 0 && (
        <div className="weather-forecast" aria-label="Weather forecast">
          {meta.forecast.map((day, idx) => {
            const lo = day.tempMin ?? day.tempMax ?? weekMin;
            const hi = day.tempMax ?? day.tempMin ?? weekMax;
            const rawWidth = Math.max(10, ((hi - lo) / weekSpan) * 100);
            const widthPct = Math.min(100, rawWidth);
            const leftPct = Math.max(
              0,
              Math.min(100 - widthPct, ((lo - weekMin) / weekSpan) * 100)
            );

            return (
              <div
                key={`${day.dayLabel}-${idx}`}
                className="weather-fc-row"
                title={day.condition || day.dayLabel}
              >
                <span className="weather-fc-day">{day.dayLabel}</span>
                <span className="weather-fc-icon">
                  {renderConditionIcon(day.conditionKind, false, 15)}
                </span>
                <span className="weather-fc-rain tabular">
                  {day.rainChance !== null && day.rainChance > 0
                    ? `${Math.round(day.rainChance)}%`
                    : ''}
                </span>
                <span className="weather-fc-lo tabular">
                  {day.tempMin !== null ? `${Math.round(day.tempMin)}°` : '—'}
                </span>
                <div className="weather-fc-bar-track" aria-hidden="true">
                  <div
                    className="weather-fc-bar-fill"
                    style={{
                      left: `${leftPct.toFixed(1)}%`,
                      width: `${widthPct.toFixed(1)}%`,
                    }}
                  />
                </div>
                <span className="weather-fc-hi tabular">
                  {day.tempMax !== null ? `${Math.round(day.tempMax)}°` : '—'}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
