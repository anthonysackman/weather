import type { DeviceHealth } from '../types';
import { dayClock, fmt, span, timeOf } from '../format';

// Status of one thing, from how long ago it last arrived
function Row({ name, at, now, late, offline, down }:
  { name: string; at?: string | null; now: number; late: number; offline: number; down: string }) {
  const age = at ? Math.max(0, (now - Date.parse(at)) / 1000) : null;
  const level = age === null || age > offline ? 'bad' : age > late ? 'warn' : 'ok';
  return (
    <li className={level}>
      <i className="dot" />
      <span className="name">{name}</span>
      <strong>{level === 'bad' ? down : level === 'warn' ? 'Late' : 'Live'}</strong>
      <span className="when">{age === null ? '—' : level === 'ok' ? timeOf(at) : `${span(age)} ago`}</span>
    </li>
  );
}

// What is arriving from the station, and how reliably
export function Device({ health, now }: { health: DeviceHealth | null; now: number }) {
  if (!health) return <section className="card"><p className="muted">Loading…</p></section>;

  const late = health.late_after_seconds ?? 150;
  const offline = health.offline_after_seconds ?? 900;
  const hourly = health.hourly ?? [];
  const most = Math.max(60, ...hourly.map(h => h.count));
  const outages = health.outages ?? [];
  const recent = health.recent ?? [];

  return (
    <div className="stack">
      <section className="card">
        <ul className="statusrows">
          <Row name="Station" at={health.heard_at ?? health.last_at} now={now} late={late} offline={offline} down="Offline" />
          <Row name="Sensor" at={health.last_at} now={now} late={late} offline={offline} down="No data" />
        </ul>

        <dl className="stats">
          <div><dt>24 hours</dt><dd>{fmt(health.day?.percent, 0, '%')}</dd></div>
          <div><dt>7 days</dt><dd>{fmt(health.week?.percent, 0, '%')}</dd></div>
          <div><dt>Rain tips</dt><dd>{health.tips_24h ?? '—'}</dd></div>
        </dl>

        {hourly.length > 0 && (
          <div className="beat" role="img" aria-label="Reports received in each of the last 24 hours">
            {hourly.map(h => (
              <i key={h.hour} title={`${h.hour.slice(11)}:00 UTC · ${h.count} reports`}
                style={{ height: `${Math.max(6, (h.count / most) * 100)}%` }}
                className={h.count >= 40 ? 'ok' : h.count > 0 ? 'some' : 'none'} />
            ))}
          </div>
        )}

        {outages.length > 0 && (
          <ul className="outages">
            {outages.map(o => (
              <li key={o.start}>
                <span>{dayClock(o.start)} → {o.ongoing ? 'now' : timeOf(o.end)}</span>
                <strong>{span(o.seconds)}</strong>
              </li>
            ))}
          </ul>
        )}
      </section>

      {recent.length > 0 && (
        <section className="card recentlog">
          <header className="tagrow"><h3>Recent</h3></header>
          <table>
            <thead><tr><th>Time</th><th>Since last</th><th>Rain tips</th><th>Gauge count</th><th>Temp</th><th>Humidity</th><th>Pressure</th></tr></thead>
            <tbody>
              {recent.map(r => (
                <tr key={r.at} className={r.gap_seconds && r.gap_seconds > 360 ? 'gap' : ''}>
                  <td>{timeOf(r.at)}</td><td>{r.gap_seconds === null ? '—' : span(r.gap_seconds)}</td>
                  <td className={r.tips ? 'tips' : ''}>{r.tips ?? '—'}</td><td>{r.counter ?? '—'}</td><td>{fmt(r.temperature, 1, '°')}</td><td>{fmt(r.humidity, 0, '%')}</td><td>{fmt(r.pressure, 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
