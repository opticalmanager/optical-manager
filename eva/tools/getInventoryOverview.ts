import { z } from "zod";
import { db } from "@/lib/drizzle";
import { inventory, shops } from "@/db/schema";
import { eq, and, lte, ilike, or, inArray, asc, sql } from "drizzle-orm";
import { resolveScopedShopIds } from "@/eva/security/contextGuard";
import {
  EVA_MAX_DETAIL_ROWS,
  capDetailRows,
  formatInr,
  strictNoTenantFields,
  type EvaToolDefinition,
} from "@/eva/tools/types";

const getInventoryOverviewInputSchema = strictNoTenantFields({
  shopIds: z.array(z.string().uuid()).max(50).optional(),
  searchQuery: z.string().trim().max(120).optional(),
  category: z.string().trim().max(50).optional(),
  lowStockOnly: z.boolean().optional(),
});

export const getInventoryOverviewTool: EvaToolDefinition<
  typeof getInventoryOverviewInputSchema
> = {
  name: "get_inventory_overview",
  domain: "inventory",
  description:
    "Inspects stock levels, low-stock and out-of-stock alerts, stock valuation, and category breakdowns across shops.",
  inputSchema: getInventoryOverviewInputSchema,
  async execute(input, trustedContext) {
    const scopedShopIds = await resolveScopedShopIds(trustedContext, input.shopIds);
    if (scopedShopIds.length === 0) {
      return {
        summaryText: "No shops are registered in this organization.",
        metrics: [],
        summaryTotals: { matchingSkus: 0, totalUnits: 0 } as Record<string, string | number>,
        totalCount: 0,
        truncated: false,
      };
    }

    const conditions = [
      eq(inventory.organizationId, trustedContext.organizationId),
      inArray(inventory.shopId, scopedShopIds),
      eq(inventory.isActive, true),
    ];

    if (input.category?.trim()) {
      conditions.push(eq(inventory.category, input.category.trim().toUpperCase()));
    }

    if (input.lowStockOnly) {
      conditions.push(lte(inventory.quantity, inventory.minQuantity));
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
      if (searchCond) {
        conditions.push(searchCond);
      }
    }

    const whereClause = and(...conditions);

    const [shopRows, aggRows, itemRows] = await Promise.all([
      db
        .select({ id: shops.id, name: shops.name })
        .from(shops)
        .where(
          and(
            eq(shops.organizationId, trustedContext.organizationId),
            inArray(shops.id, scopedShopIds)
          )
        ),
      db
        .select({
          matchingSkus: sql<number>`COUNT(*)::int`,
          totalUnits: sql<number>`COALESCE(SUM(${inventory.quantity}), 0)::int`,
          outOfStockCount: sql<number>`COUNT(*) FILTER (WHERE ${inventory.quantity} <= 0)::int`,
          lowStockCount: sql<number>`COUNT(*) FILTER (WHERE ${inventory.quantity} > 0 AND ${inventory.quantity} <= ${inventory.minQuantity})::int`,
          stockValueCost: sql<number>`COALESCE(SUM(CASE WHEN ${inventory.quantity} > 0 THEN ${inventory.quantity} * COALESCE(${inventory.costPrice}, 0) ELSE 0 END), 0)::float8`,
          stockValueMrp: sql<number>`COALESCE(SUM(CASE WHEN ${inventory.quantity} > 0 THEN ${inventory.quantity} * COALESCE(${inventory.price}, 0) ELSE 0 END), 0)::float8`,
        })
        .from(inventory)
        .where(whereClause),
      db
        .select({
          shopId: inventory.shopId,
          productCode: inventory.productCode,
          name: inventory.name,
          brand: inventory.brand,
          category: inventory.category,
          quantity: inventory.quantity,
          minQuantity: inventory.minQuantity,
          price: inventory.price,
        })
        .from(inventory)
        .where(whereClause)
        .orderBy(asc(inventory.quantity), asc(inventory.name))
        .limit(EVA_MAX_DETAIL_ROWS + 1),
    ]);

    const shopNameMap = new Map(shopRows.map((s) => [s.id, s.name]));
    const agg = aggRows[0] ?? {
      matchingSkus: 0,
      totalUnits: 0,
      outOfStockCount: 0,
      lowStockCount: 0,
      stockValueCost: 0,
      stockValueMrp: 0,
    };

    const matchingSkus = Number(agg.matchingSkus || 0);
    const totalUnits = Number(agg.totalUnits || 0);
    const lowStockCount = Number(agg.lowStockCount || 0);
    const outOfStockCount = Number(agg.outOfStockCount || 0);
    const stockValueCost = Number(agg.stockValueCost || 0);
    const stockValueMrp = Number(agg.stockValueMrp || 0);

    const detailRows = itemRows.map((item) => ({
      productCode: item.productCode || "-",
      name: item.name,
      brand: item.brand || "-",
      category: item.category,
      branch: shopNameMap.get(item.shopId) || item.shopId,
      quantity: item.quantity,
      minQuantity: item.minQuantity,
      mrp: Number(item.price || 0),
    }));

    const capped = capDetailRows(detailRows);

    return {
      summaryText: `Inventory overview: ${matchingSkus} matching SKU(s) (${totalUnits} total units). ${lowStockCount} low-stock and ${outOfStockCount} out-of-stock item(s).`,
      metrics: [
        { label: "Matching SKUs", value: matchingSkus },
        { label: "Total Units", value: totalUnits },
        { label: "Low Stock", value: lowStockCount },
        { label: "Out of Stock", value: outOfStockCount },
        { label: "MRP Value", value: formatInr(stockValueMrp) },
      ],
      table: {
        columns: [
          "productCode",
          "name",
          "brand",
          "category",
          "branch",
          "quantity",
          "minQuantity",
          "mrp",
        ],
        rows: capped.rows,
      },
      summaryTotals: {
        matchingSkus,
        totalUnits,
        lowStockCount,
        outOfStockCount,
        stockValueCost: Number(stockValueCost.toFixed(2)),
        stockValueMrp: Number(stockValueMrp.toFixed(2)),
      },
      totalCount: matchingSkus,
      truncated: matchingSkus > EVA_MAX_DETAIL_ROWS || capped.truncated,
    };
  },
};
