/**
 * Genuine HTTP/HTTPS POST webhook dispatcher using Node's native http/https modules.
 *
 * Security & reliability guarantees:
 * - Pre-flight URL & DNS resolution validation (SSRF guard)
 * - Socket-level DNS pinning to reduce TOCTOU rebinding risk
 * - Redirects are never followed (3xx responses fail as REDIRECT_BLOCKED)
 * - Hard request timeout via AbortController / req.setTimeout
 * - Streaming response byte cap (destroys stream once limit is reached)
 * - Consistent JSON serialization & HMAC SHA-256 signature over exact raw bytes
 */
import http from 'http';
import https from 'https';
import { config } from '../config/env.js';
import { buildSignedHeaders } from './signingService.js';
import { resolveAndValidateDestination } from './ssrfGuard.js';

const SAFE_RESPONSE_HEADERS = [
  'content-type',
  'content-length',
  'date',
  'retry-after',
  'server',
  'x-request-id',
];

function pickSafeHeaders(headers = {}) {
  const out = {};
  for (const key of SAFE_RESPONSE_HEADERS) {
    if (headers[key] !== undefined) {
      out[key] = String(headers[key]).slice(0, 256);
    }
  }
  return out;
}

/**
 * Serializes the canonical JSON payload sent on the wire and signed with HMAC SHA-256.
 */
export function serializeEventBody({ eventId, type, payload, createdAt }) {
  return JSON.stringify({
    id: String(eventId),
    type,
    createdAt: createdAt instanceof Date ? createdAt.toISOString() : String(createdAt),
    data: payload,
  });
}

function makePinnedLookup(address, family) {
  return (_hostname, options, callback) => {
    if (typeof options === 'function') {
      options(null, address, family);
      return;
    }
    if (options && options.all) {
      callback(null, [{ address, family }]);
      return;
    }
    callback(null, address, family);
  };
}

/**
 * Executes a single signed HTTP POST webhook delivery attempt.
 * Never throws for network, timeout, SSRF, or HTTP errors — always returns a structured result.
 */
export async function dispatchWebhook({
  url: rawUrl,
  signingSecret,
  eventId,
  eventType,
  eventCreatedAt,
  payload,
  deliveryId,
  attemptNumber,
  timeoutMs = config.webhook.timeoutMs,
  maxResponseBytes = config.webhook.maxResponseBytes,
  allowLocalTargets = config.webhook.allowLocalTargets,
}) {
  const startedAt = Date.now();
  const rawBody = serializeEventBody({
    eventId,
    type: eventType,
    payload,
    createdAt: eventCreatedAt,
  });

  const { headers, signatureHeader, timestampHeader } = buildSignedHeaders({
    rawBody,
    eventId,
    eventType,
    deliveryId,
    attemptNumber,
    secret: signingSecret,
  });

  // Never store secret values in requestHeaders metadata (signature digest only).
  const recordedRequestHeaders = {
    'Content-Type': headers['Content-Type'],
    'User-Agent': headers['User-Agent'],
    'X-HookRelay-Event-Id': headers['X-HookRelay-Event-Id'],
    'X-HookRelay-Event-Type': headers['X-HookRelay-Event-Type'],
    'X-HookRelay-Delivery-Id': headers['X-HookRelay-Delivery-Id'],
    'X-HookRelay-Attempt': headers['X-HookRelay-Attempt'],
    'X-HookRelay-Timestamp': headers['X-HookRelay-Timestamp'],
    'X-HookRelay-Signature': headers['X-HookRelay-Signature'],
  };

  let destination;
  try {
    destination = await resolveAndValidateDestination(rawUrl, { allowLocalTargets });
  } catch (err) {
    return {
      requestUrl: rawUrl,
      requestHeaders: recordedRequestHeaders,
      signatureHeader,
      timestampHeader,
      responseStatus: null,
      responseHeaders: null,
      responseBodySnippet: null,
      responseTruncated: false,
      durationMs: Math.max(0, Date.now() - startedAt),
      errorCode: err.code || 'SSRF_BLOCKED',
      errorMessage: err.message.slice(0, 1000),
    };
  }

  const { url, resolvedAddress, resolvedFamily } = destination;
  const transport = url.protocol === 'https:' ? https : http;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve({
        requestUrl: url.toString(),
        requestHeaders: recordedRequestHeaders,
        signatureHeader,
        timestampHeader,
        durationMs: Math.max(0, Date.now() - startedAt),
        ...result,
      });
    };

    const reqOptions = {
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: `${url.pathname}${url.search}`,
      method: 'POST',
      headers,
      lookup: makePinnedLookup(resolvedAddress, resolvedFamily),
      timeout: timeoutMs,
      ...(url.protocol === 'https:' ? { servername: url.hostname } : {}),
    };

    const req = transport.request(reqOptions, (res) => {
      const status = res.statusCode ?? null;
      const safeHeaders = pickSafeHeaders(res.headers);
      const chunks = [];
      let receivedBytes = 0;
      let truncated = false;

      // Reject 3xx redirects immediately without following
      if (status !== null && status >= 300 && status <= 399) {
        res.destroy();
        finish({
          responseStatus: status,
          responseHeaders: safeHeaders,
          responseBodySnippet: null,
          responseTruncated: false,
          errorCode: 'REDIRECT_BLOCKED',
          errorMessage: `Redirects are disabled for security (received HTTP ${status}).`,
        });
        return;
      }

      res.on('data', (chunk) => {
        if (truncated) return;
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        const remaining = maxResponseBytes - receivedBytes;
        if (buf.length > remaining) {
          chunks.push(buf.subarray(0, Math.max(0, remaining)));
          receivedBytes = maxResponseBytes;
          truncated = true;
          res.destroy();
        } else {
          chunks.push(buf);
          receivedBytes += buf.length;
        }
      });

      const finalizeResponse = () => {
        const snippet = chunks.length > 0 ? Buffer.concat(chunks).toString('utf8') : '';
        const isErrorStatus = status !== null && status >= 400;
        finish({
          responseStatus: status,
          responseHeaders: safeHeaders,
          responseBodySnippet: snippet || null,
          responseTruncated: truncated,
          errorCode: isErrorStatus ? `HTTP_${status}` : null,
          errorMessage: isErrorStatus ? `Receiver responded with HTTP ${status}.` : null,
        });
      };

      res.on('end', finalizeResponse);
      res.on('close', finalizeResponse);
      res.on('error', (err) => {
        if (truncated) {
          finalizeResponse();
          return;
        }
        finish({
          responseStatus: status,
          responseHeaders: safeHeaders,
          responseBodySnippet: chunks.length > 0 ? Buffer.concat(chunks).toString('utf8') : null,
          responseTruncated: truncated,
          errorCode: err.code || 'RESPONSE_ERROR',
          errorMessage: err.message.slice(0, 1000),
        });
      });
    });

    req.setTimeout(timeoutMs, () => {
      const timeoutErr = new Error(`Webhook request timed out after ${timeoutMs}ms.`);
      timeoutErr.code = 'ETIMEDOUT';
      req.destroy(timeoutErr);
    });

    req.on('error', (err) => {
      const code = err.code === 'ETIMEDOUT' ? 'TIMEOUT' : (err.code || 'NETWORK_ERROR');
      finish({
        responseStatus: null,
        responseHeaders: null,
        responseBodySnippet: null,
        responseTruncated: false,
        errorCode: code,
        errorMessage: (err.message || 'Network failure during webhook delivery.').slice(0, 1000),
      });
    });

    req.write(rawBody, 'utf8');
    req.end();
  });
}
