import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '../src/utils/AppError';
import { errorHandler } from '../src/middleware/errorHandler';

const run = (err: unknown) => {
  let status = 0; let body: any;
  const res: any = { status(s: number) { status = s; return this; }, json(b: unknown) { body = b; return this; } };
  const orig = console.error; console.error = () => {};              // the handler logs unexpected errors
  try { errorHandler(err, {} as any, res, () => {}); } finally { console.error = orig; }
  return { status, body };
};

test('AppError → its own status and message', () => {
  assert.deepEqual(run(new AppError('Nope', 418)), { status: 418, body: { success: false, message: 'Nope' } });
});
test('malformed JSON → 400, oversized body → 413', () => {
  assert.equal(run(Object.assign(new SyntaxError('x'), { type: 'entity.parse.failed' })).status, 400);
  assert.equal(run(Object.assign(new Error('x'), { type: 'entity.too.large' })).status, 413);
});
test('MySQL constraint errors map to 4xx instead of 500', () => {
  assert.equal(run(Object.assign(new Error('x'), { code: 'ER_DUP_ENTRY' })).status, 409);
  assert.equal(run(Object.assign(new Error('x'), { code: 'ER_ROW_IS_REFERENCED_2' })).status, 409);
  assert.equal(run(Object.assign(new Error('x'), { code: 'ER_NO_REFERENCED_ROW_2' })).status, 400);
  assert.equal(run(Object.assign(new Error('x'), { code: 'ER_CHECK_CONSTRAINT_VIOLATED' })).status, 400);
});
test('anything else → generic 500 with no internal detail', () => {
  const r = run(new Error('connect ECONNREFUSED 10.0.0.5:3306 password=hunter2'));
  assert.equal(r.status, 500);
  assert.deepEqual(r.body, { success: false, message: 'Internal server error' });
});
