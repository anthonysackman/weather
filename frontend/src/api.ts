import type { Current, DeviceHealth, History, Outlook, Range } from './types';

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return response.json() as Promise<T>;
}

export const fetchCurrent = () => getJson<Current>('/api/station');
export const fetchOutlook = () => getJson<Outlook>('/api/station/outlook');
export const fetchHealth = () => getJson<DeviceHealth>('/api/station/health');
export const fetchHistory = (range: Range) => getJson<History>(`/api/station/history?range=${range}`);

export interface LiveMessage {
  new_tips?: number;
  history_changed?: boolean;
  current?: Current['current'];
}

// One upload from the station, pushed by the server
export function listen(onMessage: (m: LiveMessage) => void, onState: (open: boolean) => void): () => void {
  let source: EventSource | null = null;
  let timer: number | undefined;
  const open = () => {
    source = new EventSource('/api/station/stream');
    source.onopen = () => onState(true);
    source.onmessage = e => onMessage(JSON.parse(e.data));
    source.onerror = () => {
      onState(false);
      if (source?.readyState === EventSource.CLOSED) timer = window.setTimeout(open, 30000);
    };
  };
  open();
  return () => { source?.close(); window.clearTimeout(timer); };
}
