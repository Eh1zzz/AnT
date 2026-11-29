import { AppError } from './AppError';
import { CATEGORIES, SIZES, type Category, type Size } from '../constants/categories';

/* Hand-rolled on purpose: no new runtime dependency, and every rule is unit-tested
   (backend/tests/validate.test.ts). Every failure is an AppError(400). */

function bad(message: string): never {
  throw new AppError(message, 400);
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Required single-line text: strips control characters, collapses whitespace, enforces length. */
function line(v: unknown, field: string, min: number, max: number): string {
  if (typeof v !== 'string') return bad(`${field} must be text`);
  const s = v.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  if (s.length < min || s.length > max) return bad(`${field} must be ${min}-${max} characters`);
  return s;
}

/** Multi-line text (keeps newlines). */
function block(v: unknown, field: string, max: number): string {
  if (typeof v !== 'string') return bad(`${field} must be text`);
  const s = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  if (s.length > max) return bad(`${field} must be at most ${max} characters`);
  return s;
}

/** Accepts a number or a string of digits; rejects floats, negatives, NaN, junk. */
function toInt(v: unknown): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && /^\d{1,10}$/.test(v)) return Number(v);
  return NaN;
}

export function parseId(v: unknown, field = 'id'): number {
  const n = toInt(v);
  if (!Number.isInteger(n) || n <= 0 || n > 2_147_483_647) return bad(`Invalid ${field}`);
  return n;
}

/* ── Cart ─────────────────────────────────────────────────────────── */

export interface CartLine { variant_id: number; quantity: number }

export const MAX_LINES = 20;
export const MAX_QTY_PER_VARIANT = 10;

/**
 * Validates and normalises the cart sent by the client.
 * Rejects zero / negative / fractional / non-numeric quantities (the negative-quantity price exploit),
 * merges duplicate variants, caps size, and sorts by variant id so row locks are always taken
 * in the same order (prevents deadlocks).
 */
export function parseCartItems(raw: unknown): CartLine[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_LINES)
    return bad(`items must be a non-empty array (max ${MAX_LINES})`);

  const merged = new Map<number, number>();
  for (const it of raw as unknown[]) {
    const rec = isObj(it) ? it : {};
    const variant_id = toInt(rec.variant_id);
    const quantity   = toInt(rec.quantity);
    if (!Number.isInteger(variant_id) || variant_id <= 0) return bad('Invalid variant_id');
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QTY_PER_VARIANT)
      return bad(`quantity must be a whole number between 1 and ${MAX_QTY_PER_VARIANT}`);
    const next = (merged.get(variant_id) ?? 0) + quantity;
    if (next > MAX_QTY_PER_VARIANT) return bad(`Maximum ${MAX_QTY_PER_VARIANT} per item`);
    merged.set(variant_id, next);
  }
  return [...merged].map(([variant_id, quantity]) => ({ variant_id, quantity }))
                    .sort((a, b) => a.variant_id - b.variant_id);
}

/* ── Shipping ─────────────────────────────────────────────────────── */

/**
 * Accepts either a structured `shipping` object (preferred) or the legacy `shipping_address` string.
 * Returns the single string stored in orders.shipping_address.
 */
export function parseShipping(body: unknown): string {
  if (!isObj(body)) return bad('Request body required');

  if (isObj(body.shipping)) {
    const s = body.shipping;
    const full_name = line(s.full_name, 'Full name', 2, 100);
    const phone     = line(s.phone, 'Phone number', 7, 20);
    if (!/^\+?[0-9][0-9 -]{6,18}$/.test(phone)) return bad('Enter a valid phone number');
    const address = line(s.address, 'Street address', 5, 200);
    const city    = line(s.city, 'City', 2, 60);
    const state   = line(s.state, 'State', 2, 60);
    return `${full_name}, ${phone} — ${address}, ${city}, ${state}`;
  }
  if (typeof body.shipping_address === 'string') return line(body.shipping_address, 'Shipping address', 10, 500);
  return bad('Shipping details are required');
}

/* ── Catalogue ────────────────────────────────────────────────────── */

export interface ProductInput {
  name: string; slug: string; description: string | null; base_price: number;
  is_preorder: boolean; category: Category; image_url: string | null;
}
export interface VariantInput { sku: string; size: Size; color: string; stock_quantity: number }

export function parseCategoryQuery(v: unknown): string | undefined {
  if (v === undefined || v === '') return undefined;
  if (typeof v !== 'string' || v.length > 30) return bad('Invalid category');
  return v;                       // unknown-but-well-formed values simply match no products
}

export function parseProductInput(body: unknown, partial: false): ProductInput;
export function parseProductInput(body: unknown, partial: true): Partial<ProductInput>;
export function parseProductInput(body: unknown, partial: boolean): Partial<ProductInput> {
  if (!isObj(body)) return bad('Request body required');
  const out: Partial<ProductInput> = {};
  const present = (k: string): boolean => {
    if (body[k] !== undefined) return true;
    if (!partial && ['name', 'slug', 'base_price', 'category'].includes(k)) return bad(`${k} is required`);
    return false;
  };

  if (present('name')) out.name = line(body.name, 'name', 1, 100);

  if (present('slug')) {
    const slug = line(body.slug, 'slug', 1, 100).toLowerCase();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return bad('slug may contain lowercase letters, numbers and single hyphens only');
    out.slug = slug;
  }

  if (present('base_price')) {
    const p = body.base_price;
    const n = typeof p === 'number' ? p : typeof p === 'string' && /^\d+(\.\d{1,2})?$/.test(p) ? Number(p) : NaN;
    // reject (never silently round) a price with more than 2 decimals, for numbers and strings alike
    const hasTooManyDecimals = Number.isFinite(n) && Math.abs(n * 100 - Math.round(n * 100)) > 1e-6;
    if (!Number.isFinite(n) || n <= 0 || n > 99_999_999.99 || hasTooManyDecimals)
      return bad('base_price must be a positive number with at most 2 decimals');
    out.base_price = Math.round(n * 100) / 100;
  }

  if (present('category')) {
    if (typeof body.category !== 'string' || !(CATEGORIES as readonly string[]).includes(body.category))
      return bad(`category must be one of: ${CATEGORIES.join(', ')}`);
    out.category = body.category as Category;
  }

  if (present('description')) {
    out.description = body.description === null ? null : block(body.description, 'description', 5000) || null;
  }

  if (present('is_preorder')) {
    if (typeof body.is_preorder !== 'boolean') return bad('is_preorder must be true or false');
    out.is_preorder = body.is_preorder;
  }

  if (present('image_url')) {
    const u = body.image_url;
    if (u === null || u === '') out.image_url = null;
    else {
      if (typeof u !== 'string' || u.length > 500) return bad('image_url must be a URL of at most 500 characters');
      let parsed: URL;
      try { parsed = new URL(u); } catch { return bad('image_url must be a valid URL'); }
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return bad('image_url must start with http:// or https://');
      out.image_url = u;
    }
  }

  if (!partial) {
    out.description ??= null;
    out.image_url   ??= null;
    out.is_preorder ??= false;
  } else if (Object.keys(out).length === 0) {
    return bad('No valid fields to update');
  }
  return out;
}

export function parseVariantInput(body: unknown): VariantInput {
  if (!isObj(body)) return bad('Request body required');

  const sku = line(body.sku, 'sku', 3, 50);
  if (!/^[A-Za-z0-9._-]+$/.test(sku)) return bad('sku may contain letters, numbers, dot, dash and underscore only');

  if (typeof body.size !== 'string' || !(SIZES as readonly string[]).includes(body.size))
    return bad(`size must be one of: ${SIZES.join(', ')}`);

  const color = line(body.color, 'color', 1, 30);

  let stock_quantity = 0;
  if (body.stock_quantity !== undefined) {
    stock_quantity = toInt(body.stock_quantity);
    if (!Number.isInteger(stock_quantity) || stock_quantity < 0 || stock_quantity > 100_000)
      return bad('stock_quantity must be a whole number between 0 and 100000');
  }
  return { sku, size: body.size as Size, color, stock_quantity };
}
