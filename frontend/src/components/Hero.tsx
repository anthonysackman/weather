import type { Current, History, Metric, Outlook } from '../types';
import { Dial } from './Dial';
import { Spark } from './Spark';
import { ago, cap, fmt, known } from '../format';

interface Props {
  current: Current; outlook: Outlook | null; history: History | null;
  stale: boolean; connected: boolean; now: number;
  metric: Metric; onMetric: (m: Metric) => void;
}

const trendIcon = (t: string | null) =>
  !t ? '' : t.startsWith('rising') ? 'trending-up' : t.startsWith('falling') ? 'trending-down' : 'arrow-narrow-right';

export function Hero({ current, outlook, history, stale, connected, now, metric, onMetric }: Props) {
  const { current: c, today, insights } = current;
  const forecast = outlook?.forecast?.conditions;
  const measured = !stale && known(c.temperature);
  const temp = measured ? c.temperature : forecast?.temperature ?? current.estimate.temperature;
  const live = connected && !stale;
  const series = (m: Metric) => history?.points.map(p => p[m].station) ?? [];

  const tiles: { key: Metric; label: string; value: string; sub: string; warn?: boolean }[] = [
    { key: 'humidity', label: 'Humidity', value: fmt(c.humidity, 0, '%'), sub: `Dew point ${fmt(insights.dew_point, 0, '°')}` },
    {
      key: 'pressure', label: 'Pressure', value: fmt(c.pressure, 2),
      sub: insights.pressure_trend
        ? `${cap(insights.pressure_trend)} · ${insights.pressure_change_3h! > 0 ? '+' : ''}${fmt(insights.pressure_change_3h, 2)} / 3 h`
        : 'inHg · trend after 3 h',
      warn: insights.pressure_trend === 'falling fast',
    },
    { key: 'rain', label: 'Rain today', value: fmt(today.rain, 2, ' in'), sub: `${fmt(insights.rain_last_hour, 2, ' in')} last hour` },
  ];
  const diff = insights.rain_year_difference;

  return (
    <section className="hero card" aria-label="Measured at your station">
      <header className="tagrow">
        <span className="tag station"><i className={`dot ${live ? 'live' : ''}`} />YOUR STATION</span>
        <span className="muted">
          {stale ? (c.at ? `Offline · last reading ${ago(c.at, now)}` : 'No readings yet') : `Updated ${ago(c.at, now)}`}
        </span>
      </header>

      <button className={`dialbox ${metric === 'temperature' ? 'on' : ''}`} onClick={() => onMetric('temperature')}
        aria-pressed={metric === 'temperature'} aria-label="Show temperature chart">
        <Dial value={temp ?? null} low={stale ? null : today.low} high={stale ? null : today.high}
          label={`Temperature ${fmt(temp, 0)} degrees`} />
        <div className="dialtext">
          <div className="big">{known(temp) ? `${Math.round(temp)}°` : '—'}</div>
          {!measured && <span className="tag forecast small">FORECAST · station offline</span>}
          {measured && !stale && known(today.low) && known(today.high) && (
            <div className="range">
              <span>{fmt(today.low, 0, '°')}</span><small>today</small><span>{fmt(today.high, 0, '°')}</span>
            </div>
          )}
        </div>
      </button>

      <div className="tiles">
        {tiles.map(t => (
          <button key={t.key} className={`tile ${metric === t.key ? 'on' : ''} ${t.warn ? 'warn' : ''}`}
            onClick={() => onMetric(t.key)} aria-pressed={metric === t.key}>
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
