/**
 * Database-backed dashboard statistics route using real MongoDB aggregations.
 * Never returns fabricated or placeholder metrics.
 */
import express from 'express';
import { Endpoint } from '../models/Endpoint.js';
import { Event } from '../models/Event.js';
import { Delivery } from '../models/Delivery.js';
import { DeliveryAttempt } from '../models/DeliveryAttempt.js';
import { config } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

router.use(requireAuth);

router.get('/stats', async (req, res, next) => {
  try {
    const userId = req.user._id;
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [
      endpointTotals,
      eventCount,
      deliveryStatusAgg,
      attemptStatsAgg,
      hourlyAgg,
      recentDeliveries,
    ] = await Promise.all([
      Endpoint.aggregate([
        { $match: { userId } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            enabled: { $sum: { $cond: ['$enabled', 1, 0] } },
          },
        },
      ]),
      Event.countDocuments({ userId }),
      Delivery.aggregate([
        { $match: { userId } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      DeliveryAttempt.aggregate([
        { $match: { userId } },
        {
          $group: {
            _id: null,
            totalAttempts: { $sum: 1 },
            avgDurationMs: { $avg: '$durationMs' },
            succeededAttempts: {
              $sum: { $cond: [{ $eq: ['$outcome', 'succeeded'] }, 1, 0] },
            },
          },
        },
      ]),
      DeliveryAttempt.aggregate([
        { $match: { userId, createdAt: { $gte: since24h } } },
        {
          $group: {
            _id: {
              year: { $year: '$createdAt' },
              month: { $month: '$createdAt' },
              day: { $dayOfMonth: '$createdAt' },
              hour: { $hour: '$createdAt' },
            },
            succeeded: {
              $sum: { $cond: [{ $eq: ['$outcome', 'succeeded'] }, 1, 0] },
            },
            failed: {
              $sum: { $cond: [{ $ne: ['$outcome', 'succeeded'] }, 1, 0] },
            },
          },
        },
        { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1, '_id.hour': 1 } },
      ]),
      Delivery.find({ userId }).sort({ createdAt: -1 }).limit(8),
    ]);

    const statusCounts = {
      pending: 0,
      processing: 0,
      retrying: 0,
      succeeded: 0,
      failed: 0,
    };
    let totalDeliveries = 0;
    for (const row of deliveryStatusAgg) {
      if (row._id in statusCounts) {
        statusCounts[row._id] = row.count;
      }
      totalDeliveries += row.count;
    }

    const terminalCount = statusCounts.succeeded + statusCounts.failed;
    const successRate =
      terminalCount > 0 ? Number(((statusCounts.succeeded / terminalCount) * 100).toFixed(1)) : null;

    const epStats = endpointTotals[0] || { total: 0, enabled: 0 };
    const attStats = attemptStatsAgg[0] || {
      totalAttempts: 0,
      avgDurationMs: null,
      succeededAttempts: 0,
    };

    // Build continuous 24-hour bucket series (zero-filled for empty hours)
    const bucketMap = new Map();
    for (const row of hourlyAgg) {
      const d = new Date(Date.UTC(row._id.year, row._id.month - 1, row._id.day, row._id.hour));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
        d.getUTCDate()
      ).padStart(2, '0')}T${String(d.getUTCHours()).padStart(2, '0')}:00`;
      bucketMap.set(key, { succeeded: row.succeeded, failed: row.failed });
    }

    const hourlySeries = [];
    const nowHour = new Date();
    nowHour.setUTCMinutes(0, 0, 0);
    for (let i = 23; i >= 0; i -= 1) {
      const slot = new Date(nowHour.getTime() - i * 60 * 60 * 1000);
      const key = `${slot.getUTCFullYear()}-${String(slot.getUTCMonth() + 1).padStart(
        2,
        '0'
      )}-${String(slot.getUTCDate()).padStart(2, '0')}T${String(slot.getUTCHours()).padStart(
        2,
        '0'
      )}:00`;
      const counts = bucketMap.get(key) || { succeeded: 0, failed: 0 };
      hourlySeries.push({
        hour: `${String(slot.getUTCHours()).padStart(2, '0')}:00`,
        timestamp: slot.toISOString(),
        succeeded: counts.succeeded,
        failed: counts.failed,
        total: counts.succeeded + counts.failed,
      });
    }

    res.status(200).json({
      endpoints: {
        total: epStats.total,
        enabled: epStats.enabled,
        disabled: epStats.total - epStats.enabled,
      },
      events: {
        total: eventCount,
      },
      deliveries: {
        total: totalDeliveries,
        ...statusCounts,
        successRate,
      },
      attempts: {
        total: attStats.totalAttempts,
        avgDurationMs:
          attStats.avgDurationMs !== null ? Math.round(attStats.avgDurationMs) : null,
      },
      hourlySeries,
      recentDeliveries: recentDeliveries.map((d) => d.toJSON()),
      policy: {
        maxAttempts: config.webhook.maxAttempts,
        retryScheduleSeconds: [5, 10, 20, 40],
        timeoutMs: config.webhook.timeoutMs,
        deliverySemantics: 'at-least-once',
      },
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
