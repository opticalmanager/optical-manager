import { z } from "zod";
import { db } from "@/lib/drizzle";
import { invoices, shops } from "@/db/schema";
import { eq, and, ne, isNull, gte, lte, inArray, sql } from "drizzle-orm";
import { resolveScopedShopIds } from "@/eva/security/contextGuard";
import {
  capDetailRows,
  formatInr,
  strictNoTenantFields,
  type EvaToolDefinition,
} from "@/eva/tools/types";

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const compareShopsPerformanceInputSchema = strictNoTenantFields({
  shopIds: z.array(z.string().uuid()).max(50).optional(),
  dateFrom: z.string().regex(DATE_REGEX, "Expected YYYY-MM-DD").optional(),
  dateTo: z.string().regex(DATE_REGEX, "Expected YYYY-MM-DD").optional(),
});

export const compareShopsPerformanceTool: EvaToolDefinition<
  typeof compareShopsPerformanceInputSchema
> = {
  name: "compare_shops_performance",
  domain: "overview",
  description:
    "Compares side-by-side branch KPIs (revenue, invoice/order count, average order value, collected amount, pending dues) over a date range.",
  inputSchema: compareShopsPerformanceInputSchema,
  async execute(input, trustedContext) {
    const scopedShopIds = await resolveScopedShopIds(trustedContext, input.shopIds);
    if (scopedShopIds.length === 0) {
      return {
        summaryText: "No shops are registered in this organization.",
        metrics: [],
        summaryTotals: { totalRevenue: 0, totalInvoices: 0 } as Record<string, string | number>,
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

    const [shopRows, invoiceAggRows] = await Promise.all([
      db
        .select({ id: shops.id, name: shops.name, isActive: shops.isActive })
        .from(shops)
        .where(
          and(
            eq(shops.organizationId, trustedContext.organizationId),
            inArray(shops.id, scopedShopIds)
          )
        ),
      db
        .select({
          shopId: invoices.shopId,
          invoices: sql<number>`COUNT(*)::int`,
          revenue: sql<number>`COALESCE(SUM(${invoices.total}), 0)::float8`,
          collected: sql<number>`COALESCE(SUM(${invoices.amountPaid}), 0)::float8`,
          pendingDues: sql<number>`COALESCE(SUM(${invoices.balanceDue}), 0)::float8`,
        })
        .from(invoices)
        .where(
          and(
            eq(invoices.organizationId, trustedContext.organizationId),
            inArray(invoices.shopId, scopedShopIds),
            isNull(invoices.deletedAt),
            ne(invoices.status, "CANCELLED"),
            gte(invoices.createdAt, startDate),
            lte(invoices.createdAt, endDate)
          )
        )
        .groupBy(invoices.shopId),
    ]);

    const aggByShop = new Map(invoiceAggRows.map((r) => [r.shopId, r]));

    const comparisonRows = shopRows
      .map((s) => {
        const agg = aggByShop.get(s.id);
        const invCount = Number(agg?.invoices || 0);
        const rev = Number(agg?.revenue || 0);
        const col = Number(agg?.collected || 0);
        const dues = Number(agg?.pendingDues || 0);
        return {
          branch: s.name,
          invoices: invCount,
          revenue: Number(rev.toFixed(2)),
          aov: invCount > 0 ? Number((rev / invCount).toFixed(2)) : 0,
          collected: Number(col.toFixed(2)),
          pendingDues: Number(dues.toFixed(2)),
        };
      })
      .sort((a, b) => b.revenue - a.revenue);

    const totalRevenue = comparisonRows.reduce((s, r) => s + r.revenue, 0);
    const totalInvoices = comparisonRows.reduce((s, r) => s + r.invoices, 0);
    const totalPending = comparisonRows.reduce((s, r) => s + r.pendingDues, 0);
    const topBranch = comparisonRows[0];
    const capped = capDetailRows(comparisonRows);

    return {
      summaryText: topBranch
        ? `Compared ${comparisonRows.length} branch(es): total revenue ${formatInr(totalRevenue)} across ${totalInvoices} invoice(s). Top branch: ${topBranch.branch} (${formatInr(topBranch.revenue)}).`
        : "No branch performance records found.",
      metrics: [
        { label: "Branches Compared", value: comparisonRows.length },
        { label: "Total Revenue", value: formatInr(totalRevenue) },
        { label: "Total Invoices", value: totalInvoices },
        { label: "Total Pending Dues", value: formatInr(totalPending) },
      ],
      table: {
        columns: ["branch", "invoices", "revenue", "aov", "collected", "pendingDues"],
        rows: capped.rows,
      },
      summaryTotals: {
        branchesCompared: comparisonRows.length,
        totalRevenue: Number(totalRevenue.toFixed(2)),
        totalInvoices,
        totalPendingDues: Number(totalPending.toFixed(2)),
      },
      totalCount: capped.totalCount,
      truncated: capped.truncated,
    };
  },
};
