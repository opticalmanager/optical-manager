/**
 * Pure numeric & clinical Rx field sanitization helpers shared across
 * client forms, IndexedDB offline sync queues, server actions, and API routes.
 *
 * Ensures empty dashes ("-", "--", "N/A"), degree/unit suffixes ("90°", "-1.25D"),
 * NaN/Infinity, and out-of-range values never reach PostgreSQL DECIMAL/NUMERIC columns
 * with invalid syntax (22P02) or overflow (22003) errors.
 */

const NON_NUMERIC_PLACEHOLDERS = new Set([
  "-",
  "--",
  "---",
  "—",
  "–",
  "nil",
  "none",
  "na",
  "n/a",
  "null",
  "undefined",
  ".",
  "+",
]);

const PLANO_ALIASES = new Set(["plano", "pl"]);

export interface SanitizeDecimalOptions {
  /** Minimum allowed inclusive numeric value (e.g. 0 or -999.99). */
  min?: number;
  /** Maximum allowed inclusive numeric value (e.g. 360 or 999.99). */
  max?: number;
  /** Decimal scale matching Postgres DECIMAL(p, s). Defaults to 2. */
  scale?: number;
  /** Value returned when input is empty or non-numeric. Defaults to null. */
  fallback?: string | null;
  /** Converts optical "Plano" / "PL" tokens to 0 when true. Defaults to false. */
  treatPlanoAsZero?: boolean;
  /** Omits trailing ".0" / ".00" when result is a whole integer (useful for axis/PD). */
  stripDecimalsIfWhole?: boolean;
  /** Clamps out-of-bounds numbers into [min, max] instead of returning fallback. */
  clampToBounds?: boolean;
}

/**
 * Sanitizes an arbitrary numeric string or number into a PostgreSQL DECIMAL-compatible
 * string representation, or returns `fallback` (default `null`) when empty/invalid.
 */
export function sanitizeDecimalInput(
  val: unknown,
  options: SanitizeDecimalOptions = {}
): string | null {
  const {
    min,
    max,
    scale = 2,
    fallback = null,
    treatPlanoAsZero = false,
    stripDecimalsIfWhole = false,
    clampToBounds = false,
  } = options;

  if (val === null || val === undefined) {
    return fallback;
  }

  let parsedNum: number | null = null;

  if (typeof val === "number") {
    if (!Number.isFinite(val)) return fallback;
    parsedNum = val;
  } else if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return fallback;

    const lower = trimmed.toLowerCase();
    if (NON_NUMERIC_PLACEHOLDERS.has(lower)) {
      return fallback;
    }

    if (treatPlanoAsZero && PLANO_ALIASES.has(lower)) {
      parsedNum = 0;
    } else {
      // Strip common display/unit formatting wrappers while rejecting mixed text like "6/6"
      const cleaned = trimmed
        .replace(/[,₹\s]/g, "")
        .replace(/[°º]/g, "")
        .replace(/(?:mm|ds|d)$/i, "");

      if (!cleaned || !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(cleaned)) {
        return fallback;
      }

      const num = Number(cleaned);
      if (!Number.isFinite(num)) {
        return fallback;
      }
      parsedNum = num;
    }
  } else {
    return fallback;
  }

  if (min !== undefined && parsedNum < min) {
    if (!clampToBounds) return fallback;
    parsedNum = min;
  }
  if (max !== undefined && parsedNum > max) {
    if (!clampToBounds) return fallback;
    parsedNum = max;
  }

  const fixed = parsedNum.toFixed(scale);
  const roundedNum = Number(fixed);
  // Eliminate signed "-0.00"
  const normalizedNum = Math.abs(roundedNum) === 0 ? 0 : roundedNum;

  if (stripDecimalsIfWhole && Number.isInteger(normalizedNum)) {
    return String(normalizedNum);
  }

  return normalizedNum.toFixed(scale);
}

/**
 * Safely coerces an arbitrary value to a finite non-negative number.
 */
export function sanitizeNonNegativeNumber(val: unknown, fallback = 0): number {
  if (typeof val === "number") {
    return Number.isFinite(val) && val >= 0 ? val : fallback;
  }
  const strVal = sanitizeDecimalInput(val, { min: 0, scale: 4, fallback: null });
  if (strVal === null) return fallback;
  const parsed = Number(strVal);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

/**
 * Trims free-text optical strings (e.g. V/N "6/6", CADD) and normalizes blank strings to null.
 */
export function sanitizePrescriptionText(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  const str = String(val).trim();
  if (!str || str.toLowerCase() === "null" || str.toLowerCase() === "undefined") {
    return null;
  }
  return str.slice(0, 50);
}

export interface SanitizedPrescriptionFields {
  rightSphere: string | null;
  rightCylinder: string | null;
  rightAxis: string | null;
  rightAdd: string | null;
  rightNv: string | null;
  caddRight: string | null;
  leftSphere: string | null;
  leftCylinder: string | null;
  leftAxis: string | null;
  leftAdd: string | null;
  leftNv: string | null;
  caddLeft: string | null;
  pd: string | null;
  pdRight: string | null;
  pdLeft: string | null;
}

/**
 * Sanitizes all clinical power, axis, add, and PD fields in a prescription row
 * to match PostgreSQL DECIMAL precision constraints in `db/schema/prescriptions.ts`.
 */
export function sanitizePrescriptionRow<T extends Record<string, any>>(
  row: T | null | undefined
): (T & SanitizedPrescriptionFields) | null {
  if (!row || typeof row !== "object") return null;

  return {
    ...row,
    rightSphere: sanitizeDecimalInput(row.rightSphere, {
      min: -999.99,
      max: 999.99,
      scale: 2,
      treatPlanoAsZero: true,
      fallback: null,
    }),
    rightCylinder: sanitizeDecimalInput(row.rightCylinder, {
      min: -999.99,
      max: 999.99,
      scale: 2,
      treatPlanoAsZero: true,
      fallback: null,
    }),
    rightAxis: sanitizeDecimalInput(row.rightAxis, {
      min: 0,
      max: 360,
      scale: 1,
      stripDecimalsIfWhole: true,
      fallback: null,
    }),
    rightAdd: sanitizeDecimalInput(row.rightAdd, {
      min: -99.99,
      max: 99.99,
      scale: 2,
      treatPlanoAsZero: true,
      fallback: null,
    }),
    rightNv: sanitizePrescriptionText(row.rightNv),
    caddRight: sanitizePrescriptionText(row.caddRight),
    leftSphere: sanitizeDecimalInput(row.leftSphere, {
      min: -999.99,
      max: 999.99,
      scale: 2,
      treatPlanoAsZero: true,
      fallback: null,
    }),
    leftCylinder: sanitizeDecimalInput(row.leftCylinder, {
      min: -999.99,
      max: 999.99,
      scale: 2,
      treatPlanoAsZero: true,
      fallback: null,
    }),
    leftAxis: sanitizeDecimalInput(row.leftAxis, {
      min: 0,
      max: 360,
      scale: 1,
      stripDecimalsIfWhole: true,
      fallback: null,
    }),
    leftAdd: sanitizeDecimalInput(row.leftAdd, {
      min: -99.99,
      max: 99.99,
      scale: 2,
      treatPlanoAsZero: true,
      fallback: null,
    }),
    leftNv: sanitizePrescriptionText(row.leftNv),
    caddLeft: sanitizePrescriptionText(row.caddLeft),
    pd: sanitizeDecimalInput(row.pd, {
      min: 0,
      max: 999.9,
      scale: 1,
      stripDecimalsIfWhole: true,
      fallback: null,
    }),
    pdRight: sanitizeDecimalInput(row.pdRight, {
      min: 0,
      max: 999.9,
      scale: 1,
      stripDecimalsIfWhole: true,
      fallback: null,
    }),
    pdLeft: sanitizeDecimalInput(row.pdLeft, {
      min: 0,
      max: 999.9,
      scale: 1,
      stripDecimalsIfWhole: true,
      fallback: null,
    }),
  };
}

/**
 * Sanitizes an offline invoice payload (both legacy queued records and new payloads)
 * before client POST or server Zod validation & PostgreSQL insertion.
 */
export function sanitizeOfflinePayloadForSync<T extends Record<string, any>>(payload: T): T {
  if (!payload || typeof payload !== "object") return payload;

  const sanitized: Record<string, any> = { ...payload };

  if (sanitized.distancePrescription) {
    sanitized.distancePrescription = sanitizePrescriptionRow(sanitized.distancePrescription);
  }
  if (sanitized.nearPrescription) {
    sanitized.nearPrescription = sanitizePrescriptionRow(sanitized.nearPrescription);
  }
  if (sanitized.prescription) {
    sanitized.prescription = sanitizePrescriptionRow(sanitized.prescription);
  }
  if (Array.isArray(sanitized.prescriptions)) {
    sanitized.prescriptions = sanitized.prescriptions.map((rx: any) =>
      sanitizePrescriptionRow(rx)
    );
  }

  if (Array.isArray(sanitized.invoiceItems)) {
    sanitized.invoiceItems = sanitized.invoiceItems.map((it: any) => {
      const qtyRaw = sanitizeNonNegativeNumber(it?.quantity, 1);
      const quantity = Math.max(1, Math.round(qtyRaw));
      const unitPrice = sanitizeNonNegativeNumber(it?.unitPrice, 0);
      const discountPercent = Math.min(100, sanitizeNonNegativeNumber(it?.discountPercent, 0));
      const discountAmount = sanitizeNonNegativeNumber(it?.discountAmount, 0);
      const cgstPercent = Math.min(100, sanitizeNonNegativeNumber(it?.cgstPercent, 0));
      const cgstAmount = sanitizeNonNegativeNumber(it?.cgstAmount, 0);
      const sgstPercent = Math.min(100, sanitizeNonNegativeNumber(it?.sgstPercent, 0));
      const sgstAmount = sanitizeNonNegativeNumber(it?.sgstAmount, 0);
      const igstPercent = Math.min(100, sanitizeNonNegativeNumber(it?.igstPercent, 0));
      const igstAmount = sanitizeNonNegativeNumber(it?.igstAmount, 0);
      const subtotal = sanitizeNonNegativeNumber(it?.subtotal, quantity * unitPrice);

      return {
        ...it,
        quantity,
        unitPrice,
        subtotal,
        discountPercent,
        discountAmount,
        cgstPercent,
        cgstAmount,
        sgstPercent,
        sgstAmount,
        igstPercent,
        igstAmount,
      };
    });
  }

  if (sanitized.discountPercent !== undefined) {
    sanitized.discountPercent = Math.min(100, sanitizeNonNegativeNumber(sanitized.discountPercent, 0));
  }
  if (sanitized.taxPercent !== undefined) {
    sanitized.taxPercent = Math.min(100, sanitizeNonNegativeNumber(sanitized.taxPercent, 0));
  }
  if (sanitized.amountPaid !== undefined) {
    sanitized.amountPaid = sanitizeNonNegativeNumber(sanitized.amountPaid, 0);
  }
  if (sanitized.creditApplied !== undefined) {
    sanitized.creditApplied = sanitizeNonNegativeNumber(sanitized.creditApplied, 0);
  }
  if (sanitized.balanceDue !== undefined) {
    sanitized.balanceDue = sanitizeNonNegativeNumber(sanitized.balanceDue, 0);
  }
  if (sanitized.deliveryDays !== undefined) {
    sanitized.deliveryDays = Math.max(0, Math.round(sanitizeNonNegativeNumber(sanitized.deliveryDays, 0)));
  }
  if (sanitized.additionalDiscount !== undefined) {
    sanitized.additionalDiscount = sanitizeNonNegativeNumber(sanitized.additionalDiscount, 0);
  }

  return sanitized as T;
}
