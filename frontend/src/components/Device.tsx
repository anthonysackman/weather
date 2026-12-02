import type { DeviceHealth } from '../types';
import { dayClock, fmt, span, timeOf } from '../format';

const LABEL = { on_time: 'On time', late: 'Late', offline: 'Offline', never: 'No readings yet' } as const;

// When the station last reported, when it should next, and what it missed
export function Device({ health, now }: { health: DeviceHealth | null; now: number }) {
  if (!health) return <section className="card"><p className="muted">Loading station status…</p></section>;
  if (health.state === 'never' || !health.last_at) {
    return <section className="card"><p className="muted">The station hasn't sent a reading yet.</p></section>;
  }

  const expected = health.expected_seconds;
  const lastMs = Date.parse(health.last_at);
  // Recompute from the clock so the countdown keeps moving between updates
  const age = Math.max(0, (now - lastMs) / 1000);
  const due = expected - age;
  const offlineAfter = health.offline_after_seconds ?? 900;
  const lateAfter = health.late_after_seconds ?? 450;
  const state = age > offlineAfter ? 'offline' : age > lateAfter ? 'late' : 'on_time';
  const hourly = health.hourly ?? [];
  const most = Math.max(12, ...hourly.map(h => h.count));

  return (
    <div className="devicegrid">
      <section className="card devstate">
        <header className="tagrow">
          <h3><i className="ti ti-antenna-bars-5" aria-hidden="true" /> Is it reporting?</h3>
          <span className={`pill ${state === 'on_time' ? 'live' : 'stale'}`}><i className="dot" />{LABEL[state]}</span>
        </header>
        <dl className="facts">
          <div><dt>Last reading</dt><dd>{timeOf(health.last_at)} <small>{span(age)} ago</small></dd></div>
          <div>
            <dt>{due >= 0 ? 'Next report due' : 'Report was due'}</dt>
            <dd>{timeOf(health.next_expected_at)} <small>{due >= 0 ? `in ${span(due)}` : `${span(-due)} overdue`}</small></dd>
          </div>
          <div><dt>Reports every</dt><dd>{span(expected)} <small>typically every {span(health.average_seconds)}</small></dd></div>
          <div><dt>Rain tips, last 24 h</dt><dd>{health.tips_24h ?? '—'} <small>sent by the gauge</small></dd></div>
          <div><dt>Longest gap, last 24 h</dt><dd>{span(health.longest_gap_seconds)}</dd></div>
        </dl>
        <p className="muted small">Shows Late after {span(lateAfter)} without a reading, Offline after {span(offlineAfter)}.</p>
      </section>

      <section className="card">
        <header className="tagrow"><h3><i className="ti ti-heartbeat" aria-hidden="true" /> How often it reports</h3></header>
        <dl className="facts">
          <div><dt>Last 24 hours</dt><dd>{fmt(health.day?.percent, 0, '%')} <small>{health.day?.received} of {health.day?.expected}</small></dd></div>
          <div><dt>Last 7 days</dt><dd>{fmt(health.week?.percent, 0, '%')} <small>{health.week?.received} of {health.week?.expected}</small></dd></div>
        </dl>
        <div className="beat" role="img" aria-label="Readings received in each of the last 24 hours">
          {hourly.map(h => (
            <i key={h.hour} title={`${h.hour.slice(11)}:00 UTC · ${h.count} readings`}
              style={{ height: `${Math.max(6, (h.count / most) * 100)}%` }}
              className={h.count >= 10 ? 'ok' : h.count > 0 ? 'some' : 'none'} />
          ))}
        </div>
        <p className="muted small">Each bar is one hour, oldest on the left. A full hour is about {Math.round(3600 / expected)}.</p>
      </section>

      <section className="card">
        <header className="tagrow"><h3><i className="ti ti-plug-connected-x" aria-hidden="true" /> Gaps over 10 minutes</h3></header>
        {health.outages && health.outages.length ? (
          <ul className="outages">
            {health.outages.map(o => (
              <li key={o.start}>
                <strong>{span(o.seconds)}</strong>{o.ongoing ? ' and counting' : ''}
                <small>{dayClock(o.start)} → {o.ongoing ? 'now' : timeOf(o.end)}</small>
              </li>
            ))}
          </ul>
        ) : <p className="muted">No gaps in the last 24 hours.</p>}
      </section>

      <section className="card recentlog">
        <header className="tagrow"><h3><i className="ti ti-list-details" aria-hidden="true" /> Recent readings</h3></header>
        <table>
          <thead><tr><th>Time</th><th>Since last</th><th>Rain tips</th><th>Gauge count</th><th>Temp</th><th>Humidity</th><th>Pressure</th></tr></thead>
          <tbody>
            {(health.recent ?? []).map(r => (
              <tr key={r.at} className={r.gap_seconds && r.gap_seconds > 600 ? 'gap' : ''}>
                <td>{timeOf(r.at)}</td><td>{r.gap_seconds === null ? '—' : span(r.gap_seconds)}</td>
                <td className={r.tips ? 'tips' : ''}>{r.tips ?? '—'}</td><td>{r.counter ?? '—'}</td><td>{fmt(r.temperature, 1, '°')}</td><td>{fmt(r.humidity, 0, '%')}</td><td>{fmt(r.pressure, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
