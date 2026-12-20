/**
 * Automated Phase 2 integration tests for HookRelay.
 * Runs against an isolated real MongoDB 7.x instance (mongodb-memory-server)
 * and the real Express server from server.ts.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../server.ts';
import { User, Endpoint, Event, Delivery, DeliveryAttempt, ActivityLog } from '../server/models/index.js';

let mongod;
let server;
let baseUrl;

let userAToken;
let userBToken;
let userAId;
let userBId;
let endpointAId;
let endpointASecret;
let eventAId;

async function api(path, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

before(async () => {
  mongod = await MongoMemoryServer.create({
    binary: { version: '7.0.14' },
    instance: { storageEngine: 'wiredTiger' },
  });
  await mongoose.connect(mongod.getUri('hookrelay_test_phase2'));

  // Ensure indexes (including partial unique idempotency index) are synced
  await Promise.all([
    User.syncIndexes(),
    Endpoint.syncIndexes(),
    Event.syncIndexes(),
    Delivery.syncIndexes(),
    DeliveryAttempt.syncIndexes(),
    ActivityLog.syncIndexes(),
  ]);

  const app = createApp();
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await mongoose.disconnect();
  if (mongod) {
    await mongod.stop();
  }
});

test('health endpoint reports connected MongoDB 7.x', async () => {
  const res = await api('/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.data.database.connected, true);
  assert.equal(res.data.database.engine, 'mongodb');
});

test('auth: registers User A and hashes password with bcrypt', async () => {
  const res = await api('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Alice Engineer',
      email: 'Alice@Example.com',
      password: 'Password123',
    },
  });

  assert.equal(res.status, 201);
  assert.equal(typeof res.data.token, 'string');
  assert.equal(res.data.user.email, 'alice@example.com');
  assert.equal(res.data.user.passwordHash, undefined);
  userAToken = res.data.token;
  userAId = res.data.user.id;

  const stored = await User.findById(userAId).select('+passwordHash');
  assert.ok(stored.passwordHash.startsWith('$2'));
  assert.notEqual(stored.passwordHash, 'Password123');
});

test('auth: rejects duplicate email and weak passwords', async () => {
  const dup = await api('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Alice Clone',
      email: 'alice@example.com',
      password: 'Password123',
    },
  });
  assert.equal(dup.status, 409);
  assert.equal(dup.data.error.code, 'EMAIL_EXISTS');

  const weak = await api('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Weak Pass',
      email: 'weak@example.com',
      password: 'short',
    },
  });
  assert.equal(weak.status, 400);
  assert.equal(weak.data.error.code, 'VALIDATION_ERROR');
});

test('auth: login rejects wrong password and succeeds with valid credentials', async () => {
  const bad = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'alice@example.com', password: 'WrongPassword1' },
  });
  assert.equal(bad.status, 401);

  const ok = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'alice@example.com', password: 'Password123' },
  });
  assert.equal(ok.status, 200);
  assert.equal(typeof ok.data.token, 'string');
  assert.equal(ok.data.user.passwordHash, undefined);
  userAToken = ok.data.token;
});

test('auth: enforces Bearer JWT protection on /api/auth/me and resource routes', async () => {
  const missing = await api('/api/auth/me');
  assert.equal(missing.status, 401);

  const forged = await api('/api/endpoints', { token: 'invalid.jwt.token' });
  assert.equal(forged.status, 401);

  const me = await api('/api/auth/me', { token: userAToken });
  assert.equal(me.status, 200);
  assert.equal(me.data.user.id, userAId);
});

test('auth: registers User B for isolation tests', async () => {
  const res = await api('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Bob Developer',
      email: 'bob@example.com',
      password: 'BobPassword99',
    },
  });
  assert.equal(res.status, 201);
  userBToken = res.data.token;
  userBId = res.data.user.id;
  assert.notEqual(userAId, userBId);
});

test('endpoints: rejects unsafe schemes, embedded credentials, and SSRF targets', async () => {
  const badUrls = [
    'javascript:alert(1)',
    'ftp://hooks.example.com/hook',
    'http://user:pass@hooks.example.com/hook',
    'http://127.0.0.1:8080/hook',
    'http://localhost:3000/internal',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.5/private',
  ];

  for (const url of badUrls) {
    const res = await api('/api/endpoints', {
      method: 'POST',
      token: userAToken,
      body: { name: 'Bad Target', url },
    });
    assert.equal(res.status, 400, `Expected 400 for URL: ${url}`);
  }
});

test('endpoints: creates endpoint with CSPRNG signing secret returned only once', async () => {
  const createRes = await api('/api/endpoints', {
    method: 'POST',
    token: userAToken,
    body: {
      name: 'Billing Receiver',
      url: 'https://hooks.example.com/billing',
      description: 'Primary billing events',
      eventTypes: ['invoice.paid', 'subscription.created'],
    },
  });

  assert.equal(createRes.status, 201);
  assert.match(createRes.data.endpoint.signingSecret, /^whsec_[a-f0-9]{64}$/);
  assert.ok(createRes.data.endpoint.signingSecretPreview.includes('••••••'));
  endpointAId = createRes.data.endpoint.id;
  endpointASecret = createRes.data.endpoint.signingSecret;

  const getRes = await api(`/api/endpoints/${endpointAId}`, { token: userAToken });
  assert.equal(getRes.status, 200);
  assert.equal(getRes.data.endpoint.signingSecret, undefined);
  assert.ok(getRes.data.endpoint.signingSecretPreview);

  const listRes = await api('/api/endpoints', { token: userAToken });
  assert.equal(listRes.status, 200);
  assert.equal(listRes.data.endpoints.length, 1);
  assert.equal(listRes.data.endpoints[0].signingSecret, undefined);
});

test('endpoints: enforces strict cross-user ownership isolation', async () => {
  const listB = await api('/api/endpoints', { token: userBToken });
  assert.equal(listB.status, 200);
  assert.equal(listB.data.endpoints.length, 0);

  const getB = await api(`/api/endpoints/${endpointAId}`, { token: userBToken });
  assert.equal(getB.status, 404);

  const patchB = await api(`/api/endpoints/${endpointAId}`, {
    method: 'PATCH',
    token: userBToken,
    body: { name: 'Hijacked' },
  });
  assert.equal(patchB.status, 404);

  const toggleB = await api(`/api/endpoints/${endpointAId}/toggle`, {
    method: 'PATCH',
    token: userBToken,
    body: { enabled: false },
  });
  assert.equal(toggleB.status, 404);

  const rotateB = await api(`/api/endpoints/${endpointAId}/rotate-secret`, {
    method: 'POST',
    token: userBToken,
  });
  assert.equal(rotateB.status, 404);

  const deleteB = await api(`/api/endpoints/${endpointAId}`, {
    method: 'DELETE',
    token: userBToken,
  });
  assert.equal(deleteB.status, 404);
});

test('endpoints: supports edit, disable, enable, and secret rotation by owner', async () => {
  const editRes = await api(`/api/endpoints/${endpointAId}`, {
    method: 'PATCH',
    token: userAToken,
    body: { description: 'Updated billing description' },
  });
  assert.equal(editRes.status, 200);
  assert.equal(editRes.data.endpoint.description, 'Updated billing description');

  const disableRes = await api(`/api/endpoints/${endpointAId}/toggle`, {
    method: 'PATCH',
    token: userAToken,
    body: { enabled: false },
  });
  assert.equal(disableRes.status, 200);
  assert.equal(disableRes.data.endpoint.enabled, false);

  const enableRes = await api(`/api/endpoints/${endpointAId}/toggle`, {
    method: 'PATCH',
    token: userAToken,
    body: { enabled: true },
  });
  assert.equal(enableRes.status, 200);
  assert.equal(enableRes.data.endpoint.enabled, true);

  const rotateRes = await api(`/api/endpoints/${endpointAId}/rotate-secret`, {
    method: 'POST',
    token: userAToken,
  });
  assert.equal(rotateRes.status, 200);
  assert.match(rotateRes.data.endpoint.signingSecret, /^whsec_[a-f0-9]{64}$/);
  assert.notEqual(rotateRes.data.endpoint.signingSecret, endpointASecret);
});

test('events: validates JSON payload object and blocks unsafe Mongo operator keys', async () => {
  const arrPayload = await api('/api/events', {
    method: 'POST',
    token: userAToken,
    body: { type: 'invoice.paid', payload: [1, 2, 3] },
  });
  assert.equal(arrPayload.status, 400);

  const operatorPayload = await api('/api/events', {
    method: 'POST',
    token: userAToken,
    body: { type: 'invoice.paid', payload: { $gt: 1 } },
  });
  assert.equal(operatorPayload.status, 400);

  const badType = await api('/api/events', {
    method: 'POST',
    token: userAToken,
    body: { type: 'bad type!', payload: { ok: true } },
  });
  assert.equal(badType.status, 400);
});

test('events: creates event, enqueues matching enabled endpoints only, enforces idempotency and isolation', async () => {
  // Add a disabled endpoint and a non-matching endpoint
  await api('/api/endpoints', {
    method: 'POST',
    token: userAToken,
    body: {
      name: 'Disabled Wildcard',
      url: 'https://hooks.example.com/disabled',
      enabled: false,
      eventTypes: ['*'],
    },
  });

  await api('/api/endpoints', {
    method: 'POST',
    token: userAToken,
    body: {
      name: 'Order Only',
      url: 'https://hooks.example.com/orders',
      enabled: true,
      eventTypes: ['order.created'],
    },
  });

  const createRes = await api('/api/events', {
    method: 'POST',
    token: userAToken,
    body: {
      type: 'invoice.paid',
      idempotencyKey: 'evt-key-001',
      payload: { invoiceId: 'inv_123', amount: 4900, currency: 'usd' },
    },
  });

  assert.equal(createRes.status, 201);
  assert.equal(createRes.data.deliveriesQueued, 1);
  assert.equal(createRes.data.deliveries[0].status, 'pending');
  assert.equal(createRes.data.deliveries[0].endpointId, endpointAId);
  eventAId = createRes.data.event.id;

  // Duplicate idempotency key for same user returns 409
  const dupRes = await api('/api/events', {
    method: 'POST',
    token: userAToken,
    body: {
      type: 'invoice.paid',
      idempotencyKey: 'evt-key-001',
      payload: { invoiceId: 'inv_123' },
    },
  });
  assert.equal(dupRes.status, 409);

  // User B cannot access User A's event
  const getEventB = await api(`/api/events/${eventAId}`, { token: userBToken });
  assert.equal(getEventB.status, 404);

  // User B cannot target User A's endpoint when creating an event
  const targetCrossUser = await api('/api/events', {
    method: 'POST',
    token: userBToken,
    body: {
      type: 'invoice.paid',
      endpointIds: [endpointAId],
      payload: { test: true },
    },
  });
  assert.equal(targetCrossUser.status, 404);
});

test('pagination and activity logs return bounded per-user records', async () => {
  const epPage1 = await api('/api/endpoints?page=1&limit=2', { token: userAToken });
  assert.equal(epPage1.status, 200);
  assert.equal(epPage1.data.endpoints.length, 2);
  assert.equal(epPage1.data.pagination.total, 3);
  assert.equal(epPage1.data.pagination.totalPages, 2);
  assert.equal(epPage1.data.pagination.hasNextPage, true);
  assert.equal(epPage1.data.pagination.hasPrevPage, false);

  const epPage2 = await api('/api/endpoints?page=2&limit=2', { token: userAToken });
  assert.equal(epPage2.status, 200);
  assert.equal(epPage2.data.endpoints.length, 1);
  assert.equal(epPage2.data.pagination.hasNextPage, false);
  assert.equal(epPage2.data.pagination.hasPrevPage, true);

  const logsA = await api('/api/activity?limit=10', { token: userAToken });
  assert.equal(logsA.status, 200);
  assert.ok(logsA.data.logs.length >= 6);
  const actions = logsA.data.logs.map((l) => l.action);
  assert.ok(actions.includes('auth.registered'));
  assert.ok(actions.includes('endpoint.created'));
  assert.ok(actions.includes('endpoint.secret_rotated'));
  assert.ok(actions.includes('event.created'));

  const logsB = await api('/api/activity', { token: userBToken });
  assert.equal(logsB.status, 200);
  assert.ok(logsB.data.logs.every((l) => l.userId === userBId));
});

test('endpoints: owner can delete endpoint and logout succeeds', async () => {
  const delRes = await api(`/api/endpoints/${endpointAId}`, {
    method: 'DELETE',
    token: userAToken,
  });
  assert.equal(delRes.status, 200);
  assert.equal(delRes.data.deleted, true);

  const afterDel = await api(`/api/endpoints/${endpointAId}`, { token: userAToken });
  assert.equal(afterDel.status, 404);

  const logoutRes = await api('/api/auth/logout', { method: 'POST', token: userAToken });
  assert.equal(logoutRes.status, 200);
});

test('rejects invalid ObjectId route params cleanly with 400', async () => {
  const res = await api('/api/endpoints/not-a-valid-id', { token: userAToken });
  assert.equal(res.status, 400);
  assert.equal(res.data.error.code, 'VALIDATION_ERROR');
});
