/**
 * Per-user operational and security activity log route.
 */
import express from 'express';
import { ActivityLog } from '../models/ActivityLog.js';
import { requireAuth } from '../middleware/auth.js';
import { buildPaginationMeta, parsePagination } from '../utils/pagination.js';

const router = express.Router();

router.use(requireAuth);

const ALLOWED_RESOURCES = new Set(['auth', 'endpoint', 'event', 'delivery']);

router.get('/', async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query);
    const filter = { userId: req.user._id };

    if (typeof req.query.resourceType === 'string' && ALLOWED_RESOURCES.has(req.query.resourceType)) {
      filter.resourceType = req.query.resourceType;
    }

    const [items, total] = await Promise.all([
      ActivityLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      ActivityLog.countDocuments(filter),
    ]);

    res.status(200).json({
      logs: items.map((doc) => doc.toJSON()),
      pagination: buildPaginationMeta(total, page, limit),
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
