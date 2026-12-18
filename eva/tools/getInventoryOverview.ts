import { z } from "zod";
import { db } from "@/lib/drizzle";
import { inventory, shops } from "@/db/schema";
import { eq, and, inArray, or, ilike, lte, asc } from "drizzle-orm";
import { resolveScopedShopIds } from "@/eva/security/contextGuard";
import {
  capDetailRows,
  formatInr,
  strictNoTenantFields,
  type EvaToolDefinition,
} from "@/eva/tools/types";

const getInventoryOverviewInputSchema = strictNoTenantFields({
  shopIds: z.array(z.string().uuid()).max(50).optional(),
  searchQuery: z.string().trim().max(100).optional(),
  category: z.string().trim().max(50).optional(),
  lowStockOnly: z.boolean().optional(),
});

export const getInventoryOverviewTool: EvaToolDefinition<
  typeof getInventoryOverviewInputSchema
> = {
  name: "get_inventory_overview",
  domain: "inventory",
  description:
    "Summarizes stock levels, low-stock and out-of-stock alerts, stock valuation, and category breakdown across branches.",
  inputSchema: getInventoryOverviewInputSchema,
  async execute(input, trustedContext) {
    const scopedShopIds = await resolveScopedShopIds(trustedContext, input.shopIds);
    if (scopedShopIds.length === 0) {
      return {
        summaryText: "No shops are registered in this organization.",
        metrics: [],
        summaryTotals: { activeSkus: 0, totalUnits: 0 } as Record<string, string | number>,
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

    const [shopRows, itemRows] = await Promise.all([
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
          id: inventory.id,
          shopId: inventory.shopId,
          productCode: inventory.productCode,
          name: inventory.name,
          brand: inventory.brand,
          model: inventory.model,
          category: inventory.category,
          quantity: inventory.quantity,
          minQuantity: inventory.minQuantity,
          price: inventory.price,
          costPrice: inventory.costPrice,
        })
        .from(inventory)
        .where(and(...conditions))
        .orderBy(asc(inventory.quantity), asc(inventory.name)),
    ]);

    const shopNameMap = new Map(shopRows.map((s) => [s.id, s.name]));

    let totalUnits = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let stockValueCost = 0;
    let stockValueMrp = 0;
    const categoryTotals: Record<string, number> = {};

    for (const item of itemRows) {
      const qty = Number(item.quantity || 0);
      const minQty = Number(item.minQuantity || 0);
      totalUnits += qty;
      if (qty <= 0) {
        outOfStockCount += 1;
      } else if (qty <= minQty) {
        lowStockCount += 1;
      }
      if (qty > 0) {
        stockValueCost += qty * Number(item.costPrice || 0);
        stockValueMrp += qty * Number(item.price || 0);
      }
      categoryTotals[item.category] = (categoryTotals[item.category] || 0) + qty;
    }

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
      summaryText: `Inventory overview: ${itemRows.length} matching SKU(s) (${totalUnits} total units). ${lowStockCount} low-stock and ${outOfStockCount} out-of-stock item(s).`,
      metrics: [
        { label: "Matching SKUs", value: itemRows.length },
        { label: "Total Units", value: totalUnits },
        { label: "Low Stock", value: lowStockCount },
        { label: "Out of Stock", value: outOfStockCount },
        { label: "Stock Value (Cost)", value: formatInr(stockValueCost) },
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
        activeSkus: itemRows.length,
        totalUnits,
        lowStockCount,
        outOfStockCount,
        stockValueCost: Number(stockValueCost.toFixed(2)),
        stockValueMrp: Number(stockValueMrp.toFixed(2)),
      },
      totalCount: capped.totalCount,
      truncated: capped.truncated,
    };
  },
};
