/**
 * Automated unit tests for HookRelay frontend utilities and API client helpers.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.ts';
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

test('production frontend assets bypass API CORS while API CORS remains enforced', async (t) => {
  const distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hookrelay-production-dist-'));
  const assetsDir = path.join(distDir, 'assets');
  fs.mkdirSync(assetsDir);
  fs.writeFileSync(path.join(distDir, 'index.html'), '<!doctype html><div id="root"></div>');
  fs.writeFileSync(path.join(assetsDir, 'app.css'), 'body { color: black; }');
  fs.writeFileSync(path.join(assetsDir, 'app.js'), 'console.log("app");');

  const server = createApp({ isProduction: true, distDir }).listen(0, '127.0.0.1');
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(distDir, { recursive: true, force: true });
  });
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const headers = { Origin: 'https://unlisted-render-origin.example' };

  const [css, js, spa, missingAsset, api] = await Promise.all([
    fetch(`${baseUrl}/assets/app.css`, { headers }),
    fetch(`${baseUrl}/assets/app.js`, { headers }),
    fetch(`${baseUrl}/deliveries`, { headers }),
    fetch(`${baseUrl}/assets/old-build.js`, { headers }),
    fetch(`${baseUrl}/api/auth/me`, { headers }),
  ]);

  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type'), /^text\/css\b/);
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type'), /^(text|application)\/javascript\b/);
  assert.equal(spa.status, 200);
  assert.equal(spa.headers.get('cache-control'), 'no-cache');
  assert.equal(missingAsset.status, 404);
  assert.match(missingAsset.headers.get('content-type'), /^text\/plain\b/);
  assert.equal(api.status, 403);
  assert.match(api.headers.get('content-type'), /^application\/json\b/);
});

test('production API CORS allows the configured Render origin and rejects untrusted origins', (t) => {
  const distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hookrelay-cors-dist-'));
  fs.writeFileSync(path.join(distDir, 'index.html'), '<!doctype html><div id="root"></div>');
  t.after(() => fs.rmSync(distDir, { recursive: true, force: true }));

  const productionOrigin = 'https://hookrelay-uw5y.onrender.com';
  const script = `
    import assert from 'node:assert/strict';
    import { createApp } from './server.ts';

    const app = createApp({ isProduction: true, distDir: process.env.TEST_DIST_DIR });
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    try {
      const baseUrl = 'http://127.0.0.1:' + server.address().port;
      const allowed = await fetch(baseUrl + '/api/auth/me', {
        headers: { Origin: process.env.TEST_ALLOWED_ORIGIN },
      });
      assert.equal(allowed.status, 401);
      assert.equal(allowed.headers.get('access-control-allow-origin'), process.env.TEST_ALLOWED_ORIGIN);

      const denied = await fetch(baseUrl + '/api/auth/me', {
        headers: { Origin: 'https://untrusted.example' },
      });
      assert.equal(denied.status, 403);
      assert.equal(denied.headers.get('access-control-allow-origin'), null);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  `;
  const result = spawnSync(
    process.execPath,
    ['--import', 'tsx', '--input-type=module', '-e', script],
    {
      cwd: process.cwd(),
      encoding: 'utf8',
      env: {
        ...process.env,
        NODE_ENV: 'production',
        APP_URL: 'http://localhost:3000',
        CORS_ORIGINS: productionOrigin,
        TEST_ALLOWED_ORIGIN: productionOrigin,
        TEST_DIST_DIR: distDir,
      },
    }
  );
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
});
