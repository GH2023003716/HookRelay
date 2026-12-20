# HookRelay — API Specification

Base URL: `/api`
Content-Type: `application/json`

## Implemented Endpoints (Phase 1)

### `GET /api/health`
Returns real Express runtime status, Mongoose connection state, active MongoDB version, storage engine, connection mode (`external` or `embedded-mongod`), and active delivery policy defaults.

- **200 OK**: Connected to MongoDB (`status: "ok"`).
- **503 Service Unavailable**: Database disconnected (`status: "degraded"`).

## Implemented Endpoints (Phase 2)

### Authentication (`/api/auth`)
- `POST /api/auth/register` — Create user account (`bcryptjs` cost 12) and issue HS256 JWT Bearer token.
- `POST /api/auth/login` — Authenticate credentials and issue HS256 JWT Bearer token.
- `POST /api/auth/logout` — Authenticated sign-out acknowledgment + activity log entry (client drops in-memory token).
- `GET /api/auth/me` — Return authenticated user profile (`Authorization: Bearer <token>`).

### Endpoints (`/api/endpoints`, Auth Required)
- `GET /api/endpoints` — Paginated list (`page`, `limit`, `enabled`, `search`) owned by authenticated user. Secrets masked.
- `POST /api/endpoints` — Create webhook endpoint; generates `whsec_<64 hex>` signing secret and returns it once.
- `GET /api/endpoints/:id` — Fetch single endpoint owned by user (secret masked).
- `PATCH /api/endpoints/:id` — Edit `name`, `url`, `description`, `enabled`, or `eventTypes`.
- `PATCH /api/endpoints/:id/toggle` — Explicitly enable or disable an endpoint (`{ enabled: boolean }`).
- `POST /api/endpoints/:id/rotate-secret` — Rotate HMAC signing secret and return new value once.
- `DELETE /api/endpoints/:id` — Delete endpoint owned by user.

### Events (`/api/events`, Auth Required)
- `GET /api/events` — Paginated list (`page`, `limit`, `type`) with aggregated delivery counts per event.
- `POST /api/events` — Validate plain JSON object payload, reject unsafe operator/prototype keys, enforce optional per-user `idempotencyKey`, persist Event, and enqueue `pending` `Delivery` documents for matching enabled endpoints.
- `GET /api/events/:id` — Event details and associated deliveries.

### Activity Logs (`/api/activity`, Auth Required)
- `GET /api/activity` — Paginated per-user operational/security audit logs (`page`, `limit`, `resourceType`).

## Implemented Endpoints (Phase 3)

### Deliveries (`/api/deliveries`, Auth Required)
- `GET /api/deliveries` — Filtered, searchable, paginated delivery list (`page`, `limit`, `status`, `eventId`, `endpointId`, `search`).
- `GET /api/deliveries/:id` — Full delivery record, event payload, masked endpoint, and immutable ordered `DeliveryAttempt` timeline.
- `POST /api/deliveries/:id/replay` — Atomically queue a manual replay (`202 Accepted`) while preserving all prior attempts. Rejects cross-user access (`404`) and concurrent active/queued replays (`409`).

### Dashboard (`/api/dashboard`, Auth Required)
- `GET /api/dashboard/stats` — Real MongoDB aggregations: endpoint/event counts, delivery totals by status, success rate, average attempt latency, 24-hour hourly series, recent deliveries, and active retry policy defaults.

### Development Test Receiver (`/api/dev-receiver`, Non-Production Only)
- `POST /api/dev-receiver/hook/:mode` — Controlled local sink supporting `ok` (`200`), `bad-request` (`400`), `rate-limit` (`429`), `server-error` (`500`), `redirect` (`302`), and `timeout`. Strictly unmounted in production; never fetches external URLs.
- `GET /api/dev-receiver/received` — View up to 50 recent received test webhooks.
- `DELETE /api/dev-receiver/received` — Clear in-memory test receiver buffer.
