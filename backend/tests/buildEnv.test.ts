import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEnv } from '../src/config/buildEnv';

const GOOD_SECRET = 'x'.repeat(48);
const base = { JWT_SECRET: GOOD_SECRET, DB_PASSWORD: 'pw' };

test('boots with a real JWT secret and sensible local defaults', () => {
  const { env, warnings } = buildEnv(base);
  assert.equal(env.port, 4000); assert.equal(env.clientUrl, 'http://localhost:5173'); assert.equal(env.trustProxy, 0); assert.equal(env.orderHoldMinutes, 30);
  assert.ok(warnings.some((w) => /PAYSTACK_SECRET_KEY/.test(w)));
});

test('regression: a missing JWT_SECRET stops the server (no public fallback string)', () => {
  assert.throws(() => buildEnv({}), /JWT_SECRET/);
  assert.throws(() => buildEnv({ JWT_SECRET: '' }), /JWT_SECRET/);
  assert.throws(() => buildEnv({ JWT_SECRET: '   ' }), /JWT_SECRET/);
});

test('short and placeholder secrets are rejected, including the old built-in fallback', () => {
  assert.throws(() => buildEnv({ JWT_SECRET: 'short' }), /at least 32/);
  assert.throws(() => buildEnv({ JWT_SECRET: 'dev-secret-change-this-dev-secret-change-this' }), /placeholder/);
  assert.throws(() => buildEnv({ JWT_SECRET: 'change_this_to_a_64_char_random_secret_xxxxxxxx' }), /placeholder/);
});

test('production demands CLIENT_URL, a Paystack key and a DB password; warns about root and http', () => {
  const prod = { ...base, NODE_ENV: 'production' };
  assert.throws(() => buildEnv({ ...prod, PAYSTACK_SECRET_KEY: 'sk_live_x' }), /CLIENT_URL/);
  assert.throws(() => buildEnv({ ...prod, CLIENT_URL: 'https://shop.example.com' }), /PAYSTACK_SECRET_KEY/);
  assert.throws(() => buildEnv({ ...prod, CLIENT_URL: 'https://shop.example.com', PAYSTACK_SECRET_KEY: 'sk_live_x', DB_PASSWORD: '' }), /DB_PASSWORD/);
  const { env, warnings } = buildEnv({ ...prod, CLIENT_URL: 'https://shop.example.com/', PAYSTACK_SECRET_KEY: 'sk_live_x' });
  assert.equal(env.clientUrl, 'https://shop.example.com');       // normalised to a bare origin so CORS matches exactly
  assert.equal(env.trustProxy, 1);
  assert.ok(warnings.some((w) => /root/.test(w)));
  assert.ok(buildEnv({ ...prod, CLIENT_URL: 'http://shop.example.com', PAYSTACK_SECRET_KEY: 'sk_live_x', DB_USER: 'ant_app' }).warnings.some((w) => /https/.test(w)));
});

test('numeric settings are validated', () => {
  assert.throws(() => buildEnv({ ...base, PORT: 'abc' }), /PORT/);
  assert.throws(() => buildEnv({ ...base, ORDER_HOLD_MINUTES: '2' }), /ORDER_HOLD_MINUTES/);
  assert.equal(buildEnv({ ...base, ORDER_HOLD_MINUTES: '45', TRUST_PROXY: '2' }).env.orderHoldMinutes, 45);
  assert.throws(() => buildEnv({ ...base, CLIENT_URL: 'not a url' }), /CLIENT_URL/);
});
