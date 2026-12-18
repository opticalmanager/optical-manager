import { db } from "@/lib/drizzle";
import {
  evaBriefingPreferences,
  evaInsights,
  inventory,
  invoices,
  lensFittings,
  receipts,
  shops,
  stockMovements,
  type EvaInsight,
  type EvaInsightSeverity,
  type EvaInsightType,
} from "@/db/schema";
import { and, eq, gte, inArray, isNull, lt, lte, ne, sql } from "drizzle-orm";
import { formatInr } from "@/eva/tools/types";

export interface UpsertInsightDraft {
  shopId: string | null;
  insightType: EvaInsightType;
  severity: EvaInsightSeverity;
  title: string;
  summary: string;
  metricsPayload: Record<string, unknown>;
  suggestedEvaPrompt: string;
  dedupKey: string;
}

export interface AnomalyScanResult {
  organizationId: string;
  dateIso: string;
  insightsUpserted: number;
  insights: EvaInsight[];
  briefingInsight: EvaInsight | null;
}

export async function runOrganizationAnomalyScan(params: {
  organizationId: string;
  dateIso?: string;
  dueAlertThreshold?: number;
}): Promise<AnomalyScanResult> {
  const now = new Date();
  const dateIso = params.dateIso || now.toISOString().slice(0, 10);

  const [prefsRow] = await db
    .select()
    .from(evaBriefingPreferences)
    .where(eq(evaBriefingPreferences.organizationId, params.organizationId))
    .limit(1);

  const dueThreshold =
    params.dueAlertThreshold ?? prefsRow?.dueAlertThreshold ?? 5000;

  const shopRows = await db
    .select({ id: shops.id, name: shops.name, isActive: shops.isActive })
    .from(shops)
    .where(
      and(
        eq(shops.organizationId, params.organizationId),
        eq(shops.isActive, true)
      )
    );

  if (shopRows.length === 0) {
    return {
      organizationId: params.organizationId,
      dateIso,
      insightsUpserted: 0,
      insights: [],
      briefingInsight: null,
    };
  }

  const shopIds = shopRows.map((s) => s.id);
  const shopNameMap = new Map(shopRows.map((s) => [s.id, s.name]));

  const thirtyDaysAgoIso = new Date(
    now.getTime() - 30 * 24 * 60 * 60 * 1000
  ).toISOString();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const fourteenDaysAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);

  const yesterdayStart = new Date(`${dateIso}T00:00:00.000Z`);
  yesterdayStart.setUTCDate(yesterdayStart.getUTCDate() - 1);
  const yesterdayEnd = new Date(yesterdayStart.getTime() + 24 * 60 * 60 * 1000 - 1);

  const [
    overdueInvoicesByShop,
    overdueFittingsByShop,
    criticalLowStockByShop,
    duesByShop,
    recentRevByShop,
    priorRevByShop,
    yesterdayRevByShop,
    yesterdayRecRows,
  ] = await Promise.all([
    // a1. Overdue orders/invoices
    db
      .select({
        shopId: invoices.shopId,
        count: sql<number>`COUNT(*)::int`,
      })
      .from(invoices)
      .where(
        and(
          eq(invoices.organizationId, params.organizationId),
          inArray(invoices.shopId, shopIds),
          isNull(invoices.deletedAt),
          ne(invoices.status, "CANCELLED"),
          ne(invoices.fulfillmentStatus, "DELIVERED"),
          lt(invoices.estimatedDelivery, dateIso)
        )
      )
      .groupBy(invoices.shopId),
    // a2. Overdue lab fittings
    db
      .select({
        shopId: lensFittings.shopId,
        count: sql<number>`COUNT(*)::int`,
      })
      .from(lensFittings)
      .where(
        and(
          eq(lensFittings.organizationId, params.organizationId),
          inArray(lensFittings.shopId, shopIds),
          eq(lensFittings.isDelivered, false),
          eq(lensFittings.isCancelled, false),
          sql`${lensFittings.dueDate} IS NOT NULL AND ${lensFittings.dueDate} <> '' AND ${lensFittings.dueDate} < ${dateIso}`
        )
      )
      .groupBy(lensFittings.shopId),
    // b. Critical low-stock / out-of-stock SKUs with recent 30d sales
    db
      .select({
        shopId: inventory.shopId,
        criticalCount: sql<number>`COUNT(*)::int`,
        zeroCount: sql<number>`COUNT(*) FILTER (WHERE ${inventory.quantity} <= 0)::int`,
      })
      .from(inventory)
      .where(
        and(
          eq(inventory.organizationId, params.organizationId),
          inArray(inventory.shopId, shopIds),
          eq(inventory.isActive, true),
          lte(inventory.quantity, inventory.minQuantity),
          sql`EXISTS (
            SELECT 1 FROM ${stockMovements} sm
            WHERE sm.inventory_id = ${inventory.id}
              AND sm.movement_type = 'SOLD'
              AND sm.created_at >= ${thirtyDaysAgoIso}::timestamptz
          )`
        )
      )
      .groupBy(inventory.shopId),
    // c. Pending dues per shop
    db
      .select({
        shopId: invoices.shopId,
        totalDue: sql<number>`COALESCE(SUM(${invoices.balanceDue}), 0)::float8`,
        dueInvoices: sql<number>`COUNT(*)::int`,
      })
      .from(invoices)
      .where(
        and(
          eq(invoices.organizationId, params.organizationId),
          inArray(invoices.shopId, shopIds),
          isNull(invoices.deletedAt),
          ne(invoices.status, "CANCELLED"),
          sql`${invoices.balanceDue} > 0`
        )
      )
      .groupBy(invoices.shopId),
    // d1. Revenue last 7 days
    db
      .select({
        shopId: invoices.shopId,
        revenue: sql<number>`COALESCE(SUM(${invoices.total}), 0)::float8`,
      })
      .from(invoices)
      .where(
        and(
          eq(invoices.organizationId, params.organizationId),
          inArray(invoices.shopId, shopIds),
          isNull(invoices.deletedAt),
          ne(invoices.status, "CANCELLED"),
          gte(invoices.createdAt, sevenDaysAgo)
        )
      )
      .groupBy(invoices.shopId),
    // d2. Revenue prior 7 days
    db
      .select({
        shopId: invoices.shopId,
        revenue: sql<number>`COALESCE(SUM(${invoices.total}), 0)::float8`,
      })
      .from(invoices)
      .where(
        and(
          eq(invoices.organizationId, params.organizationId),
          inArray(invoices.shopId, shopIds),
          isNull(invoices.deletedAt),
          ne(invoices.status, "CANCELLED"),
          gte(invoices.createdAt, fourteenDaysAgo),
          lt(invoices.createdAt, sevenDaysAgo)
        )
      )
      .groupBy(invoices.shopId),
    // e1. Yesterday sales by shop
    db
      .select({
        shopId: invoices.shopId,
        revenue: sql<number>`COALESCE(SUM(${invoices.total}), 0)::float8`,
        invoices: sql<number>`COUNT(*)::int`,
        pendingDue: sql<number>`COALESCE(SUM(${invoices.balanceDue}), 0)::float8`,
      })
      .from(invoices)
      .where(
        and(
          eq(invoices.organizationId, params.organizationId),
          inArray(invoices.shopId, shopIds),
          isNull(invoices.deletedAt),
          ne(invoices.status, "CANCELLED"),
          gte(invoices.createdAt, yesterdayStart),
          lte(invoices.createdAt, yesterdayEnd)
        )
      )
      .groupBy(invoices.shopId),
    // e2. Yesterday receipts collected
    db
      .select({
        collected: sql<number>`COALESCE(SUM(${receipts.amountPaid}), 0)::float8`,
      })
      .from(receipts)
      .where(
        and(
          eq(receipts.organizationId, params.organizationId),
          inArray(receipts.shopId, shopIds),
          gte(receipts.createdAt, yesterdayStart),
          lte(receipts.createdAt, yesterdayEnd)
        )
      ),
  ]);

  const drafts: UpsertInsightDraft[] = [];

  // Overdue lab/orders
  const overdueMap = new Map<string, number>();
  for (const r of overdueInvoicesByShop) {
    overdueMap.set(r.shopId, (overdueMap.get(r.shopId) || 0) + Number(r.count || 0));
  }
  for (const r of overdueFittingsByShop) {
    overdueMap.set(r.shopId, (overdueMap.get(r.shopId) || 0) + Number(r.count || 0));
  }
  let totalOverdueCount = 0;
  for (const [shopId, count] of overdueMap.entries()) {
    if (count <= 0) continue;
    totalOverdueCount += count;
    const sName = shopNameMap.get(shopId) || shopId;
    drafts.push({
      shopId,
      insightType: "overdue_lab_orders",
      severity: count >= 5 ? "critical" : "warning",
      title: `${count} Overdue Order(s) / Lab Jobs at ${sName}`,
      summary: `${sName} has ${count} undelivered order(s) or lab fitting job(s) past their promised delivery date.`,
      metricsPayload: { shopId, shopName: sName, overdueCount: count },
      suggestedEvaPrompt: `Show all overdue orders and lab jobs for ${sName} and highlight who needs follow-up.`,
      dedupKey: `overdue_lab_orders:${shopId}:${dateIso}`,
    });
  }

  // Critical low-stock
  let totalCriticalLowStock = 0;
  for (const r of criticalLowStockByShop) {
    const cnt = Number(r.criticalCount || 0);
    if (cnt <= 0) continue;
    totalCriticalLowStock += cnt;
    const sName = shopNameMap.get(r.shopId) || r.shopId;
    drafts.push({
      shopId: r.shopId,
      insightType: "low_stock_critical",
      severity: Number(r.zeroCount || 0) > 0 ? "critical" : "warning",
      title: `${cnt} Fast-Moving SKU(s) Low/Out of Stock at ${sName}`,
      summary: `${sName} has ${cnt} recently sold SKU(s) at or below reorder level (${r.zeroCount} out of stock).`,
      metricsPayload: {
        shopId: r.shopId,
        shopName: sName,
        criticalCount: cnt,
        outOfStockCount: Number(r.zeroCount || 0),
      },
      suggestedEvaPrompt: `List low-stock and out-of-stock SKUs at ${sName} that sold in the last 30 days.`,
      dedupKey: `low_stock_critical:${r.shopId}:${dateIso}`,
    });
  }

  // Pending dues spike
  for (const r of duesByShop) {
    const totalDue = Number(r.totalDue || 0);
    if (totalDue < dueThreshold) continue;
    const sName = shopNameMap.get(r.shopId) || r.shopId;
    drafts.push({
      shopId: r.shopId,
      insightType: "high_pending_dues",
      severity: totalDue >= dueThreshold * 3 ? "critical" : "warning",
      title: `Pending Dues Alert: ${formatInr(totalDue)} at ${sName}`,
      summary: `${sName} has ${formatInr(totalDue)} pending across ${r.dueInvoices} invoice(s) (above threshold ${formatInr(dueThreshold)}).`,
      metricsPayload: {
        shopId: r.shopId,
        shopName: sName,
        totalDue: Number(totalDue.toFixed(2)),
        dueInvoices: Number(r.dueInvoices || 0),
      },
      suggestedEvaPrompt: `Summarize pending dues and top unpaid invoices for ${sName}.`,
      dedupKey: `high_pending_dues:${r.shopId}:${dateIso}`,
    });
  }

  // Revenue drop anomaly
  const recentMap = new Map(recentRevByShop.map((r) => [r.shopId, Number(r.revenue || 0)]));
  const priorMap = new Map(priorRevByShop.map((r) => [r.shopId, Number(r.revenue || 0)]));
  for (const s of shopRows) {
    const prior = priorMap.get(s.id) || 0;
    const recent = recentMap.get(s.id) || 0;
    if (prior > 0 && recent < prior * 0.75) {
      const dropPct = ((prior - recent) / prior) * 100;
      drafts.push({
        shopId: s.id,
        insightType: "revenue_anomaly",
        severity: dropPct >= 50 ? "critical" : "warning",
        title: `Revenue Drop (${dropPct.toFixed(0)}%) at ${s.name}`,
        summary: `${s.name} generated ${formatInr(recent)} over the last 7 days vs ${formatInr(prior)} in the prior 7 days (-${dropPct.toFixed(1)}%).`,
        metricsPayload: {
          shopId: s.id,
          shopName: s.name,
          recent7d: Number(recent.toFixed(2)),
          prior7d: Number(prior.toFixed(2)),
          dropPct: Number(dropPct.toFixed(1)),
        },
        suggestedEvaPrompt: `Compare ${s.name} sales over the last 7 days against the prior 7 days and break down by day.`,
        dedupKey: `revenue_anomaly:${s.id}:${dateIso}`,
      });
    }
  }

  // Daily Owner Briefing Snapshot
  const yTotalSales = yesterdayRevByShop.reduce(
    (sum, r) => sum + Number(r.revenue || 0),
    0
  );
  const yTotalInvoices = yesterdayRevByShop.reduce(
    (sum, r) => sum + Number(r.invoices || 0),
    0
  );
  const yTotalDues = yesterdayRevByShop.reduce(
    (sum, r) => sum + Number(r.pendingDue || 0),
    0
  );
  const yCollected = Number(yesterdayRecRows[0]?.collected || 0);
  const topBranchRow = [...yesterdayRevByShop].sort(
    (a, b) => Number(b.revenue || 0) - Number(a.revenue || 0)
  )[0];
  const topBranchName = topBranchRow
    ? shopNameMap.get(topBranchRow.shopId) || topBranchRow.shopId
    : "None";

  drafts.push({
    shopId: null,
    insightType: "daily_briefing",
    severity:
      totalOverdueCount > 0 || totalCriticalLowStock > 0 ? "warning" : "info",
    title: `Daily Executive Briefing (${dateIso})`,
    summary: `Yesterday's sales: ${formatInr(yTotalSales)} across ${yTotalInvoices} invoice(s). Collected: ${formatInr(yCollected)} | New Dues: ${formatInr(yTotalDues)}. Top branch: ${topBranchName}. Alerts: ${totalOverdueCount} overdue order(s)/lab jobs, ${totalCriticalLowStock} critical low-stock SKU(s).`,
    metricsPayload: {
      dateIso,
      yesterdaySales: Number(yTotalSales.toFixed(2)),
      yesterdayInvoices: yTotalInvoices,
      yesterdayCollected: Number(yCollected.toFixed(2)),
      yesterdayDues: Number(yTotalDues.toFixed(2)),
      topBranch: topBranchName,
      overdueLabOrders: totalOverdueCount,
      criticalLowStock: totalCriticalLowStock,
    },
    suggestedEvaPrompt: `Compare branch performance for yesterday and show any overdue lab orders or critical low-stock items.`,
    dedupKey: `daily_briefing:org:${dateIso}`,
  });

  const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const upserted: EvaInsight[] = [];

  for (const draft of drafts) {
    const [row] = await db
      .insert(evaInsights)
      .values({
        organizationId: params.organizationId,
        shopId: draft.shopId,
        insightType: draft.insightType,
        severity: draft.severity,
        title: draft.title,
        summary: draft.summary,
        metricsPayload: draft.metricsPayload,
        suggestedEvaPrompt: draft.suggestedEvaPrompt,
        dedupKey: draft.dedupKey,
        status: "active",
        expiresAt,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [evaInsights.organizationId, evaInsights.dedupKey],
        set: {
          severity: draft.severity,
          title: draft.title,
          summary: draft.summary,
          metricsPayload: draft.metricsPayload,
          suggestedEvaPrompt: draft.suggestedEvaPrompt,
          expiresAt,
          updatedAt: now,
        },
      })
      .returning();

    if (row) upserted.push(row);
  }

  const briefingInsight =
    upserted.find((i) => i.insightType === "daily_briefing") ?? null;

  return {
    organizationId: params.organizationId,
    dateIso,
    insightsUpserted: upserted.length,
    insights: upserted,
    briefingInsight,
  };
}
