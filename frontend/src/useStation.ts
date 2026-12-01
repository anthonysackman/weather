import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchCurrent, fetchHealth, fetchHistory, fetchOutlook, listen, type LiveMessage } from './api';
import type { Current, DeviceHealth, History, Outlook, Range } from './types';

export const STALE_MS = 15 * 60 * 1000;
const OUTLOOK_MS = 5 * 60 * 1000;

function savedRange(): Range {
  try {
    const r = localStorage.getItem('station-range') as Range | null;
    if (r && ['1h', '3h', '6h', '12h', '24h', '7d', '30d', '1y'].includes(r)) return r;
  } catch { /* storage blocked */ }
  return '24h';
}

export function useStation() {
  const [current, setCurrent] = useState<Current | null>(null);
  const [outlook, setOutlook] = useState<Outlook | null>(null);
  const [history, setHistory] = useState<History | null>(null);
  const [day, setDay] = useState<History | null>(null); // last 24 h, whatever the charts show
  const [health, setHealth] = useState<DeviceHealth | null>(null);
  const [range, setRangeState] = useState<Range>(savedRange);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [now, setNow] = useState(Date.now());
  const rangeRef = useRef(range);
  const currentRef = useRef<Current | null>(null);
  const outlookAt = useRef(0);
  const healthAt = useRef(0);
  currentRef.current = current;
  rangeRef.current = range;

  const loadHistory = useCallback(async (asked: Range) => {
    try {
      const h = await fetchHistory(asked);
      // Ignore a slow reply if another range was picked meanwhile
      if (asked === rangeRef.current && h.configured) setHistory(h);
    } catch (e) { setError((e as Error).message); }
  }, []);

  const loadDay = useCallback(async () => {
    try { const h = await fetchHistory('24h'); if (h.configured) setDay(h); } catch { /* keep the last one */ }
  }, []);

  const loadOutlook = useCallback(async () => {
    outlookAt.current = Date.now();
    try {
      const o = await fetchOutlook();
      if (o.configured) setOutlook(o);
    } catch { setOutlook(prev => (prev ? { ...prev, alerts: null } : prev)); }
  }, []);

  const loadHealth = useCallback(async () => {
    try { const h = await fetchHealth(); if (h.configured) setHealth(h); } catch { /* keep the last picture */ }
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const c = await fetchCurrent();
      if (!c.configured) { setWaiting(true); return; }
      setWaiting(false); setError(null); setCurrent(c);
      await Promise.all([loadHistory(rangeRef.current), loadDay()]);
    } catch (e) { setError((e as Error).message); }
  }, [loadHistory, loadDay]);

  const setRange = useCallback((r: Range) => {
    setRangeState(r); rangeRef.current = r;
    try { localStorage.setItem('station-range', r); } catch { /* storage blocked */ }
    void loadHistory(r);
  }, [loadHistory]);

  useEffect(() => {
    void loadAll(); void loadOutlook(); void loadHealth();
    const receive = (m: LiveMessage) => {
      const c = currentRef.current;
      // A first upload or new rain needs figures only the server can total
      void loadHealth();
      if (!c || (m.new_tips ?? 0) > 0) { void loadAll(); return; }
      if (m.current) {
        const t = m.current.temperature;
        const today = { ...c.today };
        if (t !== null) { today.high = Math.max(today.high ?? t, t); today.low = Math.min(today.low ?? t, t); }
        setCurrent({ ...c, today, current: { ...m.current, online: true } });
      }
      if (m.history_changed) void loadAll();
    };
    const stop = listen(receive, open => { setConnected(open); if (open) void loadAll(); });
    const tick = window.setInterval(() => {
      setNow(Date.now());
      if (Date.now() - outlookAt.current >= OUTLOOK_MS) void loadOutlook();
      if (Date.now() - healthAt.current >= 60000) { healthAt.current = Date.now(); void loadHealth(); }
    }, 5000);
    const visible = () => { if (document.visibilityState === 'visible') { void loadAll(); void loadOutlook(); void loadHealth(); } };
    document.addEventListener('visibilitychange', visible);
    return () => { stop(); window.clearInterval(tick); document.removeEventListener('visibilitychange', visible); };
  }, [loadAll, loadOutlook, loadHealth]);

  const at = current?.current.at ?? null;
  const stale = !at || now - Date.parse(at) >= STALE_MS;
  return { current, outlook, history, day, health, range, setRange, connected, error, waiting, now, stale };
}
