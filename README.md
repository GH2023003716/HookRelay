# HookRelay — Webhook Delivery & Reliability Platform

**Live Demo:** https://hookrelay-uw5y.onrender.com  
**GitHub Repository:** https://github.com/GH2023003716/HookRelay  
**Assessment:** Frigga Cloud Labs — Software Developer Intern

HookRelay is a MERN-stack webhook delivery and reliability platform that enables developers to register webhook endpoints, publish JSON events, deliver signed HTTP requests, automatically retry transient failures, and monitor delivery activity through a dashboard.

The platform uses HMAC SHA-256 signatures to verify webhook authenticity and a MongoDB-backed background worker to manage delivery attempts and retry scheduling.

> **Delivery guarantee:** HookRelay provides at-least-once delivery, not exactly-once delivery. Receiving applications should verify the webhook signature and use the event ID to prevent duplicate processing.

---

## Features

### Authentication and User Management
- User registration and login.
- Password hashing using bcrypt.
- JWT-based authentication.
- User-specific endpoint, event, and delivery data.
- Protected API routes and ownership checks.

### Webhook Endpoint Management
- Create, edit, enable, disable, and delete endpoints.
- Search and filter registered endpoints.
- Subscribe to all events or specific event types.
- Generate secure webhook signing secrets.
- Send test webhook events.

### Event Publishing
- Publish JSON event payloads.
- Validate event data and payload size.
- Target registered webhook endpoints.
- Match events against endpoint subscriptions.
- Support idempotency keys.

### Secure Webhook Delivery
- Sends real HTTP/HTTPS POST requests.
- Signs requests using HMAC SHA-256.
- Includes event ID, delivery ID, attempt number, timestamp, and signature headers.
- Applies request timeouts.
- Limits captured response-body size.
- Disables automatic redirects.

### Automatic Retry Mechanism
- MongoDB-backed background delivery worker.
- Automatic retry for transient failures.
- Exponential backoff with jitter.
- Up to 5 total attempts: 1 initial attempt and 4 retries.
- Retry delays of approximately 5, 10, 20, and 40 seconds, plus jitter.
- Retries network failures, timeouts, HTTP 408, 429, and 5xx responses.
- Ordinary HTTP 4xx responses are treated as permanent failures.

### Manual Replay
- Replay failed deliveries through the dashboard.
- Preserve previous delivery-attempt history.
- Prevent conflicting active or queued replay operations.

### Dashboard and Monitoring
- Delivery success and failure statistics.
- Average response time.
- Delivery attempts chart.
- Endpoint and event management.
- Detailed delivery timelines.
- Request and response header inspection.
- Recent activity and audit logs.

### Security
- HMAC SHA-256 webhook signing.
- Server-side authentication and authorization.
- Input validation and request-size limits.
- SSRF protection for webhook destination URLs.
- DNS validation and resolved-IP pinning.
- Blocking of private, loopback, link-local, and metadata address ranges.
- Production CORS origin restrictions.

---

## Live Demo

**https://hookrelay-uw5y.onrender.com**

You can register an account and explore the deployed application.

The production deployment uses Render and MongoDB Atlas.

**Note:** The Render free instance may sleep after inactivity. The first request after an idle period may take longer to respond. The development-only test receiver is not enabled in production; use a publicly reachable HTTP/HTTPS webhook receiver for testing.

---

## Screenshots

The following screenshots demonstrate the deployed application's dashboard, endpoint management, successful webhook delivery, automatic retries, and permanent failure handling.

### 1. Dashboard

![HookRelay Dashboard](docs/screenshots/dashboard.png)

### 2. Endpoint Management

![HookRelay Endpoint Management](docs/screenshots/endpoints.png)

### 3. Successful Webhook Delivery — HTTP 200

![Successful Webhook Delivery](docs/screenshots/delivery-success.png)

### 4. Automatic Retry Mechanism — HTTP 500

![Automatic Webhook Retry](docs/screenshots/delivery-retry.png)

### 5. Permanent Failure Handling — HTTP 400

![Permanent Webhook Failure](docs/screenshots/delivery-permanent-failure.png)

---

## Technology Stack

| Component | Technologies |
|---|---|
| Frontend | React, Vite, JavaScript |
| Styling | Tailwind CSS |
| Routing | React Router |
| HTTP Client | Axios |
| Charts | Recharts |
| Backend | Node.js, Express.js |
| Database | MongoDB |
| ODM | Mongoose |
| Authentication | JWT, bcryptjs |
| Webhook Security | HMAC SHA-256, Node.js Crypto |
| Validation | Zod |
| Deployment | Render |
| Database Hosting | MongoDB Atlas |
| Development Assistance | Frigga CodeZero (Code0) |

---

## System Architecture

```text
                  React Frontend
              (Vite + Tailwind CSS)
                        |
                        |
                 HTTP / REST API
                        |
                        v
                 Express Backend
                        |
          +-------------+-------------+
          |             |             |
          v             v             v
      Authentication  Endpoints      Events
          |             |             |
          +-------------+-------------+
                        |
                        v
               Delivery Management
                        |
                        v
                Delivery Worker
                        |
             +----------+----------+
             |                     |
             v                     v
       HTTP/HTTPS POST       Retry Scheduler
             |                     |
             v                     |
       Webhook Receiver            |
             |                     |
             +----------+----------+
                        |
                        v
                 MongoDB Database
```

The application uses MongoDB to persist users, endpoints, events, deliveries, delivery attempts, and activity logs. The background worker processes queued deliveries and schedules retries when a retryable failure occurs.

For more details, see [`docs/architecture.md`](docs/architecture.md).

---

## Database Design

| Collection | Purpose |
|---|---|
| `users` | Stores registered user accounts and password hashes. |
| `endpoints` | Stores webhook destination URLs, subscriptions, and signing secrets. |
| `events` | Stores published event payloads and event metadata. |
| `deliveries` | Tracks delivery status, scheduling, and retry information. |
| `deliveryattempts` | Stores individual HTTP attempt details and response information. |
| `activitylogs` | Maintains user activity and audit records. |

---

## Webhook Delivery and Retry Behaviour

HookRelay uses a background worker to process webhook deliveries.

| Attempt | Retry Delay |
|---|---:|
| Initial attempt | Immediate |
| Retry 1 | 5 seconds + jitter |
| Retry 2 | 10 seconds + jitter |
| Retry 3 | 20 seconds + jitter |
| Retry 4 | 40 seconds + jitter |

**Maximum attempts:** 5, including the initial attempt.

### HTTP Response Handling

| Response | Behaviour |
|---|---|
| HTTP 2xx | Delivery marked as successful |
| HTTP 408 | Retry |
| HTTP 429 | Retry |
| HTTP 5xx | Retry |
| Other HTTP 4xx | Permanent failure |
| Network error or timeout | Retry |

The delivery timeline records each attempt, including its HTTP status, latency, and response information.

---

## Webhook Signature Verification

Each outgoing webhook request includes an HMAC SHA-256 signature.

The signature is calculated using the timestamp and serialized request body:

```text
HMAC_SHA256(secret, timestamp + "." + rawBody)
```

The request includes headers such as:

```text
X-HookRelay-Event-Id
X-HookRelay-Event-Type
X-HookRelay-Delivery-Id
X-HookRelay-Attempt
X-HookRelay-Timestamp
X-HookRelay-Signature
```

Receiving applications can use the signature to verify that a webhook request originated from HookRelay and has not been modified.

---

## API Overview

The backend exposes REST API endpoints for authentication, endpoint management, event publishing, delivery monitoring, and dashboard statistics.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/health` | Health check |
| POST | `/api/auth/register` | Register user |
| POST | `/api/auth/login` | Login |
| POST | `/api/auth/logout` | Logout |
| GET | `/api/auth/me` | Get current user |
| GET | `/api/endpoints` | List endpoints |
| POST | `/api/endpoints` | Create endpoint |
| GET | `/api/endpoints/:id` | Get endpoint |
| PATCH | `/api/endpoints/:id` | Update endpoint |
| DELETE | `/api/endpoints/:id` | Delete endpoint |
| POST | `/api/events` | Publish event |
| GET | `/api/events` | List events |
| GET | `/api/deliveries` | List deliveries |
| GET | `/api/deliveries/:id` | Get delivery details |
| POST | `/api/deliveries/:id/replay` | Replay delivery |
| GET | `/api/dashboard/stats` | Dashboard statistics |
| GET | `/api/activity` | Activity log |

For the complete API specification, see [`docs/api.md`](docs/api.md).

---

## Installation and Local Setup

### Prerequisites

- Node.js 20 or later.
- npm or Bun.
- MongoDB Atlas account or a local MongoDB instance.

### 1. Clone the Repository

```bash
git clone https://github.com/GH2023003716/HookRelay.git
cd HookRelay
```

### 2. Install Dependencies

```bash
npm install
```

### 3. Configure Environment Variables

Create a `.env` file in the project root using `.env.example` as a reference.

Configure the required values:

```env
MONGODB_URI=your_mongodb_connection_string
JWT_SECRET=your_secure_jwt_secret
PORT=3000
APP_URL=http://localhost:3000
```

Do not commit your actual `.env` file or credentials to GitHub.

### 4. Start the Development Server

```bash
npm run dev
```

Open the application at:

```text
http://localhost:3000
```

In non-production environments, the application can use an embedded MongoDB instance when `MONGODB_URI` is not configured.

---

## Environment Variables

| Variable | Description |
|---|---|
| `MONGODB_URI` | MongoDB connection string. |
| `JWT_SECRET` | Secret used for JWT signing. |
| `PORT` | Application server port. |
| `APP_URL` | Application's public origin. |
| `CORS_ORIGINS` | Comma-separated list of permitted frontend origins. |
| `WEBHOOK_TIMEOUT_MS` | Outgoing webhook request timeout. |
| `WEBHOOK_MAX_RESPONSE_BYTES` | Maximum captured response-body size. |
| `WEBHOOK_MAX_ATTEMPTS` | Maximum total delivery attempts. |
| `WORKER_POLL_INTERVAL_MS` | Background worker polling interval. |
| `WORKER_LEASE_MS` | Delivery processing lease duration. |
| `ALLOW_LOCAL_WEBHOOK_TARGETS` | Non-production option for local webhook targets. |

Set production secrets through your hosting provider's environment-variable settings. Never expose database credentials or JWT secrets in source code.

---

## Testing and Build

Run the automated test suite:

```bash
npm test
```

Run the TypeScript check:

```bash
npm run lint
```

Build the application:

```bash
npm run build
```

Start the production server:

```bash
npm start
```

**Latest reported validation:** 35 tests passed, 0 failed. The production build and TypeScript checks also passed during the development validation process.

For further information, see [`docs/testing.md`](docs/testing.md).

---

## Code0 Development Activities

Frigga CodeZero (Code0) was used during development to assist with code review, debugging, security analysis, dependency compatibility, and regression testing.

The development activities included:

1. **Architecture and security review:** Reviewed the application structure, request flow, webhook worker, and security boundaries.
2. **SSRF hardening:** Investigated URL and IP validation edge cases and added regression coverage for blocked address forms.
3. **Windows build reliability:** Investigated and addressed a Windows-related build issue.
4. **Dependency compatibility:** Resolved a Vite/esbuild dependency compatibility issue and regenerated the Bun lockfile.
5. **Production deployment fixes:** Investigated production frontend asset serving and CORS behaviour, added regression tests, and validated the production build.

See [`docs/code0-usage.md`](docs/code0-usage.md) for the detailed Code0 activity record.

---

## Known Limitations

- **At-least-once delivery:** A webhook may be delivered more than once. Receiving applications should deduplicate events using the event ID.
- **Browser session:** JWT sessions are held in React memory. Refreshing the browser requires the user to sign in again.
- **Production receiver:** The development test receiver is disabled in production.
- **Hosting cold starts:** The Render free instance may sleep during inactivity.
- **Network security:** Production deployments should use suitable outbound network restrictions in addition to application-level SSRF protections.

---

## Project Documentation

Additional project documentation is available in the repository:

- [`PLAN.md`](PLAN.md) — Project plan.
- [`PROJECT_STATUS.md`](PROJECT_STATUS.md) — Project status.
- [`docs/architecture.md`](docs/architecture.md) — Application architecture.
- [`docs/api.md`](docs/api.md) — API documentation.
- [`docs/testing.md`](docs/testing.md) — Testing information.
- [`docs/security.md`](docs/security.md) — Security considerations.
- [`docs/code0-usage.md`](docs/code0-usage.md) — Code0 development activity record.

---

## Author and Repository

**GitHub:** https://github.com/GH2023003716/HookRelay

**Live Application:** https://hookrelay-uw5y.onrender.com

**Developed for:** Frigga Cloud Labs — Software Developer Intern Assessment