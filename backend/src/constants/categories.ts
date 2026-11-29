/**
 * Single source of truth for product categories and sizes on the API side.
 * Keep in sync with:
 *   - frontend/src/constants/categories.ts
 *   - the products.category ENUM in database/schema.sql
 * (tests/categories.sync.test.ts fails if they drift apart)
 */
export const CATEGORIES = ['boss', 'baddie', 'ankara', 'refined', 'raw', 'accessories', 'custom', 'bags'] as const;
export type Category = (typeof CATEGORIES)[number];

export const SIZES = ['S', 'M', 'L', 'XL', 'XXL', 'Custom'] as const;
export type Size = (typeof SIZES)[number];
