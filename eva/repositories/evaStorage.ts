import { db } from "@/lib/drizzle";
import {
  evaConversations,
  evaMessages,
  evaAuditLogs,
  shops,
  type EvaConversation,
  type EvaMessage,
  type EvaAuditLog,
  type EvaMessageRole,
  type EvaAuditStatus,
  type EvaStructuredBlock,
  type EvaToolCallMeta,
  type EvaTokenUsage,
} from "@/db/schema";
import { eq, and, asc, desc } from "drizzle-orm";

export interface EvaTenantScope {
  organizationId: string;
  ownerUserId: string;
}

export interface CreateEvaConversationInput extends EvaTenantScope {
  title?: string;
  shopScopeId?: string | null;
}

export interface ListEvaConversationsInput extends EvaTenantScope {
  includeArchived?: boolean;
  limit?: number;
}

export interface GetEvaConversationInput extends EvaTenantScope {
  conversationId: string;
}

export interface UpdateEvaConversationInput extends EvaTenantScope {
  conversationId: string;
  title?: string;
  shopScopeId?: string | null;
  rollingSummary?: string | null;
  isArchived?: boolean;
}

export interface CreateEvaMessageInput extends EvaTenantScope {
  conversationId: string;
  role: EvaMessageRole;
  content: string;
  structuredBlocks?: EvaStructuredBlock[] | null;
  toolCallsMeta?: EvaToolCallMeta[] | null;
  tokenUsage?: EvaTokenUsage | null;
}

export interface ListEvaMessagesInput extends EvaTenantScope {
  conversationId: string;
  limit?: number;
}

export interface CreateEvaAuditLogInput extends EvaTenantScope {
  conversationId?: string | null;
  toolName: string;
  sanitizedArgs: Record<string, unknown>;
  rowCountReturned: number;
  executionMs: number;
  status: EvaAuditStatus;
  errorCode?: string | null;
}

export interface ListEvaAuditLogsInput extends EvaTenantScope {
  conversationId?: string;
  limit?: number;
}

function assertMandatoryScope(scope: EvaTenantScope): void {
  if (!scope.organizationId?.trim() || !scope.ownerUserId?.trim()) {
    throw new Error("EvaStorageError: organizationId and ownerUserId are mandatory.");
  }
}

/**
 * Verifies that a shopScopeId belongs to the caller's organization before storing it.
 */
async function assertShopBelongsToOrg(
  organizationId: string,
  shopScopeId: string
): Promise<void> {
  const [shop] = await db
    .select({ id: shops.id })
    .from(shops)
    .where(and(eq(shops.id, shopScopeId), eq(shops.organizationId, organizationId)))
    .limit(1);

  if (!shop) {
    throw new Error("EvaStorageError: Requested shopScopeId does not belong to this organization.");
  }
}

/**
 * Verifies strict ownership of a conversation by both organizationId and ownerUserId.
 */
async function assertConversationOwnership(
  scope: EvaTenantScope,
  conversationId: string
): Promise<EvaConversation> {
  assertMandatoryScope(scope);
  const [conversation] = await db
    .select()
    .from(evaConversations)
    .where(
      and(
        eq(evaConversations.id, conversationId),
        eq(evaConversations.organizationId, scope.organizationId),
        eq(evaConversations.ownerUserId, scope.ownerUserId)
      )
    )
    .limit(1);

  if (!conversation) {
    throw new Error("EvaStorageError: Conversation not found or access denied.");
  }
  return conversation;
}

// ─── Conversations CRUD ────────────────────────────────────────────────────────

export async function createEvaConversation(
  input: CreateEvaConversationInput
): Promise<EvaConversation> {
  assertMandatoryScope(input);
  if (input.shopScopeId) {
    await assertShopBelongsToOrg(input.organizationId, input.shopScopeId);
  }

  const cleanTitle = input.title?.trim().slice(0, 200) || "New Eva Chat";
  const [created] = await db
    .insert(evaConversations)
    .values({
      organizationId: input.organizationId,
      ownerUserId: input.ownerUserId,
      title: cleanTitle,
      shopScopeId: input.shopScopeId ?? null,
    })
    .returning();

  return created;
}

export async function listEvaConversations(
  input: ListEvaConversationsInput
): Promise<EvaConversation[]> {
  assertMandatoryScope(input);
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 100);

  const conditions = [
    eq(evaConversations.organizationId, input.organizationId),
    eq(evaConversations.ownerUserId, input.ownerUserId),
  ];
  if (!input.includeArchived) {
    conditions.push(eq(evaConversations.isArchived, false));
  }

  return db
    .select()
    .from(evaConversations)
    .where(and(...conditions))
    .orderBy(desc(evaConversations.updatedAt))
    .limit(limit);
}

export async function getEvaConversationById(
  input: GetEvaConversationInput
): Promise<EvaConversation | null> {
  assertMandatoryScope(input);
  const [conversation] = await db
    .select()
    .from(evaConversations)
    .where(
      and(
        eq(evaConversations.id, input.conversationId),
        eq(evaConversations.organizationId, input.organizationId),
        eq(evaConversations.ownerUserId, input.ownerUserId)
      )
    )
    .limit(1);

  return conversation ?? null;
}

export async function updateEvaConversation(
  input: UpdateEvaConversationInput
): Promise<EvaConversation> {
  await assertConversationOwnership(input, input.conversationId);

  if (input.shopScopeId) {
    await assertShopBelongsToOrg(input.organizationId, input.shopScopeId);
  }

  const updateSet: Partial<typeof evaConversations.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (input.title !== undefined) {
    updateSet.title = input.title.trim().slice(0, 200) || "New Eva Chat";
  }
  if (input.shopScopeId !== undefined) {
    updateSet.shopScopeId = input.shopScopeId;
  }
  if (input.rollingSummary !== undefined) {
    updateSet.rollingSummary = input.rollingSummary;
  }
  if (input.isArchived !== undefined) {
    updateSet.isArchived = input.isArchived;
  }

  const [updated] = await db
    .update(evaConversations)
    .set(updateSet)
    .where(
      and(
        eq(evaConversations.id, input.conversationId),
        eq(evaConversations.organizationId, input.organizationId),
        eq(evaConversations.ownerUserId, input.ownerUserId)
      )
    )
    .returning();

  return updated;
}

export async function deleteEvaConversation(
  input: GetEvaConversationInput
): Promise<boolean> {
  assertMandatoryScope(input);
  const deleted = await db
    .delete(evaConversations)
    .where(
      and(
        eq(evaConversations.id, input.conversationId),
        eq(evaConversations.organizationId, input.organizationId),
        eq(evaConversations.ownerUserId, input.ownerUserId)
      )
    )
    .returning({ id: evaConversations.id });

  return deleted.length > 0;
}

// ─── Messages CRUD ─────────────────────────────────────────────────────────────

export async function appendEvaMessage(
  input: CreateEvaMessageInput
): Promise<EvaMessage> {
  await assertConversationOwnership(input, input.conversationId);

  const now = new Date();
  return db.transaction(async (tx) => {
    const [message] = await tx
      .insert(evaMessages)
      .values({
        conversationId: input.conversationId,
        organizationId: input.organizationId,
        role: input.role,
        content: input.content,
        structuredBlocks: input.structuredBlocks ?? null,
        toolCallsMeta: input.toolCallsMeta ?? null,
        tokenUsage: input.tokenUsage ?? null,
        createdAt: now,
      })
      .returning();

    await tx
      .update(evaConversations)
      .set({ updatedAt: now })
      .where(
        and(
          eq(evaConversations.id, input.conversationId),
          eq(evaConversations.organizationId, input.organizationId),
          eq(evaConversations.ownerUserId, input.ownerUserId)
        )
      );

    return message;
  });
}

export async function listEvaMessages(
  input: ListEvaMessagesInput
): Promise<EvaMessage[]> {
  await assertConversationOwnership(input, input.conversationId);
  const limit = Math.min(Math.max(input.limit ?? 100, 1), 500);

  return db
    .select()
    .from(evaMessages)
    .where(
      and(
        eq(evaMessages.conversationId, input.conversationId),
        eq(evaMessages.organizationId, input.organizationId)
      )
    )
    .orderBy(asc(evaMessages.createdAt))
    .limit(limit);
}

// ─── Audit Logs CRUD ───────────────────────────────────────────────────────────

export async function recordEvaAuditLog(
  input: CreateEvaAuditLogInput
): Promise<EvaAuditLog> {
  assertMandatoryScope(input);
  if (input.conversationId) {
    await assertConversationOwnership(input, input.conversationId);
  }

  const [entry] = await db
    .insert(evaAuditLogs)
    .values({
      organizationId: input.organizationId,
      ownerUserId: input.ownerUserId,
      conversationId: input.conversationId ?? null,
      toolName: input.toolName,
      sanitizedArgs: input.sanitizedArgs ?? {},
      rowCountReturned: Math.max(0, Math.floor(input.rowCountReturned)),
      executionMs: Math.max(0, Math.floor(input.executionMs)),
      status: input.status,
      errorCode: input.errorCode ?? null,
    })
    .returning();

  return entry;
}

export async function listEvaAuditLogs(
  input: ListEvaAuditLogsInput
): Promise<EvaAuditLog[]> {
  assertMandatoryScope(input);
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 200);

  const conditions = [
    eq(evaAuditLogs.organizationId, input.organizationId),
    eq(evaAuditLogs.ownerUserId, input.ownerUserId),
  ];
  if (input.conversationId) {
    conditions.push(eq(evaAuditLogs.conversationId, input.conversationId));
  }

  return db
    .select()
    .from(evaAuditLogs)
    .where(and(...conditions))
    .orderBy(desc(evaAuditLogs.createdAt))
    .limit(limit);
}
