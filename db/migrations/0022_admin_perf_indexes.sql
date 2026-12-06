-- Super Admin Control Panel performance indexes (eliminates cross-tenant full scans & N+1 bottlenecks)
CREATE INDEX IF NOT EXISTS "invoices_created_at_idx" ON "invoices" USING btree ("created_at");
CREATE INDEX IF NOT EXISTS "shops_org_id_idx" ON "shops" USING btree ("organization_id");
CREATE INDEX IF NOT EXISTS "profiles_org_role_idx" ON "profiles" USING btree ("organization_id", "role");
CREATE INDEX IF NOT EXISTS "profiles_role_idx" ON "profiles" USING btree ("role");
CREATE INDEX IF NOT EXISTS "subscriptions_status_period_end_idx" ON "subscriptions" USING btree ("status", "current_period_end");
CREATE INDEX IF NOT EXISTS "demo_requests_created_at_idx" ON "demo_requests" USING btree ("created_at");
CREATE INDEX IF NOT EXISTS "addon_usage_created_at_idx" ON "addon_usage_logs" USING btree ("created_at");
