import { query, queryOne, execute } from '../config/db';
import { AppError } from '../utils/AppError';
import type { Category, Size } from '../constants/categories';
import type { ProductInput, VariantInput } from '../utils/validate';

export interface Product {
  id: number; name: string; slug: string; description: string;
  base_price: number; is_preorder: boolean;
  category: Category;
  image_url?: string; created_at: string;
  variants?: ProductVariant[];
}
export interface ProductVariant {
  id: number; product_id: number; sku: string;
  size: Size; color: string; stock_quantity: number;
}

/** The ONLY columns a client may write. Column names must never come from request keys. */
const UPDATABLE = ['name', 'slug', 'description', 'base_price', 'is_preorder', 'category', 'image_url'] as const;

export const ProductModel = {
  listAll: (category?: string) => {
    if (category) return query<Product>('SELECT * FROM products WHERE category = ? ORDER BY created_at DESC', [category]);
    return query<Product>('SELECT * FROM products ORDER BY created_at DESC');
  },

  findBySlug: (slug: string) =>
    queryOne<Product>('SELECT * FROM products WHERE slug = ?', [slug]),

  findById: (id: number) =>
    queryOne<Product>('SELECT * FROM products WHERE id = ?', [id]),

  getVariants: (productId: number) =>
    query<ProductVariant>('SELECT * FROM product_variants WHERE product_id = ?', [productId]),

  findVariantById: (id: number) =>
    queryOne<ProductVariant>('SELECT * FROM product_variants WHERE id = ?', [id]),

  create: async (data: ProductInput) => {
    const r = await execute(
      'INSERT INTO products (name,slug,description,base_price,is_preorder,category,image_url) VALUES (?,?,?,?,?,?,?)',
      [data.name, data.slug, data.description, data.base_price, data.is_preorder, data.category, data.image_url],
    );
    return r.insertId;
  },

  createVariant: async (productId: number, data: VariantInput) => {
    const r = await execute(
      'INSERT INTO product_variants (product_id,sku,size,color,stock_quantity) VALUES (?,?,?,?,?)',
      [productId, data.sku, data.size, data.color, data.stock_quantity],
    );
    return r.insertId;
  },

  /** Allow-listed, parameterised update. `fields` must already have passed parseProductInput(). */
  update: (id: number, fields: Partial<ProductInput>) => {
    const keys = UPDATABLE.filter((k) => fields[k] !== undefined);
    if (!keys.length) throw new AppError('No valid fields to update', 400);
    const sql = `UPDATE products SET ${keys.map((k) => `\`${k}\` = ?`).join(', ')} WHERE id = ?`;
    return execute(sql, [...keys.map((k) => fields[k] ?? null), id]);
  },

  delete: (id: number) => execute('DELETE FROM products WHERE id = ?', [id]),
};
