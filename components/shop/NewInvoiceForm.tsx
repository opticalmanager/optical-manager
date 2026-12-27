"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import {
  calculateAgeFromDOB,
  calculateDOBFromAge,
  formatDiopterValue,
  formatAxisValue,
  SPH_OPTIONS,
  CYL_OPTIONS,
  AXIS_OPTIONS,
  DISTANCE_VN_OPTIONS,
  NEAR_VN_OPTIONS,
  ADD_OPTIONS,
} from "@/utils/optometry";
import {
  registerPatientAndInvoiceAction,
  getNextRegistrationIdAction,
  getPatientDetailsAction,
  getClinicalSuggestionsAction,
} from "@/actions/patient.actions";
import { getOrganizationCategoriesAction } from "@/actions/category.actions";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ClinicalAutocompleteInput } from "@/components/ui/ClinicalAutocompleteInput";
import {
  ClinicalPrescriptionCard,
  emptyClinicalEyeValues,
  hasModeClinicalValues,
  examGroupToMultiModeState,
  prescriptionRowToClinicalValues,
  buildMultiModeRxSubmission,
  type MultiModePrescriptionState,
} from "./ClinicalPrescriptionCard";
import {
  groupPrescriptionsByExamVisit,
  normalizeRxTypeCode,
  type ExamPrescriptionGroup,
} from "@/lib/prescription-helpers";
import { useOffline } from "@/components/providers/OfflineProvider";
import { handleEnterKeyNavigation } from "@/utils/form-navigation";
import { validateInvoiceCustomerPhone } from "@/lib/invoice-customer-policy";
import {
  searchCustomersOffline,
  searchInventoryOffline,
  getCustomerByIdOffline,
} from "@/lib/offline/search";
import { enqueueOfflineInvoice } from "@/lib/offline/invoice-queue";
import { offlineDB } from "@/lib/offline/db";
import { parseShopSettings, resolveShopTaxRule } from "@/utils/shop-settings";
import {
  cleanProductToken,
  computeLineDisplayPrice,
  ensureTrailingBlankRow,
  formatInvoiceProductDescription,
  isLineItemFilled,
  isPairPricedOpticalCategory,
  normalizeCloudInventoryRecord,
  rankProductSuggestions,
  resolveProductSearchDisplayToken,
  resolveSmartOpticalPricing,
  resolveUnitPriceFromLinePrice,
  roundUpToNearestRupee,
  shouldDefaultToPairQuantity,
} from "@/lib/invoice-product-helpers";
import {
  isExemptCustomLensCategory,
  validateOrderItemAgainstInventoryPolicy,
  validateFirstColumnProductIdentifier,
} from "@/lib/order-inventory-policy";
import {
  shopScopeKey,
  saveClientUiPreference,
  readClientUiPreference,
} from "@/lib/ui-preferences";
import {
  safeParseDate,
  safeToISODate,
  safeToISOTimestamp,
  safeFormatDateLocale,
} from "@/lib/invoice-helpers";
import {
  ChevronDown,
  ReceiptText,
  RotateCcw,
  Search,
  Plus,
  Trash2,
  DollarSign,
  Smartphone,
  CreditCard,
  Barcode,
  UserCheck,
  Wallet,
  Calendar,
  User,
  Phone,
  Mail,
  MapPin,
  Building,
  Copy,
  ShoppingCart,
  FileText,
  Save,
  X,
  Loader2,
  Check,
  Briefcase,
  Landmark,
  Eye,
  Tag,
  Sparkles,
} from "lucide-react";
import { verifyGstinAction, checkGstAutofetchStatusAction } from "@/actions/gst-lookup.actions";
import { INDIAN_STATES, GSTIN_STATE_MAP, getStateFromGSTIN, isValidGSTINChecksum, normalizeGSTIN } from "@/utils/gstin";

interface PastRxGroup {
  id: string;
  date: string;
  doctor: string;
  rxNumber: string;
  lensType: string;
  distRx: any;
  nearRx: any;
  contactLensRx?: any;
  examGroup?: ExamPrescriptionGroup;
  label: string;
  shortLabel?: string;
}

const formatRxDate = (dateVal: string | Date | null | undefined) => {
  return safeFormatDateLocale(dateVal, "Unknown Date");
};


/**
 * Returns true only if customer state is present, shop state is present, and they differ.
 * If customer state is missing/empty, or same as store state, defaults to false (Intra-State: CGST + SGST).
 */
function checkIsInterState(customerState: string, storeState: string): boolean {
  if (!customerState || !customerState.trim()) {
    return false;
  }
  if (!storeState || !storeState.trim()) {
    return false;
  }
  return customerState.trim().toLowerCase() !== storeState.trim().toLowerCase();
}

const DEFAULT_CATEGORIES = [
  { id: "cat-frames", name: "Frames", code: "FRAME", cgstPercent: "6.00", sgstPercent: "6.00", igstPercent: "12.00", hsnCode: "9003" },
  { id: "cat-sunglasses", name: "Sunglasses", code: "SUNGLASSES", cgstPercent: "9.00", sgstPercent: "9.00", igstPercent: "18.00", hsnCode: "9004" },
  { id: "cat-lenses", name: "Lenses", code: "LENS", cgstPercent: "6.00", sgstPercent: "6.00", igstPercent: "12.00", hsnCode: "9001" },
  { id: "cat-contact-lenses", name: "Contact Lenses", code: "CONTACT_LENS", cgstPercent: "6.00", sgstPercent: "6.00", igstPercent: "12.00", hsnCode: "9001" },
  { id: "cat-accessories", name: "Accessories", code: "ACCESSORY", cgstPercent: "9.00", sgstPercent: "9.00", igstPercent: "18.00", hsnCode: "9003" },
  { id: "cat-solutions", name: "Solutions", code: "SOLUTION", cgstPercent: "9.00", sgstPercent: "9.00", igstPercent: "18.00", hsnCode: "3307" },
  { id: "cat-reading-glasses", name: "Reading Glasses", code: "READING_GLASSES", cgstPercent: "6.00", sgstPercent: "6.00", igstPercent: "12.00", hsnCode: "9004" },
  { id: "cat-general", name: "General", code: "GENERAL", cgstPercent: "0.00", sgstPercent: "0.00", igstPercent: "0.00", hsnCode: "" },
];

/**
 * Robust Category Resolver: Matches raw category against categoriesList by:
 * 1. Exact name or code match
 * 2. Singular/Plural stem match (e.g. FRAME <-> Frames, LENS <-> Lenses, ACCESSORY <-> Accessories)
 */
function findMatchingCategory(
  rawCat: string | null | undefined,
  categories: any[]
): any | null {
  if (!rawCat || !rawCat.trim() || !categories || categories.length === 0) return null;
  const clean = rawCat.trim().toLowerCase().replace(/[\s_-]+/g, "");

  // 1. Direct match on name or code
  const direct = categories.find((c) => {
    const cName = (c.name || "").toLowerCase().replace(/[\s_-]+/g, "");
    const cCode = (c.code || "").toLowerCase().replace(/[\s_-]+/g, "");
    return cName === clean || cCode === clean;
  });
  if (direct) return direct;

  // 2. Singular/Plural stem matching
  const stem = (str: string) => {
    if (str.endsWith("ies")) return str.slice(0, -3) + "y";
    if (str.endsWith("es")) return str.slice(0, -2);
    if (str.endsWith("s")) return str.slice(0, -1);
    return str;
  };
  const cleanStem = stem(clean);

  const stemmedMatch = categories.find((c) => {
    const cNameClean = (c.name || "").toLowerCase().replace(/[\s_-]+/g, "");
    const cCodeClean = (c.code || "").toLowerCase().replace(/[\s_-]+/g, "");
    const cNameStem = stem(cNameClean);
    const cCodeStem = stem(cCodeClean);
    return (
      cNameStem === cleanStem ||
      cCodeStem === cleanStem ||
      cNameClean.includes(cleanStem) ||
      cleanStem.includes(cNameClean) ||
      cCodeClean.includes(cleanStem) ||
      cleanStem.includes(cCodeClean)
    );
  });
  if (stemmedMatch) return stemmedMatch;

  return null;
}

/**
 * Returns canonical display name of category for seamless select binding.
 */
function resolveCanonicalCategoryName(
  rawCat: string | null | undefined,
  categories: any[]
): string {
  const matched = findMatchingCategory(rawCat, categories);
  if (matched) return matched.name;
  return rawCat && rawCat.trim() ? rawCat.trim() : (categories[0]?.name || "Frames");
}

/**
 * 2-Tier GST Rate Hierarchy Engine:
 * Priority 1: Check if product record has explicitly saved GST rates (> 0).
 * Priority 2: Fallback to product category's active saved GST rates from store settings / Category Master.
 * Automatically distributes into statutory CGST/SGST (intra-state) or IGST (inter-state).
 */
function resolveItemGstRates(
  product: any | null | undefined,
  categoryIdentifier: string | null | undefined,
  categories: any[],
  isInterState: boolean
): {
  cgstPercent: number;
  sgstPercent: number;
  igstPercent: number;
  totalGst: number;
  source: "PRODUCT" | "CATEGORY";
} {
  // 1. Check if product record has explicitly saved GST rates
  if (product) {
    const rawCgst = product.cgstPercent !== null && product.cgstPercent !== undefined ? parseFloat(String(product.cgstPercent)) : null;
    const rawSgst = product.sgstPercent !== null && product.sgstPercent !== undefined ? parseFloat(String(product.sgstPercent)) : null;
    const rawIgst = product.igstPercent !== null && product.igstPercent !== undefined ? parseFloat(String(product.igstPercent)) : null;

    const hasExplicitGst =
      (rawCgst !== null && !isNaN(rawCgst) && rawCgst > 0) ||
      (rawSgst !== null && !isNaN(rawSgst) && rawSgst > 0) ||
      (rawIgst !== null && !isNaN(rawIgst) && rawIgst > 0);

    if (hasExplicitGst) {
      const totalGst = rawIgst && rawIgst > 0 ? rawIgst : Number(((rawCgst || 0) + (rawSgst || 0)).toFixed(2));
      if (isInterState) {
        return {
          cgstPercent: 0,
          sgstPercent: 0,
          igstPercent: totalGst,
          totalGst,
          source: "PRODUCT",
        };
      } else {
        const half = Number((totalGst / 2).toFixed(2));
        const cgst = rawCgst !== null && rawCgst > 0 ? rawCgst : half;
        const sgst = rawSgst !== null && rawSgst > 0 ? rawSgst : half;
        return {
          cgstPercent: cgst,
          sgstPercent: sgst,
          igstPercent: 0,
          totalGst,
          source: "PRODUCT",
        };
      }
    }
  }

  // 2. Fall back to category's active saved GST rates from settings
  const catObj = findMatchingCategory(categoryIdentifier || product?.category || "Frames", categories) || categories[0];
  if (catObj) {
    const catCgst = parseFloat(String(catObj.cgstPercent)) || 0;
    const catSgst = parseFloat(String(catObj.sgstPercent)) || 0;
    const catIgst = parseFloat(String(catObj.igstPercent)) || Number((catCgst + catSgst).toFixed(2));
    const totalGst = catIgst > 0 ? catIgst : Number((catCgst + catSgst).toFixed(2));

    if (isInterState) {
      return {
        cgstPercent: 0,
        sgstPercent: 0,
        igstPercent: totalGst,
        totalGst,
        source: "CATEGORY",
      };
    } else {
      const half = Number((totalGst / 2).toFixed(2));
      const cgst = catCgst > 0 ? catCgst : half;
      const sgst = catSgst > 0 ? catSgst : half;
      return {
        cgstPercent: cgst,
        sgstPercent: sgst,
        igstPercent: 0,
        totalGst,
        source: "CATEGORY",
      };
    }
  }

  return {
    cgstPercent: 0,
    sgstPercent: 0,
    igstPercent: 0,
    totalGst: 0,
    source: "CATEGORY",
  };
}

interface LineItem {
  inventoryId: string | null;
  description: string;
  category: string;
  barcode: string;
  productCode: string;
  sku: string;
  quantity: number | "";
  unitPrice: number;
  sellingPrice?: number;
  discountPercent: number;
  discountAmount: number;
  cgstPercent: number;
  cgstAmount: number;
  sgstPercent: number;
  sgstAmount: number;
  igstPercent: number;
  igstAmount: number;
  taxableSubtotal: number;
  rowTotal: number;
  maxQty: number;
  allowNegativeStock?: boolean;
  pricingMode?: "exclusive" | "inclusive";

  // Autocomplete states per row item
  searchQuery: string;
  suggestions: any[];
  showDropdown: boolean;
  isSearching: boolean;
}

/**
 * Splits a total tax amount into statutory CGST/SGST (intra-state) or IGST (inter-state),
 * guaranteeing cgst + sgst + igst === totalTax with zero rounding drift.
 */
function splitGstAmount(
  totalTax: number,
  cgstPct: number,
  sgstPct: number,
  igstPct: number,
  isInterState: boolean
): { cgstAmount: number; sgstAmount: number; igstAmount: number } {
  if (totalTax <= 0) return { cgstAmount: 0, sgstAmount: 0, igstAmount: 0 };
  if (isInterState || (igstPct > 0 && cgstPct === 0 && sgstPct === 0)) {
    return { cgstAmount: 0, sgstAmount: 0, igstAmount: totalTax };
  }
  if (cgstPct > 0 || sgstPct > 0) {
    const combined = cgstPct + sgstPct;
    const ratio = cgstPct === sgstPct ? 0.5 : combined > 0 ? cgstPct / combined : 0.5;
    const cgstAmount = Number((totalTax * ratio).toFixed(2));
    const sgstAmount = Number((totalTax - cgstAmount).toFixed(2));
    return { cgstAmount, sgstAmount, igstAmount: 0 };
  }
  return { cgstAmount: 0, sgstAmount: 0, igstAmount: 0 };
}

/**
 * Unified line-item tax & pricing calculator supporting:
 * - INCLUDE: sellingPrice/MRP already includes GST (base price & GST are extracted inside total).
 * - EXCLUDE: sellingPrice/unitPrice is taxable base and GST is added on top.
 * - Direct rowTotal entry: reverse-calculates base price & GST from entered total.
 */
function recalculateInvoiceLineItem(
  item: LineItem,
  fields: Partial<LineItem>,
  taxRule: "EXCLUDE" | "INCLUDE",
  isInterState: boolean,
  categoriesList: { name: string; code?: string | null; cgstPercent?: string | number | null; sgstPercent?: string | number | null; igstPercent?: string | number | null }[]
): LineItem {
  const merged: LineItem = { ...item, ...fields };

  // If category changed without explicit tax rates, auto-fill GST rates from category settings
  if (
    fields.category !== undefined &&
    fields.cgstPercent === undefined &&
    fields.sgstPercent === undefined &&
    fields.igstPercent === undefined
  ) {
    const rates = resolveItemGstRates(null, fields.category, categoriesList, isInterState);
    merged.cgstPercent = rates.cgstPercent;
    merged.sgstPercent = rates.sgstPercent;
    merged.igstPercent = rates.igstPercent;
  }

  const rawQty = merged.quantity === "" || isNaN(merged.quantity as number) ? 0 : (merged.quantity as number);
  const effectiveQty = rawQty > 0 ? rawQty : 1;

  const cgstPct = Math.max(0, merged.cgstPercent || 0);
  const sgstPct = Math.max(0, merged.sgstPercent || 0);
  const igstPct = Math.max(0, merged.igstPercent || 0);
  const totalGstRate = Number((cgstPct + sgstPct + igstPct).toFixed(2));

  const isDirectRowTotalEdit =
    fields.rowTotal !== undefined &&
    fields.unitPrice === undefined &&
    fields.sellingPrice === undefined;

  let mode: "inclusive" | "exclusive" =
    taxRule === "INCLUDE" ? "inclusive" : item.pricingMode || "exclusive";
  if (isDirectRowTotalEdit) {
    mode = "inclusive";
  } else if (fields.unitPrice !== undefined && taxRule === "EXCLUDE") {
    mode = "exclusive";
  } else if (taxRule === "EXCLUDE" && fields.rowTotal === undefined && item.pricingMode !== "inclusive") {
    mode = "exclusive";
  }
  merged.pricingMode = mode;

  // 1. Direct rowTotal entry OR inclusive mode driven by existing non-zero rowTotal
  const hasExistingPrice = (merged.unitPrice || 0) > 0 || (merged.sellingPrice || 0) > 0;
  const shouldReverseFromRowTotal =
    isDirectRowTotalEdit ||
    (mode === "inclusive" &&
      taxRule === "EXCLUDE" &&
      ((merged.rowTotal || 0) > 0 || !hasExistingPrice) &&
      (fields.category !== undefined ||
        fields.cgstPercent !== undefined ||
        fields.sgstPercent !== undefined ||
        fields.igstPercent !== undefined));

  if (shouldReverseFromRowTotal) {
    const targetTotal =
      fields.rowTotal !== undefined ? Math.max(0, fields.rowTotal || 0) : Math.max(0, merged.rowTotal || 0);

    if (targetTotal === 0) {
      merged.taxableSubtotal = 0;
      merged.cgstAmount = 0;
      merged.sgstAmount = 0;
      merged.igstAmount = 0;
      merged.unitPrice = 0;
      merged.sellingPrice = 0;
      merged.discountAmount = 0;
      merged.discountPercent = 0;
      merged.rowTotal = 0;
      return merged;
    }

    const taxableSubtotal =
      totalGstRate > 0 ? Number((targetTotal / (1 + totalGstRate / 100)).toFixed(2)) : targetTotal;
    const totalTax = Number(Math.max(0, targetTotal - taxableSubtotal).toFixed(2));
    const split = splitGstAmount(totalTax, cgstPct, sgstPct, igstPct, isInterState);

    const existingSelling = Math.max(0, item.sellingPrice ?? 0);
    const existingUnit = Math.max(0, item.unitPrice ?? 0);
    const enteredGrossInc = Number((effectiveQty * existingSelling).toFixed(2));
    const enteredLineSub = Number((effectiveQty * existingUnit).toFixed(2));

    if (taxRule === "INCLUDE" && existingSelling > 0 && targetTotal <= enteredGrossInc) {
      // Preserve the user's entered MRP/sellingPrice and absorb any total adjustment into discount
      const undiscountedBase =
        totalGstRate > 0 ? Number((enteredGrossInc / (1 + totalGstRate / 100)).toFixed(2)) : enteredGrossInc;
      const discInclusive = Number(Math.max(0, enteredGrossInc - targetTotal).toFixed(2));
      merged.sellingPrice = existingSelling;
      merged.unitPrice = Number((undiscountedBase / effectiveQty).toFixed(2));
      merged.discountPercent =
        enteredGrossInc > 0 ? Number(Math.min(100, (discInclusive / enteredGrossInc) * 100).toFixed(2)) : 0;
      merged.discountAmount = Number(Math.max(0, undiscountedBase - taxableSubtotal).toFixed(2));
    } else if (taxRule === "EXCLUDE" && existingUnit > 0 && taxableSubtotal <= enteredLineSub) {
      // Preserve the user's entered base unitPrice and absorb any total adjustment into discount
      const discAmt = Number(Math.max(0, enteredLineSub - taxableSubtotal).toFixed(2));
      merged.unitPrice = existingUnit;
      merged.sellingPrice = existingUnit;
      merged.discountAmount = discAmt;
      merged.discountPercent =
        enteredLineSub > 0 ? Number(Math.min(100, (discAmt / enteredLineSub) * 100).toFixed(2)) : 0;
    } else if (merged.discountPercent > 0 && merged.discountPercent < 100) {
      const undiscountedSubtotal = Number((taxableSubtotal / (1 - merged.discountPercent / 100)).toFixed(2));
      merged.unitPrice = Number((undiscountedSubtotal / effectiveQty).toFixed(2));
      merged.discountAmount = Number(Math.max(0, undiscountedSubtotal - taxableSubtotal).toFixed(2));
      const grossInc = Number((targetTotal / (1 - merged.discountPercent / 100)).toFixed(2));
      merged.sellingPrice = Number((grossInc / effectiveQty).toFixed(2));
    } else {
      const discAmt = Math.max(0, merged.discountAmount || 0);
      const undiscountedSubtotal = taxableSubtotal + discAmt;
      merged.unitPrice = Number((undiscountedSubtotal / effectiveQty).toFixed(2));
      merged.discountPercent =
        undiscountedSubtotal > 0 && discAmt > 0
          ? Number(Math.min(100, (discAmt / undiscountedSubtotal) * 100).toFixed(2))
          : 0;
      merged.sellingPrice = Number((targetTotal / effectiveQty).toFixed(2));
    }

    merged.taxableSubtotal = taxableSubtotal;
    merged.cgstAmount = split.cgstAmount;
    merged.sgstAmount = split.sgstAmount;
    merged.igstAmount = split.igstAmount;
    merged.rowTotal = targetTotal;
    return merged;
  }

  // 2. GST Included mode (sellingPrice / MRP already includes GST -> do NOT add GST on top)
  if (taxRule === "INCLUDE") {
    const enteredSelling =
      fields.sellingPrice !== undefined
        ? Math.max(0, fields.sellingPrice || 0)
        : fields.unitPrice !== undefined
        ? Math.max(0, fields.unitPrice || 0)
        : merged.sellingPrice ?? merged.unitPrice ?? 0;

    merged.sellingPrice = enteredSelling;
    const grossInclusive = Number((rawQty * enteredSelling).toFixed(2));

    let discInclusive = 0;
    let discPct = 0;
    if (fields.discountAmount !== undefined) {
      const rawAmt = Math.max(0, fields.discountAmount || 0);
      discInclusive = grossInclusive > 0 ? Math.min(grossInclusive, rawAmt) : 0;
      discPct = grossInclusive > 0 ? Number(Math.min(100, (discInclusive / grossInclusive) * 100).toFixed(2)) : 0;
    } else {
      discPct = Math.min(100, Math.max(0, fields.discountPercent !== undefined ? fields.discountPercent : merged.discountPercent || 0));
      discInclusive = Number(((grossInclusive * discPct) / 100).toFixed(2));
    }

    const targetTotal = Number(Math.max(0, grossInclusive - discInclusive).toFixed(2));
    const taxableSubtotal =
      totalGstRate > 0 ? Number((targetTotal / (1 + totalGstRate / 100)).toFixed(2)) : targetTotal;
    const totalTax = Number(Math.max(0, targetTotal - taxableSubtotal).toFixed(2));
    const split = splitGstAmount(totalTax, cgstPct, sgstPct, igstPct, isInterState);

    const undiscountedBase =
      totalGstRate > 0 ? Number((grossInclusive / (1 + totalGstRate / 100)).toFixed(2)) : grossInclusive;
    merged.unitPrice = rawQty > 0 ? Number((undiscountedBase / rawQty).toFixed(2)) : enteredSelling;
    merged.discountPercent = discPct;
    merged.discountAmount = Number(Math.max(0, undiscountedBase - taxableSubtotal).toFixed(2));
    merged.taxableSubtotal = taxableSubtotal;
    merged.cgstAmount = split.cgstAmount;
    merged.sgstAmount = split.sgstAmount;
    merged.igstAmount = split.igstAmount;
    merged.rowTotal = targetTotal;
    return merged;
  }

  // 3. GST Excluded mode (forward calculation: unitPrice * qty + GST)
  const price =
    fields.unitPrice !== undefined
      ? Math.max(0, fields.unitPrice || 0)
      : fields.sellingPrice !== undefined
      ? Math.max(0, fields.sellingPrice || 0)
      : isNaN(merged.unitPrice)
      ? 0
      : merged.unitPrice;
  merged.unitPrice = price;
  merged.sellingPrice = price;

  const lineSubtotal = rawQty * price;
  if (fields.discountAmount !== undefined) {
    const rawAmt = Math.max(0, fields.discountAmount || 0);
    const discAmt = lineSubtotal > 0 ? Math.min(lineSubtotal, rawAmt) : rawAmt;
    merged.discountAmount = discAmt;
    merged.discountPercent = lineSubtotal > 0 ? Number(Math.min(100, (discAmt / lineSubtotal) * 100).toFixed(2)) : 0;
  } else {
    const discPct = Math.min(100, Math.max(0, fields.discountPercent !== undefined ? fields.discountPercent : merged.discountPercent || 0));
    merged.discountPercent = discPct;
    merged.discountAmount = Number(((lineSubtotal * discPct) / 100).toFixed(2));
  }

  merged.taxableSubtotal = Number(Math.max(0, lineSubtotal - merged.discountAmount).toFixed(2));

  if (fields.cgstAmount !== undefined) {
    const amt = Math.max(0, fields.cgstAmount || 0);
    merged.cgstAmount = amt;
    merged.cgstPercent = merged.taxableSubtotal > 0 ? Number(((amt / merged.taxableSubtotal) * 100).toFixed(2)) : 0;
  } else {
    const pct = Math.max(0, fields.cgstPercent !== undefined ? fields.cgstPercent : merged.cgstPercent || 0);
    merged.cgstPercent = pct;
    merged.cgstAmount = Number((merged.taxableSubtotal * (pct / 100)).toFixed(2));
  }

  if (fields.sgstAmount !== undefined) {
    const amt = Math.max(0, fields.sgstAmount || 0);
    merged.sgstAmount = amt;
    merged.sgstPercent = merged.taxableSubtotal > 0 ? Number(((amt / merged.taxableSubtotal) * 100).toFixed(2)) : 0;
  } else {
    const pct = Math.max(0, fields.sgstPercent !== undefined ? fields.sgstPercent : merged.sgstPercent || 0);
    merged.sgstPercent = pct;
    merged.sgstAmount = Number((merged.taxableSubtotal * (pct / 100)).toFixed(2));
  }

  if (fields.igstAmount !== undefined) {
    const amt = Math.max(0, fields.igstAmount || 0);
    merged.igstAmount = amt;
    merged.igstPercent = merged.taxableSubtotal > 0 ? Number(((amt / merged.taxableSubtotal) * 100).toFixed(2)) : 0;
  } else {
    const pct = Math.max(0, fields.igstPercent !== undefined ? fields.igstPercent : merged.igstPercent || 0);
    merged.igstPercent = pct;
    merged.igstAmount = Number((merged.taxableSubtotal * (pct / 100)).toFixed(2));
  }

  merged.rowTotal = Number(
    (merged.taxableSubtotal + merged.cgstAmount + merged.sgstAmount + merged.igstAmount).toFixed(2)
  );
  return merged;
}

function formatDateTimeLocal(d: Date | string = new Date()): string {
  const dateObj = safeParseDate(d) || new Date();
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, "0");
  const day = String(dateObj.getDate()).padStart(2, "0");
  const hours = String(dateObj.getHours()).padStart(2, "0");
  const minutes = String(dateObj.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

export function NewInvoiceForm({
  isGstAutofetchEnabled: initialGstAutofetchEnabled,
  initialTaxRule,
  allowCustomProductOrder = true,
  requireCustomerPhone = true,
  initialShopId,
}: {
  isGstAutofetchEnabled?: boolean;
  initialTaxRule?: "EXCLUDE" | "INCLUDE";
  allowCustomProductOrder?: boolean;
  requireCustomerPhone?: boolean;
  initialShopId?: string;
} = {}) {

  const router = useRouter();
  const { isOnline, shopId, activeShopId, isViewingOtherBranch, homeBranchName } = useOffline();
  const effectiveOnlineShopId = initialShopId || activeShopId || shopId || "";
  const [isPending, setIsPending] = useState(false);
  const [regId, setRegId] = useState("OP-2026-XXXX");

  // Inline Patient Auto-Suggest State
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [patientSuggestions, setPatientSuggestions] = useState<any[]>([]);
  const [activeSuggestField, setActiveSuggestField] = useState<"name" | "phone" | null>(null);
  const [isSearchingPatient, setIsSearchingPatient] = useState(false);
  const [highlightedSuggestIdx, setHighlightedSuggestIdx] = useState(-1);
  const isSelectingPatientRef = useRef(false);
  const suggestDebounceRef = useRef<NodeJS.Timeout | null>(null);

  // Section 01: Basic Details States
  const [invoiceDateTime, setInvoiceDateTime] = useState<string>(() => formatDateTimeLocal());
  const [isCustomDate, setIsCustomDate] = useState<boolean>(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  // Date of Birth & Age Sync
  const [dob, setDob] = useState("");
  const [age, setAge] = useState("");
  const [prescribedAt, setPrescribedAt] = useState(() => new Date().toISOString().split("T")[0]);

  const handleInvoiceDateTimeChange = (val: string) => {
    setInvoiceDateTime(val);
    setIsCustomDate(true);
    if (val) {
      const datePart = val.split("T")[0];
      setPrescribedAt(datePart);
      setRxModeState((prev) => ({ ...prev, prescribedAt: datePart }));
    }
  };

  const handleResetDateTimeToNow = () => {
    const nowStr = formatDateTimeLocal();
    const datePart = nowStr.split("T")[0];
    setInvoiceDateTime(nowStr);
    setIsCustomDate(false);
    setPrescribedAt(datePart);
    setRxModeState((prev) => ({ ...prev, prescribedAt: datePart }));
  };

  const isBackdated = (() => {
    const d = safeParseDate(invoiceDateTime);
    if (!d) return false;
    return d.getTime() < Date.now() - 60000;
  })();

  const isFutureDate = (() => {
    const d = safeParseDate(invoiceDateTime);
    if (!d) return false;
    return d.getTime() > Date.now() + 60000;
  })();

  const handleDobChange = (dobVal: string) => {
    setDob(dobVal);
    if (dobVal) {
      setAge(calculateAgeFromDOB(dobVal));
    } else {
      setAge("");
    }
  };

  const handleAgeChange = (ageVal: string) => {
    setAge(ageVal);
    if (ageVal) {
      const calcDOB = calculateDOBFromAge(ageVal);
      if (calcDOB) setDob(calcDOB);
    }
  };
  const [gender, setGender] = useState("");
  const [bloodGroup, setBloodGroup] = useState("");
  const [gstin, setGstin] = useState("");
  const [taxRule, setTaxRule] = useState<"EXCLUDE" | "INCLUDE">(initialTaxRule ?? "EXCLUDE");
  const defaultTaxRuleRef = useRef<"EXCLUDE" | "INCLUDE">(initialTaxRule ?? "EXCLUDE");
  const hasManualTaxRuleOverrideRef = useRef(false);
  const [referredBy, setReferredBy] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [showStateSuggestions, setShowStateSuggestions] = useState(false);
  const [pincode, setPincode] = useState("");

  // GST Auto-Fetch & Taxpayer Verification States
  const [isGstAutofetchEnabled, setIsGstAutofetchEnabled] = useState<boolean>(initialGstAutofetchEnabled ?? false);

  useEffect(() => {
    if (initialGstAutofetchEnabled !== undefined) {
      setIsGstAutofetchEnabled(initialGstAutofetchEnabled);
    } else {
      checkGstAutofetchStatusAction().then((res) => {
        setIsGstAutofetchEnabled(res.isEnabled);
      });
    }
  }, [initialGstAutofetchEnabled]);

  const [isVerifyingGstin, setIsVerifyingGstin] = useState(false);
  const [gstinVerifiedStatus, setGstinVerifiedStatus] = useState<{
    status: string;
    tradeName?: string;
    legalName?: string;
    isCached?: boolean;
    isCancelled?: boolean;
  } | null>(null);
  const gstinDebounceRef = useRef<NodeJS.Timeout | null>(null);
  const lastQueriedGstinRef = useRef<string>("");
  const [gstTaxpayerMeta, setGstTaxpayerMeta] = useState<{
    legalName?: string;
    tradeName?: string;
    taxpayerType?: string;
    pan?: string;
    status?: string;
    stateCode?: string;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (gstinDebounceRef.current) {
        clearTimeout(gstinDebounceRef.current);
      }
    };
  }, []);

  const handleFetchGstinDetails = async (targetGstin?: string, manual = false) => {
    if (gstinDebounceRef.current) {
      clearTimeout(gstinDebounceRef.current);
      gstinDebounceRef.current = null;
    }
    const clean = normalizeGSTIN(targetGstin || gstin);

    if (!clean || clean.length !== 15) {
      if (manual) toast.error("Please enter a valid 15-character GST number.");
      return;
    }

    const GSTIN_STRUCTURAL_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}[0-9A-Z]{2}$/;
    if (!GSTIN_STRUCTURAL_REGEX.test(clean)) {
      if (manual) toast.error("Invalid GST format. Expected 15-character format (e.g. 06ISIPD0673L1ZH).");
      return;
    }

    // Prevent redundant queries if already verified
    if (lastQueriedGstinRef.current === clean && gstinVerifiedStatus) {
      const entityName = gstTaxpayerMeta?.tradeName?.trim() || gstTaxpayerMeta?.legalName?.trim() || gstinVerifiedStatus.tradeName?.trim() || gstinVerifiedStatus.legalName?.trim();
      if (entityName) {
        setFullName(entityName);
      }
      if (manual) toast.info("GST details already verified.");
      return;
    }

    setIsVerifyingGstin(true);
    try {
      const res = await verifyGstinAction(clean);
      if (res.success && res.data) {
        lastQueriedGstinRef.current = clean;
        const isCancelled = res.data.status.toLowerCase() !== "active";
        setGstinVerifiedStatus({
          status: res.data.status,
          tradeName: res.data.tradeName,
          legalName: res.data.legalName,
          isCached: res.data.isCached,
          isCancelled,
        });

        setGstTaxpayerMeta({
          legalName: res.data.legalName,
          tradeName: res.data.tradeName,
          taxpayerType: res.data.taxpayerType,
          pan: res.data.pan,
          status: res.data.status,
          stateCode: res.data.stateCode,
        });

        // Always update Customer / Business Name with verified entity name
        const entityName = res.data.tradeName?.trim() || res.data.legalName?.trim();
        if (entityName) {
          setFullName(entityName);
        }

        if (res.data.address) setAddress(res.data.address);
        if (res.data.city) setCity(res.data.city);
        if (res.data.state) setState(res.data.state);
        if (res.data.pincode) setPincode(res.data.pincode);

        if (isCancelled) {
          toast.warning(`Taxpayer is marked as ${res.data.status} in GST Registry.`);
        } else {
          toast.success("GST details fetched successfully.");
        }
      } else if (res.disabled) {
        if (manual) {
          toast.info("Auto-fetch GST details add-on is disabled in Admin Panel for your account.");
        }
      } else if (res.error) {
        if (manual) {
          toast.error(res.error);
        }
      }
    } catch (err: any) {
      console.error("Failed to verify GSTIN:", err);
      if (manual) toast.error("Unable to verify GSTIN at this time.");
    } finally {
      setIsVerifyingGstin(false);
    }
  };

  // Section 02: Medical History States
  const [chiefComplaint, setChiefComplaint] = useState("");
  const [familyHistory, setFamilyHistory] = useState("");
  const [systemicIllness, setSystemicIllness] = useState("");
  const [allergies, setAllergies] = useState("");

  // Section 03: Unified Multi-Mode Clinical Prescription State (Specs | CL | Dist | Near)
  const [rxModeState, setRxModeState] = useState<MultiModePrescriptionState>(() => ({
    activeTab: "SPECTACLES",
    rxNumber: "PR-8821",
    lensType: "Single Vision",
    doctorName: "",
    prescribedAt: new Date().toISOString().split("T")[0],
    notes: "",
    specsDistance: emptyClinicalEyeValues("31.5"),
    specsNear: emptyClinicalEyeValues("31.5"),
    contactLens: emptyClinicalEyeValues(),
    nearIsOverridden: false,
  }));

  // Clinical Options Metadata
  const [lensType, setLensType] = useState("Single Vision");
  const [doctorName, setDoctorName] = useState("");
  const [partyName, setPartyName] = useState("");
  const [frameName, setFrameName] = useState("");
  const [rxNumber, setRxNumber] = useState("PR-8821");
  const [availablePastRx, setAvailablePastRx] = useState<PastRxGroup[]>([]);
  const [selectedPastRxId, setSelectedPastRxId] = useState<string>("DEFAULT");

  // Product Categories State & Loader
  const [categoriesList, setCategoriesList] = useState<any[]>(DEFAULT_CATEGORIES);

  useEffect(() => {
    async function loadCategories() {
      // 1. Instant 0ms IndexedDB local cache read
      try {
        if (offlineDB.cached_product_categories) {
          const cached = await offlineDB.cached_product_categories.toArray();
          if (cached && cached.length > 0) {
            setCategoriesList(cached);
          }
        }
      } catch (err) {
        console.warn("Could not read cached product categories:", err);
      }

      // 2. Fetch fresh categories from server if online
      if (typeof navigator !== "undefined" && navigator.onLine && isOnline) {
        try {
          const res = await getOrganizationCategoriesAction();
          if (res.success && res.categories && res.categories.length > 0) {
            setCategoriesList(res.categories);
            if (offlineDB.cached_product_categories) {
              await offlineDB.cached_product_categories.bulkPut(res.categories as any);
            }
          }
        } catch (err) {
          console.warn("Could not load fresh categories from server:", err);
        }
      }
    }
    loadCategories();
  }, [isOnline]);

  // Store/Shop State for Intra-State vs Inter-State GST Determination
  const [shopState, setShopState] = useState<string>("");
  const isInterState = checkIsInterState(state, shopState);
  const prevInterStateRef = useRef<boolean>(false);

  useEffect(() => {
    async function loadStoreState() {
      try {
        let foundState = "";
        let foundSettings: unknown = null;
        const currentShopId = shopId || (await offlineDB.getCurrentShopId());
        if (currentShopId) {
          const shopProfile = await offlineDB.cached_shop_profile.get(currentShopId);
          if (shopProfile) {
            foundSettings = shopProfile.settings;
            const parsedSettings = parseShopSettings(shopProfile.settings);
            if (parsedSettings?.state) {
              foundState = String(parsedSettings.state).trim();
            } else if (shopProfile.gstNumber && shopProfile.gstNumber.trim().length >= 2) {
              const prefix = shopProfile.gstNumber.trim().substring(0, 2);
              foundState = GSTIN_STATE_MAP[prefix] || "";
            } else if (shopProfile.address) {
              const addrLower = shopProfile.address.toLowerCase();
              const matched = INDIAN_STATES.find((st) => addrLower.includes(st.toLowerCase()));
              if (matched) foundState = matched;
            }
          }
        }

        if (!foundState || !foundSettings) {
          const orgs = await offlineDB.cached_organization.toArray();
          if (orgs.length > 0) {
            const org = orgs[0];
            if (org.shops && Array.isArray(org.shops)) {
              const currentShop = org.shops.find((s) => s.id === currentShopId) || org.shops[0];
              if (currentShop) {
                if (!foundSettings && currentShop.settings) {
                  foundSettings = currentShop.settings;
                }
                const parsedShopSettings = parseShopSettings(currentShop.settings);
                if (!foundState) {
                  if (parsedShopSettings?.state) {
                    foundState = String(parsedShopSettings.state).trim();
                  } else if (currentShop.gstin && currentShop.gstin.trim().length >= 2) {
                    const prefix = currentShop.gstin.trim().substring(0, 2);
                    foundState = GSTIN_STATE_MAP[prefix] || "";
                  } else if (currentShop.address) {
                    const addrLower = currentShop.address.toLowerCase();
                    const matched = INDIAN_STATES.find((st) => addrLower.includes(st.toLowerCase()));
                    if (matched) foundState = matched;
                  }
                }
              }
            }
            if (!foundState && org.address) {
              const addrLower = org.address.toLowerCase();
              const matched = INDIAN_STATES.find((st) => addrLower.includes(st.toLowerCase()));
              if (matched) foundState = matched;
            }
          }
        }

        if (foundState) {
          setShopState(foundState);
        }

        if (initialTaxRule === undefined) {
          const savedClientRule = readClientUiPreference(
            shopScopeKey(initialShopId || shopId),
            "invoiceTaxRule"
          );
          const resolvedOfflineRule =
            savedClientRule || (foundSettings ? resolveShopTaxRule(foundSettings) : undefined);
          if (resolvedOfflineRule) {
            defaultTaxRuleRef.current = resolvedOfflineRule;
            if (!hasManualTaxRuleOverrideRef.current) {
              applyTaxRuleChange(resolvedOfflineRule, false);
            }
          }
        }
      } catch (err) {
        console.warn("Could not determine store state:", err);
      }
    }
    loadStoreState();
  }, [shopId, initialTaxRule]);

  useEffect(() => {
    if (initialTaxRule !== undefined) {
      defaultTaxRuleRef.current = initialTaxRule;
      if (!hasManualTaxRuleOverrideRef.current) {
        applyTaxRuleChange(initialTaxRule, false);
      }
    }
  }, [initialTaxRule]);

  // Section 04: Product Selection (Order Line Items)
  const initialDefaultCat = DEFAULT_CATEGORIES[0];
  const initialDefaultCgst = parseFloat(initialDefaultCat.cgstPercent) || 0;
  const initialDefaultSgst = parseFloat(initialDefaultCat.sgstPercent) || 0;

  const [lineItems, setLineItems] = useState<LineItem[]>([
    {
      inventoryId: null,
      description: "",
      category: initialDefaultCat.name,
      barcode: "",
      productCode: "",
      sku: "",
      quantity: 1,
      unitPrice: 0,
      discountPercent: 0,
      discountAmount: 0,
      cgstPercent: initialDefaultCgst,
      cgstAmount: 0,
      sgstPercent: initialDefaultSgst,
      sgstAmount: 0,
      igstPercent: 0,
      igstAmount: 0,
      taxableSubtotal: 0,
      rowTotal: 0,
      maxQty: 999,
      searchQuery: "",
      suggestions: [],
      showDropdown: false,
      isSearching: false,
    },
  ]);

  // Synchronize unedited blank line items with active saved categories and inter-state GST rules
  useEffect(() => {
    if (categoriesList && categoriesList.length > 0) {
      setLineItems((prev) =>
        prev.map((item) => {
          // If this row is a clean placeholder row (no product selected, no description typed, no price/total entered),
          // update its category and GST rates to reflect the active settings for the default category!
          if (
            !item.inventoryId &&
            !item.description &&
            !item.searchQuery &&
            (!item.unitPrice || item.unitPrice === 0) &&
            (!item.sellingPrice || item.sellingPrice === 0) &&
            (!item.rowTotal || item.rowTotal === 0)
          ) {
            const defaultCat = findMatchingCategory("Frames", categoriesList) || categoriesList[0];
            const rates = resolveItemGstRates(null, defaultCat.name, categoriesList, isInterState);
            return {
              ...item,
              category: defaultCat.name,
              cgstPercent: rates.cgstPercent,
              sgstPercent: rates.sgstPercent,
              igstPercent: rates.igstPercent,
            };
          }
          return item;
        })
      );
    }
  }, [categoriesList, isInterState]);


  // Re-adjust GST distribution when inter-state mode changes (patient state changed)
  useEffect(() => {
    if (prevInterStateRef.current !== isInterState) {
      prevInterStateRef.current = isInterState;
      setLineItems((prev) =>
        prev.map((item) => {
          const totalGstPct = Number(((item.cgstPercent || 0) + (item.sgstPercent || 0) + (item.igstPercent || 0)).toFixed(2));
          const newRates = isInterState
            ? { cgstPercent: 0, sgstPercent: 0, igstPercent: totalGstPct }
            : {
                cgstPercent: Number((totalGstPct / 2).toFixed(2)),
                sgstPercent: Number((totalGstPct / 2).toFixed(2)),
                igstPercent: 0,
              };
          return recalculateInvoiceLineItem(item, newRates, taxRule, isInterState, categoriesList);
        })
      );
    }
  }, [isInterState, taxRule, categoriesList]);

  // Timers & sequence guards for row search debouncing
  const searchTimeouts = useRef<{ [key: number]: NodeJS.Timeout }>({});
  const rowSearchSeqRef = useRef<{ [key: number]: number }>({});

  // Barcode Scanning Quick Ingestion States
  const [barcodeInput, setBarcodeInput] = useState("");
  const [isBarcodeSearching, setIsBarcodeSearching] = useState(false);

  // Dropdown portal positioning & keyboard highlight state for product autocomplete
  const [dropdownTarget, setDropdownTarget] = useState<{
    index: number;
    rect: { top: number; bottom: number; left: number; width: number };
  } | null>(null);
  const [highlightedProductIndex, setHighlightedProductIndex] = useState(0);
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const updateDropdownCoords = (index: number) => {
    if (typeof document === "undefined") return;
    const activeInput = document.querySelector(
      `input[data-product-search-index="${index}"]`
    ) as HTMLElement | null;
    if (activeInput) {
      const r = activeInput.getBoundingClientRect();
      setDropdownTarget({
        index,
        rect: { top: r.top, bottom: r.bottom, left: r.left, width: r.width },
      });
    }
  };

  // Keep portal dropdown aligned with input box on scroll or window resize
  useEffect(() => {
    if (!dropdownTarget) return;

    const handleScrollOrResize = () => {
      const activeInput = document.querySelector(
        `input[data-product-search-index="${dropdownTarget.index}"]`
      ) as HTMLElement | null;
      if (activeInput) {
        const r = activeInput.getBoundingClientRect();
        if (r.bottom < 0 || r.top > window.innerHeight) {
          setDropdownTarget(null);
        } else {
          setDropdownTarget({
            index: dropdownTarget.index,
            rect: { top: r.top, bottom: r.bottom, left: r.left, width: r.width },
          });
        }
      } else {
        setDropdownTarget(null);
      }
    };

    window.addEventListener("scroll", handleScrollOrResize, true);
    window.addEventListener("resize", handleScrollOrResize);
    return () => {
      window.removeEventListener("scroll", handleScrollOrResize, true);
      window.removeEventListener("resize", handleScrollOrResize);
    };
  }, [dropdownTarget]);

  // Section 05: Payments & Summary
  const [paymentMethod, setPaymentMethod] = useState<"CASH" | "CARD" | "UPI" | "BANK_TRANSFER">("CASH");
  const [paymentType, setPaymentType] = useState<"FULL" | "PARTIAL">("FULL");
  const [amountPaidOverride, setAmountPaidOverride] = useState<string>("");
  const [invoiceNotes, setInvoiceNotes] = useState("");
  const bookOrderButtonRef = useRef<HTMLButtonElement>(null);
  const [soldBy, setSoldBy] = useState("");
  const [deliveryDays, setDeliveryDays] = useState<number | "">("");
  const [deliveryDate, setDeliveryDate] = useState<string>("");

  const handleDeliveryDateChange = (dateStr: string) => {
    setDeliveryDate(dateStr);
    if (!dateStr) {
      setDeliveryDays("");
      return;
    }
    const baseDateStr = invoiceDateTime ? invoiceDateTime.split("T")[0] : new Date().toISOString().split("T")[0];
    const base = new Date(baseDateStr + "T00:00:00");
    const target = new Date(dateStr + "T00:00:00");
    const diffMs = target.getTime() - base.getTime();
    const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));
    setDeliveryDays(diffDays >= 0 ? diffDays : 0);
  };

  const handleDeliveryDaysPreset = (days: number) => {
    setDeliveryDays(days);
    const baseDateStr = invoiceDateTime ? invoiceDateTime.split("T")[0] : new Date().toISOString().split("T")[0];
    const base = new Date(baseDateStr + "T00:00:00");
    const target = new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
    const yyyy = target.getFullYear();
    const mm = String(target.getMonth() + 1).padStart(2, "0");
    const dd = String(target.getDate()).padStart(2, "0");
    setDeliveryDate(`${yyyy}-${mm}-${dd}`);
  };

  const handleClearDelivery = () => {
    setDeliveryDays("");
    setDeliveryDate("");
  };

  const deliveryDateInputRef = useRef<HTMLInputElement>(null);

  const formatDeliveryDisplay = () => {
    if (!deliveryDate) return "";
    try {
      const parts = deliveryDate.split("-");
      if (parts.length === 3) {
        const year = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10) - 1;
        const day = parseInt(parts[2], 10);
        const dateObj = new Date(year, month, day);
        const formattedDate = dateObj.toLocaleDateString("en-IN", {
          day: "numeric",
          month: "short",
          year: "numeric",
        });
        if (deliveryDays === 0) {
          return `0 Days / Today (${formattedDate})`;
        } else if (typeof deliveryDays === "number") {
          return `${deliveryDays} ${deliveryDays === 1 ? "Day" : "Days"} (${formattedDate})`;
        }
        return formattedDate;
      }
    } catch {}
    return deliveryDate;
  };

  // Store Credit Management
  const [customerStoreCredit, setCustomerStoreCredit] = useState<number>(0);
  const [useStoreCredit, setUseStoreCredit] = useState<boolean>(false);
  const [creditToApply, setCreditToApply] = useState<string>("");

  // Load Next Registration ID on Load
  useEffect(() => {
    async function loadNextId() {
      if (!navigator.onLine || !isOnline) {
        setRegId(`REG-OFF-${Date.now().toString().slice(-6)}`);
        return;
      }
      try {
        const res = await getNextRegistrationIdAction();
        if (res.success && res.data) {
          setRegId(res.data);
        } else {
          setRegId(`REG-OFF-${Date.now().toString().slice(-6)}`);
        }
      } catch (err) {
        console.warn("Failed to load registration ID sequence (using offline fallback):", err);
        setRegId(`REG-OFF-${Date.now().toString().slice(-6)}`);
      }
    }
    if (!selectedCustomerId) {
      loadNextId();
    }
  }, [selectedCustomerId, isOnline]);

  const [referredBySuggestions, setReferredBySuggestions] = useState<string[]>([]);
  const [doctorSuggestions, setDoctorSuggestions] = useState<string[]>([]);
  const [staffSuggestions, setStaffSuggestions] = useState<string[]>([
    "Rahul Verma",
    "Priya Singh",
    "Amit Kumar",
    "Dr. Amit Gupta",
  ]);

  const applyPrescriptionGroup = (group: PastRxGroup | null) => {
    if (!group) {
      const freshRxNo = `PR-${Date.now().toString().slice(-4)}`;
      setPartyName("");
      setFrameName("");
      setRxNumber(freshRxNo);
      setRxModeState({
        activeTab: "SPECTACLES",
        rxNumber: freshRxNo,
        lensType: "Single Vision",
        doctorName: doctorName || "",
        prescribedAt: new Date().toISOString().split("T")[0],
        notes: "",
        specsDistance: emptyClinicalEyeValues("31.5"),
        specsNear: emptyClinicalEyeValues("31.5"),
        contactLens: emptyClinicalEyeValues(),
        nearIsOverridden: false,
        hydratedFromPast: false,
        touchedModes: {},
      });
      return;
    }

    if (group.examGroup) {
      const hydrated = examGroupToMultiModeState(group.examGroup, lensType || "Single Vision");
      setRxModeState(hydrated);
      if (hydrated.rxNumber) setRxNumber(hydrated.rxNumber);
      if (hydrated.lensType) setLensType(hydrated.lensType);
      if (hydrated.doctorName) setDoctorName(hydrated.doctorName);
      if (hydrated.prescribedAt) setPrescribedAt(hydrated.prescribedAt);
      setPartyName(group.examGroup.partyName || "");
      setFrameName(group.examGroup.frameName || "");
      return;
    }

    const specsDist = group.distRx ? prescriptionRowToClinicalValues(group.distRx) : emptyClinicalEyeValues("31.5");
    const specsNear = group.nearRx ? prescriptionRowToClinicalValues(group.nearRx) : emptyClinicalEyeValues("31.5");
    const contactLens = group.contactLensRx
      ? prescriptionRowToClinicalValues(group.contactLensRx)
      : emptyClinicalEyeValues();
    const meta = group.distRx || group.nearRx || group.contactLensRx;
    const resolvedTab = hasModeClinicalValues(specsDist)
      ? normalizeRxTypeCode(group.distRx?.rxCategory, "DISTANCE")
      : hasModeClinicalValues(contactLens)
      ? "CONTACT_LENS"
      : "NEAR";

    setRxModeState({
      activeTab: resolvedTab,
      rxNumber: meta?.rxNumber || rxNumber,
      lensType: meta?.lensType || meta?.notes || lensType || "Single Vision",
      doctorName: meta?.doctorName || doctorName || "",
      prescribedAt: meta?.prescribedAt ? String(meta.prescribedAt).slice(0, 10) : prescribedAt,
      notes: meta?.notes || "",
      specsDistance: specsDist,
      specsNear,
      contactLens,
      nearIsOverridden: Boolean(group.nearRx && hasModeClinicalValues(specsNear)),
      hydratedFromPast: true,
      touchedModes: {},
    });
    if (meta?.rxNumber) setRxNumber(meta.rxNumber);
    if (meta?.lensType || meta?.notes) setLensType(meta.lensType || meta.notes);
    if (meta?.doctorName) setDoctorName(meta.doctorName);
    if (meta?.prescribedAt) setPrescribedAt(String(meta.prescribedAt).slice(0, 10));
    setPartyName(meta?.partyName || "");
    setFrameName(meta?.frameName || "");
  };

  const handleSelectPastRx = (selectedId: string) => {
    setSelectedPastRxId(selectedId);
    if (selectedId === "NEW_BLANK") {
      applyPrescriptionGroup(null);
      toast.info("Cleared prescription fields for a fresh refraction exam.");
      return;
    }

    const group = availablePastRx.find((g) => g.id === selectedId);
    if (group) {
      applyPrescriptionGroup(group);
      toast.success(`Loaded prescription from ${formatRxDate(group.date)}`);
    }
  };

  // Load Existing Patient Profiles & Prescriptions
  const handleSelectPatient = async (customerId: string, directPatient?: any) => {
    setActiveSuggestField(null);
    setPatientSuggestions([]);
    setSelectedCustomerId(customerId);

    // 1. Instant 0ms Hydration: Immediately populate basic patient info from search results or local IndexedDB
    let matchedPatient: any = directPatient || patientSuggestions.find((p) => p.id === customerId);
    let offlineCust: any = null;

    try {
      offlineCust = await getCustomerByIdOffline(customerId);
    } catch {}

    const targetPatient = offlineCust || matchedPatient;

    if (targetPatient) {
      setFullName(targetPatient.fullName || targetPatient.name || "");
      setEmail(targetPatient.email || "");
      setPhone(targetPatient.phone || "");
      setDob(targetPatient.dateOfBirth || "");
      setGender(targetPatient.gender || "");
      setBloodGroup(targetPatient.bloodGroup || "");
      setReferredBy(targetPatient.referredBy || "");
      if (gstinDebounceRef.current) {
        clearTimeout(gstinDebounceRef.current);
        gstinDebounceRef.current = null;
      }
      const rawTargetGstin = (targetPatient.gstin || "").trim().toUpperCase();
      setGstin(rawTargetGstin);
      if (rawTargetGstin !== gstin) {
        setGstinVerifiedStatus(null);
        lastQueriedGstinRef.current = "";
      }
      setAddress(targetPatient.address || "");
      setCity(targetPatient.city || "");
      setState(targetPatient.state || "");
      setPincode(targetPatient.pincode || "");
      if (targetPatient.registrationId) {
        setRegId(targetPatient.registrationId);
      }
      if (targetPatient.chiefComplaint) setChiefComplaint(targetPatient.chiefComplaint);
      if (targetPatient.familyHistory) setFamilyHistory(targetPatient.familyHistory);
      if (targetPatient.systemicIllness) setSystemicIllness(targetPatient.systemicIllness);
      if (targetPatient.allergies) setAllergies(targetPatient.allergies);

      const creditVal = parseFloat(targetPatient.storeCredit || "0") || 0;
      setCustomerStoreCredit(creditVal);
      setUseStoreCredit(false);
      setCreditToApply(creditVal > 0 ? creditVal.toString() : "");
    }

    // If completely offline, we're done immediately!
    if (!navigator.onLine || !isOnline) {
      toast.success("Loaded patient from local databank!");
      return;
    }

    // 2. Non-blocking background fetch for clinical prescriptions (with 2500ms timeout)
    const loadingToast = toast.loading("Checking past prescriptions...");
    try {
      const timeoutPromise = new Promise<{ success: boolean; data?: any; message?: string }>((_, reject) =>
        setTimeout(() => reject(new Error("Prescription lookup timeout")), 2500)
      );
      const res = await Promise.race([
        getPatientDetailsAction(customerId),
        timeoutPromise,
      ]);

      if (res.success && res.data) {
        const { customer, distancePrescription, nearPrescription, prescriptions: allPrescriptions } = res.data;

        // Auto-fill Store Credit
        const creditVal = parseFloat(customer.storeCredit || "0") || 0;
        setCustomerStoreCredit(creditVal);
        setCreditToApply(creditVal > 0 ? creditVal.toString() : "");

        // Auto-fill Section 01 (enriching with complete server data if needed)
        if (customer.fullName) setFullName(customer.fullName);
        if (customer.email) setEmail(customer.email);
        if (customer.phone) setPhone(customer.phone);
        if (customer.dateOfBirth) setDob(customer.dateOfBirth);
        if (customer.gender) setGender(customer.gender);
        if (customer.bloodGroup) setBloodGroup(customer.bloodGroup);
        if (customer.referredBy) setReferredBy(customer.referredBy);
        if (customer.address) setAddress(customer.address);
        if (customer.city) setCity(customer.city);
        if (customer.state) setState(customer.state);
        if (customer.pincode) setPincode(customer.pincode);
        if (customer.gstin) setGstin(customer.gstin);
        if (customer.registrationId) setRegId(customer.registrationId);

        // Auto-fill Section 02
        if (customer.chiefComplaint) setChiefComplaint(customer.chiefComplaint);
        if (customer.familyHistory) setFamilyHistory(customer.familyHistory);
        if (customer.systemicIllness) setSystemicIllness(customer.systemicIllness);
        if (customer.allergies) setAllergies(customer.allergies);

        // Group all past prescriptions by visit/order without letting CL overwrite Specs
        const rawPrescriptions: any[] = allPrescriptions || [];
        const examGroups = groupPrescriptionsByExamVisit(rawPrescriptions);
        const groups: PastRxGroup[] = examGroups.map((eg) => {
          const rxNum = eg.rxNumber || "";
          const rep = eg.specsDistance || eg.contactLens || eg.specsNear || eg.primaryRx;
          const rSph = rep?.rightSphere;
          const lSph = rep?.leftSphere;
          const pwr = rSph || lSph ? ` [OD: ${rSph || "0.00"}, OS: ${lSph || "0.00"}]` : "";
          const modeTags = [
            eg.specsDistance ? "Specs" : "",
            eg.contactLens ? "CL" : "",
            eg.specsNear ? "Near" : "",
          ]
            .filter(Boolean)
            .join("+");
          const dateStr = formatRxDate(eg.prescribedAt);
          return {
            id: eg.groupKey,
            date: eg.prescribedAt,
            doctor: eg.doctorName || "Optometrist",
            rxNumber: rxNum,
            lensType: eg.lensType || "",
            distRx: eg.specsDistance || eg.contactLens,
            nearRx: eg.specsNear,
            contactLensRx: eg.contactLens,
            examGroup: eg,
            label: `${dateStr} — ${eg.doctorName || "Optometrist"}${rxNum ? ` (${rxNum})` : ""}${modeTags ? ` [${modeTags}]` : ""}${pwr}`,
            shortLabel: `${dateStr}${rxNum ? ` (${rxNum})` : ""}${modeTags ? ` • ${modeTags}` : ""}`,
          };
        });

        // Fallback if rawPrescriptions was empty but legacy response slots exist
        if (groups.length === 0 && (distancePrescription || nearPrescription)) {
          const p = distancePrescription || nearPrescription;
          const dateKey = safeToISODate(p.prescribedAt) || safeToISODate(p.createdAt) || new Date().toISOString().split("T")[0];
          const groupKey = p.rxNumber ? `${p.rxNumber}_${dateKey}` : (p.id || dateKey);
          const doc = p.prescribedBy || p.doctorName || "Optometrist";
          const dateStr = formatRxDate(dateKey);
          groups.push({
            id: groupKey,
            date: dateKey,
            doctor: doc,
            rxNumber: p.rxNumber || "",
            lensType: p.lensType || "",
            distRx: distancePrescription,
            nearRx: nearPrescription,
            contactLensRx: distancePrescription?.rxCategory === "CONTACT_LENS" ? distancePrescription : null,
            label: `${dateStr} — ${doc}`,
            shortLabel: dateStr,
          });
        }

        setAvailablePastRx(groups);

        if (groups.length > 0) {
          setSelectedPastRxId(groups[0].id);
          applyPrescriptionGroup(groups[0]);
        } else if (distancePrescription || nearPrescription) {
          applyPrescriptionGroup({
            id: "default",
            date: new Date().toISOString(),
            doctor: "",
            rxNumber: "",
            lensType: "",
            distRx: distancePrescription,
            nearRx: nearPrescription,
            label: "",
          });
        }

        toast.success("Patient details & clinical history loaded!", { id: loadingToast });
      } else {
        toast.success("Patient loaded from databank", { id: loadingToast });
      }
    } catch {
      toast.success("Patient loaded from databank", { id: loadingToast });
    }
  };

  // Detach / Unlink loaded patient and reset to fresh registration sequence
  const handleUnlinkPatient = () => {
    setSelectedCustomerId(null);
    setAvailablePastRx([]);
    setSelectedPastRxId("DEFAULT");
    applyPrescriptionGroup(null);
    setCustomerStoreCredit(0);
    setUseStoreCredit(false);
    setCreditToApply("");
    toast.info("Patient unlinked. You can now register as a fresh patient or select another.");
  };

  // Pre-load patient details if redirected from customer profile page & clinical suggestions
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const customerId = params.get("customerId");
    if (customerId) {
      handleSelectPatient(customerId);
    }

    async function loadSuggestions() {
      if (!navigator.onLine || !isOnline) {
        setReferredBySuggestions(["Self", "Walk-in", "Family", "Dr. Sharma", "Dr. Patel"]);
        setDoctorSuggestions(["Dr. Sharma", "Dr. Patel", "Optometrist"]);
        return;
      }
      try {
        const res = await getClinicalSuggestionsAction();
        if (res.success) {
          setReferredBySuggestions(res.referredByList);
          setDoctorSuggestions(res.doctorNameList);
        } else {
          setReferredBySuggestions(["Self", "Walk-in", "Family", "Dr. Sharma", "Dr. Patel"]);
          setDoctorSuggestions(["Dr. Sharma", "Dr. Patel", "Optometrist"]);
        }
      } catch (err) {
        console.warn("Using offline clinical suggestions fallback:", err);
        setReferredBySuggestions(["Self", "Walk-in", "Family", "Dr. Sharma", "Dr. Patel"]);
        setDoctorSuggestions(["Dr. Sharma", "Dr. Patel", "Optometrist"]);
      }
    }
    loadSuggestions();
  }, [isOnline]);

  // Inline Patient Auto-Suggest Search Routine
  const triggerPatientSearch = (queryText: string, field: "name" | "phone") => {
    if (suggestDebounceRef.current) {
      clearTimeout(suggestDebounceRef.current);
    }

    const minLen = field === "phone" ? 3 : 2;
    const trimmed = queryText.trim();

    if (trimmed.length < minLen || isSelectingPatientRef.current) {
      setPatientSuggestions([]);
      setActiveSuggestField(null);
      setIsSearchingPatient(false);
      return;
    }

    setActiveSuggestField(field);
    setIsSearchingPatient(true);

    suggestDebounceRef.current = setTimeout(async () => {
      try {
        if (!navigator.onLine || !isOnline) {
          if (isViewingOtherBranch) {
            setPatientSuggestions([]);
          } else {
            const offlineMatches = await searchCustomersOffline(shopId || "", trimmed);
            setPatientSuggestions(offlineMatches || []);
          }
        } else {
          const res = await fetch(
            `/api/search?q=${encodeURIComponent(trimmed)}&shopId=${encodeURIComponent(effectiveOnlineShopId)}`
          );
          if (res.ok) {
            const data = await res.json();
            setPatientSuggestions(data.customers || []);
          } else if (!isViewingOtherBranch) {
            const offlineMatches = await searchCustomersOffline(shopId || "", trimmed);
            setPatientSuggestions(offlineMatches || []);
          } else {
            setPatientSuggestions([]);
          }
        }
      } catch (err) {
        console.warn("Patient suggestion lookup error, falling back to offline:", err);
        if (!isViewingOtherBranch) {
          try {
            const offlineMatches = await searchCustomersOffline(shopId || "", trimmed);
            setPatientSuggestions(offlineMatches || []);
          } catch {
            setPatientSuggestions([]);
          }
        } else {
          setPatientSuggestions([]);
        }
      } finally {
        setIsSearchingPatient(false);
        setHighlightedSuggestIdx(-1);
      }
    }, 250);
  };

  const handleFullNameChange = (val: string) => {
    setFullName(val);
    triggerPatientSearch(val, "name");
  };

  const handlePhoneChange = (val: string) => {
    const sanitized = val.replace(/[^0-9]/g, "").slice(0, 10);
    setPhone(sanitized);
    triggerPatientSearch(sanitized, "phone");
  };

  const onSelectPatientSuggestion = (cust: any) => {
    isSelectingPatientRef.current = true;
    handleSelectPatient(cust.id, cust);
    setActiveSuggestField(null);
    setPatientSuggestions([]);
    setTimeout(() => {
      isSelectingPatientRef.current = false;
    }, 200);
  };

  const handleSuggestKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!activeSuggestField || patientSuggestions.length === 0) {
      if (e.key === "Escape") {
        setActiveSuggestField(null);
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedSuggestIdx((prev) => (prev + 1) % patientSuggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedSuggestIdx((prev) => (prev - 1 + patientSuggestions.length) % patientSuggestions.length);
    } else if (e.key === "Enter") {
      if (highlightedSuggestIdx >= 0 && highlightedSuggestIdx < patientSuggestions.length) {
        e.preventDefault();
        onSelectPatientSuggestion(patientSuggestions[highlightedSuggestIdx]);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      setActiveSuggestField(null);
    }
  };

  const renderPatientSuggestionDropdown = (field: "name" | "phone") => {
    if (activeSuggestField !== field) return null;

    const minLen = field === "phone" ? 3 : 2;
    const currentVal = field === "phone" ? phone : fullName;
    if (currentVal.trim().length < minLen && !isSearchingPatient) return null;

    return (
      <div
        className="absolute left-0 top-full mt-1 w-full min-w-[280px] sm:min-w-[340px] max-w-sm sm:max-w-md bg-white border border-slate-200/95 rounded-xl shadow-2xl z-50 max-h-64 overflow-y-auto divide-y divide-slate-100 ring-1 ring-black/5 animate-in fade-in-0 zoom-in-95 duration-100"
        onMouseDown={(e) => {
          e.stopPropagation();
        }}
      >
        {isSearchingPatient ? (
          <div className="p-3 text-center flex items-center justify-center gap-2 text-xs font-bold text-slate-500">
            <Loader2 className="h-3.5 w-3.5 text-[#2563eb] animate-spin" />
            <span>Searching patient databank...</span>
          </div>
        ) : patientSuggestions.length > 0 ? (
          <>
            <div className="px-2.5 py-1.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[10px] font-extrabold uppercase tracking-wider text-slate-400 select-none">
              <span>Existing Patients ({patientSuggestions.length})</span>
              <span className="font-normal text-[9.5px] text-slate-400 lowercase">use ↑↓ to navigate, Enter to select</span>
            </div>
            {patientSuggestions.map((cust, idx) => {
              const isHighlighted = idx === highlightedSuggestIdx;
              return (
                <button
                  key={cust.id}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onSelectPatientSuggestion(cust);
                  }}
                  onMouseEnter={() => setHighlightedSuggestIdx(idx)}
                  className={`w-full text-left p-2.5 transition-colors flex items-center justify-between gap-3 group cursor-pointer ${
                    isHighlighted ? "bg-blue-50/90 text-[#2563eb]" : "hover:bg-slate-50/80"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className={`text-xs font-bold truncate ${isHighlighted ? "text-[#2563eb]" : "text-slate-900 group-hover:text-[#2563eb]"}`}>
                      {cust.name || cust.fullName}
                    </p>
                    <div className="flex items-center gap-1.5 text-[10.5px] text-slate-500 font-medium mt-0.5 truncate">
                      <span className="font-mono text-slate-600">{cust.phone}</span>
                      {cust.email && (
                        <>
                          <span>•</span>
                          <span className="truncate">{cust.email}</span>
                        </>
                      )}
                      {cust.city && (
                        <>
                          <span>•</span>
                          <span>{cust.city}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0 space-y-0.5">
                    <span className="text-[9.5px] font-mono font-bold text-slate-400 block">
                      {cust.registrationId || cust.customerCode || cust.id.slice(0, 8)}
                    </span>
                    {Number(cust.storeCredit || 0) > 0 && (
                      <span className="inline-block text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                        ₹{Number(cust.storeCredit).toFixed(2)} Cr
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </>
        ) : (
          <div className="p-3 text-center text-xs text-slate-400 font-medium">
            No existing patients found matching &quot;{currentVal}&quot;
            <span className="block text-[10px] text-slate-400 font-normal mt-0.5">
              Press Tab or continue typing to register as a new patient
            </span>
          </div>
        )}
      </div>
    );
  };

  // Row Search Change Handler (Independent per row debouncing + 0ms ranked local suggestion cache)
  const handleRowSearchChange = (index: number, query: string) => {
    const reqSeq = (rowSearchSeqRef.current[index] = (rowSearchSeqRef.current[index] || 0) + 1);
    setHighlightedProductIndex(0);

    // 1. Immediately update local row searchQuery AND description state
    // For custom non-inventory items, sync description when it hasn't been independently customized.
    setLineItems((prev) =>
      ensureTrailingBlankRow(
        prev.map((item, idx) => {
          if (idx !== index) return item;
          const isSameSelectedToken = Boolean(item.inventoryId && item.searchQuery === query);
          const shouldSyncDesc =
            !item.inventoryId && (!item.description || item.description === item.searchQuery);
          return {
            ...item,
            searchQuery: query,
            description: shouldSyncDesc ? query : item.description,
            inventoryId: isSameSelectedToken ? item.inventoryId : null,
            showSuggestions: query.trim().length > 0,
            showDropdown: query.trim().length > 0,
          };
        }),
        createBlankLineItem
      )
    );

    // Clear previous timeout for this specific line item row
    if (searchTimeouts.current[index]) {
      clearTimeout(searchTimeouts.current[index]);
    }

    // Don't search if query is empty
    if (!query.trim()) {
      setDropdownTarget(null);
      setLineItems((prev) =>
        prev.map((item, idx) =>
          idx === index
            ? {
                ...item,
                suggestions: [],
                showSuggestions: false,
                showDropdown: false,
                isSearching: false,
              }
            : item
        )
      );
      return;
    }

    // 2. Instant 0ms Local IndexedDB Lookup (only for assigned home branch so foreign branch stock is never shown)
    if (!isViewingOtherBranch) {
      searchInventoryOffline(shopId || "", query)
        .then((offlineProducts) => {
          if (rowSearchSeqRef.current[index] !== reqSeq) return;
          const rankedOffline = rankProductSuggestions(offlineProducts || [], query);
          if (rankedOffline.length > 0) {
            updateDropdownCoords(index);
            setHighlightedProductIndex(0);
            setLineItems((prev) =>
              prev.map((item, idx) =>
                idx === index
                  ? {
                      ...item,
                      suggestions: rankedOffline,
                      showDropdown: true,
                    }
                  : item
              )
            );
          }
        })
        .catch(() => {});
    }

    // 3. Debounced Cloud API Enrichment (if online, enrich & rank with fresh server stock)
    searchTimeouts.current[index] = setTimeout(async () => {
      if (rowSearchSeqRef.current[index] !== reqSeq) return;

      if (navigator.onLine && isOnline) {
        setLineItems((prev) =>
          prev.map((item, idx) => (idx === index ? { ...item, isSearching: true } : item))
        );

        try {
          const res = await fetch(
            `/api/search?q=${encodeURIComponent(query)}&shopId=${encodeURIComponent(effectiveOnlineShopId)}`
          );
          if (res.ok && rowSearchSeqRef.current[index] === reqSeq) {
            const data = await res.json();
            const rawProducts = data.inventory || [];
            const normalizedCloud = rawProducts.map(normalizeCloudInventoryRecord);
            const rankedCloud = rankProductSuggestions(normalizedCloud, query);

            if (rankedCloud.length > 0) {
              updateDropdownCoords(index);
              setHighlightedProductIndex(0);
              setLineItems((prev) =>
                prev.map((item, idx) =>
                  idx === index
                    ? {
                        ...item,
                        suggestions: rankedCloud,
                        showDropdown: true,
                        isSearching: false,
                      }
                    : item
                )
              );
              return;
            }
          }
        } catch (err) {
          console.warn(`Row ${index} product lookup network failure:`, err);
        }
      }

      if (rowSearchSeqRef.current[index] !== reqSeq) return;

      // Offline or network returned no extra results: finish search spinner cleanly
      try {
        const offlineProducts = await searchInventoryOffline(shopId || "", query);
        if (rowSearchSeqRef.current[index] !== reqSeq) return;
        const rankedFallback = rankProductSuggestions(offlineProducts || [], query);
        if (rankedFallback.length > 0) {
          updateDropdownCoords(index);
          setHighlightedProductIndex(0);
        }
        setLineItems((prev) =>
          prev.map((item, idx) => {
            if (idx !== index) return item;
            const merged = rankedFallback.length > 0 ? rankedFallback : item.suggestions || [];
            return {
              ...item,
              suggestions: merged,
              showDropdown: merged.length > 0,
              isSearching: false,
            };
          })
        );
      } catch {
        setLineItems((prev) =>
          prev.map((item, idx) => (idx === index ? { ...item, isSearching: false } : item))
        );
      }
    }, 250);
  };

  const createBlankLineItem = (): LineItem => {
    const defaultCat =
      findMatchingCategory("Frames", categoriesList) ||
      categoriesList[0] ||
      DEFAULT_CATEGORIES[0];
    const rates = resolveItemGstRates(null, defaultCat.name, categoriesList, isInterState);

    return {
      inventoryId: null,
      description: "",
      category: defaultCat.name || "Frames",
      barcode: "",
      productCode: "",
      sku: "",
      quantity: 1,
      unitPrice: 0,
      discountPercent: 0,
      discountAmount: 0,
      cgstPercent: rates.cgstPercent,
      cgstAmount: 0,
      sgstPercent: rates.sgstPercent,
      sgstAmount: 0,
      igstPercent: rates.igstPercent,
      igstAmount: 0,
      taxableSubtotal: 0,
      rowTotal: 0,
      maxQty: 999,
      searchQuery: "",
      suggestions: [],
      showDropdown: false,
      isSearching: false,
    };
  };

  // Add Item Table Actions
  const handleAddRow = () => {
    setDropdownTarget(null);
    const lastIdx = lineItems.length - 1;
    if (lastIdx >= 0 && !isLineItemFilled(lineItems[lastIdx])) {
      focusRowProductSearchCell(lastIdx);
      return;
    }
    const nextIdx = lineItems.length;
    setLineItems([...lineItems, createBlankLineItem()]);
    focusRowProductSearchCell(nextIdx);
  };

  const handleRemoveRow = (index: number) => {
    setDropdownTarget(null);
    if (lineItems.length === 1 && !isLineItemFilled(lineItems[0])) {
      toast.info("Invoices must contain at least one blank entry row.");
      return;
    }
    if (searchTimeouts.current[index]) {
      clearTimeout(searchTimeouts.current[index]);
    }
    const filtered = lineItems.filter((_, idx) => idx !== index);
    setLineItems(ensureTrailingBlankRow(filtered, createBlankLineItem));
  };

  const applyTaxRuleChange = (nextRule: "EXCLUDE" | "INCLUDE", isManual = true) => {
    if (isManual) {
      hasManualTaxRuleOverrideRef.current = true;
    }
    setTaxRule(nextRule);
    setLineItems((prev) =>
      ensureTrailingBlankRow(
        prev.map((item) => {
          const baseSelling = item.sellingPrice ?? item.unitPrice ?? 0;
          return recalculateInvoiceLineItem(
            item,
            nextRule === "INCLUDE"
              ? { sellingPrice: baseSelling, pricingMode: "inclusive" }
              : { unitPrice: baseSelling, sellingPrice: baseSelling, pricingMode: "exclusive" },
            nextRule,
            isInterState,
            categoriesList
          );
        }),
        createBlankLineItem
      )
    );
  };

  const handleTaxRuleChange = (nextRule: "EXCLUDE" | "INCLUDE") => {
    defaultTaxRuleRef.current = nextRule;
    const effectiveShopId = initialShopId || shopId;
    if (effectiveShopId) {
      saveClientUiPreference(shopScopeKey(effectiveShopId), "invoiceTaxRule", nextRule);
    }
    applyTaxRuleChange(nextRule, true);
  };

  const updateLineItem = (index: number, fields: Partial<LineItem>) => {
    setLineItems((prev) => {
      const updated = prev.map((item, idx) =>
        idx === index
          ? recalculateInvoiceLineItem(item, fields, taxRule, isInterState, categoriesList)
          : item
      );
      return ensureTrailingBlankRow(updated, createBlankLineItem);
    });
  };

  /**
   * Shared product-to-line-item builder ensuring consistent description formatting,
   * canonical category/GST rate resolution, and stock alerts across Enter/Click/Barcode selection.
   */
  const extractProductBillingFields = (product: any) => {
    const price = parseFloat(product.price ?? product.sellingPrice ?? product.selling_price) || 0;
    const maxStock = parseInt(product.quantity ?? product.stockQuantity ?? product.stock_quantity, 10) || 0;
    const prodName = cleanProductToken(product.productName) || cleanProductToken(product.name) || "Product";
    const prodCode = cleanProductToken(product.productCode) || cleanProductToken(product.sku);
    const barcodeVal = cleanProductToken(product.barcode) || prodCode;
    const catName = resolveCanonicalCategoryName(product.category, categoriesList);
    const gstRates = resolveItemGstRates(product, catName, categoriesList, isInterState);
    const formattedDescription = formatInvoiceProductDescription(product);
    const searchToken = resolveProductSearchDisplayToken(product);

    const matchedCat = findMatchingCategory(catName, categoriesList);
    const pricing = resolveSmartOpticalPricing({
      price,
      categories: [catName, product.category, matchedCat?.code],
      inventoryId: product.id,
      barcode: product.barcode,
      productCode: product.productCode,
      sku: product.sku,
    });
    const isNegAllowed =
      typeof product.allowNegativeStock === "boolean"
        ? product.allowNegativeStock
        : typeof matchedCat?.allowNegativeStock === "boolean"
        ? matchedCat.allowNegativeStock
        : true;

    if (maxStock <= 0) {
      if (isNegAllowed) {
        toast.warning(`Backorder: "${prodName}" has ${maxStock} units in stock. It will be billed with negative inventory.`);
      } else {
        toast.error(`Out of stock! "${prodName}" has 0 units available.`);
      }
    }

    return {
      inventoryId: product.id as string,
      description: formattedDescription,
      category: catName,
      barcode: barcodeVal,
      productCode: prodCode,
      sku: cleanProductToken(product.sku) || prodCode || "N/A",
      unitPrice: pricing.unitPrice,
      defaultQuantity: pricing.defaultQuantity,
      isPairDefaultQty: pricing.isPairDefaultQty,
      cgstPercent: gstRates.cgstPercent,
      sgstPercent: gstRates.sgstPercent,
      igstPercent: gstRates.igstPercent,
      totalGst: gstRates.totalGst,
      maxQty: maxStock,
      allowNegativeStock: isNegAllowed,
      searchQuery: searchToken,
      prodName,
    };
  };

  const loadProductByBarcode = (product: any) => {
    const existingIndex = lineItems.findIndex(
      (item) => item.inventoryId === product.id
    );

    if (existingIndex !== -1) {
      const currentQty = lineItems[existingIndex].quantity === "" ? 0 : Number(lineItems[existingIndex].quantity);
      const newQty = currentQty + 1;
      const maxStock = parseInt(product.quantity ?? product.stockQuantity, 10) || 0;
      if (newQty > maxStock) {
        toast.warning(`Scanned quantity exceeds available stock (${maxStock} units) for "${product.name || product.productName}"`);
      }
      updateLineItem(existingIndex, { quantity: newQty });
      toast.success(`Incremented quantity for "${product.name || product.productName}" to ${newQty}.`);
      return;
    }

    const lastIndex = lineItems.length - 1;
    const lastItem = lineItems[lastIndex];
    const isEmpty = lastItem && !lastItem.inventoryId && lastItem.searchQuery === "" && lastItem.description === "";
    const targetIndex = isEmpty ? lastIndex : lineItems.length;

    const extracted = extractProductBillingFields(product);
    const price = extracted.unitPrice;
    const defaultQty = extracted.defaultQuantity;
    const initialLineItem = recalculateInvoiceLineItem(
      {
        ...createBlankLineItem(),
        inventoryId: extracted.inventoryId,
        description: extracted.description,
        category: extracted.category,
        barcode: extracted.barcode,
        productCode: extracted.productCode,
        sku: extracted.sku,
        quantity: defaultQty,
        unitPrice: price,
        sellingPrice: price,
        discountPercent: 0,
        discountAmount: 0,
        cgstPercent: extracted.cgstPercent,
        sgstPercent: extracted.sgstPercent,
        igstPercent: extracted.igstPercent,
        maxQty: extracted.maxQty,
        allowNegativeStock: extracted.allowNegativeStock,
        pricingMode: taxRule === "INCLUDE" ? "inclusive" : "exclusive",
        searchQuery: extracted.searchQuery,
        suggestions: [],
        showDropdown: false,
        isSearching: false,
      },
      taxRule === "INCLUDE" ? { sellingPrice: price } : { unitPrice: price },
      taxRule,
      isInterState,
      categoriesList
    );

    if (isEmpty) {
      const updated = [...lineItems];
      updated[targetIndex] = initialLineItem;
      setLineItems(ensureTrailingBlankRow(updated, createBlankLineItem));
    } else {
      setLineItems(ensureTrailingBlankRow([...lineItems, initialLineItem], createBlankLineItem));
    }
    toast.success(
      extracted.isPairDefaultQty
        ? `Loaded "${extracted.prodName}" (Qty: 2 pcs × ₹${price}).`
        : isPairPricedOpticalCategory(extracted.category)
        ? `Loaded "${extracted.prodName}" (Qty: 1 pc × ₹${price}).`
        : `Loaded "${extracted.prodName}" into billing.`
    );
  };

  const triggerBarcodeSearch = async () => {
    const val = barcodeInput.trim();
    if (!val) return;

    setIsBarcodeSearching(true);
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(val)}`);
      if (res.ok) {
        const data = await res.json();
        const products = data.inventory || [];
        const exactMatch = products.find(
          (prod: any) =>
            (prod.sku || "").trim().toLowerCase() === val.toLowerCase() ||
            (prod.productCode || "").trim().toLowerCase() === val.toLowerCase()
        );

        if (exactMatch) {
          loadProductByBarcode(exactMatch);
          setBarcodeInput(""); // Reset input
        } else {
          toast.error(`No exact SKU match found for barcode: "${val}"`);
        }
      } else {
        toast.error("Failed to query barcode index");
      }
    } catch (err) {
      console.error("Barcode lookup failed:", err);
      toast.error("Network error during barcode scan lookup");
    } finally {
      setIsBarcodeSearching(false);
    }
  };

  const focusRowProductSearchCell = (targetIndex: number) => {
    if (typeof window === "undefined") return;
    // Two animation frames ensure React has committed a newly appended trailing row before focusing.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const searchInput = document.querySelector(
          `input[data-product-search-index="${targetIndex}"]`
        ) as HTMLInputElement | null;
        if (searchInput) {
          searchInput.focus();
          searchInput.select();
        }
      });
    });
  };

  const handleSelectProduct = (index: number, product: any) => {
    if (searchTimeouts.current[index]) {
      clearTimeout(searchTimeouts.current[index]);
    }
    rowSearchSeqRef.current[index] = (rowSearchSeqRef.current[index] || 0) + 1;
    setDropdownTarget(null);
    setHighlightedProductIndex(0);

    const extracted = extractProductBillingFields(product);

    updateLineItem(index, {
      inventoryId: extracted.inventoryId,
      description: extracted.description,
      category: extracted.category,
      barcode: extracted.barcode,
      productCode: extracted.productCode,
      sku: extracted.sku,
      quantity: extracted.defaultQuantity,
      unitPrice: extracted.unitPrice,
      sellingPrice: extracted.unitPrice,
      discountPercent: 0,
      discountAmount: 0,
      cgstPercent: extracted.cgstPercent,
      sgstPercent: extracted.sgstPercent,
      igstPercent: extracted.igstPercent,
      maxQty: extracted.maxQty,
      allowNegativeStock: extracted.allowNegativeStock,
      pricingMode: taxRule === "INCLUDE" ? "inclusive" : "exclusive",
      searchQuery: extracted.searchQuery,
      suggestions: [],
      showDropdown: false,
      isSearching: false,
    });
    toast.success(
      extracted.isPairDefaultQty
        ? `Loaded "${extracted.prodName}" (Qty: 2 pcs × ₹${extracted.unitPrice}).`
        : isPairPricedOpticalCategory(extracted.category)
        ? `Loaded "${extracted.prodName}" (Qty: 1 pc × ₹${extracted.unitPrice}).`
        : `Loaded "${extracted.prodName}" into billing row.`
    );
    focusRowProductSearchCell(index + 1);
  };

  const handleProductSearchKeyDown = async (
    e: React.KeyboardEvent<HTMLInputElement>,
    index: number
  ) => {
    const row = lineItems[index];
    if (!row) return;
    const suggestions = row.suggestions || [];
    const isOpen = Boolean(row.showDropdown && suggestions.length > 0);

    if (e.key === "ArrowDown" && suggestions.length > 0) {
      e.preventDefault();
      e.stopPropagation();
      if (!row.showDropdown) {
        updateDropdownCoords(index);
        setLineItems((prev) =>
          prev.map((item, idx) => (idx === index ? { ...item, showDropdown: true } : item))
        );
      }
      const nextIdx = (highlightedProductIndex + 1) % suggestions.length;
      setHighlightedProductIndex(nextIdx);
      requestAnimationFrame(() => {
        document
          .querySelector(`[data-product-suggestion-index="${nextIdx}"]`)
          ?.scrollIntoView({ block: "nearest" });
      });
      return;
    }

    if (e.key === "ArrowUp" && suggestions.length > 0) {
      e.preventDefault();
      e.stopPropagation();
      const prevIdx = (highlightedProductIndex - 1 + suggestions.length) % suggestions.length;
      setHighlightedProductIndex(prevIdx);
      requestAnimationFrame(() => {
        document
          .querySelector(`[data-product-suggestion-index="${prevIdx}"]`)
          ?.scrollIntoView({ block: "nearest" });
      });
      return;
    }

    if (e.key === "Escape" && isOpen) {
      e.preventDefault();
      e.stopPropagation();
      setDropdownTarget(null);
      setLineItems((prev) =>
        prev.map((item, idx) => (idx === index ? { ...item, showDropdown: false } : item))
      );
      return;
    }

    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      if (searchTimeouts.current[index]) {
        clearTimeout(searchTimeouts.current[index]);
      }

      // Case 1: Suggestions already loaded -> select active/top product cleanly (also moves focus to next blank row)
      if (suggestions.length > 0) {
        const chosen = suggestions[highlightedProductIndex] ?? suggestions[0];
        if (chosen) {
          handleSelectProduct(index, chosen);
          return;
        }
      }

      // If this row already has a selected inventory product and the dropdown is closed,
      // pressing Enter should preserve user edits (Qty, Price, Disc, Total) and advance to the next cell.
      if (row.inventoryId && !isOpen) {
        setDropdownTarget(null);
        handleEnterKeyNavigation(e);
        return;
      }

      // Case 2: Fast scanner/typing before debounce -> run immediate ranked lookup
      const q = (row.searchQuery || "").trim();
      if (q.length > 0) {
        const seq = (rowSearchSeqRef.current[index] = (rowSearchSeqRef.current[index] || 0) + 1);
        setLineItems((prev) =>
          prev.map((item, idx) => (idx === index ? { ...item, isSearching: true } : item))
        );

        try {
          const offlineRaw = isViewingOtherBranch
            ? []
            : await searchInventoryOffline(shopId || "", q);
          let candidates = rankProductSuggestions(offlineRaw || [], q);
          const qUpper = q.toUpperCase();
          const hasExactOfflineMatch = candidates.some(
            (c) =>
              (c.sku || "").trim().toUpperCase() === qUpper ||
              (c.productCode || "").trim().toUpperCase() === qUpper
          );

          if (navigator.onLine && isOnline && (!hasExactOfflineMatch || candidates.length === 0)) {
            const res = await fetch(
              `/api/search?q=${encodeURIComponent(q)}&shopId=${encodeURIComponent(effectiveOnlineShopId)}`
            );
            if (res.ok) {
              const data = await res.json();
              const cloudCandidates = (data.inventory || []).map(normalizeCloudInventoryRecord);
              if (cloudCandidates.length > 0) {
                candidates = rankProductSuggestions([...cloudCandidates, ...candidates], q);
              }
            }
          }

          if (rowSearchSeqRef.current[index] !== seq) return;

          if (candidates.length > 0) {
            handleSelectProduct(index, candidates[0]);
            return;
          }
        } catch {
          // Proceed gracefully to custom item navigation below
        }

        setLineItems((prev) =>
          prev.map((item, idx) =>
            idx === index ? { ...item, showDropdown: false, isSearching: false } : item
          )
        );
      }

      setDropdownTarget(null);
      handleEnterKeyNavigation(e);
    }
  };

  /**
   * Smart Enter handler on the last editable column (Total) of a product row.
   * Preserves all row fields, commits any pending numeric input value, ensures a trailing
   * blank row exists, and advances focus cleanly to the next row or payment section.
   */
  const handleRowTotalKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    index: number,
    item: LineItem
  ) => {
    if (e.key !== "Enter") return;

    if (e.shiftKey) {
      return; // Let form Enter-navigation handle Shift+Enter reverse focus
    }

    const rawVal = e.currentTarget.value.trim();
    const parsedLiveTotal = rawVal === "" ? 0 : Math.max(0, parseFloat(rawVal) || 0);
    const hasPendingTotalEdit = rawVal !== "" && parsedLiveTotal !== item.rowTotal;

    if (hasPendingTotalEdit) {
      updateLineItem(index, { rowTotal: parsedLiveTotal });
    }

    const effectiveFilled = isLineItemFilled({
      ...item,
      rowTotal: hasPendingTotalEdit ? parsedLiveTotal : item.rowTotal,
    });

    if (effectiveFilled) {
      e.preventDefault();
      e.stopPropagation();
      setLineItems((prev) => ensureTrailingBlankRow(prev, createBlankLineItem));
      focusRowProductSearchCell(index + 1);
      return;
    }

    // Empty trailing blank row: let Enter advance cleanly past the table without altering any row
    handleEnterKeyNavigation(e);
  };

  // Close all row dropdowns when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as HTMLElement;
      if (!target.closest(".product-autocomplete-cell") && !target.closest(".product-autocomplete-portal")) {
        setLineItems((prev) => prev.map((item) => ({ ...item, showDropdown: false })));
        setDropdownTarget(null);
      }
      if (!target.closest(".state-autocomplete-wrapper")) {
        setShowStateSuggestions(false);
      }
      if (!target.closest(".patient-autocomplete-wrapper")) {
        setActiveSuggestField(null);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleReset = (e?: React.MouseEvent) => {
    if (e?.preventDefault) e.preventDefault();
    setSelectedCustomerId(null);
    setAvailablePastRx([]);
    setSelectedPastRxId("DEFAULT");
    const nowStr = formatDateTimeLocal();
    setInvoiceDateTime(nowStr);
    setIsCustomDate(false);
    setPrescribedAt(nowStr.split("T")[0]);
    setSoldBy("");
    setFullName("");
    setEmail("");
    setPhone("");
    setDob("");
    setGender("");
    setBloodGroup("");
    setReferredBy("");
    if (gstinDebounceRef.current) {
      clearTimeout(gstinDebounceRef.current);
      gstinDebounceRef.current = null;
    }
    setGstin("");
    setGstinVerifiedStatus(null);
    lastQueriedGstinRef.current = "";
    setGstTaxpayerMeta(null);
    setAddress("");
    setCity("");
    setState("");
    setPincode("");
    setChiefComplaint("");
    setFamilyHistory("");
    setSystemicIllness("");
    setAllergies("");

    setLensType("Single Vision");
    setDoctorName("");
    applyPrescriptionGroup(null);

    // Clear active timeouts
    Object.keys(searchTimeouts.current).forEach((k) =>
      clearTimeout(searchTimeouts.current[parseInt(k, 10)])
    );

    hasManualTaxRuleOverrideRef.current = false;
    setTaxRule(defaultTaxRuleRef.current);
    setLineItems([createBlankLineItem()]);
    setPaymentMethod("CASH");
    setPaymentType("FULL");
    setAmountPaidOverride("");
    setInvoiceNotes("");
    setDeliveryDays("");
    setDeliveryDate("");
    setCustomerStoreCredit(0);
    setUseStoreCredit(false);
    setCreditToApply("");
    toast.success("Form cleared successfully.");
  };

  const handleClearForm = handleReset;

  const handleSaveDraft = () => {
    try {
      const draft = {
        fullName,
        phone,
        email,
        dob,
        age,
        gender,
        gstin,
        address,
        city,
        state,
        pincode,
        referredBy,
        lineItems: billableLineItems.length > 0 ? billableLineItems : [createBlankLineItem()],
        paymentMethod,
        invoiceNotes,
      };
      localStorage.setItem("OM_INVOICE_DRAFT", JSON.stringify(draft));
      toast.success("Invoice draft saved locally.");
    } catch {
      toast.error("Failed to save draft.");
    }
  };

  // Active non-empty billing rows (automatically excludes trailing empty entry rows)
  const billableLineItems = lineItems.filter(isLineItemFilled);

  // Reactive Total Calculations (strictly over billable rows only)
  const calculatedSubtotal = billableLineItems.reduce(
    (sum, item) => sum + (item.quantity === "" ? 0 : item.quantity) * item.unitPrice,
    0
  );

  const calculatedDiscount = billableLineItems.reduce((sum, item) => sum + (item.discountAmount || 0), 0);
  const taxableValue = calculatedSubtotal - calculatedDiscount;

  const summedCGST = billableLineItems.reduce((sum, item) => sum + (item.cgstAmount || 0), 0);
  const summedSGST = billableLineItems.reduce((sum, item) => sum + (item.sgstAmount || 0), 0);
  const summedIGST = billableLineItems.reduce((sum, item) => sum + (item.igstAmount || 0), 0);

  const totalGSTTax = summedCGST + summedSGST + summedIGST;
  const rawGrandTotal = taxableValue + totalGSTTax;
  const { roundedTotal: grandTotal, roundOff } = roundUpToNearestRupee(rawGrandTotal);

  // Store Credit Calculations
  const availableCredit = customerStoreCredit;
  const parsedCreditInput = parseFloat(creditToApply) || 0;
  const maxAllowedCredit = Math.min(availableCredit, grandTotal);
  const appliedCredit = useStoreCredit
    ? Math.min(maxAllowedCredit, Math.max(0, parsedCreditInput))
    : 0;
  const netPayable = roundUpToNearestRupee(Math.max(0, grandTotal - appliedCredit)).roundedTotal;

  // Split calculations
  const finalAmountPaid = paymentType === "FULL" ? netPayable : parseFloat(amountPaidOverride) || 0;
  const finalBalanceDue = Math.max(0, Number((netPayable - finalAmountPaid).toFixed(2)));

  // Handle Form Submission (Save Patient + Unified Invoice)
  const handleSubmitInvoice = async (e: React.FormEvent) => {
    e.preventDefault();

    if (isPending) return;

    if (!fullName.trim()) {
      toast.error("Please enter patient Full Name.");
      return;
    }

    const phoneCheck = validateInvoiceCustomerPhone(phone, requireCustomerPhone);
    if (!phoneCheck.allowed) {
      toast.error(phoneCheck.reason || "Please enter a valid 10-digit mobile number.");
      return;
    }

    const validItems = billableLineItems.filter(
      (item) => (item.description || item.searchQuery || "").trim().length > 0 || item.unitPrice > 0 || item.rowTotal > 0
    );
    if (validItems.length === 0) {
      toast.error("Please add at least one billed product to the items ledger.");
      return;
    }

    // Verify blank descriptions or invalid quantities strictly on active/filled rows (never empty trailing rows)
    for (const item of validItems) {
      const itemDesc = (item.description || item.searchQuery || "").trim();
      if (!itemDesc) {
        toast.error("Please enter a product description or item name for all filled rows.");
        return;
      }
      if (item.quantity === "" || isNaN(item.quantity) || item.quantity <= 0) {
        toast.error(`Please enter a valid Quantity (greater than 0) for item "${itemDesc}".`);
        return;
      }
    }

    // Verify first-column product/barcode requirement (Lenses category is exempt; all other categories require a code/barcode/selection)
    for (const item of validItems) {
      const firstColCheck = validateFirstColumnProductIdentifier({
        description: item.description || item.searchQuery,
        category: item.category,
        inventoryId: item.inventoryId,
        searchQuery: item.searchQuery,
        barcode: item.barcode,
        productCode: item.productCode,
        sku: item.sku,
      });
      if (!firstColCheck.allowed) {
        toast.error(firstColCheck.reason);
        return;
      }

      const policyCheck = validateOrderItemAgainstInventoryPolicy(
        {
          description: item.description || item.searchQuery,
          category: item.category,
          inventoryId: item.inventoryId,
          quantity: Number(item.quantity) || 0,
          availableStock: item.inventoryId ? item.maxQty : null,
        },
        allowCustomProductOrder
      );
      if (!policyCheck.allowed) {
        toast.error(
          policyCheck.reason ||
            `"${item.description || item.searchQuery}" is not available in store inventory.`
        );
        return;
      }

      const isNegAllowed = item.allowNegativeStock !== false;
      if (item.inventoryId && !isNegAllowed && (item.quantity as number) > item.maxQty) {
        toast.error(
          `Out of stock! Billed count of ${item.quantity} for "${item.description || item.searchQuery}" exceeds available stock (${item.maxQty} left).`
        );
        return;
      }
    }

    setIsPending(true);
    const savingToast = toast.loading("Processing order booking and generating Order Form...");

    try {
      const customerNotes = gstTaxpayerMeta
        ? [
            `[GST Taxpayer Details]`,
            gstTaxpayerMeta.legalName ? `Legal Name: ${gstTaxpayerMeta.legalName}` : "",
            gstTaxpayerMeta.tradeName && gstTaxpayerMeta.tradeName !== gstTaxpayerMeta.legalName
              ? `Trade Name: ${gstTaxpayerMeta.tradeName}`
              : "",
            gstTaxpayerMeta.taxpayerType ? `Constitution: ${gstTaxpayerMeta.taxpayerType}` : "",
            gstTaxpayerMeta.pan ? `PAN: ${gstTaxpayerMeta.pan}` : "",
            gstTaxpayerMeta.status ? `Status: ${gstTaxpayerMeta.status}` : "",
          ]
            .filter(Boolean)
            .join(" | ")
        : undefined;

      const payload = {
        customer: {
          id: selectedCustomerId || undefined,
          fullName,
          email: email || undefined,
          phone: phoneCheck.normalizedPhone || "",
          dateOfBirth: dob || undefined,
          address: address || undefined,
          city: city || undefined,
          state: state || undefined,
          pincode: pincode || undefined,
          gender: gender || undefined,
          bloodGroup: bloodGroup || undefined,
          referredBy: referredBy || undefined,
          chiefComplaint: chiefComplaint || undefined,
          familyHistory: familyHistory || undefined,
          systemicIllness: systemicIllness || undefined,
          allergies: allergies || undefined,
          gstin: gstin.trim().toUpperCase() || undefined,
          notes: customerNotes || undefined,
        },
        ...(() => {
          const sub = buildMultiModeRxSubmission(rxModeState);
          const hasAnyRx = Boolean(sub.distanceEnabled || sub.nearEnabled || sub.contactLensEnabled);
          return {
            prescriptionEnabled: hasAnyRx,
            prescriptionType: {
              distance: sub.distanceEnabled,
              near: sub.nearEnabled,
              contactLens: sub.contactLensEnabled,
            },
            distancePrescription: sub.distancePrescription,
            nearPrescription: sub.nearPrescription,
            contactLensPrescription: sub.contactLensPrescription,
            rxCategory: sub.rxCategory,
          };
        })(),
        doctorName: rxModeState.doctorName || doctorName || undefined,
        prescribedAt: rxModeState.prescribedAt || prescribedAt || undefined,
        estimatedDelivery: deliveryDate || undefined,
        specialInstructions: undefined,
        prescriptionNotes: rxModeState.lensType || lensType || undefined,
        lensType: rxModeState.lensType || lensType || undefined,
        rxNumber: rxModeState.rxNumber || rxNumber || undefined,
        invoiceEnabled: true,
        invoiceItems: validItems.map((item) => {
          const qty = item.quantity === "" ? 0 : (item.quantity as number);
          const itemSubtotal = qty * item.unitPrice;
          const desc = (item.description || item.searchQuery || "Billed Product").trim();

          return {
            inventoryId: item.inventoryId || null,
            description: desc,
            category: item.category || "General",
            barcode: item.barcode || undefined,
            productCode: item.productCode || (!item.inventoryId && item.searchQuery?.trim() ? item.searchQuery.trim() : undefined),
            sku: item.sku || undefined,
            quantity: qty,
            unitPrice: item.unitPrice,
            subtotal: itemSubtotal,
            discountPercent: item.discountPercent || 0,
            discountAmount: item.discountAmount || 0,
            cgstPercent: item.cgstPercent || 0,
            cgstAmount: item.cgstAmount || 0,
            sgstPercent: item.sgstPercent || 0,
            sgstAmount: item.sgstAmount || 0,
            igstPercent: item.igstPercent || 0,
            igstAmount: item.igstAmount || 0,
          };
        }),
        discountPercent: calculatedSubtotal > 0 ? Number(((calculatedDiscount / calculatedSubtotal) * 100).toFixed(2)) : 0,
        taxPercent: taxableValue > 0 ? Number(((totalGSTTax / taxableValue) * 100).toFixed(2)) : 0,
        paymentMethod,
        creditApplied: appliedCredit,
        amountPaid: finalAmountPaid,
        balanceDue: finalBalanceDue,
        notes: invoiceNotes || undefined,
        soldBy: soldBy.trim() || undefined,
        deliveryDays: deliveryDays === "" ? 0 : deliveryDays,
        invoiceDate: safeToISOTimestamp(invoiceDateTime) || new Date().toISOString(),
      };

      // Offline mode submission: if device is offline, write directly to offline queue
      if (!isOnline || (typeof navigator !== "undefined" && !navigator.onLine)) {
        if (isViewingOtherBranch) {
          toast.error(
            `Offline billing is locked to your home branch${homeBranchName ? ` (${homeBranchName})` : ""}. Please reconnect or switch back to your home branch.`,
            { id: savingToast }
          );
          setIsPending(false);
          return;
        }
        try {
          const targetShop = shopId || (await offlineDB.getCurrentShopId()) || "";
          const targetOrg = (await offlineDB.getCurrentOrgId()) || "";
          const queuedInvoice = await enqueueOfflineInvoice(
            targetShop,
            targetOrg,
            payload
          );
          toast.success(
            `Offline invoice #${queuedInvoice.offlineInvoiceNumber} created! Ready for printing and will sync automatically when reconnected.`,
            { id: savingToast }
          );
          setIsPending(false);
          router.push(`/shop/invoices/offline/${queuedInvoice.id}`);
          return;
        } catch (offlineSaveErr: any) {
          console.error("Failed to save offline invoice:", offlineSaveErr);
          toast.error("Failed to save offline invoice to local device memory.", { id: savingToast });
          setIsPending(false);
          return;
        }
      }

      // Online submission: attempt cloud server action first
      try {
        const res = await registerPatientAndInvoiceAction(payload);
        const targetInvoiceId = res.data?.invoiceId || res.data?.invoice?.id;
        const targetReceiptId = res.data?.receiptId || res.data?.receipt?.id;

        if (res.success && (targetInvoiceId || targetReceiptId)) {
          toast.success(res.message || "Order booked and Order Form generated successfully.", { id: savingToast });
          setIsPending(false);
          // In all cases, navigate directly to the generated Order Form
          if (targetReceiptId) {
            router.push(`/shop/receipts/${targetReceiptId}`);
          } else if (targetInvoiceId) {
            router.push(`/shop/invoices/${targetInvoiceId}`);
          } else {
            router.push(`/shop/orders`);
          }
        } else {
          toast.error(res.message || "Failed to process patient invoice transaction.", {
            id: savingToast,
          });
          setIsPending(false);
        }
      } catch (actionOrNetworkErr: any) {
        console.warn("[NewInvoiceForm] Cloud invoice transaction failed, attempting offline queue fallback:", actionOrNetworkErr);
        if (isViewingOtherBranch) {
          toast.error(
            `Network unreachable. Offline billing is locked to your home branch${homeBranchName ? ` (${homeBranchName})` : ""}. Please retry when connected.`,
            { id: savingToast }
          );
          setIsPending(false);
          return;
        }
        try {
          const targetShop = shopId || (await offlineDB.getCurrentShopId()) || "";
          const targetOrg = (await offlineDB.getCurrentOrgId()) || "";
          const queuedInvoice = await enqueueOfflineInvoice(
            targetShop,
            targetOrg,
            payload
          );
          toast.success(
            `Network unreachable. Saved offline as #${queuedInvoice.offlineInvoiceNumber}! Will sync when reconnected.`,
            { id: savingToast }
          );
          setIsPending(false);
          router.push(`/shop/invoices/offline/${queuedInvoice.id}`);
        } catch (offlineErr: any) {
          toast.error(actionOrNetworkErr.message || "Unexpected transaction error occurred.", { id: savingToast });
          setIsPending(false);
        }
      }
    } catch (err: any) {
      toast.error(err.message || "Unexpected transaction error occurred.", { id: savingToast });
      setIsPending(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmitInvoice}
      onKeyDown={(e) => handleEnterKeyNavigation(e)}
      className="max-w-[1440px] mx-auto space-y-2.5 pb-6 select-none animate-fade-in text-slate-800"
    >
      {/* Compact Top Header Row — Single Streamlined Industrial Strip */}
      <div className="bg-white border border-slate-300 rounded-lg shadow-2xs px-3 py-1.5 flex flex-wrap md:flex-nowrap items-center justify-between gap-2.5">
        {/* Left: Title with blue accent pill */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-1 h-4 rounded-full bg-[#2563eb] shrink-0" />
          <ReceiptText className="h-4 w-4 text-[#2563eb]" />
          <span className="text-xs font-black text-slate-900 tracking-tight">New Invoice</span>
          <span className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider">/ Invoicing</span>
        </div>

        {/* Right / Inline Fields Strip */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full md:w-auto justify-end">
          {/* REGISTRATION ID */}
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[9.5px] font-extrabold uppercase text-slate-500 tracking-wider hidden xl:inline">Reg ID:</span>
            <div className="relative">
              <input
                type="text"
                value={regId}
                readOnly
                title="Registration ID"
                className="w-32 h-7 pl-2 pr-6 rounded border border-slate-300 bg-slate-50/80 text-[11px] font-bold text-slate-700 focus:outline-none select-all hover:border-slate-400 transition-colors shadow-2xs"
              />
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(regId);
                  toast.success("Registration ID copied!");
                }}
                className="absolute right-1.5 top-1.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                title="Copy ID"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* INVOICE DATE & TIME */}
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[9.5px] font-extrabold uppercase text-slate-500 tracking-wider hidden xl:inline">Date:</span>
            <div className="relative">
              <input
                type="datetime-local"
                value={invoiceDateTime}
                onChange={(e) => handleInvoiceDateTimeChange(e.target.value)}
                title="Invoice Date & Time"
                className={`w-44 h-7 pl-6 ${isCustomDate ? "pr-10" : "pr-2"} rounded border text-[11px] font-bold text-slate-800 focus:outline-none focus:ring-1 transition-all shadow-2xs hover:border-slate-400 ${
                  isFutureDate
                    ? "border-amber-300 bg-amber-50/20 focus:ring-amber-500/20 focus:border-amber-500"
                    : "border-slate-300 bg-white focus:ring-[#2563eb]/20 focus:border-[#2563eb]"
                }`}
              />
              <Calendar className="absolute left-1.5 top-1.5 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
              {isCustomDate && (
                <button
                  type="button"
                  onClick={handleResetDateTimeToNow}
                  title="Reset to current time"
                  className="absolute right-1 top-1 h-5 px-1 text-[9px] font-extrabold text-[#2563eb] bg-blue-50 hover:bg-blue-100 rounded transition-colors cursor-pointer"
                >
                  Now
                </button>
              )}
            </div>
            {isFutureDate && (
              <span className="text-[9px] font-bold text-amber-700 bg-amber-50 px-1 py-0.5 rounded border border-amber-200 shrink-0">
                Future
              </span>
            )}
            {isBackdated && !isFutureDate && (
              <span className="text-[9px] font-bold text-indigo-700 bg-indigo-50 px-1 py-0.5 rounded border border-indigo-200 shrink-0">
                Backdated
              </span>
            )}
          </div>

          {/* REFERRED BY */}
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[9.5px] font-extrabold uppercase text-slate-500 tracking-wider hidden xl:inline">Ref:</span>
            <div className="relative">
              <input
                type="text"
                list="referred-by-suggestions"
                placeholder="Referred By..."
                value={referredBy}
                onChange={(e) => setReferredBy(e.target.value)}
                className="w-36 h-7 pl-6 pr-2 rounded border border-slate-300 bg-white text-[11px] font-bold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#2563eb]/20 focus:border-[#2563eb] transition-all shadow-2xs hover:border-slate-400"
              />
              <User className="absolute left-1.5 top-1.5 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
              <datalist id="referred-by-suggestions">
                {referredBySuggestions.map((ref, idx) => (
                  <option key={idx} value={ref} />
                ))}
              </datalist>
            </div>
          </div>

          {/* Clear Form */}
          <button
            type="button"
            onClick={handleClearForm}
            className="h-7 px-2 rounded border border-rose-200 bg-rose-50/50 hover:bg-rose-50 hover:border-rose-300 text-[10.5px] font-bold text-rose-600 shadow-2xs flex items-center gap-1 transition-colors cursor-pointer shrink-0"
            title="Reset all form fields"
          >
            <RotateCcw className="h-3 w-3 text-rose-400" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {/* OFFLINE STATUS NOTICE BANNER */}
      {typeof navigator !== "undefined" && !navigator.onLine && (
        <div className="p-2.5 rounded-lg bg-amber-50/80 border border-amber-200 flex items-center justify-between gap-2.5 text-amber-900 text-xs shadow-xs">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
            <div>
              <span className="font-extrabold block sm:inline mr-1">Offline Billing Active:</span>
              <span className="text-amber-800 font-medium">
                Searching cached databank. Invoices are stored in local device memory and can be printed immediately.
              </span>
            </div>
          </div>
          <span className="px-2 py-0.5 rounded-md bg-amber-200/80 text-amber-900 text-[10px] font-extrabold uppercase shrink-0">
            Auto-Sync on Reconnect
          </span>
        </div>
      )}

      {/* ── 2-COLUMN LAYOUT: Customer Details (left) | Clinical Prescription (right) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start min-w-0">

      {/* SECTION 1: CUSTOMER & INVOICE DETAILS */}
      <div className="bg-white border border-slate-300 rounded-lg shadow-2xs overflow-hidden min-w-0">
        <div className="py-1.5 px-3.5 bg-slate-50 border-b border-slate-300 rounded-t-lg flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-1 h-4 rounded-full bg-[#2563eb] shrink-0" />
            <UserCheck className="h-3.5 w-3.5 text-[#2563eb]" />
            <h2 className="text-[11px] font-black uppercase tracking-wider text-slate-800">
              CUSTOMER & INVOICE DETAILS
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {customerStoreCredit > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-300">
                <Wallet className="h-3 w-3" />
                Credit: ₹{customerStoreCredit.toFixed(2)}
              </span>
            )}
            {selectedCustomerId ? (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-blue-50 text-[#2563eb] border border-blue-300 shadow-2xs animate-in fade-in">
                <UserCheck className="h-3 w-3" />
                <span>Patient Linked ({regId})</span>
                <button
                  type="button"
                  onClick={handleUnlinkPatient}
                  className="ml-1 p-0.5 rounded hover:bg-blue-200/60 text-blue-500 hover:text-blue-800 transition-colors cursor-pointer"
                  title="Unlink and register as new patient"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ) : (
              <span className="text-[10px] font-bold text-slate-400 hidden sm:inline-block">
                Type name or phone to auto-suggest
              </span>
            )}
          </div>
        </div>

        <div className="p-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-6 gap-2">
            {/* FULL NAME */}
            <div className="patient-autocomplete-wrapper relative sm:col-span-4">
              <label className="block text-[9.5px] font-extrabold uppercase text-slate-500 tracking-wider mb-0.5">
                FULL NAME <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <input
                  type="text"
                  required
                  placeholder="Rahul Sharma"
                  value={fullName}
                  onChange={(e) => handleFullNameChange(e.target.value)}
                  onFocus={() => {
                    if (fullName.trim().length >= 2 && patientSuggestions.length > 0) {
                      setActiveSuggestField("name");
                    }
                  }}
                  onKeyDown={handleSuggestKeyDown}
                  className="w-full h-7.5 pl-6 pr-6 rounded border border-slate-300 bg-white text-xs font-bold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#2563eb] focus:border-[#2563eb] transition-all shadow-2xs hover:border-slate-400"
                />
                <User className="absolute left-1.5 top-2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
                {isSearchingPatient && activeSuggestField === "name" && (
                  <Loader2 className="absolute right-2 top-2 h-3.5 w-3.5 text-[#2563eb] animate-spin pointer-events-none" />
                )}
              </div>
              {renderPatientSuggestionDropdown("name")}
            </div>

            {/* MOBILE NUMBER */}
            <div className="patient-autocomplete-wrapper relative sm:col-span-2">
              <label className="block text-[9.5px] font-extrabold uppercase text-slate-500 tracking-wider mb-0.5">
                MOBILE NUMBER{" "}
                {requireCustomerPhone ? (
                  <span className="text-rose-500">*</span>
                ) : (
                  <span className="text-[8.5px] font-bold text-slate-400 normal-case">
                    (Optional)
                  </span>
                )}
              </label>
              <div className="relative">
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  required={requireCustomerPhone}
                  placeholder={requireCustomerPhone ? "9876543210" : "Optional 10-digit mobile"}
                  value={phone}
                  onChange={(e) => handlePhoneChange(e.target.value)}
                  onFocus={() => {
                    if (phone.trim().length >= 3 && patientSuggestions.length > 0) {
                      setActiveSuggestField("phone");
                    }
                  }}
                  onKeyDown={handleSuggestKeyDown}
                  className="w-full h-7.5 pl-6 pr-6 rounded border border-slate-300 bg-white text-xs font-bold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#2563eb] focus:border-[#2563eb] transition-all shadow-2xs font-mono hover:border-slate-400"
                />
                <Phone className="absolute left-1.5 top-2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
                {isSearchingPatient && activeSuggestField === "phone" && (
                  <Loader2 className="absolute right-2 top-2 h-3.5 w-3.5 text-[#2563eb] animate-spin pointer-events-none" />
                )}
              </div>
              {renderPatientSuggestionDropdown("phone")}
            </div>

            {/* DATE OF BIRTH */}
            <div className="sm:col-span-2">
              <label className="block text-[9.5px] font-extrabold uppercase text-slate-500 tracking-wider mb-0.5">
                DATE OF BIRTH
              </label>
              <div className="relative">
                <input
                  type="date"
                  value={dob}
                  onChange={(e) => handleDobChange(e.target.value)}
                  className="w-full h-7.5 pl-6 pr-2 rounded border border-slate-300 bg-white text-xs font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#2563eb] focus:border-[#2563eb] transition-all shadow-2xs hover:border-slate-400"
                />
                <Calendar className="absolute left-1.5 top-2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
              </div>
            </div>

            {/* EMAIL */}
            <div className="sm:col-span-2">
              <label className="block text-[9.5px] font-extrabold uppercase text-slate-500 tracking-wider mb-0.5">
                EMAIL
              </label>
              <div className="relative">
                <input
                  type="email"
                  placeholder="rahul@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full h-7.5 pl-6 pr-2 rounded border border-slate-300 bg-white text-xs font-bold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#2563eb] focus:border-[#2563eb] transition-all shadow-2xs hover:border-slate-400"
                />
                <Mail className="absolute left-1.5 top-2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
              </div>
            </div>

            {/* GST NUMBER (GSTIN) */}
            <div className="sm:col-span-2">
              <div className="flex items-center justify-between mb-0.5">
                <label className="block text-[9.5px] font-extrabold uppercase text-slate-500 tracking-wider">
                  GST NUMBER (GSTIN)
                </label>
                {gstinVerifiedStatus && (
                  <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                    gstinVerifiedStatus.isCancelled
                      ? "bg-rose-50 text-rose-600 border border-rose-200"
                      : "bg-emerald-50 text-emerald-600 border border-emerald-200"
                  }`}>
                    {gstinVerifiedStatus.isCancelled ? "Cancelled" : "Active"}
                  </span>
                )}
              </div>
              <div className="relative">
                <input
                  type="text"
                  maxLength={15}
                  placeholder="07AAAAA0000A1Z5"
                  value={gstin}
                  onChange={(e) => {
                    const cleaned = e.target.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 15);
                    setGstin(cleaned);

                    // Always cancel any pending debounce timer on any change
                    if (gstinDebounceRef.current) {
                      clearTimeout(gstinDebounceRef.current);
                      gstinDebounceRef.current = null;
                    }

                    if (cleaned !== lastQueriedGstinRef.current) {
                      setGstinVerifiedStatus(null);
                      lastQueriedGstinRef.current = "";
                    }
                    const detectedState = getStateFromGSTIN(cleaned);
                    if (detectedState) {
                      setState(detectedState);
                    }

                    // Hybrid: 400ms debounce when valid 15-character GSTIN is entered AND feature is enabled for org
                    if (isGstAutofetchEnabled && cleaned.length === 15 && /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}[0-9A-Z]{2}$/.test(cleaned)) {
                      gstinDebounceRef.current = setTimeout(() => {
                        handleFetchGstinDetails(cleaned, false);
                      }, 400);
                    }
                  }}
                  className="w-full h-7.5 pl-6 pr-2 rounded border border-slate-300 bg-white text-xs font-bold font-mono uppercase text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#2563eb] focus:border-[#2563eb] transition-all shadow-2xs hover:border-slate-400"
                />
                <Building className="absolute left-1.5 top-2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
              </div>

              {/* Small Attached Button Below Input Box (Only shown if toggled ON for this organisation by admin) */}
              {isGstAutofetchEnabled && (
                <div className="mt-1 flex items-center gap-1.5 animate-in fade-in duration-150">
                  <button
                    type="button"
                    onClick={() => handleFetchGstinDetails(gstin, true)}
                    disabled={isVerifyingGstin || gstin.length !== 15}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold whitespace-nowrap select-none transition-all cursor-pointer shadow-2xs disabled:opacity-40 disabled:cursor-not-allowed ${
                      gstinVerifiedStatus && gstin && gstin === lastQueriedGstinRef.current
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200/80 hover:bg-emerald-100/70"
                        : "bg-blue-50 text-[#2563eb] border border-blue-200/80 hover:bg-blue-100/70 hover:border-blue-300"
                    }`}
                    title="Auto-fetch official trade name and address from GST registry"
                  >
                    {isVerifyingGstin ? (
                      <Loader2 className="h-3 w-3 animate-spin text-[#2563eb]" />
                    ) : gstinVerifiedStatus && gstin && gstin === lastQueriedGstinRef.current ? (
                      <Check className="h-3 w-3 text-emerald-600" />
                    ) : (
                      <Sparkles className="h-3 w-3 text-[#2563eb]" />
                    )}
                    <span>
                      {gstinVerifiedStatus && gstin && gstin === lastQueriedGstinRef.current
                        ? "Fetched"
                        : "Fetch GST Details"}
                    </span>
                  </button>

                  {isVerifyingGstin && (
                    <span className="text-[10px] font-medium text-blue-600 animate-pulse">
                      Verifying...
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* FULL ADDRESS */}
            <div className="sm:col-span-2">
              <label className="block text-[9.5px] font-extrabold uppercase text-slate-500 tracking-wider mb-0.5">
                FULL ADDRESS
              </label>
              <div className="relative">
                <input
                  type="text"
                  placeholder="742 Evergreen Terrace, Sector 14"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full h-7.5 pl-6 pr-2 rounded border border-slate-300 bg-white text-xs font-bold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#2563eb] focus:border-[#2563eb] transition-all shadow-2xs hover:border-slate-400"
                />
                <MapPin className="absolute left-1.5 top-2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
              </div>
            </div>

            {/* CITY */}
            <div className="sm:col-span-1">
              <label className="block text-[9.5px] font-extrabold uppercase text-slate-500 tracking-wider mb-0.5">
                CITY
              </label>
              <div className="relative">
                <input
                  type="text"
                  placeholder="Mumbai"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full h-7.5 pl-6 pr-1 rounded border border-slate-300 bg-white text-xs font-bold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#2563eb] focus:border-[#2563eb] transition-all shadow-2xs hover:border-slate-400"
                />
                <Building className="absolute left-1.5 top-2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
              </div>
            </div>

            {/* STATE */}
            <div className="sm:col-span-2">
              <label className="block text-[9.5px] font-extrabold uppercase text-slate-500 tracking-wider mb-0.5">
                STATE
              </label>
              <div className="relative">
                <select
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                  className="w-full h-7.5 pl-2 pr-6 rounded border border-slate-300 bg-white text-xs font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#2563eb] focus:border-[#2563eb] appearance-none cursor-pointer transition-all shadow-2xs hover:border-slate-400"
                >
                  <option value="">Select State</option>
                  {INDIAN_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
                <ChevronDown className="absolute right-1.5 top-2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
              </div>
            </div>

            {/* PIN CODE */}
            <div className="sm:col-span-1">
              <label className="block text-[9.5px] font-extrabold uppercase text-slate-500 tracking-wider mb-0.5">
                PIN CODE
              </label>
              <div className="relative">
                <input
                  type="text"
                  maxLength={6}
                  placeholder="122001"
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
                  className="w-full h-7.5 pl-5 pr-1 rounded border border-slate-300 bg-white text-xs font-bold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#2563eb] focus:border-[#2563eb] transition-all shadow-2xs hover:border-slate-400"
                />
                <MapPin className="absolute left-1 top-2 h-3 w-3 text-slate-400 pointer-events-none" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* RIGHT COLUMN: CLINICAL PRESCRIPTION */}
      <div className="flex flex-col gap-2 min-w-0">

      {/* SECTION 2: SPECT(S) RX / CLINICAL PRESCRIPTION */}
      <ClinicalPrescriptionCard
        values={{
          rxNumber: rxModeState.rxNumber,
          rxCategory: rxModeState.activeTab,
          lensType: rxModeState.lensType,
          doctorName: rxModeState.doctorName,
          prescribedAt: rxModeState.prescribedAt,
          ...rxModeState.specsDistance,
        }}
        modeValues={rxModeState}
        onModeValuesChange={(updated) => {
          setRxModeState(updated);
          if (updated.rxNumber !== undefined) setRxNumber(updated.rxNumber);
          if (updated.lensType !== undefined) setLensType(updated.lensType);
          if (updated.doctorName !== undefined) setDoctorName(updated.doctorName);
          if (updated.prescribedAt !== undefined) setPrescribedAt(updated.prescribedAt);
        }}
        doctorSuggestions={doctorSuggestions}
        hideDoctor={true}
        pastRxList={availablePastRx}
        selectedPastRxId={selectedPastRxId}
        onSelectPastRx={handleSelectPastRx}
      />
      </div>
      </div>

      {/* SECTION 3: PRODUCT SELECTION */}
      <div className="bg-white border border-slate-300 rounded-lg shadow-2xs overflow-hidden">
        <div className="py-1.5 px-3 bg-slate-50 border-b border-slate-300 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-1 h-4 rounded-full bg-[#2563eb] shrink-0" />
            <ShoppingCart className="h-4 w-4 text-[#2563eb]" />
            <h2 className="text-xs font-black uppercase tracking-wider text-slate-800">
              PRODUCT SELECTION
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="GST Mode"
              value={taxRule}
              onChange={(e) => handleTaxRuleChange(e.target.value as "EXCLUDE" | "INCLUDE")}
              className="px-2 py-0.5 rounded-md text-[10px] font-extrabold border bg-white text-slate-700 border-slate-300 hover:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/20 cursor-pointer"
              title="Choose whether selling price/MRP already includes GST or adds GST on top"
            >
              <option value="EXCLUDE">GST: Excluded</option>
              <option value="INCLUDE">GST: Included</option>
            </select>
            <span
              className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold border ${
                isInterState
                  ? "bg-amber-50 text-amber-700 border-amber-200"
                  : "bg-emerald-50 text-emerald-700 border-emerald-200"
              }`}
              title={
                isInterState
                  ? `Inter-State Supply (IGST applied): Customer State "${state}" differs from Store State "${shopState || "Store"}"`
                  : `Intra-State Supply (CGST + SGST applied): ${
                      state ? `Customer State "${state}" matches Store State "${shopState || state}"` : "Default Intra-State (State not specified)"
                    }`
              }
            >
              {isInterState ? "Inter-State (IGST)" : "Intra-State (CGST + SGST)"}
            </span>
            {!allowCustomProductOrder && (
              <span
                className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200"
                title="Custom non-inventory product booking is turned OFF in Owner Customization Settings. Only in-stock inventory items can be billed (Lenses category is exempt)."
              >
                Inventory Only (Lenses Exempt)
              </span>
            )}
            <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-blue-50 text-[#2563eb] border border-blue-200/80">
              {billableLineItems.length} {billableLineItems.length === 1 ? "Item" : "Items"}
            </span>
          </div>
        </div>

        <div className="p-0">
          <div className="overflow-hidden">
            <table className="w-full text-left text-xs border-collapse border-b border-slate-200" style={{ tableLayout: 'fixed' }}>
              <colgroup>
                <col style={{ width: '15%' }} />
                <col style={{ width: '11%' }} />
                <col style={{ width: '15%' }} />
                <col style={{ width: '4%' }} />
                <col style={{ width: '8%' }} />
                <col style={{ width: '6%' }} />
                <col style={{ width: '4%' }} />
                <col style={{ width: '8%' }} />
                <col style={{ width: '8%' }} />
                <col style={{ width: '8%' }} />
                <col style={{ width: '10%' }} />
                <col style={{ width: '3%' }} />
              </colgroup>
              <thead>
                <tr className="bg-slate-800 text-slate-100 text-[9.5px] font-bold uppercase tracking-wider border-b-2 border-slate-900">
                  <th className="py-2 px-1.5 border-r border-slate-700">Product</th>
                  <th className="py-2 px-1 border-r border-slate-700">Category</th>
                  <th className="py-2 px-1 border-r border-slate-700">Description</th>
                  <th className="py-2 px-0.5 text-center border-r border-slate-700">Qty</th>
                  <th className="py-2 px-1 text-right border-r border-slate-700">Price</th>
                  <th className="py-2 px-1 text-right border-r border-slate-700">Disc ₹</th>
                  <th className="py-2 px-0.5 text-center border-r border-slate-700">D%</th>
                  <th className="py-2 px-1 text-right border-r border-slate-700">CGST</th>
                  <th className="py-2 px-1 text-right border-r border-slate-700">SGST</th>
                  <th className="py-2 px-1 text-right border-r border-slate-700">IGST</th>
                  <th className="py-2 px-1 text-right border-r border-slate-700">Total</th>
                  <th className="py-2 px-0"></th>
                </tr>
              </thead>
              <tbody className="bg-white">
                {lineItems.map((item, index) => {
                  const codeOrBarcode = item.barcode || item.productCode || item.sku;
                  return (
                    <tr
                      key={index}
                      className="hover:bg-blue-50/20 transition-colors group"
                    >
                      {/* 1. Product Search */}
                      <td className="border-r border-b border-slate-200 bg-white p-0 relative product-autocomplete-cell transition-colors focus-within:bg-blue-50/40 focus-within:ring-1 focus-within:ring-inset focus-within:ring-[#2563eb] overflow-hidden">
                        <div className="relative flex flex-col justify-center min-h-[32px] px-1 py-0.5">
                          <div className="flex items-center">
                            <input
                              type="text"
                              role="combobox"
                              aria-autocomplete="list"
                              aria-expanded={Boolean(item.showDropdown && item.suggestions.length > 0)}
                              data-product-search-index={index}
                              value={item.searchQuery || ""}
                              onChange={(e) => {
                                handleRowSearchChange(index, e.target.value);
                                updateDropdownCoords(index);
                              }}
                              onKeyDown={(e) => handleProductSearchKeyDown(e, index)}
                              onFocus={() => {
                                updateDropdownCoords(index);
                                setHighlightedProductIndex(0);
                                if (item.suggestions.length > 0) {
                                  const updated = [...lineItems];
                                  updated[index].showDropdown = true;
                                  setLineItems(updated);
                                }
                              }}
                              placeholder={
                                isExemptCustomLensCategory(item.category)
                                  ? "Optional (Lenses)"
                                  : "Code / barcode *"
                              }
                              title={
                                item.searchQuery ||
                                (isExemptCustomLensCategory(item.category)
                                  ? "Optional for Lenses — or search lens catalog..."
                                  : "Required: Enter or scan barcode / product code...")
                              }
                              className="w-full bg-transparent border-0 rounded-none text-[11px] font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-0 p-0 truncate"
                            />
                            {item.isSearching && (
                              <Loader2 className="h-3 w-3 text-[#2563eb] animate-spin shrink-0 ml-0.5" />
                            )}
                          </div>
                          {codeOrBarcode && codeOrBarcode !== "N/A" && (
                            <div className="flex items-center mt-0.5 overflow-hidden">
                              <span
                                className="inline-flex items-center gap-0.5 text-[9px] font-mono font-bold text-blue-700 bg-blue-50 px-1 py-px rounded border border-blue-200/80 truncate max-w-full"
                                title={`Code: ${codeOrBarcode}`}
                              >
                                <Barcode className="h-2 w-2 shrink-0 text-blue-600" />
                                <span className="truncate">{codeOrBarcode}</span>
                              </span>
                            </div>
                          )}
                          {isLineItemFilled(item) &&
                            !validateFirstColumnProductIdentifier({
                              description: item.description || item.searchQuery,
                              category: item.category,
                              inventoryId: item.inventoryId,
                              searchQuery: item.searchQuery,
                              barcode: item.barcode,
                              productCode: item.productCode,
                              sku: item.sku,
                            }).allowed && (
                              <div className="flex items-center mt-0.5 overflow-hidden">
                                <span
                                  className="inline-flex items-center gap-0.5 text-[8.5px] font-bold px-1 py-px rounded truncate max-w-full text-rose-700 bg-rose-50 border border-rose-300"
                                  title="First column barcode/product code is required for non-lens categories. Only Lenses can be booked without a code."
                                >
                                  🚫 Code / Barcode required
                                </span>
                              </div>
                            )}
                          {!allowCustomProductOrder &&
                            isLineItemFilled(item) &&
                            !item.inventoryId &&
                            validateFirstColumnProductIdentifier({
                              description: item.description || item.searchQuery,
                              category: item.category,
                              inventoryId: item.inventoryId,
                              searchQuery: item.searchQuery,
                              barcode: item.barcode,
                              productCode: item.productCode,
                              sku: item.sku,
                            }).allowed &&
                            !isExemptCustomLensCategory(item.category) && (
                              <div className="flex items-center mt-0.5 overflow-hidden">
                                <span
                                  className="inline-flex items-center gap-0.5 text-[8.5px] font-bold px-1 py-px rounded truncate max-w-full text-rose-700 bg-rose-50 border border-rose-300"
                                  title="Custom non-inventory product booking is disabled. Select an item from inventory or choose Lenses category."
                                >
                                  🚫 Not in inventory (Select item or Lenses)
                                </span>
                              </div>
                            )}
                          {item.inventoryId && (item.maxQty <= 0 || (typeof item.quantity === "number" && item.quantity > item.maxQty)) && (
                            <div className="flex items-center mt-0.5 overflow-hidden">
                              <span
                                className={`inline-flex items-center gap-0.5 text-[8.5px] font-bold px-1 py-px rounded truncate max-w-full ${
                                  (!allowCustomProductOrder && !isExemptCustomLensCategory(item.category)) || item.allowNegativeStock === false
                                    ? "text-rose-700 bg-rose-50 border border-rose-300"
                                    : "text-amber-800 bg-amber-50 border border-amber-300"
                                }`}
                                title={
                                  (!allowCustomProductOrder && !isExemptCustomLensCategory(item.category)) || item.allowNegativeStock === false
                                    ? `Out of stock: available stock is ${Math.max(0, item.maxQty)}`
                                    : `Backorder: on-hand stock is ${item.maxQty}`
                                }
                              >
                                {(!allowCustomProductOrder && !isExemptCustomLensCategory(item.category)) || item.allowNegativeStock === false
                                  ? `🚫 Out of stock (${Math.max(0, item.maxQty)} left)`
                                  : `⚠️ Backorder (${item.maxQty} on hand)`}
                              </span>
                            </div>
                          )}
                        </div>
                      </td>

                      {/* 2. Category */}
                      <td className="border-r border-b border-slate-200 bg-white p-0 relative transition-colors focus-within:bg-blue-50/40 focus-within:ring-1 focus-within:ring-inset focus-within:ring-[#2563eb] overflow-hidden">
                        <div className="relative flex items-center min-h-[40px] px-1 py-1">
                          <select
                            value={resolveCanonicalCategoryName(item.category, categoriesList)}
                            onChange={(e) => {
                              const selectedCatName = e.target.value;
                              const newRates = resolveItemGstRates(null, selectedCatName, categoriesList, isInterState);
                              const matchedCat = findMatchingCategory(selectedCatName, categoriesList);
                              const usePairDefault = shouldDefaultToPairQuantity(
                                [selectedCatName, matchedCat?.code],
                                {
                                  inventoryId: item.inventoryId,
                                  barcode: item.barcode,
                                  productCode: item.productCode,
                                  sku: item.sku,
                                }
                              );
                              const shouldBumpQtyToTwo =
                                usePairDefault && (item.quantity === "" || Number(item.quantity) === 1);
                              updateLineItem(index, {
                                category: selectedCatName,
                                cgstPercent: newRates.cgstPercent,
                                sgstPercent: newRates.sgstPercent,
                                igstPercent: newRates.igstPercent,
                                ...(shouldBumpQtyToTwo ? { quantity: 2 } : {}),
                              });
                            }}
                            title={resolveCanonicalCategoryName(item.category, categoriesList)}
                            className="w-full bg-transparent border-0 rounded-none text-[11px] font-semibold text-slate-800 focus:outline-none focus:ring-0 cursor-pointer appearance-none pr-4 p-0 truncate"
                          >
                            {categoriesList.map((cat) => (
                              <option key={cat.id || cat.code || cat.name} value={cat.name}>
                                {cat.name}
                              </option>
                            ))}
                            {item.category &&
                              !categoriesList.some(
                                (c) =>
                                  (c.name && c.name.toLowerCase() === item.category.toLowerCase()) ||
                                  (c.code && c.code.toLowerCase() === item.category.toLowerCase())
                              ) && (
                                <option value={item.category}>
                                  {item.category}
                                </option>
                            )}
                          </select>
                          <ChevronDown className="absolute right-0.5 top-1/2 -translate-y-1/2 h-3 w-3 text-slate-400 pointer-events-none" />
                        </div>
                      </td>

                      {/* 3. Item Description */}
                      <td className="border-r border-b border-slate-200 bg-white p-0 relative transition-colors focus-within:bg-blue-50/40 focus-within:ring-1 focus-within:ring-inset focus-within:ring-[#2563eb] overflow-hidden">
                        <div className="flex items-center min-h-[40px] px-1.5 py-1">
                          <input
                            type="text"
                            value={item.description}
                            onChange={(e) => updateLineItem(index, { description: e.target.value })}
                            placeholder="Name, brand, model..."
                            title={item.description || "Enter item name, brand, model & specs"}
                            className="w-full bg-transparent border-0 rounded-none text-[11px] font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-0 p-0 truncate"
                          />
                        </div>
                      </td>

                      {/* 4. Quantity */}
                      <td className="border-r border-b border-slate-200 bg-white p-0 relative transition-colors focus-within:bg-blue-50/40 focus-within:ring-1 focus-within:ring-inset focus-within:ring-[#2563eb]">
                        <div className="flex items-center justify-center min-h-[32px] px-0.5">
                          <input
                            type="number"
                            inputMode="numeric"
                            min="1"
                            data-row-qty-index={index}
                            value={item.quantity === "" || isNaN(item.quantity as number) ? "" : item.quantity}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateLineItem(index, { quantity: val === "" ? "" : Math.max(1, parseInt(val, 10)) });
                            }}
                            placeholder="1"
                            title={`Qty: ${item.quantity}`}
                            className="w-full text-center bg-transparent border-0 rounded-none font-bold text-slate-800 text-[11px] focus:outline-none focus:ring-0 p-0"
                          />
                        </div>
                      </td>

                      {/* 5. Price (scales with Quantity: qty × unitPrice) */}
                      <td className="border-r border-b border-slate-200 bg-white p-0 relative transition-colors focus-within:bg-blue-50/40 focus-within:ring-1 focus-within:ring-inset focus-within:ring-[#2563eb]">
                        <div className="flex items-center justify-end min-h-[40px] px-1">
                          {(() => {
                            const perUnitPrice =
                              taxRule === "INCLUDE"
                                ? item.sellingPrice ?? item.unitPrice
                                : item.unitPrice;
                            const lineDisplayPrice = computeLineDisplayPrice(
                              item.quantity,
                              perUnitPrice
                            );
                            const qtyNum =
                              item.quantity === "" ? 0 : Number(item.quantity) || 0;
                            return (
                              <input
                                type="number"
                                inputMode="decimal"
                                step="any"
                                min="0"
                                value={lineDisplayPrice === 0 ? "" : lineDisplayPrice}
                                onChange={(e) => {
                                  const nextLineVal = Math.max(
                                    0,
                                    parseFloat(e.target.value) || 0
                                  );
                                  const nextPerUnit = resolveUnitPriceFromLinePrice(
                                    nextLineVal,
                                    item.quantity
                                  );
                                  updateLineItem(
                                    index,
                                    taxRule === "INCLUDE"
                                      ? { sellingPrice: nextPerUnit }
                                      : { unitPrice: nextPerUnit }
                                  );
                                }}
                                placeholder="0"
                                title={
                                  qtyNum > 1
                                    ? `Line Price (${qtyNum} × ₹${Number(perUnitPrice || 0).toFixed(2)}): ₹${lineDisplayPrice.toFixed(2)}`
                                    : taxRule === "INCLUDE"
                                    ? `Selling Price (GST Included): ₹${perUnitPrice}`
                                    : `Price (Excl. GST): ₹${perUnitPrice}`
                                }
                                className="w-full text-right font-mono font-bold text-[11px] text-slate-800 bg-transparent border-0 rounded-none focus:outline-none focus:ring-0 p-0 tabular-nums"
                              />
                            );
                          })()}
                        </div>
                      </td>

                      {/* 6. Discount ₹ */}
                      <td className="border-r border-b border-slate-200 bg-white p-0 relative transition-colors focus-within:bg-blue-50/40 focus-within:ring-1 focus-within:ring-inset focus-within:ring-[#2563eb]">
                        <div className="flex items-center justify-end min-h-[40px] px-1">
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="any"
                            placeholder="0"
                            value={(() => {
                              if (taxRule === "INCLUDE") {
                                const grossInc = (Number(item.quantity) || 0) * (item.sellingPrice ?? item.unitPrice ?? 0);
                                const incDisc = Number(Math.max(0, grossInc - (item.rowTotal || 0)).toFixed(2));
                                return incDisc === 0 ? "" : incDisc;
                              }
                              return item.discountAmount === 0 ? "" : item.discountAmount;
                            })()}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === "") {
                                updateLineItem(index, { discountAmount: 0 });
                                return;
                              }
                              const parsed = parseFloat(val);
                              if (!isNaN(parsed)) {
                                const effectivePrice =
                                  taxRule === "INCLUDE" ? item.sellingPrice ?? item.unitPrice ?? 0 : Number(item.unitPrice) || 0;
                                const lineSubtotal = (Number(item.quantity) || 0) * effectivePrice;
                                const clamped = lineSubtotal > 0 ? Math.min(lineSubtotal, Math.max(0, parsed)) : Math.max(0, parsed);
                                updateLineItem(index, { discountAmount: clamped });
                              }
                            }}
                            title={`Disc: ₹${item.discountAmount}`}
                            className="w-full text-right font-mono font-bold text-[11px] text-slate-800 bg-transparent border-0 rounded-none focus:outline-none focus:ring-0 p-0 tabular-nums"
                          />
                        </div>
                      </td>

                      {/* 7. Discount % */}
                      <td className="border-r border-b border-slate-200 bg-white p-0 relative transition-colors focus-within:bg-blue-50/40 focus-within:ring-1 focus-within:ring-inset focus-within:ring-[#2563eb]">
                        <div className="flex items-center justify-center min-h-[40px] px-0.5">
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            max="100"
                            step="any"
                            placeholder="0"
                            value={item.discountPercent === 0 ? "" : item.discountPercent}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === "") {
                                updateLineItem(index, { discountPercent: 0 });
                                return;
                              }
                              const parsed = parseFloat(val);
                              if (!isNaN(parsed)) {
                                const clamped = Math.min(100, Math.max(0, parsed));
                                updateLineItem(index, { discountPercent: clamped });
                              }
                            }}
                            title={`Disc: ${item.discountPercent}%`}
                            className="w-full text-center font-mono font-bold text-[11px] text-slate-800 bg-transparent border-0 rounded-none focus:outline-none focus:ring-0 p-0 tabular-nums"
                          />
                        </div>
                      </td>

                      {/* 8. CGST — amount top, rate% bottom */}
                      <td className="border-r border-b border-slate-200 bg-white p-0 relative transition-colors focus-within:bg-blue-50/40 focus-within:ring-1 focus-within:ring-inset focus-within:ring-[#2563eb]">
                        <div className="flex flex-col items-stretch justify-center min-h-[40px] px-1 py-0.5">
                          <input
                            type="number"
                            inputMode="decimal"
                            step="any"
                            min="0"
                            placeholder="0"
                            value={item.cgstAmount === 0 ? "" : item.cgstAmount}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateLineItem(index, { cgstAmount: val === "" ? 0 : Math.max(0, parseFloat(val) || 0) });
                            }}
                            title={`CGST: ₹${item.cgstAmount.toFixed(2)}`}
                            className="w-full text-right font-mono font-bold text-[11px] text-slate-800 bg-transparent border-0 rounded-none focus:outline-none focus:ring-0 p-0 tabular-nums"
                          />
                          <div className="flex items-center justify-end gap-px mt-px">
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              max="100"
                              step="any"
                              placeholder="0"
                              value={item.cgstPercent === 0 ? "" : item.cgstPercent}
                              onChange={(e) => {
                                const val = e.target.value;
                                updateLineItem(index, { cgstPercent: val === "" ? 0 : Math.max(0, parseFloat(val) || 0) });
                              }}
                              title={`CGST Rate: ${item.cgstPercent}%`}
                              className="w-7 text-right font-mono font-medium text-[9px] text-slate-400 bg-transparent border-0 rounded-none focus:outline-none focus:ring-0 focus:text-slate-700 p-0 tabular-nums"
                            />
                            <span className="text-[9px] text-slate-400 font-medium select-none">%</span>
                          </div>
                        </div>
                      </td>

                      {/* 9. SGST — amount top, rate% bottom */}
                      <td className="border-r border-b border-slate-200 bg-white p-0 relative transition-colors focus-within:bg-blue-50/40 focus-within:ring-1 focus-within:ring-inset focus-within:ring-[#2563eb]">
                        <div className="flex flex-col items-stretch justify-center min-h-[40px] px-1 py-0.5">
                          <input
                            type="number"
                            inputMode="decimal"
                            step="any"
                            min="0"
                            placeholder="0"
                            value={item.sgstAmount === 0 ? "" : item.sgstAmount}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateLineItem(index, { sgstAmount: val === "" ? 0 : Math.max(0, parseFloat(val) || 0) });
                            }}
                            title={`SGST: ₹${item.sgstAmount.toFixed(2)}`}
                            className="w-full text-right font-mono font-bold text-[11px] text-slate-800 bg-transparent border-0 rounded-none focus:outline-none focus:ring-0 p-0 tabular-nums"
                          />
                          <div className="flex items-center justify-end gap-px mt-px">
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              max="100"
                              step="any"
                              placeholder="0"
                              value={item.sgstPercent === 0 ? "" : item.sgstPercent}
                              onChange={(e) => {
                                const val = e.target.value;
                                updateLineItem(index, { sgstPercent: val === "" ? 0 : Math.max(0, parseFloat(val) || 0) });
                              }}
                              title={`SGST Rate: ${item.sgstPercent}%`}
                              className="w-7 text-right font-mono font-medium text-[9px] text-slate-400 bg-transparent border-0 rounded-none focus:outline-none focus:ring-0 focus:text-slate-700 p-0 tabular-nums"
                            />
                            <span className="text-[9px] text-slate-400 font-medium select-none">%</span>
                          </div>
                        </div>
                      </td>

                      {/* 10. IGST — amount top, rate% bottom */}
                      <td className="border-r border-b border-slate-200 bg-white p-0 relative transition-colors focus-within:bg-blue-50/40 focus-within:ring-1 focus-within:ring-inset focus-within:ring-[#2563eb]">
                        <div className="flex flex-col items-stretch justify-center min-h-[40px] px-1 py-0.5">
                          <input
                            type="number"
                            inputMode="decimal"
                            step="any"
                            min="0"
                            placeholder="0"
                            value={item.igstAmount === 0 ? "" : item.igstAmount}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateLineItem(index, { igstAmount: val === "" ? 0 : Math.max(0, parseFloat(val) || 0) });
                            }}
                            title={`IGST: ₹${item.igstAmount.toFixed(2)}`}
                            className="w-full text-right font-mono font-bold text-[11px] text-slate-800 bg-transparent border-0 rounded-none focus:outline-none focus:ring-0 p-0 tabular-nums"
                          />
                          <div className="flex items-center justify-end gap-px mt-px">
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              max="100"
                              step="any"
                              placeholder="0"
                              value={item.igstPercent === 0 ? "" : item.igstPercent}
                              onChange={(e) => {
                                const val = e.target.value;
                                updateLineItem(index, { igstPercent: val === "" ? 0 : Math.max(0, parseFloat(val) || 0) });
                              }}
                              title={`IGST Rate: ${item.igstPercent}%`}
                              className="w-7 text-right font-mono font-medium text-[9px] text-slate-400 bg-transparent border-0 rounded-none focus:outline-none focus:ring-0 focus:text-slate-700 p-0 tabular-nums"
                            />
                            <span className="text-[9px] text-slate-400 font-medium select-none">%</span>
                          </div>
                        </div>
                      </td>

                      {/* 11. Row Total */}
                      <td className="border-r border-b border-slate-200 bg-slate-50/50 p-0 relative transition-colors focus-within:bg-blue-50/40 focus-within:ring-1 focus-within:ring-inset focus-within:ring-[#2563eb]">
                        <div className="flex items-center justify-end min-h-[40px] px-1">
                          <input
                            type="number"
                            inputMode="decimal"
                            step="any"
                            min="0"
                            placeholder="0.00"
                            data-row-total-index={index}
                            value={item.rowTotal === 0 ? "" : item.rowTotal}
                            onKeyDown={(e) => handleRowTotalKeyDown(e, index, item)}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateLineItem(index, {
                                rowTotal: val === "" ? 0 : Math.max(0, parseFloat(val) || 0),
                              });
                            }}
                            title={`Total Price: ₹${item.rowTotal.toFixed(2)} (Direct entry auto-calculates base price & GST)`}
                            className="w-full text-right font-mono font-black text-[11px] text-slate-900 bg-transparent border-0 rounded-none focus:outline-none focus:ring-0 p-0 tabular-nums placeholder:text-slate-400 placeholder:font-normal"
                          />
                        </div>
                      </td>

                      {/* 12. Delete */}
                      <td className="border-b border-slate-200 bg-white p-0 text-center align-middle">
                        <div className="flex items-center justify-center min-h-[40px]">
                          <button
                            type="button"
                            tabIndex={-1}
                            data-ignore-enter-nav="true"
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                e.stopPropagation();
                              }
                            }}
                            onClick={() => handleRemoveRow(index)}
                            title="Delete item row"
                            className="p-0.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer inline-flex items-center justify-center"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Table Footer Actions */}
          <div className="py-1.5 px-3 bg-slate-50/70 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleAddRow}
              className="h-7 px-2.5 border border-dashed border-slate-300 hover:border-[#2563eb]/60 hover:bg-blue-50/40 text-xs font-bold text-slate-600 hover:text-[#2563eb] rounded-md transition-all cursor-pointer flex items-center gap-1.5 self-start"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add another item</span>
            </button>

            {/* Quick Barcode Scanner Input */}
            <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-md px-2 py-0.5 focus-within:ring-1 focus-within:ring-[#2563eb] focus-within:border-[#2563eb] transition-all w-full sm:w-64 h-7">
              <Barcode className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <input
                type="text"
                placeholder="Click here & scan barcode..."
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    triggerBarcodeSearch();
                  }
                }}
                className="w-full bg-transparent text-xs font-bold outline-none text-slate-800 placeholder:text-slate-400"
              />
              {isBarcodeSearching && (
                <Loader2 className="h-3.5 w-3.5 text-[#2563eb] animate-spin shrink-0" />
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Autocomplete Dropdown Floating Portal (expands below section with zero container clipping) */}
      {isMounted &&
        dropdownTarget !== null &&
        lineItems[dropdownTarget.index]?.showDropdown &&
        lineItems[dropdownTarget.index]?.suggestions.length > 0 &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            style={{
              position: "fixed",
              top: `${dropdownTarget.rect.bottom + 4}px`,
              left: `${dropdownTarget.rect.left}px`,
              width: `${Math.max(340, dropdownTarget.rect.width)}px`,
              zIndex: 99999,
            }}
            className="product-autocomplete-portal bg-white border border-slate-200 rounded-xl shadow-2xl max-h-56 overflow-y-auto divide-y divide-slate-100 ring-1 ring-black/5 animate-in fade-in-0 zoom-in-95 duration-100"
          >
            {lineItems[dropdownTarget.index].suggestions.map((sug, sugIdx) => {
              const isHighlighted = sugIdx === highlightedProductIndex;
              return (
                <button
                  key={sug.id || sugIdx}
                  type="button"
                  data-product-suggestion-index={sugIdx}
                  onMouseEnter={() => setHighlightedProductIndex(sugIdx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const targetIdx = dropdownTarget.index;
                    handleSelectProduct(targetIdx, sug);
                  }}
                  className={`w-full text-left p-2.5 transition-colors flex items-center justify-between gap-2 group cursor-pointer ${
                    isHighlighted
                      ? "bg-blue-50/90 ring-1 ring-inset ring-blue-200"
                      : "hover:bg-blue-50/60"
                  }`}
                >
                  <div className="min-w-0">
                    <p className={`font-bold text-xs truncate ${isHighlighted ? "text-[#2563eb]" : "text-slate-800 group-hover:text-[#2563eb]"}`}>
                      {formatInvoiceProductDescription(sug)}
                    </p>
                    <div className="flex items-center gap-2 text-[10px] text-slate-400 font-semibold mt-0.5">
                      <span>Code: {cleanProductToken(sug.sku) || cleanProductToken(sug.productCode) || "N/A"}</span>
                      <span>•</span>
                      <span>Stock: {sug.stockQuantity ?? sug.stock_quantity ?? sug.quantity ?? 0}</span>
                    </div>
                  </div>
                  <div className="text-right shrink-0 flex flex-col items-end gap-0.5">
                    <span className="font-extrabold text-xs text-slate-900 block">
                      ₹{Number(sug.sellingPrice ?? sug.selling_price ?? sug.price ?? 0).toFixed(2)}
                    </span>
                    {isPairPricedOpticalCategory(sug.category) && (
                      shouldDefaultToPairQuantity([sug.category], {
                        inventoryId: sug.id,
                        barcode: sug.barcode,
                        productCode: sug.productCode,
                        sku: sug.sku,
                      }) ? (
                        <span className="text-[8.5px] font-bold px-1.5 py-px rounded bg-indigo-50 text-indigo-700 border border-indigo-200/80">
                          Qty: 2 Pair
                        </span>
                      ) : (
                        <span className="text-[8.5px] font-bold px-1.5 py-px rounded bg-slate-100 text-slate-600 border border-slate-200/80">
                          Qty: 1
                        </span>
                      )
                    )}
                    {isHighlighted && (
                      <span className="text-[9px] font-extrabold px-1.5 py-px rounded bg-blue-100 text-[#2563eb]">
                        Enter ↵
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>,
          document.body
        )}

      {/* SECTION 4: PAYMENT & INVOICE SUMMARY */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
        {/* Left: Payment Method, Payment Mode, Details & Remarks */}
        <div className="lg:col-span-8 bg-white border border-slate-300 rounded-lg shadow-2xs p-3 space-y-2.5">
          {/* Combined Step 1 (Payment Method) & Step 2 (Payment Mode) */}
          <div className="flex flex-wrap lg:flex-nowrap items-center justify-between gap-2.5 pb-2 border-b border-slate-100">
            {/* 1. Payment Method Pills */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-[#2563eb] text-white text-[9px] font-black shrink-0">1</span>
              <span className="text-[9.5px] font-extrabold uppercase text-slate-500 tracking-wider mr-1">Method:</span>
              {[
                { id: "CASH", label: "Cash", icon: DollarSign },
                { id: "CARD", label: "Card", icon: CreditCard },
                { id: "UPI", label: "UPI", icon: Smartphone },
                { id: "BANK_TRANSFER", label: "Bank", icon: Landmark },
              ].map((method) => {
                const IconComponent = method.icon;
                const active = paymentMethod === method.id;
                return (
                  <button
                    key={method.id}
                    type="button"
                    onClick={() => setPaymentMethod(method.id as any)}
                    className={`h-7 px-2.5 rounded border flex items-center gap-1 transition-all cursor-pointer text-xs ${
                      active
                        ? "border-[#2563eb] bg-blue-50/70 text-[#2563eb] font-bold shadow-2xs ring-1 ring-[#2563eb]/20"
                        : "border-slate-200 bg-white hover:bg-slate-50 text-slate-600 font-semibold"
                    }`}
                  >
                    <IconComponent className={`h-3 w-3 ${active ? "text-[#2563eb]" : "text-slate-400"}`} />
                    <span>{method.label}</span>
                  </button>
                );
              })}
            </div>

            {/* 2. Payment Mode Segmented Control */}
            <div className="flex items-center gap-1.5 shrink-0 ml-auto">
              <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-[#2563eb] text-white text-[9px] font-black shrink-0">2</span>
              <span className="text-[9.5px] font-extrabold uppercase text-slate-500 tracking-wider mr-1">Mode:</span>
              <div className="flex items-center bg-slate-100 p-0.5 rounded border border-slate-200 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setPaymentType("FULL")}
                  className={`h-6 px-2.5 rounded transition-all cursor-pointer text-xs ${
                    paymentType === "FULL"
                      ? "bg-[#2563eb] text-white shadow-2xs font-extrabold"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Full Payment
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentType("PARTIAL")}
                  className={`h-6 px-2.5 rounded transition-all cursor-pointer text-xs ${
                    paymentType === "PARTIAL"
                      ? "bg-[#2563eb] text-white shadow-2xs font-extrabold"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Partial Payment
                </button>
              </div>
            </div>
          </div>

          {/* 4-Field Row: Amount Paid, Balance Due, Sold By, Expected Delivery */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {/* Amount Paid */}
            <div>
              <label className="block text-[10px] font-extrabold uppercase text-slate-500 tracking-wider mb-0.5">
                AMOUNT PAID
              </label>
              <div className="relative">
                <span className="absolute left-2.5 top-2 text-slate-400 font-bold text-xs pointer-events-none">₹</span>
                <input
                  type="number"
                  step="any"
                  min="0"
                  max={netPayable}
                  value={paymentType === "FULL" ? netPayable.toFixed(2) : amountPaidOverride}
                  onChange={(e) => setAmountPaidOverride(e.target.value)}
                  disabled={paymentType === "FULL"}
                  className={`w-full h-7.5 pl-6 pr-2 rounded border text-xs font-bold transition-all shadow-2xs ${
                    paymentType === "FULL"
                      ? "bg-slate-50/70 border-slate-200 text-slate-700 font-extrabold"
                      : "bg-white border-slate-200 text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#2563eb]/20 focus:border-[#2563eb]"
                  }`}
                />
              </div>
            </div>

            {/* Balance Due */}
            <div>
              <label className="block text-[10px] font-extrabold uppercase text-slate-500 tracking-wider mb-0.5">
                BALANCE DUE
              </label>
              <div
                className={`w-full h-7.5 px-2 rounded border flex items-center justify-between text-xs font-black shadow-2xs ${
                  finalBalanceDue > 0
                    ? "bg-rose-50 border-rose-200 text-rose-600"
                    : "bg-slate-50/70 border-slate-200 text-slate-700"
                }`}
              >
                <span>₹</span>
                <span>{finalBalanceDue.toFixed(2)}</span>
              </div>
            </div>

            {/* Sold By */}
            <div>
              <label className="block text-[10px] font-extrabold uppercase text-slate-500 tracking-wider mb-0.5">
                SOLD BY (STAFF)
              </label>
              <div className="relative">
                <input
                  type="text"
                  list="staff-suggestions"
                  placeholder="Staff Name"
                  value={soldBy}
                  onChange={(e) => setSoldBy(e.target.value)}
                  className="w-full h-7.5 pl-6 pr-2 rounded border border-slate-300 bg-white text-xs font-bold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2563eb]/20 focus:border-[#2563eb] transition-all shadow-2xs"
                />
                <User className="absolute left-2 top-2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
                <datalist id="staff-suggestions">
                  {staffSuggestions.map((st, idx) => (
                    <option key={idx} value={st} />
                  ))}
                </datalist>
              </div>
            </div>

            {/* Expected Delivery */}
            <div>
              <div className="flex items-center justify-between mb-0.5">
                <label className="block text-[10px] font-extrabold uppercase text-slate-500 tracking-wider">
                  EXPECTED DELIVERY
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleDeliveryDaysPreset(0)}
                    className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold transition-colors cursor-pointer ${
                      deliveryDays === 0
                        ? "bg-[#2563eb] text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    0D
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeliveryDaysPreset(3)}
                    className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold transition-colors cursor-pointer ${
                      deliveryDays === 3
                        ? "bg-[#2563eb] text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    3D
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeliveryDaysPreset(7)}
                    className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold transition-colors cursor-pointer ${
                      deliveryDays === 7
                        ? "bg-[#2563eb] text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    7D
                  </button>
                  {deliveryDate && (
                    <button
                      type="button"
                      onClick={handleClearDelivery}
                      title="Clear Delivery Date"
                      className="px-1 py-0.5 rounded text-[9px] font-extrabold text-rose-500 hover:bg-rose-50 cursor-pointer"
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>
              <div className="relative">
                <input
                  type="text"
                  readOnly
                  placeholder="Select delivery date..."
                  value={formatDeliveryDisplay()}
                  onClick={() => {
                    try {
                      deliveryDateInputRef.current?.showPicker();
                    } catch {
                      deliveryDateInputRef.current?.focus();
                    }
                  }}
                  className="w-full h-7.5 pl-6 pr-6 rounded border border-slate-300 bg-white text-xs font-bold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2563eb]/20 focus:border-[#2563eb] transition-all shadow-2xs cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => {
                    try {
                      deliveryDateInputRef.current?.showPicker();
                    } catch {
                      deliveryDateInputRef.current?.focus();
                    }
                  }}
                  className="absolute left-2 top-2 text-slate-400 hover:text-[#2563eb] cursor-pointer"
                  title="Open Calendar"
                >
                  <Calendar className="h-3.5 w-3.5" />
                </button>
                {/* Hidden native date picker triggered by click */}
                <input
                  ref={deliveryDateInputRef}
                  type="date"
                  value={deliveryDate}
                  onChange={(e) => handleDeliveryDateChange(e.target.value)}
                  className="sr-only"
                  tabIndex={-1}
                  aria-hidden="true"
                />
                {deliveryDate ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleClearDelivery();
                    }}
                    className="absolute right-2 top-2 text-slate-400 hover:text-rose-500 cursor-pointer"
                    title="Clear"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        deliveryDateInputRef.current?.showPicker();
                      } catch {
                        deliveryDateInputRef.current?.focus();
                      }
                    }}
                    className="absolute right-2 top-2 text-slate-400 hover:text-[#2563eb] cursor-pointer"
                    title="Pick Date"
                  >
                    <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Invoice Notes & Remarks */}
          <div>
            <label className="block text-[10px] font-extrabold uppercase text-slate-500 tracking-wider mb-0.5">
              INVOICE NOTES & REMARKS
            </label>
            <textarea
              rows={1}
              data-enter-advance="true"
              placeholder="e.g. Anti-reflective coating requested. Call customer when frame arrives from lab. (Enter → Book Order, Shift+Enter → New line)"
              value={invoiceNotes}
              onChange={(e) => setInvoiceNotes(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                if (e.shiftKey && !e.ctrlKey && !e.metaKey) return; // allow multiline remark with Shift+Enter
                const submitBtn = bookOrderButtonRef.current;
                if (submitBtn && !submitBtn.disabled) {
                  e.preventDefault();
                  e.stopPropagation();
                  submitBtn.focus();
                  submitBtn.scrollIntoView({ block: "nearest", behavior: "smooth" });
                }
              }}
              className="w-full p-1.5 rounded border border-slate-300 bg-white text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#2563eb] focus:border-[#2563eb] transition-all shadow-2xs resize-none min-h-[30px] focus:min-h-[46px]"
            />
          </div>
        </div>

        {/* Right: Line Items Summary Card */}
        <div className="lg:col-span-4 bg-white border border-slate-300 rounded-lg shadow-2xs p-3 flex flex-col justify-between space-y-3">
          <div>
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
              <div className="w-1 h-4 rounded-full bg-[#2563eb] shrink-0" />
              <ReceiptText className="h-3.5 w-3.5 text-[#2563eb]" />
              <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-800">
                LINE ITEMS SUMMARY
              </h3>
            </div>

            <div className="py-2.5 space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-600 font-semibold">
                <span>Subtotal</span>
                <span className="font-bold text-slate-800">₹{calculatedSubtotal.toFixed(2)}</span>
              </div>

              <div className="flex justify-between text-slate-600 font-semibold">
                <span className="flex items-center gap-1.5">
                  Total GST Taxes <span className="text-slate-400 text-[10px]">ⓘ</span>
                  {taxRule === "INCLUDE" && (
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                      Included in Price
                    </span>
                  )}
                </span>
                <span className="font-bold text-slate-800">₹{totalGSTTax.toFixed(2)}</span>
              </div>

              <div className="flex justify-between text-slate-600 font-semibold">
                <span className="flex items-center gap-1">
                  Discount <span className="text-slate-400 text-[10px]">ⓘ</span>
                </span>
                <span className="font-bold text-emerald-600">-₹{calculatedDiscount.toFixed(2)}</span>
              </div>

              {customerStoreCredit > 0 && (
                <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Wallet className="h-3 w-3 text-emerald-600" />
                    <span className="text-xs font-bold text-emerald-800">
                      Store Credit (₹{customerStoreCredit.toFixed(2)})
                    </span>
                  </div>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useStoreCredit}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setUseStoreCredit(checked);
                        if (checked && (!creditToApply || parseFloat(creditToApply) <= 0)) {
                          setCreditToApply(maxAllowedCredit > 0 ? maxAllowedCredit.toFixed(2) : availableCredit.toFixed(2));
                        }
                      }}
                      className="rounded text-[#2563eb] focus:ring-[#2563eb]"
                    />
                    <span className="text-xs font-extrabold text-emerald-700">Apply</span>
                  </label>
                </div>
              )}

              {appliedCredit > 0 && (
                <div className="flex justify-between text-emerald-700 font-semibold bg-emerald-50/60 px-2 py-0.5 rounded-md border border-emerald-100">
                  <span>Store Credit Applied</span>
                  <span className="font-bold">-₹{appliedCredit.toFixed(2)}</span>
                </div>
              )}

              {roundOff > 0 && (
                <div className="flex justify-between text-slate-600 font-semibold">
                  <span>Round Off (Nearest ↑)</span>
                  <span className="font-bold text-slate-800">+₹{roundOff.toFixed(2)}</span>
                </div>
              )}

              <div className="pt-2 border-t border-slate-200/80 flex justify-between items-baseline">
                <span className="text-[11px] font-black uppercase text-slate-700 tracking-wider">
                  Grand Total
                </span>
                <span className="text-xl font-black text-[#2563eb] tracking-tight">
                  ₹{netPayable.toFixed(2)}
                </span>
              </div>

              {paymentType === "PARTIAL" && (
                <div className="pt-1.5 border-t border-slate-100 space-y-1 text-xs">
                  <div className="flex justify-between text-slate-600 font-semibold">
                    <span>Paid Now:</span>
                    <span className="font-bold text-slate-800">₹{finalAmountPaid.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-rose-600 font-extrabold">
                    <span>Balance Due:</span>
                    <span>₹{finalBalanceDue.toFixed(2)}</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={handleSaveDraft}
              className="w-1/3 h-9 border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold rounded-lg shadow-2xs flex items-center justify-center gap-1.5 cursor-pointer text-xs transition-all"
            >
              <Save className="h-3.5 w-3.5 text-slate-500" />
              <span>Save Draft</span>
            </Button>

            <Button
              ref={bookOrderButtonRef}
              type="submit"
              disabled={isPending}
              data-enter-submit="true"
              className="w-2/3 h-9 bg-[#1d4ed8] hover:bg-[#1e40af] text-white font-bold rounded-lg shadow-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 transition-all active:scale-[0.99] text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] focus-visible:ring-offset-2"
            >
              {isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Booking Order...</span>
                </>
              ) : (
                <>
                  <ReceiptText className="h-4 w-4" />
                  <span>Book Order</span>
                </>
              )}
            </Button>
          </div>
        </div>
      </div>

      {/* OPTOMETRY INDUSTRY DATALISTS FOR SMART PRESCRIPTION SELECTION */}
      <datalist id="sph-options">
        {SPH_OPTIONS.map((val) => (
          <option key={val} value={val} />
        ))}
      </datalist>

      <datalist id="cyl-options">
        {CYL_OPTIONS.map((val) => (
          <option key={val} value={val} />
        ))}
      </datalist>

      <datalist id="axis-options">
        {AXIS_OPTIONS.map((val) => (
          <option key={val} value={val} />
        ))}
      </datalist>

      <datalist id="dist-vn-options">
        {DISTANCE_VN_OPTIONS.map((val) => (
          <option key={val} value={val} />
        ))}
      </datalist>

      <datalist id="near-vn-options">
        {NEAR_VN_OPTIONS.map((val) => (
          <option key={val} value={val} />
        ))}
      </datalist>

      <datalist id="add-options">
        {ADD_OPTIONS.map((val) => (
          <option key={val} value={val} />
        ))}
      </datalist>
    </form>
  );
}
