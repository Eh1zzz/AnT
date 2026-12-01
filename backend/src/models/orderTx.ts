import { AppError } from '../utils/AppError';
import type { CartLine } from '../utils/validate';

/** The slice of a mysql2 PoolConnection we use — lets tests pass a fake. */
export interface TxConn {
  beginTransaction(): Promise<void>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
  release(): void;
  execute(sql: string, params?: (string | number | boolean | Date | Buffer | null)[]): Promise<[any, unknown]>;
}

export interface NewOrder {
  userId: number;
  shipping: string;
  reference: string;
  lines: CartLine[];        // already validated + sorted by parseCartItems()
  holdMinutes: number;
}

const quietRollback = (conn: TxConn) => conn.rollback().catch(() => undefined);

/**
 * Creates an order and reserves stock atomically.
 *
 * Everything the old code did outside a transaction (stock check, price lookup) now happens
 * inside it, under row locks (SELECT … FOR UPDATE), so two buyers can't both take the last piece.
 * The conditional UPDATE's affectedRows is checked — if it's not exactly 1 the whole order rolls back.
 * Prices are read from the DB here; the client never supplies a price or total.
 * Pre-order products don't consume stock.
 */
export async function createOrderWithReservation(
  conn: TxConn,
  a: NewOrder,
): Promise<{ orderId: number; total: number }> {
  try {
    await conn.beginTransaction();

    let totalKobo = 0;
    const priced: { variant_id: number; quantity: number; price: number }[] = [];

    for (const { variant_id, quantity } of a.lines) {
      const [rows] = await conn.execute(
        `SELECT pv.stock_quantity, p.base_price, p.is_preorder
           FROM product_variants pv
           JOIN products p ON p.id = pv.product_id
          WHERE pv.id = ?
            FOR UPDATE`,
        [variant_id],
      );
      const v = rows?.[0];
      if (!v) throw new AppError(`Item ${variant_id} no longer exists`, 404);

      if (!v.is_preorder) {
        const [r] = await conn.execute(
          'UPDATE product_variants SET stock_quantity = stock_quantity - ? WHERE id = ? AND stock_quantity >= ?',
          [quantity, variant_id, quantity],
        );
        if (r?.affectedRows !== 1) throw new AppError('Sorry, one of the items just sold out or has too little stock', 409);
      }

      const priceKobo = Math.round(Number(v.base_price) * 100);
      totalKobo += priceKobo * quantity;
      priced.push({ variant_id, quantity, price: priceKobo / 100 });
    }

    const total = totalKobo / 100;
    const [order] = await conn.execute(
      `INSERT INTO orders (user_id, total_amount, payment_reference, shipping_address, expires_at)
       VALUES (?, ?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? MINUTE))`,
      [a.userId, total, a.reference, a.shipping, a.holdMinutes],
    );
    const orderId = Number(order.insertId);

    for (const p of priced) {
      await conn.execute(
        'INSERT INTO order_items (order_id, variant_id, quantity, price_at_purchase) VALUES (?, ?, ?, ?)',
        [orderId, p.variant_id, p.quantity, p.price],
      );
    }

    await conn.commit();
    return { orderId, total };
  } catch (err) {
    await quietRollback(conn);
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * Cancels an order that is still unpaid + pending and puts its stock back.
 * Safe to call repeatedly and from several processes at once: the order row is locked and the
 * status conditions are re-checked inside the transaction. Returns true only if it cancelled.
 */
export async function cancelUnpaidOrder(conn: TxConn, orderId: number): Promise<boolean> {
  try {
    await conn.beginTransaction();

    const [rows] = await conn.execute(
      `SELECT id FROM orders
        WHERE id = ? AND payment_status = 'unpaid' AND order_status = 'pending'
          FOR UPDATE`,
      [orderId],
    );
    if (!rows?.length) {
      await conn.rollback();
      return false;
    }

    await conn.execute(
      `UPDATE product_variants pv
         JOIN order_items oi ON oi.variant_id = pv.id
         JOIN products p ON p.id = pv.product_id
          SET pv.stock_quantity = pv.stock_quantity + oi.quantity
        WHERE oi.order_id = ? AND p.is_preorder = 0`,
      [orderId],
    );
    await conn.execute(
      "UPDATE orders SET order_status = 'cancelled', payment_status = 'failed' WHERE id = ?",
      [orderId],
    );

    await conn.commit();
    return true;
  } catch (err) {
    await quietRollback(conn);
    throw err;
  } finally {
    conn.release();
  }
}
