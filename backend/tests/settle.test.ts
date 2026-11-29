import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '../src/utils/AppError';
import { settleOrderWith, type OrderRow, type SettleDeps } from '../src/services/settle';

function harness(order: Partial<OrderRow> | null, tx: { status: string; amount: number; currency: string }, opts: { markPaidRows?: number; lateRows?: number } = {}) {
  const calls: string[] = [];
  const logs: { level: string; msg: string }[] = [];
  let row: OrderRow | null = order && { id: 1, user_id: 7, total_amount: '65000.00', payment_status: 'unpaid', order_status: 'pending', payment_reference: 'REF', ...order };
  const deps: SettleDeps = {
    findByReference: async () => row,
    fetchTransaction: async () => { calls.push('fetch'); return tx; },
    markPaid: async () => { calls.push('markPaid'); const n = opts.markPaidRows ?? 1; if (n && row) row = { ...row, payment_status: 'paid', order_status: 'processing' }; return { affectedRows: n }; },
    markLatePayment: async () => { calls.push('late'); const n = opts.lateRows ?? 0; if (n && row) row = { ...row, payment_status: 'paid' }; return { affectedRows: n }; },
    log: { info: (...a) => logs.push({ level: 'info', msg: String(a[0]) }), error: (...a) => logs.push({ level: 'error', msg: String(a[0]) }) },
  };
  return { deps, calls, logs, get row() { return row; } };
}

test('genuine successful payment for the exact amount marks the order paid', async () => {
  const h = harness({}, { status: 'success', amount: 6_500_000, currency: 'NGN' });
  const out = await settleOrderWith(h.deps, 'REF');
  assert.deepEqual(h.calls, ['fetch', 'markPaid']);
  assert.equal(out.payment_status, 'paid');
});

test('idempotent: an already-paid order is returned without calling Paystack again', async () => {
  const h = harness({ payment_status: 'paid', order_status: 'shipped' }, { status: 'success', amount: 6_500_000, currency: 'NGN' });
  const out = await settleOrderWith(h.deps, 'REF');
  assert.deepEqual(h.calls, []);
  assert.equal(out.order_status, 'shipped');          // a duplicate webhook can't regress a shipped order
});

test('paying less than the order total is refused (amount mismatch → 409)', async () => {
  const h = harness({}, { status: 'success', amount: 950_000, currency: 'NGN' });
  await assert.rejects(() => settleOrderWith(h.deps, 'REF'), (e: unknown) => e instanceof AppError && e.statusCode === 409);
  assert.ok(!h.calls.includes('markPaid'));
});

test('wrong currency is refused', async () => {
  const h = harness({}, { status: 'success', amount: 6_500_000, currency: 'USD' });
  await assert.rejects(() => settleOrderWith(h.deps, 'REF'), (e: unknown) => e instanceof AppError && e.statusCode === 409);
});

test('pending / abandoned / failed transactions are not settled', async () => {
  for (const status of ['abandoned', 'failed', 'ongoing', 'pending']) {
    const h = harness({}, { status, amount: 6_500_000, currency: 'NGN' });
    const out = await settleOrderWith(h.deps, 'REF');
    assert.equal(out.payment_status, 'unpaid');
    assert.ok(!h.calls.includes('markPaid'));
  }
});

test('unknown reference → 404', async () => {
  const h = harness(null, { status: 'success', amount: 1, currency: 'NGN' });
  await assert.rejects(() => settleOrderWith(h.deps, 'NOPE'), (e: unknown) => e instanceof AppError && e.statusCode === 404);
});

test('payment arriving for an order already released by the expiry job is flagged, not silently lost', async () => {
  const h = harness({ payment_status: 'failed', order_status: 'cancelled' }, { status: 'success', amount: 6_500_000, currency: 'NGN' }, { markPaidRows: 0, lateRows: 1 });
  const out = await settleOrderWith(h.deps, 'REF');
  assert.deepEqual(h.calls, ['fetch', 'markPaid', 'late']);
  assert.equal(out.payment_status, 'paid');
  assert.equal(out.order_status, 'cancelled');         // paid + cancelled = needs a human
  assert.ok(h.logs.some((l) => l.level === 'error' && /LATE PAYMENT/.test(l.msg)));
});

test('if even the late-payment flag cannot be written, an error is logged', async () => {
  const h = harness({}, { status: 'success', amount: 6_500_000, currency: 'NGN' }, { markPaidRows: 0, lateRows: 0 });
  await settleOrderWith(h.deps, 'REF');
  assert.ok(h.logs.some((l) => l.level === 'error' && /PAID BUT ORDER NOT UPDATED/.test(l.msg)));
});
