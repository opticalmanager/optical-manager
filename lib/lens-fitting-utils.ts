import { resolveOpticalCategory } from "./optical-category-resolver";

export interface LensDetectableSku {
  description?: string | null;
  category?: string | null;
  quantity?: number | null;
  sku?: string | null;
  brand?: string | null;
}

export interface LensFittingStageInput {
  isOrdered?: boolean;
  isReceived?: boolean;
  isQcDone?: boolean;
  isReady?: boolean;
  isDelivered?: boolean;
  isCancelled?: boolean;
  isReturned?: boolean;
  isDamaged?: boolean;
}

export interface LensFittingStageMeta {
  label: string;
  tone: "emerald" | "blue" | "indigo" | "amber" | "rose" | "slate";
}

const OPHTHALMIC_LENS_KEYWORD_REGEX =
  /\b(1\.50|1\.56|1\.59|1\.60|1\.61|1\.67|1\.74|sv|fsv|bf|bifocal|prog|progressive|pal|single\s*vision|cr-?39|polycarbonate|trivex|anti[-\s]?glare|anti[-\s]?reflective|crizal|varilux|zeiss|essilor|kodak|rodenstock|hoya|bluecut|blue\s*cut|blueknot|hmc|arc|dvp|clear\s*hc|photochromic|photofusion|transitions|trans)\b/i;

/**
 * Determines whether a single billed SKU / line item is a spectacle/ophthalmic lens
 * requiring or supporting optical lens fitting (excludes frames, sunglasses, solutions, accessories).
 */
export function isLensLineItem(item: LensDetectableSku): boolean {
  const cat = resolveOpticalCategory(item.category, item.description);
  if (cat.code === "LENS") return true;

  // Exclude explicit non-lens optical categories
  if (
    cat.code === "FRAME" ||
    cat.code === "SUNGLASSES" ||
    cat.code === "SOLUTION" ||
    cat.code === "ACCESSORY"
  ) {
    return false;
  }

  const desc = (item.description || "").trim();
  if (!desc) return false;
  if (/solution|cleaner|wipes|case|cord|chain|frame|sunglass/i.test(desc)) {
    return false;
  }

  return OPHTHALMIC_LENS_KEYWORD_REGEX.test(desc);
}

/**
 * Returns true if an order / invoice includes at least one lens line item
 * (or its category summary explicitly references lens fitting).
 */
export function hasLensProductInOrder(
  skus: LensDetectableSku[] | null | undefined,
  categoryText?: string | null
): boolean {
  if (Array.isArray(skus) && skus.some(isLensLineItem)) {
    return true;
  }
  if (typeof categoryText === "string" && categoryText.trim()) {
    const lower = categoryText.toLowerCase();
    if (
      (lower.includes("lens") && !lower.includes("contact lens") && !lower.includes("solution")) ||
      lower.includes("spectacle")
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Derives a compact human-readable status pill for Quick Action & Orders table badges.
 */
export function deriveLensFittingStageMeta(
  fitting: LensFittingStageInput | null | undefined
): LensFittingStageMeta {
  if (!fitting) {
    return { label: "Not Started", tone: "slate" };
  }
  if (fitting.isCancelled) return { label: "Cancelled", tone: "rose" };
  if (fitting.isDamaged) return { label: "Damaged", tone: "rose" };
  if (fitting.isReturned) return { label: "Returned", tone: "amber" };
  if (fitting.isDelivered) return { label: "Delivered", tone: "emerald" };
  if (fitting.isReady) return { label: "Fitting Ready", tone: "emerald" };
  if (fitting.isQcDone) return { label: "QC Passed", tone: "indigo" };
  if (fitting.isReceived) return { label: "Lab Received", tone: "blue" };
  if (fitting.isOrdered) return { label: "Ordered to Lab", tone: "amber" };
  return { label: "Draft Saved", tone: "slate" };
}

/**
 * Extracts a clean Brand + Description pair for pre-populating fitting ledger rows
 * from Drishti/Optical Manager invoice item descriptions (e.g. "ESSILOR - 1.59 D HMC").
 */
export function extractLensBrandAndDesc(
  description: string,
  explicitBrand?: string | null
): { brand: string; description: string } {
  const cleanBrand = (explicitBrand || "").trim();
  const cleanDesc = (description || "").trim();
  if (cleanBrand) {
    const prefix = `${cleanBrand} - `;
    const stripped = cleanDesc.toUpperCase().startsWith(prefix.toUpperCase())
      ? cleanDesc.slice(prefix.length).trim()
      : cleanDesc;
    return { brand: cleanBrand, description: stripped || cleanDesc };
  }

  const dashIdx = cleanDesc.indexOf(" - ");
  if (dashIdx > 0 && dashIdx <= 28) {
    return {
      brand: cleanDesc.slice(0, dashIdx).trim(),
      description: cleanDesc.slice(dashIdx + 3).trim() || cleanDesc,
    };
  }

  return { brand: "", description: cleanDesc };
}

/**
 * Computes total quantity and total fitting/lab amount cleanly across fitting ledger rows.
 */
export function computeLensFittingTotals(
  items: Array<{ rate: number; quantity: number; isReturned?: boolean }>
): { totalQuantity: number; totalAmount: number } {
  let totalQuantity = 0;
  let totalAmount = 0;
  for (const row of items) {
    const qty = Math.max(0, Math.round(Number(row.quantity) || 0));
    const rate = Math.max(0, Number(row.rate) || 0);
    if (qty <= 0) continue;
    totalQuantity += qty;
    if (!row.isReturned) {
      totalAmount += Number((rate * qty).toFixed(2));
    }
  }
  return {
    totalQuantity,
    totalAmount: Number(totalAmount.toFixed(2)),
  };
}
