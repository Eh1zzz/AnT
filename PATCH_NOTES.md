# AnT — P0 + P1 patch notes

This patch implements the **P0 and P1** items from the engineering review (security, payments, auth,
categories). It changes 22 files and adds 27 (49 backend tests included). Nothing from P2/P3 is touched.

---

## 1. Apply it

Either way gives the identical result (I verified the patch reproduces the patched tree byte-for-byte):

```bash
# A) overlay: unzip ant-p0-p1-overlay.zip over your repo root (overwrites the 22 changed files, adds the new ones)
# B) git patch, from the repo root:
git apply --check ant-p0-p1.patch && git apply ant-p0-p1.patch
```

## 2. Then do these, in this order

| # | Step | Why |
|---|------|-----|
| 1 | **Back up your database** (`mysqldump ant_ecommerce > backup.sql`) | the migration alters tables |
| 2 | `git rm --cached .env backend/.env` | both are currently **staged**; the new `.gitignore` stops this recurring |
| 3 | Delete the repo-root `.env`; create `backend/.env` from `backend/.env.example` | the API only reads `backend/.env` now |
| 4 | **Rotate the DB password and JWT secret** (they were in the archive you shared) and use a non-root MySQL user | precaution |
| 5 | Set in `backend/.env`: `JWT_SECRET` (≥ 32 chars: `node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"`), `PAYSTACK_SECRET_KEY`, `CLIENT_URL` | **the API now refuses to start without a real `JWT_SECRET`** (the built-in fallback is gone) |
| 6 | `cd backend && npm install` | adds `express-rate-limit`; updates `package-lock.json` (commit it) |
| 7 | Existing DB: `mysql -u <user> -p ant_ecommerce < database/migrations/002_p1_integrity.sql`. Fresh DB: `database/schema.sql`. | needs **MySQL ≥ 8.0.16** (CHECK constraints). Not re-runnable. |
| 8 | `cd backend && npm test` then `npm run build` in `backend/` and `frontend/` | see "Verification" below |
| 9 | Paystack dashboard → Webhook URL = `https://<your-api>/api/orders/webhook` | local testing needs a tunnel (e.g. ngrok) |
| 10 | Smoke test (section 5) | the SQL and the Paystack calls have not been run against real services |

## 3. What changed

| Review ID | Fix | Where |
|---|---|---|
| S1 negative-quantity price exploit | cart validated (integer 1–10, merged, capped); DB `CHECK (quantity > 0)` as a backstop | `utils/validate.ts`, schema |
| S2 webhook never validated | signature computed over the **raw bytes**; timing-safe compare; empty secret can't validate | `utils/webhookSignature.ts`, `orderController.ts` |
| S3 / S16 JWT fallback, env split | `buildEnv()` fails fast; loads `backend/.env` by absolute path; placeholder/short secrets rejected | `config/buildEnv.ts`, `env.ts` |
| S4 secrets staged, `.gitignore` | `.gitignore` rewritten (keeps `package.json` + lockfiles tracked) | `.gitignore` |
| S5 stock held forever | reservation expires (`ORDER_HOLD_MINUTES`, default 30); release job; cancel on failed Paystack init and `charge.failed`; max 5 open unpaid orders per account | `models/orderTx.ts`, `jobs/releaseExpiredOrders.ts` |
| S6 oversell | stock check + decrement inside one transaction under row locks; `affectedRows` enforced | `models/orderTx.ts` |
| S7 SQL injection via column names | column allow-list on `update()` + value validation | `models/Product.ts`, `utils/validate.ts` |
| S8 no rate limiting | login (failed attempts only), register, initiate, global; webhook exempt; `trust proxy` | `server.ts` |
| S9 secret in logs | `safeError()` used everywhere; never logs axios `config` | `utils/safeError.ts` |
| S10 / S11 payment handling | webhook returns 5xx on transient failure (so Paystack retries); one `settleOrder()` shared by webhook + verify; amount **and** currency checked; idempotent; guarded `markPaid`; late payment on a released order flagged as paid+cancelled | `services/settle.ts` |
| S13 validation | validators for cart, shipping, product, variant, ids, category query | `utils/validate.ts` |
| S14 DECIMAL strings | `decimalNumbers: true` on the pool | `config/db.ts` |
| error handling | malformed JSON → 400, duplicate → 409, FK/CHECK → 4xx instead of 500 | `middleware/errorHandler.ts` |
| readiness | `GET /api/ready` runs `SELECT 1` | `server.ts` |
| No login UI | `/login`, `/register`, `/orders`, auth context, route guard, 401 handling, 404 page, safe `?redirect=` | `frontend/src/…` |
| Category chaos | one list per package + a test that fails if schema/backend/frontend drift | `constants/categories.ts` ×2 |
| Confirmation page dead-end | polls while unpaid, gives up gracefully, handles failed payments, clears cart only when paid, no false "email" promise, no placeholder WhatsApp number | `OrderConfirmation.tsx` |
| Checkout | declarative redirect, labelled/auto-completing inputs, cart kept until payment confirmed, structured shipping | `Checkout.tsx` |

## 4. Things to confirm / know

* **Category taxonomy (assumption).** I used the 8 values already in your backend type: `boss, baddie, ankara, refined, raw, accessories, custom, bags`
  (your Navbar had 7; `bags` is new in the nav). The migration maps old rows **corporate → refined** and **casual → raw**. Change the two `UPDATE`s in
  `002_p1_integrity.sql` and the three constants files if you want something different.
* **API contract changes.** `POST /orders/initiate` now takes `{ shipping: { full_name, phone, address, city, state }, items }`
  (the old `shipping_address` string is still accepted). Product create/update now reject unknown categories, non-positive prices and bad URLs.
* **Late payments.** If a customer pays *after* the hold expired, the order becomes `payment_status=paid, order_status=cancelled` and an ERROR is logged
  (`LATE PAYMENT…`). That needs a human: refund, or restock and fulfil. Raise `ORDER_HOLD_MINUTES` if this happens often.
* **Unchanged on purpose:** session token still lives in `localStorage` (S12), admin role still read from the JWT, `GET /products` is still N+1 (S15),
  `ProductDetail` still falls back to a placeholder WhatsApp number, `DitherImage` not refactored. These are P2.
* Not run: this is a patch against your **archive**; I haven't seen changes you've made since.

## 5. Smoke test after deploy (10 min)

1. Register → sign out → sign in. Open `/checkout` while signed out: you should be sent to `/login` and back.
2. Add items → checkout → pay with a Paystack **test** card (see Paystack docs).
3. Dashboard shows the webhook delivered **200**; `/order-confirmation` flips to *Order Confirmed*; stock dropped exactly once.
4. Start a second checkout and abandon it: after `ORDER_HOLD_MINUTES` the stock returns (watch the log for "Released … expired unpaid order").
5. Try the old exploit (`quantity: -3` via curl): expect **400**.
6. `GET /api/ready` → `{"status":"ready"}`.

## 6. Verification status (be precise about what this means)

| Check | Result |
|---|---|
| `backend/tests` (49 tests: validators, webhook signature incl. the old bug as a regression, settlement, order creation/cancel against an in-memory fake DB, log redaction, env, error handler, category drift) | ✅ pass on Node 22 |
| Strict `tsc` of all backend + frontend source (your `strict`, `noUnusedLocals`, `noUnusedParameters`) | ✅ clean — with **third-party packages stubbed** (I couldn't `npm install`), so run your real `npm run build` |
| Patch applies to a pristine copy of your archive and reproduces my tree byte-for-byte | ✅ |
| **SQL against a real MySQL** (schema, migration, `FOR UPDATE`, the `UPDATE … JOIN`) | ❌ **not run** — the fake DB tests control flow, not SQL. Review + test on a throwaway DB first. |
| **Paystack** calls (initialize / verify / webhook delivery) | ❌ not run |
| **Browser rendering** / React behaviour (polling, auth redirects) | ❌ not run — logic reviewed and type-checked only |
| `express-rate-limit` option names (`limit`, `skipSuccessfulRequests`) | ⚠ written for v7; confirm after `npm install` |
