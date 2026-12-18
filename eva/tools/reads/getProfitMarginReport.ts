import { z } from "zod";
import { db } from "@/lib/drizzle";
import { inventory, invoiceItems, invoices, shops } from "@/db/schema";
import { and, desc, eq, gte, inArray, isNull, lte, ne, sql } from "drizzle-orm";
import { resolveScopedShopIds } from "@/eva/security/contextGuard";
import {
  EVA_MAX_DETAIL_ROWS,
  capDetailRows,
  formatInr,
  strictNoTenantFields,
  type EvaToolDefinition,
} from "@/eva/tools/types";

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const getProfitMarginReportInputSchema = strictNoTenantFields({
  shopIds: z.array(z.string().uuid()).max(50).optional(),
  dateFrom: z.string().regex(DATE_REGEX, "Expected YYYY-MM-DD").optional(),
  dateTo: z.string().regex(DATE_REGEX, "Expected YYYY-MM-DD").optional(),
  groupBy: z.enum(["shop", "category", "brand"]).optional(),
  limit: z.number().int().min(1).max(25).optional(),
});

export const getProfitMarginReportTool: EvaToolDefinition<
  typeof getProfitMarginReportInputSchema
> = {
  name: "get_profit_margin_report",
  domain: "sales",
  description:
    "SQL-aggregated revenue, COGS (purchase cost), gross profit, and gross margin % grouped by branch, category, or brand. Flags line items missing purchase cost.",
  inputSchema: getProfitMarginReportInputSchema,
  async execute(input, trustedContext) {
    const scopedShopIds = await resolveScopedShopIds(trustedContext, input.shopIds);
    if (scopedShopIds.length === 0) {
      return {
        summaryText: "No shops are registered in this organization.",
        metrics: [],
        summaryTotals: { revenue: 0, cogs: 0, grossProfit: 0 } as Record<string, string | number>,
        totalCount: 0,
        truncated: false,
      };
    }

    const now = new Date();
    const defaultFrom = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const startDate = input.dateFrom
      ? new Date(`${input.dateFrom}T00:00:00.000Z`)
      : defaultFrom;
    const endDate = input.dateTo
      ? new Date(`${input.dateTo}T23:59:59.999Z`)
      : now;

    const groupBy = input.groupBy || "category";
    const rowLimit = Math.min(input.limit ?? EVA_MAX_DETAIL_ROWS, EVA_MAX_DETAIL_ROWS);

    const catExpr = sql<string>`COALESCE(NULLIF(TRIM(${inventory.category}), ''), 'UNCATEGORIZED')`;
    const brandExpr = sql<string>`COALESCE(NULLIF(TRIM(${inventory.brand}), ''), 'UNBRANDED')`;
    const groupCol =
      groupBy === "shop"
        ? invoiceItems.shopId
        : groupBy === "brand"
          ? brandExpr
          : catExpr;

    const baseWhere = and(
      eq(invoices.organizationId, trustedContext.organizationId),
      inArray(invoices.shopId, scopedShopIds),
      isNull(invoices.deletedAt),
      ne(invoices.status, "CANCELLED"),
      gte(invoices.createdAt, startDate),
      lte(invoices.createdAt, endDate)
    );

    const [shopRows, totalsRows, groupedRaw] = await Promise.all([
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
          totalLines: sql<number>`COUNT(*)::int`,
          missingCostLines: sql<number>`COUNT(*) FILTER (WHERE ${inventory.id} IS NULL OR COALESCE(${inventory.costPrice}, 0) <= 0)::int`,
          unitsSold: sql<number>`COALESCE(SUM(${invoiceItems.quantity}), 0)::int`,
          revenue: sql<number>`COALESCE(SUM(${invoiceItems.subtotal} - ${invoiceItems.discountAmount}), 0)::float8`,
          cogs: sql<number>`COALESCE(SUM(${invoiceItems.quantity} * COALESCE(${inventory.costPrice}, 0)), 0)::float8`,
        })
        .from(invoiceItems)
        .innerJoin(invoices, eq(invoiceItems.invoiceId, invoices.id))
        .leftJoin(inventory, eq(invoiceItems.inventoryId, inventory.id))
        .where(baseWhere),
      db
        .select({
          groupKey: groupCol,
          unitsSold: sql<number>`COALESCE(SUM(${invoiceItems.quantity}), 0)::int`,
          revenue: sql<number>`COALESCE(SUM(${invoiceItems.subtotal} - ${invoiceItems.discountAmount}), 0)::float8`,
          cogs: sql<number>`COALESCE(SUM(${invoiceItems.quantity} * COALESCE(${inventory.costPrice}, 0)), 0)::float8`,
          missingCostLines: sql<number>`COUNT(*) FILTER (WHERE ${inventory.id} IS NULL OR COALESCE(${inventory.costPrice}, 0) <= 0)::int`,
        })
        .from(invoiceItems)
        .innerJoin(invoices, eq(invoiceItems.invoiceId, invoices.id))
        .leftJoin(inventory, eq(invoiceItems.inventoryId, inventory.id))
        .where(baseWhere)
        .groupBy(groupCol)
        .orderBy(desc(sql`COALESCE(SUM(${invoiceItems.subtotal} - ${invoiceItems.discountAmount}), 0)`))
        .limit(rowLimit + 1),
    ]);

    const shopNameMap = new Map(shopRows.map((s) => [s.id, s.name]));
    const totals = totalsRows[0] ?? {
      totalLines: 0,
      missingCostLines: 0,
      unitsSold: 0,
      revenue: 0,
      cogs: 0,
    };

    const totalRevenue = Number(totals.revenue || 0);
    const totalCogs = Number(totals.cogs || 0);
    const totalProfit = totalRevenue - totalCogs;
    const totalMarginPct = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;
    const missingCostLines = Number(totals.missingCostLines || 0);

    const rows = groupedRaw.map((g) => {
      const rev = Number(g.revenue || 0);
      const cost = Number(g.cogs || 0);
      const profit = rev - cost;
      const marginPct = rev > 0 ? (profit / rev) * 100 : 0;
      const key = String(g.groupKey);
      return {
        group: groupBy === "shop" ? shopNameMap.get(key) || key : key,
        unitsSold: Number(g.unitsSold || 0),
        revenue: Number(rev.toFixed(2)),
        cogs: Number(cost.toFixed(2)),
        grossProfit: Number(profit.toFixed(2)),
        marginPct: `${marginPct.toFixed(1)}%`,
        missingCostLines: Number(g.missingCostLines || 0),
      };
    });

    const capped = capDetailRows(rows, rowLimit);
    const missingNote =
      missingCostLines > 0
        ? ` Note: ${missingCostLines} of ${totals.totalLines} line item(s) lack purchase cost, so COGS may be understated.`
        : "";

    return {
      summaryText: `Profit & margin (${groupBy}): Net revenue ${formatInr(totalRevenue)}, COGS ${formatInr(totalCogs)}, Gross Profit ${formatInr(totalProfit)} (${totalMarginPct.toFixed(1)}%).${missingNote}`,
      metrics: [
        { label: "Net Revenue", value: formatInr(totalRevenue) },
        { label: "COGS", value: formatInr(totalCogs) },
        { label: "Gross Profit", value: formatInr(totalProfit) },
        { label: "Gross Margin", value: `${totalMarginPct.toFixed(1)}%` },
      ],
      table: {
        columns: [
          "group",
          "unitsSold",
          "revenue",
          "cogs",
          "grossProfit",
          "marginPct",
          "missingCostLines",
        ],
        rows: capped.rows,
      },
      summaryTotals: {
        revenue: Number(totalRevenue.toFixed(2)),
        cogs: Number(totalCogs.toFixed(2)),
        grossProfit: Number(totalProfit.toFixed(2)),
        marginPct: Number(totalMarginPct.toFixed(2)),
        missingCostLines,
      },
      totalCount: capped.totalCount,
      truncated: capped.truncated,
    };
  },
};
