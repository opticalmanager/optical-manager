-- Eva Phase 2: Additive Pending Actions & Audit Log Extensions
-- Zero alterations to existing CRM business tables

CREATE TABLE IF NOT EXISTS "eva_pending_actions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "owner_user_id" uuid NOT NULL REFERENCES "profiles"("id") ON DELETE CASCADE,
  "conversation_id" uuid NOT NULL REFERENCES "eva_conversations"("id") ON DELETE CASCADE,
  "message_id" uuid REFERENCES "eva_messages"("id") ON DELETE SET NULL,
  "tool_name" varchar(100) NOT NULL,
  "tier" varchar(10) NOT NULL,
  "status" varchar(20) NOT NULL DEFAULT 'PENDING',
  "target_table" varchar(80) NOT NULL,
  "target_record_id" uuid,
  "proposed_args" jsonb NOT NULL,
  "confirmed_args" jsonb,
  "before_snapshot" jsonb,
  "after_snapshot" jsonb,
  "expected_updated_at" timestamptz,
  "snapshot_hash" varchar(64),
  "idempotency_key" varchar(120) NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "confirmed_at" timestamptz,
  "undone_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "eva_pending_actions_org_owner_status_idx"
  ON "eva_pending_actions" ("organization_id", "owner_user_id", "status", "created_at" DESC);

CREATE INDEX IF NOT EXISTS "eva_pending_actions_conv_created_idx"
  ON "eva_pending_actions" ("conversation_id", "created_at" DESC);

CREATE UNIQUE INDEX IF NOT EXISTS "eva_pending_actions_org_idempotency_unique"
  ON "eva_pending_actions" ("organization_id", "idempotency_key");

ALTER TABLE "eva_audit_logs"
  ADD COLUMN IF NOT EXISTS "action_tier" varchar(10),
  ADD COLUMN IF NOT EXISTS "pending_action_id" uuid REFERENCES "eva_pending_actions"("id") ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "before_snapshot" jsonb,
  ADD COLUMN IF NOT EXISTS "after_snapshot" jsonb;
