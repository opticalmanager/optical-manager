import { z } from "zod";
import { db } from "@/lib/drizzle";
import {
  inventory,
  invoiceItems,
  invoices,
  salesReturnItems,
  salesReturns,
  shops,
} from "@/db/schema";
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

const getGstHsnReportInputSchema = strictNoTenantFields({
  shopIds: z.array(z.string().uuid()).max(50).optional(),
  dateFrom: z.string().regex(DATE_REGEX, "Expected YYYY-MM-DD").optional(),
  dateTo: z.string().regex(DATE_REGEX, "Expected YYYY-MM-DD").optional(),
  groupBy: z.enum(["hsn", "shop", "tax_slab"]).optional(),
});

export const getGstHsnReportTool: EvaToolDefinition<
  typeof getGstHsnReportInputSchema
> = {
  name: "get_gst_hsn_report",
  domain: "sales",
  description:
    "SQL-aggregated Indian optical GST & HSN reconciliation report (taxable value, CGST, SGST, IGST, total tax, and sales returns adjustment) grouped by HSN code, branch, or tax slab.",
  inputSchema: getGstHsnReportInputSchema,
  async execute(input, trustedContext) {
    const scopedShopIds = await resolveScopedShopIds(trustedContext, input.shopIds);
    if (scopedShopIds.length === 0) {
      return {
        summaryText: "No shops are registered in this organization.",
        metrics: [],
        summaryTotals: { taxableValue: 0, totalTax: 0, netSales: 0 } as Record<string, string | number>,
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

    const groupBy = input.groupBy || "hsn";
    const hsnExpr = sql<string>`COALESCE(NULLIF(TRIM(${inventory.hsnCode}), ''), 'UNASSIGNED')`;
    const taxSlabExpr = sql<string>`CONCAT(ROUND(COALESCE(${invoiceItems.cgstPercent}, 0) + COALESCE(${invoiceItems.sgstPercent}, 0) + COALESCE(${invoiceItems.igstPercent}, 0), 2)::text, '% GST')`;

    const groupCol =
      groupBy === "shop"
        ? invoiceItems.shopId
        : groupBy === "tax_slab"
          ? taxSlabExpr
          : hsnExpr;

    const retGroupCol =
      groupBy === "shop"
        ? salesReturnItems.shopId
        : groupBy === "tax_slab"
          ? taxSlabExpr
          : hsnExpr;

    const invCond = and(
      eq(invoices.organizationId, trustedContext.organizationId),
      inArray(invoices.shopId, scopedShopIds),
      isNull(invoices.deletedAt),
      ne(invoices.status, "CANCELLED"),
      gte(invoices.createdAt, startDate),
      lte(invoices.createdAt, endDate)
    );

    const retCond = and(
      eq(salesReturns.organizationId, trustedContext.organizationId),
      inArray(salesReturns.shopId, scopedShopIds),
      eq(salesReturns.status, "COMPLETED"),
      gte(salesReturns.createdAt, startDate),
      lte(salesReturns.createdAt, endDate)
    );

    const [shopRows, salesAgg, returnsAgg] = await Promise.all([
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
          groupKey: groupCol,
          lineCount: sql<number>`COUNT(*)::int`,
          unitsSold: sql<number>`COALESCE(SUM(${invoiceItems.quantity}), 0)::int`,
          taxableValue: sql<number>`COALESCE(SUM(${invoiceItems.subtotal} - ${invoiceItems.discountAmount}), 0)::float8`,
          cgst: sql<number>`COALESCE(SUM(${invoiceItems.cgstAmount}), 0)::float8`,
          sgst: sql<number>`COALESCE(SUM(${invoiceItems.sgstAmount}), 0)::float8`,
          igst: sql<number>`COALESCE(SUM(${invoiceItems.igstAmount}), 0)::float8`,
        })
        .from(invoiceItems)
        .innerJoin(invoices, eq(invoiceItems.invoiceId, invoices.id))
        .leftJoin(inventory, eq(invoiceItems.inventoryId, inventory.id))
        .where(invCond)
        .groupBy(groupCol)
        .orderBy(desc(sql`COALESCE(SUM(${invoiceItems.subtotal} - ${invoiceItems.discountAmount}), 0)`)),
      db
        .select({
          groupKey: retGroupCol,
          returnedUnits: sql<number>`COALESCE(SUM(${salesReturnItems.quantityReturned}), 0)::int`,
          refundTotal: sql<number>`COALESCE(SUM(${salesReturnItems.refundAmount}), 0)::float8`,
          returnedTax: sql<number>`COALESCE(SUM(CASE WHEN COALESCE(${invoiceItems.subtotal} - ${invoiceItems.discountAmount} + ${invoiceItems.cgstAmount} + ${invoiceItems.sgstAmount} + ${invoiceItems.igstAmount}, 0) > 0 THEN ${salesReturnItems.refundAmount} * (${invoiceItems.cgstAmount} + ${invoiceItems.sgstAmount} + ${invoiceItems.igstAmount}) / (${invoiceItems.subtotal} - ${invoiceItems.discountAmount} + ${invoiceItems.cgstAmount} + ${invoiceItems.sgstAmount} + ${invoiceItems.igstAmount}) ELSE 0 END), 0)::float8`,
        })
        .from(salesReturnItems)
        .innerJoin(salesReturns, eq(salesReturnItems.returnId, salesReturns.id))
        .leftJoin(invoiceItems, eq(salesReturnItems.invoiceItemId, invoiceItems.id))
        .leftJoin(inventory, eq(salesReturnItems.inventoryId, inventory.id))
        .where(retCond)
        .groupBy(retGroupCol),
    ]);

    const shopNameMap = new Map(shopRows.map((s) => [s.id, s.name]));
    const returnsMap = new Map(
      returnsAgg.map((r) => [String(r.groupKey), r])
    );

    let totalTaxable = 0;
    let totalCgst = 0;
    let totalSgst = 0;
    let totalIgst = 0;
    let totalReturnsRefund = 0;
    let totalNetSales = 0;

    const mergedRows = salesAgg.map((row) => {
      const key = String(row.groupKey);
      const ret = returnsMap.get(key);
      const taxable = Number(row.taxableValue || 0);
      const cgst = Number(row.cgst || 0);
      const sgst = Number(row.sgst || 0);
      const igst = Number(row.igst || 0);
      const grossTax = cgst + sgst + igst;
      const refund = Number(ret?.refundTotal || 0);
      const retTax = Number(ret?.returnedTax || 0);
      const netTax = Math.max(0, grossTax - retTax);
      const netSales = Math.max(0, taxable + grossTax - refund);

      totalTaxable += taxable;
      totalCgst += cgst;
      totalSgst += sgst;
      totalIgst += igst;
      totalReturnsRefund += refund;
      totalNetSales += netSales;

      return {
        group: groupBy === "shop" ? shopNameMap.get(key) || key : key,
        units: Number(row.unitsSold || 0) - Number(ret?.returnedUnits || 0),
        taxableValue: Number(taxable.toFixed(2)),
        cgst: Number(cgst.toFixed(2)),
        sgst: Number(sgst.toFixed(2)),
        igst: Number(igst.toFixed(2)),
        netTax: Number(netTax.toFixed(2)),
        returnsRefund: Number(refund.toFixed(2)),
        netSales: Number(netSales.toFixed(2)),
      };
    });

    const totalTax = Math.max(
      0,
      totalCgst + totalSgst + totalIgst - returnsAgg.reduce((s, r) => s + Number(r.returnedTax || 0), 0)
    );
    const capped = capDetailRows(mergedRows, EVA_MAX_DETAIL_ROWS);

    return {
      summaryText: `GST/HSN report (${groupBy}) across ${scopedShopIds.length} branch(es): Taxable ${formatInr(totalTaxable)}, Net Tax ${formatInr(totalTax)} (CGST ${formatInr(totalCgst)}, SGST ${formatInr(totalSgst)}, IGST ${formatInr(totalIgst)}), Returns ${formatInr(totalReturnsRefund)}, Net Gross Sales ${formatInr(totalNetSales)}.`,
      metrics: [
        { label: "Taxable Value", value: formatInr(totalTaxable) },
        { label: "Net GST", value: formatInr(totalTax) },
        { label: "Returns Adj.", value: formatInr(totalReturnsRefund) },
        { label: "Net Sales", value: formatInr(totalNetSales) },
      ],
      table: {
        columns: [
          "group",
          "units",
          "taxableValue",
          "cgst",
          "sgst",
          "igst",
          "netTax",
          "returnsRefund",
          "netSales",
        ],
        rows: capped.rows,
      },
      summaryTotals: {
        taxableValue: Number(totalTaxable.toFixed(2)),
        cgst: Number(totalCgst.toFixed(2)),
        sgst: Number(totalSgst.toFixed(2)),
        igst: Number(totalIgst.toFixed(2)),
        totalTax: Number(totalTax.toFixed(2)),
        returnsRefund: Number(totalReturnsRefund.toFixed(2)),
        netSales: Number(totalNetSales.toFixed(2)),
      },
      totalCount: capped.totalCount,
      truncated: capped.truncated,
    };
  },
};
