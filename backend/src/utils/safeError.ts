/**
 * Turns any thrown value into something safe to log.
 * Axios errors carry `config.headers.Authorization` (our Paystack secret) — never log them raw.
 */
const SECRET_RE = /sk_(?:live|test)_[A-Za-z0-9]+/g;
const redact = (s: string) => s.replace(SECRET_RE, 'sk_***');

function redactJson(value: unknown): unknown {
  try { return JSON.parse(redact(JSON.stringify(value))); } catch { return '[unserialisable]'; }
}

export function safeError(err: unknown): Record<string, unknown> | string {
  if (err === null || err === undefined) return String(err);
  if (typeof err === 'string') return redact(err);
  if (typeof err !== 'object') return redact(String(err));

  const e = err as Record<string, any>;
  const out: Record<string, unknown> = { name: e.name, message: redact(String(e.message ?? '')) };

  if (e.isAxiosError) {
    out.status = e.response?.status;
    out.data   = redactJson(e.response?.data);   // Paystack's JSON error body — no credentials in it
    out.url    = e.config?.url;
    out.method = e.config?.method;
    // deliberately NOT included: e.config (headers!), e.request
  } else {
    if (e.code     !== undefined) out.code     = e.code;       // e.g. ER_DUP_ENTRY
    if (e.errno    !== undefined) out.errno    = e.errno;
    if (e.sqlState !== undefined) out.sqlState = e.sqlState;
    // deliberately NOT included: e.sql / e.sqlMessage (may echo user data)
  }
  if (process.env.NODE_ENV !== 'production' && e.stack) out.stack = redact(String(e.stack));
  return out;
}
