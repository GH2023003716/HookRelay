/**
 * Zod request validation middleware and reusable schema primitives.
 */
import mongoose from 'mongoose';
import { z } from 'zod';
import { AppError } from './errorHandler.js';

export const objectIdSchema = z
  .string()
  .trim()
  .refine((val) => mongoose.isValidObjectId(val) && /^[a-f\d]{24}$/i.test(val), {
    message: 'Must be a valid 24-character MongoDB ObjectId.',
  });

/**
 * Checks that a JSON payload is a plain object (not array/null/primitive),
 * respects a max nesting depth, and stays under a safe serialized byte limit.
 */
export function isPlainJsonObject(val) {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

function measureJsonDepth(value, depth = 0, maxDepth = 10) {
  if (depth > maxDepth) return depth;
  if (value === null || typeof value !== 'object') return depth;
  if (Array.isArray(value)) {
    let max = depth;
    for (const item of value) {
      max = Math.max(max, measureJsonDepth(item, depth + 1, maxDepth));
      if (max > maxDepth) return max;
    }
    return max;
  }
  let max = depth;
  for (const [k, v] of Object.entries(value)) {
    // Reject MongoDB operator keys or prototype-pollution keys
    if (k.startsWith('$') || k === '__proto__' || k === 'constructor' || k === 'prototype') {
      throw new Error(`Unsafe JSON key "${k}" is not allowed in payloads.`);
    }
    max = Math.max(max, measureJsonDepth(v, depth + 1, maxDepth));
    if (max > maxDepth) return max;
  }
  return max;
}

export const jsonPayloadSchema = z
  .unknown()
  .refine(isPlainJsonObject, { message: 'Payload must be a valid JSON object.' })
  .superRefine((val, ctx) => {
    try {
      const depth = measureJsonDepth(val, 0, 10);
      if (depth > 10) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Payload nesting depth must not exceed 10 levels.',
        });
      }
      const bytes = Buffer.byteLength(JSON.stringify(val), 'utf8');
      if (bytes > 262144) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Payload must not exceed 256 KB when serialized.',
        });
      }
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: err instanceof Error ? err.message : 'Invalid JSON payload.',
      });
    }
  });

export function validate({ body, query, params }) {
  return (req, _res, next) => {
    const errors = {};

    if (params) {
      const result = params.safeParse(req.params);
      if (!result.success) {
        errors.params = result.error.flatten().fieldErrors;
      } else {
        req.params = result.data;
      }
    }

    if (query) {
      const result = query.safeParse(req.query);
      if (!result.success) {
        errors.query = result.error.flatten().fieldErrors;
      } else {
        req.validatedQuery = result.data;
      }
    }

    if (body) {
      const result = body.safeParse(req.body);
      if (!result.success) {
        const fieldErrors = result.error.flatten().fieldErrors;
        const formErrors = result.error.flatten().formErrors;
        errors.body = Object.keys(fieldErrors).length > 0 ? fieldErrors : formErrors;
      } else {
        req.body = result.data;
      }
    }

    if (Object.keys(errors).length > 0) {
      return next(new AppError(400, 'Validation failed.', 'VALIDATION_ERROR', errors));
    }

    return next();
  };
}
