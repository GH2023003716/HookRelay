/**
 * Event creation and listing routes.
 * Creating an event validates the JSON payload, stores the Event, and enqueues
 * pending Delivery documents for matching enabled endpoints owned by the user.
 * Actual HTTP POST dispatch is handled by the Phase 3 background worker.
 */
import express from 'express';
import { z } from 'zod';
import { Event } from '../models/Event.js';
import { Endpoint } from '../models/Endpoint.js';
import { Delivery } from '../models/Delivery.js';
import { config } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { jsonPayloadSchema, objectIdSchema, validate } from '../middleware/validate.js';
import { AppError } from '../middleware/errorHandler.js';
import { buildPaginationMeta, parsePagination } from '../utils/pagination.js';
import { recordActivity } from '../services/activityService.js';

const router = express.Router();

router.use(requireAuth);

const createEventSchema = z.object({
  type: z
    .string()
    .trim()
    .min(2, 'Event type must be at least 2 characters.')
    .max(120)
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/, 'Event type may only contain letters, numbers, dots, underscores, colons, and hyphens.'),
  payload: jsonPayloadSchema,
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
  endpointIds: z.array(objectIdSchema).max(50).optional(),
  source: z.string().trim().min(1).max(60).optional().default('api'),
});

const idParamSchema = z.object({
  id: objectIdSchema,
});

router.get('/', async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter = { userId: req.user._id };

    if (typeof req.query.type === 'string' && req.query.type.trim()) {
      filter.type = req.query.type.trim().slice(0, 120);
    }

    const [items, total] = await Promise.all([
      Event.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      Event.countDocuments(filter),
    ]);

    const eventIds = items.map((e) => e._id);
    const counts = eventIds.length
      ? await Delivery.aggregate([
          { $match: { userId: req.user._id, eventId: { $in: eventIds } } },
          {
            $group: {
              _id: { eventId: '$eventId', status: '$status' },
              count: { $sum: 1 },
            },
          },
        ])
      : [];

    const summaryByEvent = new Map();
    for (const row of counts) {
      const id = String(row._id.eventId);
      const current = summaryByEvent.get(id) || {
        total: 0,
        pending: 0,
        processing: 0,
        retrying: 0,
        succeeded: 0,
        failed: 0,
      };
      current[row._id.status] = row.count;
      current.total += row.count;
      summaryByEvent.set(id, current);
    }

    res.status(200).json({
      events: items.map((doc) => ({
        ...doc.toJSON(),
        deliveriesSummary: summaryByEvent.get(String(doc._id)) || {
          total: 0,
          pending: 0,
          processing: 0,
          retrying: 0,
          succeeded: 0,
          failed: 0,
        },
      })),
      pagination: buildPaginationMeta(total, page, limit),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/', validate({ body: createEventSchema }), async (req, res, next) => {
  try {
    const { type, payload, idempotencyKey, endpointIds, source } = req.body;
    const payloadBytes = Buffer.byteLength(JSON.stringify(payload), 'utf8');

    // If caller explicitly targeted endpointIds, ensure all belong to the user
    let targetEndpoints = [];
    if (endpointIds && endpointIds.length > 0) {
      const uniqueIds = Array.from(new Set(endpointIds));
      targetEndpoints = await Endpoint.find({
        _id: { $in: uniqueIds },
        userId: req.user._id,
        enabled: true,
      });

      const foundIds = new Set(targetEndpoints.map((ep) => String(ep._id)));
      const ownedCount = await Endpoint.countDocuments({
        _id: { $in: uniqueIds },
        userId: req.user._id,
      });
      if (ownedCount !== uniqueIds.length) {
        throw new AppError(404, 'One or more specified endpoints were not found.', 'ENDPOINT_NOT_FOUND');
      }
      targetEndpoints = targetEndpoints.filter((ep) => foundIds.has(String(ep._id)));
    } else {
      targetEndpoints = await Endpoint.find({
        userId: req.user._id,
        enabled: true,
        eventTypes: { $in: ['*', type] },
      });
    }

    const event = await Event.create({
      userId: req.user._id,
      type,
      payload,
      payloadBytes,
      idempotencyKey: idempotencyKey || null,
      source,
    });

    const deliveries = targetEndpoints.length
      ? await Delivery.insertMany(
          targetEndpoints.map((ep) => ({
            userId: req.user._id,
            eventId: event._id,
            endpointId: ep._id,
            endpointUrlSnapshot: ep.url,
            eventTypeSnapshot: event.type,
            status: 'pending',
            attemptCount: 0,
            maxAttempts: config.webhook.maxAttempts,
            nextAttemptAt: new Date(),
          }))
        )
      : [];

    await recordActivity({
      userId: req.user._id,
      action: 'event.created',
      resourceType: 'event',
      resourceId: event._id,
      summary: `Created event "${event.type}" (${deliveries.length} ${deliveries.length === 1 ? 'delivery' : 'deliveries'} queued)`,
      metadata: { type: event.type, payloadBytes, deliveriesQueued: deliveries.length },
    });

    res.status(201).json({
      event: event.toJSON(),
      deliveriesQueued: deliveries.length,
      deliveries: deliveries.map((d) => d.toJSON()),
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    const event = await Event.findOne({ _id: req.params.id, userId: req.user._id });
    if (!event) {
      throw new AppError(404, 'Event not found.', 'EVENT_NOT_FOUND');
    }

    const deliveries = await Delivery.find({
      userId: req.user._id,
      eventId: event._id,
    }).sort({ createdAt: -1 });

    res.status(200).json({
      event: event.toJSON(),
      deliveries: deliveries.map((d) => d.toJSON()),
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
