/**
 * Automated unit tests for HookRelay frontend utilities and API client helpers.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  formatDuration,
  formatBytes,
  truncateId,
  safeUrlHost,
  formatRelativeTime,
} from '../src/utils/format.js';
import {
  setAuthToken,
  getAuthToken,
  getApiErrorMessage,
} from '../src/api/client.js';

test('format utilities produce crisp tabular-friendly strings', () => {
  assert.equal(formatDuration(null), '—');
  assert.equal(formatDuration(142.4), '142 ms');
  assert.equal(formatDuration(1250), '1.25 s');

  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(2 * 1024 * 1024), '2.00 MB');

  assert.equal(truncateId('507f1f77bcf86cd799439011', 10), '507f1f77bc…');
  assert.equal(truncateId('short', 10), 'short');

  assert.equal(safeUrlHost('https://api.example.com/webhooks/hook'), 'api.example.com/webhooks/hook');
  assert.equal(safeUrlHost('https://api.example.com/'), 'api.example.com');
  assert.equal(safeUrlHost('not-a-url'), 'not-a-url');

  assert.equal(formatRelativeTime(new Date().toISOString()), 'just now');
  assert.equal(formatRelativeTime(new Date(Date.now() - 30_000).toISOString()), '30s ago');
  assert.equal(formatRelativeTime(new Date(Date.now() + 120_000).toISOString()), 'in 2m');
});

test('API client manages JWT token in memory and normalizes backend errors', () => {
  setAuthToken('test.jwt.token');
  assert.equal(getAuthToken(), 'test.jwt.token');
  setAuthToken(null);
  assert.equal(getAuthToken(), null);

  assert.equal(
    getApiErrorMessage({
      response: { data: { error: { details: { body: { url: ['Private IP blocked'] } } } } },
    }),
    'Private IP blocked'
  );
  assert.equal(
    getApiErrorMessage({
      response: { data: { error: { message: 'Endpoint not found.' } } },
    }),
    'Endpoint not found.'
  );
  assert.equal(
    getApiErrorMessage({ message: 'Network Error' }),
    'Unable to reach the HookRelay server.'
  );
});

test('frontend source tree avoids unsafe browser storage, raw HTML injection, and alert dialogs', () => {
  const srcDir = path.resolve(process.cwd(), 'src');
  const files = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(js|jsx|ts|tsx)$/.test(entry.name)) files.push(full);
    }
  }
  walk(srcDir);

  const forbidden = [
    /localStorage\s*\./,
    /sessionStorage\s*\./,
    /dangerouslySetInnerHTML/,
    /\.innerHTML\s*=/,
    /window\.alert\(/,
    /window\.confirm\(/,
    /window\.open\(/,
  ];

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    for (const pattern of forbidden) {
      assert.equal(
        pattern.test(content),
        false,
        `Forbidden pattern ${pattern} found in ${path.relative(process.cwd(), file)}`
      );
    }
  }
});

test('App router declares all 12 required HookRelay routes', () => {
  const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  const expectedRoutes = [
    '/login',
    '/register',
    'path="/"',
    '/endpoints',
    '/endpoints/new',
    '/endpoints/:id',
    '/endpoints/:id/edit',
    '/events',
    '/events/new',
    '/deliveries',
    '/deliveries/:id',
    '/settings',
    'path="*"',
  ];
  for (const route of expectedRoutes) {
    assert.ok(appSource.includes(route), `Missing route ${route} in src/App.tsx`);
  }
});
