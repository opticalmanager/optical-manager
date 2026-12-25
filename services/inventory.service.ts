"use server";

import { db } from "@/lib/drizzle";
import {
  inventory,
  frameDetails,
  lensDetails,
  contactLensDetails,
  accessoryDetails,
  sunglassDetails,
  stockMovements,
  profiles,
  productCategories,
  organizations,
  invoiceItems,
  invoices,
  customers,
  purchaseOrderItems,
  purchaseOrders,
  vendors,
} from "@/db/schema";
import { eq, and, lte, gt, or, ilike, sql, desc, asc, ne, getTableColumns } from "drizzle-orm";
import type { InventoryItem, NewInventoryItem } from "@/types";


export interface InventoryPaginatedFilters {
  shopId: string;
  category?: string;
  filter?: string;
  sort?: string;
  search?: string;
  includeInactive?: boolean;
  showOnlyActiveSkuCounts?: boolean;
  page?: number;
  pageSize?: number;
}

export interface InventoryDashboardKPIs {
  totalSkuCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  backorderedCount: number;
  inventoryCostValue: number;
  inventoryRetailValue: number;
  historicalCount: number;
}

export interface InventoryListItem extends InventoryItem {
  colorCode?: string | null;
  size?: string | null;
  modelNumber?: string | null;
  frameShape?: string | null;
  material?: string | null;
  lensColor?: string | null;
  isPolarized?: boolean | null;
  lensDesign?: string | null;
  refractiveIndex?: string | null;
  stockPower?: string | null;
  lensSphere?: string | null;
  lensCylinder?: string | null;
  lensAxis?: string | null;
  lensAddPower?: string | null;
  isBlueControl?: boolean | null;
  isAntiReflective?: boolean | null;
  isPhotochromic?: boolean | null;
  clModality?: string | null;
  clColor?: string | null;
  clSphere?: string | null;
  clCylinder?: string | null;
  clAxis?: string | null;
  clAddPower?: string | null;
  clBoxQuantity?: number | null;
  accessoryType?: string | null;
  sizeVolume?: string | null;
  colorPattern?: string | null;
}

function buildInventoryWhereParts(filters: InventoryPaginatedFilters) {
  const parts: any[] = [eq(inventory.shopId, filters.shopId)];
  const hasSearch = Boolean((filters.search || "").trim());

  if (filters.showOnlyActiveSkuCounts) {
    // When Show Only Active SKU Counts is enabled:
    // - Default browse hides sold-out (qty <= 0) & inactive items
    // - Search includes sold-out/inactive items so users can look them up and view their details/history
    if (!hasSearch && !filters.includeInactive && !filters.filter) {
      parts.push(and(eq(inventory.isActive, true), gt(inventory.quantity, 0)));
    }
  } else if (!filters.includeInactive) {
    parts.push(eq(inventory.isActive, true));
  }

  const cat = (filters.category || "").trim().toUpperCase();
  if (cat) {
    parts.push(eq(inventory.category, cat as any));
  }

  const stockFilter = (filters.filter || "").trim().toLowerCase();
  if (stockFilter === "low-stock") {
    parts.push(and(gt(inventory.quantity, 0), lte(inventory.quantity, inventory.minQuantity)));
  } else if (stockFilter === "out-of-stock") {
    parts.push(eq(inventory.quantity, 0));
  } else if (stockFilter === "backordered") {
    parts.push(sql`${inventory.quantity} < 0`);
  } else if (stockFilter === "historical") {
    parts.push(eq(inventory.isActive, false));
  }

  const q = (filters.search || "").trim();
  if (q) {
    const pattern = `%${q}%`;
    parts.push(
      or(
        ilike(inventory.productCode, pattern),
        ilike(inventory.productName, pattern),
        ilike(inventory.name, pattern),
        ilike(inventory.brand, pattern),
        ilike(inventory.model, pattern),
        ilike(inventory.sku, pattern),
        ilike(frameDetails.modelNumber, pattern),
        ilike(sunglassDetails.modelNumber, pattern),
        ilike(frameDetails.colorCode, pattern),
        ilike(sunglassDetails.frameColor, pattern)
      )
    );
  }

  return and(...parts);
}

export async function getInventoryPaginated(
  filters: InventoryPaginatedFilters
): Promise<{
  items: InventoryListItem[];
  totalCount: number;
  page: number;
  pageSize: number;
  kpis: InventoryDashboardKPIs;
}> {
  const page = Math.max(1, Number(filters.page) || 1);
  const pageSize = Math.min(100, Math.max(5, Number(filters.pageSize) || 25));
  const offset = (page - 1) * pageSize;

  const whereCond = buildInventoryWhereParts(filters);
  const hasSearch = Boolean((filters.search || "").trim());

  const sortMode = (filters.sort || "SKU").toUpperCase();
  const orderByClauses =
    sortMode === "PRICE"
      ? [desc(sql`COALESCE(${inventory.price}, 0)`), asc(inventory.name)]
      : sortMode === "STOCK"
      ? [desc(inventory.quantity), asc(inventory.name)]
      : [desc(inventory.isActive), asc(inventory.sku), asc(inventory.name)];

  const cat = (filters.category || "").trim().toUpperCase();
  const kpiWhere = cat
    ? and(eq(inventory.shopId, filters.shopId), eq(inventory.category, cat as any))
    : eq(inventory.shopId, filters.shopId);

  const countQuery = hasSearch
    ? db
        .select({ value: sql<number>`count(*)::int` })
        .from(inventory)
        .leftJoin(frameDetails, eq(frameDetails.inventoryId, inventory.id))
        .leftJoin(sunglassDetails, eq(sunglassDetails.inventoryId, inventory.id))
        .where(whereCond)
    : db
        .select({ value: sql<number>`count(*)::int` })
        .from(inventory)
        .where(whereCond);

  const [countRes, items, kpiRows] = await Promise.all([
    countQuery,

    db
      .select({
        ...getTableColumns(inventory),
        colorCode: sql<string | null>`CASE WHEN UPPER(${inventory.category}) = 'SUNGLASSES' THEN COALESCE(NULLIF(TRIM(${sunglassDetails.frameColor}), ''), NULLIF(TRIM(${frameDetails.colorCode}), '')) ELSE COALESCE(NULLIF(TRIM(${frameDetails.colorCode}), ''), NULLIF(TRIM(${sunglassDetails.frameColor}), '')) END`,
        size: sql<string | null>`CASE WHEN UPPER(${inventory.category}) = 'SUNGLASSES' THEN COALESCE(NULLIF(TRIM(${sunglassDetails.size}), ''), NULLIF(TRIM(${frameDetails.size}), '')) ELSE COALESCE(NULLIF(TRIM(${frameDetails.size}), ''), NULLIF(TRIM(${sunglassDetails.size}), '')) END`,
        modelNumber: sql<string | null>`CASE WHEN UPPER(${inventory.category}) = 'SUNGLASSES' THEN COALESCE(NULLIF(TRIM(${sunglassDetails.modelNumber}), ''), NULLIF(TRIM(${inventory.model}), ''), NULLIF(TRIM(${frameDetails.modelNumber}), '')) ELSE COALESCE(NULLIF(TRIM(${frameDetails.modelNumber}), ''), NULLIF(TRIM(${inventory.model}), ''), NULLIF(TRIM(${sunglassDetails.modelNumber}), '')) END`,
        frameShape: sql<string | null>`CASE WHEN UPPER(${inventory.category}) = 'SUNGLASSES' THEN COALESCE(NULLIF(TRIM(${sunglassDetails.frameShape}), ''), NULLIF(TRIM(${frameDetails.frameShape}), '')) ELSE COALESCE(NULLIF(TRIM(${frameDetails.frameShape}), ''), NULLIF(TRIM(${sunglassDetails.frameShape}), '')) END`,
        material: sql<string | null>`CASE WHEN UPPER(${inventory.category}) = 'LENS' THEN COALESCE(NULLIF(TRIM(${lensDetails.material}), ''), NULLIF(TRIM(${frameDetails.material}), '')) ELSE COALESCE(NULLIF(TRIM(${frameDetails.material}), ''), NULLIF(TRIM(${lensDetails.material}), '')) END`,
        lensColor: sunglassDetails.lensColor,
        isPolarized: sql<boolean | null>`CASE WHEN UPPER(${inventory.category}) = 'LENS' THEN COALESCE(${lensDetails.isPolarized}, ${sunglassDetails.isPolarized}) ELSE COALESCE(${sunglassDetails.isPolarized}, ${lensDetails.isPolarized}) END`,
        lensDesign: lensDetails.design,
        refractiveIndex: lensDetails.refractiveIndex,
        stockPower: lensDetails.stockPower,
        lensSphere: lensDetails.sphere,
        lensCylinder: lensDetails.cylinder,
        lensAxis: lensDetails.axis,
        lensAddPower: lensDetails.addPower,
        isBlueControl: lensDetails.isBlueControl,
        isAntiReflective: lensDetails.isAntiReflective,
        isPhotochromic: lensDetails.isPhotochromic,
        clModality: contactLensDetails.modality,
        clColor: contactLensDetails.color,
        clSphere: contactLensDetails.sphere,
        clCylinder: contactLensDetails.cylinder,
        clAxis: contactLensDetails.axis,
        clAddPower: contactLensDetails.addPower,
        clBoxQuantity: contactLensDetails.boxQuantity,
        accessoryType: accessoryDetails.type,
        sizeVolume: accessoryDetails.sizeVolume,
        colorPattern: accessoryDetails.colorPattern,
      })
      .from(inventory)
      .leftJoin(frameDetails, eq(frameDetails.inventoryId, inventory.id))
      .leftJoin(sunglassDetails, eq(sunglassDetails.inventoryId, inventory.id))
      .leftJoin(lensDetails, eq(lensDetails.inventoryId, inventory.id))
      .leftJoin(contactLensDetails, eq(contactLensDetails.inventoryId, inventory.id))
      .leftJoin(accessoryDetails, eq(accessoryDetails.inventoryId, inventory.id))
      .where(whereCond)
      .orderBy(...orderByClauses)
      .limit(pageSize)
      .offset(offset),

    db
      .select({
        totalSkuCount: filters.showOnlyActiveSkuCounts
          ? sql<number>`count(*) filter (where ${inventory.isActive} = true and ${inventory.quantity} > 0)::int`
          : sql<number>`count(*) filter (where ${inventory.isActive} = true)::int`,
        lowStockCount: sql<number>`count(*) filter (where ${inventory.isActive} = true and ${inventory.quantity} > 0 and ${inventory.quantity} <= ${inventory.minQuantity})::int`,
        outOfStockCount: filters.showOnlyActiveSkuCounts
          ? sql<number>`0::int`
          : sql<number>`count(*) filter (where ${inventory.isActive} = true and ${inventory.quantity} = 0)::int`,
        backorderedCount: filters.showOnlyActiveSkuCounts
          ? sql<number>`0::int`
          : sql<number>`count(*) filter (where ${inventory.isActive} = true and ${inventory.quantity} < 0)::int`,
        inventoryCostValue: sql<string>`COALESCE(sum(CASE WHEN ${inventory.isActive} = true AND ${inventory.quantity} > 0 THEN COALESCE(${inventory.costPrice}, 0) * ${inventory.quantity} ELSE 0 END), 0)`,
        inventoryRetailValue: sql<string>`COALESCE(sum(CASE WHEN ${inventory.isActive} = true AND ${inventory.quantity} > 0 THEN COALESCE(${inventory.price}, 0) * ${inventory.quantity} ELSE 0 END), 0)`,
        historicalCount: sql<number>`count(*) filter (where ${inventory.isActive} = false)::int`,
      })
      .from(inventory)
      .where(kpiWhere),
  ]);

  const kRow = kpiRows[0];
  return {
    items,
    totalCount: Number(countRes[0]?.value || 0),
    page,
    pageSize,
    kpis: {
      totalSkuCount: Number(kRow?.totalSkuCount || 0),
      lowStockCount: Number(kRow?.lowStockCount || 0),
      outOfStockCount: Number(kRow?.outOfStockCount || 0),
      backorderedCount: Number(kRow?.backorderedCount || 0),
      inventoryCostValue: Number(kRow?.inventoryCostValue || 0),
      inventoryRetailValue: Number(kRow?.inventoryRetailValue || 0),
      historicalCount: Number(kRow?.historicalCount || 0),
    },
  };
}

export async function exportInventoryCSVData(
  filters: InventoryPaginatedFilters
): Promise<string> {
  const whereCond = buildInventoryWhereParts(filters);
  const items = await db
    .select({
      ...getTableColumns(inventory),
      modelNumber: sql<string | null>`CASE WHEN UPPER(${inventory.category}) = 'SUNGLASSES' THEN COALESCE(NULLIF(TRIM(${sunglassDetails.modelNumber}), ''), NULLIF(TRIM(${inventory.model}), ''), NULLIF(TRIM(${frameDetails.modelNumber}), '')) ELSE COALESCE(NULLIF(TRIM(${frameDetails.modelNumber}), ''), NULLIF(TRIM(${inventory.model}), ''), NULLIF(TRIM(${sunglassDetails.modelNumber}), '')) END`,
    })
    .from(inventory)
    .leftJoin(frameDetails, eq(frameDetails.inventoryId, inventory.id))
    .leftJoin(sunglassDetails, eq(sunglassDetails.inventoryId, inventory.id))
    .where(whereCond)
    .orderBy(desc(inventory.isActive), asc(inventory.sku), asc(inventory.name));

  const escapeCSV = (val: unknown) => {
    const raw = String(val ?? "");
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    if (safe.includes(",") || safe.includes('"') || safe.includes("\n") || safe.includes("\r")) {
      return `"${safe.replace(/"/g, '""')}"`;
    }
    return safe;
  };

  const headers = [
    "Product Code",
    "Product Name",
    "SKU",
    "Item Name",
    "Brand",
    "Model",
    "Category",
    "Status",
    "Current Stock",
    "Min Stock Level",
    "Cost Price",
    "Selling Price",
    "Vendor",
    "HSN Code",
    "CGST %",
    "SGST %",
    "Rack Location",
    "Purchase Invoice No.",
    "Purchase Date",
  ];

  const lines = [headers.map(escapeCSV).join(",")];
  for (const i of items) {
    lines.push(
      [
        i.productCode || "",
        i.productName || "",
        i.sku || "",
        i.name,
        i.brand || "",
        i.modelNumber || i.model || "",
        i.category,
        i.isActive ? "Active" : "Sold / Historical",
        i.quantity,
        i.minQuantity,
        Number(i.costPrice || 0).toFixed(2),
        Number(i.price || 0).toFixed(2),
        i.vendorName || "",
        i.hsnCode || "",
        i.cgstPercent || "0.00",
        i.sgstPercent || "0.00",
        i.rackLocation || "",
        i.purchaseInvoiceNo || "",
        i.inwardDate || "",
      ]
        .map(escapeCSV)
        .join(",")
    );
  }

  return "\uFEFF" + lines.join("\r\n");
}


/**
 * Get all inventory items for a shop.
 */
export async function getInventoryByShop(
  shopId: string,
  options?: { includeInactive?: boolean }
): Promise<InventoryItem[]> {
  const conditions = [eq(inventory.shopId, shopId)];
  if (!options?.includeInactive) {
    conditions.push(eq(inventory.isActive, true));
  }
  return db
    .select()
    .from(inventory)
    .where(and(...conditions))
    .orderBy(inventory.name);
}

/**
 * Get a single inventory item by ID.
 */
export async function getInventoryItemById(
  id: string,
  organizationId: string
): Promise<InventoryItem | null> {
  const [item] = await db
    .select()
    .from(inventory)
    .where(
      and(eq(inventory.id, id), eq(inventory.organizationId, organizationId))
    )
    .limit(1);

  return item ?? null;
}

/**
 * Create a new inventory item.
 */
export async function createInventoryItem(
  data: NewInventoryItem
): Promise<InventoryItem> {
  const [item] = await db.insert(inventory).values(data).returning();
  return item;
}

/**
 * Update an inventory item.
 */
export async function updateInventoryItem(
  id: string,
  organizationId: string,
  data: Partial<NewInventoryItem>
): Promise<InventoryItem> {
  const [item] = await db
    .update(inventory)
    .set({ ...data, updatedAt: new Date() })
    .where(
      and(eq(inventory.id, id), eq(inventory.organizationId, organizationId))
    )
    .returning();

  return item;
}

/**
 * Get low-stock items (quantity <= minQuantity).
 */
export async function getLowStockItems(
  shopId: string
): Promise<InventoryItem[]> {
  return db
    .select()
    .from(inventory)
    .where(
      and(
        eq(inventory.shopId, shopId),
        eq(inventory.isActive, true),
        lte(inventory.quantity, inventory.minQuantity)
      )
    );
}

/**
 * Check if a product code (or SKU) already exists within a shop or organization,
 * optionally scoped to a specific vendor.
 */
export async function checkProductCodeExists(
  scopeId: string,
  productCode: string,
  excludeItemId?: string,
  isShopScope = true,
  vendorName?: string
): Promise<boolean> {
  if (!scopeId || !productCode) return false;
  const cleanCode = productCode.trim();
  if (!cleanCode) return false;

  const conditions = [
    isShopScope ? eq(inventory.shopId, scopeId) : eq(inventory.organizationId, scopeId),
    or(
      ilike(inventory.productCode, cleanCode),
      ilike(inventory.sku, cleanCode)
    ),
  ];

  if (vendorName && vendorName.trim()) {
    conditions.push(ilike(inventory.vendorName, vendorName.trim()));
  }

  if (excludeItemId) {
    conditions.push(ne(inventory.id, excludeItemId));
  }

  const [existing] = await db
    .select({ id: inventory.id })
    .from(inventory)
    .where(and(...conditions))
    .limit(1);

  return Boolean(existing);
}

/**
 * Search inventory items for autocomplete based on code, name, brand, model or SKU,
 * optionally prioritizing / filtering by vendorName.
 */
export async function searchInventoryItems(
  shopId: string,
  query: string,
  vendorName?: string
): Promise<InventoryItem[]> {
  const baseCondition = and(
    eq(inventory.shopId, shopId),
    eq(inventory.isActive, true),
    or(
      ilike(inventory.productCode, `%${query}%`),
      ilike(inventory.productName, `%${query}%`),
      ilike(inventory.name, `%${query}%`),
      ilike(inventory.brand, `%${query}%`),
      ilike(inventory.model, `%${query}%`),
      ilike(inventory.sku, `%${query}%`)
    )
  );

  if (vendorName && vendorName.trim()) {
    const cleanVendor = vendorName.trim();
    // Prioritize exact/matching vendor items at the top
    return db
      .select()
      .from(inventory)
      .where(baseCondition)
      .orderBy(
        sql`CASE WHEN LOWER(${inventory.vendorName}) = LOWER(${cleanVendor}) THEN 0 ELSE 1 END`,
        inventory.name
      )
      .limit(15);
  }

  return db
    .select()
    .from(inventory)
    .where(baseCondition)
    .limit(15);
}

/**
 * Decrement inventory stock atomically, supporting an optional transaction context.
 */
export async function decrementInventoryStock(
  inventoryId: string,
  organizationId: string,
  qty: number,
  tx?: any,
  referenceType?: string | null,
  referenceNumber?: string | null,
  vendorParty?: string | null,
  performedBy?: string | null,
  createdAt?: Date
): Promise<InventoryItem> {
  const client = tx || db;
  const [item] = await client
    .update(inventory)
    .set({
      quantity: sql`${inventory.quantity} - ${qty}`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(inventory.id, inventoryId),
        eq(inventory.organizationId, organizationId)
      )
    )
    .returning();

  if (item) {
    const isBackordered = item.quantity < 0;
    await recordStockMovement(
      {
        inventoryId: item.id,
        shopId: item.shopId,
        organizationId: item.organizationId,
        movementType: "SOLD",
        quantityChange: -qty,
        balanceAfter: item.quantity,
        referenceType: referenceType || "SALE_INVOICE",
        referenceNumber: referenceNumber || null,
        vendorParty: vendorParty || null,
        costPriceAtTime: item.costPrice || "0.00",
        notes: isBackordered
          ? "Stock debited via sale invoice (Backordered / Negative Stock)."
          : "Stock debited via sale invoice.",
        performedBy: performedBy || null,
        createdAt: createdAt || undefined,
      },
      client
    );
  }

  return item;
}

/**
 * 3-Tier Cascade Resolution for Negative Inventory Permission:
 * 1. Item Level Override (inventory.allowNegativeStock: true | false)
 * 2. Category Level Setting (product_categories.allowNegativeStock: default true)
 * 3. Global Organization Customization (organizations.settings.customization.inventory.allow_negative_stock)
 */
export async function resolveNegativeStockPermission(
  inventoryId: string,
  organizationId: string
): Promise<boolean> {
  try {
    // Level 1: Check Item Override
    const [item] = await db
      .select({
        allowNegativeStock: inventory.allowNegativeStock,
        category: inventory.category,
      })
      .from(inventory)
      .where(and(eq(inventory.id, inventoryId), eq(inventory.organizationId, organizationId)))
      .limit(1);

    if (!item) return true;

    if (typeof item.allowNegativeStock === "boolean") {
      return item.allowNegativeStock;
    }

    // Level 2: Check Category Setting
    if (item.category) {
      const [cat] = await db
        .select({
          allowNegativeStock: productCategories.allowNegativeStock,
        })
        .from(productCategories)
        .where(
          and(
            eq(productCategories.organizationId, organizationId),
            or(
              eq(productCategories.name, item.category),
              eq(productCategories.code, item.category),
              sql`LOWER(${productCategories.name}) = LOWER(${item.category})`,
              sql`LOWER(${productCategories.code}) = LOWER(${item.category})`
            )
          )
        )
        .limit(1);

      if (cat && typeof cat.allowNegativeStock === "boolean") {
        return cat.allowNegativeStock;
      }
    }

    // Level 3: Check Global Organization Customization
    const [org] = await db
      .select({
        settings: organizations.settings,
      })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);

    const globalItems = (org?.settings as any)?.customization?.inventory?.items;
    if (Array.isArray(globalItems)) {
      const globalToggle = globalItems.find((i: any) => i.id === "allow_negative_stock");
      if (globalToggle && typeof globalToggle.enabled === "boolean") {
        return globalToggle.enabled;
      }
    }

    // Default industry fallback: allow
    return true;
  } catch (err) {
    console.error("Error resolving negative stock permission:", err);
    return true;
  }
}


/**
 * Get unified inventory item base details along with frame-specific details.
 */
export async function getFrameItemDetails(
  itemId: string,
  organizationId: string
): Promise<any | null> {
  const [item] = await db
    .select({
      id: inventory.id,
      name: inventory.name,
      productName: inventory.productName,
      productCode: inventory.productCode,
      category: inventory.category,
      brand: inventory.brand,
      model: inventory.model,
      sku: inventory.sku,
      price: inventory.price,
      costPrice: inventory.costPrice,
      quantity: inventory.quantity,
      minQuantity: inventory.minQuantity,
      allowNegativeStock: inventory.allowNegativeStock,
      isActive: inventory.isActive,
      imageUrl: inventory.imageUrl,
      hsnCode: inventory.hsnCode,
      cgstPercent: inventory.cgstPercent,
      sgstPercent: inventory.sgstPercent,
      igstPercent: inventory.igstPercent,
      vendorName: inventory.vendorName,
      rackLocation: inventory.rackLocation,
      requiresExpiryTracking: inventory.requiresExpiryTracking,
      batchNumber: inventory.batchNumber,
      expiryDate: inventory.expiryDate,
      purchaseInvoiceNo: inventory.purchaseInvoiceNo,
      inwardDate: inventory.inwardDate,
      createdAt: inventory.createdAt,
      updatedAt: inventory.updatedAt,
      modelNumber: frameDetails.modelNumber,
      colorCode: frameDetails.colorCode,
      size: frameDetails.size,
      material: frameDetails.material,
      frameShape: frameDetails.frameShape,
      targetDemographic: frameDetails.targetDemographic,
    })
    .from(inventory)
    .leftJoin(frameDetails, eq(inventory.id, frameDetails.inventoryId))
    .where(
      and(
        eq(inventory.id, itemId),
        eq(inventory.organizationId, organizationId)
      )
    )
    .limit(1);

  return item ?? null;
}

/**
 * Get unified inventory item base details along with lens-specific details.
 */
export async function getLensItemDetails(
  itemId: string,
  organizationId: string
): Promise<any | null> {
  const [item] = await db
    .select({
      id: inventory.id,
      name: inventory.name,
      productName: inventory.productName,
      productCode: inventory.productCode,
      category: inventory.category,
      brand: inventory.brand,
      model: inventory.model,
      sku: inventory.sku,
      price: inventory.price,
      costPrice: inventory.costPrice,
      quantity: inventory.quantity,
      minQuantity: inventory.minQuantity,
      allowNegativeStock: inventory.allowNegativeStock,
      isActive: inventory.isActive,
      imageUrl: inventory.imageUrl,
      hsnCode: inventory.hsnCode,
      cgstPercent: inventory.cgstPercent,
      sgstPercent: inventory.sgstPercent,
      igstPercent: inventory.igstPercent,
      vendorName: inventory.vendorName,
      rackLocation: inventory.rackLocation,
      requiresExpiryTracking: inventory.requiresExpiryTracking,
      batchNumber: inventory.batchNumber,
      expiryDate: inventory.expiryDate,
      purchaseInvoiceNo: inventory.purchaseInvoiceNo,
      inwardDate: inventory.inwardDate,
      createdAt: inventory.createdAt,
      updatedAt: inventory.updatedAt,
      design: lensDetails.design,
      refractiveIndex: lensDetails.refractiveIndex,
      material: lensDetails.material,
      blankDiameter: lensDetails.blankDiameter,
      stockPower: lensDetails.stockPower,
      isUncoated: lensDetails.isUncoated,
      isAntiReflective: lensDetails.isAntiReflective,
      isBlueControl: lensDetails.isBlueControl,
      isTinted: lensDetails.isTinted,
      isPolarized: lensDetails.isPolarized,
      isHardCoat: lensDetails.isHardCoat,
      isPhotochromic: lensDetails.isPhotochromic,
    })
    .from(inventory)
    .leftJoin(lensDetails, eq(inventory.id, lensDetails.inventoryId))
    .where(
      and(
        eq(inventory.id, itemId),
        eq(inventory.organizationId, organizationId)
      )
    )
    .limit(1);

  return item ?? null;
}

/**
 * Get unified inventory item base details along with contact lens-specific details.
 */
export async function getContactLensItemDetails(
  itemId: string,
  organizationId: string
): Promise<any | null> {
  const [item] = await db
    .select({
      id: inventory.id,
      name: inventory.name,
      productName: inventory.productName,
      productCode: inventory.productCode,
      category: inventory.category,
      brand: inventory.brand,
      model: inventory.model,
      sku: inventory.sku,
      price: inventory.price,
      costPrice: inventory.costPrice,
      quantity: inventory.quantity,
      minQuantity: inventory.minQuantity,
      allowNegativeStock: inventory.allowNegativeStock,
      isActive: inventory.isActive,
      imageUrl: inventory.imageUrl,
      hsnCode: inventory.hsnCode,
      cgstPercent: inventory.cgstPercent,
      sgstPercent: inventory.sgstPercent,
      igstPercent: inventory.igstPercent,
      vendorName: inventory.vendorName,
      rackLocation: inventory.rackLocation,
      requiresExpiryTracking: inventory.requiresExpiryTracking,
      batchNumber: inventory.batchNumber,
      expiryDate: inventory.expiryDate,
      purchaseInvoiceNo: inventory.purchaseInvoiceNo,
      inwardDate: inventory.inwardDate,
      createdAt: inventory.createdAt,
      updatedAt: inventory.updatedAt,
      modality: contactLensDetails.modality,
      boxQuantity: contactLensDetails.boxQuantity,
      baseCurve: contactLensDetails.baseCurve,
      diameter: contactLensDetails.diameter,
      color: contactLensDetails.color,
      sphere: contactLensDetails.sphere,
      cylinder: contactLensDetails.cylinder,
      axis: contactLensDetails.axis,
      addPower: contactLensDetails.addPower,
    })
    .from(inventory)
    .leftJoin(contactLensDetails, eq(inventory.id, contactLensDetails.inventoryId))
    .where(
      and(
        eq(inventory.id, itemId),
        eq(inventory.organizationId, organizationId)
      )
    )
    .limit(1);

  return item ?? null;
}

/**
 * Get unified inventory item base details along with accessory-specific details.
 */
export async function getAccessoryItemDetails(
  itemId: string,
  organizationId: string
): Promise<any | null> {
  const [item] = await db
    .select({
      id: inventory.id,
      name: inventory.name,
      productName: inventory.productName,
      productCode: inventory.productCode,
      category: inventory.category,
      brand: inventory.brand,
      model: inventory.model,
      sku: inventory.sku,
      price: inventory.price,
      costPrice: inventory.costPrice,
      quantity: inventory.quantity,
      minQuantity: inventory.minQuantity,
      allowNegativeStock: inventory.allowNegativeStock,
      isActive: inventory.isActive,
      imageUrl: inventory.imageUrl,
      hsnCode: inventory.hsnCode,
      cgstPercent: inventory.cgstPercent,
      sgstPercent: inventory.sgstPercent,
      igstPercent: inventory.igstPercent,
      vendorName: inventory.vendorName,
      rackLocation: inventory.rackLocation,
      requiresExpiryTracking: inventory.requiresExpiryTracking,
      batchNumber: inventory.batchNumber,
      expiryDate: inventory.expiryDate,
      purchaseInvoiceNo: inventory.purchaseInvoiceNo,
      inwardDate: inventory.inwardDate,
      createdAt: inventory.createdAt,
      updatedAt: inventory.updatedAt,
      type: accessoryDetails.type,
      sizeVolume: accessoryDetails.sizeVolume,
      colorPattern: accessoryDetails.colorPattern,
    })
    .from(inventory)
    .leftJoin(accessoryDetails, eq(inventory.id, accessoryDetails.inventoryId))
    .where(
      and(
        eq(inventory.id, itemId),
        eq(inventory.organizationId, organizationId)
      )
    )
    .limit(1);

  return item ?? null;
}

/**
 * Get unified inventory item base details along with sunglasses-specific details.
 */
export async function getSunglassItemDetails(
  itemId: string,
  organizationId: string
): Promise<any | null> {
  const [item] = await db
    .select({
      id: inventory.id,
      name: inventory.name,
      productName: inventory.productName,
      productCode: inventory.productCode,
      category: inventory.category,
      brand: inventory.brand,
      model: inventory.model,
      sku: inventory.sku,
      price: inventory.price,
      costPrice: inventory.costPrice,
      quantity: inventory.quantity,
      minQuantity: inventory.minQuantity,
      allowNegativeStock: inventory.allowNegativeStock,
      isActive: inventory.isActive,
      imageUrl: inventory.imageUrl,
      hsnCode: inventory.hsnCode,
      cgstPercent: inventory.cgstPercent,
      sgstPercent: inventory.sgstPercent,
      igstPercent: inventory.igstPercent,
      vendorName: inventory.vendorName,
      rackLocation: inventory.rackLocation,
      requiresExpiryTracking: inventory.requiresExpiryTracking,
      batchNumber: inventory.batchNumber,
      expiryDate: inventory.expiryDate,
      purchaseInvoiceNo: inventory.purchaseInvoiceNo,
      inwardDate: inventory.inwardDate,
      createdAt: inventory.createdAt,
      updatedAt: inventory.updatedAt,
      modelNumber: sunglassDetails.modelNumber,
      frameShape: sunglassDetails.frameShape,
      frameColor: sunglassDetails.frameColor,
      lensColor: sunglassDetails.lensColor,
      size: sunglassDetails.size,
      gender: sunglassDetails.gender,
      isPolarized: sunglassDetails.isPolarized,
      uvProtection: sunglassDetails.uvProtection,
    })
    .from(inventory)
    .leftJoin(sunglassDetails, eq(inventory.id, sunglassDetails.inventoryId))
    .where(
      and(
        eq(inventory.id, itemId),
        eq(inventory.organizationId, organizationId)
      )
    )
    .limit(1);

  return item ?? null;
}

/**
 * Get all stock movements for a specific inventory item, ordered by date.
 */
export async function getStockMovements(
  inventoryId: string,
  organizationId: string
): Promise<any[]> {
  const [movementsRows, saleRows, purchaseRows] = await Promise.all([
    db
      .select({
        id: stockMovements.id,
        inventoryId: stockMovements.inventoryId,
        shopId: stockMovements.shopId,
        organizationId: stockMovements.organizationId,
        movementType: stockMovements.movementType,
        quantityChange: stockMovements.quantityChange,
        balanceAfter: stockMovements.balanceAfter,
        referenceType: stockMovements.referenceType,
        referenceNumber: stockMovements.referenceNumber,
        vendorParty: stockMovements.vendorParty,
        costPriceAtTime: stockMovements.costPriceAtTime,
        notes: stockMovements.notes,
        performedBy: stockMovements.performedBy,
        performedByName: profiles.fullName,
        createdAt: stockMovements.createdAt,
      })
      .from(stockMovements)
      .leftJoin(profiles, eq(stockMovements.performedBy, profiles.id))
      .where(
        and(
          eq(stockMovements.inventoryId, inventoryId),
          eq(stockMovements.organizationId, organizationId)
        )
      )
      .orderBy(desc(stockMovements.createdAt)),

    db
      .select({
        id: invoiceItems.id,
        shopId: invoices.shopId,
        organizationId: invoices.organizationId,
        quantity: invoiceItems.quantity,
        unitPrice: invoiceItems.unitPrice,
        invoiceNumber: invoices.invoiceNumber,
        customerName: customers.fullName,
        createdAt: invoices.createdAt,
      })
      .from(invoiceItems)
      .innerJoin(invoices, eq(invoiceItems.invoiceId, invoices.id))
      .leftJoin(customers, eq(invoices.customerId, customers.id))
      .where(
        and(
          eq(invoiceItems.inventoryId, inventoryId),
          eq(invoiceItems.organizationId, organizationId)
        )
      )
      .orderBy(desc(invoices.createdAt)),

    db
      .select({
        id: purchaseOrderItems.id,
        shopId: purchaseOrders.shopId,
        organizationId: purchaseOrders.organizationId,
        quantity: purchaseOrderItems.quantity,
        unitPrice: purchaseOrderItems.unitPrice,
        purchaseNumber: purchaseOrders.purchaseNumber,
        vendorName: vendors.name,
        purchaseDate: purchaseOrders.purchaseDate,
        createdAt: purchaseOrders.createdAt,
      })
      .from(purchaseOrderItems)
      .innerJoin(purchaseOrders, eq(purchaseOrderItems.purchaseOrderId, purchaseOrders.id))
      .leftJoin(vendors, eq(purchaseOrders.vendorId, vendors.id))
      .where(
        and(
          eq(purchaseOrderItems.inventoryId, inventoryId),
          eq(purchaseOrderItems.organizationId, organizationId)
        )
      )
      .orderBy(desc(purchaseOrders.purchaseDate)),
  ]);

  const existingRefs = new Set(
    movementsRows
      .map((m) => (m.referenceNumber || "").trim().toUpperCase())
      .filter(Boolean)
  );

  const merged = [...movementsRows];

  for (const s of saleRows) {
    const refKey = (s.invoiceNumber || "").trim().toUpperCase();
    if (refKey && existingRefs.has(refKey)) continue;
    merged.push({
      id: `invoice-${s.id}`,
      inventoryId,
      shopId: s.shopId,
      organizationId: s.organizationId,
      movementType: "SOLD",
      quantityChange: -(Number(s.quantity) || 1),
      balanceAfter: 0,
      referenceType: "INVOICE",
      referenceNumber: s.invoiceNumber,
      vendorParty: s.customerName || "Customer",
      costPriceAtTime: s.unitPrice || "0.00",
      notes: `Sold via Invoice #${s.invoiceNumber}`,
      performedBy: null,
      performedByName: "POS",
      createdAt: s.createdAt,
    });
  }

  for (const p of purchaseRows) {
    const refKey = (p.purchaseNumber || "").trim().toUpperCase();
    if (refKey && existingRefs.has(refKey)) continue;
    merged.push({
      id: `purchase-${p.id}`,
      inventoryId,
      shopId: p.shopId,
      organizationId: p.organizationId,
      movementType: "STOCK_IN",
      quantityChange: Number(p.quantity) || 1,
      balanceAfter: Number(p.quantity) || 1,
      referenceType: "PURCHASE_ORDER",
      referenceNumber: p.purchaseNumber,
      vendorParty: p.vendorName || "Vendor",
      costPriceAtTime: p.unitPrice || "0.00",
      notes: `Added via Purchase Bill #${p.purchaseNumber}`,
      performedBy: null,
      performedByName: "Purchase",
      createdAt: p.purchaseDate ? new Date(p.purchaseDate) : p.createdAt,
    });
  }

  return merged.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

/**
 * Record a new stock movement. Can run within an optional transaction.
 */
export async function recordStockMovement(
  data: {
    inventoryId: string;
    shopId: string;
    organizationId: string;
    movementType:
      | "STOCK_IN"
      | "SOLD"
      | "ADJUSTMENT"
      | "RETURN"
      | "INITIAL"
      | "TRANSFER_OUT"
      | "TRANSFER_IN";
    quantityChange: number;
    balanceAfter: number;
    referenceType?: string | null;
    referenceNumber?: string | null;
    vendorParty?: string | null;
    costPriceAtTime: string;
    notes?: string | null;
    performedBy?: string | null;
    createdAt?: Date;
  },
  tx?: any
): Promise<void> {
  const client = tx || db;
  await client.insert(stockMovements).values(data);
}

export interface CustomProductIngestInput {
  shopId: string;
  organizationId: string;
  description: string;
  category?: string | null;
  quantity: number;
  unitPrice: number;
  cgstPercent?: number;
  sgstPercent?: number;
  igstPercent?: number;
  barcode?: string | null;
  productCode?: string | null;
  sku?: string | null;
  invoiceNumber: string;
  customerName?: string | null;
  userId?: string | null;
  createdAt?: Date;
}

/**
 * Ingest an on-demand custom invoice item into the inventory catalog.
 * If an active item with the same name & category exists in the shop, reuses it and decrements stock.
 * Otherwise creates a new inventory product with initial stock = -quantity, allowNegativeStock = true,
 * and logs an authentic audit trail in stock_movements.
 */
export async function ingestCustomProductToInventory(
  input: CustomProductIngestInput,
  tx?: any
): Promise<string> {
  const client = tx || db;
  const cleanDescription = (input.description || "Custom Item").trim();
  const cleanCategory = (input.category || "General").trim();
  const qty = Math.max(1, Math.floor(input.quantity || 1));
  const unitPriceStr = Number(input.unitPrice || 0).toFixed(2);
  const cgstStr = Number(input.cgstPercent || 0).toFixed(2);
  const sgstStr = Number(input.sgstPercent || 0).toFixed(2);
  const igstStr = Number(input.igstPercent || 0).toFixed(2);
  const eventDate = input.createdAt || new Date();
  const validUserId =
    input.userId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.userId)
      ? input.userId
      : null;

  // 1. Deduplication check: Check by explicit code/SKU or case-insensitive name & category
  let existingItem: { id: string; quantity: number; costPrice: string | null } | null = null;

  if (input.productCode && input.productCode.trim()) {
    const [foundByCode] = await client
      .select({
        id: inventory.id,
        quantity: inventory.quantity,
        costPrice: inventory.costPrice,
      })
      .from(inventory)
      .where(
        and(
          eq(inventory.shopId, input.shopId),
          eq(inventory.organizationId, input.organizationId),
          eq(inventory.isActive, true),
          or(
            ilike(inventory.productCode, input.productCode.trim()),
            ilike(inventory.sku, input.productCode.trim())
          )
        )
      )
      .limit(1);
    if (foundByCode) existingItem = foundByCode;
  }

  if (!existingItem) {
    const [foundByName] = await client
      .select({
        id: inventory.id,
        quantity: inventory.quantity,
        costPrice: inventory.costPrice,
      })
      .from(inventory)
      .where(
        and(
          eq(inventory.shopId, input.shopId),
          eq(inventory.organizationId, input.organizationId),
          eq(inventory.isActive, true),
          ilike(inventory.name, cleanDescription),
          ilike(inventory.category, cleanCategory)
        )
      )
      .limit(1);
    if (foundByName) existingItem = foundByName;
  }

  // 2. If item already exists in shop catalog, decrement its stock and record movement
  if (existingItem) {
    const [updatedItem] = await client
      .update(inventory)
      .set({
        quantity: sql`${inventory.quantity} - ${qty}`,
        allowNegativeStock: true,
        updatedAt: eventDate,
      })
      .where(eq(inventory.id, existingItem.id))
      .returning({ id: inventory.id, quantity: inventory.quantity, costPrice: inventory.costPrice });

    const newBalance = updatedItem ? updatedItem.quantity : existingItem.quantity - qty;

    await recordStockMovement(
      {
        inventoryId: existingItem.id,
        shopId: input.shopId,
        organizationId: input.organizationId,
        movementType: "SOLD",
        quantityChange: -qty,
        balanceAfter: newBalance,
        referenceType: "SALE_INVOICE",
        referenceNumber: input.invoiceNumber,
        vendorParty: input.customerName || null,
        costPriceAtTime: existingItem.costPrice || "0.00",
        notes: `On-demand custom product billed on invoice #${input.invoiceNumber} (Stock updated to ${newBalance}).`,
        performedBy: validUserId,
        createdAt: eventDate,
      },
      client
    );

    return existingItem.id;
  }

  // 3. Otherwise generate collision-free unique product code
  let codeCandidate = (input.productCode || input.sku || input.barcode || "").trim();
  if (codeCandidate) {
    const [collision] = await client
      .select({ id: inventory.id })
      .from(inventory)
      .where(and(eq(inventory.shopId, input.shopId), eq(inventory.productCode, codeCandidate)))
      .limit(1);
    if (collision) {
      codeCandidate = "";
    }
  }

  if (!codeCandidate) {
    const tsCode = Date.now().toString(36).toUpperCase();
    const randPart = Math.floor(100 + Math.random() * 899);
    codeCandidate = `CUST-${tsCode}-${randPart}`;
  }

  // 4. Create new inventory item with negative stock = -qty and allowNegativeStock = true
  const initialStock = -qty;
  const [newItem] = await client
    .insert(inventory)
    .values({
      shopId: input.shopId,
      organizationId: input.organizationId,
      name: cleanDescription,
      productName: cleanDescription,
      productCode: codeCandidate,
      category: cleanCategory,
      sku: input.sku?.trim() || codeCandidate,
      price: unitPriceStr,
      costPrice: "0.00",
      quantity: initialStock,
      minQuantity: 0,
      isActive: true,
      allowNegativeStock: true,
      cgstPercent: cgstStr,
      sgstPercent: sgstStr,
      igstPercent: igstStr,
      createdAt: eventDate,
      updatedAt: eventDate,
    })
    .returning({ id: inventory.id });

  // 5. Record movement in stock_movements
  await recordStockMovement(
    {
      inventoryId: newItem.id,
      shopId: input.shopId,
      organizationId: input.organizationId,
      movementType: "SOLD",
      quantityChange: -qty,
      balanceAfter: initialStock,
      referenceType: "SALE_INVOICE",
      referenceNumber: input.invoiceNumber,
      vendorParty: input.customerName || null,
      costPriceAtTime: "0.00",
      notes: `On-demand custom product auto-created and billed on invoice #${input.invoiceNumber} (Stock initialized as ${initialStock}).`,
      performedBy: validUserId,
      createdAt: eventDate,
    },
    client
  );

  return newItem.id;
}

/**
 * Clones optical category companion specs (`frame_details`, `sunglass_details`, `lens_details`,
 * `contact_lens_details`, `accessory_details`) from an existing source inventory item or structured
 * spec payload onto a newly materialized serialized stock unit.
 */
export async function cloneInventoryCompanionDetails(params: {
  tx: any;
  sourceInventoryId?: string | null;
  targetInventoryId: string;
  category?: string | null;
  contactLensSpecs?: any;
  frameSpecs?: any;
  lensSpecs?: any;
  accessorySpecs?: any;
}): Promise<void> {
  const { tx, sourceInventoryId, targetInventoryId } = params;
  const catUpper = (params.category || "").trim().toUpperCase();

  if (sourceInventoryId) {
    if (!catUpper || catUpper === "FRAME") {
      const [src] = await tx
        .select()
        .from(frameDetails)
        .where(eq(frameDetails.inventoryId, sourceInventoryId))
        .limit(1);
      if (src) {
        await tx.insert(frameDetails).values({
          inventoryId: targetInventoryId,
          modelNumber: src.modelNumber ?? null,
          colorCode: src.colorCode ?? null,
          size: src.size ?? null,
          material: src.material ?? null,
          frameShape: src.frameShape ?? null,
          targetDemographic: src.targetDemographic ?? null,
        });
        return;
      }
    }
    if (!catUpper || catUpper === "SUNGLASSES") {
      const [src] = await tx
        .select()
        .from(sunglassDetails)
        .where(eq(sunglassDetails.inventoryId, sourceInventoryId))
        .limit(1);
      if (src) {
        await tx.insert(sunglassDetails).values({
          inventoryId: targetInventoryId,
          modelNumber: src.modelNumber ?? null,
          frameShape: src.frameShape ?? null,
          frameColor: src.frameColor ?? null,
          lensColor: src.lensColor ?? null,
          size: src.size ?? null,
          gender: src.gender ?? null,
          isPolarized: Boolean(src.isPolarized),
          uvProtection: src.uvProtection ?? null,
        });
        return;
      }
    }
    if (!catUpper || catUpper === "LENS") {
      const [src] = await tx
        .select()
        .from(lensDetails)
        .where(eq(lensDetails.inventoryId, sourceInventoryId))
        .limit(1);
      if (src) {
        await tx.insert(lensDetails).values({
          inventoryId: targetInventoryId,
          design: src.design ?? null,
          refractiveIndex: src.refractiveIndex ?? null,
          material: src.material ?? null,
          blankDiameter: src.blankDiameter ?? null,
          stockPower: src.stockPower ?? null,
          sphere: src.sphere ?? null,
          cylinder: src.cylinder ?? null,
          axis: src.axis ?? null,
          addPower: src.addPower ?? null,
          isUncoated: Boolean(src.isUncoated),
          isAntiReflective: Boolean(src.isAntiReflective),
          isBlueControl: Boolean(src.isBlueControl),
          isTinted: Boolean(src.isTinted),
          isPolarized: Boolean(src.isPolarized),
          isHardCoat: Boolean(src.isHardCoat),
          isPhotochromic: Boolean(src.isPhotochromic),
        });
        return;
      }
    }
    if (!catUpper || catUpper === "CONTACT_LENS") {
      const [src] = await tx
        .select()
        .from(contactLensDetails)
        .where(eq(contactLensDetails.inventoryId, sourceInventoryId))
        .limit(1);
      if (src) {
        await tx.insert(contactLensDetails).values({
          inventoryId: targetInventoryId,
          modality: src.modality ?? null,
          boxQuantity: src.boxQuantity ?? null,
          baseCurve: src.baseCurve ?? null,
          diameter: src.diameter ?? null,
          color: src.color ?? null,
          sphere: src.sphere ?? null,
          cylinder: src.cylinder ?? null,
          axis: src.axis ?? null,
          addPower: src.addPower ?? null,
        });
        return;
      }
    }
    if (!catUpper || catUpper === "ACCESSORY" || catUpper === "SOLUTION") {
      const [src] = await tx
        .select()
        .from(accessoryDetails)
        .where(eq(accessoryDetails.inventoryId, sourceInventoryId))
        .limit(1);
      if (src) {
        await tx.insert(accessoryDetails).values({
          inventoryId: targetInventoryId,
          type: src.type ?? null,
          sizeVolume: src.sizeVolume ?? null,
          colorPattern: src.colorPattern ?? null,
        });
        return;
      }
    }
  }

  // Fallback: insert structured specs passed from forms/CSV/purchase payload
  if (catUpper === "FRAME" && params.frameSpecs) {
    await tx.insert(frameDetails).values({
      inventoryId: targetInventoryId,
      modelNumber: params.frameSpecs.modelNumber ?? null,
      colorCode: params.frameSpecs.colorCode ?? null,
      size: params.frameSpecs.size ?? null,
      material: params.frameSpecs.material ?? null,
      frameShape: params.frameSpecs.frameShape ?? null,
      targetDemographic: params.frameSpecs.targetDemographic ?? null,
    });
  } else if (catUpper === "LENS" && params.lensSpecs) {
    await tx.insert(lensDetails).values({
      inventoryId: targetInventoryId,
      design: params.lensSpecs.design ?? null,
      refractiveIndex: params.lensSpecs.refractiveIndex ?? null,
      material: params.lensSpecs.material ?? null,
      blankDiameter: params.lensSpecs.blankDiameter ?? null,
      stockPower: params.lensSpecs.stockPower ?? null,
      sphere: params.lensSpecs.sphere ?? null,
      cylinder: params.lensSpecs.cylinder ?? null,
      axis: params.lensSpecs.axis ?? null,
      addPower: params.lensSpecs.addPower ?? null,
      isUncoated: Boolean(params.lensSpecs.isUncoated),
      isAntiReflective: Boolean(params.lensSpecs.isAntiReflective),
      isBlueControl: Boolean(params.lensSpecs.isBlueControl),
      isTinted: Boolean(params.lensSpecs.isTinted),
      isPolarized: Boolean(params.lensSpecs.isPolarized),
      isHardCoat: Boolean(params.lensSpecs.isHardCoat),
      isPhotochromic: Boolean(params.lensSpecs.isPhotochromic),
    });
  } else if (catUpper === "CONTACT_LENS" && params.contactLensSpecs) {
    await tx.insert(contactLensDetails).values({
      inventoryId: targetInventoryId,
      modality: params.contactLensSpecs.modality ?? null,
      boxQuantity: params.contactLensSpecs.boxQuantity ?? null,
      baseCurve: params.contactLensSpecs.baseCurve ?? null,
      diameter: params.contactLensSpecs.diameter ?? null,
      color: params.contactLensSpecs.color ?? null,
      sphere: params.contactLensSpecs.sphere ?? null,
      cylinder: params.contactLensSpecs.cylinder ?? null,
      axis: params.contactLensSpecs.axis ?? null,
      addPower: params.contactLensSpecs.addPower ?? null,
    });
  } else if ((catUpper === "ACCESSORY" || catUpper === "SOLUTION") && params.accessorySpecs) {
    await tx.insert(accessoryDetails).values({
      inventoryId: targetInventoryId,
      type: params.accessorySpecs.type ?? null,
      sizeVolume: params.accessorySpecs.sizeVolume ?? null,
      colorPattern: params.accessorySpecs.colorPattern ?? null,
    });
  }
}

