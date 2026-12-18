-- Eva Phase 3.3: Proactive Insights, Anomaly Detection & Briefing Preferences
-- Additive-only: zero alterations to existing CRM business tables

CREATE TABLE IF NOT EXISTS "eva_insights" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "shop_id" uuid REFERENCES "shops"("id") ON DELETE CASCADE,
  "insight_type" varchar(50) NOT NULL,
  "severity" varchar(20) DEFAULT 'info' NOT NULL,
  "title" varchar(200) NOT NULL,
  "summary" text NOT NULL,
  "metrics_payload" jsonb,
  "suggested_eva_prompt" text NOT NULL,
  "dedup_key" varchar(160) NOT NULL,
  "status" varchar(20) DEFAULT 'active' NOT NULL,
  "expires_at" timestamptz DEFAULT (now() + interval '7 days') NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "eva_insights_org_dedup_uidx"
  ON "eva_insights" ("organization_id", "dedup_key");

CREATE INDEX IF NOT EXISTS "eva_insights_org_status_created_idx"
  ON "eva_insights" ("organization_id", "status", "created_at" DESC);

CREATE TABLE IF NOT EXISTS "eva_briefing_preferences" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "owner_user_id" uuid NOT NULL REFERENCES "profiles"("id") ON DELETE CASCADE,
  "enabled" boolean DEFAULT true NOT NULL,
  "deliver_email" boolean DEFAULT false NOT NULL,
  "deliver_whatsapp" boolean DEFAULT false NOT NULL,
  "recipient_email" varchar(255),
  "recipient_phone" varchar(30),
  "stale_stock_days" integer DEFAULT 90 NOT NULL,
  "due_alert_threshold" integer DEFAULT 5000 NOT NULL,
  "last_briefing_sent_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "eva_briefing_prefs_org_uidx"
  ON "eva_briefing_preferences" ("organization_id");
