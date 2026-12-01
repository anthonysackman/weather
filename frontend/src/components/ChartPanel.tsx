import { useEffect, useMemo, useRef, useState } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { RANGES, type History, type Metric, type Range } from '../types';
import { fmt, known } from '../format';

interface Props {
  history: History | null; metric: Metric; onMetric: (m: Metric) => void;
  range: Range; onRange: (r: Range) => void;
}

const META: Record<Metric, { title: string; unit: string; places: number; bars?: boolean }> = {
  temperature: { title: 'Temperature', unit: '°F', places: 1 },
  humidity: { title: 'Humidity', unit: '%', places: 0 },
  pressure: { title: 'Pressure', unit: ' inHg', places: 2 },
  rain: { title: 'Rain', unit: ' in', places: 2, bars: true },
};
const RANGE_LABEL: Record<Range, string> = { '1h': '1h', '3h': '3h', '6h': '6h', '12h': '12h', '24h': '24h', '7d': '7d', '30d': '30d', '1y': '1y' };

const seconds = (time: string, resolution: History['resolution']) => {
  if (resolution === 'day') { const [y, m, d] = time.split('-').map(Number); return new Date(y, m - 1, d).getTime() / 1000; }
  return Date.parse(time) / 1000;
};
const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export function ChartPanel({ history, metric, onMetric, range, onRange }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const meta = META[metric];

  const data = useMemo(() => {
    if (!history) return null;
    const x = history.points.map(p => seconds(p.time, history.resolution));
    const col = (k: 'station' | 'estimate' | 'last_year') => history.points.map(p => p[metric][k]);
    return { x, station: col('station'), estimate: col('estimate'), last: col('last_year') };
  }, [history, metric]);

  useEffect(() => {
    const el = host.current;
    if (!el || !data) return;
    const bars = !!meta.bars;
    const compact = el.clientWidth < 520;
    const station = css('--station'), forecast = css('--forecast'), last = css('--last-year');
    const grid = css('--grid'), muted = css('--muted');
    const hasEstimate = data.estimate.some(known);
    const hasLast = data.last.some(known);
    const barPaths = uPlot.paths.bars?.({ size: [0.7, 60], radius: 0.25 });

    // Short ranges have few readings, so show each one as a point
    const sparse = data.x.length <= 40;
    const line = (label: string, stroke: string, dash?: number[], width = 2): uPlot.Series => ({
      label, stroke, width, dash, spanGaps: false,
      points: { show: sparse && !bars, size: 5, fill: stroke },
      ...(bars ? { paths: barPaths, fill: stroke + 'cc' } : {}),
    });
    const series: uPlot.Series[] = [{}, line('Station', station, undefined, 2.4)];
    const cols: (number | null)[][] = [data.x, data.station];
    if (hasEstimate) { series.push(line('Forecast model', forecast, [6, 5], 1.8)); cols.push(data.estimate); }
    if (hasLast && !bars) { series.push(line('Last year', last, undefined, 1.4)); cols.push(data.last); }

    const opts: uPlot.Options = {
      width: el.clientWidth, height: compact ? 230 : 340,
      padding: [10, 6, 0, 0],
      legend: { show: false },
      cursor: { drag: { x: false, y: false }, points: { size: 9, fill: station, stroke: '#fff', width: 2 }, y: false },
      scales: {
        x: { time: true },
        y: {
          range: (_u, min, max) => {
            if (metric === 'humidity') return [Math.max(0, Math.floor(min - 5)), Math.min(100, Math.ceil(max + 5))];
            if (metric === 'rain') return [0, Math.max(0.08, max * 1.2)];
            const pad = (max - min) * 0.2 || 1;
            return [min - pad, max + pad];
          },
        },
      },
      axes: [
        { stroke: muted, grid: { show: false }, ticks: { show: false }, font: '12px system-ui' },
        { stroke: muted, grid: { stroke: grid, width: 1 }, ticks: { show: false }, size: 46, font: '12px system-ui',
          values: (_u, splits) => splits.map(v => (metric === 'rain' ? v.toFixed(2) : metric === 'pressure' ? v.toFixed(2) : String(Math.round(v)))) },
      ],
      series,
      hooks: { setCursor: [u => setCursor(u.cursor.idx ?? null)] },
    };

    const plot = new uPlot(opts, cols as uPlot.AlignedData, el);
    const resize = new ResizeObserver(() => plot.setSize({ width: el.clientWidth, height: el.clientWidth < 520 ? 230 : 340 }));
    resize.observe(el);
    return () => { resize.disconnect(); plot.destroy(); };
  }, [data, metric, meta.bars]);

  // The readout follows the pointer, and rests on the newest reading
  const last = data ? data.station.map(known).lastIndexOf(true) : -1;
  const at = cursor ?? (last >= 0 ? last : null);
  const when = data && at !== null && data.x[at] !== undefined
    ? new Date(data.x[at] * 1000).toLocaleString([], history?.resolution === 'day'
      ? { weekday: 'short', month: 'short', day: 'numeric' }
      : { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '';
  const v = (arr?: (number | null)[]) => (at !== null && arr ? fmt(arr[at], meta.places, meta.unit) : '—');

  return (
    <section className="chartpanel card" aria-label="History">
      <header className="chartbar">
        <div className="seg" role="group" aria-label="Metric">
          {(Object.keys(META) as Metric[]).map(m => (
            <button key={m} aria-pressed={m === metric} onClick={() => onMetric(m)}>{META[m].title}</button>
          ))}
        </div>
      </header>

      <div className="readout">
        <div>
          <span className="tag station small">MEASURED</span>
          <strong>{v(data?.station)}</strong>
        </div>
        {data?.estimate.some(known) && (
          <div><span className="tag forecast small">MODEL</span><strong>{v(data.estimate)}</strong></div>
        )}
        {data?.last.some(known) && !meta.bars && (
          <div><span className="tag lastyear small">LAST YEAR</span><strong>{v(data.last)}</strong></div>
        )}
        <span className="muted when">{when}</span>
      </div>

      <div className="plot" ref={host} />
      {!history && <p className="muted pad">Loading history…</p>}
      {history && !history.points.some(p => known(p[metric].station)) && (
        <p className="muted pad">No station readings in this range yet.</p>
      )}

      <div className="chips" role="group" aria-label="Time range">
        {RANGES.map(r => (
          <button key={r} aria-pressed={r === range} onClick={() => onRange(r)}>{RANGE_LABEL[r]}</button>
        ))}
      </div>
    </section>
  );
}
