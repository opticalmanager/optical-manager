-- Eva Multimodal M1: Isolated Attachment Storage & Message Attachment References
-- Zero alterations to existing CRM business tables

CREATE TABLE IF NOT EXISTS "eva_attachments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "owner_user_id" uuid NOT NULL REFERENCES "profiles"("id") ON DELETE CASCADE,
  "conversation_id" uuid REFERENCES "eva_conversations"("id") ON DELETE CASCADE,
  "message_id" uuid REFERENCES "eva_messages"("id") ON DELETE SET NULL,
  "file_name" varchar(255) NOT NULL,
  "mime_type" varchar(120) NOT NULL,
  "file_category" varchar(20) NOT NULL,
  "size_bytes" integer NOT NULL,
  "ephemeral_base64" text,
  "parsed_spreadsheet" jsonb,
  "extracted_bill_cache" jsonb,
  "expires_at" timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "eva_attachments_org_idx"
  ON "eva_attachments" ("organization_id");

CREATE INDEX IF NOT EXISTS "eva_attachments_org_owner_conv_created_idx"
  ON "eva_attachments" ("organization_id", "owner_user_id", "conversation_id", "created_at" DESC);

CREATE INDEX IF NOT EXISTS "eva_attachments_expires_idx"
  ON "eva_attachments" ("expires_at");

ALTER TABLE "eva_messages"
  ADD COLUMN IF NOT EXISTS "attachment_ids" jsonb;
