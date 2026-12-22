import React, { useCallback, useEffect, useState } from 'react';
import { errorText, identityAPI, touristAPI, type CurrentUser } from '../api';

interface IdentityScreenProps {
  isActive: boolean;
  user: CurrentUser;
}

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const DOCUMENT_TYPES = ['passport', 'national_id', 'driving_license', 'visa', 'other'];
const STEP: Record<string, string> = { done: 'saved', failed: 'failed', not_configured: 'not set up' };
const field = { border: '1px solid rgba(17,17,17,0.15)', borderRadius: 8, padding: 8, width: '100%', background: 'white', color: 'var(--text)' };

const IdentityScreen: React.FC<IdentityScreenProps> = ({ isActive, user }) => {
  const isTourist = user.role === 'tourist';
  const [profile, setProfile] = useState<any>(null);
  const [docs, setDocs] = useState<any[]>([]);
  const [form, setForm] = useState({ nationality: '', bloodGroup: '', medicalNotes: '' });
  const [editing, setEditing] = useState(false);
  const [documentType, setDocumentType] = useState('passport');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    try {
      const [p, d] = await Promise.all([touristAPI.getById(user._id), identityAPI.getDocuments(user._id)]);
      const { nationality = '', bloodGroup = '', medicalNotes = '' } = p.data.data;
      setProfile(p.data.data);
      setForm({ nationality, bloodGroup, medicalNotes });
      setDocs(d.data.data);
    } catch (err) {
      setMessage(errorText(err));
    }
  }, [user]);

  useEffect(() => { if (isTourist) load(); }, [isTourist, load]);

  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setMessage('');
    try {
      await action();
      await load();
      setMessage(done);
    } catch (err) {
      setMessage(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const save = () => run(async () => {
    await touristAPI.update(user._id, Object.fromEntries(Object.entries(form).filter(([, v]) => v)));
    setEditing(false);
  }, 'Profile saved.');

  const upload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) run(() => identityAPI.upload(file, documentType), 'Document uploaded.');
  };

  const logout = () => {
    localStorage.removeItem('raksha_token');
    window.location.reload();
  };

  return (
    <section className={`screen ${isActive ? 'active' : ''}`}>
      <header className="header">
        <div className="header-inner glass">
          <div style={{ flex: 1 }}>
            <div className="eyebrow">{user.role}</div>
            <div className="title">Profile & ID</div>
          </div>
          <button className="icon-btn" onClick={logout} style={{ fontSize: 12, padding: '0 12px', width: 'auto', background: 'rgba(239,68,68,0.2)', color: '#b91c1c' }}>Log out</button>
        </div>
      </header>

      <div className="stack">
        {message && <article className="glass card" role="status"><div className="subtext">{message}</div></article>}

        <article className="glass card">
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <div style={{ flex: 1 }}>
              <div className="section-title" style={{ fontSize: 24 }}>{user.name}</div>
              <div className="subtext" style={{ marginTop: 4 }}>{user.email}{user.phone && ` · ${user.phone}`}</div>
            </div>
            {isTourist && profile && (
              <button className="chip" disabled={busy} onClick={() => (editing ? save() : setEditing(true))}>{editing ? 'Save' : 'Edit'}</button>
            )}
          </div>
          {isTourist && profile && (
            <div className="grid-2" style={{ marginTop: 12 }}>
              <label className="kpi">
                <div className="mini-title">Nationality</div>
                {editing
                  ? <input style={field} value={form.nationality} onChange={(e) => setForm({ ...form, nationality: e.target.value })} />
                  : <strong>{form.nationality || '-'}</strong>}
              </label>
              <label className="kpi">
                <div className="mini-title">Blood group</div>
                {editing ? (
                  <select style={field} value={form.bloodGroup} onChange={(e) => setForm({ ...form, bloodGroup: e.target.value })}>
                    <option value="">-</option>
                    {BLOOD_GROUPS.map((b) => <option key={b}>{b}</option>)}
                  </select>
                ) : <strong>{form.bloodGroup || '-'}</strong>}
              </label>
              <label className="kpi">
                <div className="mini-title">Medical notes</div>
                {editing
                  ? <input style={field} value={form.medicalNotes} onChange={(e) => setForm({ ...form, medicalNotes: e.target.value })} />
                  : <strong>{form.medicalNotes || '-'}</strong>}
              </label>
              <div className="kpi">
                <div className="mini-title">Emergency contacts</div>
                <strong>{profile.emergencyContacts?.length || 0}</strong>
              </div>
            </div>
          )}
        </article>

        {isTourist && (
          <article className="glass card">
            <div className="section-title">Identity documents</div>
            <div className="subtext" style={{ marginTop: 4, overflowWrap: 'anywhere' }}>{profile?.did || 'You get a DID with your first document.'}</div>
            <div className="list" style={{ marginTop: 12 }}>
              {docs.map((d) => (
                <div className="list-item" key={d._id}>
                  <div className="row">
                    <strong>{d.documentType.replace('_', ' ')}</strong>
                    <span className="badge">{d.verificationStatus}</span>
                  </div>
                  <div className="tiny" style={{ marginTop: 4 }}>IPFS: {STEP[d.ipfsStatus]} · Ethereum: {STEP[d.anchorStatus]}</div>
                </div>
              ))}
            </div>
            <div className="grid-2" style={{ marginTop: 12, alignItems: 'center' }}>
              <select aria-label="Document type" style={field} value={documentType} onChange={(e) => setDocumentType(e.target.value)}>
                {DOCUMENT_TYPES.map((t) => <option key={t} value={t}>{t.replace('_', ' ')}</option>)}
              </select>
              <label className="chip" style={{ textAlign: 'center', cursor: 'pointer' }}>
                {busy ? 'Working...' : 'Upload'}
                <input type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={upload} disabled={busy} hidden />
              </label>
            </div>
          </article>
        )}
      </div>
    </section>
  );
};

export default IdentityScreen;
