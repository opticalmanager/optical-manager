import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "../../lib/drizzle";
import {
  evaAuditLogs,
  evaBulkJobItems,
  evaBulkJobs,
  evaConversations,
  evaMessages,
  evaPendingActions,
  inventory,
  profiles,
  shops,
  stockMovements,
} from "../../db/schema";
import {
  EvaAuthError,
  TenantAccessError,
  type TrustedContext,
} from "../security/contextGuard";
import {
  createEvaConversation,
  createPendingAction,
} from "../repositories/evaStorage";
import {
  draftBulkPriceUpdateTool,
  draftBulkStockRebalanceTool,
} from "../tools/writes/bulk/bulkWriteTools";
import { executeApprovedAction } from "../executor/commitEngine";
import { processNextBulkJobChunk } from "../executor/bulkJobExecutor";
import {
  handleEvaJobCancelPost,
  handleEvaJobGet,
  handleEvaJobTickPost,
} from "../api/jobsHandler";
import { buildConcurrencySnapshot } from "../tools/writes/types";

const DEMO_VISION_CARE_ORG_ID = "737709a3-6a37-48a0-84de-3dc1c043dc7a";
const FOREIGN_SHOP_ID = "99999999-9999-4999-8999-999999999999";

let ctx: TrustedContext;
let demoShopId = "";
let convId = "";
const createdInventoryIds: string[] = [];
const createdBulkJobIds: string[] = [];

before(async () => {
  const [owner] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(
      and(
        eq(profiles.role, "OWNER"),
        eq(profiles.organizationId, DEMO_VISION_CARE_ORG_ID)
      )
    )
    .limit(1);
  assert.ok(owner?.id, "Vision care optics OWNER profile required");

  const orgShops = await db
    .select({ id: shops.id })
    .from(shops)
    .where(eq(shops.organizationId, DEMO_VISION_CARE_ORG_ID));
  assert.ok(orgShops.length > 0, "Vision care optics shop required");
  demoShopId = orgShops[0].id;

  ctx = {
    organizationId: DEMO_VISION_CARE_ORG_ID,
    ownerUserId: owner.id,
    timezone: "Asia/Kolkata",
    allowedShopIds: orgShops.map((s) => s.id),
  };

  const conv = await createEvaConversation({
    organizationId: ctx.organizationId,
    ownerUserId: ctx.ownerUserId,
    title: "Bulk Jobs Test Thread",
  });
  convId = conv.id;
});

after(async () => {
  if (createdBulkJobIds.length > 0) {
    await db
      .delete(evaBulkJobItems)
      .where(inArray(evaBulkJobItems.bulkJobId, createdBulkJobIds));
    await db
      .delete(evaBulkJobs)
      .where(inArray(evaBulkJobs.id, createdBulkJobIds));
  }
  if (convId) {
    await db
      .delete(evaAuditLogs)
      .where(eq(evaAuditLogs.conversationId, convId));
    await db
      .delete(evaPendingActions)
      .where(eq(evaPendingActions.conversationId, convId));
    await db
      .delete(evaMessages)
      .where(eq(evaMessages.conversationId, convId));
    await db
      .delete(evaConversations)
      .where(eq(evaConversations.id, convId));
  }
  if (createdInventoryIds.length > 0) {
    await db
      .delete(stockMovements)
      .where(inArray(stockMovements.inventoryId, createdInventoryIds));
    await db
      .delete(inventory)
      .where(inArray(inventory.id, createdInventoryIds));
  }
});

test("1. Anti-IDOR blocks foreign shopId on bulk tools and /api/eva/jobs/* returns 403 for Shop users", async () => {
  await assert.rejects(
    () =>
      draftBulkPriceUpdateTool.dryRunValidateAndPreview(
        {
          shopIds: [FOREIGN_SHOP_ID],
          targetField: "mrp",
          adjustmentType: "percent_increase",
          value: 10,
          roundingRule: "none",
          reason: "Test",
        },
        ctx
      ),
    (err: unknown) => err instanceof TenantAccessError
  );

  await assert.rejects(
    () =>
      draftBulkStockRebalanceTool.dryRunValidateAndPreview(
        {
          sourceShopId: demoShopId,
          destinationShopId: FOREIGN_SHOP_ID,
          items: [
            {
              inventoryId: "11111111-1111-4111-8111-111111111111",
              quantity: 1,
            },
          ],
        },
        ctx
      ),
    (err: unknown) => err instanceof TenantAccessError
  );

  const rejectShop = async () => {
    throw new EvaAuthError("Only Organization Owners can access Eva.", 403);
  };
  const jobId = "11111111-1111-4111-8111-111111111111";
  const [g, t, c] = await Promise.all([
    handleEvaJobGet(new Request(`http://localhost/api/eva/jobs/${jobId}`), jobId, {
      resolveContext: rejectShop,
    }),
    handleEvaJobTickPost(
      new Request(`http://localhost/api/eva/jobs/${jobId}/tick`, { method: "POST" }),
      jobId,
      { resolveContext: rejectShop }
    ),
    handleEvaJobCancelPost(
      new Request(`http://localhost/api/eva/jobs/${jobId}/cancel`, { method: "POST" }),
      jobId,
      { resolveContext: rejectShop }
    ),
  ]);
  assert.equal(g.status, 403);
  assert.equal(t.status, 403);
  assert.equal(c.status, 403);
});

test("2. Negative price rejection on draft_bulk_price_update", async () => {
  const uniqueTag = `EVA-BULK-NEG-${Date.now()}`;
  const [sku] = await db
    .insert(inventory)
    .values({
      shopId: demoShopId,
      organizationId: DEMO_VISION_CARE_ORG_ID,
      name: `${uniqueTag} Frame`,
      productCode: uniqueTag,
      category: "FRAME",
      brand: uniqueTag,
      price: "100.00",
      costPrice: "50.00",
      quantity: 5,
      minQuantity: 1,
      isActive: true,
    })
    .returning();
  createdInventoryIds.push(sku.id);

  const dryRun = await draftBulkPriceUpdateTool.dryRunValidateAndPreview(
    {
      shopIds: [demoShopId],
      brand: uniqueTag,
      targetField: "mrp",
      adjustmentType: "fixed_delta",
      value: -200,
      roundingRule: "none",
      reason: "Negative test",
    },
    ctx
  );

  assert.equal(dryRun.ok, false);
  if (!dryRun.ok) {
    assert.equal(dryRun.errorCode, "NEGATIVE_PRICE_NOT_ALLOWED");
  }
});

test("3. Chunked bulk_price_update processes 30 SKUs across 2 chunks (25 + 5) cleanly", async () => {
  const uniqueTag = `EVA-BULK-30-${Date.now()}`;
  const rowsToInsert = Array.from({ length: 30 }, (_, idx) => ({
    shopId: demoShopId,
    organizationId: DEMO_VISION_CARE_ORG_ID,
    name: `${uniqueTag} Item ${idx + 1}`,
    productCode: `${uniqueTag}-${idx + 1}`,
    category: "FRAME",
    brand: uniqueTag,
    price: "1000.00",
    costPrice: "500.00",
    quantity: 3,
    minQuantity: 1,
    isActive: true,
  }));
  const inserted = await db.insert(inventory).values(rowsToInsert).returning();
  for (const r of inserted) createdInventoryIds.push(r.id);

  const payload = {
    shopIds: [demoShopId],
    brand: uniqueTag,
    targetField: "mrp" as const,
    adjustmentType: "percent_increase" as const,
    value: 10,
    roundingRule: "none" as const,
    reason: "Seasonal price revision",
  };

  const dryRun = await draftBulkPriceUpdateTool.dryRunValidateAndPreview(
    payload,
    ctx
  );
  assert.equal(dryRun.ok, true);
  if (!dryRun.ok) return;

  const pa = await createPendingAction({
    organizationId: ctx.organizationId,
    ownerUserId: ctx.ownerUserId,
    conversationId: convId,
    idempotencyKey: `bulk-30-${Date.now()}`,
    toolName: "draft_bulk_price_update",
    domain: "inventory",
    riskTier: "tier_2_high",
    targetEntityType: "inventory_bulk",
    targetEntityId: null,
    targetShopIds: [demoShopId],
    proposedPayload: payload,
    diffPreview: dryRun.preview.diffPreview,
    concurrencySnapshot: dryRun.preview.concurrencySnapshot,
    expiresAt: new Date(Date.now() + 15 * 60_000),
  });

  const commitRes = await executeApprovedAction(pa.id, ctx);
  assert.equal(commitRes.ok, true);
  const bulkJobId = String(commitRes.receipt?.afterSnapshot?.bulkJobId || "");
  assert.ok(bulkJobId);
  createdBulkJobIds.push(bulkJobId);

  // First chunk (25 items) already ran synchronously in executeApprovedAction
  assert.equal(commitRes.receipt?.afterSnapshot?.bulkJobStatus, "running");
  assert.equal(commitRes.receipt?.afterSnapshot?.processedItems, 25);
  assert.equal(commitRes.receipt?.afterSnapshot?.succeededItems, 25);

  // Tick remaining 5 items via /api/eva/jobs/[jobId]/tick handler
  const tickRes = await handleEvaJobTickPost(
    new Request(`http://localhost/api/eva/jobs/${bulkJobId}/tick`, {
      method: "POST",
    }),
    bulkJobId,
    { resolveContext: async () => ctx }
  );
  assert.equal(tickRes.status, 200);
  const tickJson = (await tickRes.json()) as {
    job: { status: string; processedItems: number; succeededItems: number; failedItems: number };
  };
  assert.equal(tickJson.job.status, "completed");
  assert.equal(tickJson.job.processedItems, 30);
  assert.equal(tickJson.job.succeededItems, 30);
  assert.equal(tickJson.job.failedItems, 0);

  const updatedRows = await db
    .select({ price: inventory.price })
    .from(inventory)
    .where(inArray(inventory.id, inserted.map((r) => r.id)));
  assert.ok(updatedRows.every((r) => Number(r.price) === 1100));
});

test("4. Partial failure isolation & mid-job cancel preserve committed chunks and mark remaining skipped", async () => {
  const uniqueTag = `EVA-BULK-MIX-${Date.now()}`;
  const rowsToInsert = Array.from({ length: 28 }, (_, idx) => ({
    shopId: demoShopId,
    organizationId: DEMO_VISION_CARE_ORG_ID,
    name: `${uniqueTag} Item ${idx + 1}`,
    productCode: `${uniqueTag}-${idx + 1}`,
    category: "FRAME",
    brand: uniqueTag,
    price: idx === 0 ? "50.00" : "500.00",
    costPrice: "200.00",
    quantity: 2,
    minQuantity: 1,
    isActive: true,
  }));
  const inserted = await db.insert(inventory).values(rowsToInsert).returning();
  for (const r of inserted) createdInventoryIds.push(r.id);

  // Create pending action manually with fixed_delta -100 so item 0 fails (-50) while 24 others succeed in chunk 1
  const payload = {
    shopIds: [demoShopId],
    brand: uniqueTag,
    targetField: "mrp",
    adjustmentType: "fixed_delta",
    value: -100,
    roundingRule: "none",
    reason: "Mixed partial fail + cancel test",
  };

  const pa = await createPendingAction({
    organizationId: ctx.organizationId,
    ownerUserId: ctx.ownerUserId,
    conversationId: convId,
    idempotencyKey: `bulk-mix-${Date.now()}`,
    toolName: "draft_bulk_price_update",
    domain: "inventory",
    riskTier: "tier_2_high",
    targetEntityType: "inventory_bulk",
    targetEntityId: null,
    targetShopIds: [demoShopId],
    proposedPayload: payload,
    diffPreview: [],
    concurrencySnapshot: buildConcurrencySnapshot({ fields: { test: true } }),
    expiresAt: new Date(Date.now() + 15 * 60_000),
  });

  // Bypass dry-run negative check via direct enqueue + chunk tick to test item-level isolation
  const [job] = await db
    .insert(evaBulkJobs)
    .values({
      organizationId: ctx.organizationId,
      ownerUserId: ctx.ownerUserId,
      conversationId: convId,
      pendingActionId: pa.id,
      jobType: "bulk_price_update",
      status: "queued",
      totalItems: 28,
      chunkSize: 25,
    })
    .returning();
  createdBulkJobIds.push(job.id);

  await db.insert(evaBulkJobItems).values(
    inserted.map((r) => ({
      bulkJobId: job.id,
      organizationId: ctx.organizationId,
      targetEntityId: r.id,
      targetShopId: demoShopId,
      payload,
      status: "pending" as const,
    }))
  );

  const chunk1 = await processNextBulkJobChunk(job.id, ctx);
  assert.ok(chunk1);
  assert.equal(chunk1.job.status, "running");
  assert.equal(chunk1.job.processedItems, 25);
  assert.equal(chunk1.job.succeededItems, 24);
  assert.equal(chunk1.job.failedItems, 1);
  assert.equal(chunk1.recentFailedItems.length, 1);

  // Cancel remaining 3 pending items
  const cancelRes = await handleEvaJobCancelPost(
    new Request(`http://localhost/api/eva/jobs/${job.id}/cancel`, {
      method: "POST",
    }),
    job.id,
    { resolveContext: async () => ctx }
  );
  assert.equal(cancelRes.status, 200);
  const cancelJson = (await cancelRes.json()) as {
    job: { status: string; processedItems: number; succeededItems: number; failedItems: number };
  };
  assert.equal(cancelJson.job.status, "cancelled");
  assert.equal(cancelJson.job.processedItems, 28);
  assert.equal(cancelJson.job.succeededItems, 24);
  assert.equal(cancelJson.job.failedItems, 1);
});
