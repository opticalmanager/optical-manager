import type {
  DashboardData,
  RevenueChartData,
  SalesBifurcationSlice,
  SalesBifurcationData,
  CustomerBifurcation,
  ReturnRateData,
  RetentionRateData,
  CategorySalesItem,
  TopSKU,
  TopCustomer,
  DeliveryPerformance,
} from "@/services/dashboard.service";

export interface AllTimePortionMeta {
  isPortioned: boolean;
  availableYears: number[];
  loadedYears: number[];
  isComplete: boolean;
  selectedYear?: number | "all";
}

export interface DeliveryRawCounts {
  onTimeCount: number;
  delayedCount: number;
  cancelledCount: number;
}

export interface DashboardYearPortionData {
  year: number;
  periodLabel: string;
  revenue: number;
  collections: number;
  accountsReceivable: number;
  salesInvoicesCount: number;
  paidInvoicesCount: number;
  activeCustomersCount: number;
  revenueChart: RevenueChartData[];
  deliveryCounts: DeliveryRawCounts;
  deliveryPerformance: DeliveryPerformance;
  customerBifurcation: CustomerBifurcation;
  returnRate: ReturnRateData;
  salesBifurcation: SalesBifurcationData;
  retentionRate: RetentionRateData;
  categorySales: CategorySalesItem[];
  topSKUs: TopSKU[];
  topCustomers: TopCustomer[];
}

export interface DashboardDistinctRollup {
  activeCustomersCount: number;
  customerBifurcation: CustomerBifurcation;
  retentionRate: RetentionRateData;
  topCustomers: TopCustomer[];
  topSKUs: TopSKU[];
}

const SLICE_PALETTE = [
  "#3B82F6",
  "#8B5CF6",
  "#06B6D4",
  "#10B981",
  "#F59E0B",
  "#EC4899",
  "#64748B",
];

const MONTH_ORDER: Record<string, number> = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11,
};

function parseMonthBucketSortKey(label: string): number {
  const parts = label.trim().split(" ");
  if (parts.length !== 2) return Number.MAX_SAFE_INTEGER;
  const m = MONTH_ORDER[parts[0]] ?? 0;
  const yy = parseInt(parts[1], 10);
  const fullYear = Number.isNaN(yy) ? 9999 : yy >= 70 ? 1900 + yy : 2000 + yy;
  return fullYear * 12 + m;
}

function mergeBifurcationGroup(
  a: { slices: SalesBifurcationSlice[]; total: number } | undefined,
  b: { slices: SalesBifurcationSlice[]; total: number } | undefined,
  sortAndCapTopBrands = false
): { slices: SalesBifurcationSlice[]; total: number } {
  const map = new Map<string, { count: number; amount: number; color?: string }>();

  for (const group of [a, b]) {
    if (!group?.slices) continue;
    for (const s of group.slices) {
      const existing = map.get(s.name) || { count: 0, amount: 0, color: s.color };
      existing.count += Number(s.count || 0);
      existing.amount += Number(s.amount || 0);
      if (!existing.color && s.color) existing.color = s.color;
      map.set(s.name, existing);
    }
  }

  let entries = Array.from(map.entries());
  if (sortAndCapTopBrands && entries.length > 7) {
    entries.sort((x, y) => y[1].amount - x[1].amount);
    const top6 = entries.slice(0, 6);
    const rest = entries.slice(6);
    const otherAgg = rest.reduce(
      (acc, [, val]) => ({
        count: acc.count + val.count,
        amount: acc.amount + val.amount,
      }),
      { count: 0, amount: 0 }
    );
    const existingOtherIdx = top6.findIndex(([name]) => name === "Other");
    if (existingOtherIdx >= 0) {
      top6[existingOtherIdx][1].count += otherAgg.count;
      top6[existingOtherIdx][1].amount += otherAgg.amount;
      entries = top6;
    } else {
      entries = [...top6, ["Other", { ...otherAgg, color: "#64748B" }]];
    }
  }

  const totalCount = entries.reduce((acc, [, v]) => acc + v.count, 0);
  const totalAmount = entries.reduce((acc, [, v]) => acc + v.amount, 0);

  const slices: SalesBifurcationSlice[] = entries.map(([name, val], idx) => ({
    name,
    count: val.count,
    amount: val.amount,
    percentage: totalCount > 0 ? Math.round((val.count / totalCount) * 100) : 0,
    color: val.color || SLICE_PALETTE[idx % SLICE_PALETTE.length],
  }));

  return { slices, total: totalAmount || totalCount };
}

function mergeRevenueCharts(
  a: RevenueChartData[] = [],
  b: RevenueChartData[] = []
): RevenueChartData[] {
  const map = new Map<string, number>();
  for (const pt of [...a, ...b]) {
    map.set(pt.day, (map.get(pt.day) || 0) + Number(pt.revenue || 0));
  }
  return Array.from(map.entries())
    .map(([day, revenue]) => ({ day, revenue }))
    .sort((x, y) => parseMonthBucketSortKey(x.day) - parseMonthBucketSortKey(y.day));
}

function computeDeliveryFromCounts(counts: DeliveryRawCounts): DeliveryPerformance {
  const total = counts.onTimeCount + counts.delayedCount + counts.cancelledCount;
  if (total <= 0) {
    return { onTime: 100, delayed: 0, cancelled: 0 };
  }
  const onTime = Math.round((counts.onTimeCount / total) * 100);
  const delayed = Math.round((counts.delayedCount / total) * 100);
  const cancelled = Math.round((counts.cancelledCount / total) * 100);
  const adjustedOnTime = onTime + (100 - (onTime + delayed + cancelled));
  return { onTime: adjustedOnTime, delayed, cancelled };
}

/**
 * Pure, mathematically additive merger combining an accumulated DashboardData
 * snapshot with a single disjoint calendar-year portion.
 */
export function mergeDashboardPortions(
  base: DashboardData,
  portion: DashboardYearPortionData,
  loadedYears: number[],
  availableYears: number[]
): DashboardData {
  const prevRevenue = Number(base.kpis?.revenue || 0);
  const prevCollections = Number(base.kpis?.collections || 0);
  const prevPending = Number(base.kpis?.pendingPayments || 0);
  const prevOrdersCount = Number(base.kpis?.totalOrdersCount || 0);
  const prevPaidCount = Number(base.kpis?.paidInvoicesCount || 0);
  const prevActiveCustomers = Number(base.opticalKPIs?.activeCustomersCount || 0);

  const revenue = prevRevenue + portion.revenue;
  const collections = prevCollections + portion.collections;
  const pendingPayments = prevPending + portion.accountsReceivable;
  const totalOrdersCount = prevOrdersCount + portion.salesInvoicesCount;
  const paidInvoicesCount = prevPaidCount + portion.paidInvoicesCount;
  const avgOrderValue = totalOrdersCount > 0 ? revenue / totalOrdersCount : 0;
  const activeCustomersCount = prevActiveCustomers + portion.activeCustomersCount;

  const baseDeliveryCounts: DeliveryRawCounts = base.deliveryCounts || {
    onTimeCount: 0,
    delayedCount: 0,
    cancelledCount: 0,
  };
  const mergedDeliveryCounts: DeliveryRawCounts = {
    onTimeCount: baseDeliveryCounts.onTimeCount + portion.deliveryCounts.onTimeCount,
    delayedCount: baseDeliveryCounts.delayedCount + portion.deliveryCounts.delayedCount,
    cancelledCount: baseDeliveryCounts.cancelledCount + portion.deliveryCounts.cancelledCount,
  };
  const deliveryPerformance = computeDeliveryFromCounts(mergedDeliveryCounts);

  const mergedOnlyFrame =
    (base.customerBifurcation?.onlyFrame || 0) + portion.customerBifurcation.onlyFrame;
  const mergedOnlyLens =
    (base.customerBifurcation?.onlyLens || 0) + portion.customerBifurcation.onlyLens;
  const mergedBoth =
    (base.customerBifurcation?.bothFrameAndLens || 0) +
    portion.customerBifurcation.bothFrameAndLens;
  const mergedBifTotal = mergedOnlyFrame + mergedOnlyLens + mergedBoth;

  const customerBifurcation: CustomerBifurcation = {
    onlyFrame: mergedOnlyFrame,
    onlyFramePercent:
      mergedBifTotal > 0 ? Math.round((mergedOnlyFrame / mergedBifTotal) * 100) : 0,
    onlyLens: mergedOnlyLens,
    onlyLensPercent:
      mergedBifTotal > 0 ? Math.round((mergedOnlyLens / mergedBifTotal) * 100) : 0,
    bothFrameAndLens: mergedBoth,
    bothFrameAndLensPercent:
      mergedBifTotal > 0 ? Math.round((mergedBoth / mergedBifTotal) * 100) : 0,
    totalCustomers: mergedBifTotal,
  };

  const mergedRetSales = (base.returnRate?.totalSales || 0) + portion.returnRate.totalSales;
  const mergedReturned =
    (base.returnRate?.returnedItems || 0) + portion.returnRate.returnedItems;
  const returnRate: ReturnRateData = {
    totalSales: mergedRetSales,
    returnedItems: mergedReturned,
    returnRatePercent:
      mergedRetSales > 0 ? Math.round((mergedReturned / mergedRetSales) * 100) : 0,
  };

  const salesBifurcation: SalesBifurcationData = {
    totalSalesAmount: revenue,
    byLenses: mergeBifurcationGroup(base.salesBifurcation?.byLenses, portion.salesBifurcation.byLenses),
    byFrames: mergeBifurcationGroup(base.salesBifurcation?.byFrames, portion.salesBifurcation.byFrames),
    byBrands: mergeBifurcationGroup(
      base.salesBifurcation?.byBrands,
      portion.salesBifurcation.byBrands,
      true
    ),
    byGender: mergeBifurcationGroup(base.salesBifurcation?.byGender, portion.salesBifurcation.byGender),
    byAge: mergeBifurcationGroup(base.salesBifurcation?.byAge, portion.salesBifurcation.byAge),
  };

  const retTotalCust =
    (base.retentionRate?.totalCustomers || 0) + portion.retentionRate.totalCustomers;
  const retReturningCust =
    (base.retentionRate?.returningCustomers || 0) +
    portion.retentionRate.returningCustomers;
  const retentionRate: RetentionRateData = {
    totalCustomers: retTotalCust,
    returningCustomers: retReturningCust,
    retentionRatePercent:
      retTotalCust > 0 ? Math.round((retReturningCust / retTotalCust) * 100) : 0,
  };

  // Merge Category Sales
  const catMap = new Map<string, { quantity: number; revenue: number }>();
  for (const item of [...(base.categorySales || []), ...portion.categorySales]) {
    const existing = catMap.get(item.category) || { quantity: 0, revenue: 0 };
    existing.quantity += Number(item.quantity || 0);
    existing.revenue += Number(item.revenue || 0);
    catMap.set(item.category, existing);
  }
  const categorySales: CategorySalesItem[] = Array.from(catMap.entries())
    .map(([category, v]) => ({ category, quantity: v.quantity, revenue: v.revenue }))
    .sort((a, b) => b.revenue - a.revenue);

  // Merge Top SKUs
  const skuMap = new Map<string, TopSKU>();
  for (const s of [...(base.topSKUs || []), ...portion.topSKUs]) {
    const key = `${s.id}::${s.productName}`;
    const existing = skuMap.get(key);
    if (existing) {
      existing.sold += Number(s.sold || 0);
    } else {
      skuMap.set(key, { ...s, timeframe: "All Time" });
    }
  }
  const topSKUs = Array.from(skuMap.values())
    .sort((a, b) => b.sold - a.sold)
    .slice(0, 5);

  // Merge Top Customers temporarily until exact cross-year rollup completes
  const custMap = new Map<string, TopCustomer>();
  for (const c of [...(base.topCustomers || []), ...portion.topCustomers]) {
    const existing = custMap.get(c.id);
    if (existing) {
      existing.totalSpent += Number(c.totalSpent || 0);
      existing.ordersCount += Number(c.ordersCount || 0);
    } else {
      custMap.set(c.id, { ...c });
    }
  }
  const topCustomers = Array.from(custMap.values())
    .sort((a, b) => b.totalSpent - a.totalSpent)
    .slice(0, 5);

  const uniqueYears = Array.from(new Set(loadedYears)).sort((a, b) => b - a);
  const isComplete = availableYears.every((y) => uniqueYears.includes(y));

  return {
    ...base,
    kpis: {
      ...base.kpis,
      revenue,
      collections,
      pendingPayments,
      totalOrdersCount,
      avgOrderValue,
      paidInvoicesCount,
    },
    opticalKPIs: base.opticalKPIs
      ? {
          ...base.opticalKPIs,
          revenue,
          collections,
          pendingPayments,
          accountsReceivable: pendingPayments,
          totalOrdersCount,
          salesInvoicesCount: totalOrdersCount,
          paidInvoicesCount,
          avgOrderValue,
          activeCustomersCount,
        }
      : undefined,
    deliveryCounts: mergedDeliveryCounts,
    deliveryPerformance,
    customerBifurcation,
    returnRate,
    salesBifurcation,
    retentionRate,
    categorySales,
    topSKUs,
    topCustomers,
    revenueChart: mergeRevenueCharts(base.revenueChart, portion.revenueChart),
    periodALabel: isComplete
      ? `All Time (${uniqueYears[uniqueYears.length - 1]}–${uniqueYears[0]})`
      : `${uniqueYears[uniqueYears.length - 1]}–${uniqueYears[0]} (${uniqueYears.length}/${availableYears.length} yrs)`,
    allTimeMeta: {
      isPortioned: true,
      availableYears,
      loadedYears: uniqueYears,
      isComplete,
      selectedYear: "all",
    },
  };
}

/**
 * Applies exact cross-year SQL DISTINCT rollup metrics once all portions
 * have finished loading, eliminating cross-year unique-customer double counting.
 */
export function applyDistinctRollup(
  data: DashboardData,
  rollup: DashboardDistinctRollup
): DashboardData {
  return {
    ...data,
    opticalKPIs: data.opticalKPIs
      ? {
          ...data.opticalKPIs,
          activeCustomersCount: rollup.activeCustomersCount,
        }
      : undefined,
    customerBifurcation: rollup.customerBifurcation,
    retentionRate: rollup.retentionRate,
    topCustomers: rollup.topCustomers,
    topSKUs: rollup.topSKUs,
  };
}

/**
 * Converts a single year portion into a focused DashboardData snapshot anchored on base operational stats.
 */
export function buildSingleYearDashboardData(
  base: DashboardData,
  portion: DashboardYearPortionData,
  availableYears: number[],
  loadedYears: number[]
): DashboardData {
  const avgOrderValue =
    portion.salesInvoicesCount > 0 ? portion.revenue / portion.salesInvoicesCount : 0;

  return {
    ...base,
    kpis: {
      ...base.kpis,
      revenue: portion.revenue,
      collections: portion.collections,
      pendingPayments: portion.accountsReceivable,
      totalOrdersCount: portion.salesInvoicesCount,
      avgOrderValue,
      paidInvoicesCount: portion.paidInvoicesCount,
    },
    opticalKPIs: base.opticalKPIs
      ? {
          ...base.opticalKPIs,
          revenue: portion.revenue,
          collections: portion.collections,
          pendingPayments: portion.accountsReceivable,
          accountsReceivable: portion.accountsReceivable,
          totalOrdersCount: portion.salesInvoicesCount,
          salesInvoicesCount: portion.salesInvoicesCount,
          paidInvoicesCount: portion.paidInvoicesCount,
          avgOrderValue,
          activeCustomersCount: portion.activeCustomersCount,
        }
      : undefined,
    deliveryCounts: portion.deliveryCounts,
    deliveryPerformance: portion.deliveryPerformance,
    customerBifurcation: portion.customerBifurcation,
    returnRate: portion.returnRate,
    salesBifurcation: portion.salesBifurcation,
    retentionRate: portion.retentionRate,
    categorySales: portion.categorySales,
    topSKUs: portion.topSKUs,
    topCustomers: portion.topCustomers,
    revenueChart: portion.revenueChart,
    periodALabel: `Year ${portion.year}`,
    allTimeMeta: {
      isPortioned: true,
      availableYears,
      loadedYears,
      isComplete: availableYears.every((y) => loadedYears.includes(y)),
      selectedYear: portion.year,
    },
  };
}
