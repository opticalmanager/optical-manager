import { db } from "@/lib/drizzle";
import {
  evaBulkJobItems,
  evaBulkJobs,
  inventory,
  stockMovements,
  type EvaBulkJob,
  type EvaBulkJobItem,
  type EvaBulkJobType,
} from "@/db/schema";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import {
  resolveScopedShopIds,
  type TrustedContext,
} from "@/eva/security/contextGuard";
import {
  EVA_BULK_MAX_PRICE_SKUS,
  buildBulkPriceFilterConditions,
  computeBulkAdjustedPrice,
  type DraftBulkPriceUpdateInput,
  type DraftBulkStockRebalanceInput,
} from "@/eva/tools/writes/bulk/bulkWriteTools";
import { createStockTransfer } from "@/services/stock-transfer.service";

export const EVA_BULK_CHUNK_SIZE = 25;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DrizzleTx = any;

export interface BulkJobProgressResult {
  job: EvaBulkJob;
  recentFailedItems: Array<{
    id: string;
    targetEntityId: string;
    errorCode: string | null;
    errorMessage: string | null;
  }>;
}

export async function enqueueBulkJobInTx(params: {
  tx: DrizzleTx;
  organizationId: string;
  ownerUserId: string;
  conversationId: string;
  pendingActionId: string;
  jobType: EvaBulkJobType;
  payload: Record<string, unknown>;
  ctx: TrustedContext;
}): Promise<{ bulkJobId: string; totalItems: number }> {
  const { tx, organizationId, ownerUserId, conversationId, pendingActionId, jobType, payload, ctx } =
    params;

  let itemInserts: Array<{
    targetEntityId: string;
    targetShopId: string | null;
    payload: Record<string, unknown>;
  }> = [];

  if (jobType === "bulk_price_update") {
    const input = payload as unknown as DraftBulkPriceUpdateInput;
    const scopedShopIds = await resolveScopedShopIds(ctx, input.shopIds);
    const whereClause = buildBulkPriceFilterConditions(
      organizationId,
      scopedShopIds,
      input
    );
    const rows = await tx
      .select({
        id: inventory.id,
        shopId: inventory.shopId,
        price: inventory.price,
      })
      .from(inventory)
      .where(whereClause)
      .orderBy(asc(inventory.id))
      .limit(EVA_BULK_MAX_PRICE_SKUS);

    itemInserts = rows.map((r: { id: string; shopId: string; price: string | null }) => ({
      targetEntityId: r.id,
      targetShopId: r.shopId,
      payload: {
        adjustmentType: input.adjustmentType,
        value: input.value,
        roundingRule: input.roundingRule,
        reason: input.reason,
        targetField: input.targetField,
      },
    }));
  } else {
    const input = payload as unknown as DraftBulkStockRebalanceInput;
    itemInserts = input.items.map((it) => ({
      targetEntityId: it.inventoryId,
      targetShopId: input.sourceShopId,
      payload: {
        sourceShopId: input.sourceShopId,
        destinationShopId: input.destinationShopId,
        quantity: it.quantity,
        notes: input.notes || "Bulk rebalance via Eva",
      },
    }));
  }

  const now = new Date();
  const [createdJob] = await tx
    .insert(evaBulkJobs)
    .values({
      organizationId,
      ownerUserId,
      conversationId,
      pendingActionId,
      jobType,
      status: itemInserts.length === 0 ? "completed" : "queued",
      totalItems: itemInserts.length,
      processedItems: 0,
      succeededItems: 0,
      failedItems: 0,
      chunkSize: EVA_BULK_CHUNK_SIZE,
      summaryMeta: {
        jobType,
        totalItems: itemInserts.length,
      },
      createdAt: now,
      updatedAt: now,
      ...(itemInserts.length === 0 ? { completedAt: now } : {}),
    })
    .returning();

  if (itemInserts.length > 0) {
    await tx.insert(evaBulkJobItems).values(
      itemInserts.map((item) => ({
        bulkJobId: createdJob.id,
        organizationId,
        targetEntityId: item.targetEntityId,
        targetShopId: item.targetShopId,
        payload: item.payload,
        status: "pending" as const,
      }))
    );
  }

  return {
    bulkJobId: createdJob.id,
    totalItems: itemInserts.length,
  };
}

export async function processNextBulkJobChunk(
  bulkJobId: string,
  trustedContext: TrustedContext,
  deps?: {
    transferFn?: typeof createStockTransfer;
  }
): Promise<BulkJobProgressResult | null> {
  const chunkOutcome = await db.transaction(async (tx) => {
    const [job] = await tx
      .select()
      .from(evaBulkJobs)
      .where(
        and(
          eq(evaBulkJobs.id, bulkJobId),
          eq(evaBulkJobs.organizationId, trustedContext.organizationId),
          eq(evaBulkJobs.ownerUserId, trustedContext.ownerUserId)
        )
      )
      .for("update")
      .limit(1);

    if (!job) return null;

    if (
      job.status === "completed" ||
      job.status === "partial_failed" ||
      job.status === "failed" ||
      job.status === "cancelled"
    ) {
      return { job, alreadyTerminal: true as const };
    }

    const now = new Date();
    const lockedItemsResult = await tx.execute(sql`
      SELECT id, bulk_job_id, organization_id, target_entity_id, target_shop_id, payload, status
      FROM eva_bulk_job_items
      WHERE bulk_job_id = ${bulkJobId}
        AND organization_id = ${trustedContext.organizationId}
        AND status = 'pending'
      ORDER BY target_entity_id ASC
      LIMIT ${job.chunkSize}
      FOR UPDATE SKIP LOCKED
    `);

    const pendingItems = (lockedItemsResult as unknown as Array<{
      id: string;
      target_entity_id: string;
      target_shop_id: string | null;
      payload: Record<string, unknown>;
    }>);

    if (pendingItems.length === 0) {
      const [agg] = await tx
        .select({
          processed: sql<number>`COUNT(*) FILTER (WHERE ${evaBulkJobItems.status} IN ('succeeded', 'failed', 'skipped'))::int`,
          succeeded: sql<number>`COUNT(*) FILTER (WHERE ${evaBulkJobItems.status} = 'succeeded')::int`,
          failed: sql<number>`COUNT(*) FILTER (WHERE ${evaBulkJobItems.status} = 'failed')::int`,
        })
        .from(evaBulkJobItems)
        .where(eq(evaBulkJobItems.bulkJobId, bulkJobId));

      const finalStatus =
        Number(agg?.failed || 0) > 0 ? "partial_failed" : "completed";
      const [updatedJob] = await tx
        .update(evaBulkJobs)
        .set({
          status: finalStatus,
          processedItems: Number(agg?.processed || 0),
          succeededItems: Number(agg?.succeeded || 0),
          failedItems: Number(agg?.failed || 0),
          completedAt: job.completedAt ?? now,
          updatedAt: now,
        })
        .where(eq(evaBulkJobs.id, bulkJobId))
        .returning();

      return { job: updatedJob, alreadyTerminal: false as const };
    }

    const targetIds = Array.from(
      new Set(pendingItems.map((it) => it.target_entity_id))
    ).sort();

    const invRows = await tx
      .select()
      .from(inventory)
      .where(
        and(
          eq(inventory.organizationId, trustedContext.organizationId),
          inArray(inventory.id, targetIds)
        )
      )
      .orderBy(asc(inventory.id))
      .for("update");

    const invMap = new Map<string, (typeof invRows)[number]>(
      invRows.map((r) => [r.id, r])
    );

    if (job.jobType === "bulk_price_update") {
      for (const item of pendingItems) {
        const inv = invMap.get(item.target_entity_id);
        if (!inv) {
          await tx
            .update(evaBulkJobItems)
            .set({
              status: "failed",
              errorCode: "SKU_NOT_FOUND",
              errorMessage: "Inventory SKU no longer exists.",
              processedAt: now,
            })
            .where(eq(evaBulkJobItems.id, item.id));
          continue;
        }

        const p = item.payload as {
          adjustmentType: DraftBulkPriceUpdateInput["adjustmentType"];
          value: number;
          roundingRule?: DraftBulkPriceUpdateInput["roundingRule"];
          reason?: string;
        };
        const beforePrice = Number(inv.price || 0);
        const afterPrice = computeBulkAdjustedPrice(
          beforePrice,
          p.adjustmentType,
          Number(p.value),
          p.roundingRule || "none"
        );

        if (!Number.isFinite(afterPrice) || afterPrice < 0) {
          await tx
            .update(evaBulkJobItems)
            .set({
              status: "failed",
              errorCode: "NEGATIVE_PRICE_NOT_ALLOWED",
              errorMessage: `Computed negative price (${afterPrice}).`,
              beforeSnapshot: { price: beforePrice },
              processedAt: now,
            })
            .where(eq(evaBulkJobItems.id, item.id));
          continue;
        }

        await tx
          .update(inventory)
          .set({
            price: afterPrice.toFixed(2),
            updatedAt: now,
          })
          .where(
            and(
              eq(inventory.id, inv.id),
              eq(inventory.organizationId, trustedContext.organizationId)
            )
          );

        await tx.insert(stockMovements).values({
          inventoryId: inv.id,
          shopId: inv.shopId,
          organizationId: trustedContext.organizationId,
          movementType: "ADJUSTMENT",
          quantityChange: 0,
          balanceAfter: inv.quantity,
          referenceType: "EVA_BULK_PRICE",
          referenceNumber: bulkJobId.slice(0, 8).toUpperCase(),
          notes: `Bulk price update (${beforePrice.toFixed(2)} -> ${afterPrice.toFixed(2)}): ${p.reason || "Eva"}`,
          performedBy: trustedContext.ownerUserId,
          createdAt: now,
        });

        await tx
          .update(evaBulkJobItems)
          .set({
            status: "succeeded",
            beforeSnapshot: { price: beforePrice },
            afterSnapshot: { price: afterPrice },
            processedAt: now,
          })
          .where(eq(evaBulkJobItems.id, item.id));
      }
    } else {
      // bulk_stock_rebalance
      const validTransferItems: Array<{
        jobItem: (typeof pendingItems)[number];
        inv: (typeof invRows)[number];
        quantity: number;
        sourceShopId: string;
        destinationShopId: string;
        notes: string;
      }> = [];

      for (const item of pendingItems) {
        const inv = invMap.get(item.target_entity_id);
        const p = item.payload as {
          sourceShopId: string;
          destinationShopId: string;
          quantity: number;
          notes?: string;
        };
        const reqQty = Math.max(1, Math.round(Number(p.quantity) || 0));

        if (!inv || inv.shopId !== p.sourceShopId) {
          await tx
            .update(evaBulkJobItems)
            .set({
              status: "failed",
              errorCode: "SKU_NOT_IN_SOURCE",
              errorMessage: "SKU not found in source branch.",
              processedAt: now,
            })
            .where(eq(evaBulkJobItems.id, item.id));
          continue;
        }

        if (inv.quantity < reqQty) {
          await tx
            .update(evaBulkJobItems)
            .set({
              status: "failed",
              errorCode: "INSUFFICIENT_STOCK",
              errorMessage: `Available ${inv.quantity}, requested ${reqQty}.`,
              beforeSnapshot: { quantity: inv.quantity },
              processedAt: now,
            })
            .where(eq(evaBulkJobItems.id, item.id));
          continue;
        }

        validTransferItems.push({
          jobItem: item,
          inv,
          quantity: reqQty,
          sourceShopId: p.sourceShopId,
          destinationShopId: p.destinationShopId,
          notes: p.notes || "Bulk rebalance via Eva",
        });
      }

      if (validTransferItems.length > 0) {
        const first = validTransferItems[0];
        const transferFn = deps?.transferFn ?? createStockTransfer;
        const transferRes = await transferFn({
          organizationId: trustedContext.organizationId,
          fromShopId: first.sourceShopId,
          toShopId: first.destinationShopId,
          transferDate: now.toISOString().slice(0, 10),
          dispatchNotes: first.notes,
          userId: trustedContext.ownerUserId,
          items: validTransferItems.map((v) => ({
            sourceInventoryId: v.inv.id,
            quantity: v.quantity,
          })),
        });

        for (const v of validTransferItems) {
          await tx
            .update(evaBulkJobItems)
            .set({
              status: "succeeded",
              beforeSnapshot: { sourceQuantity: v.inv.quantity },
              afterSnapshot: {
                transferId: transferRes.id,
                transferNumber: transferRes.transferNumber,
                transferredQty: v.quantity,
              },
              processedAt: now,
            })
            .where(eq(evaBulkJobItems.id, v.jobItem.id));
        }
      }
    }

    const [agg] = await tx
      .select({
        pending: sql<number>`COUNT(*) FILTER (WHERE ${evaBulkJobItems.status} = 'pending')::int`,
        processed: sql<number>`COUNT(*) FILTER (WHERE ${evaBulkJobItems.status} IN ('succeeded', 'failed', 'skipped'))::int`,
        succeeded: sql<number>`COUNT(*) FILTER (WHERE ${evaBulkJobItems.status} = 'succeeded')::int`,
        failed: sql<number>`COUNT(*) FILTER (WHERE ${evaBulkJobItems.status} = 'failed')::int`,
      })
      .from(evaBulkJobItems)
      .where(eq(evaBulkJobItems.bulkJobId, bulkJobId));

    const remainingPending = Number(agg?.pending || 0);
    const failedCount = Number(agg?.failed || 0);
    const nextStatus =
      remainingPending > 0
        ? "running"
        : failedCount > 0
          ? "partial_failed"
          : "completed";

    const [updatedJob] = await tx
      .update(evaBulkJobs)
      .set({
        status: nextStatus,
        processedItems: Number(agg?.processed || 0),
        succeededItems: Number(agg?.succeeded || 0),
        failedItems: failedCount,
        startedAt: job.startedAt ?? now,
        completedAt: remainingPending === 0 ? now : null,
        updatedAt: now,
      })
      .where(eq(evaBulkJobs.id, bulkJobId))
      .returning();

    return { job: updatedJob, alreadyTerminal: false as const };
  });

  if (!chunkOutcome) return null;

  const failedItems = await db
    .select({
      id: evaBulkJobItems.id,
      targetEntityId: evaBulkJobItems.targetEntityId,
      errorCode: evaBulkJobItems.errorCode,
      errorMessage: evaBulkJobItems.errorMessage,
    })
    .from(evaBulkJobItems)
    .where(
      and(
        eq(evaBulkJobItems.bulkJobId, bulkJobId),
        eq(evaBulkJobItems.status, "failed")
      )
    )
    .orderBy(desc(evaBulkJobItems.processedAt))
    .limit(10);

  return {
    job: chunkOutcome.job,
    recentFailedItems: failedItems,
  };
}

export async function getBulkJobProgress(
  bulkJobId: string,
  trustedContext: TrustedContext
): Promise<BulkJobProgressResult | null> {
  const [job] = await db
    .select()
    .from(evaBulkJobs)
    .where(
      and(
        eq(evaBulkJobs.id, bulkJobId),
        eq(evaBulkJobs.organizationId, trustedContext.organizationId),
        eq(evaBulkJobs.ownerUserId, trustedContext.ownerUserId)
      )
    )
    .limit(1);

  if (!job) return null;

  const failedItems = await db
    .select({
      id: evaBulkJobItems.id,
      targetEntityId: evaBulkJobItems.targetEntityId,
      errorCode: evaBulkJobItems.errorCode,
      errorMessage: evaBulkJobItems.errorMessage,
    })
    .from(evaBulkJobItems)
    .where(
      and(
        eq(evaBulkJobItems.bulkJobId, bulkJobId),
        eq(evaBulkJobItems.status, "failed")
      )
    )
    .orderBy(desc(evaBulkJobItems.processedAt))
    .limit(10);

  return { job, recentFailedItems: failedItems };
}

export async function cancelBulkJob(
  bulkJobId: string,
  trustedContext: TrustedContext
): Promise<BulkJobProgressResult | null> {
  const now = new Date();
  const updatedJob = await db.transaction(async (tx) => {
    const [job] = await tx
      .select()
      .from(evaBulkJobs)
      .where(
        and(
          eq(evaBulkJobs.id, bulkJobId),
          eq(evaBulkJobs.organizationId, trustedContext.organizationId),
          eq(evaBulkJobs.ownerUserId, trustedContext.ownerUserId)
        )
      )
      .for("update")
      .limit(1);

    if (!job) return null;

    if (
      job.status === "completed" ||
      job.status === "partial_failed" ||
      job.status === "failed" ||
      job.status === "cancelled"
    ) {
      return job;
    }

    await tx
      .update(evaBulkJobItems)
      .set({
        status: "skipped",
        errorCode: "JOB_CANCELLED",
        errorMessage: "Cancelled by Owner before chunk execution.",
        processedAt: now,
      })
      .where(
        and(
          eq(evaBulkJobItems.bulkJobId, bulkJobId),
          eq(evaBulkJobItems.status, "pending")
        )
      );

    const [agg] = await tx
      .select({
        processed: sql<number>`COUNT(*) FILTER (WHERE ${evaBulkJobItems.status} IN ('succeeded', 'failed', 'skipped'))::int`,
        succeeded: sql<number>`COUNT(*) FILTER (WHERE ${evaBulkJobItems.status} = 'succeeded')::int`,
        failed: sql<number>`COUNT(*) FILTER (WHERE ${evaBulkJobItems.status} = 'failed')::int`,
      })
      .from(evaBulkJobItems)
      .where(eq(evaBulkJobItems.bulkJobId, bulkJobId));

    const [cancelled] = await tx
      .update(evaBulkJobs)
      .set({
        status: "cancelled",
        processedItems: Number(agg?.processed || 0),
        succeededItems: Number(agg?.succeeded || 0),
        failedItems: Number(agg?.failed || 0),
        completedAt: now,
        updatedAt: now,
      })
      .where(eq(evaBulkJobs.id, bulkJobId))
      .returning();

    return cancelled;
  });

  if (!updatedJob) return null;
  return getBulkJobProgress(bulkJobId, trustedContext);
}

export type { EvaBulkJobItem };
