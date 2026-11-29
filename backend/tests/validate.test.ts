import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '../src/utils/AppError';
import { parseCartItems, parseShipping, parseProductInput, parseVariantInput, parseId, parseCategoryQuery } from '../src/utils/validate';

const rejects = (fn: () => unknown, status = 400) =>
  assert.throws(fn, (e: unknown) => e instanceof AppError && e.statusCode === status);

test('cart: valid items are normalised, merged and sorted by variant id', () => {
  const lines = parseCartItems([{ variant_id: 9, quantity: 1 }, { variant_id: 2, quantity: 2 }, { variant_id: 9, quantity: 3 }]);
  assert.deepEqual(lines, [{ variant_id: 2, quantity: 2 }, { variant_id: 9, quantity: 4 }]);
});

test('cart: the negative-quantity price exploit is rejected', () => {
  rejects(() => parseCartItems([{ variant_id: 1, quantity: 1 }, { variant_id: 2, quantity: -3 }]));
});

test('cart: zero, fractional, huge, NaN, string-garbage and missing quantities are rejected', () => {
  for (const q of [0, 0.5, 11, Number.NaN, Infinity, 'abc', '-1', '1.5', null, undefined, {}, [1]])
    rejects(() => parseCartItems([{ variant_id: 1, quantity: q }]));
});

test('cart: bad variant ids are rejected', () => {
  for (const id of [0, -1, 1.2, 'x', null, undefined]) rejects(() => parseCartItems([{ variant_id: id, quantity: 1 }]));
});

test('cart: duplicate lines cannot be used to exceed the per-item cap', () => {
  rejects(() => parseCartItems([{ variant_id: 1, quantity: 6 }, { variant_id: 1, quantity: 6 }]));
});

test('cart: empty, oversized and non-array carts are rejected', () => {
  rejects(() => parseCartItems([]));
  rejects(() => parseCartItems(Array.from({ length: 21 }, (_, i) => ({ variant_id: i + 1, quantity: 1 }))));
  for (const v of [undefined, null, {}, 'x', 5]) rejects(() => parseCartItems(v));
});

test('cart: numeric strings from forms are accepted', () => {
  assert.deepEqual(parseCartItems([{ variant_id: '4', quantity: '2' }]), [{ variant_id: 4, quantity: 2 }]);
});

test('shipping: structured object is validated and joined into one string', () => {
  const s = parseShipping({ shipping: { full_name: ' Ada  Obi ', phone: '0801 234 5678', address: '14 Bode Thomas St', city: 'Lagos', state: 'Lagos' } });
  assert.equal(s, 'Ada Obi, 0801 234 5678 — 14 Bode Thomas St, Lagos, Lagos');
});

test('shipping: rejects missing fields, bad phone, oversize and non-text', () => {
  const ok = { full_name: 'Ada Obi', phone: '08012345678', address: '14 Bode Thomas St', city: 'Lagos', state: 'Lagos' };
  rejects(() => parseShipping({}));
  rejects(() => parseShipping(null));
  rejects(() => parseShipping({ shipping: { ...ok, phone: 'call me' } }));
  rejects(() => parseShipping({ shipping: { ...ok, address: 'x'.repeat(201) } }));
  rejects(() => parseShipping({ shipping: { ...ok, city: 123 } }));
  rejects(() => parseShipping({ shipping: { ...ok, full_name: '' } }));
});

test('shipping: strips control characters; legacy string still works but is bounded', () => {
  assert.equal(parseShipping({ shipping_address: 'Ada Obi,\u0000 08012345678 — 14 Bode Thomas St' }), 'Ada Obi, 08012345678 — 14 Bode Thomas St');
  rejects(() => parseShipping({ shipping_address: 'x'.repeat(501) }));
  rejects(() => parseShipping({ shipping_address: 'short' }));
});

test('product create: valid input, defaults applied', () => {
  const p = parseProductInput({ name: 'Adire Tee', slug: 'Adire-Tee', base_price: '18500.5', category: 'raw' }, false);
  assert.deepEqual(p, { name: 'Adire Tee', slug: 'adire-tee', base_price: 18500.5, category: 'raw', description: null, image_url: null, is_preorder: false });
});

test('product create: required fields, category enum, price rules, slug and URL rules', () => {
  const ok = { name: 'A', slug: 'a', base_price: 100, category: 'raw' };
  for (const k of ['name', 'slug', 'base_price', 'category']) { const c: any = { ...ok }; delete c[k]; rejects(() => parseProductInput(c, false)); }
  rejects(() => parseProductInput({ ...ok, category: 'corporate' }, false));          // old taxonomy
  rejects(() => parseProductInput({ ...ok, base_price: -5000 }, false));
  rejects(() => parseProductInput({ ...ok, base_price: 0 }, false));
  rejects(() => parseProductInput({ ...ok, base_price: 100.123 }, false));
  rejects(() => parseProductInput({ ...ok, base_price: 1e12 }, false));
  rejects(() => parseProductInput({ ...ok, slug: 'Bad Slug!' }, false));
  rejects(() => parseProductInput({ ...ok, image_url: 'javascript:alert(1)' }, false));
  rejects(() => parseProductInput({ ...ok, image_url: 'not a url' }, false));
  rejects(() => parseProductInput({ ...ok, is_preorder: 'yes' }, false));
  assert.equal(parseProductInput({ ...ok, image_url: 'https://cdn.example.com/a.webp' }, false).image_url, 'https://cdn.example.com/a.webp');
});

test('prices: exact 2-decimal values pass (including float-awkward ones); 3 decimals are rejected, never rounded', () => {
  for (const p of [0.1, 0.3, 18500.5, 47500, 19.99, '99.90']) assert.ok(parseProductInput({ name: 'A', slug: 'a', base_price: p, category: 'raw' }, false).base_price > 0);
  for (const p of [100.123, '100.123', 0.001]) rejects(() => parseProductInput({ name: 'A', slug: 'a', base_price: p, category: 'raw' }, false));
});

test('product update: only known columns survive; injection-style keys are dropped; empty patch rejected', () => {
  const p = parseProductInput({ base_price: 20000, "name = 'x' WHERE 1=1 -- ": 'boom', role: 'admin' }, true);
  assert.deepEqual(Object.keys(p), ['base_price']);
  rejects(() => parseProductInput({ "name = 'x' WHERE 1=1 -- ": 1 }, true));
  rejects(() => parseProductInput({}, true));
});

test('variant: valid, defaults, and rule violations', () => {
  assert.deepEqual(parseVariantInput({ sku: 'ANT-AOT-M-IND', size: 'M', color: 'Indigo' }), { sku: 'ANT-AOT-M-IND', size: 'M', color: 'Indigo', stock_quantity: 0 });
  rejects(() => parseVariantInput({ sku: 'ANT-1', size: 'HUGE', color: 'x' }));
  rejects(() => parseVariantInput({ sku: 'has space', size: 'M', color: 'x' }));
  rejects(() => parseVariantInput({ sku: 'ANT-1', size: 'M', color: 'x', stock_quantity: -1 }));
  rejects(() => parseVariantInput({ sku: 'ANT-1', size: 'M', color: 'x', stock_quantity: 1.5 }));
});

test('ids and category query', () => {
  assert.equal(parseId('42'), 42);
  for (const v of ['0', '-1', 'abc', '1.5', '', undefined, null, '99999999999']) rejects(() => parseId(v));
  assert.equal(parseCategoryQuery(undefined), undefined);
  assert.equal(parseCategoryQuery('raw'), 'raw');
  rejects(() => parseCategoryQuery(['raw']));
  rejects(() => parseCategoryQuery('x'.repeat(31)));
});
