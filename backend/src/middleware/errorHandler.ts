import { Request, Response, NextFunction } from 'express';
import { logger } from '../utils/logger';
import { safeError } from '../utils/safeError';
import { AppError } from '../utils/AppError';

export { AppError };   // kept here so existing `import { AppError } from '../middleware/errorHandler'` still works

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ success: false, message: err.message });
    return;
  }

  const e = err as { type?: string; code?: string } | null;
  // Body-parser problems are the client's fault, not a 500
  if (e?.type === 'entity.parse.failed') { res.status(400).json({ success: false, message: 'Malformed JSON body' }); return; }
  if (e?.type === 'entity.too.large')    { res.status(413).json({ success: false, message: 'Request body too large' }); return; }
  // MySQL constraint errors → meaningful status codes instead of a generic 500
  if (e?.code === 'ER_DUP_ENTRY')            { res.status(409).json({ success: false, message: 'That value already exists' }); return; }
  if (e?.code === 'ER_ROW_IS_REFERENCED_2')  { res.status(409).json({ success: false, message: 'This record is in use (for example, it has orders) and cannot be deleted' }); return; }
  if (e?.code === 'ER_NO_REFERENCED_ROW_2')  { res.status(400).json({ success: false, message: 'A related record does not exist' }); return; }
  if (e?.code === 'ER_CHECK_CONSTRAINT_VIOLATED' || e?.code === 'ER_TRUNCATED_WRONG_VALUE_FOR_FIELD' || e?.code === 'WARN_DATA_TRUNCATED') {
    res.status(400).json({ success: false, message: 'One of the values is not allowed' });
    return;
  }

  logger.error('Unhandled error:', safeError(err));      // never log the raw error: axios errors contain our API key
  res.status(500).json({ success: false, message: 'Internal server error' });
}

export function notFound(_req: Request, res: Response): void {
  res.status(404).json({ success: false, message: 'Routing error' });
}
