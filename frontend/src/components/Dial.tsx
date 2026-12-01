import { arc } from 'd3-shape';
import { tempColor } from '../theme';
import { known } from '../format';

interface Props { value: number | null; low: number | null; high: number | null; label: string }

const MIN = 10, MAX = 100;
const START = -135 * Math.PI / 180, END = 135 * Math.PI / 180;
const angle = (t: number) => START + (Math.min(MAX, Math.max(MIN, t)) - MIN) / (MAX - MIN) * (END - START);

// A temperature ring: the whole scale in color, today's range bright, now as a dot
export function Dial({ value, low, high, label }: Props) {
  const R = 112, W = 14, C = 140;
  const track = arc()({ innerRadius: R - W, outerRadius: R, startAngle: START, endAngle: END });
  const ticks = Array.from({ length: 19 }, (_, i) => MIN + i * 5);
  const range = known(low) && known(high)
    ? arc().cornerRadius(7)({ innerRadius: R - W - 1, outerRadius: R + 1, startAngle: angle(low), endAngle: Math.max(angle(high), angle(low) + 0.04) })
    : null;
  const dot = known(value) ? angle(value) : null;
  // d3 measures angles from twelve o'clock, so convert for plain trigonometry
  const dx = dot === null ? 0 : C + Math.sin(dot) * (R - W / 2);
  const dy = dot === null ? 0 : C - Math.cos(dot) * (R - W / 2);

  return (
    <svg className="dial" viewBox="0 0 280 270" role="img" aria-label={label}>
      <defs>
        <filter id="glow"><feGaussianBlur stdDeviation="4" /></filter>
      </defs>
      <g transform={`translate(${C} ${C})`}>
        <path d={track ?? ''} fill="rgba(255,255,255,0.08)" />
        {ticks.slice(0, -1).map(t => {
          const seg = arc()({ innerRadius: R - W, outerRadius: R, startAngle: angle(t) + 0.006, endAngle: angle(t + 5) - 0.006 });
          return <path key={t} d={seg ?? ''} fill={tempColor(t + 2.5)} opacity="0.6" />;
        })}
        {range && <path d={range} fill="#fff" opacity="0.95" />}
        {range && <path d={range} fill="#fff" opacity="0.35" filter="url(#glow)" />}
      </g>
      {dot !== null && <circle cx={dx} cy={dy} r="9" fill={tempColor(value as number)} stroke="#fff" strokeWidth="3" />}
    </svg>
  );
}
