/**
 * Server environment validation and derived configuration.
 * Never hardcode production secrets in source files.
 */
import crypto from 'crypto';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_URL: z.string().optional().default('http://localhost:3000'),
  MONGODB_URI: z.string().optional().default(''),
  MONGODB_DB_NAME: z.string().optional().default('hookrelay'),
  CORS_ORIGINS: z.string().optional().default(''),
  JWT_SECRET: z.string().optional().default(''),
  JWT_EXPIRES_IN: z.string().default('24h'),
  WEBHOOK_TIMEOUT_MS: z.coerce.number().int().min(500).max(30000).default(8000),
  WEBHOOK_MAX_RESPONSE_BYTES: z.coerce.number().int().min(1024).max(1048576).default(16384),
  WEBHOOK_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(5),
  WORKER_POLL_INTERVAL_MS: z.coerce.number().int().min(250).max(60000).default(2000),
  WORKER_LEASE_MS: z.coerce.number().int().min(5000).max(300000).default(30000),
  ALLOW_LOCAL_WEBHOOK_TARGETS: z.string().optional().default('false'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const raw = parsed.data;

// Ephemeral in-memory fallback allows local/preview boot without hardcoded literals.
// Production deployments should always supply JWT_SECRET via environment secrets.
const jwtSecretConfigured = raw.JWT_SECRET.trim().length >= 32;
const jwtSecret = jwtSecretConfigured
  ? raw.JWT_SECRET.trim()
  : crypto.randomBytes(32).toString('hex');

const corsOrigins = raw.CORS_ORIGINS.split(',')
  .map((o) => o.trim())
  .filter(Boolean);

if (raw.APP_URL) {
  try {
    corsOrigins.push(new URL(raw.APP_URL).origin);
  } catch {
    // Ignore malformed APP_URL
  }
}

export const config = Object.freeze({
  nodeEnv: raw.NODE_ENV,
  isProduction: raw.NODE_ENV === 'production',
  isTest: raw.NODE_ENV === 'test',
  port: raw.PORT,
  appUrl: raw.APP_URL,
  mongodbUri: raw.MONGODB_URI.trim(),
  mongodbDbName: raw.MONGODB_DB_NAME.trim() || 'hookrelay',
  corsOrigins: Array.from(new Set(corsOrigins)),
  jwtSecret,
  jwtSecretConfigured,
  jwtExpiresIn: raw.JWT_EXPIRES_IN,
  webhook: Object.freeze({
    timeoutMs: raw.WEBHOOK_TIMEOUT_MS,
    maxResponseBytes: raw.WEBHOOK_MAX_RESPONSE_BYTES,
    maxAttempts: raw.WEBHOOK_MAX_ATTEMPTS,
    allowLocalTargets:
      raw.ALLOW_LOCAL_WEBHOOK_TARGETS.toLowerCase() === 'true' && raw.NODE_ENV !== 'production',
  }),
  worker: Object.freeze({
    pollIntervalMs: raw.WORKER_POLL_INTERVAL_MS,
    leaseMs: raw.WORKER_LEASE_MS,
  }),
});
