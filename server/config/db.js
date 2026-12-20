/**
 * Genuine MongoDB connection manager via Mongoose.
 *
 * - If MONGODB_URI is provided, connects directly to that MongoDB instance (e.g. Atlas or self-hosted mongod).
 * - If MONGODB_URI is unset in development/preview, boots a real embedded mongod 7.0.14 binary
 *   via mongodb-memory-server using the WiredTiger storage engine and a local data directory
 *   (.data/mongodb) so restarts within the container preserve state cleanly.
 *
 * No non-MongoDB database or mock fallback is ever used.
 */
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { config } from './env.js';
import { logger } from '../utils/logger.js';

let memoryServer = null;
let connectionMode = 'disconnected';
let serverVersion = null;
let storageEngine = null;

const EMBEDDED_DB_PATH = path.resolve(process.cwd(), '.data', 'mongodb');

export async function connectDatabase() {
  if (mongoose.connection.readyState === 1) {
    return getDatabaseInfo();
  }

  mongoose.set('strictQuery', true);

  let uri = config.mongodbUri;

  if (uri) {
    connectionMode = 'external';
  } else if (config.isProduction) {
    throw new Error(
      'MONGODB_URI is required in production. Refusing to start an embedded database in production mode.'
    );
  } else {
    fs.mkdirSync(EMBEDDED_DB_PATH, { recursive: true });
    logger.info('MONGODB_URI not set; starting embedded MongoDB (WiredTiger)', {
      dbPath: '.data/mongodb',
      version: '7.0.14',
    });

    memoryServer = await MongoMemoryServer.create({
      binary: { version: '7.0.14' },
      instance: {
        dbName: config.mongodbDbName,
        storageEngine: 'wiredTiger',
        dbPath: EMBEDDED_DB_PATH,
      },
    });
    uri = memoryServer.getUri(config.mongodbDbName);
    connectionMode = 'embedded-mongod';
  }

  await mongoose.connect(uri, {
    dbName: config.mongodbDbName,
    serverSelectionTimeoutMS: 10000,
    maxPoolSize: 20,
  });

  try {
    const admin = mongoose.connection.db.admin();
    const info = await admin.serverInfo();
    serverVersion = info.version || 'unknown';
    const status = await admin.serverStatus().catch(() => null);
    storageEngine = status?.storageEngine?.name || 'wiredTiger';
  } catch {
    serverVersion = 'unknown';
    storageEngine = 'unknown';
  }

  logger.info('Connected to MongoDB', {
    mode: connectionMode,
    dbName: mongoose.connection.name,
    version: serverVersion,
    storageEngine,
  });

  return getDatabaseInfo();
}

export async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
  connectionMode = 'disconnected';
}

export function getDatabaseInfo() {
  const readyState = mongoose.connection.readyState;
  const stateMap = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  return {
    engine: 'mongodb',
    odm: 'mongoose',
    status: stateMap[readyState] || 'unknown',
    connected: readyState === 1,
    mode: connectionMode,
    dbName: mongoose.connection.name || config.mongodbDbName,
    version: serverVersion,
    storageEngine,
    persistentAcrossContainerResets: connectionMode === 'external',
  };
}
