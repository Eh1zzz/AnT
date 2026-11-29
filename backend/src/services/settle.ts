import { AppError } from '../utils/AppError';

/** Dependency-injected so the money logic can be unit-tested without a DB or network. */
export interface OrderRow {
  id: number; user_id: number; total_amount: number | string;
  payment_status: 'unpaid' | 'paid' | 'failed'; order_status: string;
  payment_reference?: string | null;
}
export interface SettleDeps {
  findByReference(ref: string): Promise<OrderRow | null>;
  fetchTransaction(ref: string): Promise<{ status: string; amount: number; currency: string }>;
  markPaid(ref: string): Promise<{ affectedRows: number }>;
  markLatePayment(ref: string): Promise<{ affectedRows: number }>;
  log: { info(...a: unknown[]): void; error(...a: unknown[]): void };
}

/**
 * Single place that decides whether an order is paid. Used by BOTH the webhook and the
 * verify endpoint, so the confirmation page never depends on webhook timing.
 *  - asks Paystack directly (server-to-server) — never trusts the client or the webhook body
 *  - checks currency AND amount against OUR order total
 *  - idempotent: already-paid orders return immediately
 */
export async function settleOrderWith(d: SettleDeps, reference: string): Promise<OrderRow> {
  const order = await d.findByReference(reference);
  if (!order) throw new AppError('Unknown payment reference', 404);
  if (order.payment_status === 'paid') return order;

  const tx = await d.fetchTransaction(reference);
  if (tx.status !== 'success') return order;                      // pending / abandoned / failed: nothing to settle

  const expectedKobo = Math.round(Number(order.total_amount) * 100);
  if (tx.currency !== 'NGN' || tx.amount !== expectedKobo) {
    d.log.error('Payment amount/currency mismatch', { reference, expectedKobo, receivedKobo: tx.amount, currency: tx.currency });
    throw new AppError('Payment amount mismatch', 409);
  }

  const res = await d.markPaid(reference);
  if (res.affectedRows === 0) {
    // Not unpaid+pending any more — typically the expiry job released it before the customer paid.
    const late = await d.markLatePayment(reference);
    d.log.error(
      late.affectedRows
        ? 'LATE PAYMENT on a released order: refund or re-stock + fulfil manually'
        : 'PAID BUT ORDER NOT UPDATED: investigate manually',
      { reference },
    );
  } else {
    d.log.info('Order marked paid', reference);
  }
  return (await d.findByReference(reference)) ?? order;
}
