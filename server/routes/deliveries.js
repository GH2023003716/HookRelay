/**
 * Delivery history, inspection, and manual replay routes.
 * Enforces strict per-user ownership and atomic concurrency protection on replay.
 */
import express from 'express';
import { z } from 'zod';
import { Delivery, DELIVERY_STATUSES } from '../models/Delivery.js';
import { DeliveryAttempt } from '../models/DeliveryAttempt.js';
import { Endpoint } from '../models/Endpoint.js';
import { Event } from '../models/Event.js';
import { requireAuth } from '../middleware/auth.js';
import { objectIdSchema, validate } from '../middleware/validate.js';
import { AppError } from '../middleware/errorHandler.js';
import { buildPaginationMeta, parsePagination } from '../utils/pagination.js';
import { recordActivity } from '../services/activityService.js';

const router = express.Router();

router.use(requireAuth);

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const idParamSchema = z.object({
  id: objectIdSchema,
});

router.get('/', async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter = { userId: req.user._id };

    if (typeof req.query.status === 'string' && DELIVERY_STATUSES.includes(req.query.status)) {
      filter.status = req.query.status;
    }

    if (typeof req.query.eventId === 'string' && req.query.eventId.trim()) {
      const check = objectIdSchema.safeParse(req.query.eventId.trim());
      if (!check.success) {
        throw new AppError(400, 'Invalid eventId filter.', 'INVALID_ID');
      }
      filter.eventId = check.data;
    }

    if (typeof req.query.endpointId === 'string' && req.query.endpointId.trim()) {
      const check = objectIdSchema.safeParse(req.query.endpointId.trim());
      if (!check.success) {
        throw new AppError(400, 'Invalid endpointId filter.', 'INVALID_ID');
      }
      filter.endpointId = check.data;
    }

    if (typeof req.query.search === 'string' && req.query.search.trim()) {
      const rx = new RegExp(escapeRegex(req.query.search.trim().slice(0, 100)), 'i');
      filter.$or = [
        { eventTypeSnapshot: rx },
        { endpointUrlSnapshot: rx },
        { lastError: rx },
      ];
    }

    const [items, total] = await Promise.all([
      Delivery.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      Delivery.countDocuments(filter),
    ]);

    res.status(200).json({
      deliveries: items.map((doc) => doc.toJSON()),
      pagination: buildPaginationMeta(total, page, limit),
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    const delivery = await Delivery.findOne({ _id: req.params.id, userId: req.user._id });
    if (!delivery) {
      throw new AppError(404, 'Delivery not found.', 'DELIVERY_NOT_FOUND');
    }

    const [event, endpoint, attempts] = await Promise.all([
      Event.findOne({ _id: delivery.eventId, userId: req.user._id }),
      Endpoint.findOne({ _id: delivery.endpointId, userId: req.user._id }),
      DeliveryAttempt.find({ deliveryId: delivery._id, userId: req.user._id }).sort({
        attemptNumber: 1,
      }),
    ]);

    res.status(200).json({
      delivery: delivery.toJSON(),
      event: event ? event.toJSON() : null,
      endpoint: endpoint ? endpoint.toJSON() : null,
      attempts: attempts.map((a) => a.toJSON()),
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * Queues a manual replay atomically without destroying prior attempt history.
 * Rejects concurrent duplicate replays while a delivery has an active lease
 * or is already queued for manual replay.
 */
router.post('/:id/replay', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    const now = new Date();

    const existing = await Delivery.findOne({ _id: req.params.id, userId: req.user._id });
    if (!existing) {
      throw new AppError(404, 'Delivery not found.', 'DELIVERY_NOT_FOUND');
    }

    const endpoint = await Endpoint.findOne({ _id: existing.endpointId, userId: req.user._id });
    if (!endpoint) {
      throw new AppError(
        409,
        'Cannot replay delivery because its destination endpoint has been deleted.',
        'ENDPOINT_NOT_FOUND'
      );
    }

    // Atomic state guard prevents concurrent duplicate replay execution
    const updated = await Delivery.findOneAndUpdate(
      {
        _id: existing._id,
        userId: req.user._id,
        $or: [
          { status: { $in: ['failed', 'succeeded'] } },
          { status: 'retrying', nextAttemptTrigger: { $ne: 'manual_replay' } },
          { status: 'processing', leaseExpiresAt: { $lte: now } },
        ],
      },
      {
        $set: {
          status: 'pending',
          nextAttemptTrigger: 'manual_replay',
          nextAttemptAt: now,
          leaseOwner: null,
          leaseExpiresAt: null,
          completedAt: null,
        },
        $inc: {
          manualReplayCount: 1,
        },
      },
      { returnDocument: 'after' }
    );

    if (!updated) {
      throw new AppError(
        409,
        'This delivery is already queued or currently being processed.',
        'REPLAY_CONFLICT'
      );
    }

    await recordActivity({
      userId: req.user._id,
      action: 'delivery.replayed',
      resourceType: 'delivery',
      resourceId: updated._id,
      summary: `Queued manual replay for "${updated.eventTypeSnapshot}"`,
      metadata: {
        previousStatus: existing.status,
        attemptCount: existing.attemptCount,
        manualReplayCount: updated.manualReplayCount,
      },
    });

    res.status(202).json({
      delivery: updated.toJSON(),
      message: 'Manual replay queued. Previous attempt history has been preserved.',
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
