import { area, line, curveMonotoneX } from 'd3-shape';

// A tiny trend line with a soft fill, null readings leave gaps
export function Spark({ values, color }: { values: (number | null)[]; color: string }) {
  const known = values.filter((v): v is number => v !== null);
  if (known.length < 2) return <svg className="spark" viewBox="0 0 100 28" />;
  const lo = Math.min(...known), hi = Math.max(...known);
  const span = hi - lo || 1;
  const x = (i: number) => (i / (values.length - 1)) * 100;
  const y = (v: number) => 24 - ((v - lo) / span) * 20;
  const defined = (v: number | null) => v !== null;
  const l = line<number | null>().defined(defined).curve(curveMonotoneX).x((_, i) => x(i)).y(v => y(v as number));
  const a = area<number | null>().defined(defined).curve(curveMonotoneX).x((_, i) => x(i)).y0(28).y1(v => y(v as number));
  return (
    <svg className="spark" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
      <path d={a(values) ?? ''} fill={color} opacity="0.18" />
      <path d={l(values) ?? ''} fill="none" stroke={color} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
