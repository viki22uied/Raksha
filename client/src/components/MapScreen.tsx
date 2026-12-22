import React, { useEffect, useRef, useState } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polygon, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { adminAPI, alertAPI, geofenceAPI, locationAPI, type CurrentUser } from '../api';
import type { TrackingState } from '../useTracking';
import socketService from '../api/socket';

function InvalidateSize() {
  const map = useMap();
  useEffect(() => { setTimeout(() => map.invalidateSize(), 100); }, [map]);
  return null;
}

function createDotIcon(color: string, size: number) {
  return L.divIcon({
    className: '',
    html: `<div style="width:${size}px;height:${size}px;border-radius:999px;background:${color};border:2.5px solid rgba(255,255,255,.95);box-shadow:0 5px 14px rgba(0,0,0,.16)"></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

type Status = 'safe' | 'warning' | 'danger';
interface Zone { _id: string; name: string; riskLevel: string; polygon: { lat: number; lng: number }[] }
interface Person { id: string; name: string; lat: number; lng: number; timestamp: string; zoneId?: string }
interface OpenAlert { severity: string; status: string; touristId?: { _id: string } }

const STATUS_COLOR: Record<Status, string> = { safe: '#2f9b67', warning: '#f59e0b', danger: '#ef4444' };
const ZONE_COLOR: Record<string, string> = { safe: '#2f9b67', caution: '#f59e0b', danger: '#ef4444', restricted: '#7f1d1d' };
const LABEL: Record<Status | 'all', string> = { all: 'All', safe: 'Safe', warning: 'Watch', danger: 'Critical' };
const INDIA: [number, number] = [22.6, 79];
const EVENTS = ['tourist:location:update', 'alert:created', 'alert:updated', 'admin:dashboard:update'];

/** Move the map to the people and zones once they are loaded. */
function FitTo({ points }: { points: [number, number][] }) {
  const map = useMap();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || points.length === 0) return;
    map.fitBounds(L.latLngBounds(points), { padding: [30, 30], maxZoom: 15 });
    done.current = true;
  }, [map, points]);
  return null;
}

interface MapScreenProps {
  isActive: boolean;
  user: CurrentUser;
  tracking: TrackingState;
}

const MapScreen: React.FC<MapScreenProps> = ({ isActive, user, tracking }) => {
  const [filter, setFilter] = useState<Status | 'all'>('all');
  const [zones, setZones] = useState<Zone[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [alerts, setAlerts] = useState<OpenAlert[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const loadPeople = async (): Promise<Person[]> => {
      if (user.role === 'admin') {
        const { data } = await adminAPI.getLiveTourists();
        return data.data.filter((t: any) => t.location).map((t: any) => ({
          id: t.id._id, name: t.id.name, zoneId: t.zoneId, ...t.location,
        }));
      }
      if (user.role === 'tourist') {
        const { data } = await locationAPI.getLatest(user._id);
        return data.data ? [{ ...data.data, id: user._id, name: 'You' }] : [];
      }
      return [];
    };

    const load = async () => {
      timer = undefined;
      try {
        const [z, p, a] = await Promise.all([geofenceAPI.getAll(true), loadPeople(), alertAPI.getAll({ limit: 100 })]);
        if (cancelled) return;
        setZones(z.data.data);
        setPeople(p);
        setAlerts(a.data.data.filter((x: OpenAlert) => x.status !== 'resolved'));
        setLoaded(true);
        setFailed(false);
      } catch {
        if (!cancelled) setFailed(true);
      }
    };

    // Many events close together cause one reload.
    const soon = () => { timer ??= setTimeout(load, 1000); };
    load();
    const interval = setInterval(soon, 60_000);
    EVENTS.forEach((e) => socketService.on(e, soon));
    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearInterval(interval);
      EVENTS.forEach((e) => socketService.off(e, soon));
    };
  }, [user]);

  const statusOf = (person: Person): Status => {
    const own = alerts.filter((a) => a.touristId?._id === person.id);
    if (own.some((a) => a.severity === 'critical' || a.severity === 'high')) return 'danger';
    return own.length > 0 ? 'warning' : 'safe';
  };

  const shown = people.filter((p) => filter === 'all' || statusOf(p) === filter);
  const points: [number, number][] = people.length > 0
    ? people.map((p) => [p.lat, p.lng])
    : zones.flatMap((z) => z.polygon.map((c): [number, number] => [c.lat, c.lng]));
  const trackingText = { on: 'Sharing your location', off: 'Not sharing yet', blocked: 'Location is blocked in your browser' }[tracking];

  return (
    <section className={`screen ${isActive ? 'active' : ''}`}>
      <header className="header">
        <div className="header-inner glass">
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="eyebrow">Raksha Setu</div>
            <div className="title">Live map</div>
          </div>
          <span className="badge">
            <span className="dot" style={{ background: failed ? 'var(--danger)' : loaded ? 'var(--success)' : 'var(--warn)' }} />
            {failed ? 'Offline' : loaded ? 'Live' : 'Loading'}
          </span>
        </div>
      </header>

      <div className="segmented glass-soft">
        {(['all', 'safe', 'warning', 'danger'] as const).map((f) => (
          <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>{LABEL[f]}</button>
        ))}
      </div>

      <div className="map-wrap glass card-tight" style={{ padding: 10, marginBottom: 12 }}>
        <div className="map-container">
          <MapContainer center={INDIA} zoom={4} zoomControl={false} style={{ width: '100%', height: '100%', borderRadius: 30 }}>
            <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" maxZoom={19} attribution="&copy; OpenStreetMap" />
            <InvalidateSize />
            <FitTo points={points} />
            {zones.map((z) => (
              <Polygon
                key={z._id}
                positions={z.polygon.map((c): [number, number] => [c.lat, c.lng])}
                pathOptions={{ color: ZONE_COLOR[z.riskLevel], weight: 2, fillOpacity: 0.12 }}
              >
                <Popup>{z.name} ({z.riskLevel})</Popup>
              </Polygon>
            ))}
            {shown.map((p) => (
              <Marker key={p.id} position={[p.lat, p.lng]} icon={createDotIcon(STATUS_COLOR[statusOf(p)], 14)}>
                <Popup><strong>{p.name}</strong><br />Status: {LABEL[statusOf(p)]}<br />Seen: {new Date(p.timestamp).toLocaleTimeString()}</Popup>
              </Marker>
            ))}
          </MapContainer>
        </div>
      </div>

      <div className="grid-3" style={{ marginBottom: 12 }}>
        <article className="kpi">
          <div className="mini-title">{user.role === 'tourist' ? 'You' : 'Online'}</div>
          <div className="value">{user.role === 'responder' ? '-' : people.length}</div>
          <div className="tiny">on the map</div>
        </article>
        <article className="kpi"><div className="mini-title">Zones</div><div className="value">{zones.length}</div><div className="tiny">active geofences</div></article>
        <article className="kpi dark"><div className="mini-title">Alerts</div><div className="value">{alerts.length}</div><div className="tiny">open now</div></article>
      </div>

      <div className="stack">
        {user.role === 'tourist' && (
          <article className="glass card">
            <div className="section-title">Location sharing</div>
            <div className="subtext" style={{ marginTop: 4 }}>{trackingText}</div>
          </article>
        )}
        <article className="glass card">
          <div className="section-title">Geofences</div>
          <div className="list" style={{ marginTop: 12 }}>
            {zones.length === 0 && <div className="subtext">No zones yet.</div>}
            {zones.map((z) => (
              <div className="list-item" key={z._id}>
                <div className="row">
                  <div>
                    <strong>{z.name}</strong>
                    {user.role === 'admin' && <div className="tiny">{people.filter((p) => p.zoneId === z._id).length} online inside</div>}
                  </div>
                  <span className="badge"><span className="dot" style={{ background: ZONE_COLOR[z.riskLevel] }} />{z.riskLevel}</span>
                </div>
              </div>
            ))}
          </div>
        </article>
      </div>
    </section>
  );
};

export default MapScreen;
