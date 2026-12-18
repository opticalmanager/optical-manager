-- Eva Phase 1: Isolated Read-Only AI Copilot Persistence Tables
-- Additive-only migration: creates eva_conversations, eva_messages, and eva_audit_logs

CREATE TABLE IF NOT EXISTS "eva_conversations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "owner_user_id" uuid NOT NULL REFERENCES "profiles"("id") ON DELETE CASCADE,
  "title" varchar(200) NOT NULL DEFAULT 'New Eva Chat',
  "shop_scope_id" uuid REFERENCES "shops"("id") ON DELETE SET NULL,
  "rolling_summary" text,
  "is_archived" boolean NOT NULL DEFAULT false,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "eva_conversations_org_owner_updated_idx"
  ON "eva_conversations" ("organization_id", "owner_user_id", "updated_at" DESC);

CREATE INDEX IF NOT EXISTS "eva_conversations_shop_scope_idx"
  ON "eva_conversations" ("shop_scope_id");

CREATE TABLE IF NOT EXISTS "eva_messages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "conversation_id" uuid NOT NULL REFERENCES "eva_conversations"("id") ON DELETE CASCADE,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "role" varchar(20) NOT NULL,
  "content" text NOT NULL,
  "structured_blocks" jsonb,
  "tool_calls_meta" jsonb,
  "token_usage" jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "eva_messages_conv_created_idx"
  ON "eva_messages" ("conversation_id", "created_at" ASC);

CREATE INDEX IF NOT EXISTS "eva_messages_org_idx"
  ON "eva_messages" ("organization_id");

CREATE TABLE IF NOT EXISTS "eva_audit_logs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "owner_user_id" uuid NOT NULL REFERENCES "profiles"("id") ON DELETE CASCADE,
  "conversation_id" uuid REFERENCES "eva_conversations"("id") ON DELETE SET NULL,
  "tool_name" varchar(100) NOT NULL,
  "sanitized_args" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "row_count_returned" integer NOT NULL DEFAULT 0,
  "execution_ms" integer NOT NULL DEFAULT 0,
  "status" varchar(20) NOT NULL,
  "error_code" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "eva_audit_logs_org_created_idx"
  ON "eva_audit_logs" ("organization_id", "created_at" DESC);

CREATE INDEX IF NOT EXISTS "eva_audit_logs_owner_idx"
  ON "eva_audit_logs" ("owner_user_id");

CREATE INDEX IF NOT EXISTS "eva_audit_logs_conv_idx"
  ON "eva_audit_logs" ("conversation_id");
