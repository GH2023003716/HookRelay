# HookRelay — Environment & CodeZero / Build Usage Notes

This file records the actual Build environment workflow truthfully, without fabricated screenshots or actions.

## Actual Environment Work Completed
- **Phase 1**: Inspected container (`Node v22.24.0`, `Debian 12`, `gVisor`, `4.0 GiB` RAM, no pre-installed `mongod`). Verified genuine MongoDB `7.0.14` (`wiredTiger`) runs via `mongodb-memory-server`. Established Express + Mongoose + Vite architecture with strict production `MONGODB_URI` requirement.
- **Phase 2**: Implemented all 6 Mongoose models, `bcryptjs`/`jsonwebtoken` auth, per-user isolation, CSPRNG secret rotation, JSON event validation, pagination, activity logs, and `tests/phase2.test.js` (`15/15` passed).
- **Phase 3**: Implemented native Node `http`/`https` webhook dispatcher, HMAC SHA-256 signing/verification, DNS-checked SSRF guard (fixing a hex-canonicalized IPv4-mapped IPv6 bypass discovered by testing), atomic MongoDB retry worker with lease recovery, manual replay, and `tests/phase3.test.js` (`27/27` cumulative passed).
- **Phase 4**: Built all 12 React developer console pages wired strictly to real backend APIs with in-memory JWT storage, Recharts analytics, delivery timelines, and zero unsafe DOM/storage APIs.
- **Phase 5**: Added `tests/e2e.test.js` and `tests/frontend.test.js` (`33/33` total passed), audited dependencies (`0` vulnerabilities), fixed production CORS `403` and `dist-server/../dist` static asset path bugs discovered during production startup testing, and completed documentation.

## Template for Your CodeZero Submission Notes
Before submitting, optionally record:
- Actual screenshots captured from your running instance.
- Any manual exploratory test cases you ran against MongoDB Atlas.
- Your public GitHub repository URL and deployed preview URL.
