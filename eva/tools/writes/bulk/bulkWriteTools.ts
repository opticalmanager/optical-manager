import { z } from "zod";
import { db } from "@/lib/drizzle";
import { inventory, shops } from "@/db/schema";
import { and, asc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import {
  assertShopsBelongToOrg,
  resolveScopedShopIds,
} from "@/eva/security/contextGuard";
import { strictNoTenantFields } from "@/eva/tools/types";
import {
  buildConcurrencySnapshot,
  type EvaWriteToolDefinition,
} from "@/eva/tools/writes/types";

export const EVA_BULK_MAX_PRICE_SKUS = 500;
export const EVA_BULK_MAX_REBALANCE_SKUS = 50;

export type BulkPriceRoundingRule =
  | "none"
  | "nearest_10"
  | "nearest_50"
  | "nearest_100";

export type BulkPriceAdjustmentType =
  | "percent_increase"
  | "percent_decrease"
  | "fixed_delta"
  | "set_value";

export function applyPriceRounding(
  rawValue: number,
  rule: BulkPriceRoundingRule = "none"
): number {
  if (rule === "nearest_10") return Math.round(rawValue / 10) * 10;
  if (rule === "nearest_50") return Math.round(rawValue / 50) * 50;
  if (rule === "nearest_100") return Math.round(rawValue / 100) * 100;
  return Number(rawValue.toFixed(2));
}

export function computeBulkAdjustedPrice(
  currentPrice: number,
  adjustmentType: BulkPriceAdjustmentType,
  value: number,
  roundingRule: BulkPriceRoundingRule = "none"
): number {
  let raw: number;
  switch (adjustmentType) {
    case "percent_increase":
      raw = currentPrice * (1 + value / 100);
      break;
    case "percent_decrease":
      raw = currentPrice * (1 - value / 100);
      break;
    case "fixed_delta":
      raw = currentPrice + value;
      break;
    case "set_value":
      raw = value;
      break;
  }
  return applyPriceRounding(raw, roundingRule);
}

const bulkPriceUpdateSchema = strictNoTenantFields({
  shopIds: z.array(z.string().uuid()).max(50).optional(),
  category: z.string().trim().max(50).optional(),
  brand: z.string().trim().max(100).optional(),
  searchQuery: z.string().trim().max(120).optional(),
  targetField: z.enum(["retailPrice", "mrp", "discountPercent"]).default("mrp"),
  adjustmentType: z.enum([
    "percent_increase",
    "percent_decrease",
    "fixed_delta",
    "set_value",
  ]),
  value: z.number().min(-1_000_000).max(1_000_000),
  roundingRule: z
    .enum(["none", "nearest_10", "nearest_50", "nearest_100"])
    .default("none"),
  reason: z.string().trim().min(2).max(300),
});

export type DraftBulkPriceUpdateInput = z.infer<typeof bulkPriceUpdateSchema>;

export function buildBulkPriceFilterConditions(
  organizationId: string,
  scopedShopIds: string[],
  input: Pick<DraftBulkPriceUpdateInput, "category" | "brand" | "searchQuery">
) {
  const conditions = [
    eq(inventory.organizationId, organizationId),
    inArray(inventory.shopId, scopedShopIds),
    eq(inventory.isActive, true),
  ];

  if (input.category?.trim()) {
    conditions.push(eq(inventory.category, input.category.trim().toUpperCase()));
  }
  if (input.brand?.trim()) {
    conditions.push(ilike(inventory.brand, `%${input.brand.trim()}%`));
  }
  if (input.searchQuery?.trim()) {
    const q = `%${input.searchQuery.trim()}%`;
    const searchCond = or(
      ilike(inventory.name, q),
      ilike(inventory.productCode, q),
      ilike(inventory.sku, q),
      ilike(inventory.brand, q),
      ilike(inventory.model, q)
    );
    if (searchCond) conditions.push(searchCond);
  }

  return and(...conditions);
}

export const draftBulkPriceUpdateTool: EvaWriteToolDefinition<
  typeof bulkPriceUpdateSchema
> = {
  name: "draft_bulk_price_update",
  domain: "inventory",
  description:
    "Tier 2 High-Risk bulk price/MRP/discount adjustment across up to 500 matching SKUs. Generates a Confirmation Card with impact stats and 10-row sample preview; executes in pool-safe 25-item chunks only after Owner approval.",
  riskTier: "tier_2_high",
  operationType: "update",
  targetEntityType: "inventory_bulk",
  inputSchema: bulkPriceUpdateSchema,
  editableFields: ["value", "roundingRule", "reason"],
  async dryRunValidateAndPreview(input, ctx) {
    const scopedShopIds = await resolveScopedShopIds(ctx, input.shopIds);
    if (scopedShopIds.length === 0) {
      return {
        ok: false,
        errorCode: "NO_SHOPS",
        message: "No active shops found in your organization.",
      };
    }

    if (
      (input.adjustmentType === "percent_increase" ||
        input.adjustmentType === "percent_decrease") &&
      (input.value < 0 || input.value > 100)
    ) {
      return {
        ok: false,
        errorCode: "INVALID_PERCENT",
        message: "Percentage adjustment value must be between 0 and 100.",
      };
    }

    const whereClause = buildBulkPriceFilterConditions(
      ctx.organizationId,
      scopedShopIds,
      input
    );

    const [countRow] = await db
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(inventory)
      .where(whereClause);

    const totalMatched = Number(countRow?.count || 0);
    if (totalMatched === 0) {
      return {
        ok: false,
        errorCode: "NO_MATCHING_SKUS",
        message:
          "No active inventory SKUs matched those filters. Please broaden or adjust your filters.",
      };
    }

    if (totalMatched > EVA_BULK_MAX_PRICE_SKUS) {
      return {
        ok: false,
        errorCode: "BULK_CAP_EXCEEDED",
        message: `Matched ${totalMatched} SKUs, which exceeds the ${EVA_BULK_MAX_PRICE_SKUS}-SKU safety limit per bulk job. Please narrow by branch, brand, or category.`,
      };
    }

    const [shopRows, matchedItems] = await Promise.all([
      db
        .select({ id: shops.id, name: shops.name })
        .from(shops)
        .where(
          and(
            eq(shops.organizationId, ctx.organizationId),
            inArray(shops.id, scopedShopIds)
          )
        ),
      db
        .select({
          id: inventory.id,
          shopId: inventory.shopId,
          productCode: inventory.productCode,
          name: inventory.name,
          price: inventory.price,
        })
        .from(inventory)
        .where(whereClause)
        .orderBy(asc(inventory.id))
        .limit(EVA_BULK_MAX_PRICE_SKUS),
    ]);

    const shopNameMap = new Map(shopRows.map((s) => [s.id, s.name]));
    const shopCounts = new Map<string, number>();
    const warnings: string[] = [];

    if (input.targetField === "discountPercent") {
      warnings.push(
        "Inventory records store MRP/Retail price (`inventory.price`); discount adjustment will modify `price` directly."
      );
    }

    let minBefore = Infinity;
    let maxBefore = -Infinity;
    let sumBefore = 0;
    let minAfter = Infinity;
    let maxAfter = -Infinity;
    let sumAfter = 0;
    let bigSwingCount = 0;

    const sampleRows: string[] = [];

    for (let i = 0; i < matchedItems.length; i++) {
      const item = matchedItems[i];
      const beforePrice = Number(item.price || 0);
      const afterPrice = computeBulkAdjustedPrice(
        beforePrice,
        input.adjustmentType,
        input.value,
        input.roundingRule
      );

      if (afterPrice < 0) {
        return {
          ok: false,
          errorCode: "NEGATIVE_PRICE_NOT_ALLOWED",
          message: `Adjustment would result in a negative price (₹${afterPrice.toFixed(2)}) for "${item.name}" (${item.productCode || item.id}).`,
        };
      }

      if (
        beforePrice > 0 &&
        Math.abs(afterPrice - beforePrice) / beforePrice > 0.5
      ) {
        bigSwingCount += 1;
      }

      minBefore = Math.min(minBefore, beforePrice);
      maxBefore = Math.max(maxBefore, beforePrice);
      sumBefore += beforePrice;
      minAfter = Math.min(minAfter, afterPrice);
      maxAfter = Math.max(maxAfter, afterPrice);
      sumAfter += afterPrice;

      const sName = shopNameMap.get(item.shopId) || item.shopId;
      shopCounts.set(sName, (shopCounts.get(sName) || 0) + 1);

      if (i < 10) {
        sampleRows.push(
          `${item.productCode || "-"} (${item.name}): ₹${beforePrice.toFixed(2)} → ₹${afterPrice.toFixed(2)}`
        );
      }
    }

    if (bigSwingCount > 0) {
      warnings.push(
        `Large price swing (>50% change) detected on ${bigSwingCount} SKU(s). Please double-check the adjustment value.`
      );
    }

    const avgBefore = sumBefore / matchedItems.length;
    const avgAfter = sumAfter / matchedItems.length;
    const shopBreakdown = Array.from(shopCounts.entries())
      .map(([name, count]) => `${name}: ${count}`)
      .join(", ");

    return {
      ok: true,
      preview: {
        targetEntityType: "inventory_bulk",
        targetEntityId: null,
        targetShopIds: scopedShopIds,
        diffPreview: [
          {
            field: "totalAffectedCount",
            label: "Matching SKUs",
            before: matchedItems.length,
            after: `${matchedItems.length} SKU(s) (${shopBreakdown})`,
          },
          {
            field: "value",
            label: `Adjustment (${input.adjustmentType})`,
            before: input.targetField,
            after: input.value,
          },
          {
            field: "roundingRule",
            label: "Rounding Rule",
            before: "none",
            after: input.roundingRule,
          },
          {
            field: "priceImpact",
            label: "Avg / Min / Max Price",
            before: `₹${avgBefore.toFixed(2)} (min ₹${minBefore.toFixed(2)}, max ₹${maxBefore.toFixed(2)})`,
            after: `₹${avgAfter.toFixed(2)} (min ₹${minAfter.toFixed(2)}, max ₹${maxAfter.toFixed(2)})`,
          },
          {
            field: "reason",
            label: "Reason",
            before: null,
            after: input.reason,
          },
          {
            field: "samplePreview",
            label: "10-Row Sample Preview",
            before: null,
            after: sampleRows.join(" | "),
          },
        ],
        warnings: warnings.length > 0 ? warnings : undefined,
        concurrencySnapshot: buildConcurrencySnapshot({
          fields: {
            totalMatched: matchedItems.length,
            sumBefore: Number(sumBefore.toFixed(2)),
          },
        }),
        beforeSnapshot: null,
      },
    };
  },
};

const bulkStockRebalanceSchema = strictNoTenantFields({
  sourceShopId: z.string().uuid(),
  destinationShopId: z.string().uuid(),
  items: z
    .array(
      z
        .object({
          inventoryId: z.string().uuid(),
          quantity: z.number().int().min(1).max(500),
        })
        .strict()
    )
    .min(1)
    .max(EVA_BULK_MAX_REBALANCE_SKUS),
  notes: z.string().trim().max(300).optional(),
});

export type DraftBulkStockRebalanceInput = z.infer<
  typeof bulkStockRebalanceSchema
>;

export const draftBulkStockRebalanceTool: EvaWriteToolDefinition<
  typeof bulkStockRebalanceSchema
> = {
  name: "draft_bulk_stock_rebalance",
  domain: "inventory",
  description:
    "Tier 2 High-Risk bulk stock rebalancing across up to 50 SKUs between two branches. Validates sufficient source stock and executes via pool-safe chunked transfers after Owner approval.",
  riskTier: "tier_2_high",
  operationType: "create",
  targetEntityType: "stock_transfer_bulk",
  inputSchema: bulkStockRebalanceSchema,
  editableFields: ["notes"],
  async dryRunValidateAndPreview(input, ctx) {
    if (input.sourceShopId === input.destinationShopId) {
      return {
        ok: false,
        errorCode: "SAME_SHOP_TRANSFER",
        message: "Source and destination branches must be different.",
      };
    }

    await assertShopsBelongToOrg(ctx.organizationId, [
      input.sourceShopId,
      input.destinationShopId,
    ]);

    const itemIds = Array.from(new Set(input.items.map((i) => i.inventoryId)));
    const [shopRows, invRows] = await Promise.all([
      db
        .select({ id: shops.id, name: shops.name })
        .from(shops)
        .where(
          and(
            eq(shops.organizationId, ctx.organizationId),
            inArray(shops.id, [input.sourceShopId, input.destinationShopId])
          )
        ),
      db
        .select({
          id: inventory.id,
          name: inventory.name,
          productCode: inventory.productCode,
          shopId: inventory.shopId,
          quantity: inventory.quantity,
        })
        .from(inventory)
        .where(
          and(
            eq(inventory.organizationId, ctx.organizationId),
            eq(inventory.shopId, input.sourceShopId),
            inArray(inventory.id, itemIds)
          )
        ),
    ]);

    const shopMap = new Map(shopRows.map((s) => [s.id, s.name]));
    const invMap = new Map(invRows.map((r) => [r.id, r]));

    const insufficientErrors: string[] = [];
    const samplePreview: string[] = [];
    let totalUnits = 0;

    for (const reqItem of input.items) {
      const row = invMap.get(reqItem.inventoryId);
      if (!row) {
        insufficientErrors.push(
          `SKU ${reqItem.inventoryId} not found in source branch.`
        );
        continue;
      }
      if (row.quantity < reqItem.quantity) {
        insufficientErrors.push(
          `${row.name} (${row.productCode || row.id}): available ${row.quantity}, requested ${reqItem.quantity}`
        );
        continue;
      }
      totalUnits += reqItem.quantity;
      if (samplePreview.length < 10) {
        samplePreview.push(
          `${row.productCode || "-"} (${row.name}): ${row.quantity} → ${row.quantity - reqItem.quantity} (-${reqItem.quantity})`
        );
      }
    }

    if (insufficientErrors.length > 0) {
      return {
        ok: false,
        errorCode: "INSUFFICIENT_STOCK",
        message: `Insufficient stock in source branch: ${insufficientErrors.slice(0, 5).join("; ")}`,
      };
    }

    const srcName = shopMap.get(input.sourceShopId) || input.sourceShopId;
    const dstName =
      shopMap.get(input.destinationShopId) || input.destinationShopId;

    return {
      ok: true,
      preview: {
        targetEntityType: "stock_transfer_bulk",
        targetEntityId: null,
        targetShopIds: [input.sourceShopId, input.destinationShopId],
        diffPreview: [
          {
            field: "route",
            label: "Transfer Route",
            before: srcName,
            after: `${srcName} → ${dstName}`,
          },
          {
            field: "summary",
            label: "Total SKUs / Units",
            before: `${input.items.length} SKU(s)`,
            after: `${input.items.length} SKU(s), ${totalUnits} total unit(s)`,
          },
          {
            field: "notes",
            label: "Dispatch Notes",
            before: null,
            after: input.notes || "Bulk rebalance via Eva",
          },
          {
            field: "samplePreview",
            label: "SKU Stock Preview",
            before: null,
            after: samplePreview.join(" | "),
          },
        ],
        concurrencySnapshot: buildConcurrencySnapshot({
          fields: {
            sourceShopId: input.sourceShopId,
            destinationShopId: input.destinationShopId,
            totalUnits,
          },
        }),
        beforeSnapshot: null,
      },
    };
  },
};
