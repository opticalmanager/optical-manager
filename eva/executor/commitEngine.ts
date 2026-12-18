import crypto from "node:crypto";
import { db } from "@/lib/drizzle";
import {
  evaAuditLogs,
  evaConversations,
  evaMessages,
  evaPendingActions,
  type EvaPendingAction,
} from "@/db/schema";
import { and, desc, eq } from "drizzle-orm";
import type { TrustedContext } from "@/eva/security/contextGuard";
import { writeToolRegistry, type WriteToolRegistry } from "@/eva/tools/writes";
import type { EvaDryRunPreview } from "@/eva/tools/writes/types";
import {
  BusinessValidationError,
  OptimisticConflictError,
  executeDomainMutation,
  revertTier1DomainMutation,
  type DomainExecutionOutput,
  type DrizzleTx,
} from "@/eva/executor/domainExecutors";
import { processNextBulkJobChunk } from "@/eva/executor/bulkJobExecutor";

export interface CommitResponse {
  ok: boolean;
  statusCode: number;
  code: string;
  message: string;
  actionId?: string;
  idempotentReplay?: boolean;
  receipt?: {
    actionId: string;
    toolName: string;
    targetEntityType: string;
    targetEntityId: string | null;
    summaryMessage: string;
    reversible: boolean;
    beforeSnapshot: Record<string, unknown> | null;
    afterSnapshot: Record<string, unknown>;
    ownerEditedBeforeConfirm: boolean;
  };
  freshDiff?: Record<string, unknown>;
}

/**
 * Merges ONLY whitelisted editableFields into proposedPayload.
 * Rejects any attempt to override restricted fields (e.g. organizationId, shopId, id).
 */
export function mergeWhitelistedOverrides(
  proposedPayload: Record<string, unknown>,
  ownerOverrides: Record<string, unknown> | undefined,
  editableFields: string[]
):
  | { ok: true; merged: Record<string, unknown>; edited: boolean }
  | { ok: false; code: string; message: string } {
  if (!ownerOverrides || Object.keys(ownerOverrides).length === 0) {
    return { ok: true, merged: { ...proposedPayload }, edited: false };
  }

  const allowedSet = new Set(editableFields);
  const merged = { ...proposedPayload };

  for (const [key, value] of Object.entries(ownerOverrides)) {
    if (!allowedSet.has(key)) {
      return {
        ok: false,
        code: "NON_WHITELISTED_OVERRIDE",
        message: `Field "${key}" is protected and cannot be edited inline before confirmation.`,
      };
    }
    merged[key] = value;
  }

  return { ok: true, merged, edited: true };
}

export interface CommitEngineDeps {
  registry?: WriteToolRegistry;
  executeMutation?: (params: {
    tx: DrizzleTx;
    toolName: string;
    payload: Record<string, unknown>;
    ctx: TrustedContext;
    concurrencySnapshot?: EvaPendingAction["concurrencySnapshot"];
    actionId?: string;
    conversationId?: string;
  }) => Promise<DomainExecutionOutput>;
  revertMutation?: (params: {
    tx: DrizzleTx;
    toolName: string;
    targetEntityId: string;
    beforeSnapshot: Record<string, unknown>;
    afterSnapshot: Record<string, unknown>;
    ctx: TrustedContext;
  }) => Promise<string>;
}

export async function executeApprovedAction(
  actionId: string,
  trustedContext: TrustedContext,
  ownerOverrides?: Record<string, unknown>,
  deps?: CommitEngineDeps
): Promise<CommitResponse> {
  const registry = deps?.registry ?? writeToolRegistry;
  const runMutation = deps?.executeMutation ?? executeDomainMutation;

  try {
    const txResult: CommitResponse = await db.transaction(async (tx): Promise<CommitResponse> => {
      const [action] = await tx
        .select()
        .from(evaPendingActions)
        .where(
          and(
            eq(evaPendingActions.id, actionId),
            eq(evaPendingActions.organizationId, trustedContext.organizationId),
            eq(evaPendingActions.ownerUserId, trustedContext.ownerUserId)
          )
        )
        .for("update")
        .limit(1);

      if (!action) {
        return {
          ok: false,
          statusCode: 404,
          code: "ACTION_NOT_FOUND",
          message: "Pending action not found for your account.",
        };
      }

      // Idempotent replay protection
      if (action.status === "committed") {
        const [existingAudit] = await tx
          .select()
          .from(evaAuditLogs)
          .where(
            and(
              eq(evaAuditLogs.pendingActionId, action.id),
              eq(evaAuditLogs.organizationId, trustedContext.organizationId)
            )
          )
          .orderBy(desc(evaAuditLogs.createdAt))
          .limit(1);

        return {
          ok: true,
          statusCode: 200,
          code: "ALREADY_COMMITTED",
          message: "Action was already confirmed and committed.",
          actionId: action.id,
          idempotentReplay: true,
          receipt: {
            actionId: action.id,
            toolName: action.toolName,
            targetEntityType: action.targetEntityType,
            targetEntityId: action.targetEntityId,
            summaryMessage: "Already committed.",
            reversible: action.riskTier === "tier_1_low",
            beforeSnapshot: existingAudit?.beforeSnapshot ?? null,
            afterSnapshot: existingAudit?.afterSnapshot ?? {},
            ownerEditedBeforeConfirm: existingAudit?.ownerEditedBeforeConfirm ?? false,
          },
        };
      }

      if (action.status === "rejected" || action.status === "reverted") {
        return {
          ok: false,
          statusCode: 409,
          code: "ACTION_ALREADY_CLOSED",
          message: `Action is already ${action.status}.`,
        };
      }

      const now = new Date();
      if (action.status === "expired" || new Date(action.expiresAt) <= now) {
        await tx
          .update(evaPendingActions)
          .set({ status: "expired", resolvedAt: now, updatedAt: now })
          .where(eq(evaPendingActions.id, action.id));

        return {
          ok: false,
          statusCode: 410,
          code: "ACTION_EXPIRED",
          message: "This confirmation card has expired. Ask Eva to generate a fresh proposal.",
        };
      }

      const tool = registry.get(action.toolName);
      if (!tool) {
        return {
          ok: false,
          statusCode: 422,
          code: "UNKNOWN_WRITE_TOOL",
          message: `Write tool "${action.toolName}" is not available.`,
        };
      }

      const mergeRes = mergeWhitelistedOverrides(
        action.proposedPayload,
        ownerOverrides,
        tool.editableFields
      );
      if (!mergeRes.ok) {
        return {
          ok: false,
          statusCode: 422,
          code: mergeRes.code,
          message: mergeRes.message,
        };
      }

      const parsed = tool.inputSchema.safeParse(mergeRes.merged);
      if (!parsed.success) {
        return {
          ok: false,
          statusCode: 422,
          code: "INVALID_PAYLOAD",
          message: parsed.error.issues[0]?.message || "Invalid action parameters.",
        };
      }

      const dryRun = await tool.dryRunValidateAndPreview(
        parsed.data as never,
        trustedContext
      );
      if (!dryRun.ok) {
        return {
          ok: false,
          statusCode: 422,
          code: dryRun.errorCode,
          message: dryRun.message,
        };
      }

      const startedAt = Date.now();
      const execOut = await runMutation({
        tx,
        toolName: action.toolName,
        payload: parsed.data as Record<string, unknown>,
        ctx: trustedContext,
        concurrencySnapshot: action.concurrencySnapshot,
        actionId: action.id,
        conversationId: action.conversationId,
      });
      const executionMs = Date.now() - startedAt;

      await tx
        .update(evaPendingActions)
        .set({
          status: "committed",
          finalPayload: parsed.data as Record<string, unknown>,
          targetEntityId: execOut.targetEntityId ?? action.targetEntityId,
          resolvedAt: now,
          updatedAt: now,
        })
        .where(eq(evaPendingActions.id, action.id));

      await tx.insert(evaAuditLogs).values({
        organizationId: trustedContext.organizationId,
        ownerUserId: trustedContext.ownerUserId,
        conversationId: action.conversationId,
        toolName: action.toolName,
        actionType: "write_confirmed",
        pendingActionId: action.id,
        sanitizedArgs: parsed.data as Record<string, unknown>,
        beforeSnapshot: execOut.beforeSnapshot,
        afterSnapshot: execOut.afterSnapshot,
        ownerEditedBeforeConfirm: mergeRes.edited,
        rowCountReturned: 1,
        executionMs,
        status: "success",
      });

      await tx.insert(evaMessages).values({
        conversationId: action.conversationId,
        organizationId: trustedContext.organizationId,
        role: "assistant",
        content: `Confirmed & executed: ${execOut.summaryMessage}`,
        structuredBlocks: [
          {
            type: "audit_receipt",
            title: "Confirmed Action Receipt",
            data: {
              actionId: action.id,
              toolName: action.toolName,
              summaryMessage: execOut.summaryMessage,
              reversible: false,
              ownerEditedBeforeConfirm: mergeRes.edited,
            },
          },
        ],
        createdAt: now,
      });

      await tx
        .update(evaConversations)
        .set({ updatedAt: now })
        .where(eq(evaConversations.id, action.conversationId));

      return {
        ok: true,
        statusCode: 200,
        code: "COMMITTED",
        message: execOut.summaryMessage,
        actionId: action.id,
        receipt: {
          actionId: action.id,
          toolName: action.toolName,
          targetEntityType: action.targetEntityType,
          targetEntityId: execOut.targetEntityId,
          summaryMessage: execOut.summaryMessage,
          reversible: false,
          beforeSnapshot: execOut.beforeSnapshot,
          afterSnapshot: execOut.afterSnapshot,
          ownerEditedBeforeConfirm: mergeRes.edited,
        },
      };
    });

    if (
      txResult.ok &&
      typeof txResult.receipt?.afterSnapshot?.bulkJobId === "string"
    ) {
      const firstChunk = await processNextBulkJobChunk(
        txResult.receipt.afterSnapshot.bulkJobId,
        trustedContext
      );
      if (firstChunk) {
        txResult.receipt.afterSnapshot = {
          ...txResult.receipt.afterSnapshot,
          bulkJobStatus: firstChunk.job.status,
          processedItems: firstChunk.job.processedItems,
          succeededItems: firstChunk.job.succeededItems,
          failedItems: firstChunk.job.failedItems,
        };
      }
    }

    return txResult;
  } catch (err: unknown) {
    if (err instanceof OptimisticConflictError) {
      return {
        ok: false,
        statusCode: 409,
        code: "OPTIMISTIC_CONCURRENCY_CONFLICT",
        message: err.message,
        freshDiff: err.freshDiff,
      };
    }
    if (err instanceof BusinessValidationError) {
      return {
        ok: false,
        statusCode: 422,
        code: err.code,
        message: err.message,
      };
    }
    return {
      ok: false,
      statusCode: 500,
      code: "COMMIT_FAILED",
      message: "Unable to commit this action safely. No changes were applied.",
    };
  }
}

export async function executeTier1AutoAction(
  params: {
    conversationId: string;
    toolName: string;
    rawArgs: Record<string, unknown>;
    trustedContext: TrustedContext;
  },
  deps?: CommitEngineDeps
): Promise<CommitResponse> {
  const registry = deps?.registry ?? writeToolRegistry;
  const runMutation = deps?.executeMutation ?? executeDomainMutation;

  const tool = registry.get(params.toolName);
  if (!tool || tool.riskTier !== "tier_1_low") {
    return {
      ok: false,
      statusCode: 422,
      code: "TIER_1_REQUIRED",
      message: "Only Tier 1 low-risk tools can auto-execute without confirmation.",
    };
  }

  const parsed = tool.inputSchema.safeParse(params.rawArgs);
  if (!parsed.success) {
    return {
      ok: false,
      statusCode: 422,
      code: "INVALID_PAYLOAD",
      message: parsed.error.issues[0]?.message || "Invalid Tier 1 arguments.",
    };
  }

  const dryRun = await tool.dryRunValidateAndPreview(
    parsed.data as never,
    params.trustedContext
  );
  if (!dryRun.ok) {
    return {
      ok: false,
      statusCode: 422,
      code: dryRun.errorCode,
      message: dryRun.message,
    };
  }

  const preview: EvaDryRunPreview = dryRun.preview;
  const now = new Date();
  const idempotencyKey = `t1-${params.toolName}-${crypto.randomUUID()}`;

  try {
    const txResult: CommitResponse = await db.transaction(async (tx): Promise<CommitResponse> => {
      const startedAt = Date.now();
      const execOut = await runMutation({
        tx,
        toolName: params.toolName,
        payload: parsed.data as Record<string, unknown>,
        ctx: params.trustedContext,
        concurrencySnapshot: preview.concurrencySnapshot,
      });
      const executionMs = Date.now() - startedAt;

      const [createdAction] = await tx
        .insert(evaPendingActions)
        .values({
          organizationId: params.trustedContext.organizationId,
          ownerUserId: params.trustedContext.ownerUserId,
          conversationId: params.conversationId,
          idempotencyKey,
          toolName: params.toolName,
          domain: tool.domain,
          riskTier: "tier_1_low",
          targetEntityType: preview.targetEntityType,
          targetEntityId: execOut.targetEntityId ?? preview.targetEntityId,
          targetShopIds: preview.targetShopIds,
          proposedPayload: parsed.data as Record<string, unknown>,
          finalPayload: parsed.data as Record<string, unknown>,
          diffPreview: preview.diffPreview,
          concurrencySnapshot: preview.concurrencySnapshot,
          status: "committed",
          expiresAt: new Date(now.getTime() + 15 * 60 * 1000),
          resolvedAt: now,
        })
        .returning();

      await tx.insert(evaAuditLogs).values({
        organizationId: params.trustedContext.organizationId,
        ownerUserId: params.trustedContext.ownerUserId,
        conversationId: params.conversationId,
        toolName: params.toolName,
        actionType: "write_auto",
        pendingActionId: createdAction.id,
        sanitizedArgs: parsed.data as Record<string, unknown>,
        beforeSnapshot: execOut.beforeSnapshot,
        afterSnapshot: execOut.afterSnapshot,
        ownerEditedBeforeConfirm: false,
        rowCountReturned: 1,
        executionMs,
        status: "success",
      });

      return {
        ok: true,
        statusCode: 200,
        code: "AUTO_COMMITTED",
        message: execOut.summaryMessage,
        actionId: createdAction.id,
        receipt: {
          actionId: createdAction.id,
          toolName: params.toolName,
          targetEntityType: preview.targetEntityType,
          targetEntityId: execOut.targetEntityId,
          summaryMessage: execOut.summaryMessage,
          reversible: true,
          beforeSnapshot: execOut.beforeSnapshot,
          afterSnapshot: execOut.afterSnapshot,
          ownerEditedBeforeConfirm: false,
        },
      };
    });
  } catch (err: unknown) {
    if (err instanceof OptimisticConflictError) {
      return {
        ok: false,
        statusCode: 409,
        code: "OPTIMISTIC_CONCURRENCY_CONFLICT",
        message: err.message,
      };
    }
    if (err instanceof BusinessValidationError) {
      return {
        ok: false,
        statusCode: 422,
        code: err.code,
        message: err.message,
      };
    }
    return {
      ok: false,
      statusCode: 500,
      code: "AUTO_COMMIT_FAILED",
      message: "Unable to complete Tier 1 update.",
    };
  }
}

export async function revertTier1Action(
  actionId: string,
  trustedContext: TrustedContext,
  deps?: CommitEngineDeps
): Promise<CommitResponse> {
  const revertFn = deps?.revertMutation ?? revertTier1DomainMutation;

  try {
    const txResult: CommitResponse = await db.transaction(async (tx): Promise<CommitResponse> => {
      const [action] = await tx
        .select()
        .from(evaPendingActions)
        .where(
          and(
            eq(evaPendingActions.id, actionId),
            eq(evaPendingActions.organizationId, trustedContext.organizationId),
            eq(evaPendingActions.ownerUserId, trustedContext.ownerUserId)
          )
        )
        .for("update")
        .limit(1);

      if (!action) {
        return {
          ok: false,
          statusCode: 404,
          code: "ACTION_NOT_FOUND",
          message: "Action not found.",
        };
      }

      if (action.riskTier !== "tier_1_low") {
        return {
          ok: false,
          statusCode: 422,
          code: "REVERT_NOT_SUPPORTED",
          message: "Only Tier 1 low-risk auto-executed actions support 1-click revert.",
        };
      }

      if (action.status === "reverted") {
        return {
          ok: true,
          statusCode: 200,
          code: "ALREADY_REVERTED",
          message: "Action was already reverted.",
          actionId: action.id,
          idempotentReplay: true,
        };
      }

      if (action.status !== "committed" || !action.targetEntityId) {
        return {
          ok: false,
          statusCode: 409,
          code: "CANNOT_REVERT_STATE",
          message: `Cannot revert action in state "${action.status}".`,
        };
      }

      const [audit] = await tx
        .select()
        .from(evaAuditLogs)
        .where(
          and(
            eq(evaAuditLogs.pendingActionId, action.id),
            eq(evaAuditLogs.organizationId, trustedContext.organizationId)
          )
        )
        .orderBy(desc(evaAuditLogs.createdAt))
        .limit(1);

      if (!audit?.beforeSnapshot || !audit?.afterSnapshot) {
        return {
          ok: false,
          statusCode: 422,
          code: "SNAPSHOT_MISSING",
          message: "Original snapshot missing; cannot revert automatically.",
        };
      }

      const startedAt = Date.now();
      const summaryMessage = await revertFn({
        tx,
        toolName: action.toolName,
        targetEntityId: action.targetEntityId,
        beforeSnapshot: audit.beforeSnapshot,
        afterSnapshot: audit.afterSnapshot,
        ctx: trustedContext,
      });
      const executionMs = Date.now() - startedAt;

      const now = new Date();
      await tx
        .update(evaPendingActions)
        .set({ status: "reverted", resolvedAt: now, updatedAt: now })
        .where(eq(evaPendingActions.id, action.id));

      await tx.insert(evaAuditLogs).values({
        organizationId: trustedContext.organizationId,
        ownerUserId: trustedContext.ownerUserId,
        conversationId: action.conversationId,
        toolName: action.toolName,
        actionType: "write_reverted",
        pendingActionId: action.id,
        sanitizedArgs: { revertedActionId: action.id },
        beforeSnapshot: audit.afterSnapshot,
        afterSnapshot: audit.beforeSnapshot,
        ownerEditedBeforeConfirm: false,
        rowCountReturned: 1,
        executionMs,
        status: "success",
      });

      await tx.insert(evaMessages).values({
        conversationId: action.conversationId,
        organizationId: trustedContext.organizationId,
        role: "assistant",
        content: `Reverted: ${summaryMessage}`,
        createdAt: now,
      });

      return {
        ok: true,
        statusCode: 200,
        code: "REVERTED",
        message: summaryMessage,
        actionId: action.id,
      };
    });
  } catch (err: unknown) {
    if (err instanceof OptimisticConflictError) {
      return {
        ok: false,
        statusCode: 409,
        code: "OPTIMISTIC_CONCURRENCY_CONFLICT",
        message: err.message,
      };
    }
    if (err instanceof BusinessValidationError) {
      return {
        ok: false,
        statusCode: 422,
        code: err.code,
        message: err.message,
      };
    }
    return {
      ok: false,
      statusCode: 500,
      code: "REVERT_FAILED",
      message: "Unable to revert action safely.",
    };
  }
}

export async function rejectPendingAction(
  actionId: string,
  trustedContext: TrustedContext,
  reason?: string
): Promise<CommitResponse> {
  return db.transaction(async (tx) => {
    const [action] = await tx
      .select()
      .from(evaPendingActions)
      .where(
        and(
          eq(evaPendingActions.id, actionId),
          eq(evaPendingActions.organizationId, trustedContext.organizationId),
          eq(evaPendingActions.ownerUserId, trustedContext.ownerUserId)
        )
      )
      .for("update")
      .limit(1);

    if (!action) {
      return {
        ok: false,
        statusCode: 404,
        code: "ACTION_NOT_FOUND",
        message: "Pending action not found.",
      };
    }

    if (action.status !== "pending_approval") {
      return {
        ok: false,
        statusCode: 409,
        code: "ACTION_ALREADY_CLOSED",
        message: `Action is already ${action.status}.`,
      };
    }

    const now = new Date();
    const cleanReason = reason?.trim() || "Cancelled by Owner.";
    await tx
      .update(evaPendingActions)
      .set({
        status: "rejected",
        rejectionReason: cleanReason,
        resolvedAt: now,
        updatedAt: now,
      })
      .where(eq(evaPendingActions.id, action.id));

    await tx.insert(evaAuditLogs).values({
      organizationId: trustedContext.organizationId,
      ownerUserId: trustedContext.ownerUserId,
      conversationId: action.conversationId,
      toolName: action.toolName,
      actionType: "write_rejected",
      pendingActionId: action.id,
      sanitizedArgs: { reason: cleanReason },
      rowCountReturned: 0,
      executionMs: 0,
      status: "success",
    });

    await tx.insert(evaMessages).values({
      conversationId: action.conversationId,
      organizationId: trustedContext.organizationId,
      role: "assistant",
      content: `Action proposal (${action.toolName}) was rejected by Owner${reason ? `: "${cleanReason}"` : "."} No CRM changes were made.`,
      createdAt: now,
    });

    return {
      ok: true,
      statusCode: 200,
      code: "REJECTED",
      message: "Pending action rejected.",
      actionId: action.id,
    };
  });
}
