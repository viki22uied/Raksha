# RakshaSetu — Smart Tourist Safety Monitoring & Incident Response System

[![CI](https://github.com/viki22uied/Raksha/actions/workflows/ci.yml/badge.svg)](https://github.com/viki22uied/Raksha/actions/workflows/ci.yml)

Backend and web app for a tourist safety platform. It has live monitoring, LSTM anomaly detection, geofencing, SOS response, and identity storage with IPFS and Ethereum.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Runtime | Node.js + TypeScript |
| Framework | Express.js |
| Database | MongoDB + Mongoose |
| Real-time | Socket.IO |
| Auth | JWT + bcrypt |
| Validation | Joi |
| File Upload | Multer |
| Blockchain | Solidity + ethers.js (Ethereum) |
| Storage | IPFS HTTP API |
| Anomaly Detection | LSTM autoencoder (trained in Keras, runs in TypeScript) |
| Web App | React + Vite + Leaflet |
| Logging | Pino |
| Scheduling | node-cron |
| Testing | Jest + Supertest |

## Quick Start

### Prerequisites
- Node.js 20+
- MongoDB (local or Atlas)
- npm or yarn

### Installation

```bash
# Install dependencies
npm install

# Copy environment file
cp .env.example .env

# Edit .env with your MongoDB URI and JWT secret
```

IPFS and Ethereum are optional. Without them, documents are recorded as `not_configured`.

### Run Development Server

```bash
npm run dev
```

Server starts on `http://localhost:3000`.

### Seed Database

```bash
npm run seed
```

This deletes all data in the database first. It creates sample users, tourist profiles, geofences, location pings, alerts, SOS events, and analytics snapshots.

**Default credentials:**
| Role | Email | Password |
|------|-------|----------|
| Admin | admin@raksha.gov.in | password123 |
| Responder | responder1@raksha.gov.in | password123 |
| Tourist | john@example.com | password123 |

These logins are public, so do not use them on a live site. To make your own first admin, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` and run `npm run create-admin`.

### Run Tests

```bash
npm test
```

The tests need MongoDB on port 27017 (or set `TEST_MONGO_URI`). They use their own databases. A local Ethereum chain starts by itself.

### Build for Production

```bash
npm run build
npm start
```

## Anomaly Detection

An LSTM autoencoder learns what normal trips look like. It looks at the last 20 location pings and tries to rebuild them. A large error means the movement is unusual.

- **Finds:** sudden stops, erratic movement, location jumps and long signal gaps
- **Training data:** 250,000 simulated GPS samples. No real tourist data was used.
- **Runs:** after every ping, and in a check every 15 minutes
- **Rules:** cover long stops, and the first pings before there are 20

Results on 4,000 simulated trips that were not used for training:

| Method | Precision | Recall | F1 |
|--------|-----------|--------|----|
| LSTM autoencoder | 93.8% | 90.0% | 91.9% |
| Rules only | 22.3% | 68.3% | 33.6% |

These numbers are for simulated trips. Real trips will be different, so it needs testing on real data before real use.

```bash
# Check the results
npm run evaluate

# Train the model again
pip install -r ml/requirements.txt
python ml/train.py
```

## Identity Storage

1. The file is encrypted (AES-256-GCM) and saved on IPFS.
2. Its SHA-256 hash is saved on Ethereum by the `IdentityRegistry` contract. No personal data goes on chain.
3. The file can be read back and checked against that hash.

To turn it on, run an IPFS node and set the IPFS and Ethereum values in `.env`. Then deploy the contract:

```bash
npm run contract:deploy
```

## API Endpoints

Tourists can only open their own records. Responders and admins can open the records they need.

### Auth
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/auth/register` | Register new tourist |
| POST | `/api/auth/login` | Login |
| GET | `/api/auth/me` | Get current user profile |

### Tourists
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/tourists` | List all tourists (staff) |
| GET | `/api/tourists/:id` | Get tourist profile |
| PUT | `/api/tourists/:id` | Update tourist profile |
| POST | `/api/tourists/:id/docs` | Upload identity document |
| GET | `/api/tourists/:id/emergency-packet` | Get emergency packet |

### Location Tracking
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/locations/ping` | Submit single location ping |
| POST | `/api/locations/batch` | Submit batch pings |
| GET | `/api/locations/latest/:touristId` | Get latest location |
| GET | `/api/locations/history/:touristId` | Get location history |

### Geofences
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/geofences` | Create geofence (admin) |
| GET | `/api/geofences` | List geofences |
| GET | `/api/geofences/:id` | Get geofence |
| PUT | `/api/geofences/:id` | Update geofence (admin) |
| DELETE | `/api/geofences/:id` | Delete geofence (admin) |
| POST | `/api/geofences/check` | Check point against zones |

### SOS
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/sos/trigger` | Trigger SOS (rate-limited) |
| GET | `/api/sos/events` | List SOS events |

### Alerts
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/alerts` | List alerts |
| GET | `/api/alerts/:id` | Get alert details |
| POST | `/api/alerts/:id/acknowledge` | Acknowledge alert |
| POST | `/api/alerts/:id/assign` | Assign responder |
| POST | `/api/alerts/:id/eta` | Update responder ETA |
| POST | `/api/alerts/:id/escalate` | Escalate alert |
| POST | `/api/alerts/:id/resolve` | Resolve alert |

### Analytics
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/analytics/realtime` | Real-time metrics |
| GET | `/api/analytics/historical` | Historical snapshots |
| GET | `/api/analytics/overview` | System overview |
| GET | `/api/analytics/zones` | Zone analytics |
| GET | `/api/analytics/alerts` | Alert analytics |
| GET | `/api/analytics/behavior` | Behavior metrics |
| GET | `/api/analytics/performance` | Performance metrics |

### Identity (IPFS + Ethereum)
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/identity/create` | Create DID |
| POST | `/api/identity/upload` | Upload document to IPFS |
| GET | `/api/identity/:touristId` | Get identity documents |
| POST | `/api/identity/:touristId/verify` | Verify identity (admin) |
| GET | `/api/identity/:touristId/documents/:documentId/file` | Download a document from IPFS |
| GET | `/api/identity/:touristId/documents/:documentId/proof` | Check its hash on Ethereum |
| GET | `/api/identity/:touristId/emergency-packet` | Emergency identity packet |

### Admin
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/admin/dashboard` | Full dashboard data |
| GET | `/api/admin/tourists/live` | Live tourist locations |
| GET | `/api/admin/responders` | Responder status |
| GET | `/api/admin/audit` | Audit log |
| GET | `/api/admin/export` | Export data (JSON/CSV) |
| POST | `/api/admin/users` | Create admin or responder |
| POST | `/api/admin/assign-responder` | Assign responder to alert |
| POST | `/api/admin/recompute-analytics` | Recompute analytics |

### Health
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/health` | Health check |

## WebSocket Events

Connect via Socket.IO with your login token to receive real-time updates:

```js
io('http://localhost:3000', { auth: { token } });
```

Admins get every event except `responder:assigned`, which goes to the responder. Tourists and responders get updates about their own alerts.

| Event | Description |
|-------|-------------|
| `tourist:location:update` | Tourist location changed |
| `tourist:sos:triggered` | SOS emergency activated |
| `alert:created` | New alert generated |
| `alert:updated` | Alert status changed |
| `anomaly:detected` | Anomaly detected |
| `geofence:breach` | Tourist left a safe zone or entered a risky one |
| `analytics:updated` | Analytics data refreshed |
| `responder:assigned` | Responder assigned to alert |
| `responder:eta` | Responder ETA updated |
| `admin:dashboard:update` | Dashboard data changed |

## Architecture

```
src/
├── app.ts                    # Express app configuration
├── server.ts                 # Server entry point
├── config/                   # Environment, DB, IPFS, Web3, WebSocket
├── models/                   # Mongoose schemas (10 models)
├── routes/                   # Express route definitions
├── controllers/              # Request handlers
├── services/                 # Business logic layer
├── middlewares/               # Auth, RBAC, validation, rate limiting, errors
├── utils/                    # Geo math, time helpers, constants, logger
├── jobs/                     # Cron jobs (analytics, anomaly, cleanup)
└── scripts/                  # Seed, first admin, contract deploy, model check
client/                       # React web app
contracts/                    # Solidity contract for document hashes
ml/                           # Trip simulator and LSTM training
models/                       # Trained LSTM model
tests/                        # Unit, API, WebSocket, IPFS and Ethereum tests
```

## Environment Variables

See `.env.example` for all variables. Set `MONGO_URI` and your own `JWT_SECRET` in production.

## License

MIT
