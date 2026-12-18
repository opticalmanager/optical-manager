import { z } from "zod";
import { db } from "@/lib/drizzle";
import { inventory, shops, stockMovements } from "@/db/schema";
import { and, desc, eq, gt, inArray, lte, sql } from "drizzle-orm";
import { resolveScopedShopIds } from "@/eva/security/contextGuard";
import {
  EVA_MAX_DETAIL_ROWS,
  capDetailRows,
  formatInr,
  strictNoTenantFields,
  type EvaToolDefinition,
} from "@/eva/tools/types";

const getDeadStockAndAgingInputSchema = strictNoTenantFields({
  shopIds: z.array(z.string().uuid()).max(50).optional(),
  staleDays: z.number().int().min(7).max(1095).optional(),
  category: z.string().trim().max(50).optional(),
  minStockValue: z.number().min(0).max(10_000_000).optional(),
  limit: z.number().int().min(1).max(25).optional(),
});

export const getDeadStockAndAgingReportTool: EvaToolDefinition<
  typeof getDeadStockAndAgingInputSchema
> = {
  name: "get_dead_stock_and_aging_report",
  domain: "inventory",
  description:
    "Identifies slow-moving/dead stock (quantity > 0 with no SOLD or TRANSFER_OUT movements in staleDays, default 90), returning locked-up capital per branch/category and top 25 aged SKUs.",
  inputSchema: getDeadStockAndAgingInputSchema,
  async execute(input, trustedContext) {
    const scopedShopIds = await resolveScopedShopIds(trustedContext, input.shopIds);
    if (scopedShopIds.length === 0) {
      return {
        summaryText: "No shops are registered in this organization.",
        metrics: [],
        summaryTotals: { deadSkuCount: 0, lockedCapital: 0 } as Record<string, string | number>,
        totalCount: 0,
        truncated: false,
      };
    }

    const staleDays = input.staleDays ?? 90;
    const cutoffDate = new Date(Date.now() - staleDays * 24 * 60 * 60 * 1000);
    const rowLimit = Math.min(input.limit ?? EVA_MAX_DETAIL_ROWS, EVA_MAX_DETAIL_ROWS);

    const stockValueExpr = sql<number>`(${inventory.quantity} * COALESCE(NULLIF(${inventory.costPrice}, 0), ${inventory.price}, 0))::float8`;

    const cutoffIso = cutoffDate.toISOString();
    const conditions = [
      eq(inventory.organizationId, trustedContext.organizationId),
      inArray(inventory.shopId, scopedShopIds),
      eq(inventory.isActive, true),
      gt(inventory.quantity, 0),
      lte(inventory.createdAt, cutoffDate),
      sql`NOT EXISTS (
        SELECT 1 FROM ${stockMovements} sm
        WHERE sm.inventory_id = ${inventory.id}
          AND sm.movement_type IN ('SOLD', 'TRANSFER_OUT')
          AND sm.created_at >= ${cutoffIso}::timestamptz
      )`,
    ];

    if (input.category?.trim()) {
      conditions.push(eq(inventory.category, input.category.trim().toUpperCase()));
    }
    if (input.minStockValue !== undefined && input.minStockValue > 0) {
      conditions.push(sql`${stockValueExpr} >= ${input.minStockValue}`);
    }

    const deadWhere = and(...conditions);

    const [shopRows, aggRows, agedRows] = await Promise.all([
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
          deadSkuCount: sql<number>`COUNT(*)::int`,
          deadUnits: sql<number>`COALESCE(SUM(${inventory.quantity}), 0)::int`,
          lockedCapital: sql<number>`COALESCE(SUM(${stockValueExpr}), 0)::float8`,
        })
        .from(inventory)
        .where(deadWhere),
      db
        .select({
          shopId: inventory.shopId,
          productCode: inventory.productCode,
          name: inventory.name,
          brand: inventory.brand,
          category: inventory.category,
          quantity: inventory.quantity,
          lockedValue: stockValueExpr,
          createdAt: inventory.createdAt,
        })
        .from(inventory)
        .where(deadWhere)
        .orderBy(desc(stockValueExpr))
        .limit(rowLimit + 1),
    ]);

    const shopNameMap = new Map(shopRows.map((s) => [s.id, s.name]));
    const agg = aggRows[0] ?? {
      deadSkuCount: 0,
      deadUnits: 0,
      lockedCapital: 0,
    };

    const deadSkuCount = Number(agg.deadSkuCount || 0);
    const deadUnits = Number(agg.deadUnits || 0);
    const lockedCapital = Number(agg.lockedCapital || 0);

    const nowMs = Date.now();
    const formattedRows = agedRows.map((r) => ({
      productCode: r.productCode || "-",
      name: r.name,
      brand: r.brand || "-",
      category: r.category,
      branch: shopNameMap.get(r.shopId) || r.shopId,
      qty: r.quantity,
      ageDays: Math.max(
        staleDays,
        Math.floor((nowMs - new Date(r.createdAt).getTime()) / (24 * 60 * 60 * 1000))
      ),
      lockedValue: Number(Number(r.lockedValue || 0).toFixed(2)),
    }));

    const capped = capDetailRows(formattedRows, rowLimit);

    return {
      summaryText: `Dead stock (${staleDays}+ days without sales/transfers): ${deadSkuCount} SKU(s) (${deadUnits} units) with ${formatInr(lockedCapital)} locked-up capital.`,
      metrics: [
        { label: "Dead SKUs", value: deadSkuCount },
        { label: "Dead Units", value: deadUnits },
        { label: "Locked Capital", value: formatInr(lockedCapital) },
        { label: "Aging Threshold", value: `${staleDays}d` },
      ],
      table: {
        columns: [
          "productCode",
          "name",
          "brand",
          "category",
          "branch",
          "qty",
          "ageDays",
          "lockedValue",
        ],
        rows: capped.rows,
      },
      summaryTotals: {
        deadSkuCount,
        deadUnits,
        lockedCapital: Number(lockedCapital.toFixed(2)),
        staleDays,
      },
      totalCount: deadSkuCount,
      truncated: deadSkuCount > rowLimit || capped.truncated,
    };
  },
};
