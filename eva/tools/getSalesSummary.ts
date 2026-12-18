import { z } from "zod";
import { db } from "@/lib/drizzle";
import { invoices, receipts, shops } from "@/db/schema";
import { eq, and, ne, isNull, gte, lte, inArray, sql, desc } from "drizzle-orm";
import { resolveScopedShopIds } from "@/eva/security/contextGuard";
import {
  EVA_MAX_DETAIL_ROWS,
  capDetailRows,
  formatInr,
  strictNoTenantFields,
  type EvaToolDefinition,
} from "@/eva/tools/types";

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const getSalesSummaryInputSchema = strictNoTenantFields({
  shopIds: z.array(z.string().uuid()).max(50).optional(),
  dateFrom: z.string().regex(DATE_REGEX, "Expected YYYY-MM-DD").optional(),
  dateTo: z.string().regex(DATE_REGEX, "Expected YYYY-MM-DD").optional(),
  groupBy: z.enum(["shop", "day", "payment_mode"]).optional(),
});

export const getSalesSummaryTool: EvaToolDefinition<
  typeof getSalesSummaryInputSchema
> = {
  name: "get_sales_summary",
  domain: "sales",
  description:
    "Returns revenue, invoice count, tax/GST, discounts, collected receipts, and pending dues grouped by shop, day, or payment mode.",
  inputSchema: getSalesSummaryInputSchema,
  async execute(input, trustedContext) {
    const scopedShopIds = await resolveScopedShopIds(trustedContext, input.shopIds);
    if (scopedShopIds.length === 0) {
      return {
        summaryText: "No shops are registered in this organization.",
        metrics: [],
        summaryTotals: { totalRevenue: 0, invoiceCount: 0 } as Record<string, string | number>,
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

    const invWhere = and(
      eq(invoices.organizationId, trustedContext.organizationId),
      inArray(invoices.shopId, scopedShopIds),
      isNull(invoices.deletedAt),
      ne(invoices.status, "CANCELLED"),
      gte(invoices.createdAt, startDate),
      lte(invoices.createdAt, endDate)
    );

    const recWhere = and(
      eq(receipts.organizationId, trustedContext.organizationId),
      inArray(receipts.shopId, scopedShopIds),
      gte(receipts.createdAt, startDate),
      lte(receipts.createdAt, endDate)
    );

    const groupBy = input.groupBy || "shop";
    const dayExpr = sql<string>`to_char(${invoices.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;
    const payModeExpr = sql<string>`COALESCE(${receipts.paymentMethod}, 'OTHER')`;

    const [shopRows, invTotalsRows, recTotalsRows, groupedRaw] = await Promise.all([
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
          invoiceCount: sql<number>`COUNT(*)::int`,
          totalRevenue: sql<number>`COALESCE(SUM(${invoices.total}), 0)::float8`,
          totalTax: sql<number>`COALESCE(SUM(${invoices.tax}), 0)::float8`,
          totalDiscount: sql<number>`COALESCE(SUM(${invoices.discount}), 0)::float8`,
          totalPendingDue: sql<number>`COALESCE(SUM(${invoices.balanceDue}), 0)::float8`,
          totalCollectedInvoices: sql<number>`COALESCE(SUM(${invoices.amountPaid}), 0)::float8`,
        })
        .from(invoices)
        .where(invWhere),
      db
        .select({
          totalReceiptsCollected: sql<number>`COALESCE(SUM(${receipts.amountPaid}), 0)::float8`,
        })
        .from(receipts)
        .where(recWhere),
      groupBy === "payment_mode"
        ? db
            .select({
              groupKey: payModeExpr,
              count: sql<number>`COUNT(*)::int`,
              revenue: sql<number>`COALESCE(SUM(${receipts.amountPaid}), 0)::float8`,
              collected: sql<number>`COALESCE(SUM(${receipts.amountPaid}), 0)::float8`,
              pendingDue: sql<number>`0::float8`,
              tax: sql<number>`0::float8`,
            })
            .from(receipts)
            .where(recWhere)
            .groupBy(payModeExpr)
            .orderBy(desc(sql`COALESCE(SUM(${receipts.amountPaid}), 0)`))
            .limit(EVA_MAX_DETAIL_ROWS + 1)
        : groupBy === "day"
          ? db
              .select({
                groupKey: dayExpr,
                count: sql<number>`COUNT(*)::int`,
                revenue: sql<number>`COALESCE(SUM(${invoices.total}), 0)::float8`,
                collected: sql<number>`COALESCE(SUM(${invoices.amountPaid}), 0)::float8`,
                pendingDue: sql<number>`COALESCE(SUM(${invoices.balanceDue}), 0)::float8`,
                tax: sql<number>`COALESCE(SUM(${invoices.tax}), 0)::float8`,
              })
              .from(invoices)
              .where(invWhere)
              .groupBy(dayExpr)
              .orderBy(desc(dayExpr))
              .limit(EVA_MAX_DETAIL_ROWS + 1)
          : db
              .select({
                groupKey: invoices.shopId,
                count: sql<number>`COUNT(*)::int`,
                revenue: sql<number>`COALESCE(SUM(${invoices.total}), 0)::float8`,
                collected: sql<number>`COALESCE(SUM(${invoices.amountPaid}), 0)::float8`,
                pendingDue: sql<number>`COALESCE(SUM(${invoices.balanceDue}), 0)::float8`,
                tax: sql<number>`COALESCE(SUM(${invoices.tax}), 0)::float8`,
              })
              .from(invoices)
              .where(invWhere)
              .groupBy(invoices.shopId)
              .orderBy(desc(sql`COALESCE(SUM(${invoices.total}), 0)`))
              .limit(EVA_MAX_DETAIL_ROWS + 1),
    ]);

    const shopNameMap = new Map(shopRows.map((s) => [s.id, s.name]));
    const invAgg = invTotalsRows[0] ?? {
      invoiceCount: 0,
      totalRevenue: 0,
      totalTax: 0,
      totalDiscount: 0,
      totalPendingDue: 0,
      totalCollectedInvoices: 0,
    };
    const recAgg = recTotalsRows[0] ?? { totalReceiptsCollected: 0 };

    const invoiceCount = Number(invAgg.invoiceCount || 0);
    const totalRevenue = Number(invAgg.totalRevenue || 0);
    const totalTax = Number(invAgg.totalTax || 0);
    const totalDiscount = Number(invAgg.totalDiscount || 0);
    const totalPendingDue = Number(invAgg.totalPendingDue || 0);
    const totalCollectedInvoices = Number(invAgg.totalCollectedInvoices || 0);
    const totalReceiptsCollected = Number(recAgg.totalReceiptsCollected || 0);

    const groupedRows = groupedRaw.map((g) => ({
      group:
        groupBy === "shop"
          ? shopNameMap.get(String(g.groupKey)) || String(g.groupKey)
          : String(g.groupKey),
      count: Number(g.count || 0),
      revenue: Number(Number(g.revenue || 0).toFixed(2)),
      collected: Number(Number(g.collected || 0).toFixed(2)),
      pendingDue: Number(Number(g.pendingDue || 0).toFixed(2)),
      tax: Number(Number(g.tax || 0).toFixed(2)),
    }));

    const capped = capDetailRows(groupedRows);

    return {
      summaryText: `Sales across ${scopedShopIds.length} branch(es): ${invoiceCount} active invoice(s) totaling ${formatInr(totalRevenue)}, with ${formatInr(totalReceiptsCollected)} collected via receipts and ${formatInr(totalPendingDue)} pending.`,
      metrics: [
        { label: "Total Revenue", value: formatInr(totalRevenue) },
        { label: "Invoices", value: invoiceCount },
        { label: "GST / Tax", value: formatInr(totalTax) },
        { label: "Pending Dues", value: formatInr(totalPendingDue) },
      ],
      table: {
        columns: ["group", "count", "revenue", "collected", "pendingDue", "tax"],
        rows: capped.rows,
      },
      summaryTotals: {
        invoiceCount,
        totalRevenue: Number(totalRevenue.toFixed(2)),
        totalTax: Number(totalTax.toFixed(2)),
        totalDiscount: Number(totalDiscount.toFixed(2)),
        totalCollectedInvoices: Number(totalCollectedInvoices.toFixed(2)),
        totalReceiptsCollected: Number(totalReceiptsCollected.toFixed(2)),
        totalPendingDue: Number(totalPendingDue.toFixed(2)),
      },
      totalCount: capped.totalCount,
      truncated: capped.truncated,
    };
  },
};
