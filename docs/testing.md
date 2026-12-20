# HookRelay — Testing Strategy & Verified Results

## Summary (Latest Run)

- **Command**: `npm test` (`NODE_ENV=test node --import tsx --test tests/*.test.js`)
- **Result**: **`33 passed, 0 failed, 0 cancelled, 0 skipped`** (`13.31s`)
- **Database**: Real isolated MongoDB `7.0.14` (`wiredTiger`) via `mongodb-memory-server`
- **Webhook receiver**: Controlled local `http.createServer` (no external network dependencies)

## Test Suites

### 1. `tests/phase2.test.js` (15 tests)
- Health endpoint reporting connected MongoDB 7.x
- Registration & `bcryptjs` salted hash storage (`$2...`)
- Duplicate email rejection (`409`) & weak password rejection (`400`)
- Login failure (`401`) & success (`200`)
- Protected route Bearer JWT enforcement (`401`)
- Second user isolation setup
- Endpoint URL validation blocking unsafe schemes, credentials, loopback, private, and metadata URLs (`400`)
- CSPRNG `whsec_` 64-hex signing secret returned once & masked in `GET`/list responses
- Strict cross-user endpoint isolation (`404` on get/edit/toggle/rotate/delete)
- Owner edit, disable, enable, and secret rotation
- Event JSON payload validation (blocks arrays and `$`-prefixed Mongo operator keys)
- Selective delivery queueing (matching enabled endpoints only), idempotency key `409`, and cross-user isolation
- Pagination bounds & activity audit log recording
- Endpoint deletion & logout
- Malformed ObjectId route parameter rejection (`400`)

### 2. `tests/phase3.test.js` (12 tests)
- SSRF guard blocking localhost, RFC 1918, loopback, link-local/metadata, `::1`, `::ffff:127.0.0.1` (fixed hex-canonicalized `[::ffff:7f00:1]` bug), non-HTTP schemes, and DNS resolving to private IPs
- Retry schedule (`5s`, `10s`, `20s`, `40s`) with bounded jitter & HTTP classification
- Successful HTTP `200` delivery, HMAC SHA-256 signature verification over exact raw bytes, tampered body rejection, and secret non-exposure
- Streaming response-size cap truncation (`responseTruncated: true`)
- Redirect (`302`) blocked without following target (`REDIRECT_BLOCKED`)
- HTTP `400` permanent failure (no auto-retry)
- HTTP `429` exponential backoff retry scheduling
- HTTP `500` retry exhaustion at exactly **5 total attempts**
- Network failure (`ECONNREFUSED`) & request timeout (`TIMEOUT`) retryable classification
- Atomic concurrent job claiming (exactly 1 winner) & expired `processing` lease recovery
- Manual replay preserving history, enforcing ownership (`404`), and blocking concurrent duplicate replay (`409`)
- Real MongoDB-aggregated `GET /api/dashboard/stats`

### 3. `tests/e2e.test.js` (2 tests)
- Complete 12-step user lifecycle with a **live polling `DeliveryWorker`**: register → login → create 3 endpoints → emit `order.paid` (`200 OK` + HMAC verified) → emit `billing.failed` (`500` → automatic `retrying`) → emit `schema.bad` (`400` → permanent `failed`, no retry) → recover flaky receiver → manual replay (`202` → `succeeded`, attempt history length 2 preserved) → verify exact MongoDB dashboard stats (`successRate: 66.7`, `attempts.total: 4`) → verify strict User B isolation
- Alternate loopback/reserved SSRF encodings (`2130706433`, `127.1`, `0.0.0.0`, `[fc00::1]`, `[fe80::1]`, `metadata.google.internal`, `[::ffff:169.254.169.254]`, `[::ffff:127.0.0.1]`)

### 4. `tests/frontend.test.js` (4 tests)
- Formatting utilities (`formatDuration`, `formatBytes`, `truncateId`, `safeUrlHost`, `formatRelativeTime`)
- Axios API client in-memory JWT token management & error normalization
- Static source scan banning `localStorage`/`sessionStorage`, `dangerouslySetInnerHTML`, `innerHTML`, `window.alert`, `window.confirm`, and `window.open`
- `src/App.tsx` route completeness across all 12 pages + 404

## Production Startup Verification (Executed)

| Check | Result |
| :--- | :--- |
| `NODE_ENV=production node dist-server/server.js` with empty `MONGODB_URI` | Passed (exited `1` refusing embedded DB in production) |
| Production boot with external `MONGODB_URI` + runtime `JWT_SECRET` | Passed (`/api/health` HTTP `200`, `mode: "external"`) |
| Production `GET /api/dev-receiver/received` | Passed (HTTP `404` — unmounted in production) |
| Production disallowed CORS `Origin` | Passed (HTTP `403` after `AppError` fix) |
| Production SPA routes (`/`, `/login`, `/deliveries`) | Passed (HTTP `200` serving `dist/index.html` after path fix) |

## Dependency Audit
- `bun audit`: **0 vulnerabilities** across 374 packages.

## Known Testing Limitation
Headless browser automation (Playwright/Chromium) is not installed in this container, so visual screenshot inspection and interactive mobile click-through testing were not executed automatically. Perform a quick manual browser walkthrough across desktop and mobile viewports when capturing screenshots for the README.
