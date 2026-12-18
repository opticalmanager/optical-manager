-- Eva Phase 2: Additive Pending Actions & Audit Log Extensions
-- Zero alterations to existing CRM business tables

CREATE TABLE IF NOT EXISTS "eva_pending_actions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "owner_user_id" uuid NOT NULL REFERENCES "profiles"("id") ON DELETE CASCADE,
  "conversation_id" uuid NOT NULL REFERENCES "eva_conversations"("id") ON DELETE CASCADE,
  "message_id" uuid REFERENCES "eva_messages"("id") ON DELETE SET NULL,
  "idempotency_key" varchar(120) NOT NULL,
  "tool_name" varchar(100) NOT NULL,
  "domain" varchar(50) NOT NULL,
  "risk_tier" varchar(20) NOT NULL,
  "target_entity_type" varchar(80) NOT NULL,
  "target_entity_id" text,
  "target_shop_ids" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "proposed_payload" jsonb NOT NULL,
  "final_payload" jsonb,
  "diff_preview" jsonb,
  "concurrency_snapshot" jsonb,
  "status" varchar(30) NOT NULL DEFAULT 'pending_approval',
  "rejection_reason" text,
  "error_message" text,
  "expires_at" timestamptz NOT NULL DEFAULT (now() + interval '15 minutes'),
  "resolved_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "eva_pending_actions_org_idx"
  ON "eva_pending_actions" ("organization_id");

CREATE INDEX IF NOT EXISTS "eva_pending_actions_org_owner_status_expires_idx"
  ON "eva_pending_actions" ("organization_id", "owner_user_id", "status", "expires_at");

CREATE INDEX IF NOT EXISTS "eva_pending_actions_conv_created_idx"
  ON "eva_pending_actions" ("conversation_id", "created_at" DESC);

CREATE UNIQUE INDEX IF NOT EXISTS "eva_pending_actions_idempotency_unique"
  ON "eva_pending_actions" ("idempotency_key");

ALTER TABLE "eva_audit_logs"
  ADD COLUMN IF NOT EXISTS "action_type" varchar(30),
  ADD COLUMN IF NOT EXISTS "pending_action_id" uuid REFERENCES "eva_pending_actions"("id") ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "before_snapshot" jsonb,
  ADD COLUMN IF NOT EXISTS "after_snapshot" jsonb,
  ADD COLUMN IF NOT EXISTS "owner_edited_before_confirm" boolean NOT NULL DEFAULT false;
