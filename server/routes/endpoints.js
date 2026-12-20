/**
 * Webhook endpoint CRUD routes with strict per-user ownership isolation.
 * Signing secrets are generated with crypto.randomBytes(32) and returned only
 * on creation or explicit rotation.
 */
import express from 'express';
import { z } from 'zod';
import { Endpoint } from '../models/Endpoint.js';
import { config } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { objectIdSchema, validate } from '../middleware/validate.js';
import { AppError } from '../middleware/errorHandler.js';
import { generateSigningSecret, maskSigningSecret } from '../utils/crypto.js';
import { validateWebhookUrl } from '../utils/urlValidator.js';
import { buildPaginationMeta, parsePagination } from '../utils/pagination.js';
import { recordActivity } from '../services/activityService.js';

const router = express.Router();

router.use(requireAuth);

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const eventTypeSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^(\*|[a-zA-Z0-9][a-zA-Z0-9._:-]*)$/, 'Invalid event type format.');

const urlSchema = z
  .string()
  .trim()
  .max(2048)
  .superRefine((val, ctx) => {
    const check = validateWebhookUrl(val, { allowLocalTargets: config.webhook.allowLocalTargets });
    if (!check.valid) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: check.reason });
    }
  });

const createEndpointSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(100),
  url: urlSchema,
  description: z.string().trim().max(400).optional().default(''),
  enabled: z.boolean().optional().default(true),
  eventTypes: z.array(eventTypeSchema).min(1).max(25).optional().default(['*']),
});

const updateEndpointSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    url: urlSchema.optional(),
    description: z.string().trim().max(400).optional(),
    enabled: z.boolean().optional(),
    eventTypes: z.array(eventTypeSchema).min(1).max(25).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update.',
  });

const toggleEndpointSchema = z.object({
  enabled: z.boolean(),
});

const idParamSchema = z.object({
  id: objectIdSchema,
});

router.get('/', async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter = { userId: req.user._id };

    if (req.query.enabled === 'true') filter.enabled = true;
    if (req.query.enabled === 'false') filter.enabled = false;

    if (typeof req.query.search === 'string' && req.query.search.trim()) {
      const rx = new RegExp(escapeRegex(req.query.search.trim().slice(0, 100)), 'i');
      filter.$or = [{ name: rx }, { url: rx }, { description: rx }];
    }

    const [items, total] = await Promise.all([
      Endpoint.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      Endpoint.countDocuments(filter),
    ]);

    res.status(200).json({
      endpoints: items.map((doc) => doc.toJSON()),
      pagination: buildPaginationMeta(total, page, limit),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/', validate({ body: createEndpointSchema }), async (req, res, next) => {
  try {
    const { name, url, description, enabled, eventTypes } = req.body;
    const uniqueEventTypes = Array.from(new Set(eventTypes));
    const signingSecret = generateSigningSecret();

    const endpoint = await Endpoint.create({
      userId: req.user._id,
      name,
      url,
      description,
      enabled,
      eventTypes: uniqueEventTypes,
      signingSecret,
      signingSecretPreview: maskSigningSecret(signingSecret),
      secretRotatedAt: new Date(),
    });

    await recordActivity({
      userId: req.user._id,
      action: 'endpoint.created',
      resourceType: 'endpoint',
      resourceId: endpoint._id,
      summary: `Created endpoint "${endpoint.name}"`,
      metadata: { url: endpoint.url, enabled: endpoint.enabled },
    });

    res.status(201).json({
      endpoint: {
        ...endpoint.toJSON(),
        signingSecret,
      },
      notice: 'Store this signing secret securely. It will not be shown again in full.',
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    const endpoint = await Endpoint.findOne({ _id: req.params.id, userId: req.user._id });
    if (!endpoint) {
      throw new AppError(404, 'Webhook endpoint not found.', 'ENDPOINT_NOT_FOUND');
    }
    res.status(200).json({ endpoint: endpoint.toJSON() });
  } catch (err) {
    return next(err);
  }
});

router.patch(
  '/:id',
  validate({ params: idParamSchema, body: updateEndpointSchema }),
  async (req, res, next) => {
    try {
      const updates = { ...req.body };
      if (updates.eventTypes) {
        updates.eventTypes = Array.from(new Set(updates.eventTypes));
      }

      const endpoint = await Endpoint.findOneAndUpdate(
        { _id: req.params.id, userId: req.user._id },
        { $set: updates },
        { returnDocument: 'after', runValidators: true }
      );

      if (!endpoint) {
        throw new AppError(404, 'Webhook endpoint not found.', 'ENDPOINT_NOT_FOUND');
      }

      await recordActivity({
        userId: req.user._id,
        action: 'endpoint.updated',
        resourceType: 'endpoint',
        resourceId: endpoint._id,
        summary: `Updated endpoint "${endpoint.name}"`,
        metadata: { fields: Object.keys(updates) },
      });

      res.status(200).json({ endpoint: endpoint.toJSON() });
    } catch (err) {
      return next(err);
    }
  }
);

router.patch(
  '/:id/toggle',
  validate({ params: idParamSchema, body: toggleEndpointSchema }),
  async (req, res, next) => {
    try {
      const { enabled } = req.body;
      const endpoint = await Endpoint.findOneAndUpdate(
        { _id: req.params.id, userId: req.user._id },
        { $set: { enabled } },
        { returnDocument: 'after' }
      );

      if (!endpoint) {
        throw new AppError(404, 'Webhook endpoint not found.', 'ENDPOINT_NOT_FOUND');
      }

      await recordActivity({
        userId: req.user._id,
        action: enabled ? 'endpoint.enabled' : 'endpoint.disabled',
        resourceType: 'endpoint',
        resourceId: endpoint._id,
        summary: `${enabled ? 'Enabled' : 'Disabled'} endpoint "${endpoint.name}"`,
      });

      res.status(200).json({ endpoint: endpoint.toJSON() });
    } catch (err) {
      return next(err);
    }
  }
);

router.post('/:id/rotate-secret', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    const newSecret = generateSigningSecret();
    const endpoint = await Endpoint.findOneAndUpdate(
      { _id: req.params.id, userId: req.user._id },
      {
        $set: {
          signingSecret: newSecret,
          signingSecretPreview: maskSigningSecret(newSecret),
          secretRotatedAt: new Date(),
        },
      },
      { returnDocument: 'after' }
    );

    if (!endpoint) {
      throw new AppError(404, 'Webhook endpoint not found.', 'ENDPOINT_NOT_FOUND');
    }

    await recordActivity({
      userId: req.user._id,
      action: 'endpoint.secret_rotated',
      resourceType: 'endpoint',
      resourceId: endpoint._id,
      summary: `Rotated signing secret for "${endpoint.name}"`,
    });

    res.status(200).json({
      endpoint: {
        ...endpoint.toJSON(),
        signingSecret: newSecret,
      },
      notice: 'Store the new signing secret securely. It will not be shown again in full.',
    });
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id', validate({ params: idParamSchema }), async (req, res, next) => {
  try {
    const endpoint = await Endpoint.findOneAndDelete({
      _id: req.params.id,
      userId: req.user._id,
    });

    if (!endpoint) {
      throw new AppError(404, 'Webhook endpoint not found.', 'ENDPOINT_NOT_FOUND');
    }

    await recordActivity({
      userId: req.user._id,
      action: 'endpoint.deleted',
      resourceType: 'endpoint',
      resourceId: endpoint._id,
      summary: `Deleted endpoint "${endpoint.name}"`,
      metadata: { url: endpoint.url },
    });

    res.status(200).json({
      deleted: true,
      id: String(endpoint._id),
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
