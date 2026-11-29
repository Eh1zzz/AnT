-- 002_p1_integrity.sql — apply ONCE to an EXISTING database created from the old schema.sql.
-- Fresh installs don't need this (schema.sql already contains everything below).
-- Requires MySQL 8.0.16+ for enforced CHECK constraints.
--
--   mysql -u <user> -p ant_ecommerce < database/migrations/002_p1_integrity.sql
--
-- BACK UP FIRST (mysqldump ant_ecommerce > backup.sql). This script is not re-runnable.

USE ant_ecommerce;

-- 1) Categories ─────────────────────────────────────────────────────────────────────────
-- Widen the ENUM so old and new values coexist, remap, then narrow to the final list.
-- ASSUMPTION: corporate → refined, casual → raw. Edit these two UPDATEs if you want a different mapping.
ALTER TABLE products
  MODIFY category ENUM('corporate','casual','ankara','boss','baddie','refined','raw','accessories','custom','bags')
  NOT NULL DEFAULT 'raw';
UPDATE products SET category = 'refined' WHERE category = 'corporate';
UPDATE products SET category = 'raw'     WHERE category = 'casual';
ALTER TABLE products
  MODIFY category ENUM('boss','baddie','ankara','refined','raw','accessories','custom','bags')
  NOT NULL DEFAULT 'raw';
ALTER TABLE products ADD INDEX idx_products_category (category);

-- 2) Stock reservation expiry ───────────────────────────────────────────────────────────
ALTER TABLE orders
  ADD COLUMN expires_at DATETIME NULL AFTER shipping_address,
  ADD INDEX idx_orders_pay_exp (payment_status, order_status, expires_at),
  ADD INDEX idx_orders_user_created (user_id, created_at);
-- Give orders that are already holding stock a deadline so the release job can free them:
UPDATE orders
   SET expires_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL 30 MINUTE)
 WHERE payment_status = 'unpaid' AND order_status = 'pending' AND expires_at IS NULL;

-- 3) Integrity constraints (clean any bad rows first, otherwise the ALTER fails) ─────────
UPDATE product_variants SET stock_quantity = 0 WHERE stock_quantity IS NULL OR stock_quantity < 0;
ALTER TABLE product_variants
  MODIFY stock_quantity INT NOT NULL DEFAULT 0,
  ADD CONSTRAINT chk_variant_stock CHECK (stock_quantity >= 0);

-- If this fails, you have order_items with quantity <= 0 (possible if the old negative-quantity bug was exploited).
-- Inspect them:  SELECT * FROM order_items WHERE quantity <= 0;   and review those orders before continuing.
ALTER TABLE order_items ADD CONSTRAINT chk_item_qty CHECK (quantity > 0);

-- If this fails, some product has base_price <= 0: fix the price first.
ALTER TABLE products ADD CONSTRAINT chk_product_price CHECK (base_price > 0);
