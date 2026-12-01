import { scaleLinear } from 'd3-scale';
import { interpolateRgb } from 'd3-interpolate';
import type { Kind } from './types';

// Cold to hot, used by the dial and the range bars
export const tempColor = scaleLinear<string>()
  .domain([10, 32, 50, 68, 85, 100])
  .range(['#6a5cff', '#3aa0ff', '#3dd9b0', '#f4d35e', '#ff8a3d', '#ff4d4d'])
  .interpolate(interpolateRgb)
  .clamp(true);

export const ICONS: Record<Kind, string> = {
  clear: 'sun', partly: 'haze', cloudy: 'cloud', fog: 'mist', drizzle: 'cloud-rain',
  rain: 'cloud-rain', snow: 'cloud-snow', storm: 'cloud-storm',
};
export const iconFor = (kind: Kind, isDay = true) =>
  !isDay && (kind === 'clear' || kind === 'partly') ? 'moon-stars' : ICONS[kind] ?? 'cloud';

// Sky gradients by condition, kept dark enough for white text
export function skyGradient(kind: Kind | undefined, isDay: boolean | undefined): [string, string] {
  const day = isDay !== false;
  switch (kind) {
    case 'clear': return day ? ['#1d6fd1', '#0b2f66'] : ['#0a1233', '#1d2c5e'];
    case 'partly': return day ? ['#3a6ea5', '#16315a'] : ['#0e1a3d', '#27365f'];
    case 'rain': case 'drizzle': return ['#26405c', '#0d1a2b'];
    case 'storm': return ['#2f2a54', '#0f0d22'];
    case 'snow': return ['#4a6682', '#1d2b3a'];
    case 'fog': return ['#5b6671', '#2a313a'];
    default: return day ? ['#44546a', '#1b2533'] : ['#1a2233', '#0b1019'];
  }
}
