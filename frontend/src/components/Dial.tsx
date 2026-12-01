import { arc } from 'd3-shape';
import { tempColor } from '../theme';
import { known } from '../format';

interface Props {
  value: number | null;            // measured now
  low: number | null; high: number | null;          // measured so far today
  forecastLow: number | null; forecastHigh: number | null; // model's range for today
  later: number | null;            // model temperature a few hours ahead
  label: string;
}

const MIN = 10, MAX = 100;
const START = -135 * Math.PI / 180, END = 135 * Math.PI / 180;
const angle = (t: number) => START + (Math.min(MAX, Math.max(MIN, t)) - MIN) / (MAX - MIN) * (END - START);
const R = 112, W = 14, C = 140;
const at = (a: number, r: number) => [C + Math.sin(a) * r, C - Math.cos(a) * r] as const;

// A temperature ring. Bright arc: your measured range today. Dot: now.
// Amber ticks: the model's high and low. Ghost dot: where the model puts it later.
export function Dial({ value, low, high, forecastLow, forecastHigh, later, label }: Props) {
  const track = arc()({ innerRadius: R - W, outerRadius: R, startAngle: START, endAngle: END });
  const steps = Array.from({ length: 18 }, (_, i) => MIN + i * 5);
  const range = known(low) && known(high)
    ? arc().cornerRadius(7)({ innerRadius: R - W - 1, outerRadius: R + 1, startAngle: angle(low), endAngle: Math.max(angle(high), angle(low) + 0.05) })
    : null;
  const tick = (t: number | null, key: string) => {
    if (!known(t)) return null;
    const [x1, y1] = at(angle(t), R + 5), [x2, y2] = at(angle(t), R + 16);
    return <line key={key} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#ffb454" strokeWidth="4" strokeLinecap="round" />;
  };
  const dot = known(value) ? at(angle(value), R - W / 2) : null;
  const ghost = known(later) ? at(angle(later), R - W / 2) : null;

  return (
    <svg className="dial" viewBox="0 0 280 262" role="img" aria-label={label}>
      <defs><filter id="glow"><feGaussianBlur stdDeviation="4" /></filter></defs>
      <path d={track ?? ''} transform={`translate(${C} ${C})`} fill="rgba(255,255,255,0.08)" />
      <g transform={`translate(${C} ${C})`}>
        {steps.map(t => (
          <path key={t} fill={tempColor(t + 2.5)} opacity="0.6"
            d={arc()({ innerRadius: R - W, outerRadius: R, startAngle: angle(t) + 0.006, endAngle: angle(t + 5) - 0.006 }) ?? ''} />
        ))}
        {range && <path d={range} fill="#fff" opacity="0.95" />}
        {range && <path d={range} fill="#fff" opacity="0.35" filter="url(#glow)" />}
      </g>
      {tick(forecastLow, 'fl')}{tick(forecastHigh, 'fh')}
      {ghost && <circle cx={ghost[0]} cy={ghost[1]} r="8" fill="none" stroke="#ffb454" strokeWidth="3" strokeDasharray="3 3" />}
      {dot && <circle cx={dot[0]} cy={dot[1]} r="9" fill={tempColor(value as number)} stroke="#fff" strokeWidth="3" />}
    </svg>
  );
}
