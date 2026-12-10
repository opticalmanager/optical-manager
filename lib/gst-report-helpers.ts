import { isValidGSTIN, normalizeGSTIN } from "./gst-utils";

const PLACEHOLDER_GSTIN_VALUES = new Set([
  "",
  "URP",
  "UNREGISTERED",
  "NA",
  "N/A",
  "NONE",
  "NIL",
  "NULL",
  "0",
]);

export interface GSTCustomerClassification {
  normalizedGstin: string;
  hasGstin: boolean;
  isGstinValid: boolean;
  isB2B: boolean;
  isInvalidGstin: boolean;
}

/**
 * Classifies an invoice customer as B2B vs B2C.
 *
 * Any non-placeholder GSTIN entered on a customer classifies the invoice as B2B
 * so B2B customers with minor GSTIN format typos never leak into B2C reports.
 * `isInvalidGstin` remains true when a provided GSTIN fails statutory format validation,
 * allowing CA compliance alerts to surface it for correction.
 */
export function classifyGSTCustomer(
  rawGstin?: string | null
): GSTCustomerClassification {
  const trimmed = (rawGstin || "").trim();
  const normalizedGstin = normalizeGSTIN(trimmed);
  const upperRaw = trimmed.toUpperCase();

  const hasGstin =
    normalizedGstin.length > 0 &&
    !PLACEHOLDER_GSTIN_VALUES.has(normalizedGstin) &&
    !PLACEHOLDER_GSTIN_VALUES.has(upperRaw);

  const isGstinValid = hasGstin && isValidGSTIN(trimmed);

  return {
    normalizedGstin: hasGstin ? normalizedGstin : "",
    hasGstin,
    isGstinValid,
    isB2B: hasGstin,
    isInvalidGstin: hasGstin && !isGstinValid,
  };
}

const STANDARD_CATEGORY_LABELS: Record<string, string> = {
  FRAME: "Frame",
  FRAMES: "Frame",
  LENS: "Lens",
  LENSES: "Lens",
  CONTACT_LENS: "Contact Lens",
  CONTACT_LENSES: "Contact Lens",
  ACCESSORY: "Accessory",
  ACCESSORIES: "Accessory",
  SOLUTION: "Solution",
  SOLUTIONS: "Solution",
  SUNGLASSES: "Sunglasses",
  SUNGLASS: "Sunglasses",
};

/**
 * Resolves a human-readable product category for GST/Excel line-item reporting.
 * Uses the inventory category when linked, and falls back to HSN / description
 * heuristics for custom or non-inventory line items.
 */
export function formatReportItemCategory(
  rawCategory?: string | null,
  description?: string | null,
  hsnCode?: string | null
): string {
  const cleanCat = (rawCategory || "").trim();
  if (cleanCat) {
    const upper = cleanCat.toUpperCase();
    if (STANDARD_CATEGORY_LABELS[upper]) {
      return STANDARD_CATEGORY_LABELS[upper];
    }
    return cleanCat
      .replace(/[_-]+/g, " ")
      .toLowerCase()
      .replace(/\b\w/g, (ch) => ch.toUpperCase());
  }

  const hsn = (hsnCode || "").trim();
  const desc = (description || "").toLowerCase();

  if (hsn.startsWith("90013") || desc.includes("contact lens")) {
    return "Contact Lens";
  }
  if (hsn.startsWith("9001") || desc.includes("lens")) {
    return "Lens";
  }
  if (hsn.startsWith("9003") || desc.includes("frame")) {
    return "Frame";
  }
  if (hsn.startsWith("9004") || desc.includes("sunglass") || desc.includes("goggle")) {
    return "Sunglasses";
  }
  if (desc.includes("solution")) {
    return "Solution";
  }
  if (desc.includes("case") || desc.includes("cloth") || desc.includes("cleaner") || desc.includes("spray")) {
    return "Accessory";
  }
  if (desc.includes("fitting") || desc.includes("repair") || desc.includes("service") || desc.includes("consultation")) {
    return "Service / Custom";
  }

  return "Custom / Uncategorized";
}

export interface GSTInvoiceLineItem {
  description: string;
  category: string;
  hsnCode: string;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
  taxableValue: number;
  gstRatePercent: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTax: number;
  lineTotal: number;
}

export function summarizeInvoiceLineItems(items: GSTInvoiceLineItem[]): {
  productsSummary: string;
  categoriesSummary: string;
  hsnSummary: string;
} {
  if (!items || items.length === 0) {
    return {
      productsSummary: "—",
      categoriesSummary: "—",
      hsnSummary: "N/A",
    };
  }

  const productsSummary = items
    .map((it) => `${it.description} (x${it.quantity})`)
    .join(", ");

  const uniqueCategories = Array.from(
    new Set(items.map((it) => it.category).filter(Boolean))
  );
  const categoriesSummary =
    uniqueCategories.length > 0 ? uniqueCategories.join(", ") : "—";

  const uniqueHsn = Array.from(
    new Set(
      items
        .map((it) => it.hsnCode)
        .filter((h) => Boolean(h) && h !== "N/A")
    )
  );
  const hsnSummary = uniqueHsn.length > 0 ? uniqueHsn.join(", ") : "N/A";

  return {
    productsSummary,
    categoriesSummary,
    hsnSummary,
  };
}
