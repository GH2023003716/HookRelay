# HookRelay — Security Architecture

## Implemented Controls (Phase 1)

1. **HTTP Security Headers**: `helmet` configured in `server.ts` (CSP enabled in production; iframe preview allowed in development).
2. **CORS Control**: Origin allowlist enforced in production using `CORS_ORIGINS` and `APP_URL`. Wildcard CORS is not used in production.
3. **Rate Limiting**: `express-rate-limit` applied to `/api` (`apiLimiter`) and reserved stricter limiter (`authLimiter`) for authentication routes.
4. **Payload Caps**: Request bodies limited to `512kb` via `express.json({ limit: '512kb' })`.
5. **Environment Validation**: `server/config/env.js` validates all configuration with Zod at startup and forbids starting embedded `mongod` in production (`MONGODB_URI` required).
6. **Secret Management**:
   - No hardcoded API keys, database URLs, or JWT literals exist in source files.
   - `JWT_SECRET` is read from `process.env`; if unset in local dev/preview, an ephemeral 256-bit `crypto.randomBytes(32)` key is generated in memory. Production deployments must set a persistent `JWT_SECRET`.
   - `server/utils/logger.js` recursively redacts sensitive keys (`password`, `passwordHash`, `secret`, `signingSecret`, `token`, `authorization`, `jwtSecret`, `mongodbUri`).
7. **Centralized Error Handling**: Unexpected `5xx` errors return generic messages to callers without stack traces or internal database details.
8. **Dependency Hygiene**: `bun audit` verified 0 known vulnerabilities across 374 packages in Phase 1.

## Implemented Controls (Phases 2–3)

- **Password Hashing**: `bcryptjs` (cost 12) salted hashes stored in `passwordHash` (`select: false`); never returned from APIs.
- **Session Handling**: HS256 JWT Bearer tokens with issuer/audience validation (designed to stay in client memory without `localStorage` persistence).
- **Per-User Isolation**: Every resource query and mutation filters strictly by authenticated `req.user._id`; cross-user lookups return `404`.
- **NoSQL Injection Prevention**: Strict Zod schema validation on all inputs, ObjectId regex checks, and rejection of `$`-prefixed or prototype-pollution keys in JSON event payloads.
- **SSRF Protection**: Destination URLs allow only `http:`/`https:`, block credentials, block internal/metadata hostnames, resolve DNS via `dns.promises.lookup({ all: true })`, block loopback/RFC 1918/CGNAT/link-local/metadata/unspecified/multicast IPs **including both dotted-quad and hex-canonicalized IPv4-mapped IPv6 (`::ffff:7f00:1`)**, pin the resolved IP on the outbound Node socket `lookup` callback, and disable redirects (`3xx` rejected as `REDIRECT_BLOCKED`).
- **Residual DNS Rebinding Limitation**: While pre-flight DNS validation plus socket-level IP pinning blocks common DNS rebinding attacks, production deployments handling untrusted URLs should additionally enforce network-level egress firewall rules blocking private and metadata CIDR blocks.
- **Webhook Signing**: Per-endpoint 256-bit `whsec_` CSPRNG secrets sign `${timestamp}.${rawBody}` via HMAC SHA-256; verification uses `crypto.timingSafeEqual`. Secrets are never stored in `Delivery`, `DeliveryAttempt`, `ActivityLog`, or logs.
- **Response Size Caps & Timeouts**: Hard request timeout (`req.setTimeout`) and streaming byte limit (`res.destroy()` once `WEBHOOK_MAX_RESPONSE_BYTES` is reached) prevent slowloris and memory-exhaustion responses.
- **Concurrency Safety**: Atomic MongoDB job claiming, lease-owner optimistic fencing, and atomic replay state guards prevent duplicate concurrent replay execution.
