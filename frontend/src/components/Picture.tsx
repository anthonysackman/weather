import type { Current, History, Outlook } from '../types';
import { cap, dayTime, fmt, hourLabel, known } from '../format';
import { tempTrend } from './Hero';

interface Props { current: Current; outlook: Outlook; history: History | null; stale: boolean }

type Src = 'MEASURED' | 'MODEL' | 'OFFICIAL';
const SRC: Record<Src, string> = { MEASURED: 'station', MODEL: 'forecast', OFFICIAL: 'source' };
const Tag = ({ s }: { s: Src }) => <span className={`tag ${SRC[s]} small`}>{s}</span>;
const Icon = ({ name }: { name: string }) => <i className={`ti ti-${name}`} aria-hidden="true" />;

// What the pressure reading usually means, as a rule of thumb
function pressureHint(trend: string | null): string {
  if (!trend) return 'Needs 3 hours of readings';
  if (trend === 'falling fast') return 'A fast fall often means a front is arriving';
  if (trend === 'falling') return 'Falling: weather tends to turn unsettled';
  if (trend === 'rising fast') return 'A fast rise usually brings clearing and wind';
  if (trend === 'rising') return 'Rising: conditions are improving';
  return 'Steady: no big change coming from pressure';
}

// How far the model has been off your station over the loaded history
function modelBias(history: History | null): { bias: number; n: number } | null {
  if (!history || history.resolution === 'day') return null;
  const diffs = history.points
    .map(p => (known(p.temperature.station) && known(p.temperature.estimate) ? p.temperature.estimate - p.temperature.station : null))
    .filter(known);
  if (diffs.length < 6) return null;
  return { bias: diffs.reduce((a, b) => a + b, 0) / diffs.length, n: diffs.length };
}

export function Picture({ current, outlook, history, stale }: Props) {
  const f = outlook.forecast;
  if (!f) return null;
  const hours = f.hourly.slice(0, 24);
  const WET = 60;
  const wetNow = (hours[0]?.chance ?? 0) >= WET || (hours[1]?.chance ?? 0) >= WET;
  const firstWet = hours.findIndex(h => (h.chance ?? 0) >= WET);
  let lastWetRun = -1;
  if (wetNow) { let i = 0; while (i < hours.length && (hours[i].chance ?? 0) >= WET) i++; lastWetRun = i; }
  const rainLine = wetNow
    ? lastWetRun >= hours.length ? 'Rain all day and night' : `Wet until about ${hourLabel(hours[lastWetRun].time)}`
    : firstWet >= 0 ? `Rain starts about ${hourLabel(hours[firstWet].time)}` : 'Dry for the next 24 hours';

  const now = !stale && known(current.current.temperature) ? current.current.temperature : f.conditions.temperature;
  const lows = hours.reduce((a, b) => (b.temperature < a.temperature ? b : a), hours[0]);
  const highs = hours.reduce((a, b) => (b.temperature > a.temperature ? b : a), hours[0]);
  const trend = tempTrend(history);

  const gust = Math.max(0, ...f.callouts.map(c => Number(/gusts? to (\d+)/i.exec(c.text)?.[1] ?? 0)));
  const alerts = (outlook.alerts ?? []);
  const tides = outlook.tides?.events.filter(e => e.type === 'high' && Date.parse(e.time) > Date.now()) ?? [];
  const topTide = tides.length ? tides.reduce((a, b) => (b.height > a.height ? b : a)) : null;
  const peak = outlook.river?.forecast_peak;
  const bias = modelBias(history);
  const { insights, today } = current;

  const headline = [
    rainLine,
    known(now) && lows.temperature < now - 2 ? `cooling to ${Math.round(lows.temperature)}°` : highs.temperature > (now ?? 0) + 2 ? `warming to ${Math.round(highs.temperature)}°` : null,
    gust >= 25 ? `gusts to ${gust} mph` : null,
    insights.pressure_trend && insights.pressure_trend.includes('falling') ? 'pressure falling' : null,
  ].filter(Boolean).join(' · ');

  return (
    <section className="picture card" aria-label="The picture">
      <header className="tagrow"><h3><Icon name="eye" /> The picture</h3>
        <span className="muted">Your trends, the model's, and what's coming</span></header>
      <p className="headline">{cap(headline)}</p>

      <div className="chips2">
        <div className="chip2">
          <span className="label"><Icon name="cloud-rain" /> Rain, next 24 h <Tag s="MODEL" /></span>
          <svg viewBox={`0 0 ${hours.length * 8} 34`} className="rainbars" preserveAspectRatio="none" aria-hidden="true">
            {hours.map((h, i) => <rect key={h.time} x={i * 8 + 1} y={34 - (h.chance ?? 0) * 0.32} width="6" height={Math.max(1.5, (h.chance ?? 0) * 0.32)} rx="2" fill="#6ea8ff" opacity={(h.chance ?? 0) ? 0.9 : 0.3} />)}
          </svg>
          <span className="sub">{rainLine}{known(f.daily[0]?.precipitation) && ` · ${fmt(f.daily[0].precipitation, 2, ' in')} expected today`}</span>
          <span className="sub">Measured so far today: <strong>{fmt(today.rain, 2, ' in')}</strong> <Tag s="MEASURED" /></span>
        </div>

        <div className="chip2">
          <span className="label"><Icon name="temperature" /> Temperature <Tag s="MODEL" /></span>
          <span className="big2">{fmt(now, 0, '°')} <i className="ti ti-arrow-narrow-right" /> {fmt(lows.temperature, 0, '°')}–{fmt(highs.temperature, 0, '°')}</span>
          <span className="sub">Model low {fmt(lows.temperature, 0, '°')} at {hourLabel(lows.time)}, high {fmt(highs.temperature, 0, '°')} at {hourLabel(highs.time)}</span>
          <span className="sub">Your station: {known(trend) ? (Math.abs(trend) < 0.3 ? 'steady' : `${trend > 0 ? 'rising' : 'falling'} ${Math.abs(trend).toFixed(1)}°/h`) : 'trend needs more readings'} <Tag s="MEASURED" /></span>
        </div>

        <div className="chip2">
          <span className="label"><Icon name="gauge" /> Pressure <Tag s="MEASURED" /></span>
          <span className="big2">{cap(insights.pressure_trend ?? 'collecting…')}</span>
          <span className="sub">{pressureHint(insights.pressure_trend)}</span>
          <span className="sub">{known(insights.pressure_change_3h) ? `${insights.pressure_change_3h > 0 ? '+' : ''}${fmt(insights.pressure_change_3h, 2)} inHg in 3 hours` : ''}</span>
        </div>

        <div className="chip2">
          <span className="label"><Icon name="wind" /> Wind <Tag s="MODEL" /></span>
          <span className="big2">{gust ? `Gusts to ${gust} mph` : `${fmt(f.conditions.wind_speed, 0, ' mph')} from ${f.conditions.wind_from ?? '—'}`}</span>
          <span className="sub">Now {fmt(f.conditions.wind_speed, 0, ' mph')} from {f.conditions.wind_from ?? '—'}, gusting {fmt(f.conditions.wind_gusts, 0, ' mph')}</span>
        </div>

        <div className="chip2">
          <span className="label"><Icon name="alert-triangle" /> Coming up <Tag s="OFFICIAL" /></span>
          <ul className="upnext">
            {alerts.slice(0, 3).map(a => (
              <li key={a.headline || a.event}><strong>{a.event}</strong> {a.starts && Date.parse(a.starts) > Date.now() ? `from ${dayTime(a.starts)}` : a.ends ? `until ${dayTime(a.ends)}` : ''}</li>
            ))}
            {topTide && <li>High tide <strong>{topTide.height.toFixed(1)} ft</strong> {dayTime(topTide.time)}</li>}
            {peak && <li>River crest <strong>{peak.stage.toFixed(1)} ft</strong> {dayTime(new Date(peak.time).toISOString())}</li>}
            {!alerts.length && !topTide && !peak && <li className="muted">Nothing official on the way</li>}
          </ul>
        </div>

        <div className="chip2">
          <span className="label"><Icon name="scale" /> Model check <Tag s="MODEL" /></span>
          {bias ? (
            <>
              <span className="big2">{Math.abs(bias.bias) < 0.8 ? 'On target' : `Running ${Math.abs(bias.bias).toFixed(1)}° ${bias.bias > 0 ? 'warm' : 'cool'}`}</span>
              <span className="sub">Against your station over {bias.n} readings. Shift the model's numbers by about {(-bias.bias).toFixed(1)}° to match your hill.</span>
            </>
          ) : <span className="sub">Needs a few hours of readings to compare.</span>}
        </div>
      </div>
    </section>
  );
}
