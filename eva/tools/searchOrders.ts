import { z } from "zod";
import { db } from "@/lib/drizzle";
import { orders, invoices, customers, shops, lensFittings } from "@/db/schema";
import { eq, and, ne, isNull, gte, lte, inArray, desc } from "drizzle-orm";
import { resolveScopedShopIds } from "@/eva/security/contextGuard";
import {
  capDetailRows,
  formatInr,
  maskPersonName,
  maskPhoneNumber,
  strictNoTenantFields,
  type EvaToolDefinition,
} from "@/eva/tools/types";

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const searchOrdersInputSchema = strictNoTenantFields({
  shopIds: z.array(z.string().uuid()).max(50).optional(),
  status: z
    .enum(["PROCESSING", "READY", "DELIVERED", "ON_HOLD", "OVERDUE"])
    .optional(),
  dateFrom: z.string().regex(DATE_REGEX, "Expected YYYY-MM-DD").optional(),
  dateTo: z.string().regex(DATE_REGEX, "Expected YYYY-MM-DD").optional(),
  customerQuery: z.string().trim().max(100).optional(),
});

function deriveLabStage(fitting?: {
  isCancelled: boolean;
  isDelivered: boolean;
  isReady: boolean;
  isQcDone: boolean;
  isReceived: boolean;
  isOrdered: boolean;
}): string {
  if (!fitting) return "No Job Card";
  if (fitting.isCancelled) return "Cancelled";
  if (fitting.isDelivered) return "Delivered";
  if (fitting.isReady) return "Ready";
  if (fitting.isQcDone) return "QC Done";
  if (fitting.isReceived) return "Received";
  if (fitting.isOrdered) return "Ordered";
  return "Created";
}

export const searchOrdersTool: EvaToolDefinition<typeof searchOrdersInputSchema> = {
  name: "search_orders",
  domain: "orders",
  description:
    "Searches optical and lab orders by branch, fulfillment status (including OVERDUE), date range, or customer name/phone.",
  inputSchema: searchOrdersInputSchema,
  async execute(input, trustedContext) {
    const scopedShopIds = await resolveScopedShopIds(trustedContext, input.shopIds);
    if (scopedShopIds.length === 0) {
      return {
        summaryText: "No shops are registered in this organization.",
        metrics: [],
        summaryTotals: { totalOrders: 0, overdueCount: 0 } as Record<string, string | number>,
        totalCount: 0,
        truncated: false,
      };
    }

    const conditions = [
      eq(orders.organizationId, trustedContext.organizationId),
      inArray(orders.shopId, scopedShopIds),
      isNull(orders.deletedAt),
      isNull(invoices.deletedAt),
      ne(invoices.status, "CANCELLED"),
    ];

    if (input.dateFrom) {
      conditions.push(gte(orders.createdAt, new Date(`${input.dateFrom}T00:00:00.000Z`)));
    }
    if (input.dateTo) {
      conditions.push(lte(orders.createdAt, new Date(`${input.dateTo}T23:59:59.999Z`)));
    }

    const [shopRows, rawOrders, fittingRows] = await Promise.all([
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
          orderId: orders.id,
          orderNumber: orders.orderNumber,
          shopId: orders.shopId,
          createdAt: orders.createdAt,
          invoiceId: invoices.id,
          invoiceNumber: invoices.invoiceNumber,
          fulfillmentStatus: invoices.fulfillmentStatus,
          estimatedDelivery: invoices.estimatedDelivery,
          total: invoices.total,
          balanceDue: invoices.balanceDue,
          customerName: customers.fullName,
          customerPhone: customers.phone,
        })
        .from(orders)
        .innerJoin(invoices, eq(orders.invoiceId, invoices.id))
        .innerJoin(customers, eq(orders.customerId, customers.id))
        .where(and(...conditions))
        .orderBy(desc(orders.createdAt)),
      db
        .select({
          orderId: lensFittings.orderId,
          invoiceId: lensFittings.invoiceId,
          jobCardNumber: lensFittings.jobCardNumber,
          isOrdered: lensFittings.isOrdered,
          isReceived: lensFittings.isReceived,
          isQcDone: lensFittings.isQcDone,
          isReady: lensFittings.isReady,
          isDelivered: lensFittings.isDelivered,
          isCancelled: lensFittings.isCancelled,
        })
        .from(lensFittings)
        .where(
          and(
            eq(lensFittings.organizationId, trustedContext.organizationId),
            inArray(lensFittings.shopId, scopedShopIds)
          )
        ),
    ]);

    const shopNameMap = new Map(shopRows.map((s) => [s.id, s.name]));
    const fittingByOrderId = new Map<string, (typeof fittingRows)[number]>();
    const fittingByInvoiceId = new Map<string, (typeof fittingRows)[number]>();
    for (const f of fittingRows) {
      if (f.orderId) fittingByOrderId.set(f.orderId, f);
      fittingByInvoiceId.set(f.invoiceId, f);
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    const searchLower = input.customerQuery?.trim().toLowerCase() || "";

    const filtered = rawOrders.filter((row) => {
      const isOverdue =
        row.fulfillmentStatus !== "DELIVERED" &&
        Boolean(row.estimatedDelivery) &&
        String(row.estimatedDelivery) < todayStr;

      if (input.status === "OVERDUE" && !isOverdue) return false;
      if (
        input.status &&
        input.status !== "OVERDUE" &&
        row.fulfillmentStatus !== input.status
      ) {
        return false;
      }

      if (searchLower) {
        const hay = `${row.orderNumber} ${row.invoiceNumber} ${row.customerName || ""} ${row.customerPhone || ""}`.toLowerCase();
        if (!hay.includes(searchLower)) return false;
      }
      return true;
    });

    let overdueCount = 0;
    let totalBalanceDue = 0;

    const mapped = filtered.map((row) => {
      const isOverdue =
        row.fulfillmentStatus !== "DELIVERED" &&
        Boolean(row.estimatedDelivery) &&
        String(row.estimatedDelivery) < todayStr;
      if (isOverdue) overdueCount += 1;
      const balance = Number(row.balanceDue || 0);
      totalBalanceDue += balance;

      const fitting =
        fittingByOrderId.get(row.orderId) || fittingByInvoiceId.get(row.invoiceId);

      return {
        orderNumber: row.orderNumber,
        branch: shopNameMap.get(row.shopId) || row.shopId,
        customer: maskPersonName(row.customerName),
        phone: maskPhoneNumber(row.customerPhone),
        status: isOverdue ? `${row.fulfillmentStatus} (OVERDUE)` : row.fulfillmentStatus,
        dueDate: row.estimatedDelivery || null,
        labJob: fitting ? `${fitting.jobCardNumber} (${deriveLabStage(fitting)})` : "None",
        balanceDue: Number(balance.toFixed(2)),
      };
    });

    const capped = capDetailRows(mapped);

    return {
      summaryText: `Found ${mapped.length} matching order(s): ${overdueCount} overdue delivery/deliveries, total pending dues ${formatInr(totalBalanceDue)}.`,
      metrics: [
        { label: "Matching Orders", value: mapped.length },
        { label: "Overdue Orders", value: overdueCount },
        { label: "Pending Dues", value: formatInr(totalBalanceDue) },
      ],
      table: {
        columns: [
          "orderNumber",
          "branch",
          "customer",
          "phone",
          "status",
          "dueDate",
          "labJob",
          "balanceDue",
        ],
        rows: capped.rows,
      },
      summaryTotals: {
        totalOrders: mapped.length,
        overdueCount,
        totalBalanceDue: Number(totalBalanceDue.toFixed(2)),
      },
      totalCount: capped.totalCount,
      truncated: capped.truncated,
    };
  },
};
