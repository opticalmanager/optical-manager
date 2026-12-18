import test, { before } from "node:test";
import assert from "node:assert/strict";
import { and, eq } from "drizzle-orm";
import { db } from "../../lib/drizzle";
import { profiles, shops } from "../../db/schema";
import {
  TenantAccessError,
  type TrustedContext,
} from "../security/contextGuard";
import { getSalesSummaryTool } from "../tools/getSalesSummary";
import { compareShopsPerformanceTool } from "../tools/compareShopsPerformance";
import { getInventoryOverviewTool } from "../tools/getInventoryOverview";
import { getCustomerInsightsTool } from "../tools/getCustomerInsights";
import { getGstHsnReportTool } from "../tools/reads/getGstHsnReport";
import { getProfitMarginReportTool } from "../tools/reads/getProfitMarginReport";
import { getDeadStockAndAgingReportTool } from "../tools/reads/getDeadStockAndAgingReport";
import { routeToolsForTurn } from "../orchestrator/domainRouter";

const DEMO_VISION_CARE_ORG_ID = "737709a3-6a37-48a0-84de-3dc1c043dc7a";
const FOREIGN_SHOP_ID = "99999999-9999-4999-8999-999999999999";

let ctx: TrustedContext;

before(async () => {
  const [owner] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(
      and(
        eq(profiles.role, "OWNER"),
        eq(profiles.organizationId, DEMO_VISION_CARE_ORG_ID)
      )
    )
    .limit(1);
  assert.ok(owner?.id, "Vision care optics OWNER profile required");

  const orgShops = await db
    .select({ id: shops.id })
    .from(shops)
    .where(eq(shops.organizationId, DEMO_VISION_CARE_ORG_ID));
  assert.ok(orgShops.length > 0, "Vision care optics shops required");

  ctx = {
    organizationId: DEMO_VISION_CARE_ORG_ID,
    ownerUserId: owner.id,
    timezone: "Asia/Kolkata",
    allowedShopIds: orgShops.map((s) => s.id),
  };
});

test("1. All refactored and new analytics tools enforce TenantAccessError on foreign shopId", async () => {
  const toolsToCheck = [
    () => getSalesSummaryTool.execute({ shopIds: [FOREIGN_SHOP_ID] }, ctx),
    () => compareShopsPerformanceTool.execute({ shopIds: [FOREIGN_SHOP_ID] }, ctx),
    () => getInventoryOverviewTool.execute({ shopIds: [FOREIGN_SHOP_ID] }, ctx),
    () => getCustomerInsightsTool.execute({ shopIds: [FOREIGN_SHOP_ID] }, ctx),
    () => getGstHsnReportTool.execute({ shopIds: [FOREIGN_SHOP_ID] }, ctx),
    () => getProfitMarginReportTool.execute({ shopIds: [FOREIGN_SHOP_ID] }, ctx),
    () => getDeadStockAndAgingReportTool.execute({ shopIds: [FOREIGN_SHOP_ID] }, ctx),
  ];

  for (const run of toolsToCheck) {
    await assert.rejects(run, (err: unknown) => err instanceof TenantAccessError);
  }
});

test("2. Empty dataset date range returns clean zero totals without NaN", async () => {
  const futureRange = { dateFrom: "2099-01-01", dateTo: "2099-01-31" };

  const [sales, gst, margin] = await Promise.all([
    getSalesSummaryTool.execute(futureRange, ctx),
    getGstHsnReportTool.execute({ ...futureRange, groupBy: "hsn" }, ctx),
    getProfitMarginReportTool.execute({ ...futureRange, groupBy: "category" }, ctx),
  ]);

  assert.equal(sales.summaryTotals?.totalRevenue, 0);
  assert.equal(gst.summaryTotals?.taxableValue, 0);
  assert.equal(gst.summaryTotals?.totalTax, 0);
  assert.equal(margin.summaryTotals?.revenue, 0);
  assert.equal(margin.summaryTotals?.marginPct, 0);
});

test("3. SQL-aggregated Phase 1 & Phase 3 analytics tools execute cleanly and cap detail rows at <= 25", async () => {
  const [sales, comp, inv, cust, gst, margin, dead] = await Promise.all([
    getSalesSummaryTool.execute({ groupBy: "shop" }, ctx),
    compareShopsPerformanceTool.execute({}, ctx),
    getInventoryOverviewTool.execute({}, ctx),
    getCustomerInsightsTool.execute({}, ctx),
    getGstHsnReportTool.execute({ groupBy: "tax_slab" }, ctx),
    getProfitMarginReportTool.execute({ groupBy: "brand", limit: 10 }, ctx),
    getDeadStockAndAgingReportTool.execute({ staleDays: 60, limit: 15 }, ctx),
  ]);

  for (const res of [sales, comp, inv, cust, gst, margin, dead]) {
    assert.ok(res.summaryText.length > 0);
    assert.ok((res.table?.rows.length ?? 0) <= 25);
  }
  assert.ok((margin.table?.rows.length ?? 0) <= 10);
  assert.ok((dead.table?.rows.length ?? 0) <= 15);
  assert.equal(typeof gst.summaryTotals?.returnsRefund, "number");
  assert.equal(typeof dead.summaryTotals?.lockedCapital, "number");
});

test("4. Domain router routes gst/hsn/margin/dead stock queries to new analytics tools", () => {
  const gstRouted = routeToolsForTurn({
    userMessage: "Give me GST HSN tax slab report and profit margin COGS",
  });
  assert.ok(gstRouted.tools.some((t) => t.name === "get_gst_hsn_report"));
  assert.ok(gstRouted.tools.some((t) => t.name === "get_profit_margin_report"));

  const deadRouted = routeToolsForTurn({
    userMessage: "Show dead stock aging and slow moving frames",
  });
  assert.ok(deadRouted.tools.some((t) => t.name === "get_dead_stock_and_aging_report"));
});
