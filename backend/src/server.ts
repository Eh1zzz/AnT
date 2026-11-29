import express from 'express';
import cors    from 'cors';
import helmet  from 'helmet';
import morgan  from 'morgan';
import rateLimit, { Options } from 'express-rate-limit';
import { env }              from './config/env';
import { pool, testConnection } from './config/db';
import { errorHandler, notFound } from './middleware/errorHandler';
import { logger }           from './utils/logger';
import { safeError }        from './utils/safeError';
import { startReleaseJob }  from './jobs/releaseExpiredOrders';
import authRoutes    from './routes/authRoutes';
import productRoutes from './routes/productRoutes';
import orderRoutes   from './routes/orderRoutes';

const app = express();

// Behind a reverse proxy (Render, Railway, nginx…) req.ip would otherwise be the proxy's address,
// which would put every visitor in one rate-limit bucket. Defaults: 1 hop in production, 0 locally.
app.set('trust proxy', env.trustProxy);

// ── Security & parsing ────────────────────────────────────────────
app.use(helmet());
app.use(cors({ origin: env.clientUrl, credentials: true }));
// The webhook needs the RAW bytes for signature validation: mount before json(), and before rate limiting.
app.use('/api/orders/webhook', express.raw({ type: 'application/json', limit: '256kb' }));
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));
if (env.nodeEnv !== 'test') app.use(morgan(env.isProd ? 'combined' : 'dev'));

// ── Rate limiting ─────────────────────────────────────────────────
const limiter = (opts: Partial<Options>) => rateLimit({
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests. Please slow down and try again shortly.' },
  ...opts,
});
// Paystack must never be throttled; everything else gets a generous per-IP ceiling.
app.use('/api', limiter({ windowMs: 60_000, limit: 300, skip: (req) => req.originalUrl.startsWith('/api/orders/webhook') }));
// Brute-force protection: only FAILED logins count towards the limit.
app.use('/api/auth/login',      limiter({ windowMs: 15 * 60_000, limit: 10, skipSuccessfulRequests: true }));
app.use('/api/auth/register',   limiter({ windowMs: 60 * 60_000, limit: 10 }));
// Each initiate reserves stock, so keep it tight.
app.use('/api/orders/initiate', limiter({ windowMs: 60_000, limit: 10 }));

// ── Routes ────────────────────────────────────────────────────────
app.get('/api/health', (_req, res) => res.json({ status: 'AnT API running', ts: Date.now() }));   // liveness
app.get('/api/ready', async (_req, res) => {                                                     // readiness: can we reach MySQL?
  try { await pool.query('SELECT 1'); res.json({ status: 'ready' }); }
  catch (err) { logger.error('Readiness check failed', safeError(err)); res.status(503).json({ status: 'unavailable' }); }
});
app.use('/api/auth',     authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/orders',   orderRoutes);

// ── Error handling ────────────────────────────────────────────────
app.use(notFound);
app.use(errorHandler);

// ── Boot ──────────────────────────────────────────────────────────
async function boot() {
  await testConnection();
  startReleaseJob();            // releases stock held by abandoned checkouts
  app.listen(env.port, () => {
    logger.info(`AnT API → http://localhost:${env.port}  [${env.nodeEnv}]`);
  });
}
boot().catch((err) => { logger.error('Boot failed:', safeError(err)); process.exit(1); });

export default app;
