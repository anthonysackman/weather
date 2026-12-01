import type { Alert } from '../types';

const when = (iso?: string) =>
  iso ? new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '';

export function Alerts({ alerts }: { alerts: Alert[] | null | undefined }) {
  if (alerts === null) return <p className="muted pad">Official alerts could not be checked right now.</p>;
  if (!alerts?.length) return null;
  return (
    <div className="alerts" aria-live="polite">
      {alerts.map(a => {
        const severe = a.severity === 'Severe' || a.severity === 'Extreme';
        const future = a.starts && Date.parse(a.starts) > Date.now();
        const timing = future ? `from ${when(a.starts)}` : a.ends ? `until ${when(a.ends)}` : '';
        return (
          <details key={a.headline || a.event} className={`alert ${severe ? 'severe' : ''}`}>
            <summary><i className="ti ti-alert-triangle" /> <strong>{a.event}</strong> <span>{timing}</span></summary>
            <p>{a.description}</p>
            {a.instruction && <p><strong>{a.instruction}</strong></p>}
          </details>
        );
      })}
    </div>
  );
}
