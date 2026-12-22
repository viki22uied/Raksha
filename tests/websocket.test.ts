import http from 'http';
import { AddressInfo } from 'net';
import { io as connect, Socket } from 'socket.io-client';
import request from 'supertest';
import app from '../src/app';
import { initWebSocket } from '../src/config/websocket';
import { WS_EVENTS } from '../src/utils/constants';
import { loadTestSet } from '../src/scripts/evaluate';
import { closeDB, makeUser, openDB, TestUser, waitFor } from './helpers/db';

const server = http.createServer(app);
const io = initWebSocket(server);
let url: string;
let admin: TestUser, responder: TestUser, tourist: TestUser, other: TestUser;
const sockets: Socket[] = [];

async function listen(user: TestUser) {
  const seen = new Set<string>();
  const socket = connect(url, { auth: { token: user.token }, transports: ['websocket'] });
  sockets.push(socket);
  socket.onAny((event) => seen.add(event));
  await new Promise<void>((resolve, reject) => {
    socket.on('connect', resolve);
    socket.on('connect_error', reject);
  });
  return seen;
}

beforeAll(async () => {
  await openDB();
  [admin, responder, tourist, other] = await Promise.all([
    makeUser('admin'), makeUser('responder'), makeUser('tourist'), makeUser('tourist'),
  ]);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  url = `http://localhost:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  sockets.forEach((s) => s.disconnect());
  await new Promise((resolve) => io.close(resolve));
  await closeDB();
});

const post = (path: string, user: TestUser, body: object = {}) => request(app).post(path).set(user.auth).send(body);

describe('WebSocket', () => {
  it('should refuse a client without a valid token', async () => {
    const socket = connect(url, { auth: { token: 'bad' }, transports: ['websocket'], reconnection: false });
    sockets.push(socket);
    const message = await new Promise((resolve) => socket.on('connect_error', (e) => resolve(e.message)));
    expect(message).toBe('Unauthorized');
  });

  it('should send every event in the README to the right people', async () => {
    const [adminSaw, responderSaw, touristSaw, otherSaw] = await Promise.all([admin, responder, tourist, other].map(listen));

    const polygon = [{ lat: 10, lng: 70 }, { lat: 10, lng: 71 }, { lat: 11, lng: 71 }, { lat: 11, lng: 70 }];
    await post('/api/geofences', admin, { name: 'Danger', polygon, riskLevel: 'danger' }).expect(201);
    await post('/api/locations/ping', tourist, { lat: 10.5, lng: 70.5 }).expect(201);

    const trip = loadTestSet().find((t) => t.kind === 'signal_gap')!;
    await post('/api/locations/batch', other, {
      pings: trip.pings.map(([lat, lng, speed, seconds]) => ({
        lat, lng, speed, timestamp: new Date(Date.now() - (trip.pings[19][3] - seconds) * 1000).toISOString(),
      })),
    }).expect(201);

    const sos = await post('/api/sos/trigger', tourist, { lat: 10.5, lng: 70.5 }).expect(201);
    const alertId = sos.body.data.linkedAlertId;
    await post(`/api/alerts/${alertId}/assign`, admin, { responderId: responder.id, eta: 10 }).expect(200);
    await post(`/api/alerts/${alertId}/eta`, responder, { eta: 4 }).expect(200);
    await post('/api/admin/recompute-analytics', admin).expect(200);

    const forAdmins = Object.values(WS_EVENTS).filter((e) => e !== WS_EVENTS.RESPONDER_ASSIGNED);
    await waitFor(async () => forAdmins.every((e) => adminSaw.has(e))).catch(() => undefined);
    expect([...adminSaw].sort()).toEqual([...forAdmins].sort());
    expect(responderSaw).toContain(WS_EVENTS.RESPONDER_ASSIGNED);
    expect(touristSaw).toContain(WS_EVENTS.RESPONDER_ETA);
    expect([...otherSaw]).toEqual([]);
  });
});
