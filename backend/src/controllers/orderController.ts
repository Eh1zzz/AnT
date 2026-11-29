import { Request, Response, NextFunction } from 'express';
import { OrderModel }    from '../models/Order';
import { UserModel }     from '../models/User';
import { AppError }      from '../middleware/errorHandler';
import { initializePayment, validateWebhookSignature, generateReference } from '../utils/paystack';
import { settleOrder }   from '../services/payments';
import { parseCartItems, parseShipping } from '../utils/validate';
import { safeError }     from '../utils/safeError';
import { env }           from '../config/env';
import { logger }        from '../utils/logger';

const MAX_OPEN_ORDERS = 5;   // unpaid orders hold stock; cap how many one account can hold at once

export const orderController = {
  /** POST /api/orders/initiate — validates the cart, reserves stock, returns the Paystack checkout URL */
  async initiate(req: Request, res: Response, next: NextFunction) {
    try {
      const lines    = parseCartItems(req.body?.items);
      const shipping = parseShipping(req.body);

      const user = await UserModel.findById(req.user!.id);
      if (!user) throw new AppError('Account not found. Please sign in again.', 401);

      if ((await OrderModel.countOpenForUser(user.id)) >= MAX_OPEN_ORDERS)
        throw new AppError('You have several unpaid orders in progress. Complete payment, or wait a few minutes, then try again.', 429);

      const reference = generateReference();
      // Prices + totals come from the database inside the transaction; nothing numeric is taken from the client.
      const { orderId, total } = await OrderModel.create(user.id, shipping, reference, lines, env.orderHoldMinutes);

      let checkoutUrl: string;
      try {
        const ps = await initializePayment({
          email:        user.email,
          amount:       Math.round(total * 100),   // kobo
          currency:     'NGN',
          reference,
          callback_url: `${env.clientUrl}/order-confirmation?ref=${reference}`,
          metadata:     { order_id: orderId, user_id: user.id },
        });
        checkoutUrl = ps.authorization_url;
      } catch (err) {
        logger.error('Paystack initialize failed', safeError(err));
        await OrderModel.cancelUnpaid(orderId).catch((e) => logger.error('Could not release stock after failed init', safeError(e)));
        if (err instanceof AppError) throw err;
        throw new AppError('Could not start payment. Please try again.', 502);
      }

      res.status(201).json({
        success: true,
        data: { order_id: orderId, reference, total_amount: total, authorization_url: checkoutUrl },
      });
    } catch (err) { next(err); }
  },

  /** GET /api/orders — the signed-in user's own orders */
  async myOrders(req: Request, res: Response, next: NextFunction) {
    try {
      const orders = await OrderModel.findByUser(req.user!.id);
      const enriched = await Promise.all(orders.map(async (o) => ({ ...o, items: await OrderModel.getItems(o.id) })));
      res.json({ success: true, data: enriched });
    } catch (err) { next(err); }
  },

  /** GET /api/orders/:id */
  async getOne(req: Request, res: Response, next: NextFunction) {
    try {
      const order = await OrderModel.findById(parseInt(req.params.id, 10));
      if (!order) throw new AppError('Order not found', 404);
      if (order.user_id !== req.user!.id && req.user!.role !== 'admin')
        throw new AppError('Forbidden', 403);
      const items = await OrderModel.getItems(order.id);
      res.json({ success: true, data: { ...order, items } });
    } catch (err) { next(err); }
  },

  /**
   * POST /api/orders/webhook — Paystack calls this (server → server).
   * req.body is a raw Buffer here (see server.ts), which is what the signature is computed over.
   */
  async webhook(req: Request, res: Response) {
    const raw = req.body as unknown;
    const signature = req.headers['x-paystack-signature'] as string | undefined;
    if (!Buffer.isBuffer(raw) || !validateWebhookSignature(raw, signature)) {
      res.sendStatus(401);
      return;
    }

    let event: { event?: string; data?: { reference?: unknown } };
    try { event = JSON.parse(raw.toString('utf8')); } catch { res.sendStatus(400); return; }

    const reference = event?.data?.reference;
    if (typeof reference !== 'string') { res.sendStatus(200); return; }   // an event we don't act on

    try {
      logger.info('Paystack webhook:', event.event, reference);
      if (event.event === 'charge.success') await settleOrder(reference);
      else if (event.event === 'charge.failed') await OrderModel.cancelUnpaidByReference(reference);
      res.sendStatus(200);
    } catch (err) {
      logger.error('Webhook processing failed', safeError(err));
      // 4xx-style problems (e.g. amount mismatch) are permanent: retrying won't help, we've logged them.
      // Anything else is transient: answer 5xx so Paystack retries instead of the payment being lost.
      res.sendStatus(err instanceof AppError && err.statusCode < 500 ? 200 : 500);
    }
  },

  /**
   * GET /api/orders/verify/:reference — the confirmation page polls this.
   * If the order is still unpaid it reconciles with Paystack right now, so the page doesn't depend on webhook timing.
   */
  async verify(req: Request, res: Response, next: NextFunction) {
    try {
      let order = await OrderModel.findByReference(req.params.reference);
      if (!order || order.user_id !== req.user!.id) throw new AppError('Order not found', 404);

      if (order.payment_status === 'unpaid') {
        try { order = (await settleOrder(req.params.reference)) as typeof order; }
        catch (err) { logger.warn('verify: could not reconcile yet', safeError(err)); }
      }
      const items = await OrderModel.getItems(order.id);
      res.json({ success: true, data: { ...order, items } });
    } catch (err) { next(err); }
  },
};
