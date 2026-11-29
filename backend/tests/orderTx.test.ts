import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '../src/utils/AppError';
import { createOrderWithReservation, cancelUnpaidOrder, type TxConn } from '../src/models/orderTx';

/**
 * In-memory stand-in for MySQL that understands exactly the statements orderTx.ts issues.
 * It verifies control flow (locking order, affectedRows checks, rollback, restock) — NOT the SQL itself,
 * which still needs a run against a real MySQL (see README notes).
 */
class FakeDb {
  products = new Map<number, { price: number; pre: boolean }>();
  variants = new Map<number, { product_id: number; stock: number }>();
  orders: { id: number; user_id: number; total: number; reference: string; shipping: string; hold: number; payment_status: string; order_status: string }[] = [];
  items: { order_id: number; variant_id: number; quantity: number; price: number }[] = [];
  raceOnUpdate = false;          // simulate someone else taking the stock between check and update
  conns: FakeConn[] = [];
  private seq = 100;
  state() { return { v: [...this.variants], o: this.orders, i: this.items }; }
  restore(s: ReturnType<FakeDb['state']>) { this.variants = new Map(s.v); this.orders = s.o; this.items = s.i; }
  conn() { const c = new FakeConn(this); this.conns.push(c); return c; }
  nextId() { return ++this.seq; }
}
class FakeConn implements TxConn {
  released = false; committed = false; rolledBack = false; private snap?: string;
  constructor(private db: FakeDb) {}
  async beginTransaction() { this.snap = JSON.stringify(this.db.state()); }
  async commit() { this.committed = true; this.snap = undefined; }
  async rollback() { this.rolledBack = true; if (this.snap) this.db.restore(JSON.parse(this.snap)); this.snap = undefined; }
  release() { this.released = true; }
  async execute(sql: string, p: unknown[] = []): Promise<[any, unknown]> {
    const q = sql.replace(/\s+/g, ' ').trim(); const db = this.db;
    if (q.startsWith('SELECT pv.stock_quantity') && q.includes('FOR UPDATE')) {
      const v = db.variants.get(Number(p[0])); if (!v) return [[], null];
      const pr = db.products.get(v.product_id)!;
      return [[{ stock_quantity: v.stock, base_price: pr.price.toFixed(2), is_preorder: pr.pre ? 1 : 0 }], null];
    }
    if (q.startsWith('UPDATE product_variants SET stock_quantity = stock_quantity - ?')) {
      const [qty, id, min] = p as number[]; const v = db.variants.get(id);
      if (db.raceOnUpdate || !v || v.stock < min) return [{ affectedRows: 0 }, null];
      v.stock -= qty; return [{ affectedRows: 1 }, null];
    }
    if (q.startsWith('INSERT INTO orders')) {
      const [user_id, total, reference, shipping, hold] = p as [number, number, string, string, number];
      const id = db.nextId(); db.orders.push({ id, user_id, total, reference, shipping, hold, payment_status: 'unpaid', order_status: 'pending' });
      return [{ insertId: id, affectedRows: 1 }, null];
    }
    if (q.startsWith('INSERT INTO order_items')) {
      const [order_id, variant_id, quantity, price] = p as number[]; db.items.push({ order_id, variant_id, quantity, price }); return [{ affectedRows: 1 }, null];
    }
    if (q.startsWith('SELECT id FROM orders WHERE id = ?') && q.includes('FOR UPDATE')) {
      const o = db.orders.find((x) => x.id === p[0] && x.payment_status === 'unpaid' && x.order_status === 'pending'); return [o ? [{ id: o.id }] : [], null];
    }
    if (q.startsWith('UPDATE product_variants pv JOIN order_items oi')) {
      for (const it of db.items.filter((i) => i.order_id === p[0])) { const v = db.variants.get(it.variant_id)!; if (!db.products.get(v.product_id)!.pre) v.stock += it.quantity; }
      return [{ affectedRows: 1 }, null];
    }
    if (q.startsWith("UPDATE orders SET order_status = 'cancelled'")) {
      const o = db.orders.find((x) => x.id === p[0])!; o.order_status = 'cancelled'; o.payment_status = 'failed'; return [{ affectedRows: 1 }, null];
    }
    throw new Error('FakeDb: unexpected SQL → ' + q);
  }
}
const seed = () => {
  const db = new FakeDb();
  db.products.set(1, { price: 47500, pre: false }); db.products.set(2, { price: 18500, pre: false }); db.products.set(3, { price: 65000, pre: true });
  db.variants.set(10, { product_id: 1, stock: 5 }); db.variants.set(20, { product_id: 2, stock: 10 }); db.variants.set(30, { product_id: 3, stock: 0 });
  return db;
};
const args = (lines: { variant_id: number; quantity: number }[]) => ({ userId: 7, shipping: 'Ada, 0801 — 14 St, Lagos, Lagos', reference: 'ANT-REF-1', lines, holdMinutes: 30 });
const status = (code: number) => (e: unknown) => e instanceof AppError && e.statusCode === code;

test('happy path: total is priced from the DB, stock is reserved, transaction committed, connection released', async () => {
  const db = seed(); const c = db.conn();
  const r = await createOrderWithReservation(c, args([{ variant_id: 10, quantity: 2 }, { variant_id: 20, quantity: 1 }]));
  assert.equal(r.total, 47500 * 2 + 18500);
  assert.equal(db.variants.get(10)!.stock, 3); assert.equal(db.variants.get(20)!.stock, 9);
  assert.equal(db.orders.length, 1); assert.equal(db.orders[0].hold, 30);
  assert.deepEqual(db.items.map((i) => [i.variant_id, i.quantity, i.price]), [[10, 2, 47500], [20, 1, 18500]]);
  assert.ok(c.committed && c.released && !c.rolledBack);
});

test('insufficient stock on a later line rolls back EVERYTHING (earlier reservations are undone)', async () => {
  const db = seed(); const c = db.conn();
  await assert.rejects(() => createOrderWithReservation(c, args([{ variant_id: 10, quantity: 2 }, { variant_id: 20, quantity: 11 }])), status(409));
  assert.equal(db.variants.get(10)!.stock, 5); assert.equal(db.variants.get(20)!.stock, 10);
  assert.equal(db.orders.length, 0); assert.equal(db.items.length, 0);
  assert.ok(c.rolledBack && c.released && !c.committed);
});

test('regression: the conditional UPDATE losing a race (affectedRows 0) now aborts the order instead of overselling', async () => {
  const db = seed(); db.raceOnUpdate = true; const c = db.conn();
  await assert.rejects(() => createOrderWithReservation(c, args([{ variant_id: 10, quantity: 1 }])), status(409));
  assert.equal(db.orders.length, 0); assert.ok(c.rolledBack);
});

test('pre-order products can be ordered beyond stock and do not consume stock', async () => {
  const db = seed(); const c = db.conn();
  const r = await createOrderWithReservation(c, args([{ variant_id: 30, quantity: 3 }]));
  assert.equal(r.total, 195000); assert.equal(db.variants.get(30)!.stock, 0); assert.ok(c.committed);
});

test('unknown variant → 404 and nothing is written', async () => {
  const db = seed(); const c = db.conn();
  await assert.rejects(() => createOrderWithReservation(c, args([{ variant_id: 999, quantity: 1 }])), status(404));
  assert.equal(db.orders.length, 0); assert.ok(c.released);
});

test('cancelUnpaidOrder restores reserved stock once; calling it again is a no-op', async () => {
  const db = seed();
  const { orderId } = await createOrderWithReservation(db.conn(), args([{ variant_id: 10, quantity: 2 }, { variant_id: 30, quantity: 1 }]));
  assert.equal(db.variants.get(10)!.stock, 3);
  assert.equal(await cancelUnpaidOrder(db.conn(), orderId), true);
  assert.equal(db.variants.get(10)!.stock, 5); assert.equal(db.variants.get(30)!.stock, 0);
  assert.deepEqual([db.orders[0].order_status, db.orders[0].payment_status], ['cancelled', 'failed']);
  assert.equal(await cancelUnpaidOrder(db.conn(), orderId), false);
  assert.equal(db.variants.get(10)!.stock, 5);              // not restocked twice
});

test('a paid order can never be cancelled/restocked by the expiry job', async () => {
  const db = seed();
  const { orderId } = await createOrderWithReservation(db.conn(), args([{ variant_id: 10, quantity: 2 }]));
  db.orders[0].payment_status = 'paid'; db.orders[0].order_status = 'processing';
  const c = db.conn();
  assert.equal(await cancelUnpaidOrder(c, orderId), false);
  assert.equal(db.variants.get(10)!.stock, 3); assert.ok(c.released);
});
