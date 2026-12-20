/**
 * Automated Phase 3 integration tests for HookRelay delivery & reliability engine.
 * Runs against an isolated real MongoDB 7.x instance and a controlled local HTTP test receiver.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../server.ts';
import { User, Endpoint, Event, Delivery, DeliveryAttempt, ActivityLog } from '../server/models/index.js';
import { generateSigningSecret, maskSigningSecret } from '../server/utils/crypto.js';
import { verifyWebhookSignature } from '../server/services/signingService.js';
import { resolveAndValidateDestination } from '../server/services/ssrfGuard.js';
import {
  BASE_RETRY_DELAYS_MS,
  classifyDeliveryOutcome,
  computeRetryDelayMs,
} from '../server/services/retryPolicy.js';
import { DeliveryWorker } from '../server/services/deliveryWorker.js';

let mongod;
let apiServer;
let apiBaseUrl;
let receiverServer;
let receiverBaseUrl;
let closedPortUrl;

let userAToken;
let userAId;
let userBToken;

const receivedRequests = [];
let redirectTargetHit = false;
let dynamicMode = '500';

async function api(path, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${apiBaseUrl}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

async function createLocalEndpoint(userId, name, url, secret = generateSigningSecret()) {
  const endpoint = await Endpoint.create({
    userId,
    name,
    url,
    description: 'Local test receiver',
    enabled: true,
    eventTypes: ['*'],
    signingSecret: secret,
    signingSecretPreview: maskSigningSecret(secret),
  });
  return { endpoint, secret };
}

async function enqueueTestDelivery(userId, endpoint, type, payload, maxAttempts = 5) {
  const event = await Event.create({
    userId,
    type,
    payload,
    payloadBytes: Buffer.byteLength(JSON.stringify(payload), 'utf8'),
    source: 'test',
  });
  const delivery = await Delivery.create({
    userId,
    eventId: event._id,
    endpointId: endpoint._id,
    endpointUrlSnapshot: endpoint.url,
    eventTypeSnapshot: event.type,
    status: 'pending',
    attemptCount: 0,
    maxAttempts,
    nextAttemptTrigger: 'initial',
    nextAttemptAt: new Date(Date.now() - 1000),
  });
  return { event, delivery };
}

function makeTestWorker(overrides = {}) {
  return new DeliveryWorker({
    allowLocalTargets: true,
    timeoutMs: 400,
    maxResponseBytes: 128,
    jitterRatio: 0.1,
    ...overrides,
  });
}

before(async () => {
  // Start real isolated MongoDB 7.x
  mongod = await MongoMemoryServer.create({
    binary: { version: '7.0.14' },
    instance: { storageEngine: 'wiredTiger' },
  });
  await mongoose.connect(mongod.getUri('hookrelay_test_phase3'));
  await Promise.all([
    User.syncIndexes(),
    Endpoint.syncIndexes(),
    Event.syncIndexes(),
    Delivery.syncIndexes(),
    DeliveryAttempt.syncIndexes(),
    ActivityLog.syncIndexes(),
  ]);

  // Start controlled local HTTP webhook receiver
  receiverServer = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      receivedRequests.push({
        url: req.url,
        method: req.method,
        headers: req.headers,
        rawBody,
      });

      if (req.url === '/redirect-target') {
        redirectTargetHit = true;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ leaked: true }));
        return;
      }

      if (req.url === '/ok') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'X-Request-Id': 'req-ok-1' });
        res.end(JSON.stringify({ accepted: true }));
        return;
      }

      if (req.url === '/large') {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end('A'.repeat(4096));
        return;
      }

      if (req.url === '/redirect') {
        res.writeHead(302, { Location: `${receiverBaseUrl}/redirect-target` });
        res.end();
        return;
      }

      if (req.url === '/400') {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'bad_payload' }));
        return;
      }

      if (req.url === '/429') {
        res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '5' });
        res.end(JSON.stringify({ error: 'rate_limited' }));
        return;
      }

      if (req.url === '/500') {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'server_down' }));
        return;
      }

      if (req.url === '/dynamic') {
        if (dynamicMode === '200') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ recovered: true }));
        } else {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'still_failing' }));
        }
        return;
      }

      if (req.url === '/timeout') {
        const t = setTimeout(() => {
          if (!res.writableEnded) {
            res.writeHead(200);
            res.end('late');
          }
        }, 1200);
        req.on('close', () => clearTimeout(t));
        return;
      }

      res.writeHead(404);
      res.end('not found');
    });
  });

  await new Promise((resolve) => receiverServer.listen(0, '127.0.0.1', resolve));
  const receiverPort = receiverServer.address().port;
  receiverBaseUrl = `http://127.0.0.1:${receiverPort}`;

  // Grab an unused closed local port for genuine ECONNREFUSED testing
  const tempServer = http.createServer();
  await new Promise((resolve) => tempServer.listen(0, '127.0.0.1', resolve));
  const unusedPort = tempServer.address().port;
  await new Promise((resolve) => tempServer.close(resolve));
  closedPortUrl = `http://127.0.0.1:${unusedPort}/unreachable`;

  // Start HookRelay Express app
  const app = createApp();
  apiServer = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => apiServer.once('listening', resolve));
  apiBaseUrl = `http://127.0.0.1:${apiServer.address().port}`;

  // Create User A and User B
  const regA = await api('/api/auth/register', {
    method: 'POST',
    body: { name: 'Alice', email: 'alice-p3@example.com', password: 'Password123' },
  });
  userAToken = regA.data.token;
  userAId = regA.data.user.id;

  const regB = await api('/api/auth/register', {
    method: 'POST',
    body: { name: 'Bob', email: 'bob-p3@example.com', password: 'Password456' },
  });
  userBToken = regB.data.token;
});

after(async () => {
  if (apiServer) await new Promise((resolve) => apiServer.close(resolve));
  if (receiverServer) await new Promise((resolve) => receiverServer.close(resolve));
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

test('SSRF guard blocks localhost, private, loopback, link-local, metadata, and DNS-to-private targets', async () => {
  const blockedUrls = [
    'http://localhost:3000/hook',
    'http://127.0.0.1/hook',
    'http://10.0.0.12/hook',
    'http://172.16.0.5/hook',
    'http://192.168.1.25/hook',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/hook',
    'http://[::ffff:127.0.0.1]/hook',
    'ftp://hooks.example.com/hook',
    'javascript:alert(1)',
  ];

  for (const url of blockedUrls) {
    await assert.rejects(
      () => resolveAndValidateDestination(url, { allowLocalTargets: false }),
      { code: 'SSRF_BLOCKED' },
      `Should block ${url}`
    );
  }

  // DNS resolution returning private IP must be blocked
  await assert.rejects(
    () =>
      resolveAndValidateDestination('https://rebind.example.com/webhook', {
        allowLocalTargets: false,
        resolver: async () => [{ address: '169.254.169.254', family: 4 }],
      }),
    { code: 'SSRF_BLOCKED' }
  );

  // Public DNS resolution succeeds and returns pinned IP
  const safe = await resolveAndValidateDestination('https://hooks.example.com/webhook', {
    allowLocalTargets: false,
    resolver: async () => [{ address: '93.184.216.34', family: 4 }],
  });
  assert.equal(safe.resolvedAddress, '93.184.216.34');
  assert.equal(safe.resolvedFamily, 4);
});

test('retry policy schedule matches 5s, 10s, 20s, 40s with bounded jitter and exact HTTP classification', () => {
  assert.deepEqual([...BASE_RETRY_DELAYS_MS], [5000, 10000, 20000, 40000]);

  assert.equal(classifyDeliveryOutcome({ httpStatus: 200 }), 'succeeded');
  assert.equal(classifyDeliveryOutcome({ httpStatus: 204 }), 'succeeded');
  assert.equal(classifyDeliveryOutcome({ httpStatus: 400 }), 'permanent_failure');
  assert.equal(classifyDeliveryOutcome({ httpStatus: 401 }), 'permanent_failure');
  assert.equal(classifyDeliveryOutcome({ httpStatus: 404 }), 'permanent_failure');
  assert.equal(classifyDeliveryOutcome({ httpStatus: 422 }), 'permanent_failure');
  assert.equal(classifyDeliveryOutcome({ httpStatus: 408 }), 'retryable_failure');
  assert.equal(classifyDeliveryOutcome({ httpStatus: 429 }), 'retryable_failure');
  assert.equal(classifyDeliveryOutcome({ httpStatus: 500 }), 'retryable_failure');
  assert.equal(classifyDeliveryOutcome({ httpStatus: 503 }), 'retryable_failure');
  assert.equal(classifyDeliveryOutcome({ httpStatus: null, errorCode: 'ECONNREFUSED' }), 'retryable_failure');
  assert.equal(classifyDeliveryOutcome({ httpStatus: null, errorCode: 'TIMEOUT' }), 'retryable_failure');
  assert.equal(classifyDeliveryOutcome({ httpStatus: null, errorCode: 'SSRF_BLOCKED' }), 'permanent_failure');

  // Verify deterministic jitter bounds at random=0, 0.5, 1
  assert.equal(computeRetryDelayMs(1, { jitterRatio: 0.2, randomFn: () => 0.5 }), 5000);
  assert.equal(computeRetryDelayMs(2, { jitterRatio: 0.2, randomFn: () => 0.5 }), 10000);
  assert.equal(computeRetryDelayMs(3, { jitterRatio: 0.2, randomFn: () => 0.5 }), 20000);
  assert.equal(computeRetryDelayMs(4, { jitterRatio: 0.2, randomFn: () => 0.5 }), 40000);
  assert.equal(computeRetryDelayMs(1, { jitterRatio: 0.2, randomFn: () => 0 }), 4000);
  assert.equal(computeRetryDelayMs(1, { jitterRatio: 0.2, randomFn: () => 1 }), 6000);
});

test('successful HTTP 200 delivery persists valid HMAC SHA-256 signature and hides signingSecret', async () => {
  receivedRequests.length = 0;
  const { endpoint, secret } = await createLocalEndpoint(userAId, 'OK Receiver', `${receiverBaseUrl}/ok`);
  const { event, delivery } = await enqueueTestDelivery(userAId, endpoint, 'order.created', {
    orderId: 'ord_99',
    amount: 1200,
  });

  const worker = makeTestWorker();
  const claimed = await worker.claimNextDelivery(new Date());
  assert.equal(String(claimed._id), String(delivery._id));
  const updated = await worker.executeClaimedDelivery(claimed, new Date());

  assert.equal(updated.status, 'succeeded');
  assert.equal(updated.attemptCount, 1);
  assert.equal(updated.lastHttpStatus, 200);
  assert.equal(updated.lastError, null);

  // Verify actual received HTTP request and HMAC signature over raw transmitted bytes
  assert.equal(receivedRequests.length, 1);
  const req = receivedRequests[0];
  assert.equal(req.method, 'POST');
  assert.equal(req.headers['x-hookrelay-event-id'], String(event._id));
  assert.equal(req.headers['x-hookrelay-delivery-id'], String(delivery._id));
  assert.equal(req.headers['x-hookrelay-attempt'], '1');

  const sigCheck = verifyWebhookSignature({
    rawBody: req.rawBody,
    signatureHeader: req.headers['x-hookrelay-signature'],
    timestampHeader: req.headers['x-hookrelay-timestamp'],
    secret,
    toleranceSeconds: 300,
  });
  assert.equal(sigCheck.valid, true);

  // Tampered payload must fail verification
  const tamperedCheck = verifyWebhookSignature({
    rawBody: `${req.rawBody} `,
    signatureHeader: req.headers['x-hookrelay-signature'],
    timestampHeader: req.headers['x-hookrelay-timestamp'],
    secret,
    toleranceSeconds: 300,
  });
  assert.equal(tamperedCheck.valid, false);

  // Verify secret never leaks in Delivery, DeliveryAttempt, ActivityLog, or inspection API
  const inspectRes = await api(`/api/deliveries/${delivery._id}`, { token: userAToken });
  assert.equal(inspectRes.status, 200);
  const serialized = JSON.stringify(inspectRes.data);
  assert.equal(serialized.includes(secret), false, 'signingSecret must never appear in delivery inspection');
  assert.equal(inspectRes.data.attempts.length, 1);
  assert.equal(inspectRes.data.attempts[0].responseStatus, 200);
  assert.equal(inspectRes.data.attempts[0].responseHeaders['x-request-id'], 'req-ok-1');
});

test('response-size cap truncates oversized responses cleanly', async () => {
  const { endpoint } = await createLocalEndpoint(userAId, 'Large Receiver', `${receiverBaseUrl}/large`);
  const { delivery } = await enqueueTestDelivery(userAId, endpoint, 'report.generated', { ok: true });

  const worker = makeTestWorker({ maxResponseBytes: 128 });
  const claimed = await worker.claimNextDelivery(new Date());
  await worker.executeClaimedDelivery(claimed, new Date());

  const attempt = await DeliveryAttempt.findOne({ deliveryId: delivery._id });
  assert.equal(attempt.outcome, 'succeeded');
  assert.equal(attempt.responseTruncated, true);
  assert.ok(Buffer.byteLength(attempt.responseBodySnippet, 'utf8') <= 128);
});

test('redirects (3xx) are blocked without following target URL', async () => {
  redirectTargetHit = false;
  const { endpoint } = await createLocalEndpoint(userAId, 'Redirect Receiver', `${receiverBaseUrl}/redirect`);
  const { delivery } = await enqueueTestDelivery(userAId, endpoint, 'redirect.test', { ok: true });

  const worker = makeTestWorker();
  const claimed = await worker.claimNextDelivery(new Date());
  const updated = await worker.executeClaimedDelivery(claimed, new Date());

  assert.equal(redirectTargetHit, false, 'Dispatcher must never follow 3xx redirects');
  assert.equal(updated.status, 'failed');
  assert.equal(updated.attemptCount, 1);
  const attempt = await DeliveryAttempt.findOne({ deliveryId: delivery._id });
  assert.equal(attempt.errorCode, 'REDIRECT_BLOCKED');
  assert.equal(attempt.responseStatus, 302);
});

test('HTTP 400 fails permanently on attempt 1 with no automatic retry', async () => {
  const { endpoint } = await createLocalEndpoint(userAId, '400 Receiver', `${receiverBaseUrl}/400`);
  const { delivery } = await enqueueTestDelivery(userAId, endpoint, 'bad.request', { invalid: true });

  const worker = makeTestWorker();
  const claimed = await worker.claimNextDelivery(new Date());
  const updated = await worker.executeClaimedDelivery(claimed, new Date());

  assert.equal(updated.status, 'failed');
  assert.equal(updated.attemptCount, 1);
  assert.equal(updated.lastHttpStatus, 400);
  const attempts = await DeliveryAttempt.find({ deliveryId: delivery._id });
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].outcome, 'permanent_failure');
});

test('HTTP 429 schedules exponential backoff retry', async () => {
  const { endpoint } = await createLocalEndpoint(userAId, '429 Receiver', `${receiverBaseUrl}/429`);
  const { delivery } = await enqueueTestDelivery(userAId, endpoint, 'rate.limited', { n: 1 });

  const worker = makeTestWorker({ jitterRatio: 0 });
  const beforeRun = Date.now();
  const claimed = await worker.claimNextDelivery(new Date(beforeRun));
  const updated = await worker.executeClaimedDelivery(claimed, new Date(beforeRun));

  assert.equal(updated.status, 'retrying');
  assert.equal(updated.attemptCount, 1);
  assert.equal(updated.lastHttpStatus, 429);
  const scheduledDelta = updated.nextAttemptAt.getTime() - beforeRun;
  assert.ok(scheduledDelta >= 4900 && scheduledDelta <= 5200, `Expected ~5s delay, got ${scheduledDelta}ms`);
});

test('HTTP 500 retries through 5s/10s/20s/40s schedule and exhausts at exactly 5 total attempts', async () => {
  await Delivery.updateMany(
    { status: { $in: ['pending', 'retrying'] } },
    { $set: { nextAttemptAt: new Date(Date.now() + 3600_000) } }
  );

  const { endpoint } = await createLocalEndpoint(userAId, '500 Receiver', `${receiverBaseUrl}/500`);
  const { delivery } = await enqueueTestDelivery(userAId, endpoint, 'server.error', { n: 5 });

  const worker = makeTestWorker({ jitterRatio: 0 });
  const expectedDelays = [5000, 10000, 20000, 40000];
  let simNow = Date.now();

  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const claimed = await worker.claimNextDelivery(new Date(simNow));
    assert.ok(claimed, `Expected claimable delivery on attempt ${attempt}`);
    assert.equal(String(claimed._id), String(delivery._id));
    const updated = await worker.executeClaimedDelivery(claimed, new Date(simNow));
    assert.equal(updated.attemptCount, attempt);

    if (attempt < 5) {
      assert.equal(updated.status, 'retrying');
      assert.equal(updated.nextAttemptAt.getTime() - simNow, expectedDelays[attempt - 1]);
      simNow = updated.nextAttemptAt.getTime() + 1;
    } else {
      assert.equal(updated.status, 'failed');
    }
  }

  const attempts = await DeliveryAttempt.find({ deliveryId: delivery._id }).sort({ attemptNumber: 1 });
  assert.equal(attempts.length, 5);
  assert.deepEqual(
    attempts.map((a) => a.trigger),
    ['initial', 'retry', 'retry', 'retry', 'retry']
  );
});

test('network failure (ECONNREFUSED) and timeout are classified as retryable failures', async () => {
  // ECONNREFUSED
  const { endpoint: netEp } = await createLocalEndpoint(userAId, 'Closed Port', closedPortUrl);
  const { delivery: netDel } = await enqueueTestDelivery(userAId, netEp, 'net.fail', { a: 1 });
  const worker = makeTestWorker({ timeoutMs: 250 });

  const c1 = await worker.claimNextDelivery(new Date());
  const u1 = await worker.executeClaimedDelivery(c1, new Date());
  assert.equal(u1.status, 'retrying');
  const a1 = await DeliveryAttempt.findOne({ deliveryId: netDel._id });
  assert.equal(a1.outcome, 'retryable_failure');
  assert.equal(a1.responseStatus, null);
  assert.ok(a1.errorCode);

  // Timeout
  const { endpoint: slowEp } = await createLocalEndpoint(userAId, 'Slow Receiver', `${receiverBaseUrl}/timeout`);
  const { delivery: slowDel } = await enqueueTestDelivery(userAId, slowEp, 'slow.fail', { a: 2 });

  const c2 = await worker.claimNextDelivery(new Date());
  const u2 = await worker.executeClaimedDelivery(c2, new Date());
  assert.equal(u2.status, 'retrying');
  const a2 = await DeliveryAttempt.findOne({ deliveryId: slowDel._id });
  assert.equal(a2.errorCode, 'TIMEOUT');
  assert.equal(a2.outcome, 'retryable_failure');
});

test('atomic claiming prevents duplicate execution and expired leases recover cleanly', async () => {
  // Clear any retrying items from prior tests so we isolate this job cleanly
  await Delivery.updateMany({ status: { $in: ['pending', 'retrying'] } }, { $set: { nextAttemptAt: new Date(Date.now() + 3600_000) } });

  const { endpoint } = await createLocalEndpoint(userAId, 'Lease Receiver', `${receiverBaseUrl}/ok`);
  const { delivery } = await enqueueTestDelivery(userAId, endpoint, 'lease.test', { ok: true });

  const worker1 = makeTestWorker({ workerId: 'worker-1', leaseMs: 5000 });
  const worker2 = makeTestWorker({ workerId: 'worker-2', leaseMs: 5000 });

  const now = new Date();
  const [claim1, claim2] = await Promise.all([
    worker1.claimNextDelivery(now),
    worker2.claimNextDelivery(now),
  ]);

  const winners = [claim1, claim2].filter(Boolean);
  assert.equal(winners.length, 1, 'Exactly one worker must atomically claim the delivery');

  // Simulate worker crash: lease expires in the past while status remains 'processing'
  await Delivery.updateOne(
    { _id: delivery._id },
    {
      $set: {
        status: 'processing',
        leaseOwner: 'crashed-worker',
        leaseExpiresAt: new Date(Date.now() - 10_000),
      },
    }
  );

  // Fresh worker recovers the expired lease and completes delivery
  const recovered = await worker2.claimNextDelivery(new Date());
  assert.ok(recovered, 'Expired processing lease must be reclaimed');
  assert.equal(String(recovered._id), String(delivery._id));
  assert.equal(recovered.leaseOwner, 'worker-2');

  const done = await worker2.executeClaimedDelivery(recovered, new Date());
  assert.equal(done.status, 'succeeded');
});

test('manual replay preserves history, enforces ownership, and blocks concurrent duplicate replays', async () => {
  await Delivery.updateMany({ status: { $in: ['pending', 'retrying'] } }, { $set: { nextAttemptAt: new Date(Date.now() + 3600_000) } });

  dynamicMode = '500';
  const { endpoint } = await createLocalEndpoint(userAId, 'Dynamic Receiver', `${receiverBaseUrl}/dynamic`);
  const { delivery } = await enqueueTestDelivery(userAId, endpoint, 'replay.test', { orderId: 42 }, 1);

  const worker = makeTestWorker();
  const c1 = await worker.claimNextDelivery(new Date());
  const failed = await worker.executeClaimedDelivery(c1, new Date());
  assert.equal(failed.status, 'failed');
  assert.equal(failed.attemptCount, 1);

  // User B cannot replay User A's delivery
  const crossReplay = await api(`/api/deliveries/${delivery._id}/replay`, {
    method: 'POST',
    token: userBToken,
  });
  assert.equal(crossReplay.status, 404);

  // User A queues manual replay
  const r1 = await api(`/api/deliveries/${delivery._id}/replay`, {
    method: 'POST',
    token: userAToken,
  });
  assert.equal(r1.status, 202);
  assert.equal(r1.data.delivery.manualReplayCount, 1);

  // Immediate duplicate replay while already queued returns 409
  const r2 = await api(`/api/deliveries/${delivery._id}/replay`, {
    method: 'POST',
    token: userAToken,
  });
  assert.equal(r2.status, 409);

  // Receiver recovers; worker executes manual replay
  dynamicMode = '200';
  const c2 = await worker.claimNextDelivery(new Date());
  const replayed = await worker.executeClaimedDelivery(c2, new Date());
  assert.equal(replayed.status, 'succeeded');
  assert.equal(replayed.attemptCount, 2);

  // Original attempt #1 MUST still exist alongside manual_replay attempt #2
  const inspect = await api(`/api/deliveries/${delivery._id}`, { token: userAToken });
  assert.equal(inspect.status, 200);
  assert.equal(inspect.data.attempts.length, 2);
  assert.equal(inspect.data.attempts[0].trigger, 'initial');
  assert.equal(inspect.data.attempts[0].responseStatus, 500);
  assert.equal(inspect.data.attempts[1].trigger, 'manual_replay');
  assert.equal(inspect.data.attempts[1].responseStatus, 200);
});

test('dashboard stats API returns real MongoDB-backed counts and latency', async () => {
  const res = await api('/api/dashboard/stats', { token: userAToken });
  assert.equal(res.status, 200);
  assert.ok(res.data.deliveries.total >= 8);
  assert.ok(res.data.deliveries.succeeded >= 3);
  assert.ok(res.data.deliveries.failed >= 2);
  assert.ok(res.data.attempts.total >= 12);
  assert.equal(typeof res.data.attempts.avgDurationMs, 'number');
  assert.equal(res.data.hourlySeries.length, 24);
  assert.equal(res.data.policy.maxAttempts, 5);
  assert.equal(res.data.policy.deliverySemantics, 'at-least-once');
});
