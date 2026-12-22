import React, { useEffect, useState } from 'react';
import { alertAPI, errorText } from '../api';
import socketService from '../api/socket';

interface AlertScreenProps { isActive: boolean; }

interface AlertItem {
  _id: string;
  type: string;
  severity: string;
  status: string;
  cause: string;
  description?: string;
  responderEta?: number;
}

const chips = [
  { label: 'All alerts', type: '' },
  { label: 'Anomalies', type: 'anomaly' },
  { label: 'Geo-fence', type: 'geofence_breach' },
  { label: 'SOS', type: 'sos' },
];

const info: Record<string, { label: string; color: string }> = {
  sos: { label: 'SOS', color: 'var(--danger)' },
  anomaly: { label: 'ANOMALY', color: 'var(--warn)' },
  geofence_breach: { label: 'GEO-FENCE', color: 'var(--blue)' },
};

const labelOf = (a: AlertItem) => {
  if (a.status === 'resolved') return { label: 'RESOLVED', color: 'var(--success)' };
  const { label, color } = info[a.type] || { label: a.type.toUpperCase(), color: 'var(--muted)' };
  return { label: `${label} · ${a.severity} · ${a.status}`.toUpperCase(), color };
};

const EVENTS = ['alert:created', 'alert:updated', 'responder:eta', 'responder:assigned'];

const AlertsScreen: React.FC<AlertScreenProps> = ({ isActive }) => {
  const [type, setType] = useState('');
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [total, setTotal] = useState(0);
  const [message, setMessage] = useState('Loading...');

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      alertAPI.getAll({ limit: 20, ...(type && { type }) }).then((r) => {
        if (cancelled) return;
        setAlerts(r.data.data);
        setTotal(r.data.meta.total);
        setMessage('No alerts.');
      }).catch((err) => { if (!cancelled) setMessage(errorText(err)); });
    };
    load();
    EVENTS.forEach((e) => socketService.on(e, load));
    return () => { cancelled = true; EVENTS.forEach((e) => socketService.off(e, load)); };
  }, [type]);

  return (
    <section className={`screen ${isActive ? 'active' : ''}`}>
      <header className="header">
        <div className="header-inner glass">
          <div style={{ flex: 1 }}>
            <div className="eyebrow">SOS, anomaly and geofence events</div>
            <div className="title">Alerts</div>
          </div>
          <button className="icon-btn dark">{total}</button>
        </div>
      </header>

      <div className="chips" style={{ marginBottom: 12 }}>
        {chips.map((c) => (
          <button key={c.label} className={`chip ${type === c.type ? 'active' : ''}`} onClick={() => setType(c.type)}>
            {c.label}
          </button>
        ))}
      </div>

      <div className="stack">
        {alerts.length === 0 && <article className="glass card"><div className="subtext">{message}</div></article>}
        {alerts.map((alert) => (
          <article className="glass card" key={alert._id}>
            <div className="label" style={{ color: labelOf(alert).color }}>{labelOf(alert).label}</div>
            <div className="section-title" style={{ marginTop: 8 }}>{alert.cause}</div>
            <div className="subtext" style={{ marginTop: 6 }}>
              {alert.description}
              {alert.responderEta !== undefined && alert.status !== 'resolved' && ` · Responder arrives in ${alert.responderEta} min`}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
};

export default AlertsScreen;
