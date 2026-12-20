# HookRelay — Webhook Delivery & Reliability Platform

A production-minded **MERN-stack** (MongoDB, Mongoose, Express.js, React, Node.js) platform for registering webhook endpoints, emitting JSON events, dispatching genuine HMAC SHA-256 signed HTTP POST requests, automatically retrying transient failures with exponential backoff and jitter, and inspecting full immutable delivery histories.

Built for the **Frigga Cloud Labs Software Developer Intern** assessment.

---

## Features

- **Authentication & Isolation**: User registration, login, logout, `bcryptjs` (cost 12) password hashing, HS256 JWT Bearer auth stored strictly in React memory, and per-user data ownership checks on every query and mutation.
- **Endpoint Management**: Create, edit, search, filter, enable/disable, delete, and send test webhooks. Generates CSPRNG `whsec_` 256-bit HMAC signing secrets shown strictly once on creation or rotation.
- **Event Publishing**: JSON payload editor with live syntax/object validation, nesting/size guards, optional per-user idempotency keys, and selective endpoint targeting or event-type subscription matching (`*` or specific names).
- **Real Webhook Delivery Engine**: Native Node `http`/`https` POST dispatch with canonical JSON serialization, HMAC SHA-256 signing over `${timestamp}.${rawBody}`, hard request timeouts, streaming response-size byte limits, and disabled redirects (`3xx` rejected).
- **SSRF Protection**: Allows only `http:`/`https:`, blocks credentials, internal/metadata hostnames, loopback, private (RFC 1918), CGNAT, link-local, ULA, and IPv4-mapped IPv6 addresses (dotted-quad and hex), resolves DNS before dispatch, and pins the resolved IP on the socket.
- **Automatic Retries & Recovery**: MongoDB-backed background worker with atomic job claiming, processing leases, optimistic lease-owner fencing, lease-expiry recovery, max **5 attempts** (initial + 4 retries), and exponential delays of **5s, 10s, 20s, 40s** with bounded jitter. Retries network failures, timeouts, HTTP `408`, `429`, and `5xx`; fails permanently on ordinary `4xx`.
- **Manual Replay**: Authenticated atomic replay endpoint that queues a fresh attempt while preserving original attempt history and rejecting concurrent active/queued replays (`409`).
- **Observability Console**: 12-page developer SaaS interface with real MongoDB-aggregated KPIs, Recharts 24-hour UTC bar chart, delivery timelines, signed header & response inspection, activity audit logs, and custom 404 handling.

> **Delivery Semantics**: HookRelay provides **at-least-once** delivery semantics, never claiming exactly-once delivery. Consumers should verify `X-HookRelay-Signature` and deduplicate events using `X-HookRelay-Event-Id`.

---

## Technology Stack

- **Frontend**: React 19, Vite 8, JavaScript (`.jsx`/`.js` modules with thin TS entry), Tailwind CSS v4, React Router, Axios, Recharts, Lucide icons
- **Backend**: Node.js 22, Express 4, ES Modules
- **Database**: MongoDB 7.x + Mongoose 9 (external `MONGODB_URI` in production; embedded `mongod 7.0.14` via `mongodb-memory-server` only in non-production when `MONGODB_URI` is unset)
- **Security**: `bcryptjs`, `jsonwebtoken`, `zod`, `helmet`, `express-rate-limit`, `cors`, Node `crypto` HMAC SHA-256 + `timingSafeEqual`

---

## Architecture

```text
React SPA (Vite + Tailwind + React Router + Axios + Recharts)
        │  Authorization: Bearer <JWT> (held in React memory)
        ▼
Express Server (server.ts / dist-server/server.js)
  ├── Helmet, CORS allowlist, Rate limiting, 512 KB JSON cap
  ├── /api/health, /api/auth, /api/endpoints, /api/events
  ├── /api/deliveries, /api/dashboard, /api/activity
  ├── /api/dev-receiver (non-production sink only — unmounted in prod)
  └── DeliveryWorker (MongoDB atomic claim + lease + exponential retry)
        │
        ▼
MongoDB 7.x (Mongoose ODM)
  └── User, Endpoint, Event, Delivery, DeliveryAttempt, ActivityLog
```

See [`docs/architecture.md`](./docs/architecture.md) for detailed worker flow and lease fencing.

---

## Database Design

| Collection | Purpose | Key Indexes |
| :--- | :--- | :--- |
| `users` | Account identity & hidden `passwordHash` | unique `email` |
| `endpoints` | Destination URLs, subscriptions, hidden `signingSecret` + masked preview | `(userId, createdAt)`, `(userId, enabled)` |
| `events` | Emitted JSON payloads & optional idempotency key | `(userId, createdAt)`, partial unique `(userId, idempotencyKey)` |
| `deliveries` | Delivery job state, attempts count, schedule, lease owner/expiry | `(status, nextAttemptAt)`, `(status, leaseExpiresAt)`, `(userId, status, createdAt)` |
| `deliveryattempts` | Immutable record of every HTTP attempt, headers, status, latency, snippet | `(deliveryId, attemptNumber)`, `(userId, createdAt)` |
| `activitylogs` | Per-user audit log of auth, endpoint, event, and delivery events | `(userId, createdAt)` |

---

## API Routes

Full specification: [`docs/api.md`](./docs/api.md).

- **Health**: `GET /api/health`
- **Auth**: `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- **Endpoints**: `GET /api/endpoints`, `POST /api/endpoints`, `GET /api/endpoints/:id`, `PATCH /api/endpoints/:id`, `PATCH /api/endpoints/:id/toggle`, `POST /api/endpoints/:id/rotate-secret`, `DELETE /api/endpoints/:id`
- **Events**: `GET /api/events`, `POST /api/events`, `GET /api/events/:id`
- **Deliveries**: `GET /api/deliveries`, `GET /api/deliveries/:id`, `POST /api/deliveries/:id/replay`
- **Dashboard & Logs**: `GET /api/dashboard/stats`, `GET /api/activity`
- **Dev Test Receiver (non-prod only)**: `POST /api/dev-receiver/hook/:mode`, `GET /api/dev-receiver/received`, `DELETE /api/dev-receiver/received`

---

## Installation & Running Locally

### Prerequisites
- Node.js `>= 20` (tested on `v22.24.0`)
- npm or bun

### Steps

```bash
git clone <your-repo-url>
cd hookrelay
cp .env.example .env
npm install
npm run dev
```

Open `http://localhost:3000`.

- If `MONGODB_URI` is left empty in development, HookRelay automatically boots a genuine embedded **MongoDB 7.0.14** (`wiredTiger`) server persisting data to `.data/mongodb`.
- To test against local receivers in development, set `ALLOW_LOCAL_WEBHOOK_TARGETS=true` in `.env` (strictly ignored in production).

---

## Environment Variables

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `MONGODB_URI` | **Yes (production)** | empty | MongoDB connection string (Atlas or self-hosted). Embedded `mongod` runs only in non-production when unset. |
| `JWT_SECRET` | **Yes (production)** | random in-memory | Secret (32+ chars) for HS256 JWT signing. Set in your host's secret manager in production. |
| `PORT` | No | `3000` | HTTP server port. |
| `APP_URL` | Recommended | `http://localhost:3000` | Public origin added to allowed CORS origins. |
| `CORS_ORIGINS` | Recommended (prod) | empty | Comma-separated allowed frontend origins in production. |
| `WEBHOOK_TIMEOUT_MS` | No | `8000` | Outbound webhook request timeout in ms. |
| `WEBHOOK_MAX_RESPONSE_BYTES` | No | `16384` | Max response body bytes captured per attempt. |
| `WEBHOOK_MAX_ATTEMPTS` | No | `5` | Max total delivery attempts including initial attempt. |
| `WORKER_POLL_INTERVAL_MS` | No | `2000` | Background worker polling interval in ms. |
| `WORKER_LEASE_MS` | No | `30000` | Processing lease duration before expired-job recovery. |
| `ALLOW_LOCAL_WEBHOOK_TARGETS` | No | `false` | Non-production opt-in to deliver webhooks to `localhost`/private IPs during testing. |

---

## Configuring MongoDB Atlas (Free Tier)

1. Create a free M0 cluster at [MongoDB Atlas](https://www.mongodb.com/atlas).
2. Under **Database Access**, create a database user with read/write permissions on the `hookrelay` database and save its password securely.
3. Under **Network Access**, allow your deployment server's egress IP addresses (avoid unrestricted access in production where fixed IPs exist).
4. Under **Connect → Drivers**, copy the `mongodb+srv://...` connection string (do **not** commit this to Git).
5. Set `MONGODB_URI` (and a strong 32+ character `JWT_SECRET`) in your hosting provider's environment/secret settings.

---

## Running Tests & Production Build

```bash
# Run all automated backend, E2E, delivery, SSRF, and frontend tests
npm test

# Type-check
npm run lint

# Build frontend (dist/) and backend bundle (dist-server/server.js)
npm run build

# Start production server (requires MONGODB_URI and JWT_SECRET)
NODE_ENV=production npm start
```

Verified test status: **33/33 passed, 0 failed** (see [`docs/testing.md`](./docs/testing.md)).

---

## Screenshots

No fabricated screenshots are committed. After running locally and signing in, capture and add real screenshots to `docs/screenshots/`:

- `docs/screenshots/login.png` — Sign-in screen
- `docs/screenshots/dashboard.png` — Overview metrics & 24h chart
- `docs/screenshots/endpoints.png` — Endpoint management & secret reveal modal
- `docs/screenshots/delivery-timeline.png` — Attempt timeline & signed headers inspection

---

## Known Limitations

- **At-least-once delivery**: Receivers must deduplicate by `X-HookRelay-Event-Id`.
- **In-memory JWT sessions**: Refreshing the browser clears the session token and requires signing in again (chosen deliberately to avoid storing JWTs in `localStorage`).
- **Residual DNS rebinding risk**: Pre-flight DNS validation plus socket IP pinning mitigates common rebinding, but production deployments should pair this with egress firewall rules blocking private/metadata CIDRs.
- **No automated headless browser E2E yet**: All API routes, production serving, SPA route responses, utility/client security tests, and backend workflows are verified automatically; manual visual/mobile inspection in a browser is recommended before final submission.
- **Git repository not initialized in sandbox**: Initialize Git and review untracked files before pushing to GitHub.

---

## Documentation Index

- [`PLAN.md`](./PLAN.md)
- [`PROJECT_STATUS.md`](./PROJECT_STATUS.md)
- [`docs/architecture.md`](./docs/architecture.md)
- [`docs/api.md`](./docs/api.md)
- [`docs/testing.md`](./docs/testing.md)
- [`docs/security.md`](./docs/security.md)
- [`docs/code0-usage.md`](./docs/code0-usage.md)
