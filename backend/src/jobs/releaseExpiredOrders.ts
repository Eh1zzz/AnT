import { OrderModel } from '../models/Order';
import { logger } from '../utils/logger';
import { safeError } from '../utils/safeError';

/** Cancels unpaid orders whose hold has expired and puts their stock back. Safe to run on several instances. */
export async function releaseExpiredOrders(batch = 50): Promise<number> {
  const ids = await OrderModel.findExpiredUnpaidIds(batch);
  let released = 0;
  for (const id of ids) {
    try {
      if (await OrderModel.cancelUnpaid(id)) released++;
    } catch (err) {
      logger.error(`Could not release order ${id}`, safeError(err));
    }
  }
  if (released) logger.info(`Released ${released} expired unpaid order(s) back to stock`);
  return released;
}

export function startReleaseJob(intervalMs = 5 * 60_000): NodeJS.Timeout {
  const run = () => releaseExpiredOrders().catch((err) => logger.error('Release job failed', safeError(err)));
  void run();
  const timer = setInterval(run, intervalMs);
  timer.unref();                      // never keep the process alive just for this
  return timer;
}
