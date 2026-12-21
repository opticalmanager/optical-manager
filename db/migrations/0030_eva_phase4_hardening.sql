-- Eva Phase 4.2: Production Security Hardening
-- 1. Persistent PostgreSQL rate-limiting table (`eva_rate_limits`)
-- 2. Defense-in-depth RLS on all `eva_*` tables (non-breaking for server-side postgres/service_role
--    connections used by Drizzle; blocks accidental direct anon/authenticated PostgREST access).

CREATE TABLE IF NOT EXISTS "eva_rate_limits" (
  "key" text PRIMARY KEY NOT NULL,
  "window_start" timestamptz NOT NULL DEFAULT now(),
  "request_count" integer NOT NULL DEFAULT 1,
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "eva_rate_limits_updated_at_idx"
  ON "eva_rate_limits" ("updated_at");

-- Enable Row-Level Security without FORCE so the server-side Drizzle postgres role
-- continues working with zero regression, while Supabase anon/authenticated roles are denied.
ALTER TABLE "eva_conversations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "eva_messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "eva_pending_actions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "eva_audit_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "eva_attachments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "eva_bulk_jobs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "eva_bulk_job_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "eva_insights" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "eva_briefing_preferences" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "eva_rate_limits" ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl text;
  eva_tables text[] := ARRAY[
    'eva_conversations',
    'eva_messages',
    'eva_pending_actions',
    'eva_audit_logs',
    'eva_attachments',
    'eva_bulk_jobs',
    'eva_bulk_job_items',
    'eva_insights',
    'eva_briefing_preferences',
    'eva_rate_limits'
  ];
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('anon', 'authenticated')) THEN
    FOREACH tbl IN ARRAY eva_tables LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I', 'deny_direct_client_access_' || tbl, tbl);
      EXECUTE format(
        'CREATE POLICY %I ON %I FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)',
        'deny_direct_client_access_' || tbl,
        tbl
      );
    END LOOP;
  END IF;
END $$;
