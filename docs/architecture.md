# HookRelay — Architecture

## High-Level System Design

HookRelay is a modular MERN application structured around a single Express HTTP server that serves REST API routes under `/api/*` and mounts the React/Vite SPA on the same origin (port `3000`).

```text
React SPA (Vite + Tailwind + React Router + Axios + Recharts)
        │  HTTPS / Authorization: Bearer <JWT>
        ▼
Express API Server (server.ts)
  ├── Helmet, CORS, Rate Limiting, JSON Body Limit (512kb)
  ├── /api/health (live Mongoose connection probe)
  ├── [Phase 2] /api/auth, /api/endpoints, /api/events, /api/activity
  ├── [Phase 3] /api/deliveries, /api/dashboard
  └── Centralized Error Handler (Zod / Mongoose / Operational AppError)
        │
        ▼
MongoDB 7.x (Mongoose ODM)
  ├── External MONGODB_URI in production (Atlas / self-hosted)
  └── Embedded mongod 7.0.14 (WiredTiger, .data/mongodb) in local dev if unset
```

## Planned Data Models (Phase 2)

1. `User`: account identity, `passwordHash` (`bcryptjs`), timestamps.
2. `Endpoint`: owner `userId`, `name`, `url`, `description`, `enabled`, `signingSecret` (encrypted/masked in responses after creation), `eventTypes`, timestamps.
3. `Event`: owner `userId`, `type`, `payload` (JSON object), `idempotencyKey` (optional), `createdAt`.
4. `Delivery`: owner `userId`, `eventId`, `endpointId`, `status` (`pending`, `processing`, `succeeded`, `failed`, `retrying`), `attemptCount`, `maxAttempts` (`5`), `nextAttemptAt`, `leaseOwner`, `leaseExpiresAt`, `lastHttpStatus`, `lastError`, `lastAttemptAt`, `completedAt`.
5. `DeliveryAttempt`: immutable log per HTTP attempt (`deliveryId`, `userId`, `attemptNumber`, `trigger` (`initial` | `retry` | `manual_replay`), `requestUrl`, `requestHeaders`, `signature`, `timestampHeader`, `responseStatus`, `responseBodySnippet`, `responseTruncated`, `durationMs`, `error`, `createdAt`).
6. `ActivityLog`: owner `userId`, `action`, `resourceType`, `resourceId`, `summary`, `metadata`, `createdAt`.

## Reliability Semantics (Planned Phase 3)

- **At-least-once delivery**: HookRelay never claims exactly-once delivery. Network drops after a receiver commits a request can trigger retries, so receivers must deduplicate using `X-HookRelay-Event-Id`.
- **Atomic claiming & leases**: Background worker claims due jobs via MongoDB `findOneAndUpdate` with a `leaseExpiresAt` timestamp so concurrent workers cannot claim the same job simultaneously and stalled jobs recover automatically after restarts.
- **Exponential backoff with jitter**: Max 5 attempts (1 initial + up to 4 retries). Retryable outcomes: network errors, timeouts, HTTP `408`, HTTP `429`, and `5xx`. Permanent ordinary `4xx` responses transition directly to `failed`.
