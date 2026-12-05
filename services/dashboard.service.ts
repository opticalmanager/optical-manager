"use server";

import { db } from "@/lib/drizzle";
import { 
  invoices, 
  orders, 
  customers, 
  inventory, 
  invoiceItems, 
  appointments,
  purchaseOrders,
  salesReturns,
  salesReturnItems,
  stockMovements,
  whatsappDispatchQueue,
  shops,
  frameDetails,
  lensDetails
} from "@/db/schema";
import { eq, and, or, ne, gte, lt, lte, sql, desc, sum, count, isNull } from "drizzle-orm";
import { TimeframeType } from "./order.service";
import type {
  AllTimePortionMeta,
  DeliveryRawCounts,
  DashboardYearPortionData,
  DashboardDistinctRollup,
} from "@/lib/dashboard-portions";
import { getCachedPortion, setCachedPortion } from "@/lib/dashboard-cache";

export interface OpticalDashboardKPIs extends DashboardKPIs {
  revenueGrowth: number;
  salesInvoicesCount: number;
  salesInvoicesGrowth: number;
  accountsReceivable: number;
  accountsReceivableGrowth: number;
  activeCustomersCount: number;
  activeCustomersGrowth: number;
  totalStoresCount: number;
  totalStoresGrowth: number;
}

export interface CustomerBifurcation {
  onlyFrame: number;
  onlyFramePercent: number;
  onlyLens: number;
  onlyLensPercent: number;
  bothFrameAndLens: number;
  bothFrameAndLensPercent: number;
  totalCustomers: number;
}

export interface DeadStockData {
  count: number;
  percentageOfTotal: number;
  totalItems: number;
}

export interface StockCategoryValuation {
  category: string;
  label: string;
  value: number;
  count: number;
  percentage: number;
  color: string;
}

export interface StockValuationData {
  totalValue: number;
  totalUnits: number;
  categories: StockCategoryValuation[];
}

export interface ReturnRateData {
  totalSales: number;
  returnedItems: number;
  returnRatePercent: number;
}

export interface SalesBifurcationSlice {
  name: string;
  count: number;
  amount: number;
  percentage: number;
  color: string;
}

export interface SalesBifurcationData {
  totalSalesAmount: number;
  byLenses: { slices: SalesBifurcationSlice[]; total: number };
  byFrames: { slices: SalesBifurcationSlice[]; total: number };
  byBrands: { slices: SalesBifurcationSlice[]; total: number };
  byGender: { slices: SalesBifurcationSlice[]; total: number };
  byAge: { slices: SalesBifurcationSlice[]; total: number };
}

export interface RetentionRateData {
  totalCustomers: number;
  returningCustomers: number;
  retentionRatePercent: number;
}

export interface RecentTransactionItem {
  id: string;
  invoiceNumber: string;
  customerName: string;
  itemsSummary: string;
  amount: number;
  status: "PAID" | "PARTIALLY_PAID" | "PENDING" | "CANCELLED";
  dateFormatted: string;
  rawDate: string;
}

export interface LowStockAlertItem {
  id: string;
  name: string;
  quantity: number;
  minQuantity: number;
  category?: string;
  sku?: string;
}

export interface LowStockSummaryData {
  lowStockCount: number;
  items: LowStockAlertItem[];
}

export interface DashboardKPIs {
  revenue: number;
  collections: number;
  pendingOrders: number;
  readyForPickupOrders: number;
  delayedOrders: number;
  appointmentsToday: number;
  lowStockAlerts: number;
  pendingPayments: number;
  totalOrdersCount: number;
  avgOrderValue: number;
  paidInvoicesCount: number;
  patientVisitsCount: number;
}

export interface RevenueChartData {
  day: string;
  revenue: number;
}

export interface PriorityAction {
  id: string;
  description: string;
  actionLabel: string;
  actionHref: string;
  type: "stock" | "delivery" | "payment";
}

export interface DeliveryPerformance {
  onTime: number;
  delayed: number;
  cancelled: number;
}

export interface RecentOrder {
  id: string;
  invoiceNumber?: string;
  customerName: string;
  customerPhone?: string;
  amount: number;
  status: "PAID" | "PENDING" | "PARTIALLY_PAID" | "CANCELLED";
  fulfillmentStatus?: string;
  dateStr?: string;
  estimatedDelivery?: string;
}

export interface StockAlert {
  id: string;
  name: string;
  units: number;
  sku?: string;
  status: "OUT_OF_STOCK" | "LOW_STOCK" | "IN_STOCK";
}

export interface TopSKU {
  id: string;
  productName: string;
  sold: number;
  growthPercent: number;
  timeframe: string;
}

export interface TopCustomer {
  id: string;
  name: string;
  phone: string;
  totalSpent: number;
  ordersCount: number;
  lastVisitDate: string;
}

export interface CategorySalesItem {
  category: string;
  quantity: number;
  revenue: number;
}

export interface AppointmentItem {
  id: string;
  customerName: string;
  customerPhone: string;
  visitTime: string;
  rawVisitTime?: string;
  purposeOfVisit: string;
  status: "PENDING" | "CONFIRMED" | "COMPLETED" | "CANCELLED";
  notes?: string | null;
}

export interface RecentActivityItem {
  id: string;
  type: "INVOICE" | "PURCHASE" | "RETURN" | "STOCK" | "APPOINTMENT" | "COMMUNICATION";
  action: string;
  title: string;
  subtitle: string;
  timestamp: string;
  amount?: number;
  status: string;
  badgeVariant: "success" | "warning" | "danger" | "info" | "neutral";
  actionHref?: string;
  partyName?: string;
}

export interface DashboardData {
  kpis: DashboardKPIs;
  opticalKPIs?: OpticalDashboardKPIs;
  customerBifurcation?: CustomerBifurcation;
  deadStock?: DeadStockData;
  stockValuation?: StockValuationData;
  returnRate?: ReturnRateData;
  salesBifurcation?: SalesBifurcationData;
  retentionRate?: RetentionRateData;
  recentTransactions?: RecentTransactionItem[];
  lowStockSummary?: LowStockSummaryData;
  revenueChart: RevenueChartData[];
  compareRevenueChart?: RevenueChartData[];
  compareKPIs?: DashboardKPIs;
  periodALabel?: string;
  periodBLabel?: string;
  compareLabel?: string;
  priorityActions: PriorityAction[];
  deliveryPerformance: DeliveryPerformance;
  recentOrders: RecentOrder[];
  pendingOrders: RecentOrder[];
  pickupOrders: RecentOrder[];
  delayedOrders: RecentOrder[];
  stockAlerts: StockAlert[];
  topSKUs: TopSKU[];
  topCustomers: TopCustomer[];
  categorySales: CategorySalesItem[];
  appointments: AppointmentItem[];
  todayAppointments: AppointmentItem[];
  recentActivities: RecentActivityItem[];
  allTimeMeta?: AllTimePortionMeta;
  deliveryCounts?: DeliveryRawCounts;
}

export interface DashboardOptions {
  timeframe?: TimeframeType | "custom";
  customStartDate?: Date;
  customEndDate?: Date;
  compareMode?: "prev" | "yoy" | "mom" | "qoq" | "custom" | "granularity" | "none";
  compareStartDate?: Date;
  compareEndDate?: Date;
  granularity?: "day" | "week" | "month" | "quarter" | "year";
  periodA?: string;
  periodB?: string;
  portionStrategy?: "latest-year-first";
  portionYear?: number;
}

function unwrapSqlRows<T = any>(res: unknown): T[] {
  if (Array.isArray(res)) return res as T[];
  if (res && Array.isArray((res as any).rows)) return (res as any).rows as T[];
  return [];
}

function buildScopeSql(alias: string, shopId: string, organizationId?: string) {
  const prefix = alias ? `${alias}.` : "";
  if (shopId === "all" && organizationId) {
    return sql`${sql.raw(`${prefix}organization_id`)} = ${organizationId}`;
  }
  return sql`${sql.raw(`${prefix}shop_id`)} = ${shopId}`;
}

function getYearIstBounds(year: number): { startDate: Date; endDate: Date } {
  return {
    startDate: new Date(`${year}-01-01T00:00:00.000+05:30`),
    endDate: new Date(`${year}-12-31T23:59:59.999+05:30`),
  };
}

export async function getAvailableDashboardYears(
  shopId: string,
  organizationId?: string
): Promise<number[]> {
  const cacheKey = `years:${organizationId || ""}:${shopId}`;
  const cached = getCachedPortion<number[]>(cacheKey);
  if (cached) return cached;

  const scope = buildScopeSql("i", shopId, organizationId);
  const res = await db.execute(sql`
    SELECT DISTINCT EXTRACT(YEAR FROM (i.created_at AT TIME ZONE 'Asia/Kolkata'))::int AS yr
    FROM invoices i
    WHERE ${scope} AND i.deleted_at IS NULL
    ORDER BY yr DESC
  `);
  const years = unwrapSqlRows<{ yr: number }>(res)
    .map((r) => Number(r.yr))
    .filter((y) => Number.isFinite(y) && y >= 1990 && y <= 2100);

  setCachedPortion(cacheKey, years, 60_000);
  return years;
}

interface PeriodKpiAggRow {
  sales_invoices_count: number;
  paid_count: number;
  revenue: number;
  collections: number;
  active_customers_count: number;
  balance_sum: number;
}

async function fetchPeriodKpiStatsSql(
  shopId: string,
  organizationId: string | undefined,
  startDate: Date,
  endDate: Date
): Promise<PeriodKpiAggRow> {
  const scope = buildScopeSql("i", shopId, organizationId);
  const res = await db.execute(sql`
    SELECT
      COUNT(*)::int AS sales_invoices_count,
      COUNT(*) FILTER (WHERE i.status = 'PAID')::int AS paid_count,
      COALESCE(SUM(i.total), 0)::float8 AS revenue,
      COALESCE(SUM(i.amount_paid), 0)::float8 AS collections,
      COUNT(DISTINCT i.customer_id)::int AS active_customers_count,
      COALESCE(SUM(CASE WHEN i.status != 'PAID' THEN i.total - i.amount_paid ELSE 0 END), 0)::float8 AS balance_sum
    FROM invoices i
    WHERE ${scope}
      AND i.status != 'CANCELLED'
      AND i.deleted_at IS NULL
      AND i.created_at >= ${startDate.toISOString()}::timestamptz
      AND i.created_at <= ${endDate.toISOString()}::timestamptz
  `);
  const row = unwrapSqlRows<PeriodKpiAggRow>(res)[0];
  return (
    row || {
      sales_invoices_count: 0,
      paid_count: 0,
      revenue: 0,
      collections: 0,
      active_customers_count: 0,
      balance_sum: 0,
    }
  );
}

async function fetchSqlRevenueChart(
  shopId: string,
  organizationId: string | undefined,
  timeframe: string,
  startDate: Date,
  endDate: Date,
  todayMidnight: Date,
  msInDay: number
): Promise<RevenueChartData[]> {
  const scope = buildScopeSql("i", shopId, organizationId);

  if (timeframe === "24h" || timeframe === "yesterday") {
    const res = await db.execute(sql`
      SELECT EXTRACT(HOUR FROM (i.created_at AT TIME ZONE 'Asia/Kolkata'))::int AS hr,
             COALESCE(SUM(i.total), 0)::float8 AS rev
      FROM invoices i
      WHERE ${scope}
        AND i.status != 'CANCELLED'
        AND i.deleted_at IS NULL
        AND i.created_at >= ${startDate.toISOString()}::timestamptz
        AND i.created_at <= ${endDate.toISOString()}::timestamptz
      GROUP BY 1
    `);
    const hrMap = new Map<number, number>();
    for (const r of unwrapSqlRows<{ hr: number; rev: number }>(res)) {
      hrMap.set(Number(r.hr), Number(r.rev || 0));
    }
    const slots = ["08:00", "10:00", "12:00", "14:00", "16:00", "18:00", "20:00"];
    return slots.map((slot) => {
      const startHr = parseInt(slot.split(":")[0], 10);
      const rev = (hrMap.get(startHr) || 0) + (hrMap.get(startHr + 1) || 0);
      return { day: slot, revenue: rev };
    });
  }

  if (timeframe === "7d" || timeframe === "30d" || timeframe === "90d") {
    const res = await db.execute(sql`
      SELECT TO_CHAR(i.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day_key,
             COALESCE(SUM(i.total), 0)::float8 AS rev
      FROM invoices i
      WHERE ${scope}
        AND i.status != 'CANCELLED'
        AND i.deleted_at IS NULL
        AND i.created_at >= ${startDate.toISOString()}::timestamptz
        AND i.created_at <= ${endDate.toISOString()}::timestamptz
      GROUP BY 1
    `);
    const dayMap = new Map<string, number>();
    for (const r of unwrapSqlRows<{ day_key: string; rev: number }>(res)) {
      dayMap.set(r.day_key, Number(r.rev || 0));
    }

    const toIstKey = (d: Date) =>
      d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

    if (timeframe === "7d") {
      const daysOfWeek = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      const chart: RevenueChartData[] = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(todayMidnight.getTime() - i * msInDay);
        chart.push({
          day: daysOfWeek[d.getDay()],
          revenue: dayMap.get(toIstKey(d)) || 0,
        });
      }
      return chart;
    }

    const stepDays = timeframe === "30d" ? 5 : 15;
    const chart: RevenueChartData[] = [];
    for (let i = 5; i >= 0; i--) {
      const endOffset = i * stepDays;
      const startOffset = endOffset + stepDays;
      const pStart = new Date(todayMidnight.getTime() - startOffset * msInDay);
      const pEnd = new Date(todayMidnight.getTime() - endOffset * msInDay);

      let periodRevenue = 0;
      for (let dOff = 0; dOff < stepDays; dOff++) {
        const cur = new Date(pStart.getTime() + dOff * msInDay);
        periodRevenue += dayMap.get(toIstKey(cur)) || 0;
      }
      const label = `${pStart.getDate()}/${pStart.getMonth() + 1}-${pEnd.getDate()}/${pEnd.getMonth() + 1}`;
      chart.push({ day: label, revenue: periodRevenue });
    }
    return chart;
  }

  // Monthly buckets for 12m / ytd / all / custom / portionYear
  const res = await db.execute(sql`
    SELECT EXTRACT(YEAR FROM (i.created_at AT TIME ZONE 'Asia/Kolkata'))::int AS yr,
           EXTRACT(MONTH FROM (i.created_at AT TIME ZONE 'Asia/Kolkata'))::int AS mo,
           COALESCE(SUM(i.total), 0)::float8 AS rev
    FROM invoices i
    WHERE ${scope}
      AND i.status != 'CANCELLED'
      AND i.deleted_at IS NULL
      AND i.created_at >= ${startDate.toISOString()}::timestamptz
      AND i.created_at <= ${endDate.toISOString()}::timestamptz
    GROUP BY 1, 2
    ORDER BY 1, 2
  `);
  const rows = unwrapSqlRows<{ yr: number; mo: number; rev: number }>(res);
  const ymMap = new Map<string, number>();
  for (const r of rows) {
    ymMap.set(`${Number(r.yr)}-${Number(r.mo) - 1}`, Number(r.rev || 0));
  }

  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  let curYear = startDate.getFullYear();
  let curMonth = startDate.getMonth();
  if (timeframe === "all" && rows.length > 0) {
    curYear = Number(rows[0].yr);
    curMonth = Number(rows[0].mo) - 1;
  }
  const endYear = endDate.getFullYear();
  const endMonth = endDate.getMonth();

  const chart: RevenueChartData[] = [];
  while (curYear < endYear || (curYear === endYear && curMonth <= endMonth)) {
    chart.push({
      day: `${months[curMonth]} ${curYear.toString().slice(-2)}`,
      revenue: ymMap.get(`${curYear}-${curMonth}`) || 0,
    });
    curMonth++;
    if (curMonth > 11) {
      curMonth = 0;
      curYear++;
    }
  }
  return chart;
}

async function fetchCustomerBifurcationSql(
  shopId: string,
  organizationId: string | undefined,
  startDate: Date,
  endDate: Date
): Promise<CustomerBifurcation> {
  const scope = buildScopeSql("inv", shopId, organizationId);
  const res = await db.execute(sql`
    WITH cust_cats AS (
      SELECT
        COALESCE(inv.customer_id::text, 'walk-in') AS cid,
        bool_or(
          UPPER(COALESCE(i.category, '')) LIKE '%FRAME%' OR
          UPPER(COALESCE(ii.description, '')) LIKE '%FRAME%' OR
          fd.frame_shape IS NOT NULL OR
          fd.target_demographic IS NOT NULL
        ) AS has_frame,
        bool_or(
          UPPER(COALESCE(i.category, '')) LIKE '%LENS%' OR
          UPPER(COALESCE(i.category, '')) LIKE '%CONTACT%' OR
          UPPER(COALESCE(ii.description, '')) LIKE '%LENS%' OR
          UPPER(COALESCE(ii.description, '')) LIKE '%VISION%' OR
          UPPER(COALESCE(ii.description, '')) LIKE '%BIFOCAL%' OR
          UPPER(COALESCE(ii.description, '')) LIKE '%PROGRESSIVE%' OR
          ld.design IS NOT NULL
        ) AS has_lens
      FROM invoice_items ii
      INNER JOIN invoices inv ON ii.invoice_id = inv.id
      LEFT JOIN inventory i ON ii.inventory_id = i.id
      LEFT JOIN lens_details ld ON i.id = ld.inventory_id
      LEFT JOIN frame_details fd ON i.id = fd.inventory_id
      WHERE ${scope}
        AND inv.created_at >= ${startDate.toISOString()}::timestamptz
        AND inv.created_at <= ${endDate.toISOString()}::timestamptz
        AND inv.status != 'CANCELLED'
        AND inv.deleted_at IS NULL
      GROUP BY 1
    )
    SELECT
      COUNT(*) FILTER (WHERE has_frame AND NOT has_lens)::int AS only_frame,
      COUNT(*) FILTER (WHERE NOT has_frame AND has_lens)::int AS only_lens,
      COUNT(*) FILTER (WHERE has_frame AND has_lens)::int AS both_frame_and_lens
    FROM cust_cats
  `);
  const row = unwrapSqlRows<{
    only_frame: number;
    only_lens: number;
    both_frame_and_lens: number;
  }>(res)[0];
  const onlyFrame = Number(row?.only_frame || 0);
  const onlyLens = Number(row?.only_lens || 0);
  const bothFrameAndLens = Number(row?.both_frame_and_lens || 0);
  const total = onlyFrame + onlyLens + bothFrameAndLens;

  return {
    onlyFrame,
    onlyFramePercent: total > 0 ? Math.round((onlyFrame / total) * 100) : 0,
    onlyLens,
    onlyLensPercent: total > 0 ? Math.round((onlyLens / total) * 100) : 0,
    bothFrameAndLens,
    bothFrameAndLensPercent: total > 0 ? Math.round((bothFrameAndLens / total) * 100) : 0,
    totalCustomers: total,
  };
}

async function fetchSalesBifurcationSql(
  shopId: string,
  organizationId: string | undefined,
  startDate: Date,
  endDate: Date,
  totalPeriodSalesAmount: number
): Promise<SalesBifurcationData> {
  const scope = buildScopeSql("inv", shopId, organizationId);
  const res = await db.execute(sql`
    WITH base_items AS (
      SELECT
        COALESCE(ii.quantity, 1)::int AS qty,
        COALESCE(ii.subtotal, COALESCE(ii.unit_price, 0) * COALESCE(ii.quantity, 1), 0)::float8 AS amt,
        UPPER(COALESCE(i.category, '')) AS cat,
        UPPER(COALESCE(ii.description, '')) AS desc_u,
        ld.design AS lens_design,
        fd.frame_shape AS frame_shape,
        fd.target_demographic AS frame_demo,
        i.brand AS inv_brand,
        UPPER(COALESCE(c.gender::text, fd.target_demographic, 'UNSPECIFIED')) AS gender_u,
        c.date_of_birth AS dob
      FROM invoice_items ii
      INNER JOIN invoices inv ON ii.invoice_id = inv.id
      LEFT JOIN customers c ON inv.customer_id = c.id
      LEFT JOIN inventory i ON ii.inventory_id = i.id
      LEFT JOIN lens_details ld ON i.id = ld.inventory_id
      LEFT JOIN frame_details fd ON i.id = fd.inventory_id
      WHERE ${scope}
        AND inv.created_at >= ${startDate.toISOString()}::timestamptz
        AND inv.created_at <= ${endDate.toISOString()}::timestamptz
        AND inv.status != 'CANCELLED'
        AND inv.deleted_at IS NULL
    ),
    classified AS (
      SELECT
        qty,
        amt,
        CASE
          WHEN cat LIKE '%LENS%' OR desc_u LIKE '%LENS%' OR desc_u LIKE '%VISION%' OR desc_u LIKE '%BIFOCAL%' OR desc_u LIKE '%PROGRESSIVE%' OR lens_design IS NOT NULL THEN
            CASE
              WHEN UPPER(COALESCE(lens_design, desc_u)) LIKE '%SINGLE%' OR UPPER(COALESCE(lens_design, desc_u)) LIKE '%SV%' THEN 'Single Vision'
              WHEN UPPER(COALESCE(lens_design, desc_u)) LIKE '%BIFOCAL%' OR UPPER(COALESCE(lens_design, desc_u)) LIKE '%D-BIFOCAL%' OR UPPER(COALESCE(lens_design, desc_u)) LIKE '%KRYPTOK%' THEN 'Bifocal'
              WHEN UPPER(COALESCE(lens_design, desc_u)) LIKE '%PROGRESSIVE%' OR UPPER(COALESCE(lens_design, desc_u)) LIKE '%PAL%' OR UPPER(COALESCE(lens_design, desc_u)) LIKE '%MULTIFOCAL%' THEN 'Progressive'
              ELSE 'Other'
            END
          ELSE NULL
        END AS lens_bucket,
        CASE
          WHEN cat LIKE '%FRAME%' OR desc_u LIKE '%FRAME%' OR frame_shape IS NOT NULL OR frame_demo IS NOT NULL THEN
            CASE
              WHEN UPPER(COALESCE(frame_shape, desc_u)) LIKE '%FULL%' THEN 'Full Rim'
              WHEN UPPER(COALESCE(frame_shape, desc_u)) LIKE '%HALF%' OR UPPER(COALESCE(frame_shape, desc_u)) LIKE '%SUPRA%' OR UPPER(COALESCE(frame_shape, desc_u)) LIKE '%SEMI%' THEN 'Half Rim'
              WHEN UPPER(COALESCE(frame_shape, desc_u)) LIKE '%RIMLESS%' OR UPPER(COALESCE(frame_shape, desc_u)) LIKE '%FRAMELESS%' THEN 'Rimless'
              WHEN UPPER(COALESCE(frame_shape, desc_u)) LIKE '%SUN%' OR cat LIKE '%SUNGLASS%' THEN 'Sunglasses'
              ELSE 'Other'
            END
          ELSE NULL
        END AS frame_bucket,
        COALESCE(
          NULLIF(TRIM(inv_brand), ''),
          CASE
            WHEN desc_u LIKE '%RAY-BAN%' THEN 'Ray-Ban'
            WHEN desc_u LIKE '%OAKLEY%' THEN 'Oakley'
            WHEN desc_u LIKE '%GUCCI%' THEN 'Gucci'
            WHEN desc_u LIKE '%TITAN%' THEN 'Titan'
            ELSE 'Generic'
          END
        ) AS brand_bucket,
        CASE
          WHEN gender_u IN ('MALE', 'MEN') THEN 'Male'
          WHEN gender_u IN ('FEMALE', 'WOMEN') THEN 'Female'
          WHEN gender_u = 'UNISEX' THEN 'Unisex'
          ELSE 'Other'
        END AS gender_bucket,
        CASE
          WHEN dob IS NOT NULL THEN
            CASE
              WHEN EXTRACT(YEAR FROM CURRENT_DATE) - EXTRACT(YEAR FROM dob) < 18 THEN 'Kids (<18)'
              WHEN EXTRACT(YEAR FROM CURRENT_DATE) - EXTRACT(YEAR FROM dob) <= 35 THEN 'Young Adults (18-35)'
              WHEN EXTRACT(YEAR FROM CURRENT_DATE) - EXTRACT(YEAR FROM dob) <= 55 THEN 'Middle Age (36-55)'
              ELSE 'Seniors (55+)'
            END
          ELSE 'Unspecified'
        END AS age_bucket
      FROM base_items
    )
    SELECT
      CASE
        WHEN GROUPING(lens_bucket) = 0 THEN 'LENS'
        WHEN GROUPING(frame_bucket) = 0 THEN 'FRAME'
        WHEN GROUPING(brand_bucket) = 0 THEN 'BRAND'
        WHEN GROUPING(gender_bucket) = 0 THEN 'GENDER'
        WHEN GROUPING(age_bucket) = 0 THEN 'AGE'
      END AS dim,
      COALESCE(lens_bucket, frame_bucket, brand_bucket, gender_bucket, age_bucket) AS bucket_name,
      COALESCE(SUM(qty), 0)::bigint AS cnt,
      COALESCE(SUM(amt), 0)::float8 AS amt
    FROM classified
    GROUP BY GROUPING SETS ((lens_bucket), (frame_bucket), (brand_bucket), (gender_bucket), (age_bucket))
  `);

  const lensDesignMap: Record<string, { count: number; amount: number }> = {
    "Single Vision": { count: 0, amount: 0 },
    Bifocal: { count: 0, amount: 0 },
    Progressive: { count: 0, amount: 0 },
    Other: { count: 0, amount: 0 },
  };
  const frameShapeMap: Record<string, { count: number; amount: number }> = {
    "Full Rim": { count: 0, amount: 0 },
    "Half Rim": { count: 0, amount: 0 },
    Rimless: { count: 0, amount: 0 },
    Sunglasses: { count: 0, amount: 0 },
    Other: { count: 0, amount: 0 },
  };
  const brandEntries: Array<[string, { count: number; amount: number }]> = [];
  const genderMap: Record<string, { count: number; amount: number }> = {
    Male: { count: 0, amount: 0 },
    Female: { count: 0, amount: 0 },
    Unisex: { count: 0, amount: 0 },
    Other: { count: 0, amount: 0 },
  };
  const ageMap: Record<string, { count: number; amount: number }> = {
    "Kids (<18)": { count: 0, amount: 0 },
    "Young Adults (18-35)": { count: 0, amount: 0 },
    "Middle Age (36-55)": { count: 0, amount: 0 },
    "Seniors (55+)": { count: 0, amount: 0 },
    Unspecified: { count: 0, amount: 0 },
  };

  for (const r of unwrapSqlRows<{ dim: string | null; bucket_name: string | null; cnt: number; amt: number }>(res)) {
    if (!r.dim || !r.bucket_name) continue;
    const countVal = Number(r.cnt || 0);
    const amtVal = Number(r.amt || 0);
    if (r.dim === "LENS" && lensDesignMap[r.bucket_name]) {
      lensDesignMap[r.bucket_name] = { count: countVal, amount: amtVal };
    } else if (r.dim === "FRAME" && frameShapeMap[r.bucket_name]) {
      frameShapeMap[r.bucket_name] = { count: countVal, amount: amtVal };
    } else if (r.dim === "BRAND") {
      brandEntries.push([r.bucket_name, { count: countVal, amount: amtVal }]);
    } else if (r.dim === "GENDER" && genderMap[r.bucket_name]) {
      genderMap[r.bucket_name] = { count: countVal, amount: amtVal };
    } else if (r.dim === "AGE" && ageMap[r.bucket_name]) {
      ageMap[r.bucket_name] = { count: countVal, amount: amtVal };
    }
  }

  // Cap Top 6 brands + fold tail into "Other" so charts remain clean & high-density
  brandEntries.sort((a, b) => b[1].amount - a[1].amount);
  const brandMap: Record<string, { count: number; amount: number }> = {};
  if (brandEntries.length <= 7) {
    for (const [k, v] of brandEntries) brandMap[k] = v;
  } else {
    for (const [k, v] of brandEntries.slice(0, 6)) brandMap[k] = v;
    const tail = brandEntries.slice(6).reduce(
      (acc, [, v]) => ({ count: acc.count + v.count, amount: acc.amount + v.amount }),
      { count: 0, amount: 0 }
    );
    if (brandMap["Other"]) {
      brandMap["Other"].count += tail.count;
      brandMap["Other"].amount += tail.amount;
    } else {
      brandMap["Other"] = tail;
    }
  }

  const buildSlices = (
    map: Record<string, { count: number; amount: number }>,
    colors: string[]
  ): { slices: SalesBifurcationSlice[]; total: number } => {
    const entries = Object.entries(map);
    const totalCount = entries.reduce((acc, [, v]) => acc + v.count, 0);
    const totalAmt = entries.reduce((acc, [, v]) => acc + v.amount, 0);
    const slices: SalesBifurcationSlice[] = entries.map(([name, data], idx) => ({
      name,
      count: data.count,
      amount: data.amount,
      percentage: totalCount > 0 ? Math.round((data.count / totalCount) * 100) : 0,
      color: colors[idx % colors.length],
    }));
    return { slices, total: totalAmt || totalCount };
  };

  return {
    totalSalesAmount: totalPeriodSalesAmount,
    byLenses: buildSlices(lensDesignMap, ["#3B82F6", "#8B5CF6", "#10B981", "#F59E0B"]),
    byFrames: buildSlices(frameShapeMap, ["#3B82F6", "#8B5CF6", "#06B6D4", "#F59E0B", "#64748B"]),
    byBrands: buildSlices(brandMap, ["#3B82F6", "#8B5CF6", "#06B6D4", "#10B981", "#F59E0B", "#EC4899", "#64748B"]),
    byGender: buildSlices(genderMap, ["#3B82F6", "#EC4899", "#8B5CF6", "#64748B"]),
    byAge: buildSlices(ageMap, ["#06B6D4", "#3B82F6", "#8B5CF6", "#F59E0B", "#94A3B8"]),
  };
}

async function fetchRetentionRateSql(
  shopId: string,
  organizationId: string | undefined,
  startDate: Date,
  endDate: Date
): Promise<RetentionRateData> {
  const scope = buildScopeSql("i", shopId, organizationId);
  const res = await db.execute(sql`
    WITH period_customers AS (
      SELECT DISTINCT i.customer_id
      FROM invoices i
      WHERE ${scope}
        AND i.status != 'CANCELLED'
        AND i.deleted_at IS NULL
        AND i.created_at >= ${startDate.toISOString()}::timestamptz
        AND i.created_at <= ${endDate.toISOString()}::timestamptz
        AND i.customer_id IS NOT NULL
    ),
    returning_cust AS (
      SELECT i.customer_id
      FROM invoices i
      INNER JOIN period_customers pc ON pc.customer_id = i.customer_id
      WHERE ${scope} AND i.status != 'CANCELLED' AND i.deleted_at IS NULL
      GROUP BY i.customer_id
      HAVING COUNT(*) >= 2
    )
    SELECT
      (SELECT COUNT(*)::int FROM period_customers) AS total_customers,
      (SELECT COUNT(*)::int FROM returning_cust) AS returning_customers
  `);
  const row = unwrapSqlRows<{ total_customers: number; returning_customers: number }>(res)[0];
  const totalCustomers = Number(row?.total_customers || 0);
  const returningCustomers = Number(row?.returning_customers || 0);
  return {
    totalCustomers,
    returningCustomers,
    retentionRatePercent: totalCustomers > 0 ? Math.round((returningCustomers / totalCustomers) * 100) : 0,
  };
}

async function fetchStockSummarySql(
  shopId: string,
  organizationId: string | undefined,
  ninetyDaysCutoff: Date
): Promise<{ deadStock: DeadStockData; stockValuation: StockValuationData }> {
  const scope = buildScopeSql("inv", shopId, organizationId);
  const [catRes, deadRes] = await Promise.all([
    db.execute(sql`
      SELECT
        UPPER(COALESCE(inv.category, 'OTHER')) AS category,
        COALESCE(SUM(inv.quantity), 0)::bigint AS total_units,
        COALESCE(SUM(inv.quantity * CASE WHEN COALESCE(inv.cost_price, 0) > 0 THEN inv.cost_price ELSE COALESCE(inv.price, 0) END), 0)::float8 AS val
      FROM inventory inv
      WHERE ${scope} AND inv.is_active = true
      GROUP BY 1
    `),
    db.execute(sql`
      SELECT
        COUNT(*)::int AS total_active,
        COUNT(*) FILTER (
          WHERE inv.quantity > 0
            AND inv.created_at < ${ninetyDaysCutoff.toISOString()}::timestamptz
            AND NOT EXISTS (
              SELECT 1 FROM stock_movements sm
              WHERE sm.inventory_id = inv.id AND sm.created_at >= ${ninetyDaysCutoff.toISOString()}::timestamptz
            )
        )::int AS dead_count
      FROM inventory inv
      WHERE ${scope} AND inv.is_active = true
    `),
  ]);

  const valuationMap: Record<string, { value: number; count: number }> = {
    FRAME: { value: 0, count: 0 },
    LENS: { value: 0, count: 0 },
    CONTACT_LENS: { value: 0, count: 0 },
    ACCESSORY: { value: 0, count: 0 },
    SOLUTION: { value: 0, count: 0 },
    SUNGLASSES: { value: 0, count: 0 },
    OTHER: { value: 0, count: 0 },
  };
  let totalValuationSum = 0;
  let totalUnitsSum = 0;

  for (const r of unwrapSqlRows<{ category: string; total_units: number; val: number }>(catRes)) {
    const key = valuationMap[r.category] ? r.category : "OTHER";
    const units = Number(r.total_units || 0);
    const val = Number(r.val || 0);
    valuationMap[key].count += units;
    valuationMap[key].value += val;
    totalUnitsSum += units;
    totalValuationSum += val;
  }

  const categoryColorMap: Record<string, { label: string; color: string }> = {
    FRAME: { label: "Frames", color: "#3B82F6" },
    LENS: { label: "Lenses", color: "#8B5CF6" },
    CONTACT_LENS: { label: "Contact Lenses", color: "#06B6D4" },
    ACCESSORY: { label: "Accessories", color: "#10B981" },
    SOLUTION: { label: "Solutions", color: "#EC4899" },
    SUNGLASSES: { label: "Sunglasses", color: "#D97706" },
    OTHER: { label: "Other", color: "#64748B" },
  };

  const stockCategories: StockCategoryValuation[] = Object.entries(valuationMap)
    .filter(([, v]) => v.value > 0 || v.count > 0)
    .map(([k, v]) => ({
      category: k,
      label: categoryColorMap[k]?.label || k,
      value: v.value,
      count: v.count,
      percentage: totalValuationSum > 0 ? Math.round((v.value / totalValuationSum) * 100) : 0,
      color: categoryColorMap[k]?.color || "#94A3B8",
    }));

  const deadRow = unwrapSqlRows<{ total_active: number; dead_count: number }>(deadRes)[0];
  const totalItems = Number(deadRow?.total_active || 0);
  const deadCount = Number(deadRow?.dead_count || 0);

  return {
    deadStock: {
      count: deadCount,
      percentageOfTotal: totalItems > 0 ? Math.round((deadCount / totalItems) * 100) : 0,
      totalItems,
    },
    stockValuation: {
      totalValue: totalValuationSum,
      totalUnits: totalUnitsSum,
      categories: stockCategories,
    },
  };
}

/**
 * Fetches a single disjoint calendar-year portion for All-Time progressive streaming.
 * Closed years are cached in a bounded LRU map (5m TTL); active year uses a short 20s TTL.
 */
export async function getDashboardYearPortion(
  shopId: string,
  organizationId: string | undefined,
  year: number
): Promise<DashboardYearPortionData> {
  const currentYear = new Date().getFullYear();
  const cacheKey = `portion:${organizationId || ""}:${shopId}:${year}`;
  const cached = getCachedPortion<DashboardYearPortionData>(cacheKey);
  if (cached) return cached;

  const { startDate, endDate } = getYearIstBounds(year);
  const effectiveEnd = year === currentYear ? new Date() : endDate;
  const shopCond = (shopCol: any, orgCol: any) =>
    shopId === "all" && organizationId ? eq(orgCol, organizationId) : eq(shopCol, shopId);

  const nowStr = new Date().toISOString().slice(0, 10);
  const todayMidnight = new Date();
  todayMidnight.setHours(0, 0, 0, 0);

  const [
    kpiRow,
    revenueChart,
    customerBifurcation,
    retentionRate,
    deliveryStatusCounts,
    topSKUsCurrent,
    topCustomersList,
    categorySalesList,
    salesReturnsAgg,
    salesReturnItemsAgg,
  ] = await Promise.all([
    fetchPeriodKpiStatsSql(shopId, organizationId, startDate, effectiveEnd),
    fetchSqlRevenueChart(shopId, organizationId, "custom", startDate, effectiveEnd, todayMidnight, 86_400_000),
    fetchCustomerBifurcationSql(shopId, organizationId, startDate, effectiveEnd),
    fetchRetentionRateSql(shopId, organizationId, startDate, effectiveEnd),
    db
      .select({
        status: invoices.status,
        fulfillmentStatus: invoices.fulfillmentStatus,
        estimatedDelivery: invoices.estimatedDelivery,
        count: count(),
      })
      .from(invoices)
      .where(
        and(
          shopCond(invoices.shopId, invoices.organizationId),
          isNull(invoices.deletedAt),
          gte(invoices.createdAt, startDate),
          lte(invoices.createdAt, effectiveEnd)
        )
      )
      .groupBy(invoices.status, invoices.fulfillmentStatus, invoices.estimatedDelivery),
    db
      .select({
        inventoryId: invoiceItems.inventoryId,
        productName: inventory.name,
        sold: sum(invoiceItems.quantity),
      })
      .from(invoiceItems)
      .leftJoin(inventory, eq(invoiceItems.inventoryId, inventory.id))
      .where(
        and(
          shopCond(invoiceItems.shopId, invoiceItems.organizationId),
          gte(invoiceItems.createdAt, startDate),
          lte(invoiceItems.createdAt, effectiveEnd)
        )
      )
      .groupBy(invoiceItems.inventoryId, inventory.name)
      .orderBy(desc(sum(invoiceItems.quantity)))
      .limit(5),
    db
      .select({
        id: customers.id,
        name: customers.fullName,
        phone: customers.phone,
        totalSpent: sum(invoices.total),
        ordersCount: count(invoices.id),
        lastVisitDate: sql<Date | string>`max(${invoices.createdAt}) filter (where ${invoices.createdAt} <= NOW())`,
      })
      .from(invoices)
      .leftJoin(customers, eq(invoices.customerId, customers.id))
      .where(
        and(
          shopCond(invoices.shopId, invoices.organizationId),
          eq(invoices.status, "PAID"),
          isNull(invoices.deletedAt),
          gte(invoices.createdAt, startDate),
          lte(invoices.createdAt, effectiveEnd)
        )
      )
      .groupBy(customers.id, customers.fullName, customers.phone)
      .orderBy(desc(sum(invoices.total)))
      .limit(5),
    db
      .select({
        category: inventory.category,
        quantity: sum(invoiceItems.quantity),
        revenue: sum(sql`${invoiceItems.unitPrice} * ${invoiceItems.quantity}`),
      })
      .from(invoiceItems)
      .leftJoin(inventory, eq(invoiceItems.inventoryId, inventory.id))
      .where(
        and(
          shopCond(invoiceItems.shopId, invoiceItems.organizationId),
          gte(invoiceItems.createdAt, startDate),
          lte(invoiceItems.createdAt, effectiveEnd)
        )
      )
      .groupBy(inventory.category),
    db
      .select({ val: count() })
      .from(salesReturns)
      .where(
        and(
          shopCond(salesReturns.shopId, salesReturns.organizationId),
          gte(salesReturns.createdAt, startDate),
          lte(salesReturns.createdAt, effectiveEnd),
          ne(salesReturns.status, "CANCELLED")
        )
      ),
    db
      .select({ val: sum(salesReturnItems.quantityReturned) })
      .from(salesReturnItems)
      .where(
        and(
          shopCond(salesReturnItems.shopId, salesReturnItems.organizationId),
          gte(salesReturnItems.createdAt, startDate),
          lte(salesReturnItems.createdAt, effectiveEnd)
        )
      ),
  ]);

  const revenue = Number(kpiRow.revenue || 0);
  const salesBifurcation = await fetchSalesBifurcationSql(
    shopId,
    organizationId,
    startDate,
    effectiveEnd,
    revenue
  );

  let cancelledCount = 0;
  let delayedCount = 0;
  let onTimeCount = 0;
  for (const item of deliveryStatusCounts) {
    const c = Number(item.count || 0);
    if (item.status === "CANCELLED") cancelledCount += c;
    else if (item.fulfillmentStatus !== "DELIVERED" && item.estimatedDelivery && item.estimatedDelivery < nowStr) {
      delayedCount += c;
    } else {
      onTimeCount += c;
    }
  }
  const totalDelivery = onTimeCount + delayedCount + cancelledCount;
  let delOnTime = totalDelivery > 0 ? Math.round((onTimeCount / totalDelivery) * 100) : 100;
  const delDelayed = totalDelivery > 0 ? Math.round((delayedCount / totalDelivery) * 100) : 0;
  const delCancelled = totalDelivery > 0 ? Math.round((cancelledCount / totalDelivery) * 100) : 0;
  if (totalDelivery > 0 && delOnTime + delDelayed + delCancelled !== 100) {
    delOnTime += 100 - (delOnTime + delDelayed + delCancelled);
  }

  const salesInvoicesCount = Number(kpiRow.sales_invoices_count || 0);
  const returnedItems =
    Number(salesReturnItemsAgg[0]?.val || 0) || Number(salesReturnsAgg[0]?.val || 0);

  const result: DashboardYearPortionData = {
    year,
    periodLabel: `Year ${year}`,
    revenue,
    collections: Number(kpiRow.collections || 0),
    accountsReceivable: Number(kpiRow.balance_sum || 0),
    salesInvoicesCount,
    paidInvoicesCount: Number(kpiRow.paid_count || 0),
    activeCustomersCount: Number(kpiRow.active_customers_count || 0),
    revenueChart,
    deliveryCounts: { onTimeCount, delayedCount, cancelledCount },
    deliveryPerformance: { onTime: delOnTime, delayed: delDelayed, cancelled: delCancelled },
    customerBifurcation,
    returnRate: {
      totalSales: salesInvoicesCount,
      returnedItems,
      returnRatePercent: salesInvoicesCount > 0 ? Math.round((returnedItems / salesInvoicesCount) * 100) : 0,
    },
    salesBifurcation,
    retentionRate,
    categorySales: categorySalesList.map((cat: any) => ({
      category: cat.category || "GENERAL",
      quantity: Number(cat.quantity || 0),
      revenue: Number(cat.revenue || 0),
    })),
    topSKUs: topSKUsCurrent.map((item) => ({
      id: item.inventoryId || "unknown",
      productName: item.productName || "Product",
      sold: Number(item.sold || 0),
      growthPercent: 0,
      timeframe: `Year ${year}`,
    })),
    topCustomers: topCustomersList.map((c: any) => ({
      id: c.id || "unknown",
      name: c.name || "Walk-in Patient",
      phone: c.phone || "N/A",
      totalSpent: Number(c.totalSpent || 0),
      ordersCount: Number(c.ordersCount || 0),
      lastVisitDate: c.lastVisitDate
        ? new Date(c.lastVisitDate).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
          })
        : "N/A",
    })),
  };

  const ttlMs = year < currentYear ? 300_000 : 20_000;
  setCachedPortion(cacheKey, result, ttlMs);
  return result;
}

/**
 * Computes exact cross-year SQL DISTINCT metrics (eliminating cross-year double counting)
 * after all All-Time year portions have completed streaming.
 */
export async function getDashboardDistinctRollup(
  shopId: string,
  organizationId: string | undefined
): Promise<DashboardDistinctRollup> {
  const cacheKey = `rollup:${organizationId || ""}:${shopId}`;
  const cached = getCachedPortion<DashboardDistinctRollup>(cacheKey);
  if (cached) return cached;

  const startDate = new Date(2000, 0, 1);
  const endDate = new Date();
  const shopCond = (shopCol: any, orgCol: any) =>
    shopId === "all" && organizationId ? eq(orgCol, organizationId) : eq(shopCol, shopId);

  const [kpiRow, customerBifurcation, retentionRate, topCustomersList, topSKUsList] =
    await Promise.all([
      fetchPeriodKpiStatsSql(shopId, organizationId, startDate, endDate),
      fetchCustomerBifurcationSql(shopId, organizationId, startDate, endDate),
      fetchRetentionRateSql(shopId, organizationId, startDate, endDate),
      db
        .select({
          id: customers.id,
          name: customers.fullName,
          phone: customers.phone,
          totalSpent: sum(invoices.total),
          ordersCount: count(invoices.id),
          lastVisitDate: sql<Date | string>`max(${invoices.createdAt}) filter (where ${invoices.createdAt} <= NOW())`,
        })
        .from(invoices)
        .leftJoin(customers, eq(invoices.customerId, customers.id))
        .where(
          and(
            shopCond(invoices.shopId, invoices.organizationId),
            eq(invoices.status, "PAID"),
            isNull(invoices.deletedAt)
          )
        )
        .groupBy(customers.id, customers.fullName, customers.phone)
        .orderBy(desc(sum(invoices.total)))
        .limit(5),
      db
        .select({
          inventoryId: invoiceItems.inventoryId,
          productName: inventory.name,
          sold: sum(invoiceItems.quantity),
        })
        .from(invoiceItems)
        .leftJoin(inventory, eq(invoiceItems.inventoryId, inventory.id))
        .where(shopCond(invoiceItems.shopId, invoiceItems.organizationId))
        .groupBy(invoiceItems.inventoryId, inventory.name)
        .orderBy(desc(sum(invoiceItems.quantity)))
        .limit(5),
    ]);

  const rollup: DashboardDistinctRollup = {
    activeCustomersCount: Number(kpiRow.active_customers_count || 0),
    customerBifurcation,
    retentionRate,
    topCustomers: topCustomersList.map((c: any) => ({
      id: c.id || "unknown",
      name: c.name || "Walk-in Patient",
      phone: c.phone || "N/A",
      totalSpent: Number(c.totalSpent || 0),
      ordersCount: Number(c.ordersCount || 0),
      lastVisitDate: c.lastVisitDate
        ? new Date(c.lastVisitDate).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
          })
        : "N/A",
    })),
    topSKUs: topSKUsList.map((item) => ({
      id: item.inventoryId || "unknown",
      productName: item.productName || "Product",
      sold: Number(item.sold || 0),
      growthPercent: 0,
      timeframe: "All Time",
    })),
  };

  setCachedPortion(cacheKey, rollup, 20_000);
  return rollup;
}

export async function getDashboardData(
  shopId: string,
  optsOrTimeframe: TimeframeType | DashboardOptions = "7d",
  organizationId?: string
): Promise<DashboardData> {
  const opts: DashboardOptions = typeof optsOrTimeframe === "string"
    ? { timeframe: optsOrTimeframe }
    : optsOrTimeframe;

  const timeframe = opts.timeframe || "7d";
  const compareMode = opts.compareMode || "none";

  // Helper for multi-shop vs single shop query matching
  const shopCond = (shopCol: any, orgCol: any) => {
    if (shopId === "all" && organizationId) {
      return eq(orgCol, organizationId);
    }
    return eq(shopCol, shopId);
  };

  const now = new Date();
  const msInDay = 24 * 60 * 60 * 1000;

  const todayMidnight = new Date();
  todayMidnight.setHours(0, 0, 0, 0);

  let startDate = new Date(todayMidnight.getTime() - 7 * msInDay);
  let endDate = now;
  let periodALabel = "Current Period";
  let periodBLabel = "Baseline Period";
  let prevStartDate: Date = new Date(todayMidnight.getTime() - 14 * msInDay);
  let prevEndDate: Date = new Date(todayMidnight.getTime() - 7 * msInDay);
  let allTimeMeta: AllTimePortionMeta | undefined = undefined;
  let effectiveChartTimeframe: string = timeframe;

  if (opts.portionYear) {
    const bounds = getYearIstBounds(opts.portionYear);
    startDate = bounds.startDate;
    endDate = opts.portionYear === now.getFullYear() ? now : bounds.endDate;
    periodALabel = `Year ${opts.portionYear}`;
    effectiveChartTimeframe = "custom";
  } else if (opts.granularity && opts.periodA) {
    const parsedA = parseGranularityPeriod(opts.granularity, opts.periodA);
    startDate = parsedA.startDate;
    endDate = parsedA.endDate;
    periodALabel = parsedA.label;

    if (opts.periodB) {
      const parsedB = parseGranularityPeriod(opts.granularity, opts.periodB);
      prevStartDate = parsedB.startDate;
      prevEndDate = parsedB.endDate;
      periodBLabel = parsedB.label;
    } else {
      const rangeDuration = endDate.getTime() - startDate.getTime();
      prevStartDate = new Date(startDate.getTime() - rangeDuration);
      prevEndDate = new Date(startDate.getTime());
      periodBLabel = "Previous Window";
    }
  } else {
    if (timeframe === "24h") {
      startDate = todayMidnight;
      periodALabel = "Today";
    } else if (timeframe === "yesterday") {
      startDate = new Date(todayMidnight.getTime() - msInDay);
      endDate = todayMidnight;
      periodALabel = "Yesterday";
    } else if (timeframe === "7d") {
      startDate = new Date(todayMidnight.getTime() - 7 * msInDay);
      periodALabel = "Last 7 Days";
    } else if (timeframe === "30d") {
      startDate = new Date(todayMidnight.getTime() - 30 * msInDay);
      periodALabel = "Last 30 Days";
    } else if (timeframe === "90d") {
      startDate = new Date(todayMidnight.getTime() - 90 * msInDay);
      periodALabel = "Last 90 Days";
    } else if (timeframe === "12m") {
      startDate = new Date(todayMidnight.getTime() - 365 * msInDay);
      periodALabel = "Last 12 Months";
    } else if (timeframe === "ytd") {
      startDate = new Date(now.getFullYear(), 0, 1);
      periodALabel = "Year to Date";
    } else if (timeframe === "all") {
      if (opts.portionStrategy === "latest-year-first" && compareMode === "none") {
        const availableYears = await getAvailableDashboardYears(shopId, organizationId);
        if (availableYears.length > 0) {
          const latestYear = availableYears[0];
          const bounds = getYearIstBounds(latestYear);
          startDate = bounds.startDate;
          endDate = latestYear === now.getFullYear() ? now : bounds.endDate;
          effectiveChartTimeframe = "custom";
          periodALabel =
            availableYears.length > 1
              ? `Year ${latestYear} (Streaming ${availableYears.length} yrs...)`
              : `All Time (${latestYear})`;
          allTimeMeta = {
            isPortioned: availableYears.length > 1,
            availableYears,
            loadedYears: [latestYear],
            isComplete: availableYears.length <= 1,
            selectedYear: "all",
          };
        } else {
          startDate = new Date(2000, 0, 1);
          periodALabel = "All Time";
        }
      } else {
        startDate = new Date(2000, 0, 1);
        periodALabel = "All Time";
      }
    } else if (timeframe === "custom" && opts.customStartDate && opts.customEndDate) {
      startDate = new Date(opts.customStartDate);
      endDate = new Date(opts.customEndDate);
      periodALabel = `${startDate.toLocaleDateString("en-US", { month: "short", day: "numeric" })} - ${endDate.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
    }

    const rangeDuration = endDate.getTime() - startDate.getTime();
    prevStartDate = new Date(startDate.getTime() - rangeDuration);
    prevEndDate = new Date(startDate.getTime());
    periodBLabel = "Previous Window";

    if (compareMode === "yoy") {
      prevStartDate = new Date(startDate.getTime());
      prevStartDate.setFullYear(prevStartDate.getFullYear() - 1);
      prevEndDate = new Date(endDate.getTime());
      prevEndDate.setFullYear(prevEndDate.getFullYear() - 1);
      periodBLabel = "Same Period Last Year";
    } else if (compareMode === "mom") {
      prevStartDate = new Date(startDate.getTime());
      prevStartDate.setMonth(prevStartDate.getMonth() - 1);
      prevEndDate = new Date(endDate.getTime());
      prevEndDate.setMonth(prevEndDate.getMonth() - 1);
      periodBLabel = "Previous Month";
    } else if (compareMode === "qoq") {
      prevStartDate = new Date(startDate.getTime());
      prevStartDate.setMonth(prevStartDate.getMonth() - 3);
      prevEndDate = new Date(endDate.getTime());
      prevEndDate.setMonth(prevEndDate.getMonth() - 3);
      periodBLabel = "Previous Quarter";
    }
  }

  const compareLabel = `${periodALabel} vs ${periodBLabel}`;
  const isComparing = compareMode !== "none" || Boolean(opts.granularity && opts.periodA);
  const needsPreviousWindow = isComparing || (timeframe !== "all" && !opts.portionYear);
  const nowStr = now.toISOString().slice(0, 10);
  const tomorrowMidnight = new Date(todayMidnight.getTime() + msInDay);
  const ninetyDaysCutoff = new Date(now.getTime() - 90 * msInDay);

  const [
    periodKpiRow,
    prevPeriodKpiRow,
    revenueChart,
    compareRevenueChart,
    pendingOrdersCount,
    readyForPickupOrdersCount,
    delayedOrdersCount,
    todayAppointmentsCount,
    lowStockCount,
    deliveryStatusCounts,
    recentOrdersList,
    pendingOrdersListRaw,
    pickupOrdersListRaw,
    delayedOrdersListRaw,
    lowStockInventoryList,
    topSKUsCurrent,
    topSKUsPrevious,
    topCustomersList,
    categorySalesList,
    todayAppointmentsRaw,
    recentActivitiesList,
    storesCountResult,
    customerBifurcation,
    stockSummary,
    salesReturnsAgg,
    salesReturnItemsAgg,
    retentionRate,
    recent10InvoicesWithItems,
  ] = await Promise.all([
    // 1. Primary Period SQL KPI Aggregate (zero full-row hydration)
    fetchPeriodKpiStatsSql(shopId, organizationId, startDate, endDate),

    // 2. Previous Period SQL KPI Aggregate (for growth badges / compare mode)
    needsPreviousWindow
      ? fetchPeriodKpiStatsSql(shopId, organizationId, prevStartDate, prevEndDate)
      : Promise.resolve({
          sales_invoices_count: 0,
          paid_count: 0,
          revenue: 0,
          collections: 0,
          active_customers_count: 0,
          balance_sum: 0,
        }),

    // 3. SQL Bucketed Revenue Chart
    fetchSqlRevenueChart(shopId, organizationId, effectiveChartTimeframe, startDate, endDate, todayMidnight, msInDay),

    // 4. Optional Comparison Revenue Chart
    isComparing
      ? fetchSqlRevenueChart(shopId, organizationId, effectiveChartTimeframe, prevStartDate, prevEndDate, todayMidnight, msInDay)
      : Promise.resolve(undefined),

    // 5. Pending Orders Count (Not delivered and not cancelled)
    db
      .select({ value: count() })
      .from(invoices)
      .where(
        and(
          shopCond(invoices.shopId, invoices.organizationId),
          ne(invoices.fulfillmentStatus, "DELIVERED"),
          ne(invoices.status, "CANCELLED")
        )
      ),

    // 6a. Ready for Pickup Orders Count (Marked READY or PROCESSING)
    db
      .select({ value: count() })
      .from(invoices)
      .where(
        and(
          shopCond(invoices.shopId, invoices.organizationId),
          or(eq(invoices.fulfillmentStatus, "READY"), eq(invoices.fulfillmentStatus, "PROCESSING")),
          ne(invoices.status, "CANCELLED")
        )
      ),

    // 6b. Delayed Orders Count (Estimated delivery < today and not delivered)
    db
      .select({ value: count() })
      .from(invoices)
      .where(
        and(
          shopCond(invoices.shopId, invoices.organizationId),
          ne(invoices.fulfillmentStatus, "DELIVERED"),
          ne(invoices.status, "CANCELLED"),
          sql`${invoices.estimatedDelivery} is not null`,
          lt(invoices.estimatedDelivery, nowStr)
        )
      ),

    // 6c. Today's Appointments Count
    db
      .select({ value: count() })
      .from(appointments)
      .where(
        and(
          shopCond(appointments.shopId, appointments.organizationId),
          gte(appointments.visitTime, todayMidnight),
          lt(appointments.visitTime, tomorrowMidnight),
          ne(appointments.status, "CANCELLED")
        )
      ),

    // 6. Low Stock Count
    db
      .select({ value: count() })
      .from(inventory)
      .where(
        and(
          shopCond(inventory.shopId, inventory.organizationId),
          eq(inventory.isActive, true),
          lte(inventory.quantity, inventory.minQuantity)
        )
      ),

    // 9. Delivery Status Counts
    db
      .select({
        status: invoices.status,
        fulfillmentStatus: invoices.fulfillmentStatus,
        estimatedDelivery: invoices.estimatedDelivery,
        count: count()
      })
      .from(invoices)
      .where(
        and(
          shopCond(invoices.shopId, invoices.organizationId),
          isNull(invoices.deletedAt),
          gte(invoices.createdAt, startDate),
          lte(invoices.createdAt, endDate)
        )
      )
      .groupBy(invoices.status, invoices.fulfillmentStatus, invoices.estimatedDelivery),

    // 10. Recent Orders List
    db
      .select({
        id: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        customerName: customers.fullName,
        customerPhone: customers.phone,
        total: invoices.total,
        amountPaid: invoices.amountPaid,
        status: invoices.status,
        fulfillmentStatus: invoices.fulfillmentStatus,
        estimatedDelivery: invoices.estimatedDelivery,
        createdAt: invoices.createdAt
      })
      .from(invoices)
      .leftJoin(customers, eq(invoices.customerId, customers.id))
      .where(shopCond(invoices.shopId, invoices.organizationId))
      .orderBy(desc(invoices.createdAt))
      .limit(8),

    // 11. Pending Orders Specific List
    db
      .select({
        id: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        customerName: customers.fullName,
        customerPhone: customers.phone,
        total: invoices.total,
        amountPaid: invoices.amountPaid,
        status: invoices.status,
        fulfillmentStatus: invoices.fulfillmentStatus,
        estimatedDelivery: invoices.estimatedDelivery,
        createdAt: invoices.createdAt
      })
      .from(invoices)
      .leftJoin(customers, eq(invoices.customerId, customers.id))
      .where(
        and(
          shopCond(invoices.shopId, invoices.organizationId),
          ne(invoices.fulfillmentStatus, "DELIVERED"),
          ne(invoices.status, "CANCELLED")
        )
      )
      .orderBy(desc(invoices.createdAt))
      .limit(15),

    // 12. Pickup Ready Orders Specific List
    db
      .select({
        id: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        customerName: customers.fullName,
        customerPhone: customers.phone,
        total: invoices.total,
        amountPaid: invoices.amountPaid,
        status: invoices.status,
        fulfillmentStatus: invoices.fulfillmentStatus,
        estimatedDelivery: invoices.estimatedDelivery,
        createdAt: invoices.createdAt
      })
      .from(invoices)
      .leftJoin(customers, eq(invoices.customerId, customers.id))
      .where(
        and(
          shopCond(invoices.shopId, invoices.organizationId),
          or(eq(invoices.fulfillmentStatus, "READY"), eq(invoices.fulfillmentStatus, "PROCESSING")),
          ne(invoices.status, "CANCELLED")
        )
      )
      .orderBy(desc(invoices.createdAt))
      .limit(15),

    // 13. Delayed Orders Specific List
    db
      .select({
        id: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        customerName: customers.fullName,
        customerPhone: customers.phone,
        total: invoices.total,
        amountPaid: invoices.amountPaid,
        status: invoices.status,
        fulfillmentStatus: invoices.fulfillmentStatus,
        estimatedDelivery: invoices.estimatedDelivery,
        createdAt: invoices.createdAt
      })
      .from(invoices)
      .leftJoin(customers, eq(invoices.customerId, customers.id))
      .where(
        and(
          shopCond(invoices.shopId, invoices.organizationId),
          ne(invoices.fulfillmentStatus, "DELIVERED"),
          ne(invoices.status, "CANCELLED"),
          sql`${invoices.estimatedDelivery} is not null`,
          lt(invoices.estimatedDelivery, nowStr)
        )
      )
      .orderBy(invoices.estimatedDelivery)
      .limit(15),

    // 14. Low Stock Inventory List
    db
      .select()
      .from(inventory)
      .where(
        and(
          shopCond(inventory.shopId, inventory.organizationId),
          eq(inventory.isActive, true),
          lte(inventory.quantity, inventory.minQuantity)
        )
      )
      .orderBy(inventory.quantity)
      .limit(8),

    // 15. Top SKUs Current
    db
      .select({
        inventoryId: invoiceItems.inventoryId,
        productName: inventory.name,
        sold: sum(invoiceItems.quantity)
      })
      .from(invoiceItems)
      .leftJoin(inventory, eq(invoiceItems.inventoryId, inventory.id))
      .where(
        and(
          shopCond(invoiceItems.shopId, invoiceItems.organizationId),
          gte(invoiceItems.createdAt, startDate),
          lte(invoiceItems.createdAt, endDate)
        )
      )
      .groupBy(invoiceItems.inventoryId, inventory.name)
      .orderBy(desc(sum(invoiceItems.quantity)))
      .limit(5),

    // 16. Top SKUs Previous
    needsPreviousWindow
      ? db
          .select({
            inventoryId: invoiceItems.inventoryId,
            sold: sum(invoiceItems.quantity)
          })
          .from(invoiceItems)
          .where(
            and(
              shopCond(invoiceItems.shopId, invoiceItems.organizationId),
              gte(invoiceItems.createdAt, prevStartDate),
              lt(invoiceItems.createdAt, prevEndDate)
            )
          )
          .groupBy(invoiceItems.inventoryId)
      : Promise.resolve([]),

    // 17. Top Customers (VIP Patients)
    db
      .select({
        id: customers.id,
        name: customers.fullName,
        phone: customers.phone,
        totalSpent: sum(invoices.total),
        ordersCount: count(invoices.id),
        lastVisitDate: sql<Date | string>`max(${invoices.createdAt}) filter (where ${invoices.createdAt} <= NOW())`,
      })
      .from(invoices)
      .leftJoin(customers, eq(invoices.customerId, customers.id))
      .where(
        and(
          shopCond(invoices.shopId, invoices.organizationId),
          eq(invoices.status, "PAID"),
          isNull(invoices.deletedAt),
          gte(invoices.createdAt, startDate),
          lte(invoices.createdAt, endDate)
        )
      )
      .groupBy(customers.id, customers.fullName, customers.phone)
      .orderBy(desc(sum(invoices.total)))
      .limit(5),

    // 18. Category Sales Distribution
    db
      .select({
        category: inventory.category,
        quantity: sum(invoiceItems.quantity),
        revenue: sum(sql`${invoiceItems.unitPrice} * ${invoiceItems.quantity}`),
      })
      .from(invoiceItems)
      .leftJoin(inventory, eq(invoiceItems.inventoryId, inventory.id))
      .where(
        and(
          shopCond(invoiceItems.shopId, invoiceItems.organizationId),
          gte(invoiceItems.createdAt, startDate),
          lte(invoiceItems.createdAt, endDate)
        )
      )
      .groupBy(inventory.category),

    // 19. Today's Appointments List
    db
      .select()
      .from(appointments)
      .where(
        and(
          shopCond(appointments.shopId, appointments.organizationId),
          gte(appointments.visitTime, todayMidnight),
          lt(appointments.visitTime, tomorrowMidnight)
        )
      )
      .orderBy(appointments.visitTime)
      .limit(20),

    // 20. Recent Activities Feed
    getShopRecentActivities(shopId, organizationId, 25),

    // 24. Stores count in organization
    organizationId
      ? db
          .select({ val: count() })
          .from(shops)
          .where(and(eq(shops.organizationId, organizationId), eq(shops.isActive, true)))
      : Promise.resolve([{ val: 1 }]),

    // 25. Customer Bifurcation SQL CTE (1 row)
    fetchCustomerBifurcationSql(shopId, organizationId, startDate, endDate),

    // 26. Active Inventory Valuation & Dead Stock SQL (few summary rows)
    fetchStockSummarySql(shopId, organizationId, ninetyDaysCutoff),

    // 27. Sales Returns count in period
    db
      .select({ val: count() })
      .from(salesReturns)
      .where(
        and(
          shopCond(salesReturns.shopId, salesReturns.organizationId),
          gte(salesReturns.createdAt, startDate),
          lte(salesReturns.createdAt, endDate),
          ne(salesReturns.status, "CANCELLED")
        )
      ),

    // 28. Sales Return Items sum in period
    db
      .select({ val: sum(salesReturnItems.quantityReturned) })
      .from(salesReturnItems)
      .where(
        and(
          shopCond(salesReturnItems.shopId, salesReturnItems.organizationId),
          gte(salesReturnItems.createdAt, startDate),
          lte(salesReturnItems.createdAt, endDate)
        )
      ),

    // 29. Retention Rate SQL CTE (1 row)
    fetchRetentionRateSql(shopId, organizationId, startDate, endDate),

    // 32. Recent Invoices with items (for Recent Transactions high-density table)
    db
      .select({
        id: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        total: invoices.total,
        amountPaid: invoices.amountPaid,
        status: invoices.status,
        createdAt: invoices.createdAt,
        customerName: customers.fullName,
        itemDescription: invoiceItems.description,
        itemQuantity: invoiceItems.quantity,
      })
      .from(invoices)
      .leftJoin(customers, eq(invoices.customerId, customers.id))
      .leftJoin(invoiceItems, eq(invoices.id, invoiceItems.invoiceId))
      .where(
        and(
          shopCond(invoices.shopId, invoices.organizationId),
          ne(invoices.status, "CANCELLED")
        )
      )
      .orderBy(desc(invoices.createdAt))
      .limit(30)
  ]);

  // Primary KPIs calculations (Computed directly via SQL aggregates)
  const revenueVal = Number(periodKpiRow.revenue || 0);
  const pendingOrdersVal = pendingOrdersCount[0]?.value || 0;
  const readyForPickupOrdersVal = readyForPickupOrdersCount[0]?.value || 0;
  const delayedOrdersVal = delayedOrdersCount[0]?.value || 0;
  const appointmentsTodayVal = todayAppointmentsCount[0]?.value || 0;
  const lowStockVal = lowStockCount[0]?.value || 0;
  const pendingPaymentsVal = Number(periodKpiRow.balance_sum || 0);

  // Helper for growth calculation
  const calcGrowth = (curr: number, prev: number) => {
    if (prev <= 0) return curr > 0 ? 100 : 0;
    return Math.round(((curr - prev) / prev) * 100);
  };

  // Optical KPI calculations & growth rates
  const prevRevenueVal = Number(prevPeriodKpiRow.revenue || 0);
  const revenueGrowth = calcGrowth(revenueVal, prevRevenueVal);

  const salesInvoicesCount = Number(periodKpiRow.sales_invoices_count || 0);
  const prevSalesInvoicesCount = Number(prevPeriodKpiRow.sales_invoices_count || 0);
  const salesInvoicesGrowth = calcGrowth(salesInvoicesCount, prevSalesInvoicesCount);

  const collectionsVal = Number(periodKpiRow.collections || 0);
  const accountsReceivableVal = pendingPaymentsVal;
  const prevAccountsReceivable = Number(prevPeriodKpiRow.balance_sum || 0);
  const accountsReceivableGrowth = calcGrowth(accountsReceivableVal, prevAccountsReceivable);

  const activeCustomersCount = Number(periodKpiRow.active_customers_count || 0);
  const prevActiveCustomersCount = Number(prevPeriodKpiRow.active_customers_count || 0);
  const activeCustomersGrowth = calcGrowth(activeCustomersCount, prevActiveCustomersCount);

  const totalStoresCount = Number(storesCountResult[0]?.val || 1);
  const totalStoresGrowth = 0;

  const paidInvoicesCount = Number(periodKpiRow.paid_count || 0);

  const opticalKPIs: OpticalDashboardKPIs = {
    revenue: revenueVal,
    collections: collectionsVal,
    pendingOrders: pendingOrdersVal,
    readyForPickupOrders: readyForPickupOrdersVal,
    delayedOrders: delayedOrdersVal,
    appointmentsToday: appointmentsTodayVal,
    lowStockAlerts: lowStockVal,
    pendingPayments: pendingPaymentsVal,
    totalOrdersCount: salesInvoicesCount,
    avgOrderValue: salesInvoicesCount > 0 ? revenueVal / salesInvoicesCount : 0,
    paidInvoicesCount,
    patientVisitsCount: appointmentsTodayVal,
    revenueGrowth,
    salesInvoicesCount,
    salesInvoicesGrowth,
    accountsReceivable: accountsReceivableVal,
    accountsReceivableGrowth,
    activeCustomersCount,
    activeCustomersGrowth,
    totalStoresCount,
    totalStoresGrowth,
  };

  // Dead Stock & Stock Valuation from SQL push-down
  const { deadStock, stockValuation } = stockSummary;

  // Return Rate from SQL counts
  const totalSalesCount = salesInvoicesCount;
  const returnedItemsCount =
    Number(salesReturnItemsAgg[0]?.val || 0) || Number(salesReturnsAgg[0]?.val || 0);
  const returnRatePercent =
    totalSalesCount > 0 ? Math.round((returnedItemsCount / totalSalesCount) * 100) : 0;
  const returnRate: ReturnRateData = {
    totalSales: totalSalesCount,
    returnedItems: returnedItemsCount,
    returnRatePercent,
  };

  // Sales Bifurcation via single SQL GROUPING SETS query
  const salesBifurcation = await fetchSalesBifurcationSql(
    shopId,
    organizationId,
    startDate,
    endDate,
    revenueVal
  );

  // Low Stock Alerts Summary (already filtered isActive = true & quantity <= minQuantity)
  const lowStockAlertItems: LowStockAlertItem[] = lowStockInventoryList
    .slice(0, 5)
    .map((i) => ({
      id: i.id,
      name: i.name,
      quantity: i.quantity,
      minQuantity: i.minQuantity,
      category: i.category || undefined,
      sku: i.sku || undefined,
    }));

  const lowStockSummary: LowStockSummaryData = {
    lowStockCount: lowStockVal,
    items: lowStockAlertItems,
  };

  // Recent Transactions
  const invoiceItemsSummaryMap = new Map<string, string[]>();
  const invoiceRowMap = new Map<string, any>();

  recent10InvoicesWithItems.forEach((row) => {
    if (!invoiceRowMap.has(row.id)) {
      invoiceRowMap.set(row.id, row);
    }
    if (row.itemDescription) {
      const list = invoiceItemsSummaryMap.get(row.id) || [];
      const itemText = `${row.itemQuantity || 1} × ${row.itemDescription}`;
      if (!list.includes(itemText)) {
        list.push(itemText);
      }
      invoiceItemsSummaryMap.set(row.id, list);
    }
  });

  const recentTransactions: RecentTransactionItem[] = Array.from(invoiceRowMap.values())
    .slice(0, 6)
    .map((inv) => {
      const items = invoiceItemsSummaryMap.get(inv.id) || ["1 × Optical Purchase"];
      const itemsSummary = items.slice(0, 2).join(", ") + (items.length > 2 ? ` (+${items.length - 2} more)` : "");
      const d = inv.createdAt ? new Date(inv.createdAt) : new Date();

      return {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber || inv.id,
        customerName: inv.customerName || "Walk-in Customer",
        itemsSummary,
        amount: Number(inv.total || 0),
        status: inv.status as any,
        dateFormatted: d.toLocaleDateString("en-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          hour12: true,
        }),
        rawDate: d.toISOString(),
      };
    });

  let compareKPIs: DashboardKPIs | undefined = undefined;

  if (isComparing) {
    const compRevenueVal = Number(prevPeriodKpiRow.revenue || 0);
    const compPendingPaymentsVal = Number(prevPeriodKpiRow.balance_sum || 0);
    const compTotalCount = Number(prevPeriodKpiRow.sales_invoices_count || 0);
    const compPaidCount = Number(prevPeriodKpiRow.paid_count || 0);
    const compAvgOrder = compTotalCount > 0 ? compRevenueVal / compTotalCount : 0;

    compareKPIs = {
      revenue: compRevenueVal,
      collections: Number(prevPeriodKpiRow.collections || 0),
      pendingOrders: pendingOrdersVal,
      readyForPickupOrders: readyForPickupOrdersVal,
      delayedOrders: delayedOrdersVal,
      appointmentsToday: appointmentsTodayVal,
      lowStockAlerts: lowStockVal,
      pendingPayments: compPendingPaymentsVal,
      totalOrdersCount: compTotalCount,
      avgOrderValue: compAvgOrder,
      paidInvoicesCount: compPaidCount,
      patientVisitsCount: appointmentsTodayVal,
    };
  }

  // Delivery Performance
  let totalInvoices = 0;
  let cancelledCount = 0;
  let delayedCount = 0;
  let onTimeCount = 0;

  deliveryStatusCounts.forEach((item) => {
    const itemCount = item.count;
    totalInvoices += itemCount;

    if (item.status === "CANCELLED") {
      cancelledCount += itemCount;
    } else if (
      item.fulfillmentStatus !== "DELIVERED" &&
      item.estimatedDelivery &&
      item.estimatedDelivery < nowStr
    ) {
      delayedCount += itemCount;
    } else {
      onTimeCount += itemCount;
    }
  });

  const deliveryPerformance: DeliveryPerformance = {
    onTime: totalInvoices > 0 ? Math.round((onTimeCount / totalInvoices) * 100) : 100,
    delayed: totalInvoices > 0 ? Math.round((delayedCount / totalInvoices) * 100) : 0,
    cancelled: totalInvoices > 0 ? Math.round((cancelledCount / totalInvoices) * 100) : 0,
  };

  const sumPct = deliveryPerformance.onTime + deliveryPerformance.delayed + deliveryPerformance.cancelled;
  if (totalInvoices > 0 && sumPct !== 100) {
    deliveryPerformance.onTime += 100 - sumPct;
  }

  // Priority Actions
  const priorityActions: PriorityAction[] = [];

  const criticalLowStockItem = lowStockInventoryList.find((item) => item.quantity <= item.minQuantity);
  if (criticalLowStockItem) {
    priorityActions.push({
      id: "action-stock",
      description: `Replenish ${criticalLowStockItem.name} (Stock: ${criticalLowStockItem.quantity} units)`,
      actionLabel: "Order Now",
      actionHref: "/shop/inventory",
      type: "stock",
    });
  }

  if (delayedOrdersVal > 0) {
    priorityActions.push({
      id: "action-delayed",
      description: `Review ${delayedOrdersVal} Delayed Order${delayedOrdersVal > 1 ? "s" : ""}`,
      actionLabel: "View Details",
      actionHref: "/shop/orders",
      type: "delivery",
    });
  }

  // Order Mapper Helper
  const mapOrderRow = (o: any): RecentOrder => {
    let paymentStatus: "PAID" | "PENDING" | "PARTIALLY_PAID" | "CANCELLED" = "PENDING";
    if (o.status === "PAID") {
      paymentStatus = "PAID";
    } else if (o.status === "CANCELLED") {
      paymentStatus = "CANCELLED";
    } else if (o.status === "PENDING") {
      const paidAmt = Number(o.amountPaid || 0);
      paymentStatus = paidAmt > 0 ? "PARTIALLY_PAID" : "PENDING";
    }
    return {
      id: o.invoiceNumber || o.id,
      invoiceNumber: o.invoiceNumber,
      customerName: o.customerName || "Walk-in Patient",
      customerPhone: o.customerPhone || undefined,
      amount: Number(o.total || 0),
      status: paymentStatus,
      fulfillmentStatus: o.fulfillmentStatus || undefined,
      dateStr: o.createdAt ? new Date(o.createdAt).toLocaleDateString() : undefined,
      estimatedDelivery: o.estimatedDelivery || undefined,
    };
  };

  const recentOrders: RecentOrder[] = recentOrdersList.map(mapOrderRow);
  const pendingOrders: RecentOrder[] = pendingOrdersListRaw.map(mapOrderRow);
  const pickupOrders: RecentOrder[] = pickupOrdersListRaw.map(mapOrderRow);
  const delayedOrders: RecentOrder[] = delayedOrdersListRaw.map(mapOrderRow);

  // Stock Alerts mapping
  const stockAlerts: StockAlert[] = lowStockInventoryList.map((item) => ({
    id: item.id,
    name: item.name,
    units: item.quantity,
    sku: item.sku || undefined,
    status: item.quantity === 0 ? "OUT_OF_STOCK" : item.quantity <= item.minQuantity ? "LOW_STOCK" : "IN_STOCK",
  }));

  // Top SKUs mapping
  const topSKUs: TopSKU[] = topSKUsCurrent.map((item) => {
    const prev = topSKUsPrevious.find((p) => p.inventoryId === item.inventoryId);
    const soldCurrent = Number(item.sold || 0);
    const soldPrevious = Number(prev?.sold || 0);

    let growthPercent = 0;
    if (soldPrevious > 0) {
      growthPercent = Math.round(((soldCurrent - soldPrevious) / soldPrevious) * 100);
    } else if (soldCurrent > 0) {
      growthPercent = 100;
    }

    return {
      id: item.inventoryId || "unknown",
      productName: item.productName || "Product",
      sold: soldCurrent,
      growthPercent,
      timeframe: periodALabel,
    };
  });

  // Top Customers mapping
  const topCustomers: TopCustomer[] = topCustomersList.map((c: any) => ({
    id: c.id || "unknown",
    name: c.name || "Walk-in Patient",
    phone: c.phone || "N/A",
    totalSpent: Number(c.totalSpent || 0),
    ordersCount: Number(c.ordersCount || 0),
    lastVisitDate: c.lastVisitDate
      ? new Date(c.lastVisitDate).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
        })
      : "N/A",
  }));

  // Category Sales mapping
  const categorySales: CategorySalesItem[] = categorySalesList.map((cat: any) => ({
    category: cat.category || "GENERAL",
    quantity: Number(cat.quantity || 0),
    revenue: Number(cat.revenue || 0),
  }));

  // Appointments mapping
  const todayAppointments: AppointmentItem[] = todayAppointmentsRaw.map((app) => ({
    id: app.id,
    customerName: app.customerName,
    customerPhone: app.customerPhone,
    visitTime: new Date(app.visitTime).toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }),
    rawVisitTime: app.visitTime.toISOString(),
    purposeOfVisit: app.purposeOfVisit,
    status: app.status as any,
    notes: app.additionalNotes,
  }));

  return {
    kpis: opticalKPIs,
    opticalKPIs,
    customerBifurcation,
    deadStock,
    stockValuation,
    returnRate,
    salesBifurcation,
    retentionRate,
    recentTransactions,
    lowStockSummary,
    revenueChart,
    compareRevenueChart,
    compareKPIs,
    periodALabel,
    periodBLabel,
    compareLabel,
    priorityActions,
    deliveryPerformance,
    deliveryCounts: { onTimeCount, delayedCount, cancelledCount },
    allTimeMeta,
    recentOrders,
    pendingOrders,
    pickupOrders,
    delayedOrders,
    stockAlerts,
    topSKUs,
    topCustomers,
    categorySales,
    appointments: todayAppointments,
    todayAppointments,
    recentActivities: recentActivitiesList,
  };
}

/**
 * Aggregates store-wide recent activity across Invoices, Purchases, Returns, Stock, Appointments, and Communications
 */
export async function getShopRecentActivities(
  shopId: string,
  organizationId?: string,
  limit = 25
): Promise<RecentActivityItem[]> {
  const shopCond = (shopCol: any, orgCol: any) => {
    if (shopId === "all" && organizationId) {
      return eq(orgCol, organizationId);
    }
    return eq(shopCol, shopId);
  };

  const activities: RecentActivityItem[] = [];

  try {
    const [recentInvoices, recentPurchases, recentReturns, recentMovements, recentAppointments, recentWhatsApp] =
      await Promise.allSettled([
        // 1. Invoices
        db
          .select({
            id: invoices.id,
            invoiceNumber: invoices.invoiceNumber,
            total: invoices.total,
            status: invoices.status,
            fulfillmentStatus: invoices.fulfillmentStatus,
            createdAt: invoices.createdAt,
            customerName: customers.fullName,
          })
          .from(invoices)
          .leftJoin(customers, eq(invoices.customerId, customers.id))
          .where(shopCond(invoices.shopId, invoices.organizationId))
          .orderBy(desc(invoices.createdAt))
          .limit(10),

        // 2. Purchases
        db
          .select({
            id: purchaseOrders.id,
            purchaseNumber: purchaseOrders.purchaseNumber,
            vendorName: purchaseOrders.vendorName,
            totalNetPurchase: purchaseOrders.totalNetPurchase,
            totalQuantity: purchaseOrders.totalQuantity,
            status: purchaseOrders.status,
            createdAt: purchaseOrders.createdAt,
          })
          .from(purchaseOrders)
          .where(shopCond(purchaseOrders.shopId, purchaseOrders.organizationId))
          .orderBy(desc(purchaseOrders.createdAt))
          .limit(10),

        // 3. Sales Returns
        db
          .select({
            id: salesReturns.id,
            returnNumber: salesReturns.returnNumber,
            totalRefundAmount: salesReturns.totalRefundAmount,
            refundMethod: salesReturns.refundMethod,
            returnType: salesReturns.returnType,
            status: salesReturns.status,
            createdAt: salesReturns.createdAt,
          })
          .from(salesReturns)
          .where(shopCond(salesReturns.shopId, salesReturns.organizationId))
          .orderBy(desc(salesReturns.createdAt))
          .limit(10),

        // 4. Stock Movements
        db
          .select({
            id: stockMovements.id,
            movementType: stockMovements.movementType,
            quantityChange: stockMovements.quantityChange,
            balanceAfter: stockMovements.balanceAfter,
            referenceNumber: stockMovements.referenceNumber,
            vendorParty: stockMovements.vendorParty,
            createdAt: stockMovements.createdAt,
            inventoryName: inventory.name,
            brand: inventory.brand,
          })
          .from(stockMovements)
          .leftJoin(inventory, eq(stockMovements.inventoryId, inventory.id))
          .where(shopCond(stockMovements.shopId, stockMovements.organizationId))
          .orderBy(desc(stockMovements.createdAt))
          .limit(10),

        // 5. Appointments
        db
          .select({
            id: appointments.id,
            customerName: appointments.customerName,
            customerPhone: appointments.customerPhone,
            visitTime: appointments.visitTime,
            purposeOfVisit: appointments.purposeOfVisit,
            status: appointments.status,
            createdAt: appointments.createdAt,
          })
          .from(appointments)
          .where(shopCond(appointments.shopId, appointments.organizationId))
          .orderBy(desc(appointments.createdAt))
          .limit(10),

        // 6. WhatsApp Dispatches
        db
          .select({
            id: whatsappDispatchQueue.id,
            recipientPhone: whatsappDispatchQueue.recipientPhone,
            recipientName: whatsappDispatchQueue.recipientName,
            templateKey: whatsappDispatchQueue.templateKey,
            status: whatsappDispatchQueue.status,
            createdAt: whatsappDispatchQueue.createdAt,
          })
          .from(whatsappDispatchQueue)
          .where(shopCond(whatsappDispatchQueue.shopId, whatsappDispatchQueue.organizationId))
          .orderBy(desc(whatsappDispatchQueue.createdAt))
          .limit(10),
      ]);

    // Map Invoices
    if (recentInvoices.status === "fulfilled" && recentInvoices.value) {
      for (const inv of recentInvoices.value) {
        const isPaid = inv.status === "PAID";
        const isCancelled = inv.status === "CANCELLED";
        activities.push({
          id: `inv-${inv.id}`,
          type: "INVOICE",
          action: isCancelled ? "Invoice Cancelled" : isPaid ? "Invoice Generated & Paid" : "Invoice Created",
          title: `Invoice #${inv.invoiceNumber}`,
          subtitle: `Patient: ${inv.customerName || "Walk-in"} • ₹${parseFloat(inv.total || "0").toLocaleString("en-IN")}`,
          timestamp: inv.createdAt.toISOString(),
          amount: parseFloat(inv.total || "0"),
          status: inv.status,
          badgeVariant: isCancelled ? "danger" : isPaid ? "success" : "info",
          actionHref: `/shop/orders`,
          partyName: inv.customerName || "Walk-in Patient",
        });
      }
    }

    // Map Purchases
    if (recentPurchases.status === "fulfilled" && recentPurchases.value) {
      for (const po of recentPurchases.value) {
        activities.push({
          id: `po-${po.id}`,
          type: "PURCHASE",
          action: po.status === "COMPLETED" ? "Inward Stock Received" : "Purchase Draft Created",
          title: `Purchase #${po.purchaseNumber}`,
          subtitle: `Vendor: ${po.vendorName || "Supplier"} • ${po.totalQuantity || 0} items (₹${parseFloat(po.totalNetPurchase || "0").toLocaleString("en-IN")})`,
          timestamp: po.createdAt.toISOString(),
          amount: parseFloat(po.totalNetPurchase || "0"),
          status: po.status,
          badgeVariant: po.status === "COMPLETED" ? "success" : "neutral",
          actionHref: `/shop/purchases`,
          partyName: po.vendorName || "Vendor",
        });
      }
    }

    // Map Returns
    if (recentReturns.status === "fulfilled" && recentReturns.value) {
      for (const ret of recentReturns.value) {
        activities.push({
          id: `ret-${ret.id}`,
          type: "RETURN",
          action: "Sales Return Processed",
          title: `Return #${ret.returnNumber}`,
          subtitle: `Refund: ₹${parseFloat(ret.totalRefundAmount || "0").toLocaleString("en-IN")} • ${ret.refundMethod || ret.returnType || "Store Credit"}`,
          timestamp: ret.createdAt.toISOString(),
          amount: parseFloat(ret.totalRefundAmount || "0"),
          status: ret.status,
          badgeVariant: "warning",
          actionHref: `/shop/returns`,
        });
      }
    }

    // Map Stock Movements
    if (recentMovements.status === "fulfilled" && recentMovements.value) {
      for (const m of recentMovements.value) {
        const isPositive = m.quantityChange > 0;
        activities.push({
          id: `sm-${m.id}`,
          type: "STOCK",
          action:
            m.movementType === "STOCK_IN"
              ? "Stock Inward Added"
              : m.movementType === "RETURN"
              ? "Restocked From Return"
              : m.movementType === "ADJUSTMENT"
              ? "Inventory Adjusted"
              : "Stock Dispatched",
          title: `${m.inventoryName || "Inventory Item"}`,
          subtitle: `Qty: ${isPositive ? `+${m.quantityChange}` : m.quantityChange} • Balance: ${m.balanceAfter}${m.vendorParty ? ` • Ref: ${m.vendorParty}` : ""}`,
          timestamp: m.createdAt.toISOString(),
          status: m.movementType,
          badgeVariant: isPositive ? "success" : "neutral",
          actionHref: `/shop/inventory`,
        });
      }
    }

    // Map Appointments
    if (recentAppointments.status === "fulfilled" && recentAppointments.value) {
      for (const app of recentAppointments.value) {
        const isCompleted = app.status === "COMPLETED";
        const isCancelled = app.status === "CANCELLED";
        activities.push({
          id: `app-${app.id}`,
          type: "APPOINTMENT",
          action:
            isCompleted
              ? "Patient Visit Completed"
              : isCancelled
              ? "Appointment Cancelled"
              : "Appointment Scheduled",
          title: app.customerName,
          subtitle: `${app.purposeOfVisit || "Consultation"} • ${new Date(app.visitTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`,
          timestamp: app.createdAt.toISOString(),
          status: app.status,
          badgeVariant: isCompleted ? "success" : isCancelled ? "danger" : "info",
          actionHref: `/shop/appointments`,
          partyName: app.customerName,
        });
      }
    }

    // Map WhatsApp Dispatches
    if (recentWhatsApp.status === "fulfilled" && recentWhatsApp.value) {
      for (const wa of recentWhatsApp.value) {
        activities.push({
          id: `wa-${wa.id}`,
          type: "COMMUNICATION",
          action:
            wa.status === "DELIVERED" || wa.status === "SENT"
              ? "WhatsApp Alert Delivered"
              : "WhatsApp Notification Queued",
          title: `WhatsApp: ${wa.recipientName || wa.recipientPhone}`,
          subtitle: `Template: ${wa.templateKey || "Invoice Alert"} • ${wa.status}`,
          timestamp: wa.createdAt.toISOString(),
          status: wa.status,
          badgeVariant: wa.status === "DELIVERED" || wa.status === "SENT" ? "success" : "info",
          actionHref: `/shop/settings?tab=whatsapp`,
          partyName: wa.recipientName || wa.recipientPhone,
        });
      }
    }
  } catch (err) {
    console.error("[getShopRecentActivities] Error aggregating activities:", err);
  }

  // Sort newest first
  activities.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  return activities.slice(0, limit);
}

// Granularity date range parser helper
function parseGranularityPeriod(granularity: string, periodVal: string): { startDate: Date; endDate: Date; label: string } {
  const now = new Date();

  if (granularity === "day") {
    const d = new Date(periodVal);
    const startDate = new Date(d.setHours(0, 0, 0, 0));
    const endDate = new Date(d.setHours(23, 59, 59, 999));
    const label = startDate.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    return { startDate, endDate, label };
  }

  if (granularity === "week") {
    // periodVal format: "2026-W29"
    const parts = periodVal.split("-W");
    const year = parseInt(parts[0], 10) || now.getFullYear();
    const weekNum = parseInt(parts[1], 10) || 1;

    // ISO week 1 starts on the Monday before or on Jan 4
    const simple = new Date(year, 0, 1 + (weekNum - 1) * 7);
    const dow = simple.getDay();
    const ISOweekStart = simple;
    if (dow <= 4)
      ISOweekStart.setDate(simple.getDate() - simple.getDay() + 1);
    else
      ISOweekStart.setDate(simple.getDate() + (8 - simple.getDay()));

    const startDate = new Date(ISOweekStart.setHours(0, 0, 0, 0));
    const endDate = new Date(startDate.getTime() + 6 * 24 * 60 * 60 * 1000);
    endDate.setHours(23, 59, 59, 999);

    const label = `W${weekNum} (${startDate.toLocaleDateString("en-US", { month: "short", day: "numeric" })} - ${endDate.toLocaleDateString("en-US", { month: "short", day: "numeric" })})`;
    return { startDate, endDate, label };
  }

  if (granularity === "month") {
    // periodVal format: "2026-07"
    const parts = periodVal.split("-");
    const year = parseInt(parts[0], 10) || now.getFullYear();
    const monthIndex = (parseInt(parts[1], 10) || 1) - 1;

    const startDate = new Date(year, monthIndex, 1, 0, 0, 0, 0);
    const endDate = new Date(year, monthIndex + 1, 0, 23, 59, 59, 999);
    const label = startDate.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    return { startDate, endDate, label };
  }

  if (granularity === "quarter") {
    // periodVal format: "2026-Q3"
    const parts = periodVal.split("-Q");
    const year = parseInt(parts[0], 10) || now.getFullYear();
    const qNum = parseInt(parts[1], 10) || 1;

    const startMonth = (qNum - 1) * 3;
    const startDate = new Date(year, startMonth, 1, 0, 0, 0, 0);
    const endDate = new Date(year, startMonth + 3, 0, 23, 59, 59, 999);
    const label = `Q${qNum} ${year}`;
    return { startDate, endDate, label };
  }

  if (granularity === "year") {
    const year = parseInt(periodVal, 10) || now.getFullYear();
    const startDate = new Date(year, 0, 1, 0, 0, 0, 0);
    const endDate = new Date(year, 11, 31, 23, 59, 59, 999);
    const label = `${year}`;
    return { startDate, endDate, label };
  }

  // Fallback
  return {
    startDate: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000),
    endDate: now,
    label: "Current Period"
  };
}
