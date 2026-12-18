import { z } from "zod";
import { db } from "@/lib/drizzle";
import { invoices, shops } from "@/db/schema";
import { eq, and, ne, isNull, gte, lte, inArray } from "drizzle-orm";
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

    const [shopRows, invoiceRows] = await Promise.all([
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
          total: invoices.total,
          amountPaid: invoices.amountPaid,
          balanceDue: invoices.balanceDue,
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
        ),
    ]);

    const aggMap = new Map<
      string,
      { branch: string; invoices: number; revenue: number; collected: number; pendingDues: number }
    >();

    for (const s of shopRows) {
      aggMap.set(s.id, {
        branch: s.name,
        invoices: 0,
        revenue: 0,
        collected: 0,
        pendingDues: 0,
      });
    }

    for (const inv of invoiceRows) {
      const curr = aggMap.get(inv.shopId);
      if (!curr) continue;
      curr.invoices += 1;
      curr.revenue += Number(inv.total || 0);
      curr.collected += Number(inv.amountPaid || 0);
      curr.pendingDues += Number(inv.balanceDue || 0);
    }

    const comparisonRows = Array.from(aggMap.values())
      .map((r) => ({
        branch: r.branch,
        invoices: r.invoices,
        revenue: Number(r.revenue.toFixed(2)),
        aov: r.invoices > 0 ? Number((r.revenue / r.invoices).toFixed(2)) : 0,
        collected: Number(r.collected.toFixed(2)),
        pendingDues: Number(r.pendingDues.toFixed(2)),
      }))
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
