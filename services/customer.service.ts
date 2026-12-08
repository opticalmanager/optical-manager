"use server";

import { db } from "@/lib/drizzle";
import { customers, shops, invoices, prescriptions, customerCreditLedger, orders, invoiceItems, inventory, receipts, customerGstinCache } from "@/db/schema";
import { extractGSTINMetadata } from "@/utils/gstin";
import { eq, ne, and, ilike, or, sql, desc, inArray, isNull } from "drizzle-orm";
import type { Customer, NewCustomer } from "@/types";
import type { OrderItem, SKUDetail, ReceiptItem } from "@/services/order.service";
import {
  DEFAULT_DOCUMENT_SERIES,
  buildSeriesPrefix,
  formatDocumentNumber,
  extractTrailingSerial,
} from "@/utils/document-series";
import { getInternalShopDisplayName } from "@/utils/shop-settings";

/**
 * Generate a sequential registration ID supporting custom series or standard OP-shopNum-YYYY-NNNN.
 * Uses numerical length sorting and org-scoped anti-collision to prevent duplicate key violations.
 */
export async function generateRegistrationId(
  shopId: string,
  tx: any = db
): Promise<string> {
  // Fetch current shop organizationId and custom settings
  const [shop] = await (tx || db)
    .select({
      organizationId: shops.organizationId,
      settings: shops.settings,
    })
    .from(shops)
    .where(eq(shops.id, shopId))
    .limit(1);

  if (!shop) {
    throw new Error(`Shop with ID ${shopId} not found.`);
  }

  // Determine shop sequence number within the organization
  const orgShops = await (tx || db)
    .select({ id: shops.id })
    .from(shops)
    .where(eq(shops.organizationId, shop.organizationId))
    .orderBy(shops.createdAt);

  const shopIndex = orgShops.findIndex((s: any) => s.id === shopId);
  const shopNum = shopIndex !== -1 ? shopIndex + 1 : 1;

  // Retrieve custom configuration or fall back to standard default
  const customConfig = (shop.settings as any)?.documentSeries?.customer;
  const config = customConfig
    ? { ...DEFAULT_DOCUMENT_SERIES.customer, ...customConfig }
    : DEFAULT_DOCUMENT_SERIES.customer;

  const now = new Date();
  const seriesPrefix = buildSeriesPrefix(config, shopNum, now);

  // Robust maximum serial search:
  // Sort by string length DESC, then registrationId DESC to guarantee highest numerical
  // values appear first regardless of any future-dated or back-dated createdAt timestamps.
  const candidateCustomers = await (tx || db)
    .select({
      registrationId: customers.registrationId,
    })
    .from(customers)
    .where(
      and(
        eq(customers.organizationId, shop.organizationId),
        ilike(customers.registrationId, `${seriesPrefix}%`)
      )
    )
    .orderBy(
      sql`length(${customers.registrationId}) DESC`,
      desc(customers.registrationId)
    )
    .limit(50);

  // Extract the true maximum numerical serial from DB
  let maxDbSerial: number | null = null;
  for (const cust of candidateCustomers) {
    if (cust?.registrationId) {
      const parsed = extractTrailingSerial(cust.registrationId, seriesPrefix);
      if (parsed !== null) {
        if (maxDbSerial === null || parsed > maxDbSerial) {
          maxDbSerial = parsed;
        }
      }
    }
  }

  // Anti-collision safeguard: ensure next number is at least maxDbSerial + 1
  const configuredNext =
    typeof config.nextNumber === "number" && config.nextNumber > 0
      ? config.nextNumber
      : 1;

  let nextSerial =
    maxDbSerial !== null
      ? Math.max(configuredNext, maxDbSerial + 1)
      : configuredNext;

  let formattedNumber = formatDocumentNumber(config, nextSerial, shopNum, now);

  // Proactive anti-collision probe: verify that candidate registrationId does NOT exist
  // anywhere in this organization. If it does, increment serial until a guaranteed unique number is found.
  let collisionProbes = 0;
  while (collisionProbes < 100) {
    const [existing] = await (tx || db)
      .select({ id: customers.id })
      .from(customers)
      .where(
        and(
          eq(customers.organizationId, shop.organizationId),
          eq(customers.registrationId, formattedNumber)
        )
      )
      .limit(1);

    if (!existing) {
      break;
    }

    nextSerial++;
    formattedNumber = formatDocumentNumber(config, nextSerial, shopNum, now);
    collisionProbes++;
  }

  return formattedNumber;
}

/**
 * Get all customers for a shop.
 */
export async function getCustomersByShop(shopId: string): Promise<Customer[]> {
  return db
    .select()
    .from(customers)
    .where(eq(customers.shopId, shopId))
    .orderBy(customers.createdAt);
}

/**
 * Get all customers for an organization (OWNER access).
 */
export async function getCustomersByOrganization(
  organizationId: string
): Promise<Customer[]> {
  return db
    .select()
    .from(customers)
    .where(eq(customers.organizationId, organizationId))
    .orderBy(customers.createdAt);
}

/**
 * Get a single customer by ID.
 */
export async function getCustomerById(
  id: string,
  organizationId: string
): Promise<Customer | null> {
  const [customer] = await db
    .select()
    .from(customers)
    .where(
      and(eq(customers.id, id), eq(customers.organizationId, organizationId))
    )
    .limit(1);

  return customer ?? null;
}

/**
 * Create a new customer.
 */
export async function createCustomer(data: NewCustomer): Promise<Customer> {
  const [customer] = await db.insert(customers).values(data).returning();
  return customer;
}

/**
 * Update a customer.
 */
export async function updateCustomer(
  id: string,
  organizationId: string,
  data: Partial<NewCustomer>
): Promise<Customer> {
  const [customer] = await db
    .update(customers)
    .set({ ...data, updatedAt: new Date() })
    .where(
      and(eq(customers.id, id), eq(customers.organizationId, organizationId))
    )
    .returning();

  return customer;
}

/**
 * Search customers by name or phone.
 */
export async function searchCustomers(
  organizationId: string,
  query: string
): Promise<Customer[]> {
  return db
    .select()
    .from(customers)
    .where(
      and(
        eq(customers.organizationId, organizationId),
        or(
          ilike(customers.fullName, `%${query}%`),
          ilike(customers.phone, `%${query}%`)
        )
      )
    )
    .limit(20);
}

/**
 * Paginated, fast SQL-backed Customer Records query for high-volume multi-branch directories.
 * Includes customers registered at `shopId` OR who have at least one non-deleted invoice at `shopId`.
 */
export interface CustomerPaginatedFilters {
  shopId: string;
  organizationId: string;
  page?: number;
  pageSize?: number;
  search?: string;
  statusFilter?: string;
  referredFilter?: string;
  doctorFilter?: string;
  duesFilter?: boolean;
}

export interface CustomerDashboardKPIs {
  totalCustomers: number;
  processingCount: number;
  readyCount: number;
  dueCustomersCount: number;
}

function buildBranchCustomerCondition(shopId: string, organizationId: string) {
  return and(
    eq(customers.organizationId, organizationId),
    or(
      eq(customers.shopId, shopId),
      sql`EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id = ${customers.id} AND i.shop_id = ${shopId} AND i.deleted_at IS NULL)`
    )
  );
}

function buildCustomerWhereParts(filters: CustomerPaginatedFilters) {
  const branchCond = buildBranchCustomerCondition(filters.shopId, filters.organizationId);
  const searchQ = (filters.search || "").trim();
  const statusFilter = (filters.statusFilter || "ALL").toUpperCase();
  const referredFilter = (filters.referredFilter || "ALL").trim();
  const doctorFilter = (filters.doctorFilter || "ALL").trim();
  const duesFilter = Boolean(filters.duesFilter);

  const whereParts: any[] = [branchCond];
  if (searchQ) {
    const pattern = `%${searchQ}%`;
    const digitsOnly = searchQ.replace(/\D/g, "");
    const searchOrs: any[] = [
      ilike(customers.fullName, pattern),
      ilike(customers.phone, pattern),
      ilike(customers.registrationId, pattern),
      ilike(customers.email, pattern),
      ilike(customers.referredBy, pattern),
    ];
    if (digitsOnly.length >= 4) {
      searchOrs.push(
        sql`regexp_replace(COALESCE(${customers.phone}, ''), '[^0-9]', '', 'g') LIKE ${`%${digitsOnly}%`}`
      );
    }
    whereParts.push(or(...searchOrs));
  }
  if (referredFilter && referredFilter !== "ALL") {
    whereParts.push(eq(customers.referredBy, referredFilter));
  }
  if (doctorFilter && doctorFilter !== "ALL") {
    whereParts.push(
      sql`EXISTS (
        SELECT 1 FROM prescriptions p
        WHERE p.customer_id = ${customers.id}
          AND p.organization_id = ${filters.organizationId}
          AND p.doctor_name = ${doctorFilter}
      )`
    );
  }
  if (duesFilter) {
    whereParts.push(
      sql`EXISTS (
        SELECT 1 FROM invoices i
        WHERE i.customer_id = ${customers.id}
          AND i.shop_id = ${filters.shopId}
          AND i.deleted_at IS NULL
          AND i.status != 'CANCELLED'
        GROUP BY i.customer_id
        HAVING COALESCE(SUM(i.balance_due), 0) > 0
      )`
    );
  }
  if (statusFilter && statusFilter !== "ALL") {
    if (statusFilter === "PROCESSING") {
      whereParts.push(
        sql`(
          SELECT CASE
            WHEN bool_or(i.fulfillment_status = 'PROCESSING') THEN 'PROCESSING'
            WHEN COALESCE(sum(i.balance_due), 0) > 0 THEN 'PROCESSING'
            ELSE COALESCE((array_agg(i.fulfillment_status ORDER BY i.created_at DESC))[1], 'DELIVERED')
          END
          FROM invoices i
          WHERE i.customer_id = ${customers.id}
            AND i.shop_id = ${filters.shopId}
            AND i.deleted_at IS NULL
            AND i.status != 'CANCELLED'
        ) = 'PROCESSING'`
      );
    } else if (statusFilter === "DELIVERED") {
      whereParts.push(
        sql`(
          SELECT CASE
            WHEN count(*) = 0 THEN 'DELIVERED'
            WHEN bool_or(i.fulfillment_status = 'PROCESSING') THEN 'PROCESSING'
            WHEN COALESCE(sum(i.balance_due), 0) > 0 THEN 'PROCESSING'
            ELSE COALESCE((array_agg(i.fulfillment_status ORDER BY i.created_at DESC))[1], 'DELIVERED')
          END
          FROM invoices i
          WHERE i.customer_id = ${customers.id}
            AND i.shop_id = ${filters.shopId}
            AND i.deleted_at IS NULL
            AND i.status != 'CANCELLED'
        ) = 'DELIVERED'`
      );
    } else {
      whereParts.push(
        sql`(
          SELECT CASE
            WHEN bool_or(i.fulfillment_status = 'PROCESSING') THEN 'PROCESSING'
            WHEN COALESCE(sum(i.balance_due), 0) > 0 THEN 'PROCESSING'
            ELSE (array_agg(i.fulfillment_status ORDER BY i.created_at DESC))[1]
          END
          FROM invoices i
          WHERE i.customer_id = ${customers.id}
            AND i.shop_id = ${filters.shopId}
            AND i.deleted_at IS NULL
            AND i.status != 'CANCELLED'
        ) = ${statusFilter}`
      );
    }
  }

  return and(...whereParts);
}

export async function getCustomersPaginated(
  filters: CustomerPaginatedFilters
): Promise<{
  items: any[];
  totalCount: number;
  page: number;
  pageSize: number;
  kpis: CustomerDashboardKPIs;
  uniqueReferredBy: string[];
  uniqueDoctors: string[];
}> {
  const page = Math.max(1, Number(filters.page) || 1);
  const pageSize = Math.min(100, Math.max(5, Number(filters.pageSize) || 25));
  const offset = (page - 1) * pageSize;

  const combinedWhere = buildCustomerWhereParts(filters);

  const [countRes, pageRows, kpiRes, suggestionsRes] = await Promise.all([
    db
      .select({ value: sql<number>`count(*)::int` })
      .from(customers)
      .where(combinedWhere),

    db
      .select({
        id: customers.id,
        shopId: customers.shopId,
        shopName: shops.name,
        shopSettings: shops.settings,
        organizationId: customers.organizationId,
        registrationId: customers.registrationId,
        fullName: customers.fullName,
        email: customers.email,
        phone: customers.phone,
        referredBy: customers.referredBy,
        createdAt: customers.createdAt,
      })
      .from(customers)
      .leftJoin(shops, eq(customers.shopId, shops.id))
      .where(combinedWhere)
      .orderBy(desc(customers.createdAt), customers.id)
      .limit(pageSize)
      .offset(offset),

    db.execute(sql`
      WITH cust_eff AS (
        SELECT
          i.customer_id,
          CASE
            WHEN bool_or(i.fulfillment_status = 'PROCESSING') THEN 'PROCESSING'
            WHEN COALESCE(sum(i.balance_due), 0) > 0 THEN 'PROCESSING'
            ELSE (array_agg(i.fulfillment_status ORDER BY i.created_at DESC))[1]
          END AS eff_status,
          COALESCE(sum(i.balance_due), 0) AS total_due
        FROM invoices i
        WHERE i.shop_id = ${filters.shopId}
          AND i.deleted_at IS NULL
          AND i.status != 'CANCELLED'
        GROUP BY i.customer_id
      )
      SELECT
        (SELECT count(*)::int FROM customers c WHERE c.organization_id = ${filters.organizationId} AND (c.shop_id = ${filters.shopId} OR EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id = c.id AND i.shop_id = ${filters.shopId} AND i.deleted_at IS NULL))) AS total_customers,
        (SELECT count(*)::int FROM cust_eff WHERE eff_status = 'PROCESSING') AS processing_count,
        (SELECT count(*)::int FROM cust_eff WHERE eff_status = 'READY') AS ready_count,
        (SELECT count(*)::int FROM cust_eff WHERE total_due > 0) AS due_customers_count
    `),

    getClinicalSuggestions(filters.organizationId).catch(() => ({
      referredByList: [],
      doctorNameList: [],
    })),
  ]);

  const totalCount = Number(countRes[0]?.value || 0);
  const customerIds = pageRows.map((r) => r.id);

  const invAggMap = new Map<string, { maxInvoiceDate: any; latestFulfillmentStatus: any; pendingDues: any }>();
  const rxAggMap = new Map<string, { maxPrescriptionDate: any; latestDoctorName: any }>();

  if (customerIds.length > 0) {
    const [invRows, rxRows] = await Promise.all([
      db
        .select({
          customerId: invoices.customerId,
          maxInvoiceDate: sql`max(${invoices.createdAt}) filter (where ${invoices.createdAt} <= NOW())`.as("max_invoice_date"),
          latestFulfillmentStatus: sql`CASE 
            WHEN bool_or(${invoices.fulfillmentStatus} = 'PROCESSING') THEN 'PROCESSING'
            WHEN sum(${invoices.balanceDue}) > 0 THEN 'PROCESSING'
            ELSE (array_agg(${invoices.fulfillmentStatus} order by ${invoices.createdAt} desc))[1]
          END`.as("latest_fulfillment_status"),
          pendingDues: sql`sum(${invoices.balanceDue})`.as("pending_dues"),
        })
        .from(invoices)
        .where(
          and(
            inArray(invoices.customerId, customerIds),
            eq(invoices.shopId, filters.shopId),
            isNull(invoices.deletedAt),
            ne(invoices.status, "CANCELLED")
          )
        )
        .groupBy(invoices.customerId),

      db
        .select({
          customerId: prescriptions.customerId,
          maxPrescriptionDate: sql`max(COALESCE(${prescriptions.prescribedAt}::timestamp, ${prescriptions.createdAt})) filter (where COALESCE(${prescriptions.prescribedAt}::timestamp, ${prescriptions.createdAt}) <= NOW())`.as("max_prescription_date"),
          latestDoctorName: sql`(array_agg(${prescriptions.doctorName} order by ${prescriptions.createdAt} desc))[1]`.as("latest_doctor_name"),
        })
        .from(prescriptions)
        .where(
          and(
            inArray(prescriptions.customerId, customerIds),
            eq(prescriptions.organizationId, filters.organizationId)
          )
        )
        .groupBy(prescriptions.customerId),
    ]);

    for (const r of invRows) invAggMap.set(r.customerId, r);
    for (const r of rxRows) rxAggMap.set(r.customerId, r);
  }

  const nowTime = Date.now();
  const items = pageRows.map((row) => {
    const inv = invAggMap.get(row.id);
    const rx = rxAggMap.get(row.id);
    const dates = [
      new Date(row.createdAt),
      inv?.maxInvoiceDate ? new Date(inv.maxInvoiceDate as string) : null,
      rx?.maxPrescriptionDate ? new Date(rx.maxPrescriptionDate as string) : null,
    ].filter((d): d is Date => d !== null && !isNaN(d.getTime()) && d.getTime() <= nowTime);

    const lastVisitDate = dates.length > 0
      ? new Date(Math.max(...dates.map((d) => d.getTime())))
      : new Date(row.createdAt);

    return {
      id: row.id,
      shopId: row.shopId,
      shopName: row.shopName ? getInternalShopDisplayName({ name: row.shopName, settings: row.shopSettings }) : null,
      organizationId: row.organizationId,
      registrationId: row.registrationId,
      fullName: row.fullName,
      email: row.email,
      phone: row.phone,
      referredBy: row.referredBy || null,
      doctorName: (rx?.latestDoctorName as string) || null,
      lastVisitDate,
      orderStatus: (inv?.latestFulfillmentStatus as string) || "DELIVERED",
      pendingDues: Number(inv?.pendingDues || 0),
    };
  });

  const kpiRow: any = (kpiRes as any)?.[0] || (kpiRes as any)?.rows?.[0] || {};
  const kpis: CustomerDashboardKPIs = {
    totalCustomers: Number(kpiRow.total_customers || 0),
    processingCount: Number(kpiRow.processing_count || 0),
    readyCount: Number(kpiRow.ready_count || 0),
    dueCustomersCount: Number(kpiRow.due_customers_count || 0),
  };

  return {
    items,
    totalCount,
    page,
    pageSize,
    kpis,
    uniqueReferredBy: suggestionsRes.referredByList,
    uniqueDoctors: suggestionsRes.doctorNameList,
  };
}

export async function exportCustomersCSVData(
  filters: CustomerPaginatedFilters
): Promise<string> {
  const combinedWhere = buildCustomerWhereParts(filters);

  const rows = await db
    .select({
      registrationId: customers.registrationId,
      fullName: customers.fullName,
      phone: customers.phone,
      email: customers.email,
      referredBy: customers.referredBy,
      registeredBranch: shops.name,
      registeredBranchSettings: shops.settings,
      createdAt: customers.createdAt,
      pendingDues: sql<string>`COALESCE((SELECT SUM(i.balance_due)::text FROM invoices i WHERE i.customer_id = ${customers.id} AND i.shop_id = ${filters.shopId} AND i.deleted_at IS NULL AND i.status != 'CANCELLED'), '0.00')`,
      orderStatus: sql<string>`COALESCE((
        SELECT CASE
          WHEN bool_or(i.fulfillment_status = 'PROCESSING') THEN 'PROCESSING'
          WHEN COALESCE(sum(i.balance_due), 0) > 0 THEN 'PROCESSING'
          ELSE (array_agg(i.fulfillment_status ORDER BY i.created_at DESC))[1]
        END
        FROM invoices i
        WHERE i.customer_id = ${customers.id}
          AND i.shop_id = ${filters.shopId}
          AND i.deleted_at IS NULL
          AND i.status != 'CANCELLED'
      ), 'DELIVERED')`,
    })
    .from(customers)
    .leftJoin(shops, eq(customers.shopId, shops.id))
    .where(combinedWhere)
    .orderBy(desc(customers.createdAt));

  const escapeCSV = (val: unknown) => {
    const raw = String(val ?? "");
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    if (safe.includes(",") || safe.includes('"') || safe.includes("\n") || safe.includes("\r")) {
      return `"${safe.replace(/"/g, '""')}"`;
    }
    return safe;
  };

  const headers = [
    "Registration ID",
    "Full Name",
    "Phone",
    "Email",
    "Registered Branch",
    "Referred By",
    "Latest Order Status",
    "Pending Dues (INR)",
    "Created Date",
  ];

  const lines = [headers.map(escapeCSV).join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.registrationId || "",
        r.fullName,
        r.phone,
        r.email || "",
        r.registeredBranch
          ? getInternalShopDisplayName({ name: r.registeredBranch, settings: r.registeredBranchSettings })
          : "",
        r.referredBy || "",
        r.orderStatus || "DELIVERED",
        Number(r.pendingDues || 0).toFixed(2),
        r.createdAt ? new Date(r.createdAt).toISOString().split("T")[0] : "",
      ]
        .map(escapeCSV)
        .join(",")
    );
  }

  return "\uFEFF" + lines.join("\r\n");
}

/**
 * Get unified dashboard data for all customers in a shop.
 */
export async function getCustomersDashboard(shopId: string): Promise<any[]> {
  const lastInvoiceSubquery = db
    .select({
      customerId: invoices.customerId,
      maxInvoiceDate: sql`max(${invoices.createdAt}) filter (where ${invoices.createdAt} <= NOW())`.as("max_invoice_date"),
      latestFulfillmentStatus: sql`CASE 
        WHEN bool_or(${invoices.fulfillmentStatus} = 'PROCESSING') THEN 'PROCESSING'
        WHEN sum(${invoices.balanceDue}) > 0 THEN 'PROCESSING'
        ELSE (array_agg(${invoices.fulfillmentStatus} order by ${invoices.createdAt} desc))[1]
      END`.as("latest_fulfillment_status"),
      pendingDues: sql`sum(${invoices.balanceDue})`.as("pending_dues"),
    })
    .from(invoices)
    .where(
      and(
        eq(invoices.shopId, shopId),
        isNull(invoices.deletedAt),
        ne(invoices.status, "CANCELLED")
      )
    )
    .groupBy(invoices.customerId)
    .as("inv_agg");

  const lastPrescriptionSubquery = db
    .select({
      customerId: prescriptions.customerId,
      maxPrescriptionDate: sql`max(COALESCE(${prescriptions.prescribedAt}::timestamp, ${prescriptions.createdAt})) filter (where COALESCE(${prescriptions.prescribedAt}::timestamp, ${prescriptions.createdAt}) <= NOW())`.as("max_prescription_date"),
      latestDoctorName: sql`(array_agg(${prescriptions.doctorName} order by ${prescriptions.createdAt} desc))[1]`.as("latest_doctor_name"),
    })
    .from(prescriptions)
    .where(eq(prescriptions.shopId, shopId))
    .groupBy(prescriptions.customerId)
    .as("rx_agg");

  const results = await db
    .select({
      id: customers.id,
      shopId: customers.shopId,
      organizationId: customers.organizationId,
      registrationId: customers.registrationId,
      fullName: customers.fullName,
      email: customers.email,
      phone: customers.phone,
      referredBy: customers.referredBy,
      createdAt: customers.createdAt,
      maxInvoiceDate: lastInvoiceSubquery.maxInvoiceDate,
      latestFulfillmentStatus: lastInvoiceSubquery.latestFulfillmentStatus,
      pendingDues: lastInvoiceSubquery.pendingDues,
      maxPrescriptionDate: lastPrescriptionSubquery.maxPrescriptionDate,
      latestDoctorName: lastPrescriptionSubquery.latestDoctorName,
    })
    .from(customers)
    .leftJoin(lastInvoiceSubquery, eq(customers.id, lastInvoiceSubquery.customerId))
    .leftJoin(lastPrescriptionSubquery, eq(customers.id, lastPrescriptionSubquery.customerId))
    .where(eq(customers.shopId, shopId))
    .orderBy(desc(customers.createdAt));

  const nowTime = Date.now();

  return results.map((row) => {
    // Determine last visit date as MAX(invoice date, prescription date, customer creation date)
    // Strictly bounded to past/present (<= NOW()) so future bookings or future-dated records never show as last visit.
    const dates = [
      new Date(row.createdAt),
      row.maxInvoiceDate ? new Date(row.maxInvoiceDate as string) : null,
      row.maxPrescriptionDate ? new Date(row.maxPrescriptionDate as string) : null,
    ].filter((d): d is Date => d !== null && !isNaN(d.getTime()) && d.getTime() <= nowTime);

    const lastVisitDate = dates.length > 0
      ? new Date(Math.max(...dates.map((d) => d.getTime())))
      : new Date(row.createdAt);

    return {
      id: row.id,
      shopId: row.shopId,
      organizationId: row.organizationId,
      registrationId: row.registrationId,
      fullName: row.fullName,
      email: row.email,
      phone: row.phone,
      referredBy: row.referredBy || null,
      doctorName: (row.latestDoctorName as string) || null,
      lastVisitDate,
      orderStatus: (row.latestFulfillmentStatus as string) || "DELIVERED",
      pendingDues: Number(row.pendingDues || 0),
    };
  });
}

/**
 * Fetch distinct Referred By and Doctor Name values for autocomplete suggestions.
 */
export async function getClinicalSuggestions(organizationId: string): Promise<{
  referredByList: string[];
  doctorNameList: string[];
}> {
  const [referredRows, doctorRows] = await Promise.all([
    db
      .selectDistinct({ name: customers.referredBy })
      .from(customers)
      .where(
        and(
          eq(customers.organizationId, organizationId),
          sql`${customers.referredBy} IS NOT NULL AND ${customers.referredBy} != ''`
        )
      )
      .limit(200),
    db
      .selectDistinct({ name: prescriptions.doctorName })
      .from(prescriptions)
      .where(
        and(
          eq(prescriptions.organizationId, organizationId),
          sql`${prescriptions.doctorName} IS NOT NULL AND ${prescriptions.doctorName} != ''`
        )
      )
      .limit(200),
  ]);

  const referredByList = referredRows
    .map((r) => r.name)
    .filter((n): n is string => Boolean(n));
  const doctorNameList = doctorRows
    .map((r) => r.name)
    .filter((n): n is string => Boolean(n));

  return { referredByList, doctorNameList };
}

/**
 * Fetch all orders for a specific customer with full item details and receipts.
 */
export async function getCustomerOrders(
  customerId: string,
  organizationId: string
): Promise<OrderItem[]> {
  const ordersListRaw = await db
    .select({
      id: invoices.id,
      orderId: sql<string>`COALESCE(${orders.id}, ${invoices.id})`,
      orderNumber: sql<string>`COALESCE(${orders.orderNumber}, ${invoices.invoiceNumber})`,
      invoiceId: invoices.id,
      invoiceNumber: invoices.invoiceNumber,
      createdAt: sql<Date>`COALESCE(${orders.createdAt}, ${invoices.createdAt})`,
      total: invoices.total,
      amountPaid: invoices.amountPaid,
      balanceDue: invoices.balanceDue,
      paymentMethod: invoices.paymentMethod,
      status: invoices.status,
      fulfillmentStatus: invoices.fulfillmentStatus,
      estimatedDelivery: invoices.estimatedDelivery,
      isRescheduled: invoices.isRescheduled,
      customerId: customers.id,
      customerName: customers.fullName,
      customerPhone: customers.phone,
      customerEmail: customers.email,
      receiptId: orders.receiptId,
      notes: invoices.notes,
      shopId: invoices.shopId,
      shopName: shops.name,
      shopSettings: shops.settings,
    })
    .from(invoices)
    .innerJoin(customers, eq(invoices.customerId, customers.id))
    .leftJoin(orders, eq(orders.invoiceId, invoices.id))
    .leftJoin(shops, eq(invoices.shopId, shops.id))
    .where(
      and(
        eq(invoices.customerId, customerId),
        eq(invoices.organizationId, organizationId),
        isNull(invoices.deletedAt),
        ne(invoices.status, "CANCELLED"),
        sql`(${orders.deletedAt} IS NULL OR ${orders.id} IS NULL)`
      )
    )
    .orderBy(desc(sql`COALESCE(${orders.createdAt}, ${invoices.createdAt})`));

  if (ordersListRaw.length === 0) return [];

  const invoiceIds = ordersListRaw.map((o) => o.invoiceId);

  const [itemsRaw, receiptsRaw] = await Promise.all([
    db
      .select({
        invoiceId: invoiceItems.invoiceId,
        description: invoiceItems.description,
        quantity: invoiceItems.quantity,
        category: inventory.category,
        sku: inventory.sku,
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
      .orderBy(receipts.createdAt),
  ]);

  // Group items by invoiceId
  const itemsByInvoice = new Map<string, SKUDetail[]>();
  itemsRaw.forEach((item) => {
    const list = itemsByInvoice.get(item.invoiceId) || [];
    list.push({
      description: item.description || "Optical Item",
      quantity: item.quantity,
      category: item.category,
      sku: item.sku,
    });
    itemsByInvoice.set(item.invoiceId, list);
  });

  // Group receipts by invoiceId
  const receiptsByInvoice = new Map<string, ReceiptItem[]>();
  receiptsRaw.forEach((rcp) => {
    const list = receiptsByInvoice.get(rcp.invoiceId) || [];
    list.push({
      id: rcp.id,
      receiptNumber: rcp.receiptNumber,
      amountPaid: rcp.amountPaid,
      balanceDue: rcp.balanceDue,
      paymentMethod: rcp.paymentMethod,
      createdAt: rcp.createdAt,
    });
    receiptsByInvoice.set(rcp.invoiceId, list);
  });

  return ordersListRaw.map((ord) => {
    const skus = itemsByInvoice.get(ord.invoiceId) || [];
    const ordReceipts = receiptsByInvoice.get(ord.invoiceId) || [];

    // Derive category description
    let categoryText = "Optical Order";
    const categories = Array.from(new Set(skus.map((s) => s.category).filter(Boolean)));
    if (categories.includes("FRAME") && categories.includes("LENS")) {
      categoryText = "Spectacles Order";
    } else if (categories.includes("FRAME")) {
      categoryText = "Eyeglass Frame";
    } else if (categories.includes("LENS")) {
      categoryText = "Prescription Lenses";
    } else if (categories.includes("CONTACT_LENS")) {
      categoryText = "Contact Lenses";
    } else if (categories.includes("SUNGLASSES")) {
      categoryText = "Designer Sunglasses";
    } else if (categories.includes("ACCESSORY")) {
      categoryText = "Optical Accessories";
    }

    return {
      id: ord.orderId,
      orderNumber: ord.orderNumber,
      invoiceId: ord.invoiceId,
      invoiceNumber: ord.invoiceNumber,
      createdAt: ord.createdAt,
      total: ord.total,
      amountPaid: ord.amountPaid,
      balanceDue: ord.balanceDue,
      paymentMethod: ord.paymentMethod,
      fulfillmentStatus: ord.fulfillmentStatus,
      estimatedDelivery: ord.estimatedDelivery,
      isRescheduled: ord.isRescheduled,
      customerId: ord.customerId,
      customerName: ord.customerName,
      customerPhone: ord.customerPhone,
      customerEmail: ord.customerEmail,
      skus,
      categoryText,
      receiptId: ord.receiptId,
      receipts: ordReceipts,
      shopId: ord.shopId,
      shopName: ord.shopName ? getInternalShopDisplayName({ name: ord.shopName, settings: ord.shopSettings }) : null,
    };
  });
}

/**
 * Get full profile details, prescriptions, invoices, orders and stats for a customer.
 */
export async function getCustomerProfileData(
  customerId: string,
  organizationId: string
): Promise<any | null> {
  // Fetch customer, prescriptions, invoices, orders, credit ledger, and org shops in parallel to minimize database latency
  const [customerResult, customerPrescriptions, customerInvoices, customerOrders, creditLedgerResult, orgShopsList] = await Promise.all([
    db
      .select()
      .from(customers)
      .where(
        and(
          eq(customers.id, customerId),
          eq(customers.organizationId, organizationId)
        )
      )
      .limit(1),
    db
      .select()
      .from(prescriptions)
      .where(
        and(
          eq(prescriptions.customerId, customerId),
          eq(prescriptions.organizationId, organizationId)
        )
      )
      .orderBy(
        sql`COALESCE(${prescriptions.prescribedAt}, (${prescriptions.createdAt})::date) DESC`,
        desc(prescriptions.createdAt)
      ),
    db
      .select()
      .from(invoices)
      .where(
        and(
          eq(invoices.customerId, customerId),
          eq(invoices.organizationId, organizationId),
          isNull(invoices.deletedAt)
        )
      )
      .orderBy(desc(invoices.createdAt)),
    getCustomerOrders(customerId, organizationId).catch((err) => {
      console.warn("[getCustomerProfileData] Failed to fetch customer orders:", err);
      return [] as OrderItem[];
    }),
    db
      .select()
      .from(customerCreditLedger)
      .where(
        and(
          eq(customerCreditLedger.customerId, customerId),
          eq(customerCreditLedger.organizationId, organizationId)
        )
      )
      .orderBy(desc(customerCreditLedger.createdAt)),
    db
      .select({ id: shops.id, name: shops.name, settings: shops.settings })
      .from(shops)
      .where(eq(shops.organizationId, organizationId)),
  ]);

  const customerRaw = customerResult[0] || null;
  if (!customerRaw) return null;

  const shopNameMap = new Map(orgShopsList.map((s) => [s.id, getInternalShopDisplayName(s)]));
  const customer = {
    ...customerRaw,
    shopName: shopNameMap.get(customerRaw.shopId) || null,
  };
  const enrichedPrescriptions = customerPrescriptions.map((p) => ({
    ...p,
    shopName: shopNameMap.get(p.shopId) || null,
  }));
  const enrichedInvoices = customerInvoices.map((inv) => ({
    ...inv,
    shopName: shopNameMap.get(inv.shopId) || null,
  }));

  // Retrieve cached taxpayer metadata if customer has a registered GSTIN
  let gstinDetails: any = null;
  if (customer.gstin) {
    try {
      const cleanGstin = customer.gstin.trim().toUpperCase();
      const [cached] = await db
        .select()
        .from(customerGstinCache)
        .where(eq(customerGstinCache.gstin, cleanGstin))
        .limit(1);

      const meta = extractGSTINMetadata(cleanGstin);

      if (cached) {
        gstinDetails = {
          gstin: cached.gstin,
          legalName: cached.legalName,
          tradeName: cached.tradeName || cached.legalName,
          status: cached.status,
          taxpayerType: cached.taxpayerType || meta?.entityType || "Regular",
          pan: meta?.pan || "",
          stateCode: cached.stateCode || meta?.stateCode || "",
          state: cached.state || meta?.stateName || "",
          city: cached.city || "",
          address: cached.addressLine || "",
          pincode: cached.pincode || "",
        };
      } else if (meta) {
        gstinDetails = {
          gstin: cleanGstin,
          legalName: customer.fullName,
          tradeName: customer.fullName,
          status: "Active",
          taxpayerType: meta.entityType,
          pan: meta.pan,
          stateCode: meta.stateCode,
          state: meta.stateName,
          city: customer.city || "",
          address: customer.address || "",
          pincode: customer.pincode || "",
        };
      }
    } catch (gstErr) {
      console.error("[getCustomerProfileData] Error querying GST cache:", gstErr);
    }
  }

  // 4. Calculate aggregates (strictly excluding deleted or cancelled invoices)
  const activeInvoices = enrichedInvoices.filter(
    (inv) => !inv.deletedAt && inv.status !== "CANCELLED"
  );
  const activeOrders = customerOrders.filter(
    (ord) => ord.status !== "CANCELLED"
  );

  const pendingDues = activeOrders.length > 0
    ? activeOrders.reduce((sum, ord) => sum + (parseFloat(ord.balanceDue) || 0), 0)
    : activeInvoices.reduce((sum, inv) => sum + Number(inv.balanceDue || 0), 0);

  const totalOrderValue = activeOrders.length > 0
    ? activeOrders.reduce((sum, ord) => sum + (parseFloat(ord.total) || 0), 0)
    : activeInvoices.reduce((sum, inv) => sum + Number(inv.total || 0), 0);

  const totalOrdersCount = activeOrders.length || activeInvoices.length;

  const nowTime = Date.now();
  const dates = [
    new Date(customer.createdAt),
    ...activeInvoices.map((inv) => new Date(inv.createdAt)),
    ...customerPrescriptions.map((p) => new Date(p.prescribedAt || p.createdAt)),
  ].filter((d): d is Date => !isNaN(d.getTime()) && d.getTime() <= nowTime);

  const lastVisitDate = dates.length > 0
    ? new Date(Math.max(...dates.map((d) => d.getTime())))
    : new Date(customer.createdAt);

  const latestPrescription = customerPrescriptions[0] || null;
  const latestInvoice = customerOrders.length > 0
    ? {
        id: customerOrders[0].invoiceId,
        invoiceNumber: customerOrders[0].invoiceNumber,
        total: customerOrders[0].total,
        balanceDue: customerOrders[0].balanceDue,
        status: (parseFloat(customerOrders[0].balanceDue) === 0 ? "PAID" : "PENDING") as "DRAFT" | "PENDING" | "PAID" | "CANCELLED",
        fulfillmentStatus: (customerOrders[0].fulfillmentStatus as any) || "PROCESSING",
        createdAt: customerOrders[0].createdAt,
        notes: null,
      }
    : (activeInvoices[0] || null);

  return {
    customer,
    prescriptions: enrichedPrescriptions,
    invoices: activeInvoices,
    orders: customerOrders,
    creditLedger: creditLedgerResult,
    pendingDues,
    totalOrderValue,
    totalOrdersCount,
    lastVisitDate,
    latestPrescription,
    latestInvoice,
    gstinDetails,
  };
}

/**
 * Generate sequential registration IDs in batch for a shop.
 */
export async function generateBatchRegistrationIds(
  shopId: string,
  count: number,
  dbInstance: any = db
): Promise<string[]> {
  if (count <= 0) return [];

  // Fetch current shop organizationId and custom series settings
  const [shop] = await dbInstance
    .select({
      organizationId: shops.organizationId,
      settings: shops.settings,
    })
    .from(shops)
    .where(eq(shops.id, shopId))
    .limit(1);

  if (!shop) {
    throw new Error(`Shop with ID ${shopId} not found.`);
  }

  // Determine shop sequence number within the organization
  const orgShops = await dbInstance
    .select({ id: shops.id })
    .from(shops)
    .where(eq(shops.organizationId, shop.organizationId))
    .orderBy(shops.createdAt);

  const shopIndex = orgShops.findIndex((s: any) => s.id === shopId);
  const shopNum = shopIndex !== -1 ? shopIndex + 1 : 1;

  const customConfig = (shop.settings as any)?.documentSeries?.customer;
  const config = customConfig
    ? { ...DEFAULT_DOCUMENT_SERIES.customer, ...customConfig }
    : DEFAULT_DOCUMENT_SERIES.customer;

  const now = new Date();
  const seriesPrefix = buildSeriesPrefix(config, shopNum, now);

  const candidateCustomers = await dbInstance
    .select({
      registrationId: customers.registrationId,
    })
    .from(customers)
    .where(
      and(
        eq(customers.organizationId, shop.organizationId),
        ilike(customers.registrationId, `${seriesPrefix}%`)
      )
    )
    .orderBy(
      sql`length(${customers.registrationId}) DESC`,
      desc(customers.registrationId)
    )
    .limit(50);

  let maxDbSerial: number | null = null;
  for (const cust of candidateCustomers) {
    if (cust?.registrationId) {
      const parsed = extractTrailingSerial(cust.registrationId, seriesPrefix);
      if (parsed !== null && (maxDbSerial === null || parsed > maxDbSerial)) {
        maxDbSerial = parsed;
      }
    }
  }

  const configuredNext =
    typeof config.nextNumber === "number" && config.nextNumber > 0
      ? config.nextNumber
      : 1;

  const nextSerial =
    maxDbSerial !== null
      ? Math.max(configuredNext, maxDbSerial + 1)
      : configuredNext;

  const generatedIds: string[] = [];
  for (let i = 0; i < count; i++) {
    generatedIds.push(formatDocumentNumber(config, nextSerial + i, shopNum, now));
  }

  return generatedIds;
}

export interface BulkCustomerInput {
  fullName: string;
  phone: string;
  email?: string | null;
  gender?: "MALE" | "FEMALE" | "OTHER" | null;
  dateOfBirth?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  referredBy?: string | null;
  notes?: string | null;
}

/**
 * High-performance batch insertion for bulk customers import.
 */
export async function bulkCreateCustomers(
  shopId: string,
  organizationId: string,
  records: BulkCustomerInput[]
): Promise<{ count: number; firstRegId: string; lastRegId: string }> {
  if (!records || records.length === 0) {
    return { count: 0, firstRegId: "", lastRegId: "" };
  }

  return await db.transaction(async (tx) => {
    // 1. Generate sequential batch registration IDs
    const regIds = await generateBatchRegistrationIds(shopId, records.length, tx);

    // 2. Prepare customer insert rows
    const insertData = records.map((rec, idx) => ({
      shopId,
      organizationId,
      registrationId: regIds[idx],
      fullName: rec.fullName.trim(),
      phone: rec.phone.trim().replace(/[\s-]/g, ""),
      email: rec.email?.trim() || null,
      gender: rec.gender || null,
      dateOfBirth: rec.dateOfBirth || null,
      address: rec.address?.trim() || null,
      city: rec.city?.trim() || null,
      state: rec.state?.trim() || null,
      pincode: rec.pincode?.trim() || null,
      referredBy: rec.referredBy?.trim() || null,
      notes: rec.notes?.trim() || null,
      storeCredit: "0.00",
    }));

    // 3. Batch insert
    await tx.insert(customers).values(insertData);

    return {
      count: records.length,
      firstRegId: regIds[0] || "",
      lastRegId: regIds[regIds.length - 1] || "",
    };
  });
}

