/**
 * HMAC SHA-256 webhook request signing and constant-time verification.
 *
 * Signed payload format: `${timestamp}.${rawBody}`
 * Signature header format: `t=${timestamp},v1=${hexDigest}`
 */
import crypto from 'crypto';

export function computeSignature(rawBody, timestamp, secret) {
  const payload = `${timestamp}.${rawBody}`;
  return crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
}

export function buildSignatureHeader(rawBody, timestamp, secret) {
  const digest = computeSignature(rawBody, timestamp, secret);
  return {
    digest,
    signatureHeader: `t=${timestamp},v1=${digest}`,
    timestampHeader: String(timestamp),
  };
}

export function buildSignedHeaders({
  rawBody,
  eventId,
  eventType,
  deliveryId,
  attemptNumber,
  secret,
  timestamp = Math.floor(Date.now() / 1000),
}) {
  const { signatureHeader, timestampHeader } = buildSignatureHeader(rawBody, timestamp, secret);

  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(Buffer.byteLength(rawBody, 'utf8')),
    'User-Agent': 'HookRelay/1.0',
    'X-HookRelay-Event-Id': String(eventId),
    'X-HookRelay-Event-Type': String(eventType),
    'X-HookRelay-Delivery-Id': String(deliveryId),
    'X-HookRelay-Attempt': String(attemptNumber),
    'X-HookRelay-Timestamp': timestampHeader,
    'X-HookRelay-Signature': signatureHeader,
  };

  return {
    headers,
    signatureHeader,
    timestampHeader,
  };
}

/**
 * Verifies an incoming HookRelay webhook signature using constant-time comparison.
 * Receivers can use this exact algorithm to validate authenticity and replay tolerance.
 */
export function verifyWebhookSignature({
  rawBody,
  signatureHeader,
  timestampHeader,
  secret,
  toleranceSeconds = 300,
  nowSeconds = Math.floor(Date.now() / 1000),
}) {
  if (!secret || typeof rawBody !== 'string' || !signatureHeader) {
    return { valid: false, reason: 'Missing required signature parameters.' };
  }

  const parts = Object.fromEntries(
    String(signatureHeader)
      .split(',')
      .map((segment) => {
        const idx = segment.indexOf('=');
        return idx > 0 ? [segment.slice(0, idx).trim(), segment.slice(idx + 1).trim()] : ['', ''];
      })
      .filter(([k]) => Boolean(k))
  );

  const timestampStr = parts.t || String(timestampHeader || '');
  const receivedDigest = parts.v1;

  if (!timestampStr || !receivedDigest || !/^\d+$/.test(timestampStr)) {
    return { valid: false, reason: 'Malformed signature header.' };
  }

  const ts = Number.parseInt(timestampStr, 10);
  if (toleranceSeconds > 0 && Math.abs(nowSeconds - ts) > toleranceSeconds) {
    return { valid: false, reason: 'Timestamp outside allowed replay tolerance.' };
  }

  const expectedDigest = computeSignature(rawBody, ts, secret);
  const expectedBuf = Buffer.from(expectedDigest, 'hex');
  const receivedBuf = Buffer.from(receivedDigest, 'hex');

  if (expectedBuf.length !== receivedBuf.length || expectedBuf.length === 0) {
    return { valid: false, reason: 'Signature length mismatch.' };
  }

  const match = crypto.timingSafeEqual(expectedBuf, receivedBuf);
  return match ? { valid: true } : { valid: false, reason: 'Signature mismatch.' };
}
