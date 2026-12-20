/**
 * HookRelay Express + Vite server entry point.
 * Serves /api/* routes backed by genuine MongoDB (Mongoose) and mounts
 * Vite middleware in development or static dist/ assets in production.
 */
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { config } from './server/config/env.js';
import { connectDatabase, disconnectDatabase } from './server/config/db.js';
import { logger } from './server/utils/logger.js';
import { apiLimiter, authLimiter } from './server/middleware/rateLimiter.js';
import { errorHandler, notFoundHandler, AppError } from './server/middleware/errorHandler.js';
import healthRouter from './server/routes/health.js';
import authRouter from './server/routes/auth.js';
import endpointsRouter from './server/routes/endpoints.js';
import eventsRouter from './server/routes/events.js';
import activityRouter from './server/routes/activity.js';
import deliveriesRouter from './server/routes/deliveries.js';
import dashboardRouter from './server/routes/dashboard.js';
import devReceiverRouter from './server/routes/devReceiver.js';
import { deliveryWorker } from './server/services/deliveryWorker.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      // Allow AI Studio iframe preview and Vite dev scripts in non-production
      contentSecurityPolicy: config.isProduction ? undefined : false,
      crossOriginEmbedderPolicy: false,
      frameguard: false,
    })
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (!config.isProduction) {
          return callback(null, true);
        }
        if (config.corsOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(new AppError(403, 'Origin not allowed by CORS policy.', 'CORS_FORBIDDEN'));
      },
      credentials: false,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );

  app.use(express.json({ limit: '512kb' }));
  app.use('/api', apiLimiter);

  // Core health check
  app.use('/api/health', healthRouter);

  // Phase 2 routes
  app.use('/api/auth', authLimiter, authRouter);
  app.use('/api/endpoints', endpointsRouter);
  app.use('/api/events', eventsRouter);
  app.use('/api/activity', activityRouter);

  // Phase 3 routes
  app.use('/api/deliveries', deliveriesRouter);
  app.use('/api/dashboard', dashboardRouter);

  // Controlled development-only local test receiver (disabled in production)
  if (!config.isProduction && process.env.ENABLE_DEV_RECEIVER !== 'false') {
    app.use('/api/dev-receiver', devReceiverRouter);
  }

  // 404 handler for unknown API routes
  app.use(notFoundHandler);

  // Centralized error handler
  app.use(errorHandler);

  return app;
}

async function startServer() {
  await connectDatabase();

  const app = createApp();

  if (!config.isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = fs.existsSync(path.resolve(__dirname, 'dist'))
      ? path.resolve(__dirname, 'dist')
      : path.resolve(__dirname, '..', 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.use((req, res, next) => {
        if (req.method === 'GET' && !req.path.startsWith('/api/')) {
          return res.sendFile(path.join(distDir, 'index.html'));
        }
        return next();
      });
    }
  }

  const server = app.listen(config.port, '0.0.0.0', () => {
    logger.info('HookRelay server listening', {
      port: config.port,
      env: config.nodeEnv,
      jwtSecretSource: config.jwtSecretConfigured ? 'environment' : 'ephemeral-in-memory',
    });
    deliveryWorker.start();
  });

  let shuttingDown = false;
  async function shutdown(signal: string) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`Received ${signal}, shutting down gracefully`);
    await deliveryWorker.stop();
    server.close(async () => {
      await disconnectDatabase().catch((err) => {
        logger.error('Error disconnecting MongoDB', { error: err.message });
      });
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

// Start only when executed directly (allows importing createApp in tests)
const isEntryPoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntryPoint) {
  startServer().catch((err) => {
    logger.error('Failed to start HookRelay server', { error: err.message });
    process.exit(1);
  });
}
