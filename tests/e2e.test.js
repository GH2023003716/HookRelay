/**
 * End-to-End Phase 5 workflow test for HookRelay.
 * Exercises the complete 12-step user lifecycle against a genuine MongoDB 7.x
 * database, the real Express API, a running DeliveryWorker background polling loop,
 * and a controlled local HTTP receiver.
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
import { DeliveryWorker } from '../server/services/deliveryWorker.js';
import { resolveAndValidateDestination } from '../server/services/ssrfGuard.js';
import { isPrivateOrReservedIp, validateWebhookUrl } from '../server/utils/urlValidator.js';

let mongod;
let apiServer;
let apiBaseUrl;
let receiverServer;
let receiverBaseUrl;
let worker;

let mode500 = '500';
const hits = [];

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

async function waitFor(fn, { timeoutMs = 4000, intervalMs = 50 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = await fn();
    if (val) return val;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error('Timed out waiting for condition');
}

before(async () => {
  mongod = await MongoMemoryServer.create({
    binary: { version: '7.0.14' },
    instance: { storageEngine: 'wiredTiger' },
  });
  await mongoose.connect(mongod.getUri('hookrelay_test_e2e'));
  await Promise.all([
    User.syncIndexes(),
    Endpoint.syncIndexes(),
    Event.syncIndexes(),
    Delivery.syncIndexes(),
    DeliveryAttempt.syncIndexes(),
    ActivityLog.syncIndexes(),
  ]);

  receiverServer = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      hits.push({ url: req.url, headers: req.headers, rawBody });

      if (req.url === '/ok') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      if (req.url === '/400') {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'invalid_event' }));
        return;
      }
      if (req.url === '/flaky') {
        if (mode500 === '200') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ recovered: true }));
        } else {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'temporary_outage' }));
        }
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });
  await new Promise((resolve) => receiverServer.listen(0, '127.0.0.1', resolve));
  receiverBaseUrl = `http://127.0.0.1:${receiverServer.address().port}`;

  const app = createApp();
  apiServer = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => apiServer.once('listening', resolve));
  apiBaseUrl = `http://127.0.0.1:${apiServer.address().port}`;

  // Start a real polling background worker (fast poll for test responsiveness)
  worker = new DeliveryWorker({
    pollIntervalMs: 80,
    leaseMs: 5000,
    timeoutMs: 1000,
    allowLocalTargets: true,
    jitterRatio: 0,
  });
  worker.start();
});

after(async () => {
  if (worker) await worker.stop();
  if (apiServer) await new Promise((resolve) => apiServer.close(resolve));
  if (receiverServer) await new Promise((resolve) => receiverServer.close(resolve));
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

test('E2E: full 12-step HookRelay user lifecycle with live background worker', async () => {
  // 1. Register User A
  const regA = await api('/api/auth/register', {
    method: 'POST',
    body: { name: 'Elena SRE', email: 'elena@hookrelay.test', password: 'SecurePassword9' },
  });
  assert.equal(regA.status, 201);
  const userAId = regA.data.user.id;

  // 2. Log in User A
  const loginA = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'elena@hookrelay.test', password: 'SecurePassword9' },
  });
  assert.equal(loginA.status, 200);
  const tokenA = loginA.data.token;

  // Register User B for isolation verification
  const regB = await api('/api/auth/register', {
    method: 'POST',
    body: { name: 'Devon Other', email: 'devon@hookrelay.test', password: 'OtherPassword9' },
  });
  const tokenB = regB.data.token;

  // 3. Create endpoints (using Mongoose helper for local receiver URL because SSRF API blocks localhost by default)
  const okSecret = generateSigningSecret();
  const okEndpoint = await Endpoint.create({
    userId: userAId,
    name: 'Orders OK',
    url: `${receiverBaseUrl}/ok`,
    enabled: true,
    eventTypes: ['order.paid'],
    signingSecret: okSecret,
    signingSecretPreview: maskSigningSecret(okSecret),
  });

  const flakySecret = generateSigningSecret();
  const flakyEndpoint = await Endpoint.create({
    userId: userAId,
    name: 'Flaky Billing',
    url: `${receiverBaseUrl}/flaky`,
    enabled: true,
    eventTypes: ['billing.failed'],
    signingSecret: flakySecret,
    signingSecretPreview: maskSigningSecret(flakySecret),
  });

  const badSecret = generateSigningSecret();
  const badEndpoint = await Endpoint.create({
    userId: userAId,
    name: 'Strict Receiver',
    url: `${receiverBaseUrl}/400`,
    enabled: true,
    eventTypes: ['schema.bad'],
    signingSecret: badSecret,
    signingSecretPreview: maskSigningSecret(badSecret),
  });

  // 4 & 5 & 6. Create JSON event -> live worker delivers HTTP 200 -> verify signature
  const okEvt = await api('/api/events', {
    method: 'POST',
    token: tokenA,
    body: { type: 'order.paid', payload: { orderId: 'ord_e2e_1', total: 2500 } },
  });
  assert.equal(okEvt.status, 201);
  assert.equal(okEvt.data.deliveriesQueued, 1);
  const okDeliveryId = okEvt.data.deliveries[0].id;

  const okDelivery = await waitFor(async () => {
    const res = await api(`/api/deliveries/${okDeliveryId}`, { token: tokenA });
    return res.data?.delivery?.status === 'succeeded' ? res.data : null;
  });
  assert.equal(okDelivery.delivery.lastHttpStatus, 200);
  assert.equal(okDelivery.attempts.length, 1);

  const okHit = hits.find((h) => h.url === '/ok');
  assert.ok(okHit);
  assert.equal(
    verifyWebhookSignature({
      rawBody: okHit.rawBody,
      signatureHeader: okHit.headers['x-hookrelay-signature'],
      timestampHeader: okHit.headers['x-hookrelay-timestamp'],
      secret: okSecret,
    }).valid,
    true
  );

  // 7. Simulate HTTP 500 -> verify automatic retry scheduled
  const flakyEvt = await api('/api/events', {
    method: 'POST',
    token: tokenA,
    body: { type: 'billing.failed', payload: { invoiceId: 'inv_e2e_500' } },
  });
  const flakyDeliveryId = flakyEvt.data.deliveries[0].id;
  const flakyRetrying = await waitFor(async () => {
    const res = await api(`/api/deliveries/${flakyDeliveryId}`, { token: tokenA });
    return res.data?.delivery?.status === 'retrying' ? res.data : null;
  });
  assert.equal(flakyRetrying.delivery.lastHttpStatus, 500);
  assert.equal(flakyRetrying.delivery.attemptCount, 1);
  assert.ok(new Date(flakyRetrying.delivery.nextAttemptAt).getTime() > Date.now());

  // 8. Simulate HTTP 400 -> verify permanent failure with NO automatic retry
  const badEvt = await api('/api/events', {
    method: 'POST',
    token: tokenA,
    body: { type: 'schema.bad', payload: { bad: true } },
  });
  const badDeliveryId = badEvt.data.deliveries[0].id;
  const badFailed = await waitFor(async () => {
    const res = await api(`/api/deliveries/${badDeliveryId}`, { token: tokenA });
    return res.data?.delivery?.status === 'failed' ? res.data : null;
  });
  assert.equal(badFailed.delivery.lastHttpStatus, 400);
  assert.equal(badFailed.delivery.attemptCount, 1);
  assert.equal(badFailed.attempts[0].outcome, 'permanent_failure');

  // 9 & 10. Force flaky receiver to recover -> replay failed/retrying delivery -> verify history preserved
  mode500 = '200';
  const replayRes = await api(`/api/deliveries/${flakyDeliveryId}/replay`, {
    method: 'POST',
    token: tokenA,
  });
  assert.equal(replayRes.status, 202);

  const flakyRecovered = await waitFor(async () => {
    const res = await api(`/api/deliveries/${flakyDeliveryId}`, { token: tokenA });
    return res.data?.delivery?.status === 'succeeded' ? res.data : null;
  });
  assert.equal(flakyRecovered.attempts.length, 2);
  assert.equal(flakyRecovered.attempts[0].responseStatus, 500);
  assert.equal(flakyRecovered.attempts[0].trigger, 'initial');
  assert.equal(flakyRecovered.attempts[1].responseStatus, 200);
  assert.equal(flakyRecovered.attempts[1].trigger, 'manual_replay');

  // 11. Verify real MongoDB-backed dashboard stats
  const statsA = await api('/api/dashboard/stats', { token: tokenA });
  assert.equal(statsA.status, 200);
  assert.equal(statsA.data.endpoints.total, 3);
  assert.equal(statsA.data.endpoints.enabled, 3);
  assert.equal(statsA.data.events.total, 3);
  assert.equal(statsA.data.deliveries.succeeded, 2);
  assert.equal(statsA.data.deliveries.failed, 1);
  assert.equal(statsA.data.deliveries.successRate, 66.7);
  assert.equal(statsA.data.attempts.total, 4);

  // 12. Verify strict user data isolation (User B sees zeros and 404s)
  const statsB = await api('/api/dashboard/stats', { token: tokenB });
  assert.equal(statsB.data.endpoints.total, 0);
  assert.equal(statsB.data.events.total, 0);
  assert.equal(statsB.data.deliveries.total, 0);

  assert.equal((await api(`/api/endpoints/${okEndpoint._id}`, { token: tokenB })).status, 404);
  assert.equal((await api(`/api/deliveries/${badDeliveryId}`, { token: tokenB })).status, 404);
  assert.equal((await api(`/api/deliveries/${badDeliveryId}/replay`, { method: 'POST', token: tokenB })).status, 404);
});

test('SSRF guard blocks alternate loopback encodings (decimal, short IPv4, 0.0.0.0, ULA, link-local, translated IPv6)', async () => {
  const variants = [
    'http://2130706433/hook',
    'http://127.1/hook',
    'http://0.0.0.0/hook',
    'http://[fc00::1]/hook',
    'http://[fe80::1]/hook',
    'http://metadata.google.internal/computeMetadata/v1/',
    // IPv4-compatible
    'http://[::127.0.0.1]/hook',
    'http://[::7f00:1]/hook',
    // IPv4-mapped
    'http://[::ffff:169.254.169.254]/latest/meta-data/',
    'http://[::ffff:127.0.0.1]/hook',
    'http://[::ffff:7f00:1]/hook',
    // IPv4-translatable
    'http://[::ffff:0:7f00:1]/hook',
    'http://[::ffff:0:a00:1]/hook',
    // NAT64 well-known prefix
    'http://[64:ff9b::127.0.0.1]/hook',
    'http://[64:ff9b::7f00:1]/hook',
    'http://[64:ff9b::a00:1]/hook',
    // NAT64 local-use prefix
    'http://[64:ff9b:1:7f00:0:100::]/hook',
    'http://[64:ff9b:1:a00:0:100::]/hook',
    // 6to4
    'http://[2002:7f00:1::]/hook',
    'http://[2002:c0a8:0101::]/hook',
    // Teredo
    'http://[2001:0000:7f00:0001:0000:0000:0000:0001]/hook',
  ];

  for (const url of variants) {
    await assert.rejects(
      () => resolveAndValidateDestination(url, { allowLocalTargets: false }),
      { code: 'SSRF_BLOCKED' },
      `Expected SSRF block for ${url}`
    );
  }

  const privateTranslatedAddresses = [
    // IPv4-compatible
    '::127.0.0.1',
    '::7f00:1',
    // IPv4-mapped
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    // IPv4-translatable
    '::ffff:0:127.0.0.1',
    '::ffff:0:a00:1',
    // NAT64 well-known prefix
    '64:ff9b::127.0.0.1',
    '64:ff9b::a00:1',
    // NAT64 local-use prefix
    '64:ff9b:1:7f00:0:100::',
    '64:ff9b:1:a00:0:100::',
  ];
  for (const ip of privateTranslatedAddresses) {
    assert.equal(isPrivateOrReservedIp(ip), true, `Expected private IPv6 translation ${ip} to be blocked`);
  }

  const publicIPv4Translations = [
    // IPv4-mapped
    '::ffff:0808:0808',
    // IPv4-compatible
    '::0808:0808',
    // IPv4-translatable
    '::ffff:0:0808:0808',
    // NAT64 well-known
    '64:ff9b::0808:0808',
    // NAT64 local-use
    '64:ff9b:1:808:8:800::',
    // 6to4
    '2002:0808:0808::',
  ];
  for (const ip of publicIPv4Translations) {
    assert.equal(isPrivateOrReservedIp(ip), false, `Expected public IPv6 ${ip} to remain allowed`);
  }

  assert.equal(validateWebhookUrl('https://[2606:4700:4700::1111]/hook', {
    allowLocalTargets: false,
  }).valid, true);
});
