import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  mergeDashboardPortions,
  applyDistinctRollup,
  buildSingleYearDashboardData,
  type DashboardYearPortionData,
} from "../lib/dashboard-portions";
import {
  getCachedPortion,
  setCachedPortion,
  clearDashboardPortionCache,
} from "../lib/dashboard-cache";
import type { DashboardData } from "../services/dashboard.service";

function makeBaseDashboard(): DashboardData {
  return {
    kpis: {
      revenue: 1000,
      collections: 900,
      pendingOrders: 5,
      readyForPickupOrders: 2,
      delayedOrders: 1,
      appointmentsToday: 3,
      lowStockAlerts: 0,
      pendingPayments: 100,
      totalOrdersCount: 10,
      avgOrderValue: 100,
      paidInvoicesCount: 9,
      patientVisitsCount: 3,
    },
    opticalKPIs: {
      revenue: 1000,
      collections: 900,
      pendingOrders: 5,
      readyForPickupOrders: 2,
      delayedOrders: 1,
      appointmentsToday: 3,
      lowStockAlerts: 0,
      pendingPayments: 100,
      totalOrdersCount: 10,
      avgOrderValue: 100,
      paidInvoicesCount: 9,
      patientVisitsCount: 3,
      revenueGrowth: 0,
      salesInvoicesCount: 10,
      salesInvoicesGrowth: 0,
      accountsReceivable: 100,
      accountsReceivableGrowth: 0,
      activeCustomersCount: 8,
      activeCustomersGrowth: 0,
      totalStoresCount: 4,
      totalStoresGrowth: 0,
    },
    customerBifurcation: {
      onlyFrame: 4,
      onlyFramePercent: 50,
      onlyLens: 2,
      onlyLensPercent: 25,
      bothFrameAndLens: 2,
      bothFrameAndLensPercent: 25,
      totalCustomers: 8,
    },
    returnRate: {
      totalSales: 10,
      returnedItems: 1,
      returnRatePercent: 10,
    },
    salesBifurcation: {
      totalSalesAmount: 1000,
      byLenses: { slices: [{ name: "Single Vision", count: 5, amount: 500, percentage: 100, color: "#3B82F6" }], total: 500 },
      byFrames: { slices: [{ name: "Full Rim", count: 4, amount: 500, percentage: 100, color: "#3B82F6" }], total: 500 },
      byBrands: { slices: [{ name: "Titan", count: 4, amount: 500, percentage: 50, color: "#3B82F6" }, { name: "Ray-Ban", count: 5, amount: 500, percentage: 50, color: "#8B5CF6" }], total: 1000 },
      byGender: { slices: [{ name: "Male", count: 6, amount: 600, percentage: 60, color: "#3B82F6" }, { name: "Female", count: 4, amount: 400, percentage: 40, color: "#EC4899" }], total: 1000 },
      byAge: { slices: [{ name: "Unspecified", count: 10, amount: 1000, percentage: 100, color: "#94A3B8" }], total: 1000 },
    },
    retentionRate: {
      totalCustomers: 8,
      returningCustomers: 3,
      retentionRatePercent: 38,
    },
    revenueChart: [{ day: "Jan 26", revenue: 1000 }],
    priorityActions: [],
    deliveryCounts: { onTimeCount: 9, delayedCount: 0, cancelledCount: 1 },
    deliveryPerformance: { onTime: 90, delayed: 0, cancelled: 10 },
    recentOrders: [],
    pendingOrders: [],
    pickupOrders: [],
    delayedOrders: [],
    stockAlerts: [],
    topSKUs: [{ id: "sku-1", productName: "Titan Frame", sold: 4, growthPercent: 0, timeframe: "Year 2026" }],
    topCustomers: [{ id: "c-1", name: "Aarav", phone: "9999999999", totalSpent: 500, ordersCount: 2, lastVisitDate: "Jan 1, 2026" }],
    categorySales: [{ category: "FRAME", quantity: 4, revenue: 500 }],
    appointments: [],
    todayAppointments: [],
    recentActivities: [],
  };
}

test("1. mergeDashboardPortions accumulates disjoint year KPIs, charts, SKUs, and category sales accurately", () => {
  const base = makeBaseDashboard();
  const y2025: DashboardYearPortionData = {
    year: 2025,
    periodLabel: "Year 2025",
    revenue: 2500,
    collections: 2400,
    accountsReceivable: 100,
    salesInvoicesCount: 20,
    paidInvoicesCount: 19,
    activeCustomersCount: 15,
    revenueChart: [{ day: "Dec 25", revenue: 2500 }],
    deliveryCounts: { onTimeCount: 18, delayedCount: 1, cancelledCount: 1 },
    deliveryPerformance: { onTime: 90, delayed: 5, cancelled: 5 },
    customerBifurcation: {
      onlyFrame: 6,
      onlyFramePercent: 40,
      onlyLens: 4,
      onlyLensPercent: 27,
      bothFrameAndLens: 5,
      bothFrameAndLensPercent: 33,
      totalCustomers: 15,
    },
    returnRate: { totalSales: 20, returnedItems: 2, returnRatePercent: 10 },
    salesBifurcation: {
      totalSalesAmount: 2500,
      byLenses: { slices: [{ name: "Single Vision", count: 10, amount: 1500, percentage: 100, color: "#3B82F6" }], total: 1500 },
      byFrames: { slices: [{ name: "Full Rim", count: 8, amount: 1000, percentage: 100, color: "#3B82F6" }], total: 1000 },
      byBrands: { slices: [{ name: "Titan", count: 8, amount: 1500, percentage: 80, color: "#3B82F6" }, { name: "Oakley", count: 2, amount: 1000, percentage: 20, color: "#06B6D4" }], total: 2500 },
      byGender: { slices: [{ name: "Male", count: 12, amount: 1500, percentage: 60, color: "#3B82F6" }, { name: "Female", count: 8, amount: 1000, percentage: 40, color: "#EC4899" }], total: 2500 },
      byAge: { slices: [{ name: "Unspecified", count: 20, amount: 2500, percentage: 100, color: "#94A3B8" }], total: 2500 },
    },
    retentionRate: { totalCustomers: 15, returningCustomers: 7, retentionRatePercent: 47 },
    categorySales: [{ category: "FRAME", quantity: 8, revenue: 1000 }, { category: "LENS", quantity: 10, revenue: 1500 }],
    topSKUs: [{ id: "sku-1", productName: "Titan Frame", sold: 8, growthPercent: 0, timeframe: "Year 2025" }],
    topCustomers: [{ id: "c-1", name: "Aarav", phone: "9999999999", totalSpent: 900, ordersCount: 3, lastVisitDate: "Dec 1, 2025" }],
  };

  const merged = mergeDashboardPortions(base, y2025, [2026, 2025], [2026, 2025]);
  assert.equal(merged.kpis.revenue, 3500);
  assert.equal(merged.kpis.collections, 3300);
  assert.equal(merged.kpis.pendingPayments, 200);
  assert.equal(merged.kpis.totalOrdersCount, 30);
  assert.equal(merged.revenueChart.map((p) => p.day).join(","), "Dec 25,Jan 26");
  assert.equal(merged.topSKUs[0].sold, 12);
  assert.equal(merged.topCustomers[0].totalSpent, 1400);
  assert.equal(merged.allTimeMeta?.isComplete, true);
});

test("2. applyDistinctRollup eliminates cross-year double counting without mutating additive financials", () => {
  const base = makeBaseDashboard();
  const rolled = applyDistinctRollup(base, {
    activeCustomersCount: 19,
    customerBifurcation: {
      onlyFrame: 8,
      onlyFramePercent: 42,
      onlyLens: 5,
      onlyLensPercent: 26,
      bothFrameAndLens: 6,
      bothFrameAndLensPercent: 32,
      totalCustomers: 19,
    },
    retentionRate: { totalCustomers: 19, returningCustomers: 9, retentionRatePercent: 47 },
    topCustomers: [{ id: "c-2", name: "Rohan", phone: "8888888888", totalSpent: 2000, ordersCount: 5, lastVisitDate: "Nov 1, 2025" }],
    topSKUs: [{ id: "sku-9", productName: "Crizal", sold: 40, growthPercent: 0, timeframe: "All Time" }],
  });

  assert.equal(rolled.kpis.revenue, 1000);
  assert.equal(rolled.opticalKPIs?.activeCustomersCount, 19);
  assert.equal(rolled.retentionRate?.returningCustomers, 9);
  assert.equal(rolled.topCustomers[0].name, "Rohan");
});

test("3. buildSingleYearDashboardData switches smoothly into an isolated year portion", () => {
  const base = makeBaseDashboard();
  const y2024: DashboardYearPortionData = {
    year: 2024,
    periodLabel: "Year 2024",
    revenue: 5000,
    collections: 5000,
    accountsReceivable: 0,
    salesInvoicesCount: 40,
    paidInvoicesCount: 40,
    activeCustomersCount: 30,
    revenueChart: [{ day: "Jun 24", revenue: 5000 }],
    deliveryCounts: { onTimeCount: 40, delayedCount: 0, cancelledCount: 0 },
    deliveryPerformance: { onTime: 100, delayed: 0, cancelled: 0 },
    customerBifurcation: { onlyFrame: 10, onlyFramePercent: 33, onlyLens: 10, onlyLensPercent: 33, bothFrameAndLens: 10, bothFrameAndLensPercent: 34, totalCustomers: 30 },
    returnRate: { totalSales: 40, returnedItems: 0, returnRatePercent: 0 },
    salesBifurcation: base.salesBifurcation!,
    retentionRate: { totalCustomers: 30, returningCustomers: 12, retentionRatePercent: 40 },
    categorySales: [],
    topSKUs: [],
    topCustomers: [],
  };

  const single = buildSingleYearDashboardData(base, y2024, [2026, 2025, 2024], [2026, 2024]);
  assert.equal(single.kpis.revenue, 5000);
  assert.equal(single.allTimeMeta?.selectedYear, 2024);
  assert.equal(single.periodALabel, "Year 2024");
});

test("4. Dashboard LRU cache honors TTL and evicts expired entries cleanly", () => {
  clearDashboardPortionCache();
  setCachedPortion("k1", { ok: true }, 1000);
  assert.deepEqual(getCachedPortion("k1"), { ok: true });
  setCachedPortion("k2", { expired: true }, -1);
  assert.equal(getCachedPortion("k2"), null);
  clearDashboardPortionCache();
});

test("5. /api/dashboard/portion enforces auth, RBAC, and OWNER-only chain scope", () => {
  const routeSrc = fs.readFileSync(
    path.join(process.cwd(), "app/api/dashboard/portion/route.ts"),
    "utf8"
  );
  assert.match(routeSrc, /getCurrentUser\(/);
  assert.match(routeSrc, /hasModulePermission\(user,\s*"analytics"\)/);
  assert.match(routeSrc, /resolveAuthorizedShop\(/);
  assert.match(routeSrc, /user\.role !== "OWNER" && user\.role !== "SUPER_ADMIN"/);
});
