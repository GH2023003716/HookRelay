# HookRelay — Development Environment & CodeZero Usage Notes

This document records the development workflow, technical milestones, and CodeZero-assisted activities completed during the development of HookRelay.

## Development Environment

- Node.js v22.24.0
- Debian 12 development environment
- MongoDB 7.0.14 through mongodb-memory-server
- Express, Mongoose, React, Vite and Node.js
- Frigga CodeZero (Code0) for development assistance, code review, debugging and regression-test guidance.

## Development Phases

- **Phase 1 — Environment and Architecture:** Inspected the development environment, verified MongoDB availability through mongodb-memory-server, and established the Express, Mongoose and Vite application architecture.
- **Phase 2 — Backend and Authentication:** Implemented six Mongoose models, bcryptjs/JWT authentication, per-user data isolation, secure secret generation, JSON event validation, pagination and activity logs. Phase 2 tests passed (15/15).
- **Phase 3 — Webhook Delivery and Reliability:** Implemented HTTP/HTTPS webhook dispatch, HMAC SHA-256 signing and verification, SSRF protection, DNS validation, retry scheduling, worker lease recovery and manual replay. Cumulative Phase 3 tests passed (27/27).
- **Phase 4 — Frontend:** Built the React developer console with 12 pages, real backend API integration, in-memory JWT handling, Recharts analytics and delivery timelines.
- **Phase 5 — Integration and Deployment:** Added end-to-end and frontend tests, reviewed dependencies, investigated production startup issues, fixed frontend asset serving and CORS problems, and completed project documentation.

## CodeZero-Assisted Development Activities

The following activities document the areas where CodeZero was used during development and troubleshooting.

### 1. Architecture and Security Review
Reviewed the application structure, backend request flow, authentication boundaries, webhook processing and security considerations. Used the findings to guide implementation and validation.

### 2. SSRF Protection and Webhook Security
Investigated webhook destination URL validation and server-side request forgery risks. Addressed IP canonicalization edge cases, including an IPv4-mapped IPv6 bypass discovered during testing, and strengthened the SSRF protection and regression coverage.

### 3. Dependency Compatibility and Build Troubleshooting
Investigated the Render deployment build failure caused by an esbuild version incompatible with the Vite dependency requirement. Updated the dependency to a compatible version, regenerated the Bun lockfile and verified the build and tests.

### 4. Production Frontend Asset Serving
Investigated the blank frontend after production deployment. Corrected production static asset serving and SPA fallback behaviour, and added frontend regression tests to verify asset responses and missing-file handling.

### 5. Production CORS Troubleshooting and Regression Testing
Investigated browser registration failures caused by production CORS restrictions. Configured the deployed frontend origin and added regression coverage to verify that the permitted origin succeeds while an untrusted origin is rejected.

## Validation Results

The following results were recorded during development:

- Initial automated tests: 33/33 passed.
- Dependency compatibility fix: 33/33 passed.
- Production asset-serving regression tests: 34/34 passed.
- CORS regression tests: 35/35 passed.
- Production frontend registration and dashboard access verified.
- Successful webhook delivery verified with HTTP 200.
- Retry behaviour verified with HTTP 500 failures.
- Permanent failure behaviour verified with HTTP 400 responses.
- Production build and TypeScript checks passed.

## Project Links

- **GitHub Repository:** https://github.com/GH2023003716/HookRelay
- **Live Application:** https://hookrelay-uw5y.onrender.com

## Development Record

CodeZero was used as a development assistance tool for reviewing, troubleshooting and validating selected parts of the project. Implementation, integration, testing and deployment were carried out as part of the HookRelay development workflow.