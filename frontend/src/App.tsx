import { useEffect, useState } from 'react';
import { useStation } from './useStation';
import type { Metric } from './types';
import { Sky } from './components/Sky';
import { Hero } from './components/Hero';
import { Charts } from './components/Charts';
import { Picture } from './components/Picture';
import { Forecast } from './components/Forecast';
import { Device } from './components/Device';
import { Alerts } from './components/Alerts';
import { Air, Aurora, CloudBase, MoonCard, Radar, River, SnowLine, Soil, SunCard, Tides, UV, Wind } from './components/Around';
import { ago } from './format';

const TABS = [
  { id: 'now', label: 'Now', icon: 'gauge' },
  { id: 'forecast', label: 'Forecast', icon: 'cloud-rain' },
  { id: 'around', label: 'Around', icon: 'compass' },
  { id: 'device', label: 'Station', icon: 'antenna-bars-5' },
] as const;

export function App() {
  const s = useStation();
  const [focus, setFocus] = useState<Metric | null>(null);
  const [tab, setTab] = useState<string>('now');

  // Highlight the tab whose section is on screen
  useEffect(() => {
    const seen = new Map<string, number>();
    const io = new IntersectionObserver(entries => {
      for (const e of entries) seen.set(e.target.id, e.intersectionRatio);
      const best = [...seen.entries()].sort((a, b) => b[1] - a[1])[0];
      if (best && best[1] > 0) setTab(best[0]);
    }, { threshold: [0, 0.25, 0.5, 0.75, 1] });
    TABS.forEach(t => { const el = document.getElementById(t.id); if (el) io.observe(el); });
    return () => io.disconnect();
  }, [s.current, s.outlook]);

  const conditions = s.outlook?.forecast?.conditions;
  const live = s.connected && !s.stale;

  if (s.waiting) return <><Sky /><p className="center">Waiting for the station's first upload.</p></>;
  if (!s.current) return <><Sky /><p className="center">{s.error ? `Could not load weather data: ${s.error}` : 'Loading…'}</p></>;

  return (
    <>
      <Sky kind={conditions?.kind} isDay={conditions?.is_day} />
      <header className="topbar">
        <h1>Weather Station</h1>
        <a className={`pill ${live ? 'live' : s.stale ? 'stale' : ''}`} href="#device" title="Station status"
          onClick={e => { e.preventDefault(); document.getElementById('device')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
          <i className="dot" />
          {s.stale ? (s.health?.state === 'sensor_fault' ? 'Sensor fault' : `Offline · ${ago(s.current.current.at, s.now)}`) : s.connected ? 'Live' : 'Reconnecting…'}
        </a>
        <a className="link" href="/rain">Rain details <i className="ti ti-arrow-right" /></a>
      </header>

      <main>
        {s.outlook && <Alerts alerts={s.outlook.alerts} />}

        <div id="now" className="nowgrid">
          <Hero current={s.current} outlook={s.outlook} day={s.day} stale={s.stale} sensorFault={s.health?.state === 'sensor_fault'}
            connected={s.connected} now={s.now} metric={focus} onMetric={m => setFocus(focus === m ? null : m)} />
        </div>
        <Charts history={s.history} range={s.range} onRange={s.setRange} focus={focus} onFocus={setFocus} />

        <div id="forecast" className="stack">
          {s.outlook ? (
            <>
              <Picture current={s.current} outlook={s.outlook} stale={s.stale} />
              <Forecast outlook={s.outlook} measuredTemp={s.stale ? null : s.current.current.temperature} />
            </>
          ) : <p className="muted pad">Loading forecast…</p>}
        </div>

        {s.outlook && (
          <div id="around" className="aroundgrid">
            <Wind o={s.outlook} /><Air o={s.outlook} /><UV o={s.outlook} /><SunCard o={s.outlook} />
            <CloudBase c={s.current} stale={s.stale} /><SnowLine o={s.outlook} /><Soil o={s.outlook} /><Aurora o={s.outlook} />
            <MoonCard o={s.outlook} />
            <River o={s.outlook} /><Tides o={s.outlook} /><Radar o={s.outlook} />
          </div>
        )}

        <div id="device" className="stack"><Device health={s.health} now={s.now} /></div>

        <p className="footnote">
          <strong>MEASURED</strong> is your station. <strong>MODEL</strong> and <strong>FORECAST</strong> are from{' '}
          <a href="https://open-meteo.com/">Open-Meteo</a>. Alerts and radar come from the{' '}
          <a href="https://www.weather.gov/">National Weather Service</a>; river levels and tide predictions from{' '}
          <a href="https://www.noaa.gov/">NOAA</a>. Sun and moon are calculated here. Hobby page: in an emergency,
          follow official sources directly.
        </p>
      </main>

      <nav className="tabbar" aria-label="Sections">
        {TABS.map(t => (
          <a key={t.id} href={`#${t.id}`} className={tab === t.id ? 'on' : ''}
            onClick={e => { e.preventDefault(); document.getElementById(t.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
            <i className={`ti ti-${t.icon}`} /><span>{t.label}</span>
          </a>
        ))}
      </nav>
    </>
  );
}
