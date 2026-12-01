import type { Current, History, Metric, Outlook } from '../types';
import { Dial } from './Dial';
import { Spark } from './Spark';
import { ago, cap, fmt, known } from '../format';

interface Props {
  current: Current; outlook: Outlook | null; history: History | null;
  stale: boolean; connected: boolean; now: number;
  metric: Metric | null; onMetric: (m: Metric) => void;
}

const trendIcon = (t: string | null) =>
  !t ? '' : t.startsWith('rising') ? 'trending-up' : t.startsWith('falling') ? 'trending-down' : 'arrow-narrow-right';

// How the station's temperature moved over the last few hourly readings
export function tempTrend(history: History | null): number | null {
  if (!history || history.resolution === 'day') return null;
  const pts = history.points.map(p => p.temperature.station).filter(known);
  if (pts.length < 4) return null;
  const hours = history.resolution === 'minutes' ? (history.step_minutes ?? 5) / 60 : 1;
  const span = Math.min(pts.length - 1, Math.round(3 / hours));
  return (pts[pts.length - 1] - pts[pts.length - 1 - span]) / (span * hours);
}

export function Hero({ current, outlook, history, stale, connected, now, metric, onMetric }: Props) {
  const { current: c, today, insights } = current;
  const f = outlook?.forecast;
  const measured = !stale && known(c.temperature);
  const temp = measured ? c.temperature : f?.conditions.temperature ?? current.estimate.temperature;
  const live = connected && !stale;
  const series = (m: Metric) => history?.points.map(p => p[m].station) ?? [];
  const perHour = tempTrend(history);
  const later = f?.hourly[6]?.temperature ?? null;

  const tiles: { key: Metric; label: string; value: string; sub: string; warn?: boolean }[] = [
    { key: 'humidity', label: 'Humidity', value: fmt(c.humidity, 0, '%'), sub: `Dew point ${fmt(insights.dew_point, 0, '°')}` },
    {
      key: 'pressure', label: 'Pressure', value: fmt(c.pressure, 2),
      sub: insights.pressure_trend
        ? `${cap(insights.pressure_trend)} · ${insights.pressure_change_3h! > 0 ? '+' : ''}${fmt(insights.pressure_change_3h, 2)} in 3 h`
        : 'inHg · trend after 3 h',
      warn: insights.pressure_trend === 'falling fast',
    },
    { key: 'rain', label: 'Rain today', value: fmt(today.rain, 2, ' in'), sub: `${fmt(insights.rain_last_hour, 2, ' in')} in the last hour` },
  ];
  const diff = insights.rain_year_difference;

  return (
    <section className="hero card" aria-label="Measured at your station">
      <div className="herodial">
        <header className="tagrow">
          <span className="tag station"><i className={`dot ${live ? 'live' : ''}`} />YOUR STATION</span>
          <span className="muted">{stale ? (c.at ? `Offline · ${ago(c.at, now)}` : 'No readings yet') : ago(c.at, now)}</span>
        </header>
        <button className={`dialbox ${metric === 'temperature' ? 'on' : ''}`} onClick={() => onMetric('temperature')}
          aria-label="Focus the temperature chart">
          <Dial value={temp ?? null} low={stale ? null : today.low} high={stale ? null : today.high}
            forecastLow={f?.conditions.low ?? null} forecastHigh={f?.conditions.high ?? null}
            later={later} label={`Temperature ${fmt(temp, 0)} degrees`} />
          <div className="dialtext">
            <div className="big">{known(temp) ? `${Math.round(temp)}°` : '—'}</div>
            {known(perHour) && measured && (
              <div className={`rate ${Math.abs(perHour) < 0.3 ? '' : perHour > 0 ? 'up' : 'down'}`}>
                <i className={`ti ti-${Math.abs(perHour) < 0.3 ? 'arrow-narrow-right' : perHour > 0 ? 'trending-up' : 'trending-down'}`} />
                {Math.abs(perHour) < 0.3 ? 'steady' : `${perHour > 0 ? '+' : ''}${perHour.toFixed(1)}°/h`}
              </div>
            )}
            {!measured && <span className="tag forecast small">FORECAST · station offline</span>}
          </div>
        </button>
        <dl className="legend">
          {measured && known(today.low) && known(today.high) && (
            <div><dt><i className="sw white" />Today so far</dt><dd>{fmt(today.low, 0, '°')} – {fmt(today.high, 0, '°')}</dd></div>
          )}
          {known(f?.conditions.low) && known(f?.conditions.high) && (
            <div><dt><i className="sw amber" />Model range</dt><dd>{fmt(f!.conditions.low, 0, '°')} – {fmt(f!.conditions.high, 0, '°')}</dd></div>
          )}
          {known(later) && <div><dt><i className="sw ghost" />Model in 6 h</dt><dd>{fmt(later, 0, '°')}</dd></div>}
        </dl>
      </div>

      <div className="tiles">
        {tiles.map(t => (
          <button key={t.key} className={`tile ${metric === t.key ? 'on' : ''} ${t.warn ? 'warn' : ''}`}
            onClick={() => onMetric(t.key)}>
            <span className="label">{t.label}</span>
            <span className="value">
              {t.key === 'pressure' && insights.pressure_trend && <i className={`ti ti-${trendIcon(insights.pressure_trend)}`} />}
              {t.value}
            </span>
            <span className="sub">{t.sub}</span>
            <Spark values={series(t.key)} color={t.key === 'rain' ? '#6ea8ff' : '#4cc9f0'} />
          </button>
        ))}
        <div className="tile static">
          <span className="label">Rain this year</span>
          <span className="value">{fmt(insights.rain_year, 1, ' in')}</span>
          <span className="sub">
            {known(diff) ? `${Math.abs(diff).toFixed(1)} in ${diff >= 0 ? 'wetter' : 'drier'} than last year` : 'No comparison yet'}
          </span>
        </div>
      </div>
      {stale && <p className="stale-note">Nothing has arrived from your station recently. Check its power and Wi-Fi.</p>}
    </section>
  );
}
