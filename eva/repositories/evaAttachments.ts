import { db } from "@/lib/drizzle";
import {
  evaAttachments,
  evaConversations,
  type EvaAttachment,
  type EvaAttachmentCategory,
  type EvaParsedSpreadsheet,
} from "@/db/schema";
import { and, eq, inArray, lt, isNotNull } from "drizzle-orm";
import type { ExtractedBillData } from "@/types/bill-scan";

export interface EvaAttachmentTenantScope {
  organizationId: string;
  ownerUserId: string;
}

export interface CreateAttachmentInput extends EvaAttachmentTenantScope {
  conversationId?: string | null;
  messageId?: string | null;
  fileName: string;
  mimeType: string;
  fileCategory: EvaAttachmentCategory;
  sizeBytes: number;
  ephemeralBase64?: string | null;
  parsedSpreadsheet?: EvaParsedSpreadsheet | null;
  expiresAt?: Date;
}

function assertScope(scope: EvaAttachmentTenantScope): void {
  if (!scope.organizationId?.trim() || !scope.ownerUserId?.trim()) {
    throw new Error("EvaAttachmentsError: organizationId and ownerUserId are mandatory.");
  }
}

export async function createAttachment(
  input: CreateAttachmentInput
): Promise<EvaAttachment> {
  assertScope(input);

  if (input.conversationId) {
    const [conv] = await db
      .select({ id: evaConversations.id })
      .from(evaConversations)
      .where(
        and(
          eq(evaConversations.id, input.conversationId),
          eq(evaConversations.organizationId, input.organizationId),
          eq(evaConversations.ownerUserId, input.ownerUserId)
        )
      )
      .limit(1);

    if (!conv) {
      throw new Error("EvaAttachmentsError: Conversation not found or access denied.");
    }
  }

  const expiresAt = input.expiresAt ?? new Date(Date.now() + 24 * 60 * 60 * 1000);
  const [created] = await db
    .insert(evaAttachments)
    .values({
      organizationId: input.organizationId,
      ownerUserId: input.ownerUserId,
      conversationId: input.conversationId ?? null,
      messageId: input.messageId ?? null,
      fileName: input.fileName.slice(0, 255),
      mimeType: input.mimeType.slice(0, 120),
      fileCategory: input.fileCategory,
      sizeBytes: Math.max(0, Math.floor(input.sizeBytes)),
      ephemeralBase64: input.ephemeralBase64 ?? null,
      parsedSpreadsheet: input.parsedSpreadsheet ?? null,
      expiresAt,
    })
    .returning();

  return created;
}

export async function getAttachmentsByIds(
  scope: EvaAttachmentTenantScope & { attachmentIds: string[] }
): Promise<EvaAttachment[]> {
  assertScope(scope);
  if (!scope.attachmentIds || scope.attachmentIds.length === 0) {
    return [];
  }

  return db
    .select()
    .from(evaAttachments)
    .where(
      and(
        inArray(evaAttachments.id, scope.attachmentIds),
        eq(evaAttachments.organizationId, scope.organizationId),
        eq(evaAttachments.ownerUserId, scope.ownerUserId)
      )
    );
}

export async function attachToConversationMessage(
  scope: EvaAttachmentTenantScope & {
    attachmentIds: string[];
    conversationId: string;
    messageId: string;
  }
): Promise<number> {
  assertScope(scope);
  if (scope.attachmentIds.length === 0) return 0;

  const updated = await db
    .update(evaAttachments)
    .set({
      conversationId: scope.conversationId,
      messageId: scope.messageId,
    })
    .where(
      and(
        inArray(evaAttachments.id, scope.attachmentIds),
        eq(evaAttachments.organizationId, scope.organizationId),
        eq(evaAttachments.ownerUserId, scope.ownerUserId)
      )
    )
    .returning({ id: evaAttachments.id });

  return updated.length;
}

export async function cacheExtractedBill(
  scope: EvaAttachmentTenantScope & {
    attachmentId: string;
    extractedBillCache: ExtractedBillData;
  }
): Promise<EvaAttachment | null> {
  assertScope(scope);

  const [updated] = await db
    .update(evaAttachments)
    .set({
      extractedBillCache: scope.extractedBillCache,
    })
    .where(
      and(
        eq(evaAttachments.id, scope.attachmentId),
        eq(evaAttachments.organizationId, scope.organizationId),
        eq(evaAttachments.ownerUserId, scope.ownerUserId)
      )
    )
    .returning();

  return updated ?? null;
}

export async function purgeExpiredAttachmentBlobs(
  scope: EvaAttachmentTenantScope
): Promise<number> {
  assertScope(scope);
  const now = new Date();

  const cleared = await db
    .update(evaAttachments)
    .set({ ephemeralBase64: null })
    .where(
      and(
        eq(evaAttachments.organizationId, scope.organizationId),
        eq(evaAttachments.ownerUserId, scope.ownerUserId),
        isNotNull(evaAttachments.ephemeralBase64),
        lt(evaAttachments.expiresAt, now)
      )
    )
    .returning({ id: evaAttachments.id });

  return cleared.length;
}
