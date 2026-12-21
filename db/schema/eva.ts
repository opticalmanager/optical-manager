import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  boolean,
  jsonb,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { organizations } from "./organizations";
import { profiles } from "./profiles";
import { shops } from "./shops";
import type { ExtractedBillData } from "@/types/bill-scan";

export type EvaMessageRole = "user" | "assistant" | "tool";
export type EvaAttachmentCategory = "image" | "pdf" | "spreadsheet";

export interface EvaParsedSheet {
  name: string;
  headers: string[];
  totalRows: number;
  truncated: boolean;
  previewRows: Array<Record<string, string | number | boolean | null>>;
  rows: Array<Record<string, string | number | boolean | null>>;
}

export interface EvaParsedSpreadsheet {
  sheetNames: string[];
  sheets: EvaParsedSheet[];
}
export type EvaAuditStatus = "success" | "error" | "denied";
export type EvaRiskTier = "tier_1_low" | "tier_2_high";
export type EvaPendingActionStatus =
  | "pending_approval"
  | "committed"
  | "rejected"
  | "expired"
  | "failed"
  | "reverted";
export type EvaAuditActionType =
  | "read"
  | "write_auto"
  | "write_confirmed"
  | "write_rejected"
  | "write_reverted"
  | "blocked_delete";

export type EvaBulkJobType = "bulk_price_update" | "bulk_stock_rebalance";
export type EvaBulkJobStatus =
  | "queued"
  | "running"
  | "completed"
  | "partial_failed"
  | "failed"
  | "cancelled";
export type EvaBulkJobItemStatus = "pending" | "succeeded" | "failed" | "skipped";

export type EvaInsightType =
  | "overdue_lab_orders"
  | "low_stock_critical"
  | "dead_stock_capital"
  | "high_pending_dues"
  | "revenue_anomaly"
  | "daily_briefing";
export type EvaInsightSeverity = "info" | "warning" | "critical";
export type EvaInsightStatus = "active" | "dismissed" | "resolved";

export interface EvaDiffPreviewField {
  field: string;
  label: string;
  before: string | number | boolean | null;
  after: string | number | boolean | null;
  editable?: boolean;
}

export interface EvaConcurrencySnapshot {
  updatedAt?: string | null;
  version?: number | null;
  fieldHash?: string | null;
}

export interface EvaStructuredBlock {
  type: "kpi_grid" | "table" | "chart" | "callout" | "confirmation_card" | "audit_receipt";
  title?: string;
  data: Record<string, unknown>;
}

export interface EvaToolCallMeta {
  toolName: string;
  sanitizedArgs: Record<string, unknown>;
  executionMs: number;
  rowCountReturned: number;
  status: EvaAuditStatus;
}

export interface EvaTokenUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  model?: string;
  modelUsed?: string;
  estimatedCostUsd?: number;
}

export const evaConversations = pgTable(
  "eva_conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 200 }).notNull().default("New Eva Chat"),
    shopScopeId: uuid("shop_scope_id").references(() => shops.id, {
      onDelete: "set null",
    }),
    rollingSummary: text("rolling_summary"),
    isArchived: boolean("is_archived").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    orgOwnerUpdatedIdx: index("eva_conversations_org_owner_updated_idx").on(
      table.organizationId,
      table.ownerUserId,
      table.updatedAt.desc()
    ),
    shopScopeIdx: index("eva_conversations_shop_scope_idx").on(table.shopScopeId),
  })
);

export const evaMessages = pgTable(
  "eva_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => evaConversations.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    role: varchar("role", { length: 20 }).$type<EvaMessageRole>().notNull(),
    content: text("content").notNull(),
    structuredBlocks: jsonb("structured_blocks").$type<EvaStructuredBlock[] | null>(),
    attachmentIds: jsonb("attachment_ids").$type<string[] | null>(),
    toolCallsMeta: jsonb("tool_calls_meta").$type<EvaToolCallMeta[] | null>(),
    tokenUsage: jsonb("token_usage").$type<EvaTokenUsage | null>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    convCreatedIdx: index("eva_messages_conv_created_idx").on(
      table.conversationId,
      table.createdAt.asc()
    ),
    orgIdx: index("eva_messages_org_idx").on(table.organizationId),
  })
);

export const evaPendingActions = pgTable(
  "eva_pending_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => evaConversations.id, { onDelete: "cascade" }),
    messageId: uuid("message_id").references(() => evaMessages.id, {
      onDelete: "set null",
    }),
    idempotencyKey: varchar("idempotency_key", { length: 120 }).notNull(),
    toolName: varchar("tool_name", { length: 100 }).notNull(),
    domain: varchar("domain", { length: 50 }).notNull(),
    riskTier: varchar("risk_tier", { length: 20 }).$type<EvaRiskTier>().notNull(),
    targetEntityType: varchar("target_entity_type", { length: 80 }).notNull(),
    targetEntityId: text("target_entity_id"),
    targetShopIds: jsonb("target_shop_ids")
      .$type<string[]>()
      .notNull()
      .default([]),
    proposedPayload: jsonb("proposed_payload")
      .$type<Record<string, unknown>>()
      .notNull(),
    finalPayload: jsonb("final_payload").$type<Record<string, unknown> | null>(),
    diffPreview: jsonb("diff_preview").$type<EvaDiffPreviewField[] | null>(),
    concurrencySnapshot: jsonb("concurrency_snapshot").$type<EvaConcurrencySnapshot | null>(),
    status: varchar("status", { length: 30 })
      .$type<EvaPendingActionStatus>()
      .notNull()
      .default("pending_approval"),
    rejectionReason: text("rejection_reason"),
    errorMessage: text("error_message"),
    expiresAt: timestamp("expires_at", { withTimezone: true })
      .notNull()
      .default(sql`now() + interval '15 minutes'`),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    orgIdx: index("eva_pending_actions_org_idx").on(table.organizationId),
    orgOwnerStatusExpiresIdx: index("eva_pending_actions_org_owner_status_expires_idx").on(
      table.organizationId,
      table.ownerUserId,
      table.status,
      table.expiresAt
    ),
    convCreatedIdx: index("eva_pending_actions_conv_created_idx").on(
      table.conversationId,
      table.createdAt.desc()
    ),
    idempotencyUnique: uniqueIndex("eva_pending_actions_idempotency_unique").on(
      table.idempotencyKey
    ),
  })
);

export const evaAuditLogs = pgTable(
  "eva_audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").references(() => evaConversations.id, {
      onDelete: "set null",
    }),
    toolName: varchar("tool_name", { length: 100 }).notNull(),
    actionType: varchar("action_type", { length: 30 }).$type<EvaAuditActionType>(),
    pendingActionId: uuid("pending_action_id").references(() => evaPendingActions.id, {
      onDelete: "set null",
    }),
    sanitizedArgs: jsonb("sanitized_args")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    beforeSnapshot: jsonb("before_snapshot").$type<Record<string, unknown> | null>(),
    afterSnapshot: jsonb("after_snapshot").$type<Record<string, unknown> | null>(),
    ownerEditedBeforeConfirm: boolean("owner_edited_before_confirm")
      .notNull()
      .default(false),
    rowCountReturned: integer("row_count_returned").notNull().default(0),
    executionMs: integer("execution_ms").notNull().default(0),
    status: varchar("status", { length: 20 }).$type<EvaAuditStatus>().notNull(),
    errorCode: text("error_code"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    orgCreatedIdx: index("eva_audit_logs_org_created_idx").on(
      table.organizationId,
      table.createdAt.desc()
    ),
    ownerIdx: index("eva_audit_logs_owner_idx").on(table.ownerUserId),
    convIdx: index("eva_audit_logs_conv_idx").on(table.conversationId),
  })
);

export const evaAttachments = pgTable(
  "eva_attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").references(() => evaConversations.id, {
      onDelete: "cascade",
    }),
    messageId: uuid("message_id").references(() => evaMessages.id, {
      onDelete: "set null",
    }),
    fileName: varchar("file_name", { length: 255 }).notNull(),
    mimeType: varchar("mime_type", { length: 120 }).notNull(),
    fileCategory: varchar("file_category", { length: 20 })
      .$type<EvaAttachmentCategory>()
      .notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    ephemeralBase64: text("ephemeral_base64"),
    parsedSpreadsheet: jsonb("parsed_spreadsheet").$type<EvaParsedSpreadsheet | null>(),
    extractedBillCache: jsonb("extracted_bill_cache").$type<ExtractedBillData | null>(),
    expiresAt: timestamp("expires_at", { withTimezone: true })
      .notNull()
      .default(sql`now() + interval '24 hours'`),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    orgIdx: index("eva_attachments_org_idx").on(table.organizationId),
    orgOwnerConvCreatedIdx: index("eva_attachments_org_owner_conv_created_idx").on(
      table.organizationId,
      table.ownerUserId,
      table.conversationId,
      table.createdAt.desc()
    ),
    expiresIdx: index("eva_attachments_expires_idx").on(table.expiresAt),
  })
);

export const evaBulkJobs = pgTable(
  "eva_bulk_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => evaConversations.id, { onDelete: "cascade" }),
    pendingActionId: uuid("pending_action_id")
      .notNull()
      .references(() => evaPendingActions.id, { onDelete: "cascade" }),
    jobType: varchar("job_type", { length: 40 })
      .$type<EvaBulkJobType>()
      .notNull(),
    status: varchar("status", { length: 30 })
      .$type<EvaBulkJobStatus>()
      .notNull()
      .default("queued"),
    totalItems: integer("total_items").notNull().default(0),
    processedItems: integer("processed_items").notNull().default(0),
    succeededItems: integer("succeeded_items").notNull().default(0),
    failedItems: integer("failed_items").notNull().default(0),
    chunkSize: integer("chunk_size").notNull().default(25),
    summaryMeta: jsonb("summary_meta").$type<Record<string, unknown> | null>(),
    errorMessage: text("error_message"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    orgOwnerStatusCreatedIdx: index("eva_bulk_jobs_org_owner_status_created_idx").on(
      table.organizationId,
      table.ownerUserId,
      table.status,
      table.createdAt.desc()
    ),
    pendingActionIdx: index("eva_bulk_jobs_pending_action_idx").on(
      table.pendingActionId
    ),
  })
);

export const evaBulkJobItems = pgTable(
  "eva_bulk_job_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bulkJobId: uuid("bulk_job_id")
      .notNull()
      .references(() => evaBulkJobs.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    targetEntityId: uuid("target_entity_id").notNull(),
    targetShopId: uuid("target_shop_id").references(() => shops.id, {
      onDelete: "set null",
    }),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    beforeSnapshot: jsonb("before_snapshot").$type<Record<string, unknown> | null>(),
    afterSnapshot: jsonb("after_snapshot").$type<Record<string, unknown> | null>(),
    status: varchar("status", { length: 20 })
      .$type<EvaBulkJobItemStatus>()
      .notNull()
      .default("pending"),
    errorCode: varchar("error_code", { length: 80 }),
    errorMessage: text("error_message"),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (table) => ({
    jobStatusIdx: index("eva_bulk_job_items_job_status_idx").on(
      table.bulkJobId,
      table.status
    ),
    orgIdx: index("eva_bulk_job_items_org_idx").on(table.organizationId),
  })
);

export const evaInsights = pgTable(
  "eva_insights",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    shopId: uuid("shop_id").references(() => shops.id, {
      onDelete: "cascade",
    }),
    insightType: varchar("insight_type", { length: 50 })
      .$type<EvaInsightType>()
      .notNull(),
    severity: varchar("severity", { length: 20 })
      .$type<EvaInsightSeverity>()
      .notNull()
      .default("info"),
    title: varchar("title", { length: 200 }).notNull(),
    summary: text("summary").notNull(),
    metricsPayload: jsonb("metrics_payload").$type<Record<string, unknown> | null>(),
    suggestedEvaPrompt: text("suggested_eva_prompt").notNull(),
    dedupKey: varchar("dedup_key", { length: 160 }).notNull(),
    status: varchar("status", { length: 20 })
      .$type<EvaInsightStatus>()
      .notNull()
      .default("active"),
    expiresAt: timestamp("expires_at", { withTimezone: true })
      .notNull()
      .default(sql`now() + interval '7 days'`),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    orgDedupUnique: uniqueIndex("eva_insights_org_dedup_uidx").on(
      table.organizationId,
      table.dedupKey
    ),
    orgStatusCreatedIdx: index("eva_insights_org_status_created_idx").on(
      table.organizationId,
      table.status,
      table.createdAt.desc()
    ),
  })
);

export const evaBriefingPreferences = pgTable(
  "eva_briefing_preferences",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(true),
    deliverEmail: boolean("deliver_email").notNull().default(false),
    deliverWhatsapp: boolean("deliver_whatsapp").notNull().default(false),
    recipientEmail: varchar("recipient_email", { length: 255 }),
    recipientPhone: varchar("recipient_phone", { length: 30 }),
    staleStockDays: integer("stale_stock_days").notNull().default(90),
    dueAlertThreshold: integer("due_alert_threshold").notNull().default(5000),
    lastBriefingSentAt: timestamp("last_briefing_sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    orgUnique: uniqueIndex("eva_briefing_prefs_org_uidx").on(table.organizationId),
  })
);

export const evaRateLimits = pgTable("eva_rate_limits", {
  key: text("key").primaryKey(),
  windowStart: timestamp("window_start", { withTimezone: true })
    .notNull()
    .defaultNow(),
  requestCount: integer("request_count").notNull().default(1),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type EvaConversation = typeof evaConversations.$inferSelect;
export type NewEvaConversation = typeof evaConversations.$inferInsert;
export type EvaMessage = typeof evaMessages.$inferSelect;
export type NewEvaMessage = typeof evaMessages.$inferInsert;
export type EvaAttachment = typeof evaAttachments.$inferSelect;
export type NewEvaAttachment = typeof evaAttachments.$inferInsert;
export type EvaPendingAction = typeof evaPendingActions.$inferSelect;
export type NewEvaPendingAction = typeof evaPendingActions.$inferInsert;
export type EvaAuditLog = typeof evaAuditLogs.$inferSelect;
export type NewEvaAuditLog = typeof evaAuditLogs.$inferInsert;
export type EvaBulkJob = typeof evaBulkJobs.$inferSelect;
export type NewEvaBulkJob = typeof evaBulkJobs.$inferInsert;
export type EvaBulkJobItem = typeof evaBulkJobItems.$inferSelect;
export type NewEvaBulkJobItem = typeof evaBulkJobItems.$inferInsert;
export type EvaInsight = typeof evaInsights.$inferSelect;
export type NewEvaInsight = typeof evaInsights.$inferInsert;
export type EvaBriefingPreference = typeof evaBriefingPreferences.$inferSelect;
export type NewEvaBriefingPreference = typeof evaBriefingPreferences.$inferInsert;
export type EvaRateLimit = typeof evaRateLimits.$inferSelect;
export type NewEvaRateLimit = typeof evaRateLimits.$inferInsert;
