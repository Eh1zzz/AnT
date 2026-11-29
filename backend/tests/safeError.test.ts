import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeError } from '../src/utils/safeError';

test('an axios-shaped error never leaks the Authorization header / secret key', () => {
  const err: any = new Error('Request failed with status code 401 (key sk_live_ABCDEF123456)');
  err.name = 'AxiosError'; err.isAxiosError = true;
  err.config = { url: '/transaction/initialize', method: 'post', headers: { Authorization: 'Bearer sk_live_ABCDEF123456' } };
  err.response = { status: 401, data: { status: false, message: 'Invalid key sk_live_ABCDEF123456' } };
  const out = JSON.stringify(safeError(err));
  assert.ok(!out.includes('sk_live_ABCDEF123456'), 'secret leaked: ' + out);
  assert.ok(!out.includes('Authorization'));
  assert.match(out, /401/);
  assert.match(out, /initialize/);
});

test('mysql-style errors keep the code but drop the SQL text', () => {
  const out: any = safeError(Object.assign(new Error('Duplicate entry'), { code: 'ER_DUP_ENTRY', errno: 1062, sqlState: '23000', sql: "INSERT INTO users … 'secret@x.com'", sqlMessage: "Duplicate entry 'secret@x.com'" }));
  assert.equal(out.code, 'ER_DUP_ENTRY');
  assert.ok(!JSON.stringify(out).includes('secret@x.com'));
});

test('strings, nullish and non-objects are handled; secrets in strings are redacted', () => {
  assert.equal(safeError('boom sk_test_abc123'), 'boom sk_***');
  assert.equal(safeError(undefined), 'undefined');
  assert.equal(safeError(42), '42');
});
