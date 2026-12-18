-- Eva Phase 3.2: Pool-Safe Bulk Jobs & Chunked Execution Tables
-- Additive-only: zero alterations to existing CRM business tables

CREATE TABLE IF NOT EXISTS "eva_bulk_jobs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "owner_user_id" uuid NOT NULL REFERENCES "profiles"("id") ON DELETE CASCADE,
  "conversation_id" uuid NOT NULL REFERENCES "eva_conversations"("id") ON DELETE CASCADE,
  "pending_action_id" uuid NOT NULL REFERENCES "eva_pending_actions"("id") ON DELETE CASCADE,
  "job_type" varchar(40) NOT NULL,
  "status" varchar(30) DEFAULT 'queued' NOT NULL,
  "total_items" integer DEFAULT 0 NOT NULL,
  "processed_items" integer DEFAULT 0 NOT NULL,
  "succeeded_items" integer DEFAULT 0 NOT NULL,
  "failed_items" integer DEFAULT 0 NOT NULL,
  "chunk_size" integer DEFAULT 25 NOT NULL,
  "summary_meta" jsonb,
  "error_message" text,
  "started_at" timestamptz,
  "completed_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "eva_bulk_jobs_org_owner_status_created_idx"
  ON "eva_bulk_jobs" ("organization_id", "owner_user_id", "status", "created_at" DESC);

CREATE INDEX IF NOT EXISTS "eva_bulk_jobs_pending_action_idx"
  ON "eva_bulk_jobs" ("pending_action_id");

CREATE TABLE IF NOT EXISTS "eva_bulk_job_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "bulk_job_id" uuid NOT NULL REFERENCES "eva_bulk_jobs"("id") ON DELETE CASCADE,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "target_entity_id" uuid NOT NULL,
  "target_shop_id" uuid REFERENCES "shops"("id") ON DELETE SET NULL,
  "payload" jsonb NOT NULL,
  "before_snapshot" jsonb,
  "after_snapshot" jsonb,
  "status" varchar(20) DEFAULT 'pending' NOT NULL,
  "error_code" varchar(80),
  "error_message" text,
  "processed_at" timestamptz
);

CREATE INDEX IF NOT EXISTS "eva_bulk_job_items_job_status_idx"
  ON "eva_bulk_job_items" ("bulk_job_id", "status");

CREATE INDEX IF NOT EXISTS "eva_bulk_job_items_org_idx"
  ON "eva_bulk_job_items" ("organization_id");
