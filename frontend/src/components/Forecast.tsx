import type { Outlook } from '../types';
import { iconFor, tempColor } from '../theme';
import { cap, clock, dayName, fmt, hourLabel, known } from '../format';

const Icon = ({ name }: { name: string }) => <i className={`ti ti-${name}`} aria-hidden="true" />;

export function Forecast({ outlook, measuredTemp }: { outlook: Outlook; measuredTemp: number | null }) {
  const f = outlook.forecast;
  if (!f) return null;
  const c = f.conditions;
  const hours = f.hourly.slice(0, 24);
  const temps = hours.map(h => h.temperature);
  const lo = Math.min(...temps), hi = Math.max(...temps);
  const W = 56, H = 170;
  const y = (t: number) => 54 + (1 - (t - lo) / (hi - lo || 1)) * 50;
  const pts = hours.map((h, i) => [i * W + W / 2, y(h.temperature)] as const);
  const path = pts.map(([x, py], i) => `${i ? 'L' : 'M'}${x},${py}`).join(' ');

  const days = f.daily;
  const coldest = Math.min(...days.map(d => d.low));
  const spread = Math.max(...days.map(d => d.high)) - coldest || 1;

  return (
    <section className="forecast card" id="forecast" aria-label="Forecast">
      <header className="tagrow">
        <span className="tag forecast"><i className="dot" />FORECAST · Open-Meteo</span>
        <span className="muted">Modelled, not measured here</span>
      </header>

      <div className="fnow">
        <Icon name={iconFor(c.kind, c.is_day)} />
        <div>
          <div className="fdesc">{cap(c.description)}</div>
          <div className="muted">
            Forecast {fmt(c.low, 0, '°')} to {fmt(c.high, 0, '°')}
            {known(c.feels_like) && ` · feels like ${fmt(c.feels_like, 0, '°')}`}
            {known(measuredTemp) && known(c.temperature) && Math.abs(measuredTemp - c.temperature) >= 3 &&
              ` · model says ${fmt(c.temperature, 0, '°')} right now`}
          </div>
        </div>
        <div className="sunline muted"><Icon name="sunrise" /> {clock(c.sunrise)} <Icon name="sunset" /> {clock(c.sunset)}</div>
      </div>

      <ul className="callouts">
        {f.callouts.map((co, i) => <li key={i} className={i === 0 ? 'first' : ''}><Icon name={co.icon} />{co.text}</li>)}
      </ul>

      <h3 className="sub-h">Next 24 hours</h3>
      <div className="hscroll">
        <svg width={hours.length * W} height={H + 24} role="img" aria-label="Hourly temperature and chance of rain">
          <defs>
            <linearGradient id="hl" x1="0" x2="1">
              {pts.map(([x], i) => <stop key={i} offset={x / (hours.length * W)} stopColor={tempColor(hours[i].temperature)} />)}
            </linearGradient>
          </defs>
          <path d={path} fill="none" stroke="url(#hl)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          {hours.map((h, i) => {
            const x = i * W + W / 2;
            const chance = h.chance ?? 0;
            return (
              <g key={h.time}>
                <text x={x} y="16" className="svg-muted" textAnchor="middle">{i === 0 ? 'Now' : hourLabel(h.time)}</text>
                <circle cx={x} cy={pts[i][1]} r="4.5" fill={tempColor(h.temperature)} stroke="#0b1220" strokeWidth="2" />
                <text x={x} y={pts[i][1] - 12} className="svg-strong" textAnchor="middle">{Math.round(h.temperature)}°</text>
                <foreignObject x={x - 12} y={H - 58} width="24" height="24"><Icon name={iconFor(h.kind, h.is_day)} /></foreignObject>
                <rect x={x - 6} y={H - 8 - chance * 0.5} width="12" height={chance * 0.5 || 1} rx="3" fill="#6ea8ff" opacity={chance ? 0.85 : 0.25} />
                <text x={x} y={H + 14} className="svg-rain" textAnchor="middle">{chance}%</text>
              </g>
            );
          })}
        </svg>
      </div>

      <h3 className="sub-h">7 days</h3>
      <ul className="days">
        {days.map((d, i) => (
          <li key={d.date}>
            <span className="dn">{dayName(d.date, i)}</span>
            <Icon name={iconFor(d.kind)} />
            <span className="muted r">{fmt(d.low, 0, '°')}</span>
            <span className="track">
              <span className="span" style={{
                left: `${(d.low - coldest) / spread * 100}%`, width: `${(d.high - d.low) / spread * 100}%`,
                background: `linear-gradient(90deg, ${tempColor(d.low)}, ${tempColor(d.high)})`,
              }} />
            </span>
            <span>{fmt(d.high, 0, '°')}</span>
            <span className="rain">{fmt(d.precipitation, 2, ' in')}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
