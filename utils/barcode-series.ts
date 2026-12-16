export type BarcodeCategoryKey =
  | "FRAME"
  | "SUNGLASSES"
  | "CONTACT_LENS"
  | "LENS"
  | "SOLUTION"
  | "ACCESSORY";

export interface BarcodeCategoryMeta {
  key: BarcodeCategoryKey;
  label: string;
  defaultPrefix: string;
}

export const BARCODE_CATEGORIES: BarcodeCategoryMeta[] = [
  { key: "FRAME", label: "Frames", defaultPrefix: "FR" },
  { key: "SUNGLASSES", label: "Sunglasses", defaultPrefix: "SG" },
  { key: "CONTACT_LENS", label: "Contact Lenses", defaultPrefix: "CL" },
  { key: "LENS", label: "Lenses", defaultPrefix: "GL" },
  { key: "SOLUTION", label: "Solutions", defaultPrefix: "SL" },
  { key: "ACCESSORY", label: "Accessories", defaultPrefix: "AC" },
];

export interface BarcodeSeriesRule {
  enabled: boolean;
  prefix: string;
  suffix: string;
  separator: string;
  paddingDigits: number;
  nextNumber: number;
}

export interface BarcodeSeriesConfig {
  enabled: boolean;
  mode: "category" | "global";
  defaultPrefix: string;
  defaultSuffix: string;
  separator: string;
  paddingDigits: number;
  nextNumber: number;
  autoFillOnBlank: boolean;
  categories: Record<BarcodeCategoryKey, BarcodeSeriesRule>;
}

export const DEFAULT_BARCODE_SERIES_CONFIG: BarcodeSeriesConfig = {
  enabled: true,
  mode: "category",
  defaultPrefix: "PR",
  defaultSuffix: "",
  separator: "",
  paddingDigits: 5,
  nextNumber: 1,
  autoFillOnBlank: true,
  categories: {
    FRAME: { enabled: true, prefix: "FR", suffix: "", separator: "", paddingDigits: 5, nextNumber: 1 },
    SUNGLASSES: { enabled: true, prefix: "SG", suffix: "", separator: "", paddingDigits: 5, nextNumber: 1 },
    CONTACT_LENS: { enabled: true, prefix: "CL", suffix: "", separator: "", paddingDigits: 5, nextNumber: 1 },
    LENS: { enabled: true, prefix: "GL", suffix: "", separator: "", paddingDigits: 5, nextNumber: 1 },
    SOLUTION: { enabled: true, prefix: "SL", suffix: "", separator: "", paddingDigits: 5, nextNumber: 1 },
    ACCESSORY: { enabled: true, prefix: "AC", suffix: "", separator: "", paddingDigits: 5, nextNumber: 1 },
  },
};

export function normalizeBarcodeCategoryKey(rawCategory?: string | null): BarcodeCategoryKey {
  const clean = (rawCategory || "").trim().toUpperCase().replace(/\s+/g, "_");
  if (clean === "FRAME" || clean === "FRAMES") return "FRAME";
  if (clean === "SUNGLASSES" || clean === "SUNGLASS") return "SUNGLASSES";
  if (clean === "CONTACT_LENS" || clean === "CONTACT_LENSES" || clean === "CL") return "CONTACT_LENS";
  if (clean === "LENS" || clean === "LENSES" || clean === "GLASS") return "LENS";
  if (clean === "SOLUTION" || clean === "SOLUTIONS") return "SOLUTION";
  if (clean === "ACCESSORY" || clean === "ACCESSORIES") return "ACCESSORY";
  return "FRAME";
}

export function sanitizeCodeAffix(value?: string | null, maxLen = 8): string {
  return (value || "")
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "")
    .slice(0, maxLen);
}

export function mergeBarcodeSeriesConfig(
  raw?: Partial<BarcodeSeriesConfig> | null
): BarcodeSeriesConfig {
  const base = DEFAULT_BARCODE_SERIES_CONFIG;
  if (!raw || typeof raw !== "object") {
    return {
      ...base,
      categories: {
        FRAME: { ...base.categories.FRAME },
        SUNGLASSES: { ...base.categories.SUNGLASSES },
        CONTACT_LENS: { ...base.categories.CONTACT_LENS },
        LENS: { ...base.categories.LENS },
        SOLUTION: { ...base.categories.SOLUTION },
        ACCESSORY: { ...base.categories.ACCESSORY },
      },
    };
  }

  const padding = Math.min(8, Math.max(2, Math.round(Number(raw.paddingDigits) || base.paddingDigits)));
  const separator = typeof raw.separator === "string" ? raw.separator.slice(0, 2) : base.separator;
  const defaultSuffix = sanitizeCodeAffix(raw.defaultSuffix ?? base.defaultSuffix, 6);

  const categories = {} as Record<BarcodeCategoryKey, BarcodeSeriesRule>;
  for (const meta of BARCODE_CATEGORIES) {
    const defRule = base.categories[meta.key];
    const incoming = raw.categories?.[meta.key];
    categories[meta.key] = {
      enabled: incoming?.enabled ?? defRule.enabled,
      prefix: sanitizeCodeAffix(incoming?.prefix ?? defRule.prefix, 8),
      suffix: sanitizeCodeAffix(incoming?.suffix ?? defaultSuffix, 6),
      separator: typeof incoming?.separator === "string" ? incoming.separator.slice(0, 2) : separator,
      paddingDigits: Math.min(8, Math.max(2, Math.round(Number(incoming?.paddingDigits) || padding))),
      nextNumber: Math.max(1, Math.round(Number(incoming?.nextNumber) || defRule.nextNumber)),
    };
  }

  return {
    enabled: raw.enabled ?? base.enabled,
    mode: raw.mode === "global" ? "global" : "category",
    defaultPrefix: sanitizeCodeAffix(raw.defaultPrefix ?? base.defaultPrefix, 8),
    defaultSuffix,
    separator,
    paddingDigits: padding,
    nextNumber: Math.max(1, Math.round(Number(raw.nextNumber) || base.nextNumber)),
    autoFillOnBlank: raw.autoFillOnBlank ?? base.autoFillOnBlank,
    categories,
  };
}

export function resolveRuleForCategory(
  config: BarcodeSeriesConfig,
  rawCategory?: string | null
): { key: BarcodeCategoryKey | "GLOBAL"; rule: BarcodeSeriesRule } {
  if (config.mode === "global") {
    return {
      key: "GLOBAL",
      rule: {
        enabled: config.enabled,
        prefix: config.defaultPrefix,
        suffix: config.defaultSuffix,
        separator: config.separator,
        paddingDigits: config.paddingDigits,
        nextNumber: config.nextNumber,
      },
    };
  }
  const key = normalizeBarcodeCategoryKey(rawCategory);
  return {
    key,
    rule: config.categories[key] || DEFAULT_BARCODE_SERIES_CONFIG.categories.FRAME,
  };
}

export function formatBarcodeCode(
  rule: Pick<BarcodeSeriesRule, "prefix" | "suffix" | "separator" | "paddingDigits">,
  seqNumber: number
): string {
  const safeNum = Math.max(1, Math.round(Number(seqNumber) || 1));
  const padded = String(safeNum).padStart(
    Math.min(8, Math.max(2, Math.round(Number(rule.paddingDigits) || 5))),
    "0"
  );
  const sep = rule.separator || "";
  const prefix = sanitizeCodeAffix(rule.prefix, 8);
  const suffix = sanitizeCodeAffix(rule.suffix, 6);
  const parts = [prefix, padded, suffix].filter((p) => p.length > 0);
  return sep ? parts.join(sep) : `${prefix}${padded}${suffix}`;
}

export interface BarcodeCategorySeed {
  enabled: boolean;
  code: string;
  prefix: string;
  suffix: string;
  separator: string;
  paddingDigits: number;
  nextNumber: number;
}

export interface StoreBarcodeSeriesSeeds {
  enabled: boolean;
  autoFillOnBlank: boolean;
  uniqueBarcodePerUnit: boolean;
  mode: "category" | "global";
  global: BarcodeCategorySeed;
  byCategory: Record<BarcodeCategoryKey, BarcodeCategorySeed>;
}

export interface ComputedBarcodeRange {
  codes: string[];
  startCode: string;
  endCode: string;
  count: number;
}

/**
 * Pure client-side helper to compute the next collision-free barcode code
 * for a category given server-resolved seeds and any codes already present in draft rows.
 */
export function computeNextRowBarcodeCode(
  seeds: StoreBarcodeSeriesSeeds | null | undefined,
  rawCategory?: string | null,
  usedCodes?: Set<string>
): string {
  if (!seeds || !seeds.enabled) return "";
  const key = normalizeBarcodeCategoryKey(rawCategory);
  const seed = seeds.mode === "global" ? seeds.global : (seeds.byCategory[key] || seeds.byCategory.FRAME);
  if (!seed || seed.enabled === false) return "";

  let seq = Math.max(1, seed.nextNumber || 1);
  for (let guard = 0; guard < 500; guard++) {
    const candidate = formatBarcodeCode(seed, seq).toUpperCase();
    if (!usedCodes || !usedCodes.has(candidate)) {
      return candidate;
    }
    seq += 1;
  }
  return formatBarcodeCode(seed, seq).toUpperCase();
}

/**
 * Splits a monetary amount across `count` individual stock units cleanly in integer paise/cents
 * so `sum(result)` equals `Number(totalAmount.toFixed(2))` with zero rounding drift.
 */
export function splitAmountExact(totalAmount: number, count: number): number[] {
  const safeCount = Math.max(1, Math.round(count || 1));
  const totalPaise = Math.round((Number(totalAmount) || 0) * 100);
  if (safeCount === 1) return [Number((totalPaise / 100).toFixed(2))];
  const basePaise = Math.trunc(totalPaise / safeCount);
  let remainder = totalPaise - basePaise * safeCount;
  const result: number[] = [];
  for (let i = 0; i < safeCount; i++) {
    let unitPaise = basePaise;
    if (remainder > 0 && i === safeCount - 1) {
      unitPaise += remainder;
      remainder = 0;
    } else if (remainder < 0 && i === safeCount - 1) {
      unitPaise += remainder;
      remainder = 0;
    }
    result.push(Number((unitPaise / 100).toFixed(2)));
  }
  return result;
}

/**
 * Computes `quantity` consecutive collision-free barcode codes for a single stock-in row
 * while mutating `usedCodes` (if passed) so subsequent rows seamlessly shift past the range.
 */
export function computeRowBarcodeRange(
  seeds: StoreBarcodeSeriesSeeds | null | undefined,
  rawCategory: string | null | undefined,
  quantity: number,
  usedCodes?: Set<string>,
  customStartCode?: string | null
): ComputedBarcodeRange {
  const count = Math.max(1, Math.min(500, Math.round(Number(quantity) || 1)));
  const cleanCustom = (customStartCode || "").trim().toUpperCase();
  const codes: string[] = [];

  if (cleanCustom) {
    const parsed = cleanCustom.match(/^([A-Z0-9-]*?)([0-9]+)([A-Z]*)$/);
    if (parsed) {
      const prefix = parsed[1];
      const digits = parsed[2];
      const suffix = parsed[3];
      let seq = parseInt(digits, 10);
      for (let i = 0; i < count; i++) {
        let candidate = "";
        for (let guard = 0; guard < 1000; guard++) {
          candidate = `${prefix}${String(seq).padStart(digits.length, "0")}${suffix}`;
          seq += 1;
          if (!usedCodes || !usedCodes.has(candidate)) {
            break;
          }
        }
        codes.push(candidate);
        usedCodes?.add(candidate);
      }
    } else {
      for (let i = 0; i < count; i++) {
        let candidate = i === 0 ? cleanCustom : `${cleanCustom}-${String(i + 1).padStart(2, "0")}`;
        let guardIdx = i + 1;
        while (usedCodes && usedCodes.has(candidate) && guardIdx < 1000) {
          guardIdx += 1;
          candidate = `${cleanCustom}-${String(guardIdx).padStart(2, "0")}`;
        }
        codes.push(candidate);
        usedCodes?.add(candidate);
      }
    }
    return {
      codes,
      startCode: codes[0] || cleanCustom,
      endCode: codes[codes.length - 1] || cleanCustom,
      count: codes.length,
    };
  }

  for (let i = 0; i < count; i++) {
    const nextCode = computeNextRowBarcodeCode(seeds, rawCategory, usedCodes);
    if (!nextCode) break;
    codes.push(nextCode);
    usedCodes?.add(nextCode);
  }

  return {
    codes,
    startCode: codes[0] || "",
    endCode: codes[codes.length - 1] || codes[0] || "",
    count: codes.length,
  };
}

export function formatShopDisplayLabel(shop: { name: string; address?: string | null }): string {
  const addr = (shop.address || "").trim();
  if (!addr) return shop.name;
  const upper = addr.toUpperCase();
  if (upper.includes("SPECTRUM")) return `${shop.name} — Spectrum (Sec-75)`;
  if (upper.includes("MAHAGUN") || upper.includes("16C") || upper.includes("GREATER NOIDA")) {
    return `${shop.name} — Gaur City (Sec-16C)`;
  }
  if (upper.includes("SECTOR - 76") || upper.includes("SECTOR-76") || upper.includes("AMARPALI")) {
    return `${shop.name} — Sector 76`;
  }
  if (upper.includes("SEC-104") || upper.includes("SECTOR-104") || upper.includes("JMD")) {
    return shop.name.toUpperCase().includes("WAREHOUSE")
      ? shop.name
      : `${shop.name} — Sector 104`;
  }
  const short = addr.length > 36 ? `${addr.slice(0, 36).trim()}…` : addr;
  return `${shop.name} — ${short}`;
}
