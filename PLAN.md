# HookRelay — Implementation Plan

## Objective
Build **HookRelay — Webhook Delivery & Reliability Platform**, a genuine MERN-stack (MongoDB, Mongoose, Express.js, React, Node.js) web application for registering webhook endpoints, emitting signed JSON events, dispatching real HTTP POST requests with HMAC SHA-256 signatures, retrying transient failures via exponential backoff with jitter, and inspecting full delivery histories.

## Verified Environment Capabilities
- **Node.js**: `v22.24.0`
- **Package managers**: `npm 10.9.9`, `bun 1.4.5`
- **MongoDB**: Not pre-installed as a system service (`mongod` absent, no `MONGODB_URI` set). Verified that `mongodb-memory-server` downloads and runs genuine **MongoDB 7.0.14** (`mongod` with WiredTiger) inside this gVisor Linux container.
- **Limitation**: In ephemeral sandboxes without `MONGODB_URI`, `.data/mongodb` persists across server restarts within the container lifetime, not across container resets. Production deployments must supply `MONGODB_URI` (e.g., MongoDB Atlas or self-hosted `mongod`) and `JWT_SECRET`.

## Phased Delivery Roadmap

### Phase 1 — Environment Inspection & Foundation
- Inspect environment, verify genuine MongoDB runtime compatibility.
- Install MERN dependencies (`mongoose`, `bcryptjs`, `jsonwebtoken`, `zod`, `helmet`, `express-rate-limit`, `cors`, `axios`, `react-router-dom`, `recharts`, `mongodb-memory-server`).
- Create modular server configuration (`server.ts`, `server/config/env.js`, `server/config/db.js`, `server/utils/logger.js`).
- Add security/error middleware (`helmet`, `cors`, `rateLimiter`, `errorHandler`, `notFoundHandler`).
- Add real `GET /api/health` route reporting live Mongoose & MongoDB status.
- Configure Tailwind v4 design tokens and typography (`Plus Jakarta Sans`, `DM Sans`, `JetBrains Mono`).
- Author initial documentation (`PLAN.md`, `PROJECT_STATUS.md`, `README.md`, `docs/*`).

### Phase 2 — Auth, Mongoose Models & Core REST APIs
- Models: `User`, `Endpoint`, `Event`, `Delivery`, `DeliveryAttempt`, `ActivityLog`.
- Auth routes: `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` with `bcryptjs` + JWT Bearer tokens.
- Per-user data isolation middleware enforcing ownership checks on every resource query/mutation.
- Endpoint CRUD: create, list, get, update, enable/disable toggle, rotate signing secret, delete.
- Event creation & listing with strict Zod validation of JSON payloads.
- Activity logging on security-relevant and operational mutations.

### Phase 3 — Webhook Delivery Engine, HMAC & Retry Worker
- HMAC SHA-256 request signing (`X-HookRelay-Signature`, `X-HookRelay-Timestamp`, `X-HookRelay-Event-Id`, `X-HookRelay-Delivery-Id`).
- SSRF protections: scheme allowlist (`http:`/`https:`), DNS resolution check, blocking loopback, RFC 1918 private networks, link-local/metadata IPs, and disabling automatic redirects to unvalidated hosts.
- Actual HTTP POST dispatch with strict timeout (`WEBHOOK_TIMEOUT_MS`) and response byte cap (`WEBHOOK_MAX_RESPONSE_BYTES`).
- MongoDB-backed background worker with atomic `findOneAndUpdate` job claiming, lease expiry, and recovery of stalled `processing` jobs after restarts.
- Exponential backoff with jitter, maximum 5 attempts including initial attempt.
- Retry classification: retry network errors, timeouts, HTTP 408, 429, and 5xx; fail immediately without auto-retry on ordinary 4xx.
- Manual replay creating a fresh attempt/delivery cycle while preserving immutable original attempt history.
- Dashboard aggregation endpoints backed strictly by MongoDB queries.

### Phase 4 — Complete HookRelay React Interface
- Visual system inspired by Linear / Vercel / Stripe / Raycast with original HookRelay identity (deep charcoal & midnight navy, crisp hairline borders, electric blue & cyan accents, tabular numerals).
- Auth screens (Sign in / Register) with in-memory JWT handling (no `localStorage` tokens).
- Compact sidebar workspace layout + top bar with contextual header.
- Pages: Overview (real Recharts throughput & status breakdown), Endpoints (CRUD, secret reveal/rotation, toggle), Events (JSON composer & payload inspector), Deliveries (search, filter, pagination, attempt timeline, manual replay), Activity Logs.
- Complete loading, empty, and error states across every view.

### Phase 5 — Testing, Security Review & Documentation Finalization
- Automated integration test suite using real MongoDB + local test HTTP receiver covering auth, endpoint ownership, events, HTTP 200/400/429/500, network failure, timeout, retry scheduling, max attempts, HMAC verification, manual replay, and worker lease recovery.
- Security audit & fixes (SSRF, NoSQL injection, auth boundaries, secrets handling, rate limits).
- Frontend verification in browser and production build verification.
- Final documentation sync with honest verified test outputs.
