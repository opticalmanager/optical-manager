import { db } from "@/lib/drizzle";
import {
  inventory,
  shops,
  stockMovements,
  stockTransfers,
  stockTransferItems,
  purchaseOrders,
  purchaseOrderItems,
  frameDetails,
  sunglassDetails,
  lensDetails,
  contactLensDetails,
  accessoryDetails,
  type StockTransferSpecSnapshot,
} from "@/db/schema";
import { eq, and, desc, asc, ne, or, ilike, inArray, sql } from "drizzle-orm";
import {
  consolidateTransferItems,
  validateTransferStockAvailability,
  formatOpticalSpecSummary,
  type TransferableInventoryItem,
  type StockTransferStatus,
} from "@/lib/stock-transfer-utils";
import { getInternalShopDisplayName } from "@/utils/shop-settings";

export interface TransferShopSummary {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  gstin: string | null;
}

export interface TransferPurchaseBillOption {
  id: string;
  purchaseNumber: string;
  purchaseDate: string;
  vendorName: string | null;
  totalQuantity: number;
}

export interface StockTransferSummaryRecord {
  id: string;
  transferNumber: string;
  transferDate: string;
  fromShopId: string;
  fromShopName: string;
  toShopId: string;
  toShopName: string;
  sourcePurchaseNumber: string | null;
  status: StockTransferStatus;
  totalItems: number;
  totalQuantity: number;
  totalValue: string;
  dispatchNotes: string | null;
  rejectionReason: string | null;
  dispatchedByName: string | null;
  dispatchedAt: string;
  approvedByName: string | null;
  approvedAt: string | null;
}

export interface StockTransferDetailRecord extends StockTransferSummaryRecord {
  fromShopAddress: string | null;
  fromShopPhone: string | null;
  fromShopGstin: string | null;
  toShopAddress: string | null;
  toShopPhone: string | null;
  toShopGstin: string | null;
  items: Array<{
    id: string;
    sourceInventoryId: string | null;
    destinationInventoryId: string | null;
    productName: string;
    productCode: string | null;
    sku: string | null;
    category: string;
    brand: string | null;
    model: string | null;
    hsnCode: string | null;
    quantity: number;
    costPrice: string;
    sellingPrice: string;
    lineTotal: string;
    batchNumber: string | null;
    expiryDate: string | null;
    specSummary: string;
    specSnapshot: StockTransferSpecSnapshot | null;
  }>;
}

/**
 * Generates the next sequential Transfer Challan number (TRF-YYYY-XXXX) for an organization.
 */
export async function getNextTransferChallanNumber(
  organizationId: string
): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `TRF-${year}-`;

  const existing = await db
    .select({ transferNumber: stockTransfers.transferNumber })
    .from(stockTransfers)
    .where(
      and(
        eq(stockTransfers.organizationId, organizationId),
        ilike(stockTransfers.transferNumber, `${prefix}%`)
      )
    )
    .orderBy(desc(stockTransfers.createdAt))
    .limit(20);

  let maxSeq = 0;
  for (const row of existing) {
    const parts = (row.transferNumber || "").split("-");
    const last = parts[parts.length - 1];
    const num = parseInt(last, 10);
    if (!isNaN(num) && num > maxSeq) {
      maxSeq = num;
    }
  }

  return `${prefix}${String(maxSeq + 1).padStart(4, "0")}`;
}

/**
 * Fast live count of PENDING incoming transfers awaiting approval at `shopId`.
 */
export async function getPendingIncomingTransferCount(
  shopId: string,
  organizationId: string
): Promise<number> {
  if (!shopId || !organizationId) return 0;
  try {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(stockTransfers)
      .where(
        and(
          eq(stockTransfers.organizationId, organizationId),
          eq(stockTransfers.toShopId, shopId),
          eq(stockTransfers.status, "PENDING")
        )
      );
    return row?.count ?? 0;
  } catch (err) {
    console.warn("[stock-transfer] Failed to count pending incoming transfers:", err);
    return 0;
  }
}

/**
 * Bulk fetches 1:1 optical companion detail tables for a list of inventory IDs in zero extra N+1 loops.
 */
async function fetchSpecSnapshotsByInventoryIds(
  inventoryIds: string[],
  txOrDb: any = db
): Promise<Map<string, StockTransferSpecSnapshot>> {
  const map = new Map<string, StockTransferSpecSnapshot>();
  if (inventoryIds.length === 0) return map;

  const [frames, sunglasses, lenses, contactLenses, accessories] =
    await Promise.all([
      txOrDb
        .select()
        .from(frameDetails)
        .where(inArray(frameDetails.inventoryId, inventoryIds)),
      txOrDb
        .select()
        .from(sunglassDetails)
        .where(inArray(sunglassDetails.inventoryId, inventoryIds)),
      txOrDb
        .select()
        .from(lensDetails)
        .where(inArray(lensDetails.inventoryId, inventoryIds)),
      txOrDb
        .select()
        .from(contactLensDetails)
        .where(inArray(contactLensDetails.inventoryId, inventoryIds)),
      txOrDb
        .select()
        .from(accessoryDetails)
        .where(inArray(accessoryDetails.inventoryId, inventoryIds)),
    ]);

  const ensure = (id: string): StockTransferSpecSnapshot => {
    let cur = map.get(id);
    if (!cur) {
      cur = {};
      map.set(id, cur);
    }
    return cur;
  };

  for (const r of frames) {
    ensure(r.inventoryId).frameDetails = {
      modelNumber: r.modelNumber,
      colorCode: r.colorCode,
      size: r.size,
      material: r.material,
      frameShape: r.frameShape,
      targetDemographic: r.targetDemographic,
    };
  }
  for (const r of sunglasses) {
    ensure(r.inventoryId).sunglassDetails = {
      modelNumber: r.modelNumber,
      frameShape: r.frameShape,
      frameColor: r.frameColor,
      lensColor: r.lensColor,
      size: r.size,
      gender: r.gender,
      isPolarized: r.isPolarized,
      uvProtection: r.uvProtection,
    };
  }
  for (const r of lenses) {
    ensure(r.inventoryId).lensDetails = {
      design: r.design,
      refractiveIndex: r.refractiveIndex,
      material: r.material,
      blankDiameter: r.blankDiameter,
      stockPower: r.stockPower,
      sphere: r.sphere,
      cylinder: r.cylinder,
      axis: r.axis,
      addPower: r.addPower,
      isUncoated: r.isUncoated,
      isAntiReflective: r.isAntiReflective,
      isBlueControl: r.isBlueControl,
      isTinted: r.isTinted,
      isPolarized: r.isPolarized,
      isHardCoat: r.isHardCoat,
      isPhotochromic: r.isPhotochromic,
    };
  }
  for (const r of contactLenses) {
    ensure(r.inventoryId).contactLensDetails = {
      modality: r.modality,
      boxQuantity: r.boxQuantity,
      baseCurve: r.baseCurve,
      diameter: r.diameter,
      color: r.color,
      sphere: r.sphere,
      cylinder: r.cylinder,
      axis: r.axis,
      addPower: r.addPower,
    };
  }
  for (const r of accessories) {
    ensure(r.inventoryId).accessoryDetails = {
      type: r.type,
      sizeVolume: r.sizeVolume,
      colorPattern: r.colorPattern,
    };
  }

  return map;
}

/**
 * Maps raw inventory rows + companion spec snapshots into clean frontend TransferableInventoryItem objects.
 */
async function enrichInventoryForTransfer(
  rows: Array<typeof inventory.$inferSelect>
): Promise<TransferableInventoryItem[]> {
  if (rows.length === 0) return [];
  const snapMap = await fetchSpecSnapshotsByInventoryIds(rows.map((r) => r.id));

  return rows.map((row) => {
    const snap = snapMap.get(row.id) || null;
    return {
      id: row.id,
      name: row.name,
      productName: row.productName,
      productCode: row.productCode,
      sku: row.sku,
      category: row.category,
      brand: row.brand,
      model: row.model,
      quantity: row.quantity,
      costPrice: row.costPrice,
      price: row.price,
      hsnCode: row.hsnCode,
      cgstPercent: row.cgstPercent,
      sgstPercent: row.sgstPercent,
      igstPercent: row.igstPercent,
      batchNumber: row.batchNumber,
      expiryDate: row.expiryDate,
      requiresExpiryTracking: row.requiresExpiryTracking,
      specSummary: formatOpticalSpecSummary(row.category, {
        brand: row.brand,
        model: row.model,
        specSnapshot: snap,
        batchNumber: row.batchNumber,
        expiryDate: row.expiryDate,
      }),
      specSnapshot: snap,
    };
  });
}

/**
 * Searches active inventory items in `shopId` for Stock Transfer autocomplete & barcode scan.
 */
export async function searchTransferableInventory(
  shopId: string,
  query: string
): Promise<TransferableInventoryItem[]> {
  const q = (query || "").trim();
  if (!q) return [];

  const rows = await db
    .select()
    .from(inventory)
    .where(
      and(
        eq(inventory.shopId, shopId),
        eq(inventory.isActive, true),
        or(
          ilike(inventory.sku, `%${q}%`),
          ilike(inventory.productCode, `%${q}%`),
          ilike(inventory.name, `%${q}%`),
          ilike(inventory.productName, `%${q}%`),
          ilike(inventory.brand, `%${q}%`),
          ilike(inventory.model, `%${q}%`)
        )
      )
    )
    .orderBy(
      sql`CASE WHEN LOWER(${inventory.sku}) = LOWER(${q}) OR LOWER(${inventory.productCode}) = LOWER(${q}) THEN 0 WHEN ${inventory.quantity} > 0 THEN 1 ELSE 2 END`,
      asc(inventory.name)
    )
    .limit(20);

  return enrichInventoryForTransfer(rows);
}

/**
 * Loads all currently in-stock items linked to a completed Purchase Order for 1-click store transfer.
 */
export async function getPurchaseBillItemsForTransfer(
  purchaseOrderId: string,
  shopId: string,
  organizationId: string
): Promise<{
  purchaseNumber: string;
  items: Array<TransferableInventoryItem & { suggestedQty: number }>;
}> {
  const [po] = await db
    .select()
    .from(purchaseOrders)
    .where(
      and(
        eq(purchaseOrders.id, purchaseOrderId),
        eq(purchaseOrders.shopId, shopId),
        eq(purchaseOrders.organizationId, organizationId)
      )
    )
    .limit(1);

  if (!po) {
    throw new Error("Source purchase bill not found in active store.");
  }

  const poItems = await db
    .select()
    .from(purchaseOrderItems)
    .where(eq(purchaseOrderItems.purchaseOrderId, po.id))
    .orderBy(asc(purchaseOrderItems.serialNumber));

  const invIds = poItems
    .map((p) => p.inventoryId)
    .filter((id): id is string => Boolean(id));

  let invRows: Array<typeof inventory.$inferSelect> = [];
  if (invIds.length > 0) {
    invRows = await db
      .select()
      .from(inventory)
      .where(
        and(
          eq(inventory.shopId, shopId),
          eq(inventory.isActive, true),
          inArray(inventory.id, invIds)
        )
      );
  }

  const invById = new Map(invRows.map((r) => [r.id, r]));
  const enriched = await enrichInventoryForTransfer(invRows);
  const enrichedMap = new Map(enriched.map((e) => [e.id, e]));

  const loaded: Array<TransferableInventoryItem & { suggestedQty: number }> = [];
  const seen = new Set<string>();

  for (const poItem of poItems) {
    if (!poItem.inventoryId || seen.has(poItem.inventoryId)) continue;
    const rawInv = invById.get(poItem.inventoryId);
    const enrichedInv = enrichedMap.get(poItem.inventoryId);
    if (!rawInv || !enrichedInv || rawInv.quantity <= 0) continue;

    seen.add(poItem.inventoryId);
    loaded.push({
      ...enrichedInv,
      suggestedQty: Math.min(rawInv.quantity, Math.max(1, poItem.quantity || 1)),
    });
  }

  return { purchaseNumber: po.purchaseNumber, items: loaded };
}

/**
 * Fetches full Stock Transfer workspace payload: stores, challan #, purchase bills, incoming & outgoing lists.
 */
export async function getStockTransferWorkspaceData(
  shopId: string,
  organizationId: string
): Promise<{
  activeShop: TransferShopSummary | null;
  destinationShops: TransferShopSummary[];
  nextChallanNumber: string;
  purchaseBills: TransferPurchaseBillOption[];
  incomingTransfers: StockTransferSummaryRecord[];
  outgoingTransfers: StockTransferSummaryRecord[];
  pendingIncomingCount: number;
}> {
  const [orgShops, nextChallanNumber, recentPos, transfers] = await Promise.all([
    db
      .select({
        id: shops.id,
        name: shops.name,
        settings: shops.settings,
        address: shops.address,
        phone: shops.phone,
        gstin: shops.gstin,
        isActive: shops.isActive,
      })
      .from(shops)
      .where(eq(shops.organizationId, organizationId))
      .orderBy(asc(shops.createdAt)),
    getNextTransferChallanNumber(organizationId),
    db
      .select({
        id: purchaseOrders.id,
        purchaseNumber: purchaseOrders.purchaseNumber,
        purchaseDate: purchaseOrders.purchaseDate,
        vendorName: purchaseOrders.vendorName,
        totalQuantity: purchaseOrders.totalQuantity,
      })
      .from(purchaseOrders)
      .where(
        and(
          eq(purchaseOrders.shopId, shopId),
          eq(purchaseOrders.organizationId, organizationId),
          eq(purchaseOrders.status, "COMPLETED")
        )
      )
      .orderBy(desc(purchaseOrders.purchaseDate), desc(purchaseOrders.createdAt))
      .limit(40),
    db
      .select()
      .from(stockTransfers)
      .where(
        and(
          eq(stockTransfers.organizationId, organizationId),
          or(
            eq(stockTransfers.fromShopId, shopId),
            eq(stockTransfers.toShopId, shopId)
          )
        )
      )
      .orderBy(desc(stockTransfers.createdAt))
      .limit(100),
  ]);

  const shopMap = new Map(orgShops.map((s) => [s.id, s]));
  const activeShopRow = shopMap.get(shopId) || null;
  const activeShop: TransferShopSummary | null = activeShopRow
    ? {
        id: activeShopRow.id,
        name: getInternalShopDisplayName(activeShopRow),
        address: activeShopRow.address,
        phone: activeShopRow.phone,
        gstin: activeShopRow.gstin,
      }
    : null;

  const destinationShops: TransferShopSummary[] = orgShops
    .filter((s) => s.id !== shopId && s.isActive !== false)
    .map((s) => ({
      id: s.id,
      name: getInternalShopDisplayName(s),
      address: s.address,
      phone: s.phone,
      gstin: s.gstin,
    }));

  const mapRecord = (t: typeof stockTransfers.$inferSelect): StockTransferSummaryRecord => ({
    id: t.id,
    transferNumber: t.transferNumber,
    transferDate: t.transferDate,
    fromShopId: t.fromShopId,
    fromShopName: getInternalShopDisplayName(shopMap.get(t.fromShopId), "Source Store"),
    toShopId: t.toShopId,
    toShopName: getInternalShopDisplayName(shopMap.get(t.toShopId), "Destination Store"),
    sourcePurchaseNumber: t.sourcePurchaseNumber,
    status: t.status,
    totalItems: t.totalItems,
    totalQuantity: t.totalQuantity,
    totalValue: t.totalValue,
    dispatchNotes: t.dispatchNotes,
    rejectionReason: t.rejectionReason,
    dispatchedByName: t.dispatchedByName,
    dispatchedAt: t.dispatchedAt.toISOString(),
    approvedByName: t.approvedByName,
    approvedAt: t.approvedAt ? t.approvedAt.toISOString() : null,
  });

  const incomingTransfers = transfers
    .filter((t) => t.toShopId === shopId)
    .map(mapRecord)
    .sort((a, b) => {
      if (a.status === "PENDING" && b.status !== "PENDING") return -1;
      if (a.status !== "PENDING" && b.status === "PENDING") return 1;
      return new Date(b.dispatchedAt).getTime() - new Date(a.dispatchedAt).getTime();
    });

  const outgoingTransfers = transfers
    .filter((t) => t.fromShopId === shopId)
    .map(mapRecord);

  const pendingIncomingCount = incomingTransfers.filter(
    (t) => t.status === "PENDING"
  ).length;

  return {
    activeShop,
    destinationShops,
    nextChallanNumber,
    purchaseBills: recentPos,
    incomingTransfers,
    outgoingTransfers,
    pendingIncomingCount,
  };
}

/**
 * Fetches full transfer challan header + line items scoped strictly to source or destination store.
 */
export async function getStockTransferDetail(
  transferId: string,
  shopId: string,
  organizationId: string
): Promise<StockTransferDetailRecord | null> {
  const [transfer] = await db
    .select()
    .from(stockTransfers)
    .where(
      and(
        eq(stockTransfers.id, transferId),
        eq(stockTransfers.organizationId, organizationId),
        or(
          eq(stockTransfers.fromShopId, shopId),
          eq(stockTransfers.toShopId, shopId)
        )
      )
    )
    .limit(1);

  if (!transfer) return null;

  const [shopRows, items] = await Promise.all([
    db
      .select()
      .from(shops)
      .where(
        and(
          eq(shops.organizationId, organizationId),
          inArray(shops.id, [transfer.fromShopId, transfer.toShopId])
        )
      ),
    db
      .select()
      .from(stockTransferItems)
      .where(eq(stockTransferItems.transferId, transfer.id))
      .orderBy(asc(stockTransferItems.createdAt)),
  ]);

  const shopMap = new Map(shopRows.map((s) => [s.id, s]));
  const fromShop = shopMap.get(transfer.fromShopId);
  const toShop = shopMap.get(transfer.toShopId);

  return {
    id: transfer.id,
    transferNumber: transfer.transferNumber,
    transferDate: transfer.transferDate,
    fromShopId: transfer.fromShopId,
    fromShopName: getInternalShopDisplayName(fromShop, "Source Store"),
    fromShopAddress: fromShop?.address || null,
    fromShopPhone: fromShop?.phone || null,
    fromShopGstin: fromShop?.gstin || null,
    toShopId: transfer.toShopId,
    toShopName: getInternalShopDisplayName(toShop, "Destination Store"),
    toShopAddress: toShop?.address || null,
    toShopPhone: toShop?.phone || null,
    toShopGstin: toShop?.gstin || null,
    sourcePurchaseNumber: transfer.sourcePurchaseNumber,
    status: transfer.status,
    totalItems: transfer.totalItems,
    totalQuantity: transfer.totalQuantity,
    totalValue: transfer.totalValue,
    dispatchNotes: transfer.dispatchNotes,
    rejectionReason: transfer.rejectionReason,
    dispatchedByName: transfer.dispatchedByName,
    dispatchedAt: transfer.dispatchedAt.toISOString(),
    approvedByName: transfer.approvedByName,
    approvedAt: transfer.approvedAt ? transfer.approvedAt.toISOString() : null,
    items: items.map((it) => ({
      id: it.id,
      sourceInventoryId: it.sourceInventoryId,
      destinationInventoryId: it.destinationInventoryId,
      productName: it.productName,
      productCode: it.productCode,
      sku: it.sku,
      category: it.category,
      brand: it.brand,
      model: it.model,
      hsnCode: it.hsnCode,
      quantity: it.quantity,
      costPrice: it.costPrice,
      sellingPrice: it.sellingPrice,
      lineTotal: it.lineTotal,
      batchNumber: it.batchNumber,
      expiryDate: it.expiryDate,
      specSummary: formatOpticalSpecSummary(it.category, {
        brand: it.brand,
        model: it.model,
        specSnapshot: it.specSnapshot,
        batchNumber: it.batchNumber,
        expiryDate: it.expiryDate,
      }),
      specSnapshot: it.specSnapshot || null,
    })),
  };
}

/**
 * Atomically creates & dispatches an inter-store Stock Transfer Challan:
 * locks source stock rows FOR UPDATE, deducts source stock, records TRANSFER_OUT movements,
 * and marks transfer PENDING receipt by destination store.
 */
export async function createStockTransfer(input: {
  organizationId: string;
  fromShopId: string;
  toShopId: string;
  transferNumber?: string;
  transferDate: string;
  sourcePurchaseOrderId?: string | null;
  dispatchNotes?: string | null;
  userId?: string | null;
  userName?: string | null;
  items: Array<{ sourceInventoryId: string; quantity: number }>;
}): Promise<{ id: string; transferNumber: string; totalQuantity: number }> {
  if (!input.fromShopId || !input.toShopId || input.fromShopId === input.toShopId) {
    throw new Error("Please select a valid destination store different from the active store.");
  }

  const consolidated = consolidateTransferItems(input.items);
  if (consolidated.length === 0) {
    throw new Error("Please add at least one product with transfer quantity >= 1.");
  }

  // Verify both branches belong to this organization & destination is active
  const branchRows = await db
    .select()
    .from(shops)
    .where(
      and(
        eq(shops.organizationId, input.organizationId),
        inArray(shops.id, [input.fromShopId, input.toShopId])
      )
    );

  const fromShop = branchRows.find((s) => s.id === input.fromShopId);
  const toShop = branchRows.find((s) => s.id === input.toShopId);

  if (!fromShop || !toShop) {
    throw new Error("Source or destination branch does not belong to your organization.");
  }
  if (!toShop.isActive) {
    throw new Error("Destination store is inactive and cannot receive stock.");
  }

  let transferNo = (input.transferNumber || "").trim();
  if (!transferNo) {
    transferNo = await getNextTransferChallanNumber(input.organizationId);
  }

  try {
    return await db.transaction(async (tx) => {
      const sourceIds = consolidated.map((c) => c.sourceInventoryId);

      // Deterministic lock ordering prevents deadlocks under concurrent multi-branch dispatches
      const lockedRows = await tx
        .select()
        .from(inventory)
        .where(
          and(
            eq(inventory.shopId, input.fromShopId),
            eq(inventory.organizationId, input.organizationId),
            eq(inventory.isActive, true),
            inArray(inventory.id, sourceIds)
          )
        )
        .orderBy(asc(inventory.id))
        .for("update");

    const availableMap = new Map(
      lockedRows.map((r) => [r.id, { name: r.name, quantity: r.quantity }])
    );
    const validation = validateTransferStockAvailability(consolidated, availableMap);
    if (!validation.valid) {
      throw new Error(validation.error || "Insufficient stock for transfer.");
    }

    const rowMap = new Map(lockedRows.map((r) => [r.id, r]));
    const specMap = await fetchSpecSnapshotsByInventoryIds(sourceIds, tx);

    let sourcePurchaseNumber: string | null = null;
    let validSourcePoId: string | null = null;
    if (input.sourcePurchaseOrderId) {
      const [po] = await tx
        .select({ id: purchaseOrders.id, purchaseNumber: purchaseOrders.purchaseNumber })
        .from(purchaseOrders)
        .where(
          and(
            eq(purchaseOrders.id, input.sourcePurchaseOrderId),
            eq(purchaseOrders.shopId, input.fromShopId),
            eq(purchaseOrders.organizationId, input.organizationId)
          )
        )
        .limit(1);
      if (po) {
        validSourcePoId = po.id;
        sourcePurchaseNumber = po.purchaseNumber;
      }
    }

    let totalQuantity = 0;
    let totalValue = 0;

    const itemPayloads = consolidated.map((req) => {
      const src = rowMap.get(req.sourceInventoryId)!;
      const costNum = Number(src.costPrice || src.price || 0);
      const sellNum = Number(src.price || src.costPrice || 0);
      const lineTotal = Number((costNum * req.quantity).toFixed(2));
      totalQuantity += req.quantity;
      totalValue += lineTotal;

      return {
        src,
        quantity: req.quantity,
        costPrice: costNum.toFixed(2),
        sellingPrice: sellNum.toFixed(2),
        lineTotal: lineTotal.toFixed(2),
        specSnapshot: specMap.get(src.id) || null,
      };
    });

    const [createdTransfer] = await tx
      .insert(stockTransfers)
      .values({
        organizationId: input.organizationId,
        fromShopId: input.fromShopId,
        toShopId: input.toShopId,
        transferNumber: transferNo,
        transferDate: input.transferDate,
        sourcePurchaseOrderId: validSourcePoId,
        sourcePurchaseNumber,
        status: "PENDING",
        totalItems: itemPayloads.length,
        totalQuantity,
        totalValue: totalValue.toFixed(2),
        dispatchNotes: input.dispatchNotes?.trim() || null,
        dispatchedBy: input.userId || null,
        dispatchedByName: input.userName || null,
      })
      .returning();

    await tx.insert(stockTransferItems).values(
      itemPayloads.map((p) => ({
        transferId: createdTransfer.id,
        organizationId: input.organizationId,
        sourceInventoryId: p.src.id,
        productName: p.src.name,
        productCode: p.src.productCode || p.src.sku || null,
        sku: p.src.sku || p.src.productCode || null,
        category: p.src.category,
        brand: p.src.brand,
        model: p.src.model,
        hsnCode: p.src.hsnCode,
        quantity: p.quantity,
        costPrice: p.costPrice,
        sellingPrice: p.sellingPrice,
        lineTotal: p.lineTotal,
        cgstPercent: p.src.cgstPercent,
        sgstPercent: p.src.sgstPercent,
        igstPercent: p.src.igstPercent,
        batchNumber: p.src.batchNumber,
        expiryDate: p.src.expiryDate,
        requiresExpiryTracking: p.src.requiresExpiryTracking,
        specSnapshot: p.specSnapshot,
      }))
    );

    // Deduct source stock & write TRANSFER_OUT audit movements
    for (const p of itemPayloads) {
      const [updatedSrc] = await tx
        .update(inventory)
        .set({
          quantity: sql`${inventory.quantity} - ${p.quantity}`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(inventory.id, p.src.id),
            sql`${inventory.quantity} >= ${p.quantity}`
          )
        )
        .returning({ quantity: inventory.quantity });

      if (!updatedSrc) {
        throw new Error(`Stock race conflict while deducting "${p.src.name}". Please retry.`);
      }

      await tx.insert(stockMovements).values({
        inventoryId: p.src.id,
        shopId: input.fromShopId,
        organizationId: input.organizationId,
        movementType: "TRANSFER_OUT",
        quantityChange: -p.quantity,
        balanceAfter: updatedSrc.quantity,
        referenceType: "STOCK_TRANSFER",
        referenceNumber: createdTransfer.transferNumber,
        vendorParty: `To: ${getInternalShopDisplayName(toShop)}`,
        costPriceAtTime: p.costPrice,
        notes: `Dispatched to ${getInternalShopDisplayName(toShop)} via Challan #${createdTransfer.transferNumber}`,
        performedBy: input.userId || null,
      });
    }

    return {
      id: createdTransfer.id,
      transferNumber: createdTransfer.transferNumber,
      totalQuantity,
    };
  });
  } catch (err: any) {
    if (
      err?.code === "23505" ||
      String(err?.message || "").includes("stock_transfers_org_number_idx")
    ) {
      throw new Error(
        `Transfer Challan "${transferNo}" already exists in your organization. Please use a unique Challan No.`
      );
    }
    throw err;
  }
}

async function resolveUniqueDestinationProductCode(
  tx: any,
  toShopId: string,
  baseCode: string
): Promise<string> {
  const clean = baseCode.trim();
  for (let i = 1; i <= 25; i++) {
    const candidate = `${clean}-T${i}`;
    const [exists] = await tx
      .select({ id: inventory.id })
      .from(inventory)
      .where(
        and(eq(inventory.shopId, toShopId), eq(inventory.productCode, candidate))
      )
      .limit(1);
    if (!exists) return candidate;
  }
  return `${clean}-${Date.now().toString().slice(-4)}`;
}

async function cloneCompanionDetailRow(
  tx: any,
  destInventoryId: string,
  snap?: StockTransferSpecSnapshot | null
) {
  if (!snap) return;

  if (snap.frameDetails) {
    await tx.insert(frameDetails).values({
      inventoryId: destInventoryId,
      modelNumber: snap.frameDetails.modelNumber ?? null,
      colorCode: snap.frameDetails.colorCode ?? null,
      size: snap.frameDetails.size ?? null,
      material: snap.frameDetails.material ?? null,
      frameShape: snap.frameDetails.frameShape ?? null,
      targetDemographic: snap.frameDetails.targetDemographic ?? null,
    });
  } else if (snap.sunglassDetails) {
    await tx.insert(sunglassDetails).values({
      inventoryId: destInventoryId,
      modelNumber: snap.sunglassDetails.modelNumber ?? null,
      frameShape: snap.sunglassDetails.frameShape ?? null,
      frameColor: snap.sunglassDetails.frameColor ?? null,
      lensColor: snap.sunglassDetails.lensColor ?? null,
      size: snap.sunglassDetails.size ?? null,
      gender: snap.sunglassDetails.gender ?? null,
      isPolarized: Boolean(snap.sunglassDetails.isPolarized),
      uvProtection: snap.sunglassDetails.uvProtection ?? null,
    });
  } else if (snap.lensDetails) {
    await tx.insert(lensDetails).values({
      inventoryId: destInventoryId,
      design: snap.lensDetails.design ?? null,
      refractiveIndex: snap.lensDetails.refractiveIndex ?? null,
      material: snap.lensDetails.material ?? null,
      blankDiameter: snap.lensDetails.blankDiameter ?? null,
      stockPower: snap.lensDetails.stockPower ?? null,
      sphere: snap.lensDetails.sphere ?? null,
      cylinder: snap.lensDetails.cylinder ?? null,
      axis: snap.lensDetails.axis ?? null,
      addPower: snap.lensDetails.addPower ?? null,
      isUncoated: Boolean(snap.lensDetails.isUncoated),
      isAntiReflective: Boolean(snap.lensDetails.isAntiReflective),
      isBlueControl: Boolean(snap.lensDetails.isBlueControl),
      isTinted: Boolean(snap.lensDetails.isTinted),
      isPolarized: Boolean(snap.lensDetails.isPolarized),
      isHardCoat: Boolean(snap.lensDetails.isHardCoat),
      isPhotochromic: Boolean(snap.lensDetails.isPhotochromic),
    });
  } else if (snap.contactLensDetails) {
    await tx.insert(contactLensDetails).values({
      inventoryId: destInventoryId,
      modality: snap.contactLensDetails.modality ?? null,
      boxQuantity: snap.contactLensDetails.boxQuantity ?? null,
      baseCurve: snap.contactLensDetails.baseCurve ?? null,
      diameter: snap.contactLensDetails.diameter ?? null,
      color: snap.contactLensDetails.color ?? null,
      sphere: snap.contactLensDetails.sphere ?? null,
      cylinder: snap.contactLensDetails.cylinder ?? null,
      axis: snap.contactLensDetails.axis ?? null,
      addPower: snap.contactLensDetails.addPower ?? null,
    });
  } else if (snap.accessoryDetails) {
    await tx.insert(accessoryDetails).values({
      inventoryId: destInventoryId,
      type: snap.accessoryDetails.type ?? null,
      sizeVolume: snap.accessoryDetails.sizeVolume ?? null,
      colorPattern: snap.accessoryDetails.colorPattern ?? null,
    });
  }
}

/**
 * Atomically approves an incoming PENDING transfer into `receivingShopId`'s inventory.
 */
export async function approveStockTransfer(input: {
  transferId: string;
  receivingShopId: string;
  organizationId: string;
  userId?: string | null;
  userName?: string | null;
}): Promise<{ transferNumber: string; itemsAdded: number; totalQuantity: number }> {
  return db.transaction(async (tx) => {
    const [locked] = await tx
      .update(stockTransfers)
      .set({
        status: "APPROVED",
        approvedBy: input.userId || null,
        approvedByName: input.userName || null,
        approvedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(stockTransfers.id, input.transferId),
          eq(stockTransfers.toShopId, input.receivingShopId),
          eq(stockTransfers.organizationId, input.organizationId),
          eq(stockTransfers.status, "PENDING")
        )
      )
      .returning();

    if (!locked) {
      throw new Error("Transfer request not found or has already been processed.");
    }

    const [fromShop] = await tx
      .select({ name: shops.name })
      .from(shops)
      .where(eq(shops.id, locked.fromShopId))
      .limit(1);

    const items = await tx
      .select()
      .from(stockTransferItems)
      .where(eq(stockTransferItems.transferId, locked.id));

    const srcInvIds = items
      .map((it) => it.sourceInventoryId)
      .filter((id): id is string => Boolean(id));
    const srcMetaMap = new Map<
      string,
      { vendorId: string | null; vendorName: string | null; imageUrl: string | null }
    >();
    if (srcInvIds.length > 0) {
      const srcRows = await tx
        .select({
          id: inventory.id,
          vendorId: inventory.vendorId,
          vendorName: inventory.vendorName,
          imageUrl: inventory.imageUrl,
        })
        .from(inventory)
        .where(inArray(inventory.id, srcInvIds));
      for (const r of srcRows) {
        srcMetaMap.set(r.id, {
          vendorId: r.vendorId,
          vendorName: r.vendorName,
          imageUrl: r.imageUrl,
        });
      }
    }

    for (const item of items) {
      let existingDest: typeof inventory.$inferSelect | undefined;
      const sourceCanonicalCode = (item.productCode || item.sku || "").trim() || null;
      let resolvedProductCode = sourceCanonicalCode;

      if (sourceCanonicalCode) {
        const [byCode] = await tx
          .select()
          .from(inventory)
          .where(
            and(
              eq(inventory.shopId, input.receivingShopId),
              or(
                ilike(inventory.productCode, sourceCanonicalCode),
                ilike(inventory.sku, sourceCanonicalCode)
              )
            )
          )
          .limit(1);

        if (byCode) {
          const sameName =
            byCode.name.trim().toLowerCase() === item.productName.trim().toLowerCase();
          const sameSku =
            Boolean(byCode.sku && (item.sku || sourceCanonicalCode)) &&
            byCode.sku!.trim().toLowerCase() ===
              (item.sku || sourceCanonicalCode).trim().toLowerCase();

          if (sameName || sameSku) {
            existingDest = byCode;
          } else {
            resolvedProductCode = await resolveUniqueDestinationProductCode(
              tx,
              input.receivingShopId,
              sourceCanonicalCode
            );
          }
        }
      }

      if (!existingDest && item.sku && item.sku.trim()) {
        const [bySku] = await tx
          .select()
          .from(inventory)
          .where(
            and(
              eq(inventory.shopId, input.receivingShopId),
              ilike(inventory.sku, item.sku.trim()),
              eq(inventory.name, item.productName)
            )
          )
          .limit(1);
        if (bySku) existingDest = bySku;
      }

      let destInventoryId: string;
      let balanceAfter: number;

      if (existingDest) {
        const [updatedDest] = await tx
          .update(inventory)
          .set({
            quantity: sql`${inventory.quantity} + ${item.quantity}`,
            isActive: true,
            productCode: existingDest.productCode || resolvedProductCode,
            sku: existingDest.sku || resolvedProductCode,
            costPrice:
              Number(item.costPrice) > 0 && Number(existingDest.costPrice || 0) === 0
                ? item.costPrice
                : existingDest.costPrice,
            price:
              Number(item.sellingPrice) > 0 && Number(existingDest.price || 0) === 0
                ? item.sellingPrice
                : existingDest.price,
            updatedAt: new Date(),
          })
          .where(eq(inventory.id, existingDest.id))
          .returning({ id: inventory.id, quantity: inventory.quantity });

        destInventoryId = updatedDest.id;
        balanceAfter = updatedDest.quantity;
      } else {
        const srcMeta = item.sourceInventoryId
          ? srcMetaMap.get(item.sourceInventoryId)
          : undefined;
        const resolvedSku =
          resolvedProductCode && resolvedProductCode !== item.productCode
            ? resolvedProductCode
            : item.sku || resolvedProductCode;

        const [createdDest] = await tx
          .insert(inventory)
          .values({
            shopId: input.receivingShopId,
            organizationId: input.organizationId,
            name: item.productName,
            productName: item.productName,
            productCode: resolvedProductCode,
            category: item.category,
            brand: item.brand,
            model: item.model,
            sku: resolvedSku,
            costPrice: item.costPrice,
            price: item.sellingPrice,
            quantity: item.quantity,
            minQuantity: 5,
            isActive: true,
            hsnCode: item.hsnCode,
            cgstPercent: item.cgstPercent,
            sgstPercent: item.sgstPercent,
            igstPercent: item.igstPercent,
            vendorId: srcMeta?.vendorId ?? null,
            vendorName: srcMeta?.vendorName ?? null,
            imageUrl: srcMeta?.imageUrl ?? null,
            batchNumber: item.batchNumber,
            expiryDate: item.expiryDate,
            requiresExpiryTracking: item.requiresExpiryTracking,
            purchaseInvoiceNo: locked.transferNumber,
            inwardDate: locked.transferDate,
          })
          .returning({ id: inventory.id, quantity: inventory.quantity });

        destInventoryId = createdDest.id;
        balanceAfter = createdDest.quantity;

        await cloneCompanionDetailRow(tx, destInventoryId, item.specSnapshot);
      }

      await tx
        .update(stockTransferItems)
        .set({ destinationInventoryId: destInventoryId })
        .where(eq(stockTransferItems.id, item.id));

      await tx.insert(stockMovements).values({
        inventoryId: destInventoryId,
        shopId: input.receivingShopId,
        organizationId: input.organizationId,
        movementType: "TRANSFER_IN",
        quantityChange: item.quantity,
        balanceAfter,
        referenceType: "STOCK_TRANSFER",
        referenceNumber: locked.transferNumber,
        vendorParty: `From: ${fromShop?.name || "Source Store"}`,
        costPriceAtTime: item.costPrice,
        notes: `Received & approved from ${fromShop?.name || "Source Store"} via Challan #${locked.transferNumber}`,
        performedBy: input.userId || null,
      });
    }

    return {
      transferNumber: locked.transferNumber,
      itemsAdded: items.length,
      totalQuantity: locked.totalQuantity,
    };
  });
}

/**
 * Atomically rejects (by destination store) or cancels (by source store) a PENDING transfer,
 * restoring exact quantities back to the source store's inventory.
 */
export async function rejectOrCancelStockTransfer(input: {
  transferId: string;
  actorShopId: string;
  organizationId: string;
  mode: "REJECT" | "CANCEL";
  reason?: string;
  userId?: string | null;
  userName?: string | null;
}): Promise<{ transferNumber: string; restoredQuantity: number }> {
  const targetStatus = input.mode === "REJECT" ? "REJECTED" : "CANCELLED";
  const shopMatch =
    input.mode === "REJECT"
      ? eq(stockTransfers.toShopId, input.actorShopId)
      : eq(stockTransfers.fromShopId, input.actorShopId);

  return db.transaction(async (tx) => {
    const [locked] = await tx
      .update(stockTransfers)
      .set({
        status: targetStatus,
        rejectionReason:
          input.reason?.trim() ||
          (input.mode === "REJECT"
            ? "Rejected by receiving store."
            : "Cancelled by sending store."),
        approvedBy: input.userId || null,
        approvedByName: input.userName || null,
        approvedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(stockTransfers.id, input.transferId),
          eq(stockTransfers.organizationId, input.organizationId),
          shopMatch,
          eq(stockTransfers.status, "PENDING")
        )
      )
      .returning();

    if (!locked) {
      throw new Error("Transfer is no longer pending or cannot be modified from this store.");
    }

    const items = await tx
      .select()
      .from(stockTransferItems)
      .where(eq(stockTransferItems.transferId, locked.id));

    const srcInvIds = items
      .map((it) => it.sourceInventoryId)
      .filter((id): id is string => Boolean(id));
    const srcMetaMap = new Map<
      string,
      { vendorId: string | null; vendorName: string | null; imageUrl: string | null }
    >();
    if (srcInvIds.length > 0) {
      const srcRows = await tx
        .select({
          id: inventory.id,
          vendorId: inventory.vendorId,
          vendorName: inventory.vendorName,
          imageUrl: inventory.imageUrl,
        })
        .from(inventory)
        .where(inArray(inventory.id, srcInvIds));
      for (const r of srcRows) {
        srcMetaMap.set(r.id, {
          vendorId: r.vendorId,
          vendorName: r.vendorName,
          imageUrl: r.imageUrl,
        });
      }
    }

    for (const item of items) {
      if (!item.sourceInventoryId) continue;

      const [restored] = await tx
        .update(inventory)
        .set({
          quantity: sql`${inventory.quantity} + ${item.quantity}`,
          isActive: true,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(inventory.id, item.sourceInventoryId),
            eq(inventory.shopId, locked.fromShopId)
          )
        )
        .returning({ id: inventory.id, quantity: inventory.quantity });

      if (restored) {
        await tx.insert(stockMovements).values({
          inventoryId: restored.id,
          shopId: locked.fromShopId,
          organizationId: input.organizationId,
          movementType: "RETURN",
          quantityChange: item.quantity,
          balanceAfter: restored.quantity,
          referenceType:
            input.mode === "REJECT"
              ? "STOCK_TRANSFER_REJECTED"
              : "STOCK_TRANSFER_CANCELLED",
          referenceNumber: locked.transferNumber,
          costPriceAtTime: item.costPrice,
          notes:
            input.mode === "REJECT"
              ? `Stock returned: Challan #${locked.transferNumber} rejected (${locked.rejectionReason})`
              : `Stock restored: Challan #${locked.transferNumber} cancelled before receipt`,
          performedBy: input.userId || null,
        });
      }
    }

    return {
      transferNumber: locked.transferNumber,
      restoredQuantity: locked.totalQuantity,
    };
  });
}
