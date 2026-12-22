import request from 'supertest';
import app from '../src/app';
import { AnalyticsSnapshot } from '../src/models/AnalyticsSnapshot';
import { AdminAction } from '../src/models/AdminAction';
import { Alert } from '../src/models/Alert';
import { Anomaly } from '../src/models/Anomaly';
import { SosEvent } from '../src/models/SosEvent';
import { TouristProfile } from '../src/models/TouristProfile';
import { snapshotYesterday } from '../src/jobs/analytics.job';
import { sweepOnlineTourists } from '../src/jobs/anomaly.job';
import { deleteOldAuditLogs, markOfflineTourists } from '../src/jobs/cleanup.job';
import { loadTestSet } from '../src/scripts/evaluate';
import { closeDB, makeUser, openDB, TestUser, waitFor } from './helpers/db';

const api = request(app);
let admin: TestUser, responder: TestUser, tourist: TestUser, other: TestUser;

const square = (lat: number, lng: number, size = 0.01) => [
  { lat, lng }, { lat, lng: lng + size }, { lat: lat + size, lng: lng + size }, { lat: lat + size, lng },
];
const get = (path: string, user: TestUser) => api.get(path).set(user.auth);
const post = (path: string, user: TestUser, body: object = {}) => api.post(path).set(user.auth).send(body);

beforeAll(async () => {
  await openDB();
  [admin, responder, tourist, other] = await Promise.all([
    makeUser('admin'), makeUser('responder'), makeUser('tourist'), makeUser('tourist'),
  ]);
});
afterAll(closeDB);

describe('Health and errors', () => {
  it('should report the database and the model', async () => {
    const { body } = await api.get('/api/health').expect(200);
    expect(body.data).toMatchObject({ database: 'connected', anomalyModel: 'lstm-autoencoder-v1' });
  });

  it('should answer unknown routes and bad JSON properly', async () => {
    await api.get('/api/nothing').expect(404);
    await api.post('/api/auth/login').set('Content-Type', 'application/json').send('{bad').expect(400);
  });
});

describe('Auth', () => {
  const person = { email: 'New@Example.com', password: 'password123', name: 'New Person' };

  it('should register, log in and return the profile', async () => {
    const { body } = await api.post('/api/auth/register').send(person).expect(201);
    expect(body.data.user.role).toBe('tourist');
    expect(body.data.user.password).toBeUndefined();
    const login = await api.post('/api/auth/login').send(person).expect(200);
    const me = await api.get('/api/auth/me').set('Authorization', `Bearer ${login.body.data.token}`).expect(200);
    expect(me.body.data.user.email).toBe('new@example.com');
  });

  it('should reject repeats, wrong passwords and missing tokens', async () => {
    await api.post('/api/auth/register').send(person).expect(409);
    await api.post('/api/auth/login').send({ ...person, password: 'wrong-password' }).expect(401);
    await api.get('/api/auth/me').expect(401);
    await api.get('/api/auth/me').set('Authorization', 'Bearer bad').expect(401);
  });

  it('should not let anyone sign up as an admin', async () => {
    await api.post('/api/auth/register').send({ ...person, email: 'x@example.com', role: 'admin' }).expect(400);
  });

  it('should let only admins create staff', async () => {
    const staff = { email: 'staff@example.com', password: 'password123', name: 'Staff', role: 'responder' };
    await post('/api/admin/users', tourist, staff).expect(403);
    const { body } = await post('/api/admin/users', admin, staff).expect(201);
    expect(body.data.role).toBe('responder');
  });
});

describe('Tourists', () => {
  it('should update and read a profile', async () => {
    await api.put(`/api/tourists/${tourist.id}`).set(tourist.auth).send({ bloodGroup: 'O+' }).expect(200);
    const { body } = await get(`/api/tourists/${tourist.id}`, responder).expect(200);
    expect(body.data.bloodGroup).toBe('O+');
    const packet = await get(`/api/tourists/${tourist.id}/emergency-packet`, responder).expect(200);
    expect(packet.body.data.profile.bloodGroup).toBe('O+');
  });

  it('should list tourists for staff only', async () => {
    const { body } = await get('/api/tourists', responder).expect(200);
    expect(body.meta.total).toBeGreaterThanOrEqual(2);
    await get('/api/tourists', tourist).expect(403);
  });

  it('should keep tourists out of each other\'s data', async () => {
    const id = tourist.id;
    for (const path of [
      `/api/tourists/${id}`, `/api/tourists/${id}/emergency-packet`, `/api/locations/latest/${id}`,
      `/api/locations/history/${id}`, `/api/identity/${id}`, `/api/identity/${id}/emergency-packet`,
    ]) {
      await get(path, other).expect(403);
    }
    await api.put(`/api/tourists/${id}`).set(other.auth).send({ bloodGroup: 'A+' }).expect(403);
    await api.post(`/api/tourists/${id}/docs`).set(other.auth).expect(403);
  });
});

describe('Geofences and locations', () => {
  let safe: string, danger: string;

  it('should create, read, update and check zones', async () => {
    await post('/api/geofences', tourist, { name: 'No', polygon: square(1, 1) }).expect(403);
    safe = (await post('/api/geofences', admin, { name: 'Safe', polygon: square(10, 70), maxCapacity: 10 }).expect(201)).body.data._id;
    danger = (await post('/api/geofences', admin, { name: 'Danger', polygon: square(10, 70, 0.002), riskLevel: 'danger' }).expect(201)).body.data._id;
    expect((await get('/api/geofences', tourist).expect(200)).body.data).toHaveLength(2);
    expect((await get(`/api/geofences/${safe}`, tourist).expect(200)).body.data.name).toBe('Safe');
    await api.put(`/api/geofences/${safe}`).set(admin.auth).send({ watchPriority: 5 }).expect(200);
    const { body } = await post('/api/geofences/check', tourist, { lat: 10.005, lng: 70.005 }).expect(200);
    expect(body.data.filter((z: any) => z.isInside).map((z: any) => z.zoneName)).toEqual(['Safe']);
  });

  it('should raise one alert when a boundary is crossed', async () => {
    const breaches = () => Alert.find({ type: 'geofence_breach', touristId: tourist.id }).sort({ _id: 1 });
    const ping = (lat: number, lng: number) => post('/api/locations/ping', tourist, { lat, lng }).expect(201);

    await ping(10.005, 70.005); // inside the safe zone
    expect(await breaches()).toHaveLength(0);
    await ping(10.001, 70.001); // into the danger zone
    await ping(10.001, 70.0011); // still there
    expect((await breaches()).map((a) => a.severity)).toEqual(['high']);
    await ping(10.005, 70.005); // back to safe
    await ping(10.5, 70.5); // far outside, still a breach
    await ping(10.5, 70.5001);
    expect((await breaches()).map((a) => a.severity)).toEqual(['high', 'low']);
  });

  it('should return the latest location and history', async () => {
    const latest = await get(`/api/locations/latest/${tourist.id}`, tourist).expect(200);
    expect(latest.body.data.lng).toBe(70.5001);
    const history = await get(`/api/locations/history/${tourist.id}?limit=2`, responder).expect(200);
    expect(history.body.data).toHaveLength(2);
    expect(history.body.meta.total).toBe(6);
  });

  it('should not move a tourist back when old pings arrive late', async () => {
    const old = new Date(Date.now() - 3600000).toISOString();
    await post('/api/locations/batch', tourist, { pings: [{ lat: 1, lng: 1, timestamp: old }] }).expect(201);
    expect((await TouristProfile.findOne({ userId: tourist.id }))!.lastKnownLocation!.lat).toBe(10.5);
  });

  it('should count people in each zone', async () => {
    await post('/api/locations/ping', tourist, { lat: 10.005, lng: 70.005 }).expect(201);
    const { body } = await get('/api/analytics/zones', admin).expect(200);
    expect(body.data.find((z: any) => z.name === 'Safe')).toMatchObject({ currentOccupancy: 1, pressure: 10, breachCount: 1 });
  });

  it('should deactivate a zone', async () => {
    await api.delete(`/api/geofences/${danger}`).set(admin.auth).expect(200);
    expect((await get('/api/geofences?active=true', admin)).body.data).toHaveLength(1);
  });
});

describe('Anomaly detection', () => {
  it('should flag a strange trip once and leave a normal one alone', async () => {
    const trips = loadTestSet();
    const strange = trips.find((t) => t.kind === 'signal_gap')!;
    const normal = trips.find((t) => !t.kind)!;
    const pingsOf = (trip: typeof strange, end: number) => trip.pings.map(([lat, lng, speed, seconds, accel]) => ({
      lat, lng, speed, timestamp: new Date(end - (trip.pings[19][3] - seconds) * 1000).toISOString(),
      ...(accel > 0 && { accelerometer: { x: 0, y: 0, z: accel } }),
    }));
    const [odd, calm] = await Promise.all([makeUser('tourist'), makeUser('tourist')]);
    await post('/api/locations/batch', calm, { pings: pingsOf(normal, Date.now()) }).expect(201);
    await post('/api/locations/batch', odd, { pings: pingsOf(strange, Date.now()) }).expect(201);

    const anomaly = await waitFor(() => Anomaly.findOne({ touristId: odd.id }));
    expect(anomaly).toMatchObject({ anomalyType: 'signal_loss', modelVersion: 'lstm-autoencoder-v1' });
    await sweepOnlineTourists();
    expect(await Anomaly.countDocuments({ touristId: odd.id })).toBe(1);
    expect(await Anomaly.countDocuments({ touristId: calm.id })).toBe(0);
  });
});

describe('SOS and alerts', () => {
  it('should go from SOS to resolved, and allow a new SOS after', async () => {
    const first = await post('/api/sos/trigger', tourist, { lat: 10, lng: 70, message: 'Help' }).expect(201);
    const again = await post('/api/sos/trigger', tourist, { lat: 11, lng: 70 }).expect(201);
    expect(again.body.data._id).toBe(first.body.data._id);

    const id = first.body.data.linkedAlertId;
    const { body } = await get(`/api/alerts/${id}`, tourist).expect(200);
    expect(body.data).toMatchObject({ severity: 'critical', status: 'assigned' });
    await get(`/api/alerts/${id}`, other).expect(404);

    await post(`/api/alerts/${id}/resolve`, tourist).expect(403);
    await post(`/api/alerts/${id}/assign`, admin, { responderId: responder.id, eta: 12 }).expect(200);
    await post(`/api/alerts/${id}/eta`, responder, { eta: 5 }).expect(200);
    await post(`/api/alerts/${id}/escalate`, responder).expect(200);
    await post(`/api/alerts/${id}/resolve`, responder, { notes: 'Safe now' }).expect(200);
    await post(`/api/alerts/${id}/resolve`, responder).expect(400);
    expect((await SosEvent.findById(first.body.data._id))!.status).toBe('resolved');

    const next = await post('/api/sos/trigger', tourist, { lat: 10, lng: 70 }).expect(201);
    expect(next.body.data._id).not.toBe(first.body.data._id);
  });

  it('should show tourists only their own alerts and SOS events', async () => {
    expect((await get('/api/sos/events', tourist)).body.meta.total).toBe(2);
    expect((await get(`/api/sos/events?touristId=${tourist.id}`, other)).body.meta.total).toBe(0);
    expect((await get(`/api/alerts?touristId=${tourist.id}`, other)).body.meta.total).toBe(0);
    expect((await get('/api/alerts?type=sos', responder)).body.meta.total).toBe(2);
  });

  it('should acknowledge an alert and share work between responders', async () => {
    const pending = await Alert.findOne({ status: 'pending' });
    await post(`/api/alerts/${pending!._id}/acknowledge`, responder).expect(200);
    await post('/api/sos/trigger', other, { lat: 1, lng: 1 }).expect(201);
    const assigned = (await Alert.find({ type: 'sos', status: 'assigned' })).map((a) => a.assignedTo!.toString());
    expect(new Set(assigned).size).toBe(2);
  });
});

describe('Admin and analytics', () => {
  it('should serve every analytics route to staff only', async () => {
    for (const name of ['realtime', 'historical', 'overview', 'zones', 'alerts', 'behavior', 'performance']) {
      await get(`/api/analytics/${name}`, responder).expect(200);
      await get(`/api/analytics/${name}`, tourist).expect(403);
    }
  });

  it('should serve every admin route to admins only', async () => {
    for (const name of ['dashboard', 'tourists/live', 'responders', 'audit', 'export']) {
      await get(`/api/admin/${name}`, admin).expect(200);
      await get(`/api/admin/${name}`, responder).expect(403);
    }
    const alert = await Alert.findOne({ status: { $ne: 'resolved' } });
    await post('/api/admin/assign-responder', admin, { alertId: alert!._id, responderId: responder.id }).expect(200);
  });

  it('should export JSON and CSV', async () => {
    for (const type of ['tourists', 'alerts', 'anomalies', 'sos', 'analytics', 'geofences']) {
      await get(`/api/admin/export?type=${type}`, admin).expect(200);
    }
    const csv = await get('/api/admin/export?type=alerts&format=csv', admin).expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text.split('\n').length).toBeGreaterThan(1);
    await get('/api/admin/export?type=passwords', admin).expect(400);
  });

  it('should keep one snapshot per day', async () => {
    await post('/api/admin/recompute-analytics', admin).expect(200);
    await post('/api/admin/recompute-analytics', admin).expect(200);
    await snapshotYesterday();
    expect(await AnalyticsSnapshot.countDocuments()).toBe(2);
    expect((await get('/api/analytics/historical', admin)).body.data).toHaveLength(2);
  });

  it('should write actions to the audit log', async () => {
    const types = await AdminAction.distinct('actionType');
    expect(types).toEqual(expect.arrayContaining(['alert_resolve', 'export_data', 'geofence_create', 'user_create']));
  });
});

describe('Cleanup jobs', () => {
  it('should mark quiet tourists as offline and delete old logs', async () => {
    await TouristProfile.updateOne({ userId: tourist.id }, { 'lastKnownLocation.timestamp': new Date(Date.now() - 11 * 60000) });
    expect(await markOfflineTourists()).toBe(1);
    await AdminAction.create({ adminId: admin.id, actionType: 'export_data', description: 'old', timestamp: new Date('2020-01-01') });
    expect(await deleteOldAuditLogs()).toBe(1);
  });
});
