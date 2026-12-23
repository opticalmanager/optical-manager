import { getStateCodeFromGSTIN } from "@/utils/gstin";

export type BillToBillTaxRule = "INCLUDE" | "EXCLUDE";

export interface BillToBillLineInput {
  quantity: number;
  unitPrice: number;
  discountAmount?: number;
  discountPercent?: number;
  gstPercent: number;
  taxRule: BillToBillTaxRule;
  isInterState: boolean;
}

export interface BillToBillLineComputed {
  grossAmount: number;
  discountAmount: number;
  netAmount: number;
  taxableValue: number;
  cgstPercent: number;
  sgstPercent: number;
  igstPercent: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTax: number;
  lineTotal: number;
}

export interface BillToBillTotals {
  subtotal: number;
  totalDiscount: number;
  totalTaxable: number;
  totalCgst: number;
  totalSgst: number;
  totalIgst: number;
  totalTax: number;
  rawTotal: number;
  roundOff: number;
  grandTotal: number;
}

function round2(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

/**
 * Returns true when an inventory item's cost price is absent, invalid, or <= 0.
 * Used to highlight rows in amber and block submission until staff enter a positive cost rate.
 */
export function isMissingCostPrice(value: unknown): boolean {
  if (value === null || value === undefined || value === "") return true;
  const num = Number(value);
  return !Number.isFinite(num) || num <= 0;
}

/**
 * Normalizes a buyer name for deduplication when GSTIN is absent.
 */
export function normalizePartyKey(name?: string | null): string {
  return (name || "").trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Determines whether a transaction is inter-state (IGST) based on the 2-digit state codes
 * of the seller and buyer GSTINs. Returns null when either GSTIN is missing/too short.
 */
export function detectInterStateFromGstin(
  sellerGstin?: string | null,
  buyerGstin?: string | null
): boolean | null {
  const sellerState = getStateCodeFromGSTIN(sellerGstin);
  const buyerState = getStateCodeFromGSTIN(buyerGstin);
  if (!sellerState || !buyerState) return null;
  return sellerState !== buyerState;
}

/**
 * Computes line-level taxable value, discount, CGST/SGST/IGST split, and line total
 * for both Tax-Inclusive ("INCLUDE", default for Bill-to-Bill) and Tax-Exclusive ("EXCLUDE").
 */
export function computeBillToBillLineTax(
  input: BillToBillLineInput
): BillToBillLineComputed {
  const qty = Math.max(0, Number(input.quantity) || 0);
  const rate = Math.max(0, Number(input.unitPrice) || 0);
  const gstPct = Math.max(0, Math.min(100, Number(input.gstPercent) || 0));

  const grossAmount = round2(qty * rate);

  let discountAmount = 0;
  if (typeof input.discountAmount === "number" && input.discountAmount > 0) {
    discountAmount = Math.min(grossAmount, round2(input.discountAmount));
  } else if (typeof input.discountPercent === "number" && input.discountPercent > 0) {
    const pct = Math.min(100, input.discountPercent);
    discountAmount = Math.min(grossAmount, round2((grossAmount * pct) / 100));
  }

  const netAmount = Math.max(0, round2(grossAmount - discountAmount));

  let taxableValue = 0;
  let totalTax = 0;
  let lineTotal = 0;

  if (input.taxRule === "INCLUDE") {
    lineTotal = netAmount;
    if (gstPct > 0) {
      taxableValue = round2(netAmount / (1 + gstPct / 100));
      totalTax = round2(lineTotal - taxableValue);
    } else {
      taxableValue = netAmount;
      totalTax = 0;
    }
  } else {
    taxableValue = netAmount;
    totalTax = gstPct > 0 ? round2((taxableValue * gstPct) / 100) : 0;
    lineTotal = round2(taxableValue + totalTax);
  }

  let cgstPercent = 0;
  let sgstPercent = 0;
  let igstPercent = 0;
  let cgstAmount = 0;
  let sgstAmount = 0;
  let igstAmount = 0;

  if (input.isInterState) {
    igstPercent = gstPct;
    igstAmount = totalTax;
  } else {
    const halfPct = round2(gstPct / 2);
    cgstPercent = halfPct;
    sgstPercent = round2(gstPct - halfPct);
    cgstAmount = round2(totalTax / 2);
    sgstAmount = round2(totalTax - cgstAmount);
  }

  return {
    grossAmount,
    discountAmount,
    netAmount,
    taxableValue,
    cgstPercent,
    sgstPercent,
    igstPercent,
    cgstAmount,
    sgstAmount,
    igstAmount,
    totalTax,
    lineTotal,
  };
}

/**
 * Aggregates computed line items and applies the standard upward rupee round-off
 * matching NewInvoiceForm / patient.actions.ts.
 */
export function computeBillToBillTotals(
  lines: BillToBillLineComputed[],
  roundUpEnabled = true
): BillToBillTotals {
  let subtotal = 0;
  let totalDiscount = 0;
  let totalTaxable = 0;
  let totalCgst = 0;
  let totalSgst = 0;
  let totalIgst = 0;
  let totalTax = 0;
  let rawTotal = 0;

  for (const l of lines) {
    subtotal += l.grossAmount;
    totalDiscount += l.discountAmount;
    totalTaxable += l.taxableValue;
    totalCgst += l.cgstAmount;
    totalSgst += l.sgstAmount;
    totalIgst += l.igstAmount;
    totalTax += l.totalTax;
    rawTotal += l.lineTotal;
  }

  subtotal = round2(subtotal);
  totalDiscount = round2(totalDiscount);
  totalTaxable = round2(totalTaxable);
  totalCgst = round2(totalCgst);
  totalSgst = round2(totalSgst);
  totalIgst = round2(totalIgst);
  totalTax = round2(totalTax);
  rawTotal = round2(rawTotal);

  const grandTotal = roundUpEnabled ? Math.ceil(rawTotal) : rawTotal;
  const roundOff = round2(grandTotal - rawTotal);

  return {
    subtotal,
    totalDiscount,
    totalTaxable,
    totalCgst,
    totalSgst,
    totalIgst,
    totalTax,
    rawTotal,
    roundOff,
    grandTotal,
  };
}
