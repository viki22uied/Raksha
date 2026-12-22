import React, { useState } from 'react';
import { errorText, sosAPI } from '../api';
import { PhoneIcon } from './Icons';

interface SosScreenProps { isActive: boolean; }

const SosScreen: React.FC<SosScreenProps> = ({ isActive }) => {
  const [triggered, setTriggered] = useState(false);
  const [loading, setLoading] = useState(false);

  const [error, setError] = useState('');

  const handleSOS = async () => {
    if (loading) return;
    setLoading(true);
    setError('');
    try {
      // Never send a made-up place. Help would go to the wrong spot.
      const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 })
      ).catch(() => null);
      if (!pos) {
        setError('SOS not sent: your location is off. Turn it on and try again, or call 112 now.');
        return;
      }

      await sosAPI.trigger({
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        message: 'Emergency SOS triggered from app',
      });
      setTriggered(true);
      setTimeout(() => setTriggered(false), 5000);
    } catch (err) {
      setError(`SOS not sent: ${errorText(err)} Call 112 now.`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className={`screen ${isActive ? 'active' : ''}`}>
      <header className="header">
        <div className="header-inner glass">
          <div style={{ flex: 1 }}>
            <div className="eyebrow">Incident response</div>
            <div className="title">SOS</div>
          </div>
          <button className="icon-btn dark"><PhoneIcon size={18} /></button>
        </div>
      </header>

      <div className="stack">
        <article className="glass card" style={{ textAlign: 'center' }}>
          <div className="label">Emergency trigger</div>
          <button
            className="sos-button"
            onClick={handleSOS}
            disabled={loading}
            style={triggered ? { background: '#ef4444', boxShadow: '0 24px 44px rgba(239,68,68,.3)' } : {}}
          >
            <div>
              <div className="title" style={{ fontSize: 36, color: 'white', letterSpacing: '-.07em' }}>
                {triggered ? '✓' : loading ? '...' : 'SOS'}
              </div>
              <div className="tiny" style={{ color: 'rgba(255,255,255,.72)' }}>
                {triggered ? 'Alert sent!' : 'Tap to trigger'}
              </div>
            </div>
          </button>
          {error && <div role="alert" style={{ color: 'var(--danger)', fontWeight: 700, marginBottom: 12 }}>{error}</div>}
          <div className="section-title">What gets sent</div>
          <div className="subtext" style={{ marginTop: 6 }}>
            Your location and a message. Responders can also open your emergency packet: contacts, medical notes and verified ID.
          </div>
        </article>

        <article className="glass card">
          <div className="section-title">Response workflow</div>
          <div className="grid-2" style={{ marginTop: 12 }}>
            <div className="list-item"><strong>1. Alert</strong><div className="tiny" style={{ marginTop: 4 }}>Admins see it at once</div></div>
            <div className="list-item"><strong>2. Responder</strong><div className="tiny" style={{ marginTop: 4 }}>The least busy one is assigned</div></div>
            <div className="list-item"><strong>3. ETA</strong><div className="tiny" style={{ marginTop: 4 }}>You see when help will arrive</div></div>
            <div className="list-item"><strong>4. Resolved</strong><div className="tiny" style={{ marginTop: 4 }}>Closed when you are safe</div></div>
          </div>
        </article>
      </div>
    </section>
  );
};

export default SosScreen;
