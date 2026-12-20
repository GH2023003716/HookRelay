/**
 * Authentication routes: register, login, logout, and current-user profile.
 * Passwords are hashed using bcryptjs; sessions use HS256 JWT Bearer tokens.
 */
import express from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { User } from '../models/User.js';
import { signAccessToken } from '../utils/crypto.js';
import { validate } from '../middleware/validate.js';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { recordActivity } from '../services/activityService.js';

const router = express.Router();

const BCRYPT_SALT_ROUNDS = 12;

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(80),
  email: z.string().trim().toLowerCase().email('Please provide a valid email address.').max(254),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters long.')
    .max(128, 'Password must not exceed 128 characters.')
    .refine((pw) => /[A-Za-z]/.test(pw) && /\d/.test(pw), {
      message: 'Password must contain at least one letter and one number.',
    }),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Please provide a valid email address.'),
  password: z.string().min(1, 'Password is required.').max(128),
});

router.post('/register', validate({ body: registerSchema }), async (req, res, next) => {
  try {
    const { name, email, password } = req.body;

    const existing = await User.findOne({ email }).select('_id');
    if (existing) {
      throw new AppError(409, 'An account with this email already exists.', 'EMAIL_EXISTS');
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);
    const user = await User.create({
      name,
      email,
      passwordHash,
      lastLoginAt: new Date(),
    });

    const token = signAccessToken(user);

    await recordActivity({
      userId: user._id,
      action: 'auth.registered',
      resourceType: 'auth',
      resourceId: user._id,
      summary: `Created account for ${user.email}`,
    });

    res.status(201).json({
      token,
      user: user.toJSON(),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/login', validate({ body: loginSchema }), async (req, res, next) => {
  try {
    const { email, password } = req.body;

    const user = await User.findOne({ email }).select('+passwordHash');
    if (!user) {
      throw new AppError(401, 'Invalid email or password.', 'INVALID_CREDENTIALS');
    }

    const validPassword = await bcrypt.compare(password, user.passwordHash);
    if (!validPassword) {
      throw new AppError(401, 'Invalid email or password.', 'INVALID_CREDENTIALS');
    }

    user.lastLoginAt = new Date();
    await user.save();

    const token = signAccessToken(user);

    await recordActivity({
      userId: user._id,
      action: 'auth.login',
      resourceType: 'auth',
      resourceId: user._id,
      summary: `Signed in as ${user.email}`,
    });

    res.status(200).json({
      token,
      user: user.toJSON(),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/logout', requireAuth, async (req, res, next) => {
  try {
    await recordActivity({
      userId: req.user._id,
      action: 'auth.logout',
      resourceType: 'auth',
      resourceId: req.user._id,
      summary: `Signed out from ${req.user.email}`,
    });

    res.status(200).json({
      message: 'Signed out successfully. Remove the Bearer token from client memory.',
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/me', requireAuth, (req, res) => {
  res.status(200).json({
    user: req.user.toJSON(),
  });
});

export default router;
