import React, { useEffect, useState } from 'react';
import { XAxis, YAxis, Tooltip, ResponsiveContainer, BarChart, Bar, CartesianGrid } from 'recharts';
import { analyticsAPI, errorText } from '../api';
import socketService from '../api/socket';

interface AnalyticsScreenProps {
  isActive: boolean;
}

const EVENTS = ['analytics:updated', 'admin:dashboard:update'];
const name = (key: string) => key.replace(/_/g, ' ');

const Bars: React.FC<{ data: { name: string; value: number }[]; color: string }> = ({ data, color }) => (
  <div style={{ width: '100%', height: 170, marginTop: 12 }}>
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 0, right: 0, left: -25, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
        <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#555' }} dy={6} />
        <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#555' }} />
        <Tooltip cursor={{ fill: 'rgba(0,0,0,0.03)' }} contentStyle={{ borderRadius: 8, border: 'none' }} />
        <Bar dataKey="value" fill={color} radius={[4, 4, 0, 0]} maxBarSize={30} />
      </BarChart>
    </ResponsiveContainer>
  </div>
);

const AnalyticsScreen: React.FC<AnalyticsScreenProps> = ({ isActive }) => {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isActive) return;
    let cancelled = false;
    const load = () => {
      Promise.all([analyticsAPI.getRealtime(), analyticsAPI.getAlerts(), analyticsAPI.getBehavior(), analyticsAPI.getHistorical()])
        .then(([realtime, alerts, behavior, history]) => {
          if (cancelled) return;
          setData({
            realtime: realtime.data.data, alerts: alerts.data.data,
            behavior: behavior.data.data, history: history.data.data,
          });
          setError('');
        })
        .catch((err) => { if (!cancelled) setError(errorText(err)); });
    };
    load();
    EVENTS.forEach((e) => socketService.on(e, load));
    return () => { cancelled = true; EVENTS.forEach((e) => socketService.off(e, load)); };
  }, [isActive]);

  const kpis = data && [
    { label: 'Tourists online', value: data.realtime.tourists.active, note: `of ${data.realtime.tourists.total} registered` },
    { label: 'Open alerts', value: data.realtime.alerts.active, note: `${data.realtime.sos.active} active SOS` },
    { label: 'Average response', value: `${Math.round(data.realtime.alerts.avgResponseTime / 60)} min`, note: 'until an alert is acknowledged' },
    { label: 'Anomalies', value: data.behavior.anomalies.total, note: 'in the last 7 days' },
  ];
  const toBars = (counts: Record<string, number>) => Object.entries(counts).map(([key, value]) => ({ name: name(key), value }));

  return (
    <section className={`screen ${isActive ? 'active' : ''}`}>
      <header className="header">
        <div className="header-inner glass">
          <div style={{ flex: 1 }}>
            <div className="eyebrow">Live numbers</div>
            <div className="title">Analytics</div>
          </div>
        </div>
      </header>

      <div className="stack" style={{ paddingBottom: 100 }}>
        {!data && <article className="glass card"><div className="subtext">{error || 'Loading...'}</div></article>}
        {data && (
          <>
            <div className="grid-2">
              {kpis.map((k: any) => (
                <article className="glass card" style={{ padding: 16 }} key={k.label}>
                  <div className="mini-title">{k.label}</div>
                  <div className="value" style={{ fontSize: 26 }}>{k.value}</div>
                  <div className="tiny" style={{ marginTop: 4 }}>{k.note}</div>
                </article>
              ))}
            </div>
            <article className="glass card">
              <div className="section-title">Alerts by type</div>
              <Bars data={toBars(data.alerts.byType)} color="#ef4444" />
            </article>
            <article className="glass card">
              <div className="section-title">Anomalies by type, last 7 days</div>
              {data.behavior.anomalies.total > 0
                ? <Bars data={toBars(data.behavior.anomalies.byType)} color="#f59e0b" />
                : <div className="subtext" style={{ marginTop: 6 }}>None found.</div>}
            </article>
            <article className="glass card">
              <div className="section-title">Alerts per day</div>
              {data.history.length > 0
                ? <Bars data={data.history.map((d: any) => ({ name: d.date.slice(5, 10), value: d.totalAlerts }))} color="#3b82f6" />
                : <div className="subtext" style={{ marginTop: 6 }}>The first daily numbers are saved after midnight UTC.</div>}
            </article>
          </>
        )}
      </div>
    </section>
  );
};

export default AnalyticsScreen;
