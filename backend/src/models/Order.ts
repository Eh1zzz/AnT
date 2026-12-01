import { pool, query, queryOne, execute } from '../config/db';
import { createOrderWithReservation, cancelUnpaidOrder } from './orderTx';
import type { CartLine } from '../utils/validate';
import type { PoolConnection } from 'mysql2/promise';

export interface Order {
  id: number; user_id: number; total_amount: number;
  order_status: 'pending'|'processing'|'shipped'|'delivered'|'cancelled';
  payment_status: 'unpaid'|'paid'|'failed';
  payment_reference?: string; shipping_address: string; created_at: string;
  expires_at?: string | null;
  items?: OrderItem[];
}
export interface OrderItem {
  id: number; order_id: number; variant_id: number;
  quantity: number; price_at_purchase: number;
  variant_sku?: string; product_name?: string; size?: string; color?: string;
}

export const OrderModel = {
  /** Validates stock, prices the cart from the DB and reserves stock — all in one transaction. */
  create: async (userId: number, shipping: string, reference: string, lines: CartLine[], holdMinutes: number) =>
    createOrderWithReservation(await pool.getConnection(), { userId, shipping, reference, lines, holdMinutes }),

  /** Cancels an unpaid+pending order and restores its stock. Returns false if it was no longer cancellable. */
  cancelUnpaid: async (orderId: number) => cancelUnpaidOrder(await pool.getConnection(), orderId),

  cancelUnpaidByReference: async (reference: string) => {
    const order = await OrderModel.findByReference(reference);
    return order ? OrderModel.cancelUnpaid(order.id) : false;
  },

  /** Orders that are holding stock but haven't been paid yet (used to cap abuse per account). */
  countOpenForUser: async (userId: number): Promise<number> => {
    const row = await queryOne<{ n: number | string }>(
      "SELECT COUNT(*) AS n FROM orders WHERE user_id = ? AND payment_status = 'unpaid' AND order_status = 'pending'",
      [userId],
    );
    return Number(row?.n ?? 0);
  },

  findExpiredUnpaidIds: async (limit = 50): Promise<number[]> => {
    const n = Math.max(1, Math.min(500, Math.trunc(limit)));      // integer, inlined (LIMIT ? is unreliable with prepared statements)
    const rows = await query<{ id: number }>(
      `SELECT id FROM orders
        WHERE payment_status = 'unpaid' AND order_status = 'pending'
          AND expires_at IS NOT NULL AND expires_at < UTC_TIMESTAMP()
        ORDER BY id LIMIT ${n}`,
    );
    return rows.map((r) => r.id);
  },

  findByReference: (ref: string) =>
    queryOne<Order>('SELECT * FROM orders WHERE payment_reference = ?', [ref]),

  findByUser: (userId: number) =>
    query<Order>('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC', [userId]),

  findById: (id: number) =>
    queryOne<Order>('SELECT * FROM orders WHERE id = ?', [id]),

  getItems: (orderId: number) =>
    query<OrderItem>(
      `SELECT oi.*, pv.sku AS variant_sku, pv.size, pv.color, p.name AS product_name
       FROM order_items oi
       JOIN product_variants pv ON oi.variant_id = pv.id
       JOIN products p ON pv.product_id = p.id
       WHERE oi.order_id = ?`,
      [orderId],
    ),

  /** Guarded: only moves unpaid+pending → paid+processing, so a late/duplicate webhook can't regress a shipped order. */
  markPaid: (reference: string) =>
    execute(
      `UPDATE orders SET payment_status = 'paid', order_status = 'processing'
        WHERE payment_reference = ? AND payment_status = 'unpaid' AND order_status = 'pending'`,
      [reference],
    ),

  /** A successful charge arrived for an order we had already released: flag it (paid + cancelled) for manual action. */
  markLatePayment: (reference: string) =>
    execute(
      `UPDATE orders SET payment_status = 'paid'
        WHERE payment_reference = ? AND payment_status = 'failed' AND order_status = 'cancelled'`,
      [reference],
    ),

  updateStatus: (id: number, status: Order['order_status']) =>
    execute('UPDATE orders SET order_status = ? WHERE id = ?', [status, id]),
};
