-- Multi-store Vendor & Purchase Ledger, Tax Preferences, Payments, and Purchase Returns

-- 1. Vendors extensions
ALTER TABLE "vendors"
  ADD COLUMN IF NOT EXISTS "tax_preference" varchar(20) NOT NULL DEFAULT 'CGST_SGST',
  ADD COLUMN IF NOT EXISTS "opening_balance" decimal(12, 2) NOT NULL DEFAULT '0.00',
  ADD COLUMN IF NOT EXISTS "current_balance" decimal(12, 2) NOT NULL DEFAULT '0.00',
  ADD COLUMN IF NOT EXISTS "aliases" jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "legacy_external_ids" jsonb NOT NULL DEFAULT '{}'::jsonb;

-- 2. Purchase Orders extensions
ALTER TABLE "purchase_orders"
  ADD COLUMN IF NOT EXISTS "due_date" date,
  ADD COLUMN IF NOT EXISTS "document_type" varchar(30) NOT NULL DEFAULT 'TAX_INVOICE',
  ADD COLUMN IF NOT EXISTS "financial_year" varchar(20),
  ADD COLUMN IF NOT EXISTS "discount_percent" decimal(5, 2) NOT NULL DEFAULT '0.00',
  ADD COLUMN IF NOT EXISTS "discount_amount" decimal(12, 2) NOT NULL DEFAULT '0.00',
  ADD COLUMN IF NOT EXISTS "paid_amount" decimal(12, 2) NOT NULL DEFAULT '0.00',
  ADD COLUMN IF NOT EXISTS "balance_due" decimal(12, 2) NOT NULL DEFAULT '0.00',
  ADD COLUMN IF NOT EXISTS "payment_status" varchar(20) NOT NULL DEFAULT 'UNPAID',
  ADD COLUMN IF NOT EXISTS "legacy_external_key" varchar(140);

CREATE INDEX IF NOT EXISTS "purchase_orders_doc_type_idx" ON "purchase_orders" ("shop_id", "document_type");
CREATE UNIQUE INDEX IF NOT EXISTS "purchase_orders_shop_legacy_key_idx" ON "purchase_orders" ("shop_id", "legacy_external_key");

-- 3. Purchase Order Items extensions
ALTER TABLE "purchase_order_items"
  ADD COLUMN IF NOT EXISTS "brand" varchar(255),
  ADD COLUMN IF NOT EXISTS "discount_percent" decimal(5, 2) NOT NULL DEFAULT '0.00',
  ADD COLUMN IF NOT EXISTS "discount_amount" decimal(10, 2) NOT NULL DEFAULT '0.00',
  ADD COLUMN IF NOT EXISTS "is_returned" boolean NOT NULL DEFAULT false;

-- 4. Inventory vendor_id FK link
ALTER TABLE "inventory"
  ADD COLUMN IF NOT EXISTS "vendor_id" uuid REFERENCES "vendors"("id") ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS "inventory_vendor_id_idx" ON "inventory" ("vendor_id");

-- 5. Vendor Payments / Supplier Ledger table
CREATE TABLE IF NOT EXISTS "vendor_payments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "shop_id" uuid NOT NULL REFERENCES "shops"("id") ON DELETE CASCADE,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "vendor_id" uuid NOT NULL REFERENCES "vendors"("id") ON DELETE CASCADE,
  "purchase_order_id" uuid REFERENCES "purchase_orders"("id") ON DELETE SET NULL,
  "voucher_number" varchar(100),
  "payment_date" date NOT NULL,
  "payment_mode" varchar(50) NOT NULL DEFAULT 'CASH',
  "transaction_type" varchar(40) NOT NULL DEFAULT 'PAYMENT',
  "opening_balance" decimal(12, 2) NOT NULL DEFAULT '0.00',
  "debit_amount" decimal(12, 2) NOT NULL DEFAULT '0.00',
  "credit_amount" decimal(12, 2) NOT NULL DEFAULT '0.00',
  "closing_balance" decimal(12, 2) NOT NULL DEFAULT '0.00',
  "remarks" text,
  "legacy_external_key" varchar(140),
  "created_by" uuid REFERENCES "profiles"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT NOW(),
  "updated_at" timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "vendor_payments_shop_vendor_date_idx" ON "vendor_payments" ("shop_id", "vendor_id", "payment_date");
CREATE INDEX IF NOT EXISTS "vendor_payments_org_vendor_idx" ON "vendor_payments" ("organization_id", "vendor_id");
CREATE INDEX IF NOT EXISTS "vendor_payments_po_id_idx" ON "vendor_payments" ("purchase_order_id");
CREATE UNIQUE INDEX IF NOT EXISTS "vendor_payments_shop_legacy_key_idx" ON "vendor_payments" ("shop_id", "legacy_external_key");

-- 6. Purchase Returns tables
CREATE TABLE IF NOT EXISTS "purchase_returns" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "shop_id" uuid NOT NULL REFERENCES "shops"("id") ON DELETE CASCADE,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "vendor_id" uuid REFERENCES "vendors"("id") ON DELETE SET NULL,
  "vendor_name" varchar(255),
  "vendor_gstin" varchar(20),
  "return_number" varchar(100) NOT NULL,
  "return_date" date NOT NULL,
  "financial_year" varchar(20),
  "gross_amount" decimal(12, 2) NOT NULL DEFAULT '0.00',
  "discount_amount" decimal(12, 2) NOT NULL DEFAULT '0.00',
  "gst_amount" decimal(12, 2) NOT NULL DEFAULT '0.00',
  "net_amount" decimal(12, 2) NOT NULL DEFAULT '0.00',
  "status" varchar(20) NOT NULL DEFAULT 'COMPLETED',
  "notes" text,
  "legacy_external_key" varchar(140),
  "created_by" uuid REFERENCES "profiles"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT NOW(),
  "updated_at" timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "purchase_returns_shop_date_idx" ON "purchase_returns" ("shop_id", "return_date");
CREATE INDEX IF NOT EXISTS "purchase_returns_org_vendor_idx" ON "purchase_returns" ("organization_id", "vendor_id");
CREATE UNIQUE INDEX IF NOT EXISTS "purchase_returns_shop_legacy_key_idx" ON "purchase_returns" ("shop_id", "legacy_external_key");

CREATE TABLE IF NOT EXISTS "purchase_return_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "purchase_return_id" uuid NOT NULL REFERENCES "purchase_returns"("id") ON DELETE CASCADE,
  "inventory_id" uuid REFERENCES "inventory"("id") ON DELETE SET NULL,
  "shop_id" uuid NOT NULL REFERENCES "shops"("id") ON DELETE CASCADE,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "serial_number" integer NOT NULL DEFAULT 1,
  "category" varchar(50),
  "hsn_code" varchar(20),
  "product_code" varchar(100),
  "brand" varchar(255),
  "product_name" varchar(255) NOT NULL,
  "retail_price" decimal(10, 2) NOT NULL DEFAULT '0.00',
  "quantity" integer NOT NULL DEFAULT 1,
  "discount_amount" decimal(10, 2) NOT NULL DEFAULT '0.00',
  "gst_percent" decimal(5, 2) NOT NULL DEFAULT '0.00',
  "gst_amount" decimal(10, 2) NOT NULL DEFAULT '0.00',
  "net_total" decimal(10, 2) NOT NULL DEFAULT '0.00',
  "created_at" timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "purchase_return_items_return_id_idx" ON "purchase_return_items" ("purchase_return_id");
CREATE INDEX IF NOT EXISTS "purchase_return_items_inventory_id_idx" ON "purchase_return_items" ("inventory_id");
CREATE INDEX IF NOT EXISTS "purchase_return_items_shop_id_idx" ON "purchase_return_items" ("shop_id");
