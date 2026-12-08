import { getCurrentUser } from "@/services/auth.service";
import { getDashboardData, DashboardOptions } from "@/services/dashboard.service";
import { TimeframeType } from "@/services/order.service";
import { hasModulePermission } from "@/utils/permissions";
import { AccessDenied } from "@/components/shop/AccessDenied";
import AnalyticsClient from "@/components/shop/AnalyticsClient";
import { shopScopeKey, sanitizeTimeframe, resolveEffectivePreference } from "@/lib/ui-preferences";
import { getServerScopedPreference } from "@/lib/ui-preferences-server";

export const metadata = {
  title: "Analytics & Telemetry | Optical Manager",
  description: "View store sales analytics, revenue graphs, and performance metrics.",
};

interface PageProps {
  searchParams: Promise<{
    timeframe?: string;
    from?: string;
    to?: string;
    compare?: string;
    compFrom?: string;
    compTo?: string;
    granularity?: string;
    periodA?: string;
    periodB?: string;
  }>;
}

export default async function ShopAnalyticsPage({ searchParams }: PageProps) {
  const user = await getCurrentUser();
  if (!hasModulePermission(user, "analytics")) {
    return (
      <AccessDenied
        moduleName="Analytics & Telemetry"
        userRole={user?.customRoleName || user?.role}
      />
    );
  }

  const shopId = user?.shopId;

  if (!shopId) {
    return (
      <div className="flex h-[50vh] items-center justify-center">
        <div className="text-center">
          <h2 className="text-lg font-bold text-slate-800">No shop assigned</h2>
          <p className="text-xs font-semibold text-slate-400 mt-1">
            Please contact your system administrator to assign a shop.
          </p>
        </div>
      </div>
    );
  }

  const params = await searchParams;
  const savedAnalyticsTimeframe = await getServerScopedPreference(
    shopScopeKey(shopId),
    "analyticsTimeframe"
  );
  const timeframe = (
    params.timeframe === "custom"
      ? "custom"
      : resolveEffectivePreference(
          sanitizeTimeframe(params.timeframe),
          savedAnalyticsTimeframe,
          "7d"
        )
  ) as TimeframeType | "custom";
  const compareMode = (params.compare || "none") as any;

  const opts: DashboardOptions = {
    timeframe,
    customStartDate: params.from ? new Date(params.from) : undefined,
    customEndDate: params.to ? new Date(params.to) : undefined,
    compareMode,
    compareStartDate: params.compFrom ? new Date(params.compFrom) : undefined,
    compareEndDate: params.compTo ? new Date(params.compTo) : undefined,
    granularity: params.granularity as any,
    periodA: params.periodA,
    periodB: params.periodB,
    portionStrategy: timeframe === "all" && compareMode === "none" ? "latest-year-first" : undefined,
  };

  let data: any = {
    kpis: {
      revenue: 0,
      collections: 0,
      pendingOrders: 0,
      readyForPickupOrders: 0,
      delayedOrders: 0,
      appointmentsToday: 0,
      lowStockAlerts: 0,
      pendingPayments: 0,
      totalOrdersCount: 0,
      avgOrderValue: 0,
      paidInvoicesCount: 0,
      patientVisitsCount: 0,
    },
    revenueChart: [],
    priorityActions: [],
    deliveryPerformance: { onTime: 0, delayed: 0, cancelled: 0 },
    recentOrders: [],
    pendingOrders: [],
    pickupOrders: [],
    delayedOrders: [],
    stockAlerts: [],
    topSKUs: [],
    topCustomers: [],
    categorySales: [],
    appointments: [],
    todayAppointments: [],
    recentActivities: [],
  };

  try {
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Shop analytics DB query timeout")), 8000)
    );
    data = await Promise.race([
      getDashboardData(shopId, opts, user?.organizationId || undefined),
      timeoutPromise,
    ]);
  } catch (err) {
    console.warn("[ShopAnalyticsPage] Failed to fetch analytics data (offline/timeout fallback):", err);
  }

  return (
    <AnalyticsClient 
      data={data} 
      currentTimeframe={timeframe} 
      currentCompareMode={compareMode}
      currentGranularity={params.granularity}
      currentPeriodA={params.periodA}
      currentPeriodB={params.periodB}
      shopId={shopId}
    />
  );
}
