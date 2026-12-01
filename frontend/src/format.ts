export const known = (v: number | null | undefined): v is number => v !== null && v !== undefined && !Number.isNaN(v);
export const fmt = (v: number | null | undefined, places = 0, unit = ''): string =>
  known(v) ? `${v.toFixed(places)}${unit}` : '—';
export const cap = (s: string | null | undefined) => (s ? s[0].toUpperCase() + s.slice(1) : '');

// Forecast times arrive already local to the station, so read them as written
export function clock(stamp?: string | null): string {
  if (!stamp) return '—';
  const hour = Number(stamp.slice(11, 13));
  return `${hour % 12 || 12}:${stamp.slice(14, 16)} ${hour < 12 ? 'AM' : 'PM'}`;
}
export const hourLabel = (stamp: string) => clock(stamp).replace(':00 ', '').toLowerCase();

export const timeOf = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '—';

export function dayName(date: string, i: number): string {
  if (i === 0) return 'Today';
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString([], { weekday: 'short' });
}

export function dayTime(iso: string): string {
  const when = new Date(iso);
  const days = Math.round((new Date(when).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000);
  const day = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : when.toLocaleDateString([], { weekday: 'short' });
  return `${day} ${timeOf(iso)}`;
}

export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'never';
  const s = Math.max(0, Math.floor((now - Date.parse(iso)) / 1000));
  if (s < 10) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h} h ${m % 60} min ago` : `${Math.floor(h / 24)} days ago`;
}

// "4 min", "1 h 5 min", "2 days": a length of time
export function span(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return '—';
  const m = Math.round(seconds / 60);
  if (m < 1) return `${Math.round(seconds)} s`;
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
  return `${Math.floor(h / 24)} days`;
}

export const dayClock = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '—';
