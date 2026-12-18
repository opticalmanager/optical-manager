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
import { organizations } from "./organizations";
import { profiles } from "./profiles";
import { shops } from "./shops";

export type EvaMessageRole = "user" | "assistant" | "tool";
export type EvaAuditStatus = "success" | "error" | "denied";
export type EvaActionTier = "READ" | "TIER_1" | "TIER_2" | "BLOCKED";
export type EvaPendingActionTier = "TIER_1" | "TIER_2";
export type EvaPendingActionStatus =
  | "PENDING"
  | "CONFIRMED"
  | "REJECTED"
  | "EXPIRED"
  | "FAILED"
  | "UNDONE";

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
    toolName: varchar("tool_name", { length: 100 }).notNull(),
    tier: varchar("tier", { length: 10 }).$type<EvaPendingActionTier>().notNull(),
    status: varchar("status", { length: 20 })
      .$type<EvaPendingActionStatus>()
      .notNull()
      .default("PENDING"),
    targetTable: varchar("target_table", { length: 80 }).notNull(),
    targetRecordId: uuid("target_record_id"),
    proposedArgs: jsonb("proposed_args")
      .$type<Record<string, unknown>>()
      .notNull(),
    confirmedArgs: jsonb("confirmed_args").$type<Record<string, unknown> | null>(),
    beforeSnapshot: jsonb("before_snapshot").$type<Record<string, unknown> | null>(),
    afterSnapshot: jsonb("after_snapshot").$type<Record<string, unknown> | null>(),
    expectedUpdatedAt: timestamp("expected_updated_at", { withTimezone: true }),
    snapshotHash: varchar("snapshot_hash", { length: 64 }),
    idempotencyKey: varchar("idempotency_key", { length: 120 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    undoneAt: timestamp("undone_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    orgOwnerStatusCreatedIdx: index("eva_pending_actions_org_owner_status_idx").on(
      table.organizationId,
      table.ownerUserId,
      table.status,
      table.createdAt.desc()
    ),
    convCreatedIdx: index("eva_pending_actions_conv_created_idx").on(
      table.conversationId,
      table.createdAt.desc()
    ),
    orgIdempotencyUnique: uniqueIndex("eva_pending_actions_org_idempotency_unique").on(
      table.organizationId,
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
    actionTier: varchar("action_tier", { length: 10 }).$type<EvaActionTier>(),
    pendingActionId: uuid("pending_action_id").references(() => evaPendingActions.id, {
      onDelete: "set null",
    }),
    sanitizedArgs: jsonb("sanitized_args")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    beforeSnapshot: jsonb("before_snapshot").$type<Record<string, unknown> | null>(),
    afterSnapshot: jsonb("after_snapshot").$type<Record<string, unknown> | null>(),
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

export type EvaConversation = typeof evaConversations.$inferSelect;
export type NewEvaConversation = typeof evaConversations.$inferInsert;
export type EvaMessage = typeof evaMessages.$inferSelect;
export type NewEvaMessage = typeof evaMessages.$inferInsert;
export type EvaPendingAction = typeof evaPendingActions.$inferSelect;
export type NewEvaPendingAction = typeof evaPendingActions.$inferInsert;
export type EvaAuditLog = typeof evaAuditLogs.$inferSelect;
export type NewEvaAuditLog = typeof evaAuditLogs.$inferInsert;
