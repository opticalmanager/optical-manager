-- Performance indexes for high-volume multi-branch optical queries
CREATE INDEX IF NOT EXISTS "invoices_customer_id_idx" ON "invoices" USING btree ("customer_id");
CREATE INDEX IF NOT EXISTS "invoices_shop_created_idx" ON "invoices" USING btree ("shop_id", "created_at");
CREATE INDEX IF NOT EXISTS "invoices_org_created_idx" ON "invoices" USING btree ("organization_id", "created_at");
CREATE INDEX IF NOT EXISTS "invoices_shop_status_idx" ON "invoices" USING btree ("shop_id", "status");

CREATE INDEX IF NOT EXISTS "customers_org_phone_idx" ON "customers" USING btree ("organization_id", "phone");
CREATE INDEX IF NOT EXISTS "customers_shop_created_idx" ON "customers" USING btree ("shop_id", "created_at");
CREATE INDEX IF NOT EXISTS "customers_org_created_idx" ON "customers" USING btree ("organization_id", "created_at");
CREATE INDEX IF NOT EXISTS "customers_full_name_idx" ON "customers" USING btree ("full_name");

CREATE INDEX IF NOT EXISTS "prescriptions_shop_created_idx" ON "prescriptions" USING btree ("shop_id", "created_at");
CREATE INDEX IF NOT EXISTS "prescriptions_org_created_idx" ON "prescriptions" USING btree ("organization_id", "created_at");

CREATE INDEX IF NOT EXISTS "receipts_shop_created_idx" ON "receipts" USING btree ("shop_id", "created_at");
CREATE INDEX IF NOT EXISTS "inventory_org_active_idx" ON "inventory" USING btree ("organization_id", "is_active");
CREATE INDEX IF NOT EXISTS "orders_shop_created_idx" ON "orders" USING btree ("shop_id", "created_at");
CREATE INDEX IF NOT EXISTS "orders_org_created_idx" ON "orders" USING btree ("organization_id", "created_at");
