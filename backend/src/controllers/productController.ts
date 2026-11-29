import { Request, Response, NextFunction } from 'express';
import { ProductModel } from '../models/Product';
import { AppError }     from '../middleware/errorHandler';
import { parseCategoryQuery, parseId, parseProductInput, parseVariantInput } from '../utils/validate';

export const productController = {
  /** GET /api/products?category=ankara */
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const category = parseCategoryQuery(req.query.category);
      const products = await ProductModel.listAll(category);
      // Attach variants to each product (one query per product — see review note S15; batch this before the catalogue grows)
      const enriched = await Promise.all(
        products.map(async (p) => ({ ...p, variants: await ProductModel.getVariants(p.id) })),
      );
      res.json({ success: true, data: enriched });
    } catch (err) { next(err); }
  },

  /** GET /api/products/:slug */
  async getBySlug(req: Request, res: Response, next: NextFunction) {
    try {
      const product = await ProductModel.findBySlug(req.params.slug);
      if (!product) throw new AppError('Product not found', 404);
      const variants = await ProductModel.getVariants(product.id);
      res.json({ success: true, data: { ...product, variants } });
    } catch (err) { next(err); }
  },

  /** POST /api/products  [admin] */
  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const input = parseProductInput(req.body, false);
      const id = await ProductModel.create(input);
      res.status(201).json({ success: true, data: await ProductModel.findById(id) });
    } catch (err) { next(err); }
  },

  /** POST /api/products/:id/variants  [admin] */
  async addVariant(req: Request, res: Response, next: NextFunction) {
    try {
      const productId = parseId(req.params.id, 'product id');
      if (!(await ProductModel.findById(productId))) throw new AppError('Product not found', 404);
      const input = parseVariantInput(req.body);
      const id = await ProductModel.createVariant(productId, input);
      res.status(201).json({ success: true, data: { id, product_id: productId, ...input } });
    } catch (err) { next(err); }
  },

  /** PATCH /api/products/:id  [admin] */
  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const id = parseId(req.params.id, 'product id');
      if (!(await ProductModel.findById(id))) throw new AppError('Product not found', 404);
      await ProductModel.update(id, parseProductInput(req.body, true));
      res.json({ success: true, data: await ProductModel.findById(id) });
    } catch (err) { next(err); }
  },

  /** DELETE /api/products/:id  [admin] — fails with 409 if the product has order history (use soft-delete later) */
  async remove(req: Request, res: Response, next: NextFunction) {
    try {
      const id = parseId(req.params.id, 'product id');
      if (!(await ProductModel.findById(id))) throw new AppError('Product not found', 404);
      await ProductModel.delete(id);
      res.json({ success: true, message: 'Product deleted' });
    } catch (err) { next(err); }
  },
};
