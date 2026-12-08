"use server";

import { sanitizeCSVValue } from "@/lib/csv-security";

import { db } from "@/lib/drizzle";
import { orders, invoices, customers, invoiceItems, inventory, shops, receipts, orderEditHistory, profiles, prescriptions, lensFittings } from "@/db/schema";
import { eq, ne, and, or, ilike, sql, desc, inArray, lte, lt, gt, gte, isNull } from "drizzle-orm";
import { resolveOrderPrescriptionPair } from "@/lib/prescription-helpers";
import { deriveLensFittingStageMeta } from "@/lib/lens-fitting-utils";

export interface OrderDashboardKPIs {
  totalOrders: number;
  totalOrdersMoM: string; // e.g. "+12%"
  deliveredOrders: number;
  completionRate: number; // e.g. 92
  pendingOrders: number;
  criticalPending: number;
  delayedOrders: number;
  criticalDelayed: number;
}

export interface SKUDetail {
  description: string;
  quantity: number;
  category: string | null;
  sku: string | null;
  brand?: string | null;
}

export interface LensFittingSummary {
  id: string;
  jobCardNumber: string;
  stageLabel: string;
  stageTone: "emerald" | "blue" | "indigo" | "amber" | "rose" | "slate";
  dealerName?: string | null;
  isReady: boolean;
  isDelivered: boolean;
  isCancelled: boolean;
}

export interface ReceiptItem {
  id: string;
  receiptNumber: string;
  amountPaid: string;
  balanceDue: string;
  paymentMethod: string;
  createdAt: Date;
}

export interface OrderItem {
  id: string;
  orderNumber: string;
  invoiceId: string;
  invoiceNumber: string;
  createdAt: Date;
  total: string;
  amountPaid: string;
  balanceDue: string;
  paymentMethod: string | null;
  status?: string;
  fulfillmentStatus: string;
  estimatedDelivery: string | null;
  isRescheduled: boolean;
  customerId: string;
  customerName: string;
  customerPhone?: string | null;
  customerEmail?: string | null;
  skus: SKUDetail[];
  categoryText?: string; // e.g. "Progressive Lens Fitting" or "Spectacles Order"
  receiptId?: string | null;
  receipts?: ReceiptItem[];
  hasPrescription?: boolean;
  rxNumber?: string | null;
  lensFitting?: LensFittingSummary | null;
  isOfflinePending?: boolean;
  syncStatus?: "PENDING" | "SYNCING" | "SYNCED" | "FAILED";
  syncError?: string | null;
  queueId?: string;
  shopId?: string;
  shopName?: string | null;
}

export interface PriorityReminder {
  id: string; // invoiceId
  type: "payment" | "delivery";
  title: string;
  subtext: string;
  amount?: string;
  customerName: string;
  orderNumber?: string;
  invoiceNumber?: string;
}

/**
 * Fetch all analytics and paginated orders for the dashboard.
 */
export type TimeframeType = "24h" | "yesterday" | "7d" | "30d" | "90d" | "12m" | "ytd" | "all";

export type OrderFulfillmentFilterType =
  | "ALL"
  | "DELIVERED"
  | "PENDING"
  | "DELAYED"
  | "READY"
  | "PROCESSING"
  | "ON_HOLD";

export type OrderPaymentTabType = "ALL" | "PAID" | "PARTIALLY_PAID" | "UNPAID";

export async function buildOrderFilters(params: {
  shopId: string;
  tab?: OrderPaymentTabType | string;
  search?: string;
  timeframe?: TimeframeType | string;
  filter?: OrderFulfillmentFilterType | string;
  paymentMethod?: string;
  hasDues?: boolean | string;
}) {
  const {
    shopId,
    tab = "ALL",
    search = "",
    timeframe = "30d",
    filter = "ALL",
    paymentMethod,
    hasDues,
  } = params;

  // Dynamic Date-Range calculations
  const nowTime = Date.now();
  const msInDay = 24 * 60 * 60 * 1000;

  let currentStart = 0;
  let currentEnd = nowTime;
  let previousStart = 0;
  let previousEnd = 0;

  if (timeframe === "24h") {
    // Today calendar day (from midnight today local/system time)
    const todayMidnight = new Date();
    todayMidnight.setHours(0, 0, 0, 0);
    currentStart = todayMidnight.getTime();
    
    previousStart = todayMidnight.getTime() - msInDay;
    previousEnd = todayMidnight.getTime();
  } else if (timeframe === "yesterday") {
    // Yesterday calendar day
    const todayMidnight = new Date();
    todayMidnight.setHours(0, 0, 0, 0);
    currentStart = todayMidnight.getTime() - msInDay;
    currentEnd = todayMidnight.getTime();

    previousStart = todayMidnight.getTime() - 2 * msInDay;
    previousEnd = todayMidnight.getTime() - msInDay;
  } else if (timeframe === "7d") {
    currentStart = nowTime - 7 * msInDay;
    previousStart = nowTime - 14 * msInDay;
    previousEnd = currentStart;
  } else if (timeframe === "30d") {
    currentStart = nowTime - 30 * msInDay;
    previousStart = nowTime - 60 * msInDay;
    previousEnd = currentStart;
  } else if (timeframe === "90d") {
    currentStart = nowTime - 90 * msInDay;
    previousStart = nowTime - 180 * msInDay;
    previousEnd = currentStart;
  } else if (timeframe === "12m") {
    currentStart = nowTime - 365 * msInDay;
    previousStart = nowTime - 730 * msInDay;
    previousEnd = currentStart;
  } else if (timeframe === "ytd") {
    const currentYear = new Date().getFullYear();
    currentStart = new Date(currentYear, 0, 1).getTime();
    
    previousStart = new Date(currentYear - 1, 0, 1).getTime();
    const lastYearSameTime = new Date();
    lastYearSameTime.setFullYear(currentYear - 1);
    previousEnd = lastYearSameTime.getTime();
  } else {
    // "all" - MoM trend (current calendar month vs previous calendar month)
    const today = new Date();
    const currentMonthStart = new Date(today.getFullYear(), today.getMonth(), 1).getTime();
    const previousMonthStart = new Date(today.getFullYear(), today.getMonth() - 1, 1).getTime();
    currentStart = 0;
    previousStart = previousMonthStart;
    previousEnd = currentMonthStart;
  }

  // 2. Build where clause filters for queries
  const filters = [
    eq(invoices.shopId, shopId),
    isNull(invoices.deletedAt),
    sql`(${orders.deletedAt} IS NULL OR ${orders.id} IS NULL)`,
  ];

  const cleanSearch = (search || "").trim().replace(/^#/, "");

  // If search is active with default 30d timeframe, allow searching all-time orders so older records can be found immediately
  const isSearchActive = cleanSearch.length > 0;
  const shouldApplyTimeframe = !isSearchActive || timeframe !== "30d";

  if (shouldApplyTimeframe) {
    if (currentStart > 0) {
      const startIso = new Date(currentStart).toISOString();
      filters.push(sql`${invoices.createdAt} >= ${startIso}::timestamptz`);
    }
    if (currentEnd < nowTime) {
      const endIso = new Date(currentEnd).toISOString();
      filters.push(sql`${invoices.createdAt} <= ${endIso}::timestamptz`);
    }
  }

  const upperTab = (tab || "ALL").toUpperCase();
  if (upperTab === "PAID") {
    filters.push(eq(invoices.status, "PAID"));
  } else if (upperTab === "PARTIALLY_PAID") {
    filters.push(
      and(
        eq(invoices.status, "PENDING"),
        gt(sql`${invoices.amountPaid}::numeric`, 0)
      )!
    );
  } else if (upperTab === "UNPAID") {
    filters.push(
      and(
        eq(invoices.status, "PENDING"),
        eq(sql`${invoices.amountPaid}::numeric`, 0)
      )!
    );
  }

  const upperFilter = (filter || "ALL").toUpperCase();
  if (upperFilter === "DELIVERED") {
    filters.push(and(eq(invoices.fulfillmentStatus, "DELIVERED"), ne(invoices.status, "CANCELLED"))!);
  } else if (upperFilter === "PENDING") {
    filters.push(and(ne(invoices.fulfillmentStatus, "DELIVERED"), ne(invoices.status, "CANCELLED"))!);
  } else if (upperFilter === "READY") {
    filters.push(and(eq(invoices.fulfillmentStatus, "READY"), ne(invoices.status, "CANCELLED"))!);
  } else if (upperFilter === "PROCESSING") {
    filters.push(and(eq(invoices.fulfillmentStatus, "PROCESSING"), ne(invoices.status, "CANCELLED"))!);
  } else if (upperFilter === "ON_HOLD") {
    filters.push(eq(invoices.fulfillmentStatus, "ON_HOLD"));
  } else if (upperFilter === "DELAYED") {
    const nowStr = new Date().toISOString().split("T")[0];
    filters.push(
      and(
        sql`${invoices.fulfillmentStatus} != 'DELIVERED'`,
        ne(invoices.status, "CANCELLED"),
        sql`${invoices.estimatedDelivery} IS NOT NULL`,
        sql`${invoices.estimatedDelivery} < ${nowStr}`
      )!
    );
  }

  // Payment Method filter
  if (paymentMethod && paymentMethod.toUpperCase() !== "ALL") {
    filters.push(eq(invoices.paymentMethod, paymentMethod.toUpperCase() as any));
  }

  // Has Dues filter (Balance Due > 0)
  if (hasDues === true || hasDues === "true" || hasDues === "1") {
    filters.push(gt(sql`${invoices.balanceDue}::numeric`, 0));
  }

  if (isSearchActive) {
    const searchPattern = `%${cleanSearch}%`;
    const digitsOnly = cleanSearch.replace(/\D/g, "");
    const includeNormalizedPhone = digitsOnly.length >= 4 && !/[a-zA-Z]/.test(cleanSearch);

    const customerPhoneFilter = includeNormalizedPhone
      ? sql`(c.full_name ILIKE ${searchPattern} OR c.phone ILIKE ${searchPattern} OR regexp_replace(COALESCE(c.phone, ''), '[^0-9]', '', 'g') LIKE ${"%" + digitsOnly + "%"})`
      : sql`(c.full_name ILIKE ${searchPattern} OR c.phone ILIKE ${searchPattern})`;

    // 5-branch UNION ensures each branch is strictly scoped to shopId and leverages pg_trgm GIN indexes
    // instead of scanning all 77k+ global invoice_items x 67k+ inventory rows.
    filters.push(
      sql`${invoices.id} IN (
        SELECT i.id
        FROM ${invoices} i
        WHERE i.shop_id = ${shopId}
          AND i.deleted_at IS NULL
          AND i.invoice_number ILIKE ${searchPattern}
        UNION
        SELECT o.invoice_id
        FROM ${orders} o
        WHERE o.shop_id = ${shopId}
          AND o.deleted_at IS NULL
          AND o.order_number ILIKE ${searchPattern}
        UNION
        SELECT i.id
        FROM ${invoices} i
        INNER JOIN ${customers} c ON i.customer_id = c.id
        WHERE i.shop_id = ${shopId}
          AND i.deleted_at IS NULL
          AND ${customerPhoneFilter}
        UNION
        SELECT ii.invoice_id
        FROM ${invoiceItems} ii
        WHERE ii.shop_id = ${shopId}
          AND ii.description ILIKE ${searchPattern}
        UNION
        SELECT ii.invoice_id
        FROM ${invoiceItems} ii
        INNER JOIN ${inventory} inv ON ii.inventory_id = inv.id
        WHERE ii.shop_id = ${shopId}
          AND inv.shop_id = ${shopId}
          AND inv.sku ILIKE ${searchPattern}
      )`
    );
  }

  return {
    filters,
    currentStart,
    currentEnd,
    previousStart,
    previousEnd,
    nowTime,
  };
}

export async function getOrdersDashboardData(params: {
  shopId: string;
  tab?: string;
  search?: string;
  page: number;
  limit: number;
  timeframe?: TimeframeType;
  filter?: string;
  paymentMethod?: string;
  hasDues?: boolean | string;
}) {
  const {
    shopId,
    tab = "ALL",
    search = "",
    page,
    limit,
    timeframe = "30d",
    filter = "ALL",
    paymentMethod,
    hasDues,
  } = params;
  const offset = (page - 1) * limit;

  // Get active filters and date boundaries
  const {
    filters,
    currentStart,
    currentEnd,
    previousStart,
    previousEnd,
    nowTime,
  } = await buildOrderFilters({
    shopId,
    tab,
    search,
    timeframe,
    filter,
    paymentMethod,
    hasDues,
  });

  const currentStartIso = currentStart > 0 ? new Date(currentStart).toISOString() : null;
  const currentEndIso = currentEnd < nowTime ? new Date(currentEnd).toISOString() : null;
  const prevStartIso = previousStart > 0 ? new Date(previousStart).toISOString() : null;
  const prevEndIso = previousEnd > 0 ? new Date(previousEnd).toISOString() : null;

  // 1. Run KPI aggregates, pagination counts, order rows, and priority reminders in parallel for zero latency
  const [kpiRes, prevKpiRes, countRes, ordersListRaw, overduePartialsRaw, delayedDeliveriesRaw] = await Promise.all([
    db
      .select({
        totalOrders: sql<number>`count(*) filter (where ${invoices.status} != 'CANCELLED')::int`,
        deliveredOrders: sql<number>`count(*) filter (where ${invoices.fulfillmentStatus} = 'DELIVERED' and ${invoices.status} != 'CANCELLED')::int`,
        pendingOrders: sql<number>`count(*) filter (where ${invoices.fulfillmentStatus} != 'DELIVERED' and ${invoices.status} != 'CANCELLED')::int`,
        criticalPending: sql<number>`count(*) filter (where ${invoices.fulfillmentStatus} != 'DELIVERED' and ${invoices.status} != 'CANCELLED' and ${invoices.createdAt} < NOW() - INTERVAL '7 days')::int`,
        delayedOrders: sql<number>`count(*) filter (where ${invoices.fulfillmentStatus} != 'DELIVERED' and ${invoices.status} != 'CANCELLED' and ${invoices.estimatedDelivery} is not null and ${invoices.estimatedDelivery} < CURRENT_DATE)::int`,
        criticalDelayed: sql<number>`count(*) filter (where ${invoices.fulfillmentStatus} != 'DELIVERED' and ${invoices.status} != 'CANCELLED' and ${invoices.estimatedDelivery} is not null and ${invoices.estimatedDelivery} < CURRENT_DATE - INTERVAL '3 days')::int`,
      })
      .from(invoices)
      .where(
        and(
          eq(invoices.shopId, shopId),
          isNull(invoices.deletedAt),
          currentStartIso ? sql`${invoices.createdAt} >= ${currentStartIso}::timestamptz` : sql`true`,
          currentEndIso ? sql`${invoices.createdAt} <= ${currentEndIso}::timestamptz` : sql`true`
        )
      ),

    prevStartIso && prevEndIso
      ? db
          .select({ count: sql<number>`count(*) filter (where ${invoices.status} != 'CANCELLED')::int` })
          .from(invoices)
          .where(
            and(
              eq(invoices.shopId, shopId),
              isNull(invoices.deletedAt),
              sql`${invoices.createdAt} >= ${prevStartIso}::timestamptz`,
              sql`${invoices.createdAt} <= ${prevEndIso}::timestamptz`
            )
          )
      : Promise.resolve([{ count: 0 }]),

    db
      .select({ count: sql<number>`count(*)::int` })
      .from(invoices)
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .leftJoin(orders, eq(orders.invoiceId, invoices.id))
      .where(and(...filters)),

    db
      .select({
        id: invoices.id,
        orderNumber: sql<string>`COALESCE(${orders.orderNumber}, ${invoices.invoiceNumber})`,
        invoiceId: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        createdAt: invoices.createdAt,
        total: invoices.total,
        amountPaid: invoices.amountPaid,
        balanceDue: invoices.balanceDue,
        paymentMethod: invoices.paymentMethod,
        fulfillmentStatus: invoices.fulfillmentStatus,
        estimatedDelivery: invoices.estimatedDelivery,
        isRescheduled: invoices.isRescheduled,
        customerId: customers.id,
        customerName: customers.fullName,
        customerPhone: customers.phone,
        customerEmail: customers.email,
        receiptId: orders.receiptId,
        shopId: invoices.shopId,
      })
      .from(invoices)
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .leftJoin(orders, eq(orders.invoiceId, invoices.id))
      .where(and(...filters))
      .orderBy(desc(invoices.createdAt))
      .limit(limit)
      .offset(offset),

    db
      .select({
        id: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        total: invoices.total,
        amountPaid: invoices.amountPaid,
        createdAt: invoices.createdAt,
        customerName: customers.fullName,
      })
      .from(invoices)
      .leftJoin(customers, eq(invoices.customerId, customers.id))
      .where(
        and(
          eq(invoices.shopId, shopId),
          isNull(invoices.deletedAt),
          eq(invoices.status, "PENDING"),
          gt(sql`${invoices.amountPaid}::numeric`, 0),
          sql`${invoices.createdAt} < NOW() - INTERVAL '3 days'`
        )
      )
      .orderBy(invoices.createdAt)
      .limit(2)
      .catch((err) => {
        console.warn("[order.service] Failed to fetch overdue partials in parallel:", err);
        return [];
      }),

    db
      .select({
        id: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        estimatedDelivery: invoices.estimatedDelivery,
        customerName: customers.fullName,
        orderNumber: orders.orderNumber,
      })
      .from(invoices)
      .leftJoin(customers, eq(invoices.customerId, customers.id))
      .leftJoin(orders, eq(invoices.id, orders.invoiceId))
      .where(
        and(
          eq(invoices.shopId, shopId),
          isNull(invoices.deletedAt),
          ne(invoices.status, "CANCELLED"),
          ne(invoices.fulfillmentStatus, "DELIVERED"),
          sql`${invoices.estimatedDelivery} IS NOT NULL`,
          sql`${invoices.estimatedDelivery} < CURRENT_DATE`
        )
      )
      .orderBy(invoices.estimatedDelivery)
      .limit(2)
      .catch((err) => {
        console.warn("[order.service] Failed to fetch delayed deliveries in parallel:", err);
        return [];
      }),
  ]);

  const rawKpi = kpiRes[0] || {
    totalOrders: 0,
    deliveredOrders: 0,
    pendingOrders: 0,
    criticalPending: 0,
    delayedOrders: 0,
    criticalDelayed: 0,
  };

  const calculatePercentChange = (current: number, previous: number): string => {
    if (previous === 0) {
      return current > 0 ? "+100%" : "0%";
    }
    const pct = ((current - previous) / previous) * 100;
    const sign = pct >= 0 ? "+" : "";
    return `${sign}${pct.toFixed(0)}%`;
  };

  const totalOrders = rawKpi.totalOrders || 0;
  const deliveredOrders = rawKpi.deliveredOrders || 0;
  const completionRate = totalOrders > 0 ? Math.round((deliveredOrders / totalOrders) * 100) : 0;
  const prevCount = prevKpiRes[0]?.count || 0;
  const totalOrdersMoM = calculatePercentChange(totalOrders, prevCount);

  const kpis: OrderDashboardKPIs = {
    totalOrders,
    totalOrdersMoM,
    deliveredOrders,
    completionRate,
    pendingOrders: rawKpi.pendingOrders || 0,
    criticalPending: rawKpi.criticalPending || 0,
    delayedOrders: rawKpi.delayedOrders || 0,
    criticalDelayed: rawKpi.criticalDelayed || 0,
  };

  const totalCount = countRes[0]?.count || 0;

  // 5. Gather line items, receipts & prescriptions (resolving N+1 query issue)
  let ordersList: OrderItem[] = [];
  if (ordersListRaw.length > 0) {
    const invoiceIds = ordersListRaw.map((o) => o.invoiceId);
    const customerIds = Array.from(new Set(ordersListRaw.map((o) => o.customerId).filter(Boolean)));
    
    const [itemsRaw, receiptsRaw, prescriptionsRaw, lensFittingsRaw] = await Promise.all([
      db
        .select({
          invoiceId: invoiceItems.invoiceId,
          description: invoiceItems.description,
          quantity: invoiceItems.quantity,
          category: inventory.category,
          sku: inventory.sku,
          brand: inventory.brand,
        })
        .from(invoiceItems)
        .leftJoin(inventory, eq(invoiceItems.inventoryId, inventory.id))
        .where(inArray(invoiceItems.invoiceId, invoiceIds)),

      db
        .select({
          id: receipts.id,
          invoiceId: receipts.invoiceId,
          receiptNumber: receipts.receiptNumber,
          amountPaid: receipts.amountPaid,
          balanceDue: receipts.balanceDue,
          paymentMethod: receipts.paymentMethod,
          createdAt: receipts.createdAt,
        })
        .from(receipts)
        .where(inArray(receipts.invoiceId, invoiceIds))
        .orderBy(desc(receipts.createdAt)),

      customerIds.length > 0
        ? db
            .select()
            .from(prescriptions)
            .where(inArray(prescriptions.customerId, customerIds))
            .orderBy(desc(prescriptions.createdAt))
        : Promise.resolve([]),

      db
        .select({
          id: lensFittings.id,
          invoiceId: lensFittings.invoiceId,
          jobCardNumber: lensFittings.jobCardNumber,
          dealerName: lensFittings.dealerName,
          isOrdered: lensFittings.isOrdered,
          isReceived: lensFittings.isReceived,
          isQcDone: lensFittings.isQcDone,
          isReady: lensFittings.isReady,
          isDelivered: lensFittings.isDelivered,
          isCancelled: lensFittings.isCancelled,
          isReturned: lensFittings.isReturned,
          isDamaged: lensFittings.isDamaged,
        })
        .from(lensFittings)
        .where(inArray(lensFittings.invoiceId, invoiceIds))
        .catch(() => []),
    ]);

    const lensFittingByInvoiceMap = new Map(
      lensFittingsRaw.map((lf) => [lf.invoiceId, lf])
    );

    // Group customer prescriptions cleanly in memory (0 extra DB queries)
    const rxByCustomerMap = new Map<string, typeof prescriptionsRaw>();
    for (const rx of prescriptionsRaw) {
      const existing = rxByCustomerMap.get(rx.customerId) || [];
      existing.push(rx);
      rxByCustomerMap.set(rx.customerId, existing);
    }

    // Map items, receipts & matched prescription summary to orders
    ordersList = ordersListRaw.map((o) => {
      const relatedItems = itemsRaw.filter((item) => item.invoiceId === o.invoiceId);
      const relatedReceipts = receiptsRaw.filter((r) => r.invoiceId === o.invoiceId);
      const customerRxs = rxByCustomerMap.get(o.customerId) || [];
      const matchedRx = resolveOrderPrescriptionPair(customerRxs, o.createdAt, {
        orderNumber: o.orderNumber,
        invoiceId: o.invoiceId,
      });

      const skus: SKUDetail[] = relatedItems.map((item) => ({
        description: item.description,
        quantity: item.quantity,
        category: item.category,
        sku: item.sku,
        brand: item.brand,
      }));

      const rawFitting = lensFittingByInvoiceMap.get(o.invoiceId);
      const fittingMeta = rawFitting ? deriveLensFittingStageMeta(rawFitting) : null;
      const lensFitting: LensFittingSummary | null =
        rawFitting && fittingMeta
          ? {
              id: rawFitting.id,
              jobCardNumber: rawFitting.jobCardNumber,
              stageLabel: fittingMeta.label,
              stageTone: fittingMeta.tone,
              dealerName: rawFitting.dealerName,
              isReady: rawFitting.isReady,
              isDelivered: rawFitting.isDelivered,
              isCancelled: rawFitting.isCancelled,
            }
          : null;

      const orderReceipts: ReceiptItem[] = relatedReceipts.map((r) => ({
        id: r.id,
        receiptNumber: r.receiptNumber,
        amountPaid: r.amountPaid,
        balanceDue: r.balanceDue,
        paymentMethod: r.paymentMethod,
        createdAt: r.createdAt,
      }));

      // Guess category description text
      let categoryText = "Optical Services";
      if (skus.length > 0) {
        const primaryCategory = skus[0].category;
        if (primaryCategory === "FRAME" || primaryCategory === "LENS") {
          categoryText = "Spectacles Order";
        } else if (primaryCategory === "CONTACT_LENS") {
          categoryText = "Contact Lens Consultation";
        } else if (primaryCategory === "ACCESSORY") {
          categoryText = "Accessories Purchase";
        } else if (primaryCategory === "SUNGLASSES") {
          categoryText = "Sunglasses Order";
        }
      }

      return {
        ...o,
        skus,
        categoryText,
        receipts: orderReceipts,
        hasPrescription: matchedRx.hasPrescription,
        rxNumber: matchedRx.metaRx?.rxNumber || null,
        lensFitting,
      };
    });
  }

  // 6. Generate Priority Reminders (limit to top 3 for dashboard space)
  const reminders: PriorityReminder[] = [];

  try {
    for (const inv of overduePartialsRaw) {
      const ageInDays = Math.floor((Date.now() - new Date(inv.createdAt).getTime()) / (1000 * 3600 * 24));
      reminders.push({
        id: inv.id,
        type: "payment",
        title: `Partial Payment: ${inv.customerName || "Patient"} (${inv.invoiceNumber})`,
        subtext: `${ageInDays} days delay • Total amount: ${formatCurrency(parseFloat(inv.total))}`,
        amount: inv.total,
        customerName: inv.customerName || "Patient",
        invoiceNumber: inv.invoiceNumber,
      });
    }

    for (const inv of delayedDeliveriesRaw) {
      const formattedDeliveryDate = inv.estimatedDelivery
        ? new Date(inv.estimatedDelivery).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
          })
        : "Unknown";

      reminders.push({
        id: inv.id,
        type: "delivery",
        title: `Delayed Delivery: ${inv.customerName || "Patient"} (Order ${inv.orderNumber || inv.invoiceNumber})`,
        subtext: `Expected arrival was ${formattedDeliveryDate} • Supplier update requested`,
        customerName: inv.customerName || "Patient",
        orderNumber: inv.orderNumber || inv.invoiceNumber,
      });
    }
  } catch (reminderErr) {
    console.warn("[order.service] Failed to format priority reminders:", reminderErr);
  }

  return {
    kpis,
    orders: ordersList,
    reminders: reminders.slice(0, 3), // max 3 reminders shown
    totalCount,
  };
}

// Simple currency utility matching formatting needs
function formatCurrency(amount: string | number) {
  const val = typeof amount === "string" ? parseFloat(amount) : amount;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
  }).format(val);
}

export async function exportOrdersToCSVData(params: {
  shopId: string;
  tab?: string;
  search?: string;
  timeframe?: TimeframeType;
  filter?: string;
  paymentMethod?: string;
  hasDues?: boolean | string;
}) {
  const {
    shopId,
    tab = "ALL",
    search = "",
    timeframe = "30d",
    filter = "ALL",
    paymentMethod,
    hasDues,
  } = params;

  // 1. Compile identical filters
  const { filters } = await buildOrderFilters({
    shopId,
    tab,
    search,
    timeframe,
    filter,
    paymentMethod,
    hasDues,
  });

  // 2. Fetch ALL matching records (no limit, no offset)
  const ordersListRaw = await db
    .select({
      id: invoices.id,
      orderNumber: sql<string>`COALESCE(${orders.orderNumber}, ${invoices.invoiceNumber})`,
      invoiceId: invoices.id,
      invoiceNumber: invoices.invoiceNumber,
      createdAt: invoices.createdAt,
      subtotal: invoices.subtotal,
      discount: invoices.discount,
      tax: invoices.tax,
      total: invoices.total,
      amountPaid: invoices.amountPaid,
      balanceDue: invoices.balanceDue,
      paymentMethod: invoices.paymentMethod,
      status: invoices.status,
      fulfillmentStatus: invoices.fulfillmentStatus,
      estimatedDelivery: invoices.estimatedDelivery,
      notes: invoices.notes,
      customerId: customers.id,
      customerName: customers.fullName,
      customerPhone: customers.phone,
      customerEmail: customers.email,
    })
    .from(invoices)
    .innerJoin(customers, eq(invoices.customerId, customers.id))
    .leftJoin(orders, eq(orders.invoiceId, invoices.id))
    .where(and(...filters))
    .orderBy(desc(invoices.createdAt));

  // 3. Fetch linked items in bounded chunks to avoid oversized IN (...) parameter lists
  const itemsByInvoiceId = new Map<string, { invoiceId: string; description: string; quantity: number; category: string | null; sku: string | null }[]>();
  if (ordersListRaw.length > 0) {
    const invoiceIds = ordersListRaw.map((o) => o.invoiceId);
    const CHUNK_SIZE = 1000;
    for (let i = 0; i < invoiceIds.length; i += CHUNK_SIZE) {
      const batchIds = invoiceIds.slice(i, i + CHUNK_SIZE);
      const batchItems = await db
        .select({
          invoiceId: invoiceItems.invoiceId,
          description: invoiceItems.description,
          quantity: invoiceItems.quantity,
          category: inventory.category,
          sku: inventory.sku,
        })
        .from(invoiceItems)
        .leftJoin(inventory, eq(invoiceItems.inventoryId, inventory.id))
        .where(inArray(invoiceItems.invoiceId, batchIds));

      for (const item of batchItems) {
        const list = itemsByInvoiceId.get(item.invoiceId);
        if (list) {
          list.push(item);
        } else {
          itemsByInvoiceId.set(item.invoiceId, [item]);
        }
      }
    }
  }

  // 4. Construct CSV rows with double-quote escaping & formula injection neutralization (RFC 4180 + OWASP)
  const escapeCSV = (val: string | null | undefined): string => {
    return sanitizeCSVValue(val);
  };

  const headers = [
    "Order Number",
    "Invoice Number",
    "Order Date",
    "Customer Name",
    "Customer Phone",
    "Customer Email",
    "Items Purchased",
    "Subtotal (INR)",
    "Discount (INR)",
    "Tax (INR)",
    "Total Amount (INR)",
    "Amount Paid (INR)",
    "Balance Due (INR)",
    "Payment Status",
    "Payment Method",
    "Fulfillment Status",
    "Estimated Delivery",
    "Notes"
  ];

  const csvRows = [headers.join(",")];

  for (const row of ordersListRaw) {
    // O(1) indexed lookup of related items
    const relatedItems = itemsByInvoiceId.get(row.invoiceId) || [];
    const itemStrings = relatedItems.map(
      (item) => `${item.quantity}x ${item.description}${item.sku ? ` (${item.sku})` : ""}`
    );
    const itemsPurchasedText = itemStrings.join(" | ");

    // Determine clean payment status text
    const balanceVal = parseFloat(row.balanceDue);
    const paidVal = parseFloat(row.amountPaid);
    let paymentStatus = "UNPAID";
    if (balanceVal === 0) {
      paymentStatus = "PAID";
    } else if (paidVal > 0) {
      paymentStatus = "PARTIALLY PAID";
    }

    const csvRow = [
      escapeCSV(row.orderNumber),
      escapeCSV(row.invoiceNumber),
      escapeCSV(new Date(row.createdAt).toISOString().replace("T", " ").slice(0, 16)),
      escapeCSV(row.customerName),
      escapeCSV(row.customerPhone),
      escapeCSV(row.customerEmail),
      escapeCSV(itemsPurchasedText),
      escapeCSV(row.subtotal),
      escapeCSV(row.discount),
      escapeCSV(row.tax),
      escapeCSV(row.total),
      escapeCSV(row.amountPaid),
      escapeCSV(row.balanceDue),
      escapeCSV(paymentStatus),
      escapeCSV(row.paymentMethod),
      escapeCSV(row.fulfillmentStatus),
      escapeCSV(row.estimatedDelivery),
      escapeCSV(row.notes)
    ];

    csvRows.push(csvRow.join(","));
  }

  return csvRows.join("\n");
}

export interface OrderForEditData {
  order: {
    id: string;
    orderNumber: string;
    shopId: string;
    organizationId: string;
    createdAt: Date;
    updatedAt: Date;
    deletedAt?: Date | null;
    receiptId: string | null;
  };
  customer: {
    id: string;
    fullName: string;
    phone: string | null;
    email: string | null;
    address: string | null;
    city: string | null;
    state: string | null;
    pincode: string | null;
  };
  invoice: {
    id: string;
    invoiceNumber: string;
    subtotal: string;
    discount: string;
    discountPercent: string;
    tax: string;
    taxPercent: string;
    total: string;
    status: string;
    paymentMethod: string | null;
    fulfillmentStatus: string;
    estimatedDelivery: string | null;
    isRescheduled: boolean;
    amountPaid: string;
    balanceDue: string;
    notes: string | null;
    specialInstructions: string | null;
    soldBy: string | null;
    createdAt: Date;
    deletedAt?: Date | null;
  };
  lineItems: {
    id: string;
    inventoryId: string | null;
    description: string;
    quantity: number;
    unitPrice: string;
    subtotal: string;
    discountPercent: string;
    discountAmount: string;
    cgstPercent: string;
    cgstAmount: string;
    sgstPercent: string;
    sgstAmount: string;
    igstPercent: string;
    igstAmount: string;
    sku: string | null;
    brand: string | null;
    currentStock: number | null;
  }[];
  receipts: {
    id: string;
    receiptNumber: string;
    amountPaid: string;
    balanceDue: string;
    paymentMethod: string;
    transactionId: string | null;
    createdAt: Date;
  }[];
  history: {
    id: string;
    userName: string;
    userRole: string;
    summary: string;
    snapshot: any;
    createdAt: Date;
  }[];
}

/**
 * Fetch full order dataset for the Order Edit page.
 */
export async function getOrderForEdit(
  orderId: string,
  organizationId: string
): Promise<OrderForEditData | null> {
  // 1. Fetch Order with Invoice and Customer (supports matching by orders.id, orders.invoiceId, or invoices.id)
  const [orderRow] = await db
    .select({
      orderId: sql<string>`COALESCE(${orders.id}, ${invoices.id})`,
      orderNumber: sql<string>`COALESCE(${orders.orderNumber}, ${invoices.invoiceNumber})`,
      shopId: invoices.shopId,
      organizationId: invoices.organizationId,
      orderCreatedAt: sql<Date>`COALESCE(${orders.createdAt}, ${invoices.createdAt})`,
      orderUpdatedAt: sql<Date>`COALESCE(${orders.updatedAt}, ${invoices.updatedAt})`,
      orderDeletedAt: sql<Date | null>`COALESCE(${orders.deletedAt}, ${invoices.deletedAt})`,
      orderReceiptId: orders.receiptId,
      // Invoice
      invoiceId: invoices.id,
      invoiceDeletedAt: invoices.deletedAt,
      invoiceNumber: invoices.invoiceNumber,
      subtotal: invoices.subtotal,
      discount: invoices.discount,
      discountPercent: invoices.discountPercent,
      tax: invoices.tax,
      taxPercent: invoices.taxPercent,
      total: invoices.total,
      invoiceStatus: invoices.status,
      paymentMethod: invoices.paymentMethod,
      fulfillmentStatus: invoices.fulfillmentStatus,
      estimatedDelivery: invoices.estimatedDelivery,
      isRescheduled: invoices.isRescheduled,
      amountPaid: invoices.amountPaid,
      balanceDue: invoices.balanceDue,
      notes: invoices.notes,
      specialInstructions: invoices.specialInstructions,
      soldBy: invoices.soldBy,
      invoiceCreatedAt: invoices.createdAt,
      // Customer
      customerId: customers.id,
      customerFullName: customers.fullName,
      customerPhone: customers.phone,
      customerEmail: customers.email,
      customerAddress: customers.address,
      customerCity: customers.city,
      customerState: customers.state,
      customerPincode: customers.pincode,
    })
    .from(invoices)
    .innerJoin(customers, eq(invoices.customerId, customers.id))
    .leftJoin(orders, eq(orders.invoiceId, invoices.id))
    .where(
      and(
        or(
          eq(invoices.id, orderId),
          eq(orders.id, orderId),
          eq(orders.invoiceId, orderId)
        ),
        eq(invoices.organizationId, organizationId)
      )
    )
    .limit(1);

  if (!orderRow) return null;

  // 2. Fetch line items with inventory details, receipts, and edit history in parallel
  const [items, receiptsList, historyList] = await Promise.all([
    db
      .select({
        id: invoiceItems.id,
        inventoryId: invoiceItems.inventoryId,
        description: invoiceItems.description,
        quantity: invoiceItems.quantity,
        unitPrice: invoiceItems.unitPrice,
        subtotal: invoiceItems.subtotal,
        discountPercent: invoiceItems.discountPercent,
        discountAmount: invoiceItems.discountAmount,
        cgstPercent: invoiceItems.cgstPercent,
        cgstAmount: invoiceItems.cgstAmount,
        sgstPercent: invoiceItems.sgstPercent,
        sgstAmount: invoiceItems.sgstAmount,
        igstPercent: invoiceItems.igstPercent,
        igstAmount: invoiceItems.igstAmount,
        sku: inventory.sku,
        brand: inventory.brand,
        currentStock: inventory.quantity,
      })
      .from(invoiceItems)
      .leftJoin(inventory, eq(invoiceItems.inventoryId, inventory.id))
      .where(eq(invoiceItems.invoiceId, orderRow.invoiceId))
      .orderBy(invoiceItems.createdAt),

    db
      .select({
        id: receipts.id,
        receiptNumber: receipts.receiptNumber,
        amountPaid: receipts.amountPaid,
        balanceDue: receipts.balanceDue,
        paymentMethod: receipts.paymentMethod,
        transactionId: receipts.transactionId,
        createdAt: receipts.createdAt,
      })
      .from(receipts)
      .where(eq(receipts.invoiceId, orderRow.invoiceId))
      .orderBy(desc(receipts.createdAt)),

    db
      .select({
        id: orderEditHistory.id,
        userName: orderEditHistory.userName,
        userRole: orderEditHistory.userRole,
        summary: orderEditHistory.summary,
        snapshot: orderEditHistory.snapshot,
        createdAt: orderEditHistory.createdAt,
      })
      .from(orderEditHistory)
      .where(
        or(
          eq(orderEditHistory.orderId, orderRow.orderId),
          eq(orderEditHistory.orderId, orderRow.invoiceId)
        )
      )
      .orderBy(desc(orderEditHistory.createdAt)),
  ]);

  return {
    order: {
      id: orderRow.orderId,
      orderNumber: orderRow.orderNumber,
      shopId: orderRow.shopId,
      organizationId: orderRow.organizationId,
      createdAt: orderRow.orderCreatedAt,
      updatedAt: orderRow.orderUpdatedAt,
      deletedAt: orderRow.orderDeletedAt,
      receiptId: orderRow.orderReceiptId,
    },
    customer: {
      id: orderRow.customerId,
      fullName: orderRow.customerFullName,
      phone: orderRow.customerPhone,
      email: orderRow.customerEmail,
      address: orderRow.customerAddress,
      city: orderRow.customerCity,
      state: orderRow.customerState,
      pincode: orderRow.customerPincode,
    },
    invoice: {
      id: orderRow.invoiceId,
      invoiceNumber: orderRow.invoiceNumber,
      subtotal: orderRow.subtotal,
      discount: orderRow.discount,
      discountPercent: orderRow.discountPercent,
      tax: orderRow.tax,
      taxPercent: orderRow.taxPercent,
      total: orderRow.total,
      status: orderRow.invoiceStatus,
      paymentMethod: orderRow.paymentMethod,
      fulfillmentStatus: orderRow.fulfillmentStatus,
      estimatedDelivery: orderRow.estimatedDelivery,
      isRescheduled: orderRow.isRescheduled,
      amountPaid: orderRow.amountPaid,
      balanceDue: orderRow.balanceDue,
      notes: orderRow.notes,
      specialInstructions: orderRow.specialInstructions,
      soldBy: orderRow.soldBy,
      createdAt: orderRow.invoiceCreatedAt,
      deletedAt: orderRow.invoiceDeletedAt,
    },
    lineItems: items,
    receipts: receiptsList,
    history: historyList,
  };
}

export interface DeletedOrderItem {
  id: string;
  orderId: string;
  invoiceId: string;
  orderNumber: string;
  invoiceNumber: string;
  customerName: string;
  customerPhone: string | null;
  customerEmail: string | null;
  total: string;
  amountPaid: string;
  balanceDue: string;
  deletedAt: Date;
  deletedByName: string | null;
  itemsCount: number;
  createdAt: Date;
}

/**
 * Fast partial-indexed count of soft-deleted orders/invoices for the Orders page header badge.
 * Uses partial indexes (`deleted_at IS NOT NULL`) instead of hydrating full deleted records on every navigation.
 */
export async function getDeletedOrdersCount(
  shopId: string,
  organizationId: string
): Promise<number> {
  const res = await db.execute(sql`
    SELECT COUNT(*)::int AS count FROM (
      SELECT id FROM ${invoices}
      WHERE shop_id = ${shopId} AND organization_id = ${organizationId} AND deleted_at IS NOT NULL
      UNION
      SELECT invoice_id AS id FROM ${orders}
      WHERE shop_id = ${shopId} AND organization_id = ${organizationId} AND deleted_at IS NOT NULL
    ) d
  `);
  const rows = Array.isArray(res) ? res : (res as any)?.rows ?? [];
  return Number(rows[0]?.count || 0);
}

/**
 * Fetch all soft-deleted orders for the Deleted Records modal.
 */
export async function getDeletedOrders(
  shopId: string,
  organizationId: string
): Promise<DeletedOrderItem[]> {
  const deletedRows = await db
    .select({
      orderId: sql<string>`COALESCE(${orders.id}, ${invoices.id})`,
      invoiceId: invoices.id,
      orderNumber: sql<string>`COALESCE(${orders.orderNumber}, ${invoices.invoiceNumber})`,
      invoiceNumber: invoices.invoiceNumber,
      customerName: customers.fullName,
      customerPhone: customers.phone,
      customerEmail: customers.email,
      total: invoices.total,
      amountPaid: invoices.amountPaid,
      balanceDue: invoices.balanceDue,
      deletedAt: sql<Date>`COALESCE(${orders.deletedAt}, ${invoices.deletedAt})`,
      deletedByName: profiles.fullName,
      createdAt: sql<Date>`COALESCE(${orders.createdAt}, ${invoices.createdAt})`,
    })
    .from(invoices)
    .innerJoin(customers, eq(invoices.customerId, customers.id))
    .leftJoin(orders, eq(orders.invoiceId, invoices.id))
    .leftJoin(
      profiles,
      eq(profiles.id, sql`COALESCE(${orders.deletedBy}, ${invoices.deletedBy})`)
    )
    .where(
      and(
        eq(invoices.shopId, shopId),
        eq(invoices.organizationId, organizationId),
        sql`${invoices.id} IN (
          SELECT id FROM ${invoices}
          WHERE shop_id = ${shopId} AND organization_id = ${organizationId} AND deleted_at IS NOT NULL
          UNION
          SELECT invoice_id FROM ${orders}
          WHERE shop_id = ${shopId} AND organization_id = ${organizationId} AND deleted_at IS NOT NULL
        )`
      )
    )
    .orderBy(desc(sql`COALESCE(${orders.deletedAt}, ${invoices.deletedAt})`))
    .limit(200);

  if (deletedRows.length === 0) return [];

  const invoiceIds = deletedRows.map((r) => r.invoiceId);
  const itemsCounts = await db
    .select({
      invoiceId: invoiceItems.invoiceId,
      count: sql<number>`count(*)::int`,
    })
    .from(invoiceItems)
    .where(inArray(invoiceItems.invoiceId, invoiceIds))
    .groupBy(invoiceItems.invoiceId);

  const countsMap = new Map(itemsCounts.map((i) => [i.invoiceId, i.count]));

  return deletedRows.map((row) => ({
    id: row.orderId,
    orderId: row.orderId,
    invoiceId: row.invoiceId,
    orderNumber: row.orderNumber,
    invoiceNumber: row.invoiceNumber,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    customerEmail: row.customerEmail,
    total: row.total,
    amountPaid: row.amountPaid,
    balanceDue: row.balanceDue,
    deletedAt: row.deletedAt,
    deletedByName: row.deletedByName,
    itemsCount: countsMap.get(row.invoiceId) || 0,
    createdAt: row.createdAt,
  }));
}

