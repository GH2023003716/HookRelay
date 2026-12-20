/**
 * Helper to record per-user operational and security activity logs.
 * Logging failures never break the primary user transaction.
 */
import { ActivityLog } from '../models/ActivityLog.js';
import { logger } from '../utils/logger.js';

export async function recordActivity({
  userId,
  action,
  resourceType,
  resourceId = null,
  summary,
  metadata = {},
}) {
  try {
    await ActivityLog.create({
      userId,
      action,
      resourceType,
      resourceId: resourceId ? String(resourceId) : null,
      summary: String(summary).slice(0, 300),
      metadata,
    });
  } catch (err) {
    logger.warn('Failed to write activity log', { action, resourceType, error: err.message });
  }
}
