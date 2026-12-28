import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Tyxter webhook signature helper.
 *
 * Signature payload: `{timestamp}.{raw_body}`
 * Algorithm:         HMAC-SHA256, hex-encoded
 */
export interface VerifyWebhookInput {
  readonly secret: string;
  readonly timestamp: string;
  readonly rawBody: string;
  readonly signature: string;
  /** Reject requests whose timestamp is older than this many seconds (default 5 min). */
  readonly toleranceSeconds?: number;
}

export function verifyWebhookSignature(input: VerifyWebhookInput): boolean {
  // A request without the signature header reaches JavaScript callers as
  // `undefined` or `null`. `Buffer.from` throws on both.
  if (typeof input.signature !== 'string') return false;

  const tolerance = input.toleranceSeconds ?? 300;
  const ts = Number(input.timestamp);
  if (!Number.isFinite(ts)) return false;

  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - ts) > tolerance) return false;

  const expected = Buffer.from(
    createHmac('sha256', input.secret).update(`${input.timestamp}.${input.rawBody}`).digest('hex'),
  );
  // Compare byte lengths, not string lengths: a signature with a non-ASCII
  // character has as many characters as the hex digest but more bytes, and
  // `timingSafeEqual` throws on buffers of different length.
  const provided = Buffer.from(input.signature);
  if (expected.length !== provided.length) return false;
  return timingSafeEqual(expected, provided);
}
