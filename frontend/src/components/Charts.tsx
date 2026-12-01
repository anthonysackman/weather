import { useEffect, useMemo, useRef, useState } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { RANGES, type History, type Metric, type Range } from '../types';
import { fmt, known } from '../format';

const META: Record<Metric, { title: string; unit: string; places: number; bars?: boolean }> = {
  temperature: { title: 'Temperature', unit: '°F', places: 1 },
  humidity: { title: 'Humidity', unit: '%', places: 0 },
  pressure: { title: 'Pressure', unit: ' inHg', places: 2 },
  rain: { title: 'Rain', unit: ' in', places: 2, bars: true },
};
const ALL = Object.keys(META) as Metric[];

const seconds = (time: string, resolution: History['resolution']) => {
  if (resolution === 'day') { const [y, m, d] = time.split('-').map(Number); return new Date(y, m - 1, d).getTime() / 1000; }
  return Date.parse(time) / 1000;
};
const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function MetricChart({ history, metric, tall, onFocus, compare }:
  { history: History; metric: Metric; tall: boolean; onFocus: () => void; compare: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const meta = META[metric];

  const data = useMemo(() => {
    const x = history.points.map(p => seconds(p.time, history.resolution));
    const col = (k: 'station' | 'estimate' | 'last_year') => history.points.map(p => p[metric][k]);
    return { x, station: col('station'), estimate: col('estimate'), last: col('last_year') };
  }, [history, metric]);

  const height = (w: number) => (tall ? (w < 520 ? 240 : 340) : w < 520 ? 170 : 190);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const bars = !!meta.bars;
    const station = css('--station'), forecast = css('--forecast'), last = css('--last-year');
    const grid = css('--grid'), muted = css('--muted');
    const hasEstimate = compare && data.estimate.some(known);
    const hasLast = compare && data.last.some(known);
    const sparse = data.x.length <= 40;
    const barPaths = uPlot.paths.bars?.({ size: [0.7, 60], radius: 0.25 });
    const line = (label: string, stroke: string, dash?: number[], width = 2): uPlot.Series => ({
      label, stroke, width, dash, spanGaps: false,
      points: { show: sparse && !bars, size: 5, fill: stroke },
      ...(bars ? { paths: barPaths, fill: stroke + 'cc' } : {}),
    });
    const series: uPlot.Series[] = [{}, line('Station', station, undefined, 2.4)];
    const cols: (number | null)[][] = [data.x, data.station];
    if (hasEstimate) {
      const s: uPlot.Series = line('Model', forecast, [6, 5], 1.8);
      // Rain is bars, so the model is drawn as a stepped line over them
      if (bars) { s.paths = uPlot.paths.stepped?.({ align: 1 }); s.fill = undefined; s.points = { show: sparse, size: 5, fill: forecast }; }
      series.push(s); cols.push(data.estimate);
    }
    if (hasLast) {
      const s: uPlot.Series = line('Last year', last, undefined, 1.4);
      if (bars) { s.paths = uPlot.paths.stepped?.({ align: 1 }); s.fill = undefined; }
      series.push(s); cols.push(data.last);
    }

    const plot = new uPlot({
      width: el.clientWidth, height: height(el.clientWidth), padding: [8, 6, 0, 0], legend: { show: false },
      cursor: { drag: { x: false, y: false }, y: false, sync: { key: 'station' }, points: { size: 8, fill: station, stroke: '#fff', width: 2 } },
      scales: {
        x: { time: true },
        y: {
          range: (_u, min, max) => {
            if (metric === 'humidity') return [Math.max(0, Math.floor(min - 5)), Math.min(100, Math.ceil(max + 5))];
            if (metric === 'rain') return [0, Math.max(0.08, max * 1.2)];
            const pad = (max - min) * 0.2 || (metric === 'pressure' ? 0.02 : 1);
            return [min - pad, max + pad];
          },
        },
      },
      axes: [
        { stroke: muted, grid: { show: false }, ticks: { show: false }, font: '11px system-ui' },
        { stroke: muted, grid: { stroke: grid, width: 1 }, ticks: { show: false }, size: 42, font: '11px system-ui',
          values: (_u, splits) => splits.map(v => (metric === 'rain' || metric === 'pressure' ? v.toFixed(2) : String(Math.round(v)))) },
      ],
      series,
      hooks: { setCursor: [u => setCursor(u.cursor.idx ?? null)] },
    }, cols as uPlot.AlignedData, el);
    const resize = new ResizeObserver(() => plot.setSize({ width: el.clientWidth, height: height(el.clientWidth) }));
    resize.observe(el);
    return () => { resize.disconnect(); plot.destroy(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, metric, meta.bars, tall, compare]);

  const lastIdx = data.station.map(known).lastIndexOf(true);
  // Rain adds up, so it reads as a total until a point is picked on the chart
  const totals = !!meta.bars && cursor === null;
  const at = cursor ?? (lastIdx >= 0 ? lastIdx : null);
  const total = (arr: (number | null)[]) => {
    const have = arr.filter(known);
    return have.length ? have.reduce((a, b) => a + b, 0) : null;
  };
  const v = (arr?: (number | null)[]) => {
    if (!arr) return '—';
    if (totals) return fmt(total(arr), meta.places, meta.unit);
    return at !== null ? fmt(arr[at], meta.places, meta.unit) : '—';
  };
  const when = totals ? `Total, ${history.range}` : at !== null && data.x[at] !== undefined
    ? new Date(data.x[at] * 1000).toLocaleString([], history.resolution === 'day'
      ? { weekday: 'short', month: 'short', day: 'numeric' } : { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '';
  const empty = !data.station.some(known);

  return (
    <section className={`card mchart ${tall ? 'tall' : ''}`}>
      <header className="mhead">
        <button className="mtitle" onClick={onFocus} aria-label={`${tall ? 'Show all charts' : `Focus ${meta.title}`}`}>
          <h3>{meta.title}</h3><i className={`ti ti-${tall ? 'layout-grid' : 'arrows-maximize'}`} />
        </button>
        <span className="muted when">{when}</span>
      </header>
      <div className="readout">
        <div><span className="tag station small">MEASURED</span><strong>{v(data.station)}</strong></div>
        {compare && data.estimate.some(known) && <div><span className="tag forecast small">MODEL</span><strong>{v(data.estimate)}</strong></div>}
        {compare && data.last.some(known) && <div><span className="tag lastyear small">LAST YEAR</span><strong>{v(data.last)}</strong></div>}
      </div>
      <div className="plot" ref={host} />
      {totals && !empty && <p className="muted small">Totals add up only the times that have data.</p>}
      {empty && <p className="muted pad">No station readings in this range yet.</p>}
    </section>
  );
}

interface Props {
  history: History | null; range: Range; onRange: (r: Range) => void;
  focus: Metric | null; onFocus: (m: Metric | null) => void;
}

export function Charts({ history, range, onRange, focus, onFocus }: Props) {
  const [compare, setCompare] = useState(true);
  const shown = focus ? [focus] : ALL;
  return (
    <section id="charts" aria-label="History">
      <div className="chartbar card">
        <div className="chips" role="group" aria-label="Time range">
          {RANGES.map(r => <button key={r} aria-pressed={r === range} onClick={() => onRange(r)}>{r}</button>)}
        </div>
        <div className="seg" role="group" aria-label="Which charts">
          <button aria-pressed={focus === null} onClick={() => onFocus(null)}>All</button>
          {ALL.map(m => <button key={m} aria-pressed={focus === m} onClick={() => onFocus(m)}>{META[m].title}</button>)}
        </div>
        <label className="toggle"><input type="checkbox" checked={compare} onChange={e => setCompare(e.target.checked)} /> Model &amp; last year</label>
      </div>
      {!history ? <p className="muted pad">Loading history…</p> : (
        <div className={`chartgrid ${focus ? 'one' : ''}`}>
          {shown.map(m => (
            <MetricChart key={m} history={history} metric={m} tall={!!focus} compare={compare}
              onFocus={() => onFocus(focus ? null : m)} />
          ))}
        </div>
      )}
    </section>
  );
}
