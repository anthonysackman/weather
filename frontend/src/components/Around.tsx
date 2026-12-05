import { area, line, curveMonotoneX } from 'd3-shape';
import type { Current, Outlook, TideEvent } from '../types';
import { cap, dayTime, fmt, known, timeOf } from '../format';

const Icon = ({ name }: { name: string }) => <i className={`ti ti-${name}`} aria-hidden="true" />;
const Source = ({ children }: { children: string }) => <span className="tag source small">{children}</span>;

export function Wind({ o }: { o: Outlook }) {
  const c = o.forecast?.conditions;
  if (!c) return null;
  return (
    <section className="card around">
      <header className="tagrow"><h3><Icon name="wind" /> Wind</h3><Source>MODEL</Source></header>
      <div className="windrow">
        <svg viewBox="0 0 100 100" className="compass" aria-hidden="true">
          <circle cx="50" cy="50" r="44" className="ring" />
          {['N', 'E', 'S', 'W'].map((l, i) => (
            <text key={l} x={50 + Math.sin(i * Math.PI / 2) * 36} y={54 - Math.cos(i * Math.PI / 2) * 36} textAnchor="middle" className="svg-muted">{l}</text>
          ))}
          {known(c.wind_degrees) && (
            <g transform={`rotate(${c.wind_degrees + 180} 50 50)`}>
              <path d="M50 20 L58 52 L50 46 L42 52 Z" fill="#4cc9f0" />
            </g>
          )}
        </svg>
        <div>
          <div className="value">{fmt(c.wind_speed, 0, ' mph')}</div>
          <div className="muted">From {c.wind_from ?? '—'} · gusts {fmt(c.wind_gusts, 0)} mph</div>
        </div>
      </div>
    </section>
  );
}

export function Air({ o }: { o: Outlook }) {
  const a = o.air;
  if (!a) return null;
  const pct = Math.min(100, (a.aqi / 300) * 100);
  return (
    <section className="card around">
      <header className="tagrow"><h3><Icon name="leaf" /> Air quality</h3><Source>MODEL</Source></header>
      <div className="value">{fmt(a.aqi, 0)} <small>{a.category}</small></div>
      <div className="aqi"><i style={{ left: `${pct}%` }} /></div>
      <div className="muted">PM2.5 {fmt(a.pm2_5, 1)} µg/m³</div>
    </section>
  );
}

// WHO bands: how fast unprotected skin burns
const UV_BANDS = [
  { to: 3, name: 'Low', tip: 'No protection needed' },
  { to: 6, name: 'Moderate', tip: 'Sunscreen if out for hours' },
  { to: 8, name: 'High', tip: 'Cover up and use sunscreen' },
  { to: 11, name: 'Very high', tip: 'Shade midday, sunscreen' },
  { to: Infinity, name: 'Extreme', tip: 'Avoid midday sun' },
];
const uvBand = (v: number) => UV_BANDS.find(b => v < b.to)!;

export function UV({ o }: { o: Outlook }) {
  const c = o.forecast?.conditions;
  if (!c || !known(c.uv_max)) return null;
  const peak = Math.max(c.uv_max, 0);
  const band = uvBand(peak);
  const hours = (c.uv_hours ?? []).filter(h => h.uv > 0);
  const top = Math.max(peak, 3);
  return (
    <section className="card around">
      <header className="tagrow"><h3><Icon name="sun-electricity" /> UV index</h3><Source>MODEL</Source></header>
      <div className="value">{fmt(peak, 1)} <small>{band.name} today</small></div>
      <div className="aqi uv"><i style={{ left: `${Math.min(100, (peak / 11) * 100)}%` }} /></div>
      <div className="muted">
        {peak < 0.5 ? 'Next to no UV today.' : `${band.tip}${c.uv_peak_time ? ` · peaks ${timeOf(c.uv_peak_time)}` : ''}`}
        {known(c.uv_now) && c.is_day ? ` · now ${fmt(c.uv_now, 1)}` : ''}
      </div>
      {hours.length > 1 && (
        <div className="uvbars" role="img" aria-label="UV index by hour today">
          {hours.map(h => <i key={h.time} title={`${timeOf(h.time)}: ${h.uv.toFixed(1)}`} style={{ height: `${Math.max(8, (h.uv / top) * 100)}%` }} />)}
        </div>
      )}
    </section>
  );
}

const feet = (v: number) => `${Math.round(v).toLocaleString()} ft`;

// How high cloud forms over you: about 228 ft for every degree F that the
// temperature sits above the dew point
export function CloudBase({ c, stale }: { c: Current; stale: boolean }) {
  const t = c.current.temperature, dew = c.insights.dew_point;
  if (stale || !known(t) || !known(dew)) return null;
  const gap = Math.max(0, t - dew);
  const base = gap * 228;
  const fog = gap <= 1.5 ? 'Fog or mist is likely' : gap <= 4 ? 'Fog possible on a calm night' : 'Fog unlikely';
  return (
    <section className="card around">
      <header className="tagrow"><h3><Icon name="cloud" /> Cloud base</h3><Source>CALCULATED</Source></header>
      <div className="value">{gap <= 1 ? 'At the ground' : feet(base)} <small>{gap <= 1 ? 'in cloud' : 'above you'}</small></div>
      <div className="muted">{fog} · {gap.toFixed(1)}° above the dew point</div>
    </section>
  );
}

export function SnowLine({ o }: { o: Outlook }) {
  const g = o.ground;
  if (!g || !known(g.freezing_level)) return null;
  const snowing = (g.snowfall_24h ?? 0) > 0;
  const onGround = (g.snow_depth ?? 0) > 0;
  return (
    <section className="card around wide2">
      <header className="tagrow"><h3><Icon name="snowflake" /> Freezing level</h3><Source>MODEL</Source></header>
      <div className="value">{feet(g.freezing_level)} <small>now</small></div>
      <div className="muted">
        Next 24 h: {known(g.freezing_low) && known(g.freezing_high) ? `${feet(g.freezing_low)} to ${feet(g.freezing_high)}` : '—'}
        {' · '}{snowing ? `${fmt(g.snowfall_24h, 1)} in of snow expected` : 'no snow expected'}
        {onGround ? ` · ${fmt(g.snow_depth, 1)} in on the ground` : ''}
      </div>
    </section>
  );
}

export function Soil({ o }: { o: Outlook }) {
  const g = o.ground;
  if (!g || !known(g.soil_temperature)) return null;
  return (
    <section className="card around">
      <header className="tagrow"><h3><Icon name="plant" /> Soil</h3><Source>MODEL</Source></header>
      <div className="value">{fmt(g.soil_temperature, 0, '°')} <small>surface</small></div>
      <div className="muted">Moisture {fmt(g.soil_moisture, 0, '%')} · top inch of ground, modelled</div>
    </section>
  );
}

// Kp: how disturbed Earth's magnetic field is. At this latitude it takes a real storm.
const kpLabel = (kp: number) => (kp >= 7 ? 'Strong storm' : kp >= 5 ? 'Storm' : kp >= 4 ? 'Active' : 'Quiet');

// Whether a night is worth going out: needs the storm and a sky you can see through
function nightVerdict(kp: number, cloud: number | null) {
  if (kp < 5) return 'Unlikely';
  if (cloud !== null && cloud >= 70) return 'Too cloudy';
  if (kp >= 7) return 'Good chance';
  return cloud !== null && cloud >= 40 ? 'Possible, partly cloudy' : 'Possible';
}

export function Aurora({ o }: { o: Outlook }) {
  const a = o.aurora;
  if (!a || !known(a.now)) return null;
  const nights = a.nights ?? [];
  const day = (iso: string) => new Date(iso + 'T12:00').toLocaleDateString([], { weekday: 'short' });
  return (
    <section className="card around wide2">
      <header className="tagrow"><h3><Icon name="sparkles" /> Aurora</h3><Source>NOAA</Source></header>
      <div className="value">
        {known(a.chance) ? `${a.chance}%` : `Kp ${fmt(a.now, 1)}`} <small>{known(a.chance) ? 'chance overhead, next hour' : kpLabel(a.now)}</small>
      </div>
      <div className="muted">
        Kp {fmt(a.now, 1)} ({kpLabel(a.now).toLowerCase()})
        {known(a.chance_north) ? ` · ${a.chance_north}% toward the northern horizon` : ''}
      </div>
      {nights.length > 0 && (
        <table className="auroranights">
          <thead><tr><th>Night</th><th>Peak Kp</th><th>Cloud</th><th>Outlook</th></tr></thead>
          <tbody>
            {nights.map(n => (
              <tr key={n.date}>
                <td>{day(n.date)}</td><td>{fmt(n.max_kp, 1)}</td>
                <td>{known(n.cloud_cover) ? `${n.cloud_cover}%` : '—'}</td>
                <td>{nightVerdict(n.max_kp, n.cloud_cover)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="muted">Night is 6 PM to 6 AM. Kp is NOAA's 3-day forecast, cloud is the model's. Kp 5 or higher is usually needed this far south.</div>
    </section>
  );
}

export function River({ o }: { o: Outlook }) {
  const r = o.river;
  if (!r) return null;
  const flood = r.stages.minor;
  const pts = (l: [string, number][]) => l.map(([t, s]) => [Date.parse(t), s] as const);
  const obs = pts(r.observed), fc = r.forecast.length ? [obs[obs.length - 1], ...pts(r.forecast)] : [];
  const all = [...obs, ...fc];
  const x0 = all[0][0], x1 = all[all.length - 1][0];
  const top = Math.max(...all.map(p => p[1]), known(flood) && Math.max(...all.map(p => p[1])) >= flood * 0.6 ? flood : 0) * 1.08;
  const bottom = Math.min(...all.map(p => p[1])) * 0.9;
  const X = (t: number) => ((t - x0) / (x1 - x0 || 1)) * 300;
  const Y = (s: number) => 90 - ((s - bottom) / (top - bottom || 1)) * 80;
  const l = line<readonly [number, number]>().curve(curveMonotoneX).x(p => X(p[0])).y(p => Y(p[1]));
  const ar = area<readonly [number, number]>().curve(curveMonotoneX).x(p => X(p[0])).y0(90).y1(p => Y(p[1]));
  const margin = known(flood) ? (r.stage < flood ? `${(flood - r.stage).toFixed(1)} ft below flood stage` : `${cap(r.level)} flooding`) : '';
  return (
    <section className="card around wide2">
      <header className="tagrow"><h3><Icon name="ripple" /> {r.name || 'River'}</h3><Source>NOAA</Source></header>
      <div className="value">{fmt(r.stage, 1, ' ft')} <small>{cap(r.trend)}{margin && ` · ${margin}`}</small></div>
      <svg viewBox="0 0 300 100" className="mini" preserveAspectRatio="none" role="img" aria-label="River level">
        <path d={ar(obs) ?? ''} fill="#4cc9f0" opacity="0.18" />
        <path d={l(obs) ?? ''} fill="none" stroke="#4cc9f0" strokeWidth="2.2" vectorEffect="non-scaling-stroke" />
        {fc.length > 0 && <path d={l(fc) ?? ''} fill="none" stroke="#ffb454" strokeWidth="2" strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />}
        {known(flood) && flood < top && <line x1="0" x2="300" y1={Y(flood)} y2={Y(flood)} stroke="#ff6b6b" strokeDasharray="2 4" vectorEffect="non-scaling-stroke" />}
      </svg>
      {r.forecast_peak && <div className="muted">Forecast peak {r.forecast_peak.stage.toFixed(1)} ft, {dayTime(new Date(r.forecast_peak.time).toISOString())}</div>}
    </section>
  );
}

function tideHeight(events: (TideEvent & { at: number })[], time: number) {
  const i = events.findIndex(e => e.at > time);
  if (i < 1) return null;
  const a = events[i - 1], b = events[i];
  const part = (time - a.at) / (b.at - a.at);
  return a.height + (b.height - a.height) * (1 - Math.cos(Math.PI * part)) / 2;
}

export function Tides({ o }: { o: Outlook }) {
  if (!o.tides) return null;
  const events = o.tides.events.map(e => ({ ...e, at: Date.parse(e.time) }));
  const now = Date.now();
  const ahead = events.filter(e => e.at > now);
  const height = tideHeight(events, now);
  if (!ahead.length || height === null) return null;
  const hour = 3600000;
  const first = Math.max(events[0].at, now - 4 * hour), last = Math.min(events[events.length - 1].at, now + 32 * hour);
  const curve: (readonly [number, number])[] = [];
  for (let t = first; t < last; t += hour / 4) { const h = tideHeight(events, t); if (h !== null) curve.push([t, h]); }
  const lo = Math.min(...curve.map(p => p[1])) - 0.5, hi = Math.max(...curve.map(p => p[1])) + 0.5;
  const X = (t: number) => ((t - first) / (last - first || 1)) * 300;
  const Y = (h: number) => 90 - ((h - lo) / (hi - lo || 1)) * 80;
  const ar = area<readonly [number, number]>().curve(curveMonotoneX).x(p => X(p[0])).y0(95).y1(p => Y(p[1]));
  const l = line<readonly [number, number]>().curve(curveMonotoneX).x(p => X(p[0])).y(p => Y(p[1]));
  const next = ahead[0];
  const flood = (o.alerts ?? []).find(a => /coastal flood/i.test(a.event));
  const highs = ahead.filter(e => e.type === 'high');
  const peak = highs.length ? highs.reduce((a, b) => (b.height > a.height ? b : a)) : null;
  return (
    <section className="card around wide2 fullrow">
      <header className="tagrow"><h3><Icon name="wave-sine" /> Tides · {o.tides.name}</h3><Source>NOAA</Source></header>
      <div className="value">{next.type === 'high' ? 'Rising' : 'Falling'} to {next.height.toFixed(1)} ft <small>at {timeOf(new Date(next.at).toISOString())}</small></div>
      <svg viewBox="0 0 300 100" className="mini" preserveAspectRatio="none" role="img" aria-label="Predicted tide">
        <path d={ar(curve) ?? ''} fill="#4cc9f0" opacity="0.2" />
        <path d={l(curve) ?? ''} fill="none" stroke="#4cc9f0" strokeWidth="2.2" vectorEffect="non-scaling-stroke" />
        <line x1={X(now)} x2={X(now)} y1="0" y2="100" stroke="#fff" opacity="0.5" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="events">
        {ahead.slice(0, 4).map(e => (
          <div key={e.at}><span className="muted"><Icon name={e.type === 'high' ? 'arrow-up' : 'arrow-down'} /> {cap(e.type)}</span>
            <strong>{e.height.toFixed(1)} ft</strong><span className="muted">{dayTime(new Date(e.at).toISOString())}</span></div>
        ))}
      </div>
      <p className="muted note">
        {flood && peak ? `${flood.event}: high tide of ${peak.height.toFixed(1)} ft predicted ${dayTime(new Date(peak.at).toISOString()).toLowerCase()}. ` : ''}
        Predictions only: wind and storms can push water higher.
      </p>
    </section>
  );
}

export function SunCard({ o }: { o: Outlook }) {
  const s = o.sun;
  if (!s) return null;
  const now = Date.now();
  const rise = s.sunrise ? Date.parse(s.sunrise) : null, set = s.sunset ? Date.parse(s.sunset) : null;
  const part = rise && set && set > rise ? (now - rise) / (set - rise) : null;
  const up = part !== null && part >= 0 && part <= 1;
  const pt = (p: number) => [200 - 180 * Math.cos(Math.PI * p), 110 - 95 * Math.sin(Math.PI * p)];
  const [x, y] = pt(up ? (part as number) : 0);
  const span = (sec: number) => { const m = Math.round(sec / 60); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };
  let next = 'The sun has set';
  if (rise && now < rise) next = `Sunrise in ${span((rise - now) / 1000)}`;
  else if (set && now < set) next = `Sunset in ${span((set - now) / 1000)}`;
  else if (s.tomorrow_sunrise) next = `Sunrise tomorrow ${timeOf(s.tomorrow_sunrise)}`;
  return (
    <section className="card around">
      <header className="tagrow"><h3><Icon name="sun-high" /> Sun</h3><Source>CALCULATED</Source></header>
      <div className="value">{next}</div>
      <svg viewBox="0 0 400 130" className="sunarc" aria-hidden="true">
        <line x1="4" y1="110" x2="396" y2="110" className="ring" />
        <path d="M 20 110 A 180 95 0 0 1 380 110" fill="none" className="ring" strokeDasharray="3 6" />
        {up && <path d={`M 20 110 A 180 95 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)}`} fill="none" stroke="#ffcc4d" strokeWidth="4" strokeLinecap="round" />}
        {up && <circle cx={x} cy={y} r="11" fill="#ffcc4d" stroke="#0b1220" strokeWidth="3" />}
      </svg>
      <div className="events">
        <div><span className="muted">Sunrise</span><strong>{timeOf(s.sunrise)}</strong></div>
        <div><span className="muted">Sunset</span><strong>{timeOf(s.sunset)}</strong></div>
        <div><span className="muted">Daylight</span><strong>{known(s.day_length) ? span(s.day_length) : '—'}</strong></div>
      </div>
    </section>
  );
}

export function MoonCard({ o }: { o: Outlook }) {
  const m = o.moon;
  if (!m) return null;
  const curve = Math.cos(m.angle * Math.PI / 180);
  const w = (46 * Math.abs(curve)).toFixed(1);
  const lit = `M 50 4 A 46 46 0 0 1 50 96 A ${w} 46 0 0 ${curve > 0 ? 0 : 1} 50 4 Z`;
  const flip = m.angle > 180 ? 'translate(100 0) scale(-1 1)' : undefined;
  const d = (v?: string) => (v ? new Date(v).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '—');
  return (
    <section className="card around wide2">
      <header className="tagrow"><h3><Icon name="moon" /> Moon</h3><Source>CALCULATED</Source></header>
      <div className="windrow">
        <svg viewBox="0 0 100 100" className="moondisc" aria-hidden="true">
          <circle cx="50" cy="50" r="46" fill="#3a3f4d" />
          <path d={lit} fill="#ece8d2" transform={flip} />
        </svg>
        <div><div className="value">{m.phase}</div><div className="muted">{m.illumination}% lit</div></div>
      </div>
      <div className="events">
        <div><span className="muted">Next full</span><strong>{d(m.next_full)}</strong></div>
        <div><span className="muted">Next new</span><strong>{d(m.next_new)}</strong></div>
      </div>
    </section>
  );
}

export function Radar({ o }: { o: Outlook }) {
  if (!o.radar) return null;
  return (
    <section className="card around wide2 radarcard">
      <header className="tagrow"><h3><Icon name="radar-2" /> Radar</h3><Source>NWS</Source></header>
      <img className="radar" alt="Animated radar loop from the National Weather Service"
        src={`${o.radar}?t=${Math.floor(Date.now() / 300000)}`} loading="lazy" />
    </section>
  );
}
