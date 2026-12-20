/**
 * Webhook retry policy and outcome classification.
 *
 * Schedule (total max 5 attempts including initial attempt):
 *   Attempt 1 fails -> retry after ~5s
 *   Attempt 2 fails -> retry after ~10s
 *   Attempt 3 fails -> retry after ~20s
 *   Attempt 4 fails -> retry after ~40s
 *   Attempt 5 fails -> terminal `failed`
 */
export const BASE_RETRY_DELAYS_MS = Object.freeze([5000, 10000, 20000, 40000]);
export const DEFAULT_MAX_ATTEMPTS = 5;

/**
 * Classifies an attempt result into `succeeded`, `retryable_failure`, or `permanent_failure`.
 */
export function classifyDeliveryOutcome({ httpStatus = null, errorCode = null }) {
  // 2xx success
  if (typeof httpStatus === 'number' && httpStatus >= 200 && httpStatus <= 299) {
    return 'succeeded';
  }

  // Non-retryable internal policy/config errors
  if (
    errorCode === 'SSRF_BLOCKED' ||
    errorCode === 'ENDPOINT_DISABLED' ||
    errorCode === 'ENDPOINT_NOT_FOUND' ||
    errorCode === 'REDIRECT_BLOCKED' ||
    errorCode === 'INVALID_URL'
  ) {
    return 'permanent_failure';
  }

  // Network errors, DNS resolution errors, and timeouts are retryable
  if (httpStatus === null || httpStatus === undefined) {
    return 'retryable_failure';
  }

  // HTTP 408 Request Timeout, 429 Too Many Requests, and 5xx Server Errors are retryable
  if (httpStatus === 408 || httpStatus === 429 || (httpStatus >= 500 && httpStatus <= 599)) {
    return 'retryable_failure';
  }

  // Ordinary 4xx (and unfollowed 3xx) are permanent failures
  return 'permanent_failure';
}

/**
 * Returns the exponential backoff delay in milliseconds for the next retry
 * after `attemptNumber` (1-indexed) has just failed. Applies bounded jitter
 * so concurrent retries spread cleanly across time.
 */
export function computeRetryDelayMs(
  attemptNumber,
  { jitterRatio = 0.2, randomFn = Math.random } = {}
) {
  const index = Math.min(Math.max(attemptNumber - 1, 0), BASE_RETRY_DELAYS_MS.length - 1);
  const baseMs = BASE_RETRY_DELAYS_MS[index];
  const jitter = (randomFn() * 2 - 1) * jitterRatio; // [-jitterRatio, +jitterRatio]
  return Math.max(1000, Math.round(baseMs * (1 + jitter)));
}
