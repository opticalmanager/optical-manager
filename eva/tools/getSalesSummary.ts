import { z } from "zod";
import { db } from "@/lib/drizzle";
import { invoices, receipts, shops } from "@/db/schema";
import { eq, and, ne, isNull, gte, lte, inArray } from "drizzle-orm";
import { resolveScopedShopIds } from "@/eva/security/contextGuard";
import {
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

    const [shopRows, invoiceRows, receiptRows] = await Promise.all([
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
          id: invoices.id,
          shopId: invoices.shopId,
          total: invoices.total,
          subtotal: invoices.subtotal,
          discount: invoices.discount,
          tax: invoices.tax,
          amountPaid: invoices.amountPaid,
          balanceDue: invoices.balanceDue,
          paymentMethod: invoices.paymentMethod,
          createdAt: invoices.createdAt,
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
      db
        .select({
          shopId: receipts.shopId,
          amountPaid: receipts.amountPaid,
          paymentMethod: receipts.paymentMethod,
          createdAt: receipts.createdAt,
        })
        .from(receipts)
        .where(
          and(
            eq(receipts.organizationId, trustedContext.organizationId),
            inArray(receipts.shopId, scopedShopIds),
            gte(receipts.createdAt, startDate),
            lte(receipts.createdAt, endDate)
          )
        ),
    ]);

    const shopNameMap = new Map(shopRows.map((s) => [s.id, s.name]));

    let totalRevenue = 0;
    let totalTax = 0;
    let totalDiscount = 0;
    let totalPendingDue = 0;
    let totalCollectedInvoices = 0;

    for (const inv of invoiceRows) {
      totalRevenue += Number(inv.total || 0);
      totalTax += Number(inv.tax || 0);
      totalDiscount += Number(inv.discount || 0);
      totalPendingDue += Number(inv.balanceDue || 0);
      totalCollectedInvoices += Number(inv.amountPaid || 0);
    }

    const totalReceiptsCollected = receiptRows.reduce(
      (sum, r) => sum + Number(r.amountPaid || 0),
      0
    );

    const groupBy = input.groupBy || "shop";
    const groupedMap = new Map<
      string,
      { label: string; invoices: number; revenue: number; collected: number; pending: number; tax: number }
    >();

    if (groupBy === "payment_mode") {
      for (const r of receiptRows) {
        const key = r.paymentMethod || "OTHER";
        const curr = groupedMap.get(key) || {
          label: key,
          invoices: 0,
          revenue: 0,
          collected: 0,
          pending: 0,
          tax: 0,
        };
        curr.invoices += 1;
        curr.collected += Number(r.amountPaid || 0);
        curr.revenue += Number(r.amountPaid || 0);
        groupedMap.set(key, curr);
      }
    } else {
      for (const inv of invoiceRows) {
        const key =
          groupBy === "day"
            ? new Date(inv.createdAt).toISOString().slice(0, 10)
            : shopNameMap.get(inv.shopId) || inv.shopId;

        const curr = groupedMap.get(key) || {
          label: key,
          invoices: 0,
          revenue: 0,
          collected: 0,
          pending: 0,
          tax: 0,
        };
        curr.invoices += 1;
        curr.revenue += Number(inv.total || 0);
        curr.collected += Number(inv.amountPaid || 0);
        curr.pending += Number(inv.balanceDue || 0);
        curr.tax += Number(inv.tax || 0);
        groupedMap.set(key, curr);
      }
    }

    const groupedRows = Array.from(groupedMap.values())
      .sort((a, b) => (groupBy === "day" ? b.label.localeCompare(a.label) : b.revenue - a.revenue))
      .map((g) => ({
        group: g.label,
        count: g.invoices,
        revenue: Number(g.revenue.toFixed(2)),
        collected: Number(g.collected.toFixed(2)),
        pendingDue: Number(g.pending.toFixed(2)),
        tax: Number(g.tax.toFixed(2)),
      }));

    const capped = capDetailRows(groupedRows);

    return {
      summaryText: `Sales across ${scopedShopIds.length} branch(es): ${invoiceRows.length} active invoice(s) totaling ${formatInr(totalRevenue)}, with ${formatInr(totalReceiptsCollected)} collected via receipts and ${formatInr(totalPendingDue)} pending.`,
      metrics: [
        { label: "Total Revenue", value: formatInr(totalRevenue) },
        { label: "Invoices", value: invoiceRows.length },
        { label: "GST / Tax", value: formatInr(totalTax) },
        { label: "Pending Dues", value: formatInr(totalPendingDue) },
      ],
      table: {
        columns: ["group", "count", "revenue", "collected", "pendingDue", "tax"],
        rows: capped.rows,
      },
      summaryTotals: {
        invoiceCount: invoiceRows.length,
        totalRevenue: Number(totalRevenue.toFixed(2)),
        totalTax: Number(totalTax.toFixed(2)),
        totalDiscount: Number(totalDiscount.toFixed(2)),
        totalCollectedOnInvoices: Number(totalCollectedInvoices.toFixed(2)),
        totalReceiptsCollected: Number(totalReceiptsCollected.toFixed(2)),
        totalPendingDue: Number(totalPendingDue.toFixed(2)),
      },
      totalCount: capped.totalCount,
      truncated: capped.truncated,
    };
  },
};
