import { OrderModel } from '../models/Order';
import { fetchTransaction } from '../utils/paystack';
import { logger } from '../utils/logger';
import { settleOrderWith } from './settle';

/** Production wiring of settleOrderWith(). */
export const settleOrder = (reference: string) =>
  settleOrderWith(
    {
      findByReference: OrderModel.findByReference,
      fetchTransaction,
      markPaid: OrderModel.markPaid,
      markLatePayment: OrderModel.markLatePayment,
      log: logger,
    },
    reference,
  );
