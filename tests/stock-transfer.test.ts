import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { db } from "../lib/drizzle";
import {
  organizations,
  shops,
  inventory,
  frameDetails,
  stockMovements,
  stockTransfers,
  stockTransferItems,
} from "../db/schema";
import { eq, and, inArray } from "drizzle-orm";
import {
  consolidateTransferItems,
  validateTransferStockAvailability,
  computeTransferSummary,
  formatOpticalSpecSummary,
} from "../lib/stock-transfer-utils";
import {
  createStockTransfer,
  approveStockTransfer,
  rejectOrCancelStockTransfer,
  getPendingIncomingTransferCount,
  searchTransferableInventory,
} from "../services/stock-transfer.service";

describe("Stock Transfer Utilities (Pure)", () => {
  it("consolidates duplicate rows and skips invalid quantities", () => {
    const res = consolidateTransferItems([
      { sourceInventoryId: "inv-1", quantity: 2 },
      { sourceInventoryId: "inv-2", quantity: 0 },
      { sourceInventoryId: "inv-1", quantity: 3 },
      { sourceInventoryId: "", quantity: 5 },
    ]);
    assert.deepEqual(res, [{ sourceInventoryId: "inv-1", quantity: 5 }]);
  });

  it("validates available stock and catches overdraft attempts", () => {
    const avail = new Map([
      ["inv-1", { name: "Ray-Ban RB2140", quantity: 4 }],
    ]);

    assert.equal(
      validateTransferStockAvailability([{ sourceInventoryId: "inv-1", quantity: 4 }], avail)
        .valid,
      true
    );

    const over = validateTransferStockAvailability(
      [{ sourceInventoryId: "inv-1", quantity: 5 }],
      avail
    );
    assert.equal(over.valid, false);
    assert.ok(over.error?.includes("Insufficient stock"));
  });

  it("computes deterministic summary totals across categories", () => {
    const sum = computeTransferSummary([
      { quantity: 2, costPrice: 1200, sellingPrice: 2500 },
      { quantity: 3, costPrice: 300, sellingPrice: 600 },
    ]);
    assert.deepEqual(sum, {
      totalItems: 2,
      totalQuantity: 5,
      totalCostValue: 3300,
      totalRetailValue: 6800,
    });
  });

  it("formats optical specs across frames, contact lenses, and solutions", () => {
    const frameSpec = formatOpticalSpecSummary("FRAME", {
      specSnapshot: {
        frameDetails: { modelNumber: "RB3025", colorCode: "GLD", size: "58" },
      },
    });
    assert.equal(frameSpec, "RB3025 · Col: GLD · Sz: 58");

    const clSpec = formatOpticalSpecSummary("CONTACT_LENS", {
      specSnapshot: {
        contactLensDetails: { modality: "Monthly", sphere: "-2.00" },
      },
      expiryDate: "2028-05-01",
    });
    assert.equal(clSpec, "Monthly · SPH -2.00 · Exp: 2028-05-01");
  });
});

describe("Inter-Store Stock Transfer Database Transactions", () => {
  const createdIds = {
    transferIds: [] as string[],
    inventoryIds: [] as string[],
    shopIds: [] as string[],
  };

  after(async () => {
    try {
      if (createdIds.transferIds.length > 0) {
        await db
          .delete(stockTransferItems)
          .where(inArray(stockTransferItems.transferId, createdIds.transferIds));
        await db
          .delete(stockTransfers)
          .where(inArray(stockTransfers.id, createdIds.transferIds));
      }
      if (createdIds.inventoryIds.length > 0) {
        await db
          .delete(stockMovements)
          .where(inArray(stockMovements.inventoryId, createdIds.inventoryIds));
        await db
          .delete(inventory)
          .where(inArray(inventory.id, createdIds.inventoryIds));
      }
      if (createdIds.shopIds.length > 0) {
        await db.delete(shops).where(inArray(shops.id, createdIds.shopIds));
      }
    } finally {
      if (globalThis.__postgresClient) {
        await globalThis.__postgresClient.end();
      }
    }
  });

  it("executes Dispatch -> Notification Count -> Atomic Approve (Cloning Optical Details) -> Reject/Restore", async () => {
    const [org] = await db.select({ id: organizations.id }).from(organizations).limit(1);
    assert.ok(org, "Expected at least one organization in DB for integration verification");

    const suffix = Date.now().toString().slice(-6);
    const [shopA] = await db
      .insert(shops)
      .values({
        organizationId: org.id,
        name: `__TEST_SRC_STORE_${suffix}`,
        isActive: true,
      })
      .returning();
    const [shopB] = await db
      .insert(shops)
      .values({
        organizationId: org.id,
        name: `__TEST_DST_STORE_${suffix}`,
        isActive: true,
      })
      .returning();
    createdIds.shopIds.push(shopA.id, shopB.id);

    const testSku = `TRF-TEST-${suffix}`;
    const [srcInv] = await db
      .insert(inventory)
      .values({
        organizationId: org.id,
        shopId: shopA.id,
        name: "Oakley Holbrook Test",
        productName: "Oakley Holbrook Test",
        productCode: testSku,
        sku: testSku,
        category: "FRAME",
        brand: "Oakley",
        model: "OO9102",
        quantity: 5,
        costPrice: "3200.00",
        price: "6990.00",
        isActive: true,
      })
      .returning();
    createdIds.inventoryIds.push(srcInv.id);

    await db.insert(frameDetails).values({
      inventoryId: srcInv.id,
      modelNumber: "OO9102",
      colorCode: "MATTE-BLK",
      size: "55",
      frameShape: "Square",
    });

    // 1. Verify search returns enriched optical spec summary
    const found = await searchTransferableInventory(shopA.id, testSku);
    assert.equal(found.length, 1);
    assert.ok(found[0].specSummary.includes("OO9102"));
    assert.ok(found[0].specSummary.includes("MATTE-BLK"));

    // 2. Overdraft dispatch should fail atomically
    await assert.rejects(
      () =>
        createStockTransfer({
          organizationId: org.id,
          fromShopId: shopA.id,
          toShopId: shopB.id,
          transferDate: "2026-12-07",
          transferNumber: `TRF-T-${suffix}-OVER`,
          items: [{ sourceInventoryId: srcInv.id, quantity: 99 }],
        }),
      /Insufficient stock/i
    );

    // 3. Valid dispatch of 2 units decrements Shop A to 3 & increments pending count at Shop B
    const t1 = await createStockTransfer({
      organizationId: org.id,
      fromShopId: shopA.id,
      toShopId: shopB.id,
      transferDate: "2026-12-07",
      transferNumber: `TRF-T-${suffix}-1`,
      items: [{ sourceInventoryId: srcInv.id, quantity: 2 }],
    });
    createdIds.transferIds.push(t1.id);

    const [afterDispatchSrc] = await db
      .select({ quantity: inventory.quantity })
      .from(inventory)
      .where(eq(inventory.id, srcInv.id));
    assert.equal(afterDispatchSrc.quantity, 3);

    const pendingCount = await getPendingIncomingTransferCount(shopB.id, org.id);
    assert.equal(pendingCount, 1);

    // Duplicate Challan No. in same org must return friendly validation error
    await assert.rejects(
      () =>
        createStockTransfer({
          organizationId: org.id,
          fromShopId: shopA.id,
          toShopId: shopB.id,
          transferDate: "2026-12-07",
          transferNumber: `TRF-T-${suffix}-1`,
          items: [{ sourceInventoryId: srcInv.id, quantity: 1 }],
        }),
      /already exists/i
    );

    // 4. Approve at Shop B -> creates inventory + copies frameDetails
    const approved = await approveStockTransfer({
      transferId: t1.id,
      receivingShopId: shopB.id,
      organizationId: org.id,
      userName: "Branch B Manager",
    });
    assert.equal(approved.totalQuantity, 2);

    const pendingAfterApprove = await getPendingIncomingTransferCount(shopB.id, org.id);
    assert.equal(pendingAfterApprove, 0);

    // Concurrent / duplicate approve attempt must fail cleanly
    await assert.rejects(
      () =>
        approveStockTransfer({
          transferId: t1.id,
          receivingShopId: shopB.id,
          organizationId: org.id,
        }),
      /already been processed/i
    );

    const [destInv] = await db
      .select()
      .from(inventory)
      .where(and(eq(inventory.shopId, shopB.id), eq(inventory.productCode, testSku)));
    assert.ok(destInv);
    assert.equal(destInv.quantity, 2);
    createdIds.inventoryIds.push(destInv.id);

    const [destFrame] = await db
      .select()
      .from(frameDetails)
      .where(eq(frameDetails.inventoryId, destInv.id));
    assert.ok(destFrame);
    assert.equal(destFrame.colorCode, "MATTE-BLK");
    assert.equal(destFrame.size, "55");

    // 5. Dispatch 1 more unit & Reject at Shop B -> restores Shop A stock cleanly back to 3
    const t2 = await createStockTransfer({
      organizationId: org.id,
      fromShopId: shopA.id,
      toShopId: shopB.id,
      transferDate: "2026-12-07",
      transferNumber: `TRF-T-${suffix}-2`,
      items: [{ sourceInventoryId: srcInv.id, quantity: 1 }],
    });
    createdIds.transferIds.push(t2.id);

    const [midSrc] = await db
      .select({ quantity: inventory.quantity })
      .from(inventory)
      .where(eq(inventory.id, srcInv.id));
    assert.equal(midSrc.quantity, 2);

    const rej = await rejectOrCancelStockTransfer({
      transferId: t2.id,
      actorShopId: shopB.id,
      organizationId: org.id,
      mode: "REJECT",
      reason: "Damaged hinges",
    });
    assert.equal(rej.restoredQuantity, 1);

    const [restoredSrc] = await db
      .select({ quantity: inventory.quantity })
      .from(inventory)
      .where(eq(inventory.id, srcInv.id));
    assert.equal(restoredSrc.quantity, 3);
  });
});
