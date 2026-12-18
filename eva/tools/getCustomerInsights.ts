import { z } from "zod";
import { db } from "@/lib/drizzle";
import { customers, invoices, prescriptions, shops } from "@/db/schema";
import { eq, and, ne, isNull, ilike, or, inArray, sql, desc } from "drizzle-orm";
import { resolveScopedShopIds } from "@/eva/security/contextGuard";
import {
  EVA_MAX_DETAIL_ROWS,
  capDetailRows,
  formatInr,
  maskPersonName,
  maskPhoneNumber,
  strictNoTenantFields,
  type EvaToolDefinition,
} from "@/eva/tools/types";

const getCustomerInsightsInputSchema = strictNoTenantFields({
  shopIds: z.array(z.string().uuid()).max(50).optional(),
  searchQuery: z.string().trim().max(120).optional(),
  minOrders: z.number().int().min(1).max(1000).optional(),
});

export const getCustomerInsightsTool: EvaToolDefinition<
  typeof getCustomerInsightsInputSchema
> = {
  name: "get_customer_insights",
  domain: "customers",
  description:
    "Returns customer totals, repeat buyer counts, store credit, and privacy-masked customer profiles with order/prescription counts.",
  inputSchema: getCustomerInsightsInputSchema,
  async execute(input, trustedContext) {
    const scopedShopIds = await resolveScopedShopIds(trustedContext, input.shopIds);
    if (scopedShopIds.length === 0) {
      return {
        summaryText: "No shops are registered in this organization.",
        metrics: [],
        summaryTotals: { totalCustomers: 0 } as Record<string, string | number>,
        totalCount: 0,
        truncated: false,
      };
    }

    const customerConditions = [
      eq(customers.organizationId, trustedContext.organizationId),
      inArray(customers.shopId, scopedShopIds),
    ];

    if (input.searchQuery?.trim()) {
      const q = `%${input.searchQuery.trim()}%`;
      const cond = or(
        ilike(customers.fullName, q),
        ilike(customers.phone, q),
        ilike(customers.registrationId, q)
      );
      if (cond) customerConditions.push(cond);
    }

    const customerWhere = and(...customerConditions);

    const invStatsSq = db
      .select({
        customerId: invoices.customerId,
        orderCount: sql<number>`COUNT(*)::int`.as("order_count"),
        totalSpend: sql<number>`COALESCE(SUM(${invoices.total}), 0)::float8`.as("total_spend"),
      })
      .from(invoices)
      .where(
        and(
          eq(invoices.organizationId, trustedContext.organizationId),
          inArray(invoices.shopId, scopedShopIds),
          isNull(invoices.deletedAt),
          ne(invoices.status, "CANCELLED")
        )
      )
      .groupBy(invoices.customerId)
      .as("inv_stats");

    const rxStatsSq = db
      .select({
        customerId: prescriptions.customerId,
        rxCount: sql<number>`COUNT(*)::int`.as("rx_count"),
      })
      .from(prescriptions)
      .where(
        and(
          eq(prescriptions.organizationId, trustedContext.organizationId),
          inArray(prescriptions.shopId, scopedShopIds)
        )
      )
      .groupBy(prescriptions.customerId)
      .as("rx_stats");

    const [shopRows, summaryAggRows, detailRowsRaw] = await Promise.all([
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
          totalCustomers: sql<number>`COUNT(*)::int`,
          totalStoreCredit: sql<number>`COALESCE(SUM(${customers.storeCredit}), 0)::float8`,
          repeatCustomers: sql<number>`COUNT(*) FILTER (WHERE COALESCE(${invStatsSq.orderCount}, 0) >= 2)::int`,
        })
        .from(customers)
        .leftJoin(invStatsSq, eq(customers.id, invStatsSq.customerId))
        .where(
          input.minOrders
            ? and(customerWhere, sql`COALESCE(${invStatsSq.orderCount}, 0) >= ${input.minOrders}`)
            : customerWhere
        ),
      db
        .select({
          registrationId: customers.registrationId,
          fullName: customers.fullName,
          phone: customers.phone,
          shopId: customers.shopId,
          city: customers.city,
          orderCount: sql<number>`COALESCE(${invStatsSq.orderCount}, 0)::int`,
          totalSpend: sql<number>`COALESCE(${invStatsSq.totalSpend}, 0)::float8`,
          rxCount: sql<number>`COALESCE(${rxStatsSq.rxCount}, 0)::int`,
        })
        .from(customers)
        .leftJoin(invStatsSq, eq(customers.id, invStatsSq.customerId))
        .leftJoin(rxStatsSq, eq(customers.id, rxStatsSq.customerId))
        .where(
          input.minOrders
            ? and(customerWhere, sql`COALESCE(${invStatsSq.orderCount}, 0) >= ${input.minOrders}`)
            : customerWhere
        )
        .orderBy(desc(sql`COALESCE(${invStatsSq.totalSpend}, 0)`))
        .limit(EVA_MAX_DETAIL_ROWS + 1),
    ]);

    const shopNameMap = new Map(shopRows.map((s) => [s.id, s.name]));
    const summaryAgg = summaryAggRows[0] ?? {
      totalCustomers: 0,
      totalStoreCredit: 0,
      repeatCustomers: 0,
    };

    const totalCustomers = Number(summaryAgg.totalCustomers || 0);
    const repeatCustomers = Number(summaryAgg.repeatCustomers || 0);
    const totalStoreCredit = Number(summaryAgg.totalStoreCredit || 0);

    const enriched = detailRowsRaw.map((c) => ({
      regId: c.registrationId || "-",
      customer: maskPersonName(c.fullName),
      phone: maskPhoneNumber(c.phone),
      branch: shopNameMap.get(c.shopId) || c.shopId,
      city: c.city || "-",
      orderCount: Number(c.orderCount || 0),
      totalSpend: Number(Number(c.totalSpend || 0).toFixed(2)),
      rxCount: Number(c.rxCount || 0),
    }));

    const capped = capDetailRows(enriched);

    return {
      summaryText: `Found ${totalCustomers} customer(s) (${repeatCustomers} repeat buyer(s) with 2+ orders). Total store credit: ${formatInr(totalStoreCredit)}.`,
      metrics: [
        { label: "Customers", value: totalCustomers },
        { label: "Repeat Buyers", value: repeatCustomers },
        { label: "Store Credit", value: formatInr(totalStoreCredit) },
      ],
      table: {
        columns: ["regId", "customer", "phone", "branch", "city", "orderCount", "totalSpend", "rxCount"],
        rows: capped.rows,
      },
      summaryTotals: {
        totalCustomers,
        repeatCustomers,
        totalStoreCredit: Number(totalStoreCredit.toFixed(2)),
      },
      totalCount: totalCustomers,
      truncated: totalCustomers > EVA_MAX_DETAIL_ROWS || capped.truncated,
    };
  },
};
