/**
 * JWT Bearer authentication middleware protecting private API routes.
 */
import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { verifyAccessToken } from '../utils/crypto.js';
import { AppError } from './errorHandler.js';

export async function requireAuth(req, _res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
      throw new AppError(401, 'Authentication required. Provide a valid Bearer token.', 'UNAUTHORIZED');
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw new AppError(401, 'Authentication token is missing.', 'UNAUTHORIZED');
    }

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch (err) {
      const msg = err.name === 'TokenExpiredError'
        ? 'Your session has expired. Please sign in again.'
        : 'Invalid authentication token.';
      throw new AppError(401, msg, 'INVALID_TOKEN');
    }

    if (!payload?.sub || !mongoose.isValidObjectId(payload.sub)) {
      throw new AppError(401, 'Invalid authentication token subject.', 'INVALID_TOKEN');
    }

    const user = await User.findById(payload.sub).select('_id name email role createdAt lastLoginAt');
    if (!user) {
      throw new AppError(401, 'Authenticated user account no longer exists.', 'UNAUTHORIZED');
    }

    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
}
