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

const PLANO_ALIASES = new Set([
  "plano",
  "pl",
  "palno",
  "pano",
  "plno",
  "plan",
  "planno",
  "pln",
  "plano+",
  "plan0.00",
]);

/**
 * Deterministically repairs lossless legacy optical CSV typing artifacts without guessing signs
 * or magnitudes (returns null for contradictory tokens like "+-0.25" or "-.050").
 */
export function normalizeOpticalNumericToken(raw: string): string | null {
  let token = raw.trim();
  if (!token) return null;

  // Replace accidental capital/lowercase letter O with digit 0 when part of a numeric/plano token
  token = token.replace(/O/gi, (ch, idx, full) => {
    const prev = idx > 0 ? full[idx - 1] : "";
    const next = idx + 1 < full.length ? full[idx + 1] : "";
    if (/[+\-.\d]/.test(prev) || /[.\d]/.test(next)) {
      return "0";
    }
    return ch;
  });

  if (PLANO_ALIASES.has(token.toLowerCase())) {
    return "0.00";
  }

  // Strip unit suffixes & accidental trailing dot/backslash ("-0.25.", "-1.00\")
  token = token
    .replace(/[,₹\s]/g, "")
    .replace(/[°º]/g, "")
    .replace(/(?:mm|ds|d)$/i, "")
    .replace(/[.\\/]+$/g, "");

  // Collapse accidental repeated decimals ("+4..00" -> "+4.00", "-0..50" -> "-0.50")
  token = token.replace(/\.{2,}/g, ".");

  // Fix stranded zero prefix right before an explicit sign ("0+2.50" -> "+2.50", "0-.75" -> "-.75")
  if (/^0[+-]/.test(token)) {
    token = token.slice(1);
  }

  // Fix leading dot before sign (".-1.00" -> "-1.00")
  if (/^\.[+-]\d/.test(token)) {
    token = token.slice(1);
  }

  // Collapse identical repeated leading signs ("--1.75" -> "-1.75", "++2.25" -> "+2.25")
  // Reject contradictory "+-" / "-+" signs cleanly so nothing ambiguous is guessed.
  if (/^([+-])\1+(?=\d|\.)/.test(token)) {
    token = token.replace(/^([+-])\1+/, "$1");
  }

  // Normalize "-075" or "-025" legacy 3-digit shorthand only if no decimal and unambiguous quarter/half?
  // Note: Do NOT coerce "-.050" or "-075" automatically unless dot is present — ambiguous placement must stay null.
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(token)) {
    return null;
  }

  return token;
}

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
  /** Applies lossless optical CSV typo recovery ("+4..00", "-O.50", "-0.25.", "--1.75"). */
  recoverOpticalTypos?: boolean;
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
    recoverOpticalTypos = false,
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

    if (treatPlanoAsZero && (lower === "plano" || lower === "pl")) {
      parsedNum = 0;
    } else if (recoverOpticalTypos) {
      const recovered = normalizeOpticalNumericToken(trimmed);
      if (!recovered) return fallback;
      if (recovered === "0.00" && !treatPlanoAsZero && PLANO_ALIASES.has(lower)) {
        return fallback;
      }
      const num = Number(recovered);
      if (!Number.isFinite(num)) return fallback;
      parsedNum = num;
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

/**
 * Checks if a raw value represents meaningless zero filler ("0", "0.0", "0.00", ".00", "-").
 */
export function isZeroNumericToken(val: unknown): boolean {
  if (val === null || val === undefined) return true;
  const s = String(val).trim();
  if (!s) return true;
  if (NON_NUMERIC_PLACEHOLDERS.has(s.toLowerCase())) return true;
  return /^[+-]?0+(?:\.0+)?$/.test(s) || /^\.0+$/.test(s);
}

/**
 * Normalizes Visual Acuity tokens (e.g. "6\6", "6/6/", "6/6 p", "N/6") while filtering zero noise.
 */
export function sanitizeAcuityText(val: unknown): string | null {
  const base = sanitizePrescriptionText(val);
  if (!base || isZeroNumericToken(base)) return null;
  let cleaned = base.replace(/\\/g, "/").replace(/\/+$/g, "").replace(/\s+/g, " ").trim();
  if (!cleaned || /^base:?$/i.test(cleaned)) return null;
  // Normalize "6/6 p" -> "6/6P", keep "N/6" / "N6" crisp
  cleaned = cleaned.replace(/^(\d+\/\d+)\s+([a-zA-Z]+)$/, (_, num, suf) => `${num}${suf.toUpperCase()}`);
  return cleaned.slice(0, 50);
}

export interface SanitizedClinicalMeta {
  cl?: {
    rightBc?: string | null;
    leftBc?: string | null;
    rightDia?: string | null;
    leftDia?: string | null;
    rightKrdv?: string | null;
    leftKrdv?: string | null;
    rightKrdh?: string | null;
    leftKrdh?: string | null;
    addTier?: string | null;
  };
  specs?: {
    rightBase?: string | null;
    leftBase?: string | null;
    rightPrism?: string | null;
    leftPrism?: string | null;
  };
  sourceOrderNo?: string | null;
  invoiceId?: string | null;
  rawPresNo?: string | null;
  rawAnomalies?: string[] | null;
}

/**
 * Sanitizes optional Contact Lens (BC, DIA, KRDV, KRDH) & Spectacles structured metadata
 * into clean nullable properties, returning null if no fields hold real values.
 */
export function sanitizeClinicalMeta(meta: unknown): SanitizedClinicalMeta | null {
  if (!meta || typeof meta !== "object") return null;
  const raw = meta as Record<string, any>;
  const out: SanitizedClinicalMeta = {};

  if (raw.cl && typeof raw.cl === "object") {
    const cleanNonZero = (v: unknown, min: number, max: number, scale = 2, stripWhole = false) => {
      if (isZeroNumericToken(v)) return null;
      return sanitizeDecimalInput(v, {
        min,
        max,
        scale,
        stripDecimalsIfWhole: stripWhole,
        recoverOpticalTypos: true,
        fallback: null,
      });
    };
    const cl: NonNullable<SanitizedClinicalMeta["cl"]> = {
      rightBc: cleanNonZero(raw.cl.rightBc, 4, 20, 2),
      leftBc: cleanNonZero(raw.cl.leftBc, 4, 20, 2),
      rightDia: cleanNonZero(raw.cl.rightDia, 6, 25, 2),
      leftDia: cleanNonZero(raw.cl.leftDia, 6, 25, 2),
      rightKrdv: cleanNonZero(raw.cl.rightKrdv, 1, 360, 2, true),
      leftKrdv: cleanNonZero(raw.cl.leftKrdv, 1, 360, 2, true),
      rightKrdh: cleanNonZero(raw.cl.rightKrdh, 1, 360, 2, true),
      leftKrdh: cleanNonZero(raw.cl.leftKrdh, 1, 360, 2, true),
      addTier: sanitizePrescriptionText(raw.cl.addTier),
    };
    if (Object.values(cl).some((v) => v !== null && v !== undefined && v !== "")) {
      out.cl = cl;
    }
  }

  if (raw.specs && typeof raw.specs === "object") {
    const specs: NonNullable<SanitizedClinicalMeta["specs"]> = {
      rightBase: sanitizePrescriptionText(raw.specs.rightBase),
      leftBase: sanitizePrescriptionText(raw.specs.leftBase),
      rightPrism: sanitizePrescriptionText(raw.specs.rightPrism),
      leftPrism: sanitizePrescriptionText(raw.specs.leftPrism),
    };
    if (Object.values(specs).some((v) => v !== null && v !== undefined && v !== "")) {
      out.specs = specs;
    }
  }

  if (typeof raw.sourceOrderNo === "string" && raw.sourceOrderNo.trim()) {
    out.sourceOrderNo = raw.sourceOrderNo.trim().slice(0, 80);
  }
  if (typeof raw.invoiceId === "string" && raw.invoiceId.trim()) {
    out.invoiceId = raw.invoiceId.trim().slice(0, 80);
  }
  if (typeof raw.rawPresNo === "string" && raw.rawPresNo.trim()) {
    out.rawPresNo = raw.rawPresNo.trim().slice(0, 80);
  }
  if (Array.isArray(raw.rawAnomalies)) {
    const cleanArr = raw.rawAnomalies
      .map((x) => (typeof x === "string" ? x.trim() : ""))
      .filter(Boolean)
      .slice(0, 12);
    if (cleanArr.length > 0) {
      out.rawAnomalies = cleanArr;
    }
  }

  return Object.keys(out).length > 0 ? out : null;
}

/**
 * Removes redundant zero strings ("0.00", "0.0") from secondary clinical columns (CYL, AXIS, ADD, PD, NV)
 * where zero means "absent / not prescribed" rather than an active cylindrical or prism value.
 */
export function sanitizeClinicalZeroNoise<T extends Record<string, any>>(row: T): T {
  const zeroIfEmpty = (val: unknown) => (isZeroNumericToken(val) ? null : val);
  return {
    ...row,
    rightCylinder: zeroIfEmpty(row.rightCylinder),
    leftCylinder: zeroIfEmpty(row.leftCylinder),
    rightAxis: zeroIfEmpty(row.rightAxis),
    leftAxis: zeroIfEmpty(row.leftAxis),
    rightAdd: zeroIfEmpty(row.rightAdd),
    leftAdd: zeroIfEmpty(row.leftAdd),
    pd: zeroIfEmpty(row.pd),
    pdRight: zeroIfEmpty(row.pdRight),
    pdLeft: zeroIfEmpty(row.pdLeft),
    rightNv: zeroIfEmpty(row.rightNv),
    leftNv: zeroIfEmpty(row.leftNv),
    caddRight: zeroIfEmpty(row.caddRight),
    caddLeft: zeroIfEmpty(row.caddLeft),
  };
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
    ...(row.clinicalMeta !== undefined ? { clinicalMeta: sanitizeClinicalMeta(row.clinicalMeta) } : {}),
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
  if (sanitized.contactLensPrescription) {
    sanitized.contactLensPrescription = sanitizePrescriptionRow(sanitized.contactLensPrescription);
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
