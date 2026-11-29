/**
 * Pure, testable environment parsing. No fallbacks for secrets: a missing or placeholder
 * JWT_SECRET stops the server from booting instead of silently using a public default.
 */
export interface AppEnv {
  port: number;
  nodeEnv: string;
  isProd: boolean;
  db: { host: string; port: number; user: string; password: string; name: string };
  jwt: { secret: string; expiresIn: string };
  paystack: { secretKey: string; publicKey: string };
  clientUrl: string;
  whatsappNumber: string;
  orderHoldMinutes: number;   // how long unpaid orders keep their stock reserved
  trustProxy: number;         // number of reverse-proxy hops in front of the API
}

type Source = Record<string, string | undefined>;

const PLACEHOLDER = /change[_-]?this|changeme|your[_-]?secret|dev-secret|example/i;

export function buildEnv(e: Source): { env: AppEnv; warnings: string[] } {
  const warnings: string[] = [];
  const nodeEnv = e.NODE_ENV ?? 'development';
  const isProd = nodeEnv === 'production';

  const need = (key: string): string => {
    const v = e[key];
    if (v === undefined || v.trim() === '') throw new Error(`Missing required env var: ${key} (set it in backend/.env)`);
    return v.trim();
  };
  const int = (key: string, fallback: number, min: number, max: number): number => {
    const raw = e[key];
    if (raw === undefined || raw.trim() === '') return fallback;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${key} must be a whole number between ${min} and ${max}`);
    return n;
  };

  const jwtSecret = need('JWT_SECRET');
  if (jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters (try: openssl rand -base64 48)');
  if (PLACEHOLDER.test(jwtSecret)) throw new Error('JWT_SECRET is still a placeholder value — generate a real one');

  const dbUser = e.DB_USER?.trim() || 'root';
  const dbPassword = e.DB_PASSWORD ?? '';
  if (isProd) {
    need('DB_PASSWORD');
    if (dbUser === 'root') warnings.push('DB_USER is "root": use a least-privilege MySQL user in production.');
  }

  const paystackSecret = (e.PAYSTACK_SECRET_KEY ?? '').trim();
  if (isProd) {
    if (!paystackSecret.startsWith('sk_')) throw new Error('PAYSTACK_SECRET_KEY must be set (sk_live_… / sk_test_…) in production');
  } else if (!paystackSecret) {
    warnings.push('PAYSTACK_SECRET_KEY is empty: checkout will return 503 until you set it.');
  }

  const clientUrl = isProd ? need('CLIENT_URL') : (e.CLIENT_URL?.trim() || 'http://localhost:5173');
  let parsed: URL;
  try { parsed = new URL(clientUrl); } catch { throw new Error('CLIENT_URL must be a valid URL, e.g. https://www.yourdomain.com'); }
  if (isProd && parsed.protocol !== 'https:') warnings.push('CLIENT_URL is not https:// — Paystack callbacks and cookies expect HTTPS in production.');

  const env: AppEnv = {
    port: int('PORT', 4000, 1, 65535),
    nodeEnv,
    isProd,
    db: { host: e.DB_HOST?.trim() || 'localhost', port: int('DB_PORT', 3306, 1, 65535), user: dbUser, password: dbPassword, name: e.DB_NAME?.trim() || 'ant_ecommerce' },
    jwt: { secret: jwtSecret, expiresIn: e.JWT_EXPIRES_IN?.trim() || '7d' },
    paystack: { secretKey: paystackSecret, publicKey: (e.PAYSTACK_PUBLIC_KEY ?? '').trim() },
    clientUrl: parsed.origin,
    whatsappNumber: e.WHATSAPP_NUMBER?.trim() ?? '',
    orderHoldMinutes: int('ORDER_HOLD_MINUTES', 30, 10, 1440),
    trustProxy: int('TRUST_PROXY', isProd ? 1 : 0, 0, 10),
  };
  return { env, warnings };
}
