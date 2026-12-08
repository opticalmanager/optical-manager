-- Lens Fitting Lab Job Cards & Line Items

CREATE TABLE IF NOT EXISTS "lens_fittings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "shop_id" uuid NOT NULL REFERENCES "shops"("id") ON DELETE CASCADE,
  "invoice_id" uuid NOT NULL REFERENCES "invoices"("id") ON DELETE CASCADE,
  "order_id" uuid REFERENCES "orders"("id") ON DELETE SET NULL,
  "customer_id" uuid NOT NULL REFERENCES "customers"("id") ON DELETE CASCADE,
  "vendor_id" uuid REFERENCES "vendors"("id") ON DELETE SET NULL,
  "job_card_number" varchar(60) NOT NULL,
  "job_date" varchar(20) NOT NULL,
  "due_date" varchar(20),
  "order_time" varchar(20),
  "challan_number" varchar(100),
  "challan_date" varchar(20),
  "dealer_name" varchar(255),
  "item_type" varchar(30) NOT NULL DEFAULT 'SP',
  "is_ordered" boolean NOT NULL DEFAULT false,
  "ordered_date" varchar(20),
  "is_received" boolean NOT NULL DEFAULT false,
  "received_date" varchar(20),
  "is_qc_done" boolean NOT NULL DEFAULT false,
  "qc_date" varchar(20),
  "is_ready" boolean NOT NULL DEFAULT false,
  "ready_date" varchar(20),
  "ready_time" varchar(20),
  "is_delivered" boolean NOT NULL DEFAULT false,
  "delivered_date" varchar(20),
  "is_cancelled" boolean NOT NULL DEFAULT false,
  "is_returned" boolean NOT NULL DEFAULT false,
  "is_damaged" boolean NOT NULL DEFAULT false,
  "remarks" text,
  "total_quantity" integer NOT NULL DEFAULT 0,
  "total_amount" decimal(10, 2) NOT NULL DEFAULT '0.00',
  "created_by" uuid REFERENCES "profiles"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT NOW(),
  "updated_at" timestamptz NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS "lens_fittings_invoice_id_unique" ON "lens_fittings" ("invoice_id");
CREATE INDEX IF NOT EXISTS "lens_fittings_shop_id_idx" ON "lens_fittings" ("shop_id");
CREATE INDEX IF NOT EXISTS "lens_fittings_org_id_idx" ON "lens_fittings" ("organization_id");
CREATE INDEX IF NOT EXISTS "lens_fittings_job_card_idx" ON "lens_fittings" ("shop_id", "job_card_number");

CREATE TABLE IF NOT EXISTS "lens_fitting_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "fitting_id" uuid NOT NULL REFERENCES "lens_fittings"("id") ON DELETE CASCADE,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "invoice_item_id" uuid REFERENCES "invoice_items"("id") ON DELETE SET NULL,
  "brand" varchar(120),
  "description" varchar(255) NOT NULL,
  "rate" decimal(10, 2) NOT NULL DEFAULT '0.00',
  "quantity" integer NOT NULL DEFAULT 1,
  "total" decimal(10, 2) NOT NULL DEFAULT '0.00',
  "is_returned" boolean NOT NULL DEFAULT false,
  "created_at" timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "lens_fitting_items_fitting_id_idx" ON "lens_fitting_items" ("fitting_id");
CREATE INDEX IF NOT EXISTS "lens_fitting_items_org_id_idx" ON "lens_fitting_items" ("organization_id");
