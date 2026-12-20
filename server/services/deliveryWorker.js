/**
 * MongoDB-backed background delivery worker with atomic claiming, processing leases,
 * lease-expiry recovery, exponential backoff retries, and immutable attempt history.
 *
 * Guarantees at-least-once delivery semantics (never exactly-once).
 * Receivers should verify signatures and deduplicate using X-HookRelay-Event-Id.
 */
import crypto from 'crypto';
import { Delivery } from '../models/Delivery.js';
import { DeliveryAttempt } from '../models/DeliveryAttempt.js';
import { Endpoint } from '../models/Endpoint.js';
import { Event } from '../models/Event.js';
import { config } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { dispatchWebhook } from './webhookDispatcher.js';
import { classifyDeliveryOutcome, computeRetryDelayMs } from './retryPolicy.js';
import { recordActivity } from './activityService.js';

export class DeliveryWorker {
  constructor(options = {}) {
    this.workerId = options.workerId || `worker-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
    this.pollIntervalMs = options.pollIntervalMs ?? config.worker.pollIntervalMs;
    this.leaseMs = options.leaseMs ?? config.worker.leaseMs;
    this.timeoutMs = options.timeoutMs ?? config.webhook.timeoutMs;
    this.maxResponseBytes = options.maxResponseBytes ?? config.webhook.maxResponseBytes;
    this.allowLocalTargets = options.allowLocalTargets ?? config.webhook.allowLocalTargets;
    this.jitterRatio = options.jitterRatio ?? 0.2;
    this.dispatchFn = options.dispatchFn || dispatchWebhook;
    this.timer = null;
    this.draining = false;
    this.running = false;
    this.inFlight = new Set();
  }

  /**
   * Atomically claims the next eligible delivery job.
   * Recovers both due `pending`/`retrying` jobs AND `processing` jobs whose lease expired.
   */
  async claimNextDelivery(now = new Date()) {
    const leaseExpiresAt = new Date(now.getTime() + this.leaseMs);
    return Delivery.findOneAndUpdate(
      {
        $or: [
          { status: { $in: ['pending', 'retrying'] }, nextAttemptAt: { $lte: now } },
          { status: 'processing', leaseExpiresAt: { $lte: now } },
        ],
      },
      {
        $set: {
          status: 'processing',
          leaseOwner: this.workerId,
          leaseExpiresAt,
          lastAttemptAt: now,
        },
      },
      {
        sort: { nextAttemptAt: 1, createdAt: 1 },
        returnDocument: 'after',
      }
    );
  }

  /**
   * Processes a single claimed delivery document and persists its DeliveryAttempt record.
   * Uses optimistic lease-owner fencing so expired workers cannot clobber recovered state.
   */
  async executeClaimedDelivery(delivery, now = new Date()) {
    const attemptNumber = delivery.attemptCount + 1;
    const trigger = delivery.nextAttemptTrigger || (attemptNumber === 1 ? 'initial' : 'retry');

    const [endpoint, event] = await Promise.all([
      Endpoint.findOne({ _id: delivery.endpointId, userId: delivery.userId }).select('+signingSecret'),
      Event.findOne({ _id: delivery.eventId, userId: delivery.userId }),
    ]);

    let result;
    if (!endpoint) {
      result = {
        requestUrl: delivery.endpointUrlSnapshot,
        requestHeaders: {},
        signatureHeader: null,
        timestampHeader: null,
        responseStatus: null,
        responseHeaders: null,
        responseBodySnippet: null,
        responseTruncated: false,
        durationMs: 0,
        errorCode: 'ENDPOINT_NOT_FOUND',
        errorMessage: 'Destination endpoint was deleted before delivery executed.',
      };
    } else if (!endpoint.enabled && trigger !== 'manual_replay') {
      result = {
        requestUrl: endpoint.url,
        requestHeaders: {},
        signatureHeader: null,
        timestampHeader: null,
        responseStatus: null,
        responseHeaders: null,
        responseBodySnippet: null,
        responseTruncated: false,
        durationMs: 0,
        errorCode: 'ENDPOINT_DISABLED',
        errorMessage: 'Destination endpoint is disabled.',
      };
    } else if (!event) {
      result = {
        requestUrl: endpoint.url,
        requestHeaders: {},
        signatureHeader: null,
        timestampHeader: null,
        responseStatus: null,
        responseHeaders: null,
        responseBodySnippet: null,
        responseTruncated: false,
        durationMs: 0,
        errorCode: 'EVENT_NOT_FOUND',
        errorMessage: 'Source event record could not be found.',
      };
    } else {
      result = await this.dispatchFn({
        url: endpoint.url,
        signingSecret: endpoint.signingSecret,
        eventId: event._id,
        eventType: event.type,
        eventCreatedAt: event.createdAt,
        payload: event.payload,
        deliveryId: delivery._id,
        attemptNumber,
        timeoutMs: this.timeoutMs,
        maxResponseBytes: this.maxResponseBytes,
        allowLocalTargets: this.allowLocalTargets,
      });
    }

    const outcome = classifyDeliveryOutcome({
      httpStatus: result.responseStatus,
      errorCode: result.errorCode,
    });

    // Always append immutable DeliveryAttempt history (never store signingSecret).
    await DeliveryAttempt.create({
      userId: delivery.userId,
      deliveryId: delivery._id,
      eventId: delivery.eventId,
      endpointId: delivery.endpointId,
      attemptNumber,
      trigger,
      outcome,
      requestUrl: result.requestUrl,
      requestHeaders: result.requestHeaders,
      signatureHeader: result.signatureHeader,
      timestampHeader: result.timestampHeader,
      responseStatus: result.responseStatus,
      responseHeaders: result.responseHeaders,
      responseBodySnippet: result.responseBodySnippet,
      responseTruncated: Boolean(result.responseTruncated),
      durationMs: result.durationMs,
      errorCode: result.errorCode,
      errorMessage: result.errorMessage,
    });

    const finishedAt = new Date();
    let updateSet = {
      attemptCount: attemptNumber,
      leaseOwner: null,
      leaseExpiresAt: null,
      lastHttpStatus: result.responseStatus,
      lastError: result.errorMessage,
      lastDurationMs: result.durationMs,
      lastAttemptAt: finishedAt,
      ...(endpoint ? { endpointUrlSnapshot: endpoint.url } : {}),
    };

    if (outcome === 'succeeded') {
      updateSet = {
        ...updateSet,
        status: 'succeeded',
        nextAttemptTrigger: 'initial',
        completedAt: finishedAt,
        lastError: null,
      };
    } else if (
      outcome === 'retryable_failure' &&
      trigger !== 'manual_replay' &&
      attemptNumber < delivery.maxAttempts
    ) {
      const delayMs = computeRetryDelayMs(attemptNumber, { jitterRatio: this.jitterRatio });
      updateSet = {
        ...updateSet,
        status: 'retrying',
        nextAttemptTrigger: 'retry',
        nextAttemptAt: new Date(now.getTime() + delayMs),
        completedAt: null,
      };
    } else {
      updateSet = {
        ...updateSet,
        status: 'failed',
        nextAttemptTrigger: 'initial',
        completedAt: finishedAt,
      };
    }

    // Lease-owner fence prevents a stalled worker from overwriting a recovered attempt.
    const updated = await Delivery.findOneAndUpdate(
      { _id: delivery._id, leaseOwner: this.workerId },
      { $set: updateSet },
      { returnDocument: 'after' }
    );

    if (updated && (updated.status === 'succeeded' || updated.status === 'failed')) {
      const action =
        updated.status === 'succeeded' ? 'delivery.succeeded' : 'delivery.failed';
      await recordActivity({
        userId: updated.userId,
        action,
        resourceType: 'delivery',
        resourceId: updated._id,
        summary: `Delivery ${updated.status} for "${updated.eventTypeSnapshot}" (attempt ${attemptNumber})`,
        metadata: {
          status: updated.status,
          attemptNumber,
          trigger,
          httpStatus: result.responseStatus,
          errorCode: result.errorCode,
        },
      });
    }

    return updated;
  }

  /**
   * Claims and executes up to `maxJobs` due deliveries in sequence.
   */
  async processDueDeliveries(maxJobs = 10) {
    let processed = 0;
    for (let i = 0; i < maxJobs; i += 1) {
      if (!this.running && this.timer !== null) break;
      const job = await this.claimNextDelivery(new Date());
      if (!job) break;

      const task = this.executeClaimedDelivery(job, new Date());
      this.inFlight.add(task);
      try {
        await task;
        processed += 1;
      } catch (err) {
        logger.error('Worker failed executing claimed delivery', {
          workerId: this.workerId,
          deliveryId: String(job._id),
          error: err.message,
        });
      } finally {
        this.inFlight.delete(task);
      }
    }
    return processed;
  }

  async tick() {
    if (!this.running || this.draining) return;
    this.draining = true;
    try {
      await this.processDueDeliveries(10);
    } catch (err) {
      logger.error('Worker poll tick error', { workerId: this.workerId, error: err.message });
    } finally {
      this.draining = false;
    }
  }

  start() {
    if (this.running) return;
    this.running = true;
    logger.info('Delivery worker started', {
      workerId: this.workerId,
      pollIntervalMs: this.pollIntervalMs,
      leaseMs: this.leaseMs,
      allowLocalTargets: this.allowLocalTargets,
    });
    // Immediate tick on startup recovers any pending or expired-lease jobs right away
    void this.tick();
    this.timer = setInterval(() => {
      void this.tick();
    }, this.pollIntervalMs);
    this.timer.unref?.();
  }

  async stop() {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.inFlight.size > 0) {
      await Promise.allSettled(Array.from(this.inFlight));
    }
    logger.info('Delivery worker stopped', { workerId: this.workerId });
  }
}

export const deliveryWorker = new DeliveryWorker();
