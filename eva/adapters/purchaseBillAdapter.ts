import { extractBillData } from "@/services/bill-scan.service";
import { getStoreBarcodeSeriesSeeds } from "@/services/barcode-series.service";
import { getVendorsByOrganization } from "@/services/vendor.service";
import { computeRowBarcodeRange } from "@/utils/barcode-series";
import {
  cacheExtractedBill,
  getAttachmentsByIds,
} from "@/eva/repositories/evaAttachments";
import { assertShopsBelongToOrg } from "@/eva/security/contextGuard";
import type {
  BillExtractionResult,
  ExtractedBillData,
  ExtractedBillItem,
} from "@/types/bill-scan";

export class PurchaseBillAdapterError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "PurchaseBillAdapterError";
    this.code = code;
  }
}

export interface PurchaseBillAdapterDeps {
  extractor?: (params: {
    base64Data: string;
    mimeType: string;
    organizationId: string;
  }) => Promise<BillExtractionResult>;
}

/**
 * Merges multiple extracted bill pages into a single unified ExtractedBillData,
 * mirroring BillScanDrawer's aggregateExtractedData logic.
 */
export function mergeExtractedBills(
  results: ExtractedBillData[]
): ExtractedBillData {
  if (results.length === 0) {
    return {
      items: [],
      rawItemCount: 0,
      totalAmount: 0,
      totalGst: 0,
    };
  }

  const firstWithVendor = results.find((r) => r.vendorName?.trim());
  const firstWithGstin = results.find((r) => r.vendorGstin?.trim());
  const firstWithInvoice = results.find((r) => r.invoiceNumber?.trim());
  const firstWithDate = results.find((r) => r.invoiceDate?.trim());
  const hasIgst = results.some((r) => r.taxType === "IGST");

  const allItems: ExtractedBillItem[] = [];
  results.forEach((r, fileIdx) => {
    (r.items || []).forEach((item, itemIdx) => {
      allItems.push({
        ...item,
        id:
          item.id ||
          `eva-ext-${fileIdx}-${itemIdx}-${Date.now()}-${Math.random()
            .toString(36)
            .slice(2, 6)}`,
      });
    });
  });

  const totalAmount = allItems.reduce(
    (sum, it) => sum + (Number(it.totalPurchasePrice) || 0),
    0
  );
  const totalGst = allItems.reduce(
    (sum, it) =>
      sum +
      (Number(it.cgstAmount || 0) +
        Number(it.sgstAmount || 0) +
        Number(it.igstAmount || 0)),
    0
  );

  return {
    vendorName: firstWithVendor?.vendorName || results[0].vendorName,
    vendorGstin: firstWithGstin?.vendorGstin || results[0].vendorGstin,
    matchedVendorId:
      firstWithVendor?.matchedVendorId ?? results[0].matchedVendorId ?? null,
    isNewVendor:
      firstWithVendor?.isNewVendor ?? results[0].isNewVendor ?? false,
    invoiceNumber: firstWithInvoice?.invoiceNumber || results[0].invoiceNumber,
    invoiceDate: firstWithDate?.invoiceDate || results[0].invoiceDate,
    taxType: hasIgst ? "IGST" : results[0].taxType || "SGST_CGST",
    taxRule: results[0].taxRule || "EXCLUDE",
    items: allItems,
    rawItemCount: allItems.length,
    totalAmount: Number(totalAmount.toFixed(2)),
    totalGst: Number(totalGst.toFixed(2)),
    confidence: results.some((r) => r.confidence === "low")
      ? "low"
      : results[0].confidence || "medium",
    notes: results
      .map((r) => r.notes)
      .filter(Boolean)
      .join(" | ") || undefined,
  };
}

export interface ScanPurchaseBillResult {
  extractedBill: ExtractedBillData;
  cachedCount: number;
  freshCount: number;
  warnings: string[];
}

export async function scanPurchaseBillAttachments(
  params: {
    attachmentIds: string[];
    organizationId: string;
    ownerUserId: string;
  },
  deps?: PurchaseBillAdapterDeps
): Promise<ScanPurchaseBillResult> {
  const uniqueIds = Array.from(
    new Set(params.attachmentIds.map((id) => id.trim()).filter(Boolean))
  );
  if (uniqueIds.length === 0) {
    throw new PurchaseBillAdapterError(
      "NO_ATTACHMENTS",
      "At least one attachmentId is required to scan a purchase bill."
    );
  }

  const attachments = await getAttachmentsByIds({
    organizationId: params.organizationId,
    ownerUserId: params.ownerUserId,
    attachmentIds: uniqueIds,
  });

  if (attachments.length !== uniqueIds.length) {
    const foundIds = new Set(attachments.map((a) => a.id));
    const missing = uniqueIds.filter((id) => !foundIds.has(id));
    throw new PurchaseBillAdapterError(
      "ATTACHMENT_NOT_FOUND",
      `Attachment(s) not found or expired (${missing.join(", ")}). Please re-upload the bill file.`
    );
  }

  // Preserve requested attachment order
  const byId = new Map(attachments.map((a) => [a.id, a]));
  const ordered = uniqueIds.map((id) => byId.get(id)!);

  const nonBillFiles = ordered.filter(
    (a) => a.fileCategory !== "image" && a.fileCategory !== "pdf"
  );
  if (nonBillFiles.length > 0) {
    throw new PurchaseBillAdapterError(
      "INVALID_BILL_FILE_TYPE",
      `File "${nonBillFiles[0].fileName}" is a ${nonBillFiles[0].fileCategory}. Use inspect_attachment_rows for spreadsheets and scan_purchase_bill_attachment for image/PDF bills.`
    );
  }

  const extractor = deps?.extractor ?? extractBillData;
  const extractedPages: ExtractedBillData[] = [];
  let cachedCount = 0;
  let freshCount = 0;

  for (const att of ordered) {
    if (att.extractedBillCache) {
      extractedPages.push(att.extractedBillCache);
      cachedCount += 1;
      continue;
    }

    if (!att.ephemeralBase64) {
      throw new PurchaseBillAdapterError(
        "ATTACHMENT_BLOB_EXPIRED",
        `The uploaded file "${att.fileName}" has expired from temporary storage. Please re-upload it so Eva can scan it.`
      );
    }

    const res = await extractor({
      base64Data: att.ephemeralBase64,
      mimeType: att.mimeType,
      organizationId: params.organizationId,
    });

    if (!res.success || !res.data) {
      throw new PurchaseBillAdapterError(
        res.needsKeySetup ? "GEMINI_KEY_MISSING" : "EXTRACTION_FAILED",
        res.error || `Failed to extract bill data from "${att.fileName}".`
      );
    }

    await cacheExtractedBill({
      attachmentId: att.id,
      organizationId: params.organizationId,
      ownerUserId: params.ownerUserId,
      extractedBillCache: res.data,
    });

    extractedPages.push(res.data);
    freshCount += 1;
  }

  const extractedBill = mergeExtractedBills(extractedPages);
  const warnings: string[] = [];

  if (!extractedBill.matchedVendorId) {
    warnings.push(
      extractedBill.vendorName
        ? `Vendor "${extractedBill.vendorName}" did not auto-match an existing vendor; confirm vendorId or create as new vendor.`
        : "Vendor name could not be extracted clearly; please specify vendorId or vendor name."
    );
  }

  const missingRetailCount = extractedBill.items.filter(
    (it) => !it.retailPrice || Number(it.retailPrice) <= 0
  ).length;
  if (missingRetailCount > 0) {
    warnings.push(
      `${missingRetailCount} item(s) have retailPrice/MRP set to 0 (supplier bills typically omit MRP). You may set retail prices before inwarding.`
    );
  }

  if (extractedBill.confidence === "low") {
    warnings.push(
      "Extraction confidence is low on one or more pages — please double-check quantities, HSN codes, and rates."
    );
  }

  return {
    extractedBill,
    cachedCount,
    freshCount,
    warnings,
  };
}

export interface PreparedPurchaseItemInput {
  serialNumber: number;
  productName: string;
  productCode: string;
  isAutoGeneratedCode: boolean;
  barcodeRangeCodes: string[];
  vendorBillCode?: string;
  category: string;
  hsnCode?: string;
  brand?: string;
  model?: string;
  details?: string;
  quantity: number;
  unitPrice: number;
  basePrice: number;
  discountPercent: number;
  discountAmount: number;
  gstPercent: number;
  cgstPercent: number;
  cgstAmount: number;
  sgstPercent: number;
  sgstAmount: number;
  igstPercent: number;
  igstAmount: number;
  purchasePrice: number;
  totalPurchasePrice: number;
  retailPrice: number;
  contactLensSpecs?: Record<string, unknown>;
}

export interface PreparedShopPurchasePayload {
  shopId: string;
  organizationId: string;
  vendorId: string | null;
  vendorName: string;
  vendorGstin?: string;
  isNewVendor: boolean;
  invoiceNumber: string;
  invoiceDate: string;
  taxType: "SGST_CGST" | "IGST";
  taxRule: "EXCLUDE" | "INCLUDE";
  uniquePerUnitEnabled: boolean;
  totalAmount: number;
  totalGst: number;
  items: PreparedPurchaseItemInput[];
  warnings: string[];
}

export async function prepareShopPurchasePayload(params: {
  extractedBill: ExtractedBillData;
  organizationId: string;
  targetShopId: string;
  overrides?: {
    vendorId?: string | null;
    newVendorName?: string;
    vendorGstin?: string;
    invoiceNumber?: string;
    invoiceDate?: string;
    taxType?: "SGST_CGST" | "IGST";
    taxRule?: "EXCLUDE" | "INCLUDE";
  };
}): Promise<PreparedShopPurchasePayload> {
  await assertShopsBelongToOrg(params.organizationId, [params.targetShopId]);

  const [seeds, orgVendors] = await Promise.all([
    getStoreBarcodeSeriesSeeds(params.organizationId, params.targetShopId),
    getVendorsByOrganization(params.organizationId),
  ]);

  const warnings: string[] = [];

  // Resolve vendor
  let resolvedVendorId: string | null =
    params.overrides?.vendorId ?? params.extractedBill.matchedVendorId ?? null;
  let resolvedVendorName =
    params.overrides?.newVendorName?.trim() ||
    params.extractedBill.vendorName?.trim() ||
    "";
  const resolvedGstin =
    params.overrides?.vendorGstin?.trim() ||
    params.extractedBill.vendorGstin?.trim() ||
    undefined;

  if (resolvedVendorId) {
    const matched = orgVendors.find((v) => v.id === resolvedVendorId);
    if (!matched) {
      throw new PurchaseBillAdapterError(
        "VENDOR_NOT_FOUND",
        `Vendor ID "${resolvedVendorId}" does not belong to this organization.`
      );
    }
    resolvedVendorName = matched.name;
  } else if (resolvedVendorName) {
    const lowerName = resolvedVendorName.toLowerCase();
    const matched = orgVendors.find(
      (v) =>
        v.name.trim().toLowerCase() === lowerName ||
        (resolvedGstin &&
          v.gstin &&
          v.gstin.trim().toUpperCase() === resolvedGstin.toUpperCase())
    );
    if (matched) {
      resolvedVendorId = matched.id;
      resolvedVendorName = matched.name;
    }
  }

  const isNewVendor = !resolvedVendorId;
  if (isNewVendor) {
    warnings.push(
      resolvedVendorName
        ? `New/unmatched vendor "${resolvedVendorName}" — confirm before saving or link an existing vendorId.`
        : "Vendor name is missing — please provide a vendorId or newVendorName."
    );
  }

  const taxType: "SGST_CGST" | "IGST" =
    params.overrides?.taxType || params.extractedBill.taxType || "SGST_CGST";
  const taxRule: "EXCLUDE" | "INCLUDE" =
    params.overrides?.taxRule || params.extractedBill.taxRule || "EXCLUDE";

  const usedCodes = new Set<string>();
  const preparedItems: PreparedPurchaseItemInput[] = (
    params.extractedBill.items || []
  ).map((item, idx) => {
    const qty = Math.max(1, Math.round(Number(item.quantity) || 1));
    const vendorBillCode = item.productCode?.trim() || undefined;
    const range = computeRowBarcodeRange(seeds, item.category, qty, usedCodes);

    const detailParts = [
      item.brand,
      item.model || item.modelNumber,
      item.color,
      item.size,
      vendorBillCode ? `Bill Code: ${vendorBillCode}` : undefined,
    ].filter(Boolean);

    const unitPrice = Math.max(0, Number(item.unitPrice) || 0);
    const basePrice = Math.max(0, Number(item.basePrice) || unitPrice);
    const gstPercent = Math.max(0, Number(item.gstPercent) || 0);
    const cgstAmount =
      taxType === "SGST_CGST" ? Math.max(0, Number(item.cgstAmount) || 0) : 0;
    const sgstAmount =
      taxType === "SGST_CGST" ? Math.max(0, Number(item.sgstAmount) || 0) : 0;
    const igstAmount =
      taxType === "IGST" ? Math.max(0, Number(item.igstAmount) || 0) : 0;
    const cgstPercent =
      taxType === "SGST_CGST"
        ? Number(item.cgstPercent ?? gstPercent / 2)
        : 0;
    const sgstPercent =
      taxType === "SGST_CGST"
        ? Number(item.sgstPercent ?? gstPercent / 2)
        : 0;
    const igstPercent =
      taxType === "IGST" ? Number(item.igstPercent ?? gstPercent) : 0;
    const totalPurchasePrice = Math.max(
      0,
      Number(item.totalPurchasePrice) ||
        Number((basePrice * qty + cgstAmount + sgstAmount + igstAmount).toFixed(2))
    );
    const purchasePrice =
      Number(item.purchasePrice) || Number((totalPurchasePrice / qty).toFixed(2));

    return {
      serialNumber: idx + 1,
      productName: item.productName || `Item ${idx + 1}`,
      productCode: range.startCode,
      isAutoGeneratedCode: true,
      barcodeRangeCodes: range.codes,
      vendorBillCode,
      category: item.category || "FRAME",
      hsnCode: item.hsnCode,
      brand: item.brand,
      model: item.model || item.modelNumber || vendorBillCode,
      details: detailParts.join(" | ") || undefined,
      quantity: qty,
      unitPrice,
      basePrice,
      discountPercent: Number(item.discountPercent) || 0,
      discountAmount: 0,
      gstPercent,
      cgstPercent,
      cgstAmount,
      sgstPercent,
      sgstAmount,
      igstPercent,
      igstAmount,
      purchasePrice,
      totalPurchasePrice,
      retailPrice: Math.max(0, Number(item.retailPrice) || 0),
    };
  });

  const totalAmount = Number(
    preparedItems
      .reduce((sum, it) => sum + it.totalPurchasePrice, 0)
      .toFixed(2)
  );
  const totalGst = Number(
    preparedItems
      .reduce(
        (sum, it) => sum + it.cgstAmount + it.sgstAmount + it.igstAmount,
        0
      )
      .toFixed(2)
  );

  return {
    shopId: params.targetShopId,
    organizationId: params.organizationId,
    vendorId: resolvedVendorId,
    vendorName: resolvedVendorName || "Unknown Vendor",
    vendorGstin: resolvedGstin,
    isNewVendor,
    invoiceNumber:
      params.overrides?.invoiceNumber?.trim() ||
      params.extractedBill.invoiceNumber?.trim() ||
      `PO-${Date.now().toString().slice(-6)}`,
    invoiceDate:
      params.overrides?.invoiceDate?.trim() ||
      params.extractedBill.invoiceDate?.trim() ||
      new Date().toISOString().slice(0, 10),
    taxType,
    taxRule,
    uniquePerUnitEnabled: Boolean(seeds.uniqueBarcodePerUnit),
    totalAmount,
    totalGst,
    items: preparedItems,
    warnings,
  };
}
