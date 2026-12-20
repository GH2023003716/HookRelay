/**
 * Cryptographic helpers for endpoint signing secrets and JWT tokens.
 */
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';

/**
 * Generates a cryptographically strong 256-bit signing secret prefixed with `whsec_`.
 */
export function generateSigningSecret() {
  return `whsec_${crypto.randomBytes(32).toString('hex')}`;
}

/**
 * Returns a non-sensitive masked preview safe to store and display in UI/API lists.
 */
export function maskSigningSecret(secret) {
  if (!secret || typeof secret !== 'string') return 'whsec_••••••••';
  const prefix = secret.slice(0, 10);
  const suffix = secret.slice(-4);
  return `${prefix}••••••${suffix}`;
}

/**
 * Signs a JWT access token scoped to a user ID.
 */
export function signAccessToken(user) {
  return jwt.sign(
    {
      sub: String(user._id ?? user.id),
      email: user.email,
      role: user.role || 'user',
    },
    config.jwtSecret,
    {
      expiresIn: config.jwtExpiresIn,
      issuer: 'hookrelay',
      audience: 'hookrelay-api',
      algorithm: 'HS256',
    }
  );
}

/**
 * Verifies a JWT access token strictly with HS256, issuer, and audience checks.
 */
export function verifyAccessToken(token) {
  return jwt.verify(token, config.jwtSecret, {
    algorithms: ['HS256'],
    issuer: 'hookrelay',
    audience: 'hookrelay-api',
  });
}
