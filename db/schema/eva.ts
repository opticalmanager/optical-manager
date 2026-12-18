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
