import type { StockTransferSpecSnapshot } from "@/db/schema/stock-transfers";

export type StockTransferStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";

export interface TransferableInventoryItem {
  id: string;
  name: string;
  productName: string | null;
  productCode: string | null;
  sku: string | null;
  category: string;
  brand: string | null;
  model: string | null;
  quantity: number;
  costPrice: string | null;
  price: string | null;
  hsnCode: string | null;
  cgstPercent: string;
  sgstPercent: string;
  igstPercent: string;
  batchNumber: string | null;
  expiryDate: string | null;
  requiresExpiryTracking: boolean;
  specSummary: string;
  specSnapshot?: StockTransferSpecSnapshot | null;
}

export interface StockTransferDraftLine {
  sourceInventoryId: string;
  productName: string;
  productCode: string | null;
  sku: string | null;
  category: string;
  brand: string | null;
  model: string | null;
  specSummary: string;
  availableQty: number;
  transferQty: number;
  costPrice: number;
  sellingPrice: number;
  batchNumber: string | null;
  expiryDate: string | null;
  requiresExpiryTracking: boolean;
}

export interface ConsolidatedTransferLine {
  sourceInventoryId: string;
  quantity: number;
}

/**
 * Formats category-specific optical specs into a concise high-density display badge string.
 */
export function formatOpticalSpecSummary(
  category: string,
  opts: {
    brand?: string | null;
    model?: string | null;
    specSnapshot?: StockTransferSpecSnapshot | null;
    batchNumber?: string | null;
    expiryDate?: string | null;
  }
): string {
  const parts: string[] = [];
  const snap = opts.specSnapshot;

  if (snap?.frameDetails) {
    if (snap.frameDetails.modelNumber) parts.push(snap.frameDetails.modelNumber);
    if (snap.frameDetails.colorCode) parts.push(`Col: ${snap.frameDetails.colorCode}`);
    if (snap.frameDetails.size) parts.push(`Sz: ${snap.frameDetails.size}`);
    if (snap.frameDetails.frameShape) parts.push(snap.frameDetails.frameShape);
  } else if (snap?.sunglassDetails) {
    if (snap.sunglassDetails.modelNumber) parts.push(snap.sunglassDetails.modelNumber);
    if (snap.sunglassDetails.frameColor) parts.push(`Col: ${snap.sunglassDetails.frameColor}`);
    if (snap.sunglassDetails.size) parts.push(`Sz: ${snap.sunglassDetails.size}`);
    if (snap.sunglassDetails.isPolarized) parts.push("Polarized");
  } else if (snap?.lensDetails) {
    if (snap.lensDetails.design) parts.push(snap.lensDetails.design);
    if (snap.lensDetails.refractiveIndex) parts.push(`Index ${snap.lensDetails.refractiveIndex}`);
    if (snap.lensDetails.stockPower) {
      parts.push(`Pwr: ${snap.lensDetails.stockPower}`);
    } else {
      const rx = [
        snap.lensDetails.sphere ? `SPH ${snap.lensDetails.sphere}` : "",
        snap.lensDetails.cylinder ? `CYL ${snap.lensDetails.cylinder}` : "",
        snap.lensDetails.axis ? `AX ${snap.lensDetails.axis}` : "",
        snap.lensDetails.addPower && snap.lensDetails.addPower !== "N/A"
          ? `ADD ${snap.lensDetails.addPower}`
          : "",
      ]
        .filter(Boolean)
        .join(" / ");
      if (rx) parts.push(rx);
    }
    if (snap.lensDetails.isBlueControl) parts.push("BlueCut");
    if (snap.lensDetails.isPhotochromic) parts.push("Photo");
  } else if (snap?.contactLensDetails) {
    if (snap.contactLensDetails.modality) parts.push(snap.contactLensDetails.modality);
    const rx = [
      snap.contactLensDetails.sphere ? `SPH ${snap.contactLensDetails.sphere}` : "",
      snap.contactLensDetails.cylinder ? `CYL ${snap.contactLensDetails.cylinder}` : "",
      snap.contactLensDetails.axis ? `AX ${snap.contactLensDetails.axis}` : "",
    ]
      .filter(Boolean)
      .join(" / ");
    if (rx) parts.push(rx);
    if (snap.contactLensDetails.color) parts.push(snap.contactLensDetails.color);
  } else if (snap?.accessoryDetails) {
    if (snap.accessoryDetails.type) parts.push(snap.accessoryDetails.type);
    if (snap.accessoryDetails.sizeVolume) parts.push(snap.accessoryDetails.sizeVolume);
    if (snap.accessoryDetails.colorPattern) parts.push(snap.accessoryDetails.colorPattern);
  }

  if (parts.length === 0) {
    if (opts.brand) parts.push(opts.brand);
    if (opts.model) parts.push(opts.model);
  }

  if (opts.batchNumber) parts.push(`Batch: ${opts.batchNumber}`);
  if (opts.expiryDate) parts.push(`Exp: ${opts.expiryDate}`);

  if (parts.length === 0 && category) {
    parts.push(category.replace(/_/g, " "));
  }

  return parts.join(" · ");
}

/**
 * Merges duplicate sourceInventoryId rows and enforces positive integer quantities.
 */
export function consolidateTransferItems(
  items: Array<{ sourceInventoryId: string; quantity: number }>
): ConsolidatedTransferLine[] {
  const map = new Map<string, number>();

  for (const entry of items) {
    const id = (entry.sourceInventoryId || "").trim();
    if (!id) continue;
    const qty = Math.floor(Number(entry.quantity) || 0);
    if (qty <= 0) continue;
    map.set(id, (map.get(id) || 0) + qty);
  }

  return Array.from(map.entries()).map(([sourceInventoryId, quantity]) => ({
    sourceInventoryId,
    quantity,
  }));
}

/**
 * Validates requested transfer quantities against live on-hand stock per source item.
 */
export function validateTransferStockAvailability(
  requested: ConsolidatedTransferLine[],
  availableMap: Map<string, { name: string; quantity: number }>
): { valid: boolean; error?: string } {
  if (requested.length === 0) {
    return { valid: false, error: "Please add at least one item with quantity >= 1." };
  }

  for (const line of requested) {
    const stock = availableMap.get(line.sourceInventoryId);
    if (!stock) {
      return { valid: false, error: "One or more selected products no longer exist in the source store." };
    }
    if (line.quantity > stock.quantity) {
      return {
        valid: false,
        error: `Insufficient stock for "${stock.name}": requested ${line.quantity}, available ${stock.quantity}.`,
      };
    }
  }

  return { valid: true };
}

/**
 * Computes deterministic transfer header totals from draft lines.
 */
export function computeTransferSummary(
  lines: Array<{ quantity: number; costPrice: number; sellingPrice?: number }>
): { totalItems: number; totalQuantity: number; totalCostValue: number; totalRetailValue: number } {
  let totalQuantity = 0;
  let totalCostValue = 0;
  let totalRetailValue = 0;

  for (const line of lines) {
    const q = Math.max(0, Math.floor(Number(line.quantity) || 0));
    if (q <= 0) continue;
    totalQuantity += q;
    totalCostValue += q * Math.max(0, Number(line.costPrice) || 0);
    totalRetailValue += q * Math.max(0, Number(line.sellingPrice ?? line.costPrice) || 0);
  }

  return {
    totalItems: lines.filter((l) => Math.floor(Number(l.quantity) || 0) > 0).length,
    totalQuantity,
    totalCostValue: Number(totalCostValue.toFixed(2)),
    totalRetailValue: Number(totalRetailValue.toFixed(2)),
  };
}
