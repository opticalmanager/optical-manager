-- Enable trigram indexing for fast ILIKE '%...%' search across large multi-branch chains
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Trigram GIN indexes for instant order, invoice, customer, and line-item search
CREATE INDEX IF NOT EXISTS "invoices_invoice_number_trgm_idx" ON "invoices" USING gin ("invoice_number" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "orders_order_number_trgm_idx" ON "orders" USING gin ("order_number" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "customers_full_name_trgm_idx" ON "customers" USING gin ("full_name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "customers_phone_trgm_idx" ON "customers" USING gin ("phone" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "invoice_items_description_trgm_idx" ON "invoice_items" USING gin ("description" gin_trgm_ops);

-- Partial B-tree indexes for clinical autocomplete & low-stock header badges
CREATE INDEX IF NOT EXISTS "prescriptions_org_doctor_idx" ON "prescriptions" USING btree ("organization_id", "doctor_name") WHERE "doctor_name" IS NOT NULL AND "doctor_name" <> '';
CREATE INDEX IF NOT EXISTS "customers_org_referred_idx" ON "customers" USING btree ("organization_id", "referred_by") WHERE "referred_by" IS NOT NULL AND "referred_by" <> '';
CREATE INDEX IF NOT EXISTS "inventory_org_low_stock_idx" ON "inventory" USING btree ("organization_id") WHERE "is_active" = true AND "quantity" <= "min_quantity";

-- Partial B-tree indexes for soft-deleted order counts & lazy modal fetches
CREATE INDEX IF NOT EXISTS "invoices_shop_deleted_idx" ON "invoices" USING btree ("shop_id") WHERE "deleted_at" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "orders_shop_deleted_idx" ON "orders" USING btree ("shop_id") WHERE "deleted_at" IS NOT NULL;

-- Keyset pagination & scoped invoice-item join indexes
CREATE INDEX IF NOT EXISTS "customers_org_id_cursor_idx" ON "customers" USING btree ("organization_id", "id");
CREATE INDEX IF NOT EXISTS "inventory_org_active_cursor_idx" ON "inventory" USING btree ("organization_id", "is_active", "id");
CREATE INDEX IF NOT EXISTS "inventory_shop_active_cursor_idx" ON "inventory" USING btree ("shop_id", "is_active", "id");
CREATE INDEX IF NOT EXISTS "invoice_items_shop_invoice_idx" ON "invoice_items" USING btree ("shop_id", "invoice_id");
