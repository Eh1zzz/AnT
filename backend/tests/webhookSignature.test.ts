import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { verifyWebhookSignature } from '../src/utils/webhookSignature';

const SECRET = 'sk_test_unit_test_secret';
const payload = '{"event":"charge.success","data":{"reference":"ANT-123","amount":4750000}}';
const sign = (body: string | Buffer, secret = SECRET) => crypto.createHmac('sha512', secret).update(body).digest('hex');

test('accepts a genuine Paystack signature over the raw bytes', () => {
  assert.equal(verifyWebhookSignature(Buffer.from(payload), sign(payload), SECRET), true);
});

test('regression: hashing JSON.stringify(Buffer) (the old bug) never validates', () => {
  const raw = Buffer.from(payload);
  const oldBehaviour = sign(JSON.stringify(raw));
  assert.notEqual(oldBehaviour, sign(payload));
  assert.equal(verifyWebhookSignature(raw, sign(payload), SECRET), true);   // the correct path still works
});

test('rejects a tampered body, wrong secret, missing / malformed signature', () => {
  const raw = Buffer.from(payload);
  assert.equal(verifyWebhookSignature(Buffer.from(payload.replace('4750000', '100')), sign(payload), SECRET), false);
  assert.equal(verifyWebhookSignature(raw, sign(payload, 'another_secret'), SECRET), false);
  assert.equal(verifyWebhookSignature(raw, undefined, SECRET), false);
  assert.equal(verifyWebhookSignature(raw, '', SECRET), false);
  assert.equal(verifyWebhookSignature(raw, 'not-hex', SECRET), false);
  assert.equal(verifyWebhookSignature(raw, sign(payload).slice(0, 100), SECRET), false);
});

test('an empty secret can never validate (otherwise anyone could forge an HMAC with an empty key)', () => {
  assert.equal(verifyWebhookSignature(Buffer.from(payload), sign(payload, ''), ''), false);
});

test('a non-Buffer body is refused', () => {
  assert.equal(verifyWebhookSignature(JSON.parse(payload) as any, sign(payload), SECRET), false);
});
