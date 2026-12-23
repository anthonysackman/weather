import type { Current, History, Metric, Outlook } from '../types';
import { Dial } from './Dial';
import { Spark } from './Spark';
import { ago, cap, fmt, known } from '../format';

interface Props {
  current: Current; outlook: Outlook | null; day: History | null;
  stale: boolean; sensorFault: boolean; connected: boolean; now: number;
  metric: Metric | null; onMetric: (m: Metric) => void;
}

const trendIcon = (t: string | null) =>
  !t ? '' : t.startsWith('rising') ? 'trending-up' : t.startsWith('falling') ? 'trending-down' : 'arrow-narrow-right';

export function Hero({ current, outlook, day, stale, sensorFault, connected, now, metric, onMetric }: Props) {
  const { current: c, today, insights } = current;
  const f = outlook?.forecast;
  const measured = !stale && known(c.temperature);
  const temp = measured ? c.temperature : f?.conditions.temperature ?? current.estimate.temperature;
  const live = connected && !stale;
  // Mini graphs cover the last 24 hours; the rain one covers only today
  const todayDate = new Date(now).toDateString();
  const series = (m: Metric) => (day?.points ?? [])
    .filter(p => m !== 'rain' || new Date(p.time).toDateString() === todayDate)
    .map(p => p[m].station);
  const perHour = insights.temperature_rate;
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
    { key: 'rain', label: 'Rain today', value: fmt(today.rain, 2, ' in'), sub: `Past hour: ${fmt(insights.rain_last_hour, 2, ' in')}` },
  ];
  const diff = insights.rain_year_difference;

  return (
    <section className="hero card" aria-label={measured ? 'Measured at your station' : sensorFault ? 'Model estimate, sensor fault' : 'Model estimate, station offline'}>
      <div className="herodial">
        <header className="tagrow">
          <span className="tag station"><i className={`dot ${live ? 'live' : ''}`} />{measured ? 'MEASURED' : 'ESTIMATE'}</span>
          <span className="muted">{stale ? (sensorFault ? 'Sensor fault · rain still reporting' : c.at ? `Station offline · last heard ${ago(c.at, now)}` : 'No readings yet') : `Your station · ${ago(c.at, now)}`}</span>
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
            {!measured && <span className="tag forecast small">FORECAST · {sensorFault ? 'sensor fault' : 'station offline'}</span>}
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
            {known(insights.rain_year_days) && ` · gauge on ${insights.rain_year_gauge_days ?? 0} of ${insights.rain_year_days} days, model estimate for the rest`}
          </span>
        </div>
      </div>
      {stale && (
        <p className="stale-note">
          {sensorFault
            ? `Your station is on, but its temperature sensor stopped responding${c.at ? ` ${ago(c.at, now)}` : ''}. Check the sensor and its wires.`
            : 'Nothing has arrived from your station recently. Check its power and Wi-Fi.'}
        </p>
      )}
    </section>
  );
}
