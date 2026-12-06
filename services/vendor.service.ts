"use server";

import { db } from "@/lib/drizzle";
import {
  vendors,
  purchaseOrders,
  vendorPayments,
  purchaseReturns,
  purchaseReturnItems,
  inventory,
  shops,
} from "@/db/schema";
import { eq, and, or, ilike, desc, asc, sql, ne } from "drizzle-orm";
import type { Vendor, NewVendor, VendorCategory } from "@/types";

export interface VendorWithStats extends Vendor {
  totalPurchaseCount: number;
  challanCount: number;
  totalPurchaseAmount: number;
  totalReturnAmount: number;
  outstandingBalance: number;
  lastPurchaseDate: string | null;
}

export interface VendorKPIs {
  totalVendors: number;
  totalValuation: number;
  framesCount: number;
  lensesCount: number;
  outstandingPayable: number;
}

export interface GetVendorsOptions {
  search?: string;
  category?: string;
  status?: "ACTIVE" | "INACTIVE" | "ALL";
  scope?: "SHOP" | "ORG";
  limit?: number;
  offset?: number;
}

export interface VendorDetailAnalytics {
  totalPurchaseCount: number;
  challanCount: number;
  totalSpend: number;
  averageOrderValue: number;
  lastPurchaseDate: string | null;
  draftCount: number;
  completedCount: number;
  totalReturnsCount: number;
  totalReturnsAmount: number;
  outstandingBalance: number;
}

export interface VendorOrderDetail {
  id: string;
  shopId: string;
  shopName: string;
  purchaseNumber: string;
  purchaseDate: string;
  documentType: string;
  status: "DRAFT" | "COMPLETED" | "CANCELLED";
  paymentStatus: string;
  totalQuantity: number;
  totalNetPurchase: string;
  taxType: string;
  taxRule: string;
  itemCount: number;
}

export interface VendorLedgerEntry {
  id: string;
  shopId: string;
  shopName: string;
  voucherNumber: string | null;
  paymentDate: string;
  paymentMode: string;
  transactionType: string;
  openingBalance: string;
  debitAmount: string;
  creditAmount: string;
  closingBalance: string;
  remarks: string | null;
}

export interface VendorReturnEntry {
  id: string;
  shopId: string;
  shopName: string;
  returnNumber: string;
  returnDate: string;
  netAmount: string;
  gstAmount: string;
  status: string;
  itemCount: number;
}

/**
 * Get all active vendors for an organization.
 */
export async function getVendorsByOrganization(
  organizationId: string
): Promise<Vendor[]> {
  return db
    .select()
    .from(vendors)
    .where(
      and(
        eq(vendors.organizationId, organizationId),
        eq(vendors.isActive, true)
      )
    )
    .orderBy(asc(vendors.name));
}

/**
 * Search vendors for autocomplete based on name, contact person, phone, or GSTIN.
 */
export async function searchVendors(
  organizationId: string,
  query: string
): Promise<Vendor[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    return getVendorsByOrganization(organizationId);
  }

  return db
    .select()
    .from(vendors)
    .where(
      and(
        eq(vendors.organizationId, organizationId),
        eq(vendors.isActive, true),
        or(
          ilike(vendors.name, `%${cleanQuery}%`),
          ilike(vendors.contactPerson, `%${cleanQuery}%`),
          ilike(vendors.phone, `%${cleanQuery}%`),
          ilike(vendors.gstin, `%${cleanQuery}%`)
        )
      )
    )
    .orderBy(asc(vendors.name))
    .limit(20);
}

/**
 * Get vendors with aggregated purchase stats for the Directory Table.
 */
export async function getVendorsWithStats(
  shopId: string,
  organizationId: string,
  options?: GetVendorsOptions
): Promise<{ vendors: VendorWithStats[]; totalCount: number }> {
  const limit = options?.limit ?? 50;
  const offset = options?.offset ?? 0;
  const status = options?.status ?? "ACTIVE";
  const scope = options?.scope ?? "SHOP";
  const search = options?.search?.trim();
  const category = options?.category;

  const isShopScoped = scope === "SHOP" && Boolean(shopId);

  // Build filter conditions
  const conditions = [eq(vendors.organizationId, organizationId)];

  if (isShopScoped) {
    conditions.push(
      or(
        eq(vendors.shopId, shopId),
        sql`EXISTS (SELECT 1 FROM ${purchaseOrders} po WHERE po.vendor_id = ${vendors.id} AND po.shop_id = ${shopId})`,
        sql`EXISTS (SELECT 1 FROM ${vendorPayments} vp WHERE vp.vendor_id = ${vendors.id} AND vp.shop_id = ${shopId})`,
        sql`EXISTS (SELECT 1 FROM ${purchaseReturns} pr WHERE pr.vendor_id = ${vendors.id} AND pr.shop_id = ${shopId})`,
        sql`EXISTS (SELECT 1 FROM ${inventory} inv WHERE inv.vendor_id = ${vendors.id} AND inv.shop_id = ${shopId})`
      )!
    );
  }

  if (status === "ACTIVE") {
    conditions.push(eq(vendors.isActive, true));
  } else if (status === "INACTIVE") {
    conditions.push(eq(vendors.isActive, false));
  }

  if (category && category !== "ALL") {
    conditions.push(eq(vendors.category, category));
  }

  if (search) {
    conditions.push(
      or(
        ilike(vendors.name, `%${search}%`),
        ilike(vendors.contactPerson, `%${search}%`),
        ilike(vendors.phone, `%${search}%`),
        ilike(vendors.gstin, `%${search}%`),
        ilike(vendors.city, `%${search}%`),
        ilike(vendors.state, `%${search}%`)
      )!
    );
  }

  const whereClause = and(...conditions);

  const poWhere = isShopScoped
    ? and(
        eq(purchaseOrders.organizationId, organizationId),
        eq(purchaseOrders.shopId, shopId),
        ne(purchaseOrders.documentType, "PAYMENT_VOUCHER")
      )
    : and(
        eq(purchaseOrders.organizationId, organizationId),
        ne(purchaseOrders.documentType, "PAYMENT_VOUCHER")
      );

  const poStats = db
    .select({
      vendorId: purchaseOrders.vendorId,
      purchaseCount: sql<number>`count(${purchaseOrders.id})::int`.as("po_count"),
      challanCount: sql<number>`count(*) filter (where ${purchaseOrders.documentType} = 'DELIVERY_CHALLAN')::int`.as("po_challan_count"),
      purchaseAmount: sql<number>`coalesce(sum(${purchaseOrders.totalNetPurchase}::numeric), 0)::float`.as("po_amount"),
      lastPurchaseDate: sql<string | null>`max(${purchaseOrders.purchaseDate}::text)`.as("po_last_date"),
    })
    .from(purchaseOrders)
    .where(poWhere)
    .groupBy(purchaseOrders.vendorId)
    .as("po_stats");

  const retWhere = isShopScoped
    ? and(eq(purchaseReturns.organizationId, organizationId), eq(purchaseReturns.shopId, shopId))
    : eq(purchaseReturns.organizationId, organizationId);

  const retStats = db
    .select({
      vendorId: purchaseReturns.vendorId,
      returnAmount: sql<number>`coalesce(sum(${purchaseReturns.netAmount}::numeric), 0)::float`.as("ret_amount"),
    })
    .from(purchaseReturns)
    .where(retWhere)
    .groupBy(purchaseReturns.vendorId)
    .as("ret_stats");

  const [rows, countResult] = await Promise.all([
    db
      .select({
        vendor: vendors,
        totalPurchaseCount: sql<number>`coalesce(${poStats.purchaseCount}, 0)::int`,
        challanCount: sql<number>`coalesce(${poStats.challanCount}, 0)::int`,
        totalPurchaseAmount: sql<number>`coalesce(${poStats.purchaseAmount}, 0)::float`,
        totalReturnAmount: sql<number>`coalesce(${retStats.returnAmount}, 0)::float`,
        lastPurchaseDate: poStats.lastPurchaseDate,
      })
      .from(vendors)
      .leftJoin(poStats, eq(vendors.id, poStats.vendorId))
      .leftJoin(retStats, eq(vendors.id, retStats.vendorId))
      .where(whereClause)
      .orderBy(desc(sql`coalesce(${poStats.purchaseAmount}, 0)`), asc(vendors.name))
      .limit(limit)
      .offset(offset),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(vendors)
      .where(whereClause),
  ]);

  const mappedVendors: VendorWithStats[] = rows.map((r) => ({
    ...r.vendor,
    totalPurchaseCount: r.totalPurchaseCount || 0,
    challanCount: r.challanCount || 0,
    totalPurchaseAmount: r.totalPurchaseAmount || 0,
    totalReturnAmount: r.totalReturnAmount || 0,
    outstandingBalance: Number(r.vendor.currentBalance) || 0,
    lastPurchaseDate: r.lastPurchaseDate ?? null,
  }));

  const totalCount = countResult[0]?.count || 0;

  return { vendors: mappedVendors, totalCount };
}

/**
 * Get KPI aggregates for the Vendor Directory (branch-aware or organization-wide).
 */
export async function getVendorKPIs(
  organizationId: string,
  shopId?: string,
  scope: "SHOP" | "ORG" = "SHOP"
): Promise<VendorKPIs> {
  const isShopScoped = scope === "SHOP" && Boolean(shopId);

  const vendorConditions = [
    eq(vendors.organizationId, organizationId),
    eq(vendors.isActive, true),
  ];
  if (isShopScoped && shopId) {
    vendorConditions.push(
      or(
        eq(vendors.shopId, shopId),
        sql`EXISTS (SELECT 1 FROM ${purchaseOrders} po WHERE po.vendor_id = ${vendors.id} AND po.shop_id = ${shopId})`,
        sql`EXISTS (SELECT 1 FROM ${vendorPayments} vp WHERE vp.vendor_id = ${vendors.id} AND vp.shop_id = ${shopId})`,
        sql`EXISTS (SELECT 1 FROM ${purchaseReturns} pr WHERE pr.vendor_id = ${vendors.id} AND pr.shop_id = ${shopId})`,
        sql`EXISTS (SELECT 1 FROM ${inventory} inv WHERE inv.vendor_id = ${vendors.id} AND inv.shop_id = ${shopId})`
      )!
    );
  }

  const poConditions = [
    eq(purchaseOrders.organizationId, organizationId),
    ne(purchaseOrders.documentType, "PAYMENT_VOUCHER"),
  ];
  if (isShopScoped && shopId) {
    poConditions.push(eq(purchaseOrders.shopId, shopId));
  }

  const [vendorCounts, totalValuationResult] = await Promise.all([
    db
      .select({
        total: sql<number>`count(*)::int`,
        frames: sql<number>`count(case when ${vendors.category} = 'FRAMES' then 1 end)::int`,
        lenses: sql<number>`count(case when ${vendors.category} in ('LENSES', 'CONTACT_LENSES') then 1 end)::int`,
        payable: sql<number>`coalesce(sum(${vendors.currentBalance}::numeric), 0)::float`,
      })
      .from(vendors)
      .where(and(...vendorConditions)),
    db
      .select({
        totalValuation: sql<number>`coalesce(sum(${purchaseOrders.totalNetPurchase}::numeric), 0)::float`,
      })
      .from(purchaseOrders)
      .where(and(...poConditions)),
  ]);

  return {
    totalVendors: vendorCounts[0]?.total || 0,
    totalValuation: totalValuationResult[0]?.totalValuation || 0,
    framesCount: vendorCounts[0]?.frames || 0,
    lensesCount: vendorCounts[0]?.lenses || 0,
    outstandingPayable: vendorCounts[0]?.payable || 0,
  };
}

/**
 * Get a single vendor by ID.
 */
export async function getVendorById(
  id: string,
  organizationId: string
): Promise<Vendor | null> {
  const [vendor] = await db
    .select()
    .from(vendors)
    .where(
      and(eq(vendors.id, id), eq(vendors.organizationId, organizationId))
    )
    .limit(1);

  return vendor ?? null;
}

/**
 * Create a new vendor.
 */
export async function createVendor(data: NewVendor): Promise<Vendor> {
  const [vendor] = await db.insert(vendors).values(data).returning();
  return vendor;
}

/**
 * Update an existing vendor.
 */
export async function updateVendor(
  id: string,
  organizationId: string,
  data: Partial<NewVendor>
): Promise<Vendor> {
  const [vendor] = await db
    .update(vendors)
    .set({ ...data, updatedAt: new Date() })
    .where(
      and(eq(vendors.id, id), eq(vendors.organizationId, organizationId))
    )
    .returning();

  return vendor;
}

/**
 * Soft-delete / deactivate or reactivate a vendor.
 */
export async function toggleVendorActive(
  id: string,
  organizationId: string,
  isActive: boolean
): Promise<Vendor> {
  const [vendor] = await db
    .update(vendors)
    .set({ isActive, updatedAt: new Date() })
    .where(
      and(eq(vendors.id, id), eq(vendors.organizationId, organizationId))
    )
    .returning();

  return vendor;
}

/**
 * Backward-compatible deactivate vendor.
 */
export async function deactivateVendor(
  id: string,
  organizationId: string
): Promise<void> {
  await toggleVendorActive(id, organizationId, false);
}

/**
 * Get detailed vendor data with branch-scoped analytics, paginated purchase bills, payment ledger, and returns.
 */
export async function getVendorDetailWithAnalytics(
  vendorId: string,
  organizationId: string,
  options?: {
    shopId?: string;
    scope?: "SHOP" | "ORG";
    limit?: number;
    offset?: number;
  }
): Promise<{
  vendor: Vendor;
  analytics: VendorDetailAnalytics;
  orders: VendorOrderDetail[];
  totalOrdersCount: number;
  ledgerEntries: VendorLedgerEntry[];
  returns: VendorReturnEntry[];
} | null> {
  const vendor = await getVendorById(vendorId, organizationId);
  if (!vendor) return null;

  const limit = options?.limit ?? 25;
  const offset = options?.offset ?? 0;
  const isShopScoped = options?.scope === "SHOP" && Boolean(options?.shopId);

  const poWhere = [
    eq(purchaseOrders.vendorId, vendorId),
    eq(purchaseOrders.organizationId, organizationId),
    ne(purchaseOrders.documentType, "PAYMENT_VOUCHER"),
  ];
  if (isShopScoped && options?.shopId) {
    poWhere.push(eq(purchaseOrders.shopId, options.shopId));
  }

  const vpWhere = [
    eq(vendorPayments.vendorId, vendorId),
    eq(vendorPayments.organizationId, organizationId),
  ];
  if (isShopScoped && options?.shopId) {
    vpWhere.push(eq(vendorPayments.shopId, options.shopId));
  }

  const prWhere = [
    eq(purchaseReturns.vendorId, vendorId),
    eq(purchaseReturns.organizationId, organizationId),
  ];
  if (isShopScoped && options?.shopId) {
    prWhere.push(eq(purchaseReturns.shopId, options.shopId));
  }

  const [[poAgg], orderRows, ledgerRows, returnRows] = await Promise.all([
    db
      .select({
        totalPurchaseCount: sql<number>`count(*)::int`,
        challanCount: sql<number>`count(*) filter (where ${purchaseOrders.documentType} = 'DELIVERY_CHALLAN')::int`,
        totalSpend: sql<number>`coalesce(sum(${purchaseOrders.totalNetPurchase}::numeric), 0)::float`,
        lastPurchaseDate: sql<string | null>`max(${purchaseOrders.purchaseDate}::text)`,
        draftCount: sql<number>`count(*) filter (where ${purchaseOrders.status} = 'DRAFT')::int`,
        completedCount: sql<number>`count(*) filter (where ${purchaseOrders.status} = 'COMPLETED')::int`,
      })
      .from(purchaseOrders)
      .where(and(...poWhere)),
    db
      .select({
        id: purchaseOrders.id,
        shopId: purchaseOrders.shopId,
        shopName: shops.name,
        purchaseNumber: purchaseOrders.purchaseNumber,
        purchaseDate: purchaseOrders.purchaseDate,
        documentType: purchaseOrders.documentType,
        status: purchaseOrders.status,
        paymentStatus: purchaseOrders.paymentStatus,
        totalQuantity: purchaseOrders.totalQuantity,
        totalNetPurchase: purchaseOrders.totalNetPurchase,
        taxType: purchaseOrders.taxType,
        taxRule: purchaseOrders.taxRule,
      })
      .from(purchaseOrders)
      .leftJoin(shops, eq(purchaseOrders.shopId, shops.id))
      .where(and(...poWhere))
      .orderBy(desc(purchaseOrders.purchaseDate), desc(purchaseOrders.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .select({
        id: vendorPayments.id,
        shopId: vendorPayments.shopId,
        shopName: shops.name,
        voucherNumber: vendorPayments.voucherNumber,
        paymentDate: vendorPayments.paymentDate,
        paymentMode: vendorPayments.paymentMode,
        transactionType: vendorPayments.transactionType,
        openingBalance: vendorPayments.openingBalance,
        debitAmount: vendorPayments.debitAmount,
        creditAmount: vendorPayments.creditAmount,
        closingBalance: vendorPayments.closingBalance,
        remarks: vendorPayments.remarks,
      })
      .from(vendorPayments)
      .leftJoin(shops, eq(vendorPayments.shopId, shops.id))
      .where(and(...vpWhere))
      .orderBy(desc(vendorPayments.paymentDate), desc(vendorPayments.createdAt))
      .limit(50),
    db
      .select({
        id: purchaseReturns.id,
        shopId: purchaseReturns.shopId,
        shopName: shops.name,
        returnNumber: purchaseReturns.returnNumber,
        returnDate: purchaseReturns.returnDate,
        netAmount: purchaseReturns.netAmount,
        gstAmount: purchaseReturns.gstAmount,
        status: purchaseReturns.status,
        itemCount: sql<number>`(SELECT count(*)::int FROM ${purchaseReturnItems} pri WHERE pri.purchase_return_id = ${purchaseReturns.id})`,
      })
      .from(purchaseReturns)
      .leftJoin(shops, eq(purchaseReturns.shopId, shops.id))
      .where(and(...prWhere))
      .orderBy(desc(purchaseReturns.returnDate), desc(purchaseReturns.createdAt))
      .limit(50),
  ]);

  const totalPurchaseCount = poAgg?.totalPurchaseCount || 0;
  const totalSpend = poAgg?.totalSpend || 0;
  const averageOrderValue = totalPurchaseCount > 0 ? totalSpend / totalPurchaseCount : 0;

  let totalReturnsAmount = 0;
  for (const r of returnRows) {
    totalReturnsAmount += Number(r.netAmount) || 0;
  }

  // If shop-scoped, derive branch balance from most recent ledger closing balance if available
  const latestLedgerBalance =
    ledgerRows.length > 0
      ? Number(ledgerRows[0].closingBalance) || 0
      : Number(vendor.currentBalance) || 0;

  return {
    vendor,
    analytics: {
      totalPurchaseCount,
      challanCount: poAgg?.challanCount || 0,
      totalSpend,
      averageOrderValue,
      lastPurchaseDate: poAgg?.lastPurchaseDate ?? null,
      draftCount: poAgg?.draftCount || 0,
      completedCount: poAgg?.completedCount || 0,
      totalReturnsCount: returnRows.length,
      totalReturnsAmount,
      outstandingBalance: isShopScoped ? latestLedgerBalance : Number(vendor.currentBalance) || latestLedgerBalance,
    },
    orders: orderRows.map((o) => ({
      id: o.id,
      shopId: o.shopId,
      shopName: o.shopName || "Branch",
      purchaseNumber: o.purchaseNumber,
      purchaseDate: String(o.purchaseDate),
      documentType: o.documentType,
      status: o.status,
      paymentStatus: o.paymentStatus,
      totalQuantity: o.totalQuantity,
      totalNetPurchase: o.totalNetPurchase,
      taxType: o.taxType,
      taxRule: o.taxRule,
      itemCount: o.totalQuantity,
    })),
    totalOrdersCount: totalPurchaseCount,
    ledgerEntries: ledgerRows.map((l) => ({
      id: l.id,
      shopId: l.shopId,
      shopName: l.shopName || "Branch",
      voucherNumber: l.voucherNumber,
      paymentDate: String(l.paymentDate),
      paymentMode: l.paymentMode,
      transactionType: l.transactionType,
      openingBalance: l.openingBalance,
      debitAmount: l.debitAmount,
      creditAmount: l.creditAmount,
      closingBalance: l.closingBalance,
      remarks: l.remarks,
    })),
    returns: returnRows.map((r) => ({
      id: r.id,
      shopId: r.shopId,
      shopName: r.shopName || "Branch",
      returnNumber: r.returnNumber,
      returnDate: String(r.returnDate),
      netAmount: r.netAmount,
      gstAmount: r.gstAmount,
      status: r.status,
      itemCount: Number(r.itemCount) || 0,
    })),
  };
}

/**
 * Safely delete a vendor.
 * If vendor has associated purchase orders, prevents deletion and returns canDelete: false.
 */
export async function deleteVendorSafe(
  vendorId: string,
  organizationId: string
): Promise<{ success: boolean; canDelete: boolean; orderCount: number; message: string }> {
  // Check purchase orders count
  const [poResult] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(purchaseOrders)
    .where(
      and(
        eq(purchaseOrders.vendorId, vendorId),
        eq(purchaseOrders.organizationId, organizationId)
      )
    );

  const orderCount = poResult?.count || 0;

  if (orderCount > 0) {
    return {
      success: false,
      canDelete: false,
      orderCount,
      message: `Cannot delete vendor: ${orderCount} purchase bill(s) are linked to this supplier. Archive the vendor to preserve stock and tax ledger records.`,
    };
  }

  // Safe to delete permanently
  await db
    .delete(vendors)
    .where(
      and(eq(vendors.id, vendorId), eq(vendors.organizationId, organizationId))
    );

  return {
    success: true,
    canDelete: true,
    orderCount: 0,
    message: "Vendor deleted successfully.",
  };
}
