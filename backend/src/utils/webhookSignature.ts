import crypto from 'crypto';

/**
 * Verifies a Paystack webhook signature.
 * IMPORTANT: `raw` must be the exact bytes Paystack sent (express.raw() Buffer),
 * not JSON.stringify(parsedBody) — re-serialising never reproduces the original bytes.
 */
export function verifyWebhookSignature(raw: Buffer, signature: string | undefined, secret: string): boolean {
  // An empty secret would let anyone forge a "valid" HMAC, so treat it as a hard failure.
  if (!secret || !signature || !Buffer.isBuffer(raw)) return false;
  if (!/^[0-9a-f]{128}$/i.test(signature)) return false;            // sha512 hex digest = 128 chars
  const expected = crypto.createHmac('sha512', secret).update(raw).digest();
  const given    = Buffer.from(signature, 'hex');
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}
