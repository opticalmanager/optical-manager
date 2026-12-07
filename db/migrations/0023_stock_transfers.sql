-- Inter-Store Stock Transfers & Audit Movement Types

-- 1. Extend movement_type enum cleanly for inter-store transfers
ALTER TYPE "movement_type" ADD VALUE IF NOT EXISTS 'TRANSFER_OUT';
ALTER TYPE "movement_type" ADD VALUE IF NOT EXISTS 'TRANSFER_IN';

-- 2. Stock Transfer workflow status enum
DO $$ BEGIN
  CREATE TYPE "stock_transfer_status" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- 3. Stock Transfers header table
CREATE TABLE IF NOT EXISTS "stock_transfers" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "from_shop_id" uuid NOT NULL REFERENCES "shops"("id") ON DELETE CASCADE,
  "to_shop_id" uuid NOT NULL REFERENCES "shops"("id") ON DELETE CASCADE,
  "transfer_number" varchar(100) NOT NULL,
  "transfer_date" date NOT NULL,
  "source_purchase_order_id" uuid REFERENCES "purchase_orders"("id") ON DELETE SET NULL,
  "source_purchase_number" varchar(100),
  "status" "stock_transfer_status" NOT NULL DEFAULT 'PENDING',
  "total_items" integer NOT NULL DEFAULT 0,
  "total_quantity" integer NOT NULL DEFAULT 0,
  "total_value" decimal(12, 2) NOT NULL DEFAULT '0.00',
  "dispatch_notes" text,
  "rejection_reason" text,
  "dispatched_by" uuid REFERENCES "profiles"("id") ON DELETE SET NULL,
  "dispatched_by_name" varchar(255),
  "dispatched_at" timestamptz NOT NULL DEFAULT NOW(),
  "approved_by" uuid REFERENCES "profiles"("id") ON DELETE SET NULL,
  "approved_by_name" varchar(255),
  "approved_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT NOW(),
  "updated_at" timestamptz NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS "stock_transfers_org_number_idx"
  ON "stock_transfers" ("organization_id", "transfer_number");
CREATE INDEX IF NOT EXISTS "stock_transfers_to_shop_status_idx"
  ON "stock_transfers" ("organization_id", "to_shop_id", "status");
CREATE INDEX IF NOT EXISTS "stock_transfers_from_shop_created_idx"
  ON "stock_transfers" ("organization_id", "from_shop_id", "created_at");

-- 4. Stock Transfer line items table
CREATE TABLE IF NOT EXISTS "stock_transfer_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "transfer_id" uuid NOT NULL REFERENCES "stock_transfers"("id") ON DELETE CASCADE,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "source_inventory_id" uuid REFERENCES "inventory"("id") ON DELETE SET NULL,
  "destination_inventory_id" uuid REFERENCES "inventory"("id") ON DELETE SET NULL,
  "product_name" varchar(255) NOT NULL,
  "product_code" varchar(100),
  "sku" varchar(100),
  "category" varchar(50) NOT NULL,
  "brand" varchar(255),
  "model" varchar(255),
  "hsn_code" varchar(20),
  "quantity" integer NOT NULL DEFAULT 1,
  "cost_price" decimal(10, 2) NOT NULL DEFAULT '0.00',
  "selling_price" decimal(10, 2) NOT NULL DEFAULT '0.00',
  "line_total" decimal(12, 2) NOT NULL DEFAULT '0.00',
  "cgst_percent" decimal(5, 2) NOT NULL DEFAULT '0.00',
  "sgst_percent" decimal(5, 2) NOT NULL DEFAULT '0.00',
  "igst_percent" decimal(5, 2) NOT NULL DEFAULT '0.00',
  "batch_number" varchar(100),
  "expiry_date" date,
  "requires_expiry_tracking" boolean NOT NULL DEFAULT false,
  "spec_snapshot" jsonb,
  "created_at" timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "stock_transfer_items_transfer_idx"
  ON "stock_transfer_items" ("transfer_id");
CREATE INDEX IF NOT EXISTS "stock_transfer_items_source_inv_idx"
  ON "stock_transfer_items" ("source_inventory_id");
