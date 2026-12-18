import { z } from "zod";
import { db } from "@/lib/drizzle";
import { customers, invoices, prescriptions, shops } from "@/db/schema";
import { eq, and, ne, isNull, inArray, or, ilike } from "drizzle-orm";
import { resolveScopedShopIds } from "@/eva/security/contextGuard";
import {
  capDetailRows,
  formatInr,
  maskPersonName,
  maskPhoneNumber,
  strictNoTenantFields,
  type EvaToolDefinition,
} from "@/eva/tools/types";

const getCustomerInsightsInputSchema = strictNoTenantFields({
  shopIds: z.array(z.string().uuid()).max(50).optional(),
  query: z.string().trim().max(100).optional(),
  minOrders: z.number().int().min(1).max(100).optional(),
});

export const getCustomerInsightsTool: EvaToolDefinition<
  typeof getCustomerInsightsInputSchema
> = {
  name: "get_customer_insights",
  domain: "customers",
  description:
    "Provides customer counts, repeat buyer metrics, store credit totals, and PII-masked customer lookup by name or phone.",
  inputSchema: getCustomerInsightsInputSchema,
  async execute(input, trustedContext) {
    const scopedShopIds = await resolveScopedShopIds(trustedContext, input.shopIds);
    if (scopedShopIds.length === 0) {
      return {
        summaryText: "No shops are registered in this organization.",
        metrics: [],
        summaryTotals: { totalCustomers: 0, repeatCustomers: 0 } as Record<string, string | number>,
        totalCount: 0,
        truncated: false,
      };
    }

    const customerConditions = [
      eq(customers.organizationId, trustedContext.organizationId),
      inArray(customers.shopId, scopedShopIds),
    ];

    if (input.query?.trim()) {
      const q = `%${input.query.trim()}%`;
      const cond = or(
        ilike(customers.fullName, q),
        ilike(customers.phone, q),
        ilike(customers.registrationId, q)
      );
      if (cond) customerConditions.push(cond);
    }

    const [shopRows, customerRows, invoiceRows, rxRows] = await Promise.all([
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
          id: customers.id,
          shopId: customers.shopId,
          registrationId: customers.registrationId,
          fullName: customers.fullName,
          phone: customers.phone,
          city: customers.city,
          storeCredit: customers.storeCredit,
        })
        .from(customers)
        .where(and(...customerConditions)),
      db
        .select({
          customerId: invoices.customerId,
          total: invoices.total,
        })
        .from(invoices)
        .where(
          and(
            eq(invoices.organizationId, trustedContext.organizationId),
            inArray(invoices.shopId, scopedShopIds),
            isNull(invoices.deletedAt),
            ne(invoices.status, "CANCELLED")
          )
        ),
      db
        .select({
          customerId: prescriptions.customerId,
          prescribedAt: prescriptions.prescribedAt,
        })
        .from(prescriptions)
        .where(
          and(
            eq(prescriptions.organizationId, trustedContext.organizationId),
            inArray(prescriptions.shopId, scopedShopIds)
          )
        ),
    ]);

    const shopNameMap = new Map(shopRows.map((s) => [s.id, s.name]));
    const orderStatsMap = new Map<string, { count: number; spend: number }>();
    for (const inv of invoiceRows) {
      const curr = orderStatsMap.get(inv.customerId) || { count: 0, spend: 0 };
      curr.count += 1;
      curr.spend += Number(inv.total || 0);
      orderStatsMap.set(inv.customerId, curr);
    }

    const rxCountMap = new Map<string, number>();
    for (const rx of rxRows) {
      rxCountMap.set(rx.customerId, (rxCountMap.get(rx.customerId) || 0) + 1);
    }

    let repeatCustomers = 0;
    let totalStoreCredit = 0;

    const enriched = customerRows
      .map((c) => {
        const stats = orderStatsMap.get(c.id) || { count: 0, spend: 0 };
        const credit = Number(c.storeCredit || 0);
        if (stats.count >= 2) repeatCustomers += 1;
        totalStoreCredit += credit;
        return {
          regId: c.registrationId || "-",
          customer: maskPersonName(c.fullName),
          phone: maskPhoneNumber(c.phone),
          branch: shopNameMap.get(c.shopId) || c.shopId,
          city: c.city || "-",
          orderCount: stats.count,
          totalSpend: Number(stats.spend.toFixed(2)),
          rxCount: rxCountMap.get(c.id) || 0,
        };
      })
      .filter((row) => (input.minOrders ? row.orderCount >= input.minOrders : true))
      .sort((a, b) => b.totalSpend - a.totalSpend);

    const capped = capDetailRows(enriched);

    return {
      summaryText: `Customer insights: ${enriched.length} matching customer(s), ${repeatCustomers} repeat buyer(s) (2+ invoices), and ${formatInr(totalStoreCredit)} in store credit.`,
      metrics: [
        { label: "Matching Customers", value: enriched.length },
        { label: "Repeat Buyers", value: repeatCustomers },
        { label: "Total Prescriptions", value: rxRows.length },
        { label: "Total Store Credit", value: formatInr(totalStoreCredit) },
      ],
      table: {
        columns: [
          "regId",
          "customer",
          "phone",
          "branch",
          "city",
          "orderCount",
          "totalSpend",
          "rxCount",
        ],
        rows: capped.rows,
      },
      summaryTotals: {
        totalCustomers: enriched.length,
        repeatCustomers,
        totalPrescriptions: rxRows.length,
        totalStoreCredit: Number(totalStoreCredit.toFixed(2)),
      },
      totalCount: capped.totalCount,
      truncated: capped.truncated,
    };
  },
};
