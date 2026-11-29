/**
 * Single source of truth for product categories on the storefront.
 * Keep in sync with backend/src/constants/categories.ts and the products.category ENUM in database/schema.sql
 * (backend/tests/categories.sync.test.ts fails if they drift apart).
 * Navbar, Footer and Shop all render from this list — to add, rename or remove a category, change it here
 * (and in the two places above).
 */
export const CATEGORIES = [
  { id: 'boss',        label: 'Boss' },
  { id: 'baddie',      label: 'Baddie' },
  { id: 'ankara',      label: 'Ankara' },
  { id: 'refined',     label: 'Refined' },
  { id: 'raw',         label: 'Raw' },
  { id: 'accessories', label: 'Accessories' },
  { id: 'custom',      label: 'Custom' },
  { id: 'bags',        label: 'Bags' },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]['id'];

export const categoryLabel = (id: string | null | undefined): string | undefined =>
  CATEGORIES.find((c) => c.id === id)?.label;
