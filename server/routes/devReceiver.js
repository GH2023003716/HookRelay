/**
 * Controlled development-only webhook receiver for local testing and demos.
 * Strictly NOT mounted in production. Never fetches external URLs (not a proxy).
 */
import express from 'express';

const router = express.Router();

const MAX_RECEIVED = 50;
const received = [];

function recordReceipt(req, mode) {
  const entry = {
    id: `${Date.now()}-${received.length + 1}`,
    receivedAt: new Date().toISOString(),
    mode,
    eventId: req.headers['x-hookrelay-event-id'] || null,
    eventType: req.headers['x-hookrelay-event-type'] || null,
    deliveryId: req.headers['x-hookrelay-delivery-id'] || null,
    attempt: req.headers['x-hookrelay-attempt'] || null,
    timestamp: req.headers['x-hookrelay-timestamp'] || null,
    signature: req.headers['x-hookrelay-signature'] || null,
    body: req.body,
  };
  received.unshift(entry);
  if (received.length > MAX_RECEIVED) {
    received.length = MAX_RECEIVED;
  }
  return entry;
}

router.post('/hook/:mode', (req, res) => {
  const mode = String(req.params.mode || 'ok').toLowerCase();
  const entry = recordReceipt(req, mode);

  if (mode === 'ok') {
    return res.status(200).json({ received: true, id: entry.id });
  }
  if (mode === 'bad-request') {
    return res.status(400).json({ error: 'Simulated permanent 400 rejection' });
  }
  if (mode === 'rate-limit') {
    res.set('Retry-After', '5');
    return res.status(429).json({ error: 'Simulated 429 rate limit' });
  }
  if (mode === 'server-error') {
    return res.status(500).json({ error: 'Simulated 500 internal error' });
  }
  if (mode === 'redirect') {
    return res.redirect(302, 'http://127.0.0.1:3000/api/health');
  }
  if (mode === 'timeout') {
    // Deliberately hold connection open longer than typical test timeout
    const timer = setTimeout(() => {
      if (!res.headersSent) res.status(200).json({ delayed: true });
    }, 15000);
    req.on('close', () => clearTimeout(timer));
    return;
  }

  return res.status(200).json({ received: true, mode, id: entry.id });
});

router.get('/received', (_req, res) => {
  res.status(200).json({ count: received.length, received });
});

router.delete('/received', (_req, res) => {
  received.length = 0;
  res.status(200).json({ cleared: true });
});

export default router;
