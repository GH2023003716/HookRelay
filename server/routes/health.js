/**
 * Health check route returning real database and runtime readiness state.
 */
import express from 'express';
import { getDatabaseInfo } from '../config/db.js';
import { config } from '../config/env.js';

const router = express.Router();

router.get('/', (_req, res) => {
  const db = getDatabaseInfo();
  const isReady = db.connected;

  res.status(isReady ? 200 : 503).json({
    status: isReady ? 'ok' : 'degraded',
    service: 'hookrelay-api',
    timestamp: new Date().toISOString(),
    runtime: {
      node: process.version,
      environment: config.nodeEnv,
      uptimeSeconds: Math.round(process.uptime()),
    },
    database: db,
    deliveryDefaults: {
      maxAttempts: config.webhook.maxAttempts,
      timeoutMs: config.webhook.timeoutMs,
      maxResponseBytes: config.webhook.maxResponseBytes,
      workerPollIntervalMs: config.worker.pollIntervalMs,
      workerLeaseMs: config.worker.leaseMs,
      deliverySemantics: 'at-least-once',
    },
  });
});

export default router;
