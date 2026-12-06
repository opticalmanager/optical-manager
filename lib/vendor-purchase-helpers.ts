import { extractGSTINMetadata, isValidGSTIN } from "@/utils/gstin";
import type { VendorCategory } from "@/db/schema/vendors";

/**
 * Matches either:
 *  - Indian 10-digit mobile starting 6–9 (optional +91 / leading 0)
 *  - Indian STD landline (0 + 2–4 digit STD code + optional dash + 6–8 digit number, total 10–12 digits)
 */
export const VENDOR_PHONE_REGEX = /^(?:(?:\+?91|0)?[6-9]\d{9}|0\d{2,4}[-]?\d{6,8})$/;
export const EMAIL_FORMAT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const GSTIN_FORMAT_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/i;

export interface ParsedVendorPhone {
  primary: string | null;
  secondaryNote: string | null;
  isValid: boolean;
}

/**
 * Sanitizes Indian vendor phone inputs supporting both 10-digit mobiles and STD landlines
 * (including Drishti multi-number exports like "0120-2533669/70" or "98100 12345").
 */
export function normalizeVendorPhone(raw?: string | null): ParsedVendorPhone {
  if (!raw) return { primary: null, secondaryNote: null, isValid: true };
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed === "-" || trimmed === "0") {
    return { primary: null, secondaryNote: null, isValid: true };
  }

  // Handle slash/comma separated multiple numbers like "0120-2533669/70" or "9811..., 9810..."
  const firstSegment = trimmed.split(/[/,&]/)[0]?.trim() || trimmed;
  const hasMultiple = firstSegment !== trimmed;

  const digits = firstSegment.replace(/\D/g, "");
  // Strip 91 country code if 12 digits starting with 91 + mobile
  const normalizedDigits =
    digits.length === 12 && digits.startsWith("91") && /^[6-9]/.test(digits.slice(2))
      ? digits.slice(2)
      : digits.length === 11 && digits.startsWith("0") && /^[6-9]/.test(digits.slice(1))
        ? digits.slice(1)
        : digits;

  if (/^[6-9]\d{9}$/.test(normalizedDigits)) {
    return {
      primary: normalizedDigits,
      secondaryNote: hasMultiple ? trimmed : null,
      isValid: true,
    };
  }

  // Indian STD Landline (starts with 0, total 10-12 digits)
  if (/^0\d{9,11}$/.test(normalizedDigits)) {
    return {
      primary: normalizedDigits,
      secondaryNote: hasMultiple ? trimmed : null,
      isValid: true,
    };
  }

  // Fallback check against dash-separated landline
  const cleaned = firstSegment.replace(/\s+/g, "");
  if (VENDOR_PHONE_REGEX.test(cleaned)) {
    return {
      primary: normalizedDigits || cleaned,
      secondaryNote: hasMultiple ? trimmed : null,
      isValid: true,
    };
  }

  return {
    primary: null,
    secondaryNote: `Raw phone: ${trimmed}`,
    isValid: false,
  };
}

/**
 * Normalizes a vendor name into a punctuation/whitespace-insensitive canonical matching key.
 */
export function canonicalizeVendorMatchKey(name?: string | null): string {
  if (!name) return "";
  return String(name)
    .toUpperCase()
    .replace(/\bPVT\.?\s*L\.?\s*T\.?\s*D\.?\b/g, "PVT LTD")
    .replace(/\bPRIVATE\s+LIMITED\b/g, "PVT LTD")
    .replace(/\bL\.?\s*L\.?\s*P\.?\b/g, "LLP")
    .replace(/\bCO\.?\s*PVT\.?\s*LTD\.?\b/g, "CO PVT LTD")
    .replace(/META-PLAST/g, "METAPLAST")
    .replace(/[.,()\-_/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Maps Drishti item categories or purchase detail item labels to system VendorCategory.
 */
export function resolveVendorCategoryFromItems(itemLabels: Iterable<string>): VendorCategory {
  const counts = new Map<VendorCategory, number>();
  const add = (cat: VendorCategory, w = 1) => counts.set(cat, (counts.get(cat) || 0) + w);

  for (const raw of itemLabels) {
    const label = String(raw || "").toUpperCase().trim();
    if (!label || label === "-") continue;
    if (label.includes("CONTACT") || label === "CL" || label === "CONTACT_LENS") {
      add("CONTACT_LENSES");
    } else if (label.includes("LENS") || label === "L") {
      add("LENSES");
    } else if (label.includes("FRAME") || label.includes("SUNGLASS")) {
      add("FRAMES");
    } else if (
      label.includes("SOL") ||
      label.includes("ANTI FOG") ||
      label.includes("WIPES") ||
      label.includes("ACCESSOR") ||
      label.startsWith("ACE") ||
      label.includes("CORD") ||
      label.includes("CASE")
    ) {
      add("ACCESSORIES");
    }
  }

  if (counts.size === 0) return "GENERAL";
  if (counts.size >= 3) return "GENERAL";

  let best: VendorCategory = "GENERAL";
  let bestScore = 0;
  for (const [cat, score] of counts.entries()) {
    if (score > bestScore) {
      bestScore = score;
      best = cat;
    }
  }
  return best;
}

export interface DrishtiRawVendorRow {
  V_ID?: string;
  DATED?: string;
  V_NAME?: string;
  ADDRESS?: string;
  AREA?: string;
  CITY?: string;
  PINCODE?: string;
  PHONE?: string;
  MOBILE?: string;
  C_PERSON?: string;
  EMAIL?: string;
  ITEMS?: string;
}

export interface CleanDrishtiVendor {
  legacyVId: string | null;
  name: string;
  matchKey: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  panNumber: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  taxPreference: "CGST_SGST" | "IGST";
  notesParts: string[];
}

/**
 * Unshifts Drishti `VEN_LIST.csv` fields safely:
 * - Recovers emails stored inside `C_PERSON`
 * - Recovers GSTINs stored inside `EMAIL`
 * - Extracts taxPreference (`CGST_SGST` vs `IGST`) from `ITEMS`
 * - Derives PAN & State deterministically from GSTIN
 */
export function parseDrishtiVendorRow(row: DrishtiRawVendorRow): CleanDrishtiVendor | null {
  const name = (row.V_NAME || "").replace(/\s+/g, " ").trim();
  if (!name) return null;

  const notesParts: string[] = [];
  let contactPerson: string | null = null;
  let email: string | null = null;
  let gstin: string | null = null;

  const rawCPerson = (row.C_PERSON || "").trim();
  const rawEmail = (row.EMAIL || "").trim();

  if (rawCPerson && rawCPerson !== "-") {
    if (EMAIL_FORMAT_REGEX.test(rawCPerson)) {
      email = rawCPerson.toLowerCase();
    } else {
      contactPerson = rawCPerson;
    }
  }

  if (rawEmail && rawEmail !== "-") {
    const upperEmailCol = rawEmail.toUpperCase().replace(/\s+/g, "");
    if (GSTIN_FORMAT_REGEX.test(upperEmailCol)) {
      gstin = upperEmailCol;
    } else if (/^[0-9]{2}[A-Z0-9]{10,14}$/i.test(upperEmailCol)) {
      // Malformed / truncated GSTIN in Drishti (e.g. 14 chars): preserve in notes instead of corrupting GSTIN index
      notesParts.push(`Legacy raw GSTIN (unverified): ${upperEmailCol}`);
    } else if (EMAIL_FORMAT_REGEX.test(rawEmail) && !email) {
      email = rawEmail.toLowerCase();
    }
  }

  const gstMeta = gstin ? extractGSTINMetadata(gstin) : null;
  const panNumber = gstMeta?.pan ?? null;
  let state = gstMeta?.stateName ?? null;

  // Phone + Mobile resolution
  const mobParsed = normalizeVendorPhone(row.MOBILE);
  const phParsed = normalizeVendorPhone(row.PHONE);
  const phone = mobParsed.primary || phParsed.primary || null;
  if (mobParsed.primary && phParsed.primary && mobParsed.primary !== phParsed.primary) {
    notesParts.push(`Alt Phone: ${phParsed.primary}`);
  }
  if (mobParsed.secondaryNote) notesParts.push(mobParsed.secondaryNote);
  else if (phParsed.secondaryNote) notesParts.push(phParsed.secondaryNote);

  // Clean Pincode (strict 6 digits)
  const pinDigits = (row.PINCODE || "").replace(/\D/g, "");
  const pincode = /^\d{6}$/.test(pinDigits) ? pinDigits : null;

  // Clean Address + Area + City
  const addrParts = [row.ADDRESS, row.AREA]
    .map((s) => (s || "").trim())
    .filter((s) => s && s !== "-");
  const address = addrParts.length > 0 ? [...new Set(addrParts)].join(", ") : null;

  let city = (row.CITY || "").trim();
  if (!city || city === "-") city = (row.AREA || "").trim();
  const cleanCity = city && city !== "-" ? city.slice(0, 100) : null;

  if (!state && cleanCity) {
    const upCity = cleanCity.toUpperCase();
    if (upCity.includes("DELHI")) state = "Delhi";
    else if (upCity.includes("NOIDA") || upCity.includes("GHAZIABAD") || upCity.includes("UP")) {
      state = "Uttar Pradesh";
    } else if (upCity.includes("MUMBAI") || upCity.includes("MAHARASHTRA")) {
      state = "Maharashtra";
    } else if (upCity.includes("KOLKATA") || upCity.includes("WEST BENGAL")) {
      state = "West Bengal";
    } else if (upCity.includes("GURGAON") || upCity.includes("GURUGRAM") || upCity.includes("HARYANA")) {
      state = "Haryana";
    }
  }

  const rawTaxCol = (row.ITEMS || "").toUpperCase().trim();
  const taxPreference: "CGST_SGST" | "IGST" = rawTaxCol.includes("IGST") ? "IGST" : "CGST_SGST";

  return {
    legacyVId: (row.V_ID || "").trim() || null,
    name,
    matchKey: canonicalizeVendorMatchKey(name),
    contactPerson,
    phone,
    email,
    gstin: gstin && isValidGSTIN(gstin) ? gstin : gstin, // format-valid GSTIN stored cleanly
    panNumber,
    address,
    city: cleanCity,
    state,
    pincode,
    taxPreference,
    notesParts,
  };
}

export interface PurchaseSummaryCalculationInput {
  quantity: number;
  unitPrice: number;
  basePrice: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalPurchasePrice: number;
}

export interface PurchaseSummaryCalculationResult {
  totalQuantity: number;
  totalUnitAmount: number;
  totalBasePrice: number;
  totalGstAmount: number;
  totalPurchase: number;
  totalNetPurchase: number;
}

/**
 * Single authoritative purchase order total calculator.
 * Fixes line multiplication (`* qty`) and avoids double-counting CGST+SGST together with IGST.
 */
export function calculatePurchaseOrderTotals(
  items: PurchaseSummaryCalculationInput[],
  taxType: string,
  roundOff = 0,
  billDiscountAmount = 0
): PurchaseSummaryCalculationResult {
  let totalQuantity = 0;
  let totalUnitAmount = 0;
  let totalBasePrice = 0;
  let totalGstAmount = 0;
  let totalPurchase = 0;

  const isIgst = String(taxType || "").toUpperCase() === "IGST";

  for (const item of items) {
    const q = Math.max(1, Math.round(Number(item.quantity) || 1));
    const up = Math.max(0, Number(item.unitPrice) || 0);
    const bp = Math.max(0, Number(item.basePrice) || up);
    const cg = Math.max(0, Number(item.cgstAmount) || 0);
    const sg = Math.max(0, Number(item.sgstAmount) || 0);
    const ig = Math.max(0, Number(item.igstAmount) || 0);
    const tp = Math.max(0, Number(item.totalPurchasePrice) || up * q);

    totalQuantity += q;
    totalUnitAmount += up * q;
    totalBasePrice += bp * q;
    totalGstAmount += isIgst ? ig : cg + sg;
    totalPurchase += tp;
  }

  const netBeforeRound = totalPurchase - Math.max(0, Number(billDiscountAmount) || 0);
  const totalNetPurchase = Number((netBeforeRound + (Number(roundOff) || 0)).toFixed(2));

  return {
    totalQuantity,
    totalUnitAmount: Number(totalUnitAmount.toFixed(2)),
    totalBasePrice: Number(totalBasePrice.toFixed(2)),
    totalGstAmount: Number(totalGstAmount.toFixed(2)),
    totalPurchase: Number(totalPurchase.toFixed(2)),
    totalNetPurchase: Math.max(0, totalNetPurchase),
  };
}

export interface DrishtiLineCalcInput {
  rate: number;
  qty: number;
  discount: number;
  pGst: number;
  gstAmountRaw: number;
  netTotalRaw: number;
  taxRule: "INCLUDE" | "EXCLUDE";
  taxType: "IGST" | "SGST_CGST";
}

export interface ReconstructedPurchaseLine {
  quantity: number;
  unitPrice: number;
  basePrice: number;
  purchasePrice: number;
  discountAmount: number;
  discountPercent: number;
  gstPercent: number;
  cgstPercent: number;
  cgstAmount: number;
  sgstPercent: number;
  sgstAmount: number;
  igstPercent: number;
  igstAmount: number;
  totalPurchasePrice: number;
}

/**
 * Reconstructs unit base price, tax components, and line purchase total accurately
 * from Drishti `tblPurchaseDetails` rows (`TAXIE='I'` vs `'E'`), preserving exact invoice rupees.
 */
export function reconstructDrishtiPurchaseLine(input: DrishtiLineCalcInput): ReconstructedPurchaseLine {
  const qty = Math.max(1, Math.round(Number(input.qty) || 1));
  const discountAmount = Math.max(0, Number(input.discount) || 0);
  const netTotalRaw = Math.max(0, Number(input.netTotalRaw) || 0);
  const gstAmountRaw = Math.max(0, Number(input.gstAmountRaw) || 0);

  let totalBaseLine = 0;
  let totalPurchasePrice = 0;
  let lineGst = gstAmountRaw;

  if (input.taxRule === "INCLUDE") {
    // In inclusive bills (`TAXIE = 'I'`), `NetTotal` already includes `GST`
    totalPurchasePrice = netTotalRaw;
    if (lineGst <= 0 && input.pGst > 0 && netTotalRaw > 0) {
      lineGst = netTotalRaw - netTotalRaw / (1 + input.pGst / 100);
    }
    totalBaseLine = Math.max(0, totalPurchasePrice - lineGst);
  } else {
    // In exclusive bills (`TAXIE = 'E'`), `NetTotal` is taxable base, `GrandTotal = NetTotal + GST`
    totalBaseLine = netTotalRaw;
    if (lineGst <= 0 && input.pGst > 0 && totalBaseLine > 0) {
      lineGst = totalBaseLine * (input.pGst / 100);
    }
    totalPurchasePrice = totalBaseLine + lineGst;
  }

  const effectiveGstPercent =
    totalBaseLine > 0.01 && lineGst > 0
      ? Number(((lineGst / totalBaseLine) * 100).toFixed(2))
      : Math.max(0, Number(input.pGst) || 0);

  const unitBase = Number((totalBaseLine / qty).toFixed(2));
  const unitPurchase = Number((totalPurchasePrice / qty).toFixed(2));
  const grossBeforeDiscount = Number((totalBaseLine + discountAmount).toFixed(2));
  const discountPercent =
    grossBeforeDiscount > 0 && discountAmount > 0
      ? Number(((discountAmount / grossBeforeDiscount) * 100).toFixed(2))
      : 0;

  let cgstPercent = 0;
  let cgstAmount = 0;
  let sgstPercent = 0;
  let sgstAmount = 0;
  let igstPercent = 0;
  let igstAmount = 0;

  if (input.taxType === "IGST") {
    igstPercent = effectiveGstPercent;
    igstAmount = Number(lineGst.toFixed(2));
  } else {
    const halfPct = Number((effectiveGstPercent / 2).toFixed(2));
    const halfAmt = Number((lineGst / 2).toFixed(2));
    cgstPercent = halfPct;
    cgstAmount = halfAmt;
    sgstPercent = halfPct;
    sgstAmount = Number((lineGst - halfAmt).toFixed(2));
  }

  return {
    quantity: qty,
    unitPrice: unitPurchase,
    basePrice: unitBase,
    purchasePrice: unitPurchase,
    discountAmount: Number(discountAmount.toFixed(2)),
    discountPercent,
    gstPercent: effectiveGstPercent,
    cgstPercent,
    cgstAmount,
    sgstPercent,
    sgstAmount,
    igstPercent,
    igstAmount,
    totalPurchasePrice: Number(totalPurchasePrice.toFixed(2)),
  };
}
