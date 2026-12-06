import fs from "fs";
import path from "path";
import crypto from "crypto";
import postgres from "postgres";
import {
  parseDrishtiVendorRow,
  canonicalizeVendorMatchKey,
  resolveVendorCategoryFromItems,
  normalizeVendorPhone,
  calculatePurchaseOrderTotals,
  reconstructDrishtiPurchaseLine,
  GSTIN_FORMAT_REGEX,
} from "../lib/vendor-purchase-helpers";
import {
  sanitizeDecimalInput,
  sanitizeAcuityText,
  sanitizeClinicalMeta,
  isZeroNumericToken,
  type SanitizedClinicalMeta,
} from "../lib/numeric-sanitize";
import { extractGSTINMetadata } from "../utils/gstin";

const PRECISION_ORG_ID = "9bd95aa3-7b91-4ebc-a1ad-89f5b5020fdc";
const DEFAULT_NEW_CSV_DIR =
  "D:\\Downloads\\precision optics new data in csv-20261206T105416Z-1-001\\precision optics new data in csv";
const DELTA_CUTOFF_DATE = "2026-09-23";

interface RetailBranchConfig {
  dirName: string;
  shopNameMatch: string;
  regPrefix: string;
  isWarehouse?: false;
}

interface WarehouseBranchConfig {
  dirName: string;
  shopName: string;
  isWarehouse: true;
}

const RETAIL_BRANCHES: RetailBranchConfig[] = [
  { dirName: "gaurcity", shopNameMatch: "gaur", regPrefix: "GC" },
  { dirName: "104 - store", shopNameMatch: "104", regPrefix: "S104" },
  { dirName: "sector 76", shopNameMatch: "76", regPrefix: "S76" },
  { dirName: "spectrum", shopNameMatch: "spectrum", regPrefix: "SP" },
];

const WAREHOUSE_BRANCH: WarehouseBranchConfig = {
  dirName: "warehouse",
  shopName: "Warehouse (Sec-104)",
  isWarehouse: true,
};

const NON_VENDOR_INVENTORY_TOKENS = new Set([
  "",
  "-",
  "V",
  "CASH",
  "OLD STOCK",
  "OLD STOCK MAHADEV",
  "P2026-2027/ZB2B0",
]);

// Shared store/placeholder phone exclusion for org-wide customer continuity
const EXCLUDED_AUTO_MERGE_PHONES = new Set(["9910064798", "9971721143"]);
const EXCLUDED_PLACEHOLDER_PHONES = new Set(["0000000000", "9999999999", "1234567890"]);
const EXCLUDED_GENERIC_NAMES = new Set(["cash", "legacy walk-in", "walk-in", "walk in"]);

function normalizePhone10(phone: string | null | undefined): string {
  if (!phone) return "";
  const digits = phone.replace(/\D/g, "");
  if (digits.length >= 10) return digits.slice(-10);
  return digits || phone.trim();
}

function normalizeFullName(name: string | null | undefined): string {
  if (!name) return "";
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

function isPlaceholderPhone(phone: string | null | undefined): boolean {
  const norm = normalizePhone10(phone);
  if (!norm || /^0+$/.test(norm)) return true;
  return EXCLUDED_PLACEHOLDER_PHONES.has(norm);
}

function isEligibleForOrgMerge(phone: string | null | undefined, fullName: string | null | undefined): boolean {
  const p = normalizePhone10(phone);
  const n = normalizeFullName(fullName);
  if (!p || !n) return false;
  if (isPlaceholderPhone(p) || EXCLUDED_AUTO_MERGE_PHONES.has(p)) return false;
  if (EXCLUDED_GENERIC_NAMES.has(n)) return false;
  return true;
}

/** RFC-4180 multi-line CSV parser safe for quoted multiline fields in Drishti exports. */
function readCsvMultiline(filePath: string): Array<Record<string, string>> {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, "utf8");
  const records: string[][] = [];
  let cur = "";
  let row: string[] = [];
  let inQuotes = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '"') {
      if (inQuotes && raw[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      row.push(cur);
      cur = "";
    } else if ((ch === "\n" || ch === "\r") && !inQuotes) {
      if (ch === "\r" && raw[i + 1] === "\n") i++;
      row.push(cur);
      cur = "";
      if (row.some((c) => c.trim().length > 0)) records.push(row);
      row = [];
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0 || row.length > 0) {
    row.push(cur);
    if (row.some((c) => c.trim().length > 0)) records.push(row);
  }
  if (records.length === 0) return [];
  const headers = records[0].map((h) => h.replace(/^\uFEFF/, "").trim());
  return records.slice(1).map((cols) => {
    const obj: Record<string, string> = {};
    for (let j = 0; j < headers.length; j++) {
      obj[headers[j]] = (cols[j] ?? "").trim();
    }
    return obj;
  });
}

function isValidYmd(ymd: string): boolean {
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1900 || y > 2040 || mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return (
    !Number.isNaN(dt.getTime()) &&
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() + 1 === mo &&
    dt.getUTCDate() === d
  );
}

function normalizeDrishtiDate(raw?: string | null): string | null {
  const s = (raw || "").trim();
  if (!s || s === "-") return null;
  const isoMatch = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch && isValidYmd(isoMatch[1])) {
    return isoMatch[1];
  }
  const dmyMatch = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})/);
  if (dmyMatch) {
    const candidate = `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;
    if (isValidYmd(candidate)) return candidate;
  }
  return null;
}

function drishtiTimestampIso(dateStr: string | null): string {
  const valid = dateStr && isValidYmd(dateStr) ? dateStr : "2026-12-05";
  return `${valid}T06:30:00.000Z`;
}

function normalizeSystemCategory(rawItem?: string | null): "FRAME" | "LENS" | "CONTACT_LENS" | "ACCESSORY" | "SOLUTION" | "SUNGLASSES" {
  const u = (rawItem || "").toUpperCase().trim();
  if (u.includes("SUNGLASS") || u === "SG") return "SUNGLASSES";
  if (u.includes("CONTACT") || u === "CL") return "CONTACT_LENS";
  if (u.includes("LENS") || u === "L" || u === "GL") return "LENS";
  if (u.includes("SOL") || u === "SL") return "SOLUTION";
  if (u.includes("ACC") || u === "AC") return "ACCESSORY";
  return "FRAME";
}

function getDefaultHsnForCategory(cat: string): string {
  switch (cat) {
    case "SUNGLASSES":
      return "9004";
    case "LENS":
    case "CONTACT_LENS":
      return "9001";
    case "SOLUTION":
      return "3307";
    default:
      return "9003";
  }
}

function mapPaymentMethod(payMode?: string | null, cash = 0, card = 0, cheque = 0): "CASH" | "CARD" | "UPI" | "BANK_TRANSFER" {
  const upper = (payMode || "").toUpperCase();
  if (upper.includes("UPI") || upper.includes("PAYTM") || upper.includes("GPAY") || upper.includes("PHONEPE")) return "UPI";
  if (upper.includes("CARD") || upper.includes("VISA") || upper.includes("MASTER") || upper.includes("DEBIT") || upper.includes("CREDIT")) return "CARD";
  if (upper.includes("NEFT") || upper.includes("IMPS") || upper.includes("RTGS") || upper.includes("BANK") || upper.includes("CHEQUE")) return "BANK_TRANSFER";
  if (upper.includes("CASH")) return "CASH";
  if (card > cash && card >= cheque) return "CARD";
  if (cheque > cash && cheque >= card) return "UPI";
  return "CASH";
}

function mapGender(raw?: string | null): "MALE" | "FEMALE" | "OTHER" | null {
  const u = (raw || "").toUpperCase().trim();
  if (u === "M" || u === "MALE") return "MALE";
  if (u === "F" || u === "FEMALE") return "FEMALE";
  if (u === "O" || u === "OTHER") return "OTHER";
  return null;
}

function cleanToken(raw?: string | null): string | null {
  const s = (raw || "").trim();
  if (!s || s === "-" || s === "N/A" || s === "NULL") return null;
  return s;
}

function parseOpticalPowerField(
  raw: string,
  fieldName: string,
  opts: { min: number; max: number; scale?: number; allowExplicitZero?: boolean },
  anomalies: string[]
): string | null {
  const trimmed = (raw || "").trim();
  if (!trimmed || trimmed === "-") return null;

  const strict = sanitizeDecimalInput(trimmed, {
    min: opts.min,
    max: opts.max,
    scale: opts.scale ?? 2,
    treatPlanoAsZero: true,
    recoverOpticalTypos: false,
    fallback: null,
  });
  if (strict !== null) {
    if (!opts.allowExplicitZero && isZeroNumericToken(strict)) return null;
    return strict;
  }

  const recovered = sanitizeDecimalInput(trimmed, {
    min: opts.min,
    max: opts.max,
    scale: opts.scale ?? 2,
    treatPlanoAsZero: true,
    recoverOpticalTypos: true,
    fallback: null,
  });
  if (recovered !== null) {
    if (!opts.allowExplicitZero && isZeroNumericToken(recovered)) return null;
    return recovered;
  }

  anomalies.push(`${fieldName}:${trimmed}`);
  return null;
}

function parseEyeBaseField(raw: string): { acuity: string | null; cadd: string | null; rawBase: string | null } {
  const trimmed = (raw || "").trim();
  if (!trimmed || isZeroNumericToken(trimmed)) return { acuity: null, cadd: null, rawBase: null };
  if (/^[+-]?\d+(?:\.\d+)?$/.test(trimmed)) {
    const numStr = sanitizeDecimalInput(trimmed, { min: -20, max: 20, scale: 2, recoverOpticalTypos: true, fallback: null });
    if (numStr && !isZeroNumericToken(numStr)) {
      const n = Number(numStr);
      const formatted = `${n > 0 ? "+" : ""}${numStr}`;
      return { acuity: null, cadd: formatted, rawBase: formatted };
    }
  }
  const acuity = sanitizeAcuityText(trimmed);
  if (acuity) return { acuity, cadd: null, rawBase: acuity };
  return { acuity: null, cadd: null, rawBase: trimmed };
}

function parseClVaField(raw: string): { add: string | null; acuity: string | null; tier: string | null } {
  const trimmed = (raw || "").trim();
  if (!trimmed || isZeroNumericToken(trimmed)) return { add: null, acuity: null, tier: null };
  const upper = trimmed.toUpperCase();
  if (upper === "HIGH" || upper === "LOW" || upper === "MED" || upper === "MEDIUM") return { add: null, acuity: null, tier: upper };
  if (/^[+-]?\d+(?:\.\d+)?$/.test(trimmed)) {
    const numStr = sanitizeDecimalInput(trimmed, { min: 0.25, max: 6, scale: 2, recoverOpticalTypos: true, fallback: null });
    if (numStr) return { add: numStr, acuity: null, tier: null };
  }
  return { add: null, acuity: sanitizeAcuityText(trimmed), tier: null };
}

function parseOrderLensMap(dirPath: string): Map<string, string> {
  const rows = readCsvMultiline(path.join(dirPath, "tblLOrderDetails.csv"));
  const map = new Map<string, string>();
  const rank: Record<string, number> = { Progressive: 3, Bifocal: 2, "Single Vision": 1 };
  for (const r of rows) {
    const ord = (r.BookingNo || "").trim();
    const lens = (r.Lens || "").toUpperCase();
    if (!ord || !lens) continue;
    let detected: string | null = null;
    if (/PROG|PAL\b|VARILUX|MULTIFOCAL|PROGRESSIVE/.test(lens)) detected = "Progressive";
    else if (/BIFOCAL|\bFT\b|KRYPTOK|\bKT\b|D-BIFOCAL/.test(lens)) detected = "Bifocal";
    else if (/\bSV\b|SINGLE\s*VISION/.test(lens)) detected = "Single Vision";
    if (!detected) continue;
    const prev = map.get(ord);
    if (!prev || (rank[detected] || 0) > (rank[prev] || 0)) map.set(ord, detected);
  }
  return map;
}

interface ConsolidatedVendor {
  id?: string;
  primaryShopId: string;
  name: string;
  matchKey: string;
  gstin: string | null;
  panNumber: string | null;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  taxPreference: "CGST_SGST" | "IGST";
  category: string;
  itemLabels: Set<string>;
  aliases: Set<string>;
  legacyExternalIds: Record<string, string>;
  notesSet: Set<string>;
  branchLatestClosingBalance: Map<string, number>;
}

interface ParsedStockTag {
  sku: string;
  productCode: string;
  name: string;
  productName: string;
  category: "FRAME" | "LENS" | "CONTACT_LENS" | "ACCESSORY" | "SOLUTION" | "SUNGLASSES";
  brand: string | null;
  model: string | null;
  price: number;
  costPrice: number;
  quantity: number;
  isActive: boolean;
  hsnCode: string;
  cgstPercent: number;
  sgstPercent: number;
  igstPercent: number;
  vendorName: string | null;
  vendorId: string | null;
  purchaseInvoiceNo: string | null;
  inwardDate: string | null;
  expiryDate: string | null;
}

function parseInventoryDirectoryTags(
  dirPath: string,
  aliasToVendorId: Map<string, string>
): Map<string, ParsedStockTag> {
  const tags = new Map<string, ParsedStockTag>();

  const upsertTag = (t: ParsedStockTag) => {
    const key = t.productCode.toUpperCase();
    const prev = tags.get(key);
    // Prefer active ('P') record if same tag appears twice across files
    if (!prev || (!prev.isActive && t.isActive)) {
      tags.set(key, t);
    }
  };

  const resolveVid = (rawVendor?: string | null): { name: string | null; id: string | null } => {
    const clean = cleanToken(rawVendor);
    if (!clean || NON_VENDOR_INVENTORY_TOKENS.has(clean.toUpperCase())) return { name: null, id: null };
    const up = clean.toUpperCase().replace(/\s+/g, " ");
    const id = aliasToVendorId.get(up) || aliasToVendorId.get(canonicalizeVendorMatchKey(up)) || null;
    return { name: clean.slice(0, 255), id };
  };

  const parseTax = (rawVat?: string | null, defaultPct = 12) => {
    const v = Number(rawVat);
    const total = Number.isFinite(v) && v >= 0 && v <= 28 ? v : defaultPct;
    const half = Number((total / 2).toFixed(2));
    return { cgst: half, sgst: half, igst: Number(total.toFixed(2)) };
  };

  const parseExpiry = (rawExp?: string | null): string | null => {
    const s = (rawExp || "").trim();
    const mmYyyy = s.match(/^(\d{2})\/(\d{4})$/);
    if (mmYyyy) {
      const candidate = `${mmYyyy[2]}-${mmYyyy[1]}-01`;
      return isValidYmd(candidate) ? candidate : null;
    }
    return normalizeDrishtiDate(s);
  };

  // 1. Frames & Sunglasses (INVF.csv)
  for (const r of readCsvMultiline(path.join(dirPath, "INVF.csv"))) {
    const code = (r.TAG_NO || "").trim();
    if (!code) continue;
    const cat = normalizeSystemCategory(r.ITEM_NAME || (code.toUpperCase().startsWith("SG") ? "SUNGLASSES" : "FRAMES"));
    const status = (r.STATUS || "").toUpperCase().trim();
    const isActive = status === "P";
    const brand = cleanToken(r.MAKE);
    const modelParts = [cleanToken(r.MODEL), cleanToken(r.F_SIZE), cleanToken(r.COLOR)].filter(Boolean);
    const model = modelParts.join(" ") || null;
    const displayName = [brand, model].filter(Boolean).join(" ") || code;
    const { cgst, sgst, igst } = parseTax(r.VAT, cat === "SUNGLASSES" ? 18 : 12);
    const ven = resolveVid(r.DEALER);
    upsertTag({
      sku: code.slice(0, 100),
      productCode: code.slice(0, 100),
      name: displayName.slice(0, 255),
      productName: displayName.slice(0, 255),
      category: cat,
      brand: brand?.slice(0, 255) || null,
      model: model?.slice(0, 255) || null,
      price: Math.max(0, Number(r.PRICE || 0) || 0),
      costPrice: Math.max(0, Number(r.CP || 0) || 0),
      quantity: isActive ? 1 : 0,
      isActive,
      hsnCode: cat === "SUNGLASSES" ? "9004" : "9003",
      cgstPercent: cgst,
      sgstPercent: sgst,
      igstPercent: igst,
      vendorName: ven.name,
      vendorId: ven.id,
      purchaseInvoiceNo: cleanToken(r["BILL/INV_NO"] || r.BILL_NO)?.slice(0, 100) || null,
      inwardDate: normalizeDrishtiDate(r.BILL_DATE) || normalizeDrishtiDate(r.DATE_O_ENTRY),
      expiryDate: null,
    });
  }

  // 2. Contact Lenses (INVC.csv)
  for (const r of readCsvMultiline(path.join(dirPath, "INVC.csv"))) {
    const code = (r.SERIAL_NO || r.BARCODE || "").trim();
    if (!code) continue;
    const status = (r.STATUS || "").toUpperCase().trim();
    const isActive = status === "P";
    const brand = cleanToken(r.MAKE);
    const modelParts = [cleanToken(r.NAME), cleanToken(r.CATEGORY), cleanToken(r.POWER)].filter(Boolean);
    const model = modelParts.join(" ") || null;
    const displayName = [brand, model].filter(Boolean).join(" ") || code;
    const { cgst, sgst, igst } = parseTax(r.VAT, 12);
    const ven = resolveVid(r.DEALER || r.SUPPLIER);
    upsertTag({
      sku: code.slice(0, 100),
      productCode: code.slice(0, 100),
      name: displayName.slice(0, 255),
      productName: displayName.slice(0, 255),
      category: "CONTACT_LENS",
      brand: brand?.slice(0, 255) || null,
      model: model?.slice(0, 255) || null,
      price: Math.max(0, Number(r.PRICE || 0) || 0),
      costPrice: Math.max(0, Number(r.CP || 0) || 0),
      quantity: isActive ? 1 : 0,
      isActive,
      hsnCode: "9001",
      cgstPercent: cgst,
      sgstPercent: sgst,
      igstPercent: igst,
      vendorName: ven.name,
      vendorId: ven.id,
      purchaseInvoiceNo: cleanToken(r["BILL/INV_NO"] || r.BILL_NO)?.slice(0, 100) || null,
      inwardDate: normalizeDrishtiDate(r.BILL_DATE) || normalizeDrishtiDate(r.DATE_O_ENTRY),
      expiryDate: parseExpiry(r.EXPIRY),
    });
  }

  // 3. Lenses (INVL.csv)
  for (const r of readCsvMultiline(path.join(dirPath, "INVL.csv"))) {
    const code = (r.ITEM_CODE || r.TAG_NO || r.SERIAL_NO || "").trim();
    if (!code) continue;
    const status = (r.STATUS || "").toUpperCase().trim();
    const isActive = status === "P";
    const rawTagQty = Math.round(Number(r.TAG_QTY || 0));
    const rawRemQty = Math.round((Number(r.E_QTY || 0) || 0) - (Number(r.QTY_SOLD || 0) || 0));
    const qty = isActive ? Math.max(1, rawTagQty > 0 ? rawTagQty : rawRemQty > 0 ? rawRemQty : 1) : 0;
    const brand = cleanToken(r.LENS_BRAND || r.MAKE);
    const model = [cleanToken(r.LENS_DETAILS), cleanToken(r.POWER)].filter(Boolean).join(" ") || null;
    const displayName = [brand, model].filter(Boolean).join(" ") || code;
    const { cgst, sgst, igst } = parseTax(r.VAT, 12);
    const ven = resolveVid(r.SUPPLIER || r.DEALER);
    upsertTag({
      sku: code.slice(0, 100),
      productCode: code.slice(0, 100),
      name: displayName.slice(0, 255),
      productName: displayName.slice(0, 255),
      category: "LENS",
      brand: brand?.slice(0, 255) || null,
      model: model?.slice(0, 255) || null,
      price: Math.max(0, Number(r.PRICE || 0) || 0),
      costPrice: Math.max(0, Number(r.CP || 0) || 0),
      quantity: qty,
      isActive,
      hsnCode: "9001",
      cgstPercent: cgst,
      sgstPercent: sgst,
      igstPercent: igst,
      vendorName: ven.name,
      vendorId: ven.id,
      purchaseInvoiceNo: cleanToken(r["CH/BILLNO"] || r.BILL_NO)?.slice(0, 100) || null,
      inwardDate: normalizeDrishtiDate(r.DATED) || normalizeDrishtiDate(r.DOE),
      expiryDate: null,
    });
  }

  // 4. Solutions (INVS.csv)
  for (const r of readCsvMultiline(path.join(dirPath, "INVS.csv"))) {
    const code = (r.SERIAL_NO || r.BARCODE || "").trim();
    if (!code) continue;
    const status = (r.STATUS || "").toUpperCase().trim();
    const isActive = status === "P";
    const brand = cleanToken(r.MAKE);
    const model = [cleanToken(r.SOL_NAME), cleanToken(r.QUANTITY_ML) ? `${cleanToken(r.QUANTITY_ML)}ml` : null]
      .filter(Boolean)
      .join(" ") || null;
    const displayName = [brand, model].filter(Boolean).join(" ") || code;
    const { cgst, sgst, igst } = parseTax(r.VAT, 18);
    const ven = resolveVid(r.SUPPLIER || r.DEALER);
    upsertTag({
      sku: code.slice(0, 100),
      productCode: code.slice(0, 100),
      name: displayName.slice(0, 255),
      productName: displayName.slice(0, 255),
      category: "SOLUTION",
      brand: brand?.slice(0, 255) || null,
      model: model?.slice(0, 255) || null,
      price: Math.max(0, Number(r.PRICE || 0) || 0),
      costPrice: Math.max(0, Number(r.CP || 0) || 0),
      quantity: isActive ? 1 : 0,
      isActive,
      hsnCode: "3307",
      cgstPercent: cgst,
      sgstPercent: sgst,
      igstPercent: igst,
      vendorName: ven.name,
      vendorId: ven.id,
      purchaseInvoiceNo: cleanToken(r.BILL_NO)?.slice(0, 100) || null,
      inwardDate: normalizeDrishtiDate(r.BILL_DATE) || normalizeDrishtiDate(r.DATE_O_ENTRY),
      expiryDate: parseExpiry(r.EXPIRY),
    });
  }

  // 5. Accessories (INVA.csv)
  for (const r of readCsvMultiline(path.join(dirPath, "INVA.csv"))) {
    const code = (r.TAG_NO || r.SERIAL_NO || "").trim();
    if (!code) continue;
    const status = (r.STATUS || "").toUpperCase().trim();
    const isActive = status === "P";
    const brand = cleanToken(r.MAKE);
    const model = [cleanToken(r.ITEM_NAME), cleanToken(r.MODEL)].filter(Boolean).join(" ") || null;
    const displayName = [brand, model].filter(Boolean).join(" ") || code;
    const { cgst, sgst, igst } = parseTax(r.VAT, 18);
    const ven = resolveVid(r.SUPPLIER || r.DEALER);
    upsertTag({
      sku: code.slice(0, 100),
      productCode: code.slice(0, 100),
      name: displayName.slice(0, 255),
      productName: displayName.slice(0, 255),
      category: "ACCESSORY",
      brand: brand?.slice(0, 255) || null,
      model: model?.slice(0, 255) || null,
      price: Math.max(0, Number(r.PRICE || 0) || 0),
      costPrice: Math.max(0, Number(r.CP || 0) || 0),
      quantity: isActive ? 1 : 0,
      isActive,
      hsnCode: "9003",
      cgstPercent: cgst,
      sgstPercent: sgst,
      igstPercent: igst,
      vendorName: ven.name,
      vendorId: ven.id,
      purchaseInvoiceNo: cleanToken(r.BILL_NO)?.slice(0, 100) || null,
      inwardDate: normalizeDrishtiDate(r.BILL_DATE) || normalizeDrishtiDate(r.DATE_O_ENTRY),
      expiryDate: null,
    });
  }

  return tags;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const isApply = args.has("--apply");
  const csvBase = process.env.PRECISION_CSV_DIR || DEFAULT_NEW_CSV_DIR;
  const connStr = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
  if (!connStr) throw new Error("Missing DIRECT_DATABASE_URL or DATABASE_URL in environment.");

  const sql = postgres(connStr, { max: 3 });

  try {
    console.log(`\n==================================================================`);
    console.log(`  Precision Optics Updated Data Sync (${isApply ? "LIVE APPLY" : "DRY-RUN"})`);
    console.log(`  Org: ${PRECISION_ORG_ID}`);
    console.log(`  CSV Root: ${csvBase}`);
    console.log(`==================================================================\n`);

    // 1. Resolve 4 retail shops & ensure/prepare 5th Warehouse shop
    let shopRows = await sql<any[]>`
      SELECT * FROM shops WHERE organization_id = ${PRECISION_ORG_ID} ORDER BY created_at
    `;
    const retailShops = RETAIL_BRANCHES.map((cfg) => {
      const found = shopRows.find((s) => s.name.toLowerCase().includes(cfg.shopNameMatch));
      if (!found) throw new Error(`Missing expected shop matching "${cfg.shopNameMatch}"`);
      return { ...cfg, shopId: found.id as string, shopName: found.name as string, settings: found.settings };
    });

    const sec104 = retailShops.find((s) => s.shopNameMatch === "104")!;
    let warehouseShop = shopRows.find((s) => s.name.toLowerCase().includes("warehouse"));
    let warehouseShopId: string = warehouseShop?.id || "";

    if (!warehouseShop) {
      if (isApply) {
        const [created] = await sql<any[]>`
          INSERT INTO shops (
            organization_id, name, address, phone, gstin, is_active, settings
          ) VALUES (
            ${PRECISION_ORG_ID},
            ${WAREHOUSE_BRANCH.shopName},
            'B-101, JMD ARCADE, SEC-104, HAJIPUR, NOIDA',
            '9910064798',
            '09AATFV8040Q1Z1',
            true,
            ${JSON.stringify({
              gstRates: sec104.settings?.gstRates || [],
              taxationLogic: "inclusive",
              documentSeries: {
                invoice: { prefix: "WH", separator: "-", includeYear: true, yearFormat: "FY", includeShopCode: false, paddingDigits: 4, nextNumber: 1 },
                customer: { prefix: "WH", separator: "-", includeYear: false, yearFormat: "NONE", includeShopCode: false, paddingDigits: 4, nextNumber: 1 },
                order: { prefix: "WH", separator: "-", includeYear: true, yearFormat: "FY", includeShopCode: false, paddingDigits: 4, nextNumber: 1, matchInvoice: true },
              },
            })}::jsonb
          )
          RETURNING *
        `;
        warehouseShop = created;
        warehouseShopId = created.id;
        console.log(`[Shop] Created 5th branch: ${WAREHOUSE_BRANCH.shopName} (${warehouseShopId})`);
      } else {
        warehouseShopId = "DRY_RUN_WAREHOUSE_SHOP_ID";
        console.log(`[Shop] Would create 5th branch: ${WAREHOUSE_BRANCH.shopName}`);
      }
    } else {
      console.log(`[Shop] Found existing 5th branch: ${warehouseShop.name} (${warehouseShopId})`);
    }

    // 2. Consolidate Vendors across existing DB + all 4 stores + warehouse
    const existingVendors = await sql<any[]>`
      SELECT * FROM vendors WHERE organization_id = ${PRECISION_ORG_ID}
    `;
    const masterVendors = new Map<string, ConsolidatedVendor>();
    const gstinToKey = new Map<string, string>();
    const nameKeyToMaster = new Map<string, string>();

    const getOrCreateMaster = (rawName: string, primaryShopId: string, candidateGstin?: string | null): ConsolidatedVendor => {
      const cleanName = rawName.replace(/\s+/g, " ").trim();
      const matchKey = canonicalizeVendorMatchKey(cleanName);
      const upperGstin = candidateGstin && GSTIN_FORMAT_REGEX.test(candidateGstin.toUpperCase()) ? candidateGstin.toUpperCase() : null;

      let existingKey: string | undefined;
      if (upperGstin && gstinToKey.has(upperGstin)) existingKey = gstinToKey.get(upperGstin);
      else if (nameKeyToMaster.has(matchKey)) existingKey = nameKeyToMaster.get(matchKey);

      if (existingKey && masterVendors.has(existingKey)) {
        const rec = masterVendors.get(existingKey)!;
        rec.aliases.add(cleanName);
        if (upperGstin && !rec.gstin) {
          rec.gstin = upperGstin;
          gstinToKey.set(upperGstin, existingKey);
        }
        if (matchKey) nameKeyToMaster.set(matchKey, existingKey);
        return rec;
      }

      const key = matchKey || cleanName.toUpperCase();
      const rec: ConsolidatedVendor = {
        primaryShopId,
        name: cleanName,
        matchKey: key,
        gstin: upperGstin,
        panNumber: upperGstin ? extractGSTINMetadata(upperGstin).pan : null,
        contactPerson: null,
        phone: null,
        email: null,
        address: null,
        city: null,
        state: upperGstin ? extractGSTINMetadata(upperGstin).stateName : null,
        pincode: null,
        taxPreference: "CGST_SGST",
        category: "GENERAL",
        itemLabels: new Set(),
        aliases: new Set([cleanName]),
        legacyExternalIds: {},
        notesSet: new Set(),
        branchLatestClosingBalance: new Map(),
      };
      masterVendors.set(key, rec);
      nameKeyToMaster.set(key, key);
      if (upperGstin) gstinToKey.set(upperGstin, key);
      return rec;
    };

    for (const ev of existingVendors) {
      const rec = getOrCreateMaster(ev.name, ev.shop_id, ev.gstin);
      rec.id = ev.id;
      rec.contactPerson = ev.contact_person || null;
      rec.phone = ev.phone || null;
      rec.email = ev.email || null;
      rec.address = ev.address || null;
      rec.city = ev.city || null;
      rec.state = ev.state || rec.state;
      rec.pincode = ev.pincode || null;
      rec.taxPreference = ev.tax_preference === "IGST" ? "IGST" : "CGST_SGST";
      rec.category = ev.category || "GENERAL";
      if (Array.isArray(ev.aliases)) for (const a of ev.aliases) rec.aliases.add(String(a));
      if (ev.legacy_external_ids && typeof ev.legacy_external_ids === "object") {
        Object.assign(rec.legacyExternalIds, ev.legacy_external_ids);
      }
      if (ev.notes) rec.notesSet.add(ev.notes);
    }

    const allBranchDirs = [
      ...retailShops.map((b) => ({ dirName: b.dirName, shopId: b.shopId })),
      { dirName: WAREHOUSE_BRANCH.dirName, shopId: warehouseShopId === "DRY_RUN_WAREHOUSE_SHOP_ID" ? sec104.shopId : warehouseShopId },
    ];

    const branchVendorIdMap = new Map<string, Map<string, ConsolidatedVendor>>();
    for (const b of allBranchDirs) {
      const bMap = new Map<string, ConsolidatedVendor>();
      branchVendorIdMap.set(b.dirName, bMap);
      const venRows = readCsvMultiline(path.join(csvBase, b.dirName, "VEN_LIST.csv"));
      for (const row of venRows) {
        const cleaned = parseDrishtiVendorRow(row);
        if (!cleaned) continue;
        const rec = getOrCreateMaster(cleaned.name, b.shopId, cleaned.gstin);
        if (!rec.contactPerson && cleaned.contactPerson) rec.contactPerson = cleaned.contactPerson;
        if (!rec.phone && cleaned.phone) rec.phone = cleaned.phone;
        if (!rec.email && cleaned.email) rec.email = cleaned.email;
        if (!rec.address && cleaned.address) rec.address = cleaned.address;
        if (!rec.city && cleaned.city) rec.city = cleaned.city;
        if (!rec.state && cleaned.state) rec.state = cleaned.state;
        if (!rec.pincode && cleaned.pincode) rec.pincode = cleaned.pincode;
        if (cleaned.taxPreference === "IGST") rec.taxPreference = "IGST";
        if (row.ITEMS && row.ITEMS !== "-") rec.itemLabels.add(row.ITEMS);
        for (const np of cleaned.notesParts) rec.notesSet.add(np);
        if (cleaned.legacyVId) {
          rec.legacyExternalIds[b.dirName] = cleaned.legacyVId;
          bMap.set(cleaned.legacyVId, rec);
        }
      }
    }

    for (const rec of masterVendors.values()) {
      if (rec.itemLabels.size > 0) {
        rec.category = resolveVendorCategoryFromItems([...rec.itemLabels]);
      }
    }

    const newVendorCount = [...masterVendors.values()].filter((v) => !v.id).length;
    console.log(`[Vendors] Total consolidated: ${masterVendors.size} (${existingVendors.length} existing, ${newVendorCount} new from export)`);

    if (isApply) {
      for (const rec of masterVendors.values()) {
        const aliasesJson = JSON.stringify([...rec.aliases]);
        const legacyIdsJson = JSON.stringify(rec.legacyExternalIds);
        const notesStr = rec.notesSet.size > 0 ? [...rec.notesSet].join(" | ") : null;
        if (rec.id) {
          await sql`
            UPDATE vendors
            SET category = ${rec.category},
                contact_person = COALESCE(${rec.contactPerson}, contact_person),
                phone = COALESCE(${rec.phone}, phone),
                email = COALESCE(${rec.email}, email),
                gstin = COALESCE(${rec.gstin}, gstin),
                pan_number = COALESCE(${rec.panNumber}, pan_number),
                address = COALESCE(${rec.address}, address),
                city = COALESCE(${rec.city}, city),
                state = COALESCE(${rec.state}, state),
                pincode = COALESCE(${rec.pincode}, pincode),
                tax_preference = ${rec.taxPreference},
                aliases = ${aliasesJson}::jsonb,
                legacy_external_ids = ${legacyIdsJson}::jsonb,
                notes = COALESCE(NULLIF(${notesStr}, ''), notes),
                updated_at = NOW()
            WHERE id = ${rec.id}
          `;
        } else {
          const [ins] = await sql<{ id: string }[]>`
            INSERT INTO vendors (
              shop_id, organization_id, name, category, contact_person, phone, email,
              gstin, pan_number, address, city, state, pincode,
              tax_preference, opening_balance, current_balance, aliases, legacy_external_ids,
              is_active, notes
            ) VALUES (
              ${rec.primaryShopId}, ${PRECISION_ORG_ID}, ${rec.name}, ${rec.category},
              ${rec.contactPerson}, ${rec.phone}, ${rec.email},
              ${rec.gstin}, ${rec.panNumber}, ${rec.address}, ${rec.city}, ${rec.state}, ${rec.pincode},
              ${rec.taxPreference}, '0.00', '0.00', ${aliasesJson}::jsonb, ${legacyIdsJson}::jsonb,
              true, ${notesStr}
            )
            ON CONFLICT (organization_id, name) DO UPDATE SET
              aliases = EXCLUDED.aliases,
              legacy_external_ids = EXCLUDED.legacy_external_ids,
              updated_at = NOW()
            RETURNING id
          `;
          rec.id = ins.id;
        }
      }
    }

    const aliasToVendorId = new Map<string, string>();
    for (const rec of masterVendors.values()) {
      if (!rec.id) continue;
      aliasToVendorId.set(rec.matchKey, rec.id);
      for (const a of rec.aliases) {
        aliasToVendorId.set(a.toUpperCase().replace(/\s+/g, " ").trim(), rec.id);
        aliasToVendorId.set(canonicalizeVendorMatchKey(a), rec.id);
      }
    }

    // 3. Sync Inventory across 4 retail stores + 5th Warehouse shop
    const shopSkuToIdMap = new Map<string, Map<string, string>>();
    const allShopDirsForInv = [
      ...retailShops.map((b) => ({ dirName: b.dirName, shopId: b.shopId, shopName: b.shopName, isWh: false })),
      { dirName: WAREHOUSE_BRANCH.dirName, shopId: warehouseShopId, shopName: WAREHOUSE_BRANCH.shopName, isWh: true },
    ];

    for (const b of allShopDirsForInv) {
      const dir = path.join(csvBase, b.dirName);
      const parsedTags = parseInventoryDirectoryTags(dir, aliasToVendorId);
      const skuMap = new Map<string, string>();
      shopSkuToIdMap.set(b.dirName, skuMap);

      const existingRows =
        b.shopId === "DRY_RUN_WAREHOUSE_SHOP_ID"
          ? []
          : await sql<Array<{ id: string; sku: string | null; product_code: string | null; quantity: number; is_active: boolean; purchase_invoice_no: string | null; vendor_id: string | null }>>`
              SELECT id, sku, product_code, quantity, is_active, purchase_invoice_no, vendor_id
              FROM inventory
              WHERE organization_id = ${PRECISION_ORG_ID} AND shop_id = ${b.shopId}
            `;
      const dbByCode = new Map<string, typeof existingRows[number]>();
      for (const r of existingRows) {
        const k = (r.product_code || r.sku || "").trim().toUpperCase();
        if (k) {
          dbByCode.set(k, r);
          skuMap.set(k, r.id);
        }
      }

      const toInsert: ParsedStockTag[] = [];
      const toDeactivate: string[] = [];
      const toReactivate: Array<{ id: string; qty: number }> = [];
      const toLinkVendor: Array<{ id: string; vendorId: string }> = [];

      for (const [key, tag] of parsedTags.entries()) {
        const ex = dbByCode.get(key);
        if (!ex) {
          toInsert.push(tag);
        } else {
          if (ex.is_active && !tag.isActive) {
            toDeactivate.push(ex.id);
          } else if (!ex.is_active && tag.isActive) {
            toReactivate.push({ id: ex.id, qty: tag.quantity });
          }
          if (!ex.vendor_id && tag.vendorId) {
            toLinkVendor.push({ id: ex.id, vendorId: tag.vendorId });
          }
        }
      }

      console.log(`[Inventory: ${b.shopName}] parsed=${parsedTags.size} | insert=${toInsert.length} (active=${toInsert.filter((x) => x.isActive).length}) | deactivateSold=${toDeactivate.length} | reactivate=${toReactivate.length} | linkVendor=${toLinkVendor.length}`);

      if (isApply) {
        const chunkSize = 500;
        for (let i = 0; i < toDeactivate.length; i += chunkSize) {
          const ids = toDeactivate.slice(i, i + chunkSize);
          await sql`
            UPDATE inventory
            SET is_active = false, quantity = 0, updated_at = NOW()
            WHERE shop_id = ${b.shopId} AND id = ANY(${ids}::uuid[])
          `;
        }
        for (let i = 0; i < toReactivate.length; i += chunkSize) {
          const chunk = toReactivate.slice(i, i + chunkSize);
          await sql.unsafe(
            `UPDATE inventory AS inv SET is_active = true, quantity = v.qty::int, updated_at = NOW()
             FROM jsonb_to_recordset($1::text::jsonb) AS v(id uuid, qty int)
             WHERE inv.id = v.id AND inv.shop_id = $2::uuid`,
            [JSON.stringify(chunk), b.shopId]
          );
        }
        for (let i = 0; i < toLinkVendor.length; i += chunkSize) {
          const chunk = toLinkVendor.slice(i, i + chunkSize);
          await sql.unsafe(
            `UPDATE inventory AS inv SET vendor_id = v."vendorId"::uuid, updated_at = NOW()
             FROM jsonb_to_recordset($1::text::jsonb) AS v(id uuid, "vendorId" uuid)
             WHERE inv.id = v.id AND inv.vendor_id IS NULL`,
            [JSON.stringify(chunk)]
          );
        }
        for (let i = 0; i < toInsert.length; i += 400) {
          const chunk = toInsert.slice(i, i + 400).map((t) => ({
            shop_id: b.shopId,
            organization_id: PRECISION_ORG_ID,
            name: t.name,
            product_name: t.productName,
            product_code: t.productCode,
            category: t.category,
            brand: t.brand,
            model: t.model,
            sku: t.sku,
            price: t.price.toFixed(2),
            cost_price: t.costPrice.toFixed(2),
            quantity: t.quantity,
            min_quantity: 5,
            is_active: t.isActive,
            hsn_code: t.hsnCode,
            cgst_percent: t.cgstPercent.toFixed(2),
            sgst_percent: t.sgstPercent.toFixed(2),
            igst_percent: t.igstPercent.toFixed(2),
            vendor_id: t.vendorId,
            vendor_name: t.vendorName,
            purchase_invoice_no: t.purchaseInvoiceNo,
            inward_date: t.inwardDate,
            expiry_date: t.expiryDate,
          }));
          const inserted: Array<{ id: string; product_code: string }> = await (sql as any)`
            INSERT INTO inventory ${(sql as any)(chunk)}
            ON CONFLICT (shop_id, product_code) DO UPDATE SET
              is_active = EXCLUDED.is_active,
              quantity = EXCLUDED.quantity,
              vendor_id = COALESCE(EXCLUDED.vendor_id, inventory.vendor_id),
              updated_at = NOW()
            RETURNING id, product_code
          `;
          for (const row of inserted) {
            skuMap.set(row.product_code.trim().toUpperCase(), row.id);
          }
        }
      }
    }

    // 4. Sync Warehouse Purchases, Vendor Payments & Purchase Returns
    {
      const whDir = path.join(csvBase, WAREHOUSE_BRANCH.dirName);
      const poRows = readCsvMultiline(path.join(whDir, "tblPurchase.csv"));
      const poDetRows = readCsvMultiline(path.join(whDir, "tblPurchaseDetails.csv"));
      const purPayRows = readCsvMultiline(path.join(whDir, "tblPurPayDetails.csv"));
      const purRetRows = readCsvMultiline(path.join(whDir, "tblPurReturn.csv"));
      const purRetDetRows = readCsvMultiline(path.join(whDir, "tblPurReturnDetails.csv"));
      const whSkuMap = shopSkuToIdMap.get(WAREHOUSE_BRANCH.dirName) || new Map();
      const whVenMap = branchVendorIdMap.get(WAREHOUSE_BRANCH.dirName) || new Map();

      const resolveWhVendor = (legacyId?: string | null, nameFallback?: string | null): ConsolidatedVendor | null => {
        const lid = (legacyId || "").trim();
        if (lid && whVenMap.has(lid)) return whVenMap.get(lid)!;
        const clean = (nameFallback || "").trim();
        if (clean && !NON_VENDOR_INVENTORY_TOKENS.has(clean.toUpperCase())) {
          const mk = canonicalizeVendorMatchKey(clean);
          if (masterVendors.has(mk)) return masterVendors.get(mk)!;
        }
        return null;
      };

      const detByKey = new Map<string, Array<Record<string, string>>>();
      for (const dt of poDetRows) {
        const k = `${(dt.ID || "").trim()}::${(dt.InvoiceNo || dt.BookingNo || "").trim()}`;
        if (!detByKey.has(k)) detByKey.set(k, []);
        detByKey.get(k)!.push(dt);
      }

      const retDetBySr = new Map<string, Array<Record<string, string>>>();
      for (const rd of purRetDetRows) {
        const k = (rd.SRNo || "").trim();
        if (!k) continue;
        if (!retDetBySr.has(k)) retDetBySr.set(k, []);
        retDetBySr.get(k)!.push(rd);
      }

      const headerBatch: any[] = [];
      const itemsByLegacyKey = new Map<string, any[]>();
      const seenPoKeys = new Set<string>();

      for (const p of poRows) {
        if (!p.BookingNo || !p.BookingDate) continue;
        const vendor = resolveWhVendor(p.ID, p.CustomerName);
        const docType = p.ITEM_TYPE === "CHALLAN" ? "DELIVERY_CHALLAN" : "TAX_INVOICE";
        const legacyKey = `${warehouseShopId}:${p.ID}:${p.BookingNo}:${docType === "DELIVERY_CHALLAN" ? "CHALLAN" : "PURCHASE"}`.slice(0, 140);
        if (seenPoKeys.has(legacyKey)) continue;
        seenPoKeys.add(legacyKey);

        const purchaseDate = normalizeDrishtiDate(p.BookingDate) || "2022-01-01";
        const dueDate = normalizeDrishtiDate(p.Due_Date);
        const rawBillNo = (p.ORDER_NO || "").trim();
        const purchaseNumber = rawBillNo && rawBillNo !== "-" ? rawBillNo : `WH-V${p.ID}-${p.BookingNo}`;
        const taxRule: "INCLUDE" | "EXCLUDE" = p.TAXIE === "I" ? "INCLUDE" : "EXCLUDE";
        const taxType: "IGST" | "SGST_CGST" = vendor?.taxPreference === "IGST" ? "IGST" : "SGST_CGST";

        const rawItems = detByKey.get(`${p.ID}::${p.BookingNo}`) || [];
        const mappedItems: any[] = [];
        for (let idx = 0; idx < rawItems.length; idx++) {
          const dt = rawItems[idx];
          const recon = reconstructDrishtiPurchaseLine({
            rate: Number(dt.Rate || 0),
            qty: Number(dt.Qty || 1),
            discount: Number(dt.Discount || 0),
            pGst: Number(dt.P_GST || 0),
            gstAmountRaw: Number(dt.GST || 0),
            netTotalRaw: Number(dt.NetTotal || 0),
            taxRule,
            taxType,
          });
          const pCode = cleanToken(dt.PCode);
          const brand = cleanToken(dt.Brand);
          const desc = (dt.ItemDescription || "").trim();
          const cat = normalizeSystemCategory(dt.Item);
          const productName = desc || [brand, cat].filter(Boolean).join(" ") || `Item #${idx + 1}`;
          const hsnCode = cleanToken(dt.HSNCode) || getDefaultHsnForCategory(cat);
          const invId = pCode ? whSkuMap.get(pCode.toUpperCase()) || null : null;
          mappedItems.push({
            inventoryId: invId,
            serialNumber: Number(dt.SrNo) || idx + 1,
            productName: productName.slice(0, 255),
            productCode: pCode?.slice(0, 100) || null,
            brand: brand?.slice(0, 255) || null,
            category: cat,
            details: dt.Item ? `Drishti Category: ${dt.Item}` : null,
            isReturned: dt.SalesReturn === "True",
            hsnCode: hsnCode.slice(0, 20),
            ...recon,
          });
        }

        const billDiscount = Math.max(0, Number(p.DiscountRs || 0));
        const grandTotal = Math.max(0, Number(p.GrandTotal || 0));
        let summary = calculatePurchaseOrderTotals(
          mappedItems.map((it) => ({
            quantity: it.quantity,
            unitPrice: it.unitPrice,
            basePrice: it.basePrice,
            cgstAmount: it.cgstAmount,
            sgstAmount: it.sgstAmount,
            igstAmount: it.igstAmount,
            totalPurchasePrice: it.totalPurchasePrice,
          })),
          taxType,
          0,
          billDiscount
        );
        let roundOff = 0;
        if (mappedItems.length === 0) {
          const totalAmt = Math.max(0, Number(p.TotalAmount || 0));
          const gstAmt = Math.max(0, Number(p.SalesTaxRs || 0));
          summary = {
            totalQuantity: Math.max(0, Math.round(Number(p.TQty || 0))),
            totalUnitAmount: grandTotal,
            totalBasePrice: taxRule === "INCLUDE" ? Math.max(0, grandTotal - gstAmt) : totalAmt,
            totalGstAmount: gstAmt,
            totalPurchase: grandTotal,
            totalNetPurchase: grandTotal,
          };
        } else if (grandTotal > 0 && Math.abs(grandTotal - summary.totalNetPurchase) <= 5) {
          roundOff = Number((grandTotal - summary.totalNetPurchase).toFixed(2));
          summary.totalNetPurchase = grandTotal;
        }
        const paidAmt = Math.max(0, Number(p.PAY || 0));
        const balDue = Math.max(0, Number((summary.totalNetPurchase - paidAmt).toFixed(2)));
        const payStatus =
          summary.totalNetPurchase <= 0 || paidAmt >= summary.totalNetPurchase
            ? "PAID"
            : paidAmt > 0
              ? "PARTIAL"
              : "UNPAID";

        headerBatch.push({
          shop_id: warehouseShopId,
          organization_id: PRECISION_ORG_ID,
          vendor_id: vendor?.id || null,
          vendor_name: (vendor?.name || p.CustomerName || "Supplier").slice(0, 255),
          purchase_number: purchaseNumber.slice(0, 100),
          purchase_date: purchaseDate,
          due_date: dueDate,
          document_type: docType,
          financial_year: (p.FinancialYear || "").slice(0, 20) || null,
          status: p.C_BILL === "True" ? "CANCELLED" : "COMPLETED",
          tax_rule: taxRule,
          tax_type: taxType,
          total_quantity: summary.totalQuantity,
          total_unit_amount: summary.totalUnitAmount.toFixed(2),
          total_base_price: summary.totalBasePrice.toFixed(2),
          discount_percent: (Number(p.DiscountPer || 0) || 0).toFixed(2),
          discount_amount: billDiscount.toFixed(2),
          total_gst_amount: summary.totalGstAmount.toFixed(2),
          total_purchase: summary.totalPurchase.toFixed(2),
          round_off: roundOff.toFixed(2),
          total_net_purchase: summary.totalNetPurchase.toFixed(2),
          paid_amount: paidAmt.toFixed(2),
          balance_due: balDue.toFixed(2),
          payment_status: payStatus,
          notes: p.REMARKS && p.REMARKS !== "-" ? p.REMARKS : null,
          legacy_external_key: legacyKey,
        });
        itemsByLegacyKey.set(legacyKey, mappedItems);
      }

      console.log(`[Warehouse Procurement] POs=${headerBatch.length} | Ledger=${purPayRows.length} | Returns=${purRetRows.length}`);

      if (isApply) {
        await sql.begin(async (tx: any) => {
          const poNumberToId = new Map<string, string>();
          const upsertedPos: Array<{ id: string; legacy_external_key: string; purchase_number: string }> = [];
          for (let i = 0; i < headerBatch.length; i += 350) {
            const chunk = headerBatch.slice(i, i + 350);
            const res = await tx`
              INSERT INTO purchase_orders ${tx(chunk)}
              ON CONFLICT (shop_id, legacy_external_key) DO UPDATE SET
                vendor_id = EXCLUDED.vendor_id,
                vendor_name = EXCLUDED.vendor_name,
                total_quantity = EXCLUDED.total_quantity,
                total_unit_amount = EXCLUDED.total_unit_amount,
                total_base_price = EXCLUDED.total_base_price,
                discount_amount = EXCLUDED.discount_amount,
                total_gst_amount = EXCLUDED.total_gst_amount,
                total_purchase = EXCLUDED.total_purchase,
                round_off = EXCLUDED.round_off,
                total_net_purchase = EXCLUDED.total_net_purchase,
                paid_amount = EXCLUDED.paid_amount,
                balance_due = EXCLUDED.balance_due,
                payment_status = EXCLUDED.payment_status,
                updated_at = NOW()
              RETURNING id, legacy_external_key, purchase_number
            `;
            upsertedPos.push(...res);
          }

          const allPoIds = upsertedPos.map((r) => r.id);
          for (let i = 0; i < allPoIds.length; i += 1000) {
            await tx`DELETE FROM purchase_order_items WHERE purchase_order_id = ANY(${allPoIds.slice(i, i + 1000)}::uuid[])`;
          }
          const poItemRows: any[] = [];
          for (const poRef of upsertedPos) {
            poNumberToId.set(poRef.purchase_number, poRef.id);
            for (const it of itemsByLegacyKey.get(poRef.legacy_external_key) || []) {
              poItemRows.push({
                purchase_order_id: poRef.id,
                inventory_id: it.inventoryId,
                shop_id: warehouseShopId,
                organization_id: PRECISION_ORG_ID,
                serial_number: it.serialNumber,
                product_name: it.productName,
                product_code: it.productCode,
                brand: it.brand,
                category: it.category,
                details: it.details,
                unit_price: it.unitPrice.toFixed(2),
                base_price: it.basePrice.toFixed(2),
                discount_percent: it.discountPercent.toFixed(2),
                discount_amount: it.discountAmount.toFixed(2),
                is_returned: it.isReturned,
                hsn_code: it.hsnCode,
                gst_percent: it.gstPercent.toFixed(2),
                cgst_percent: it.cgstPercent.toFixed(2),
                cgst_amount: it.cgstAmount.toFixed(2),
                sgst_percent: it.sgstPercent.toFixed(2),
                sgst_amount: it.sgstAmount.toFixed(2),
                igst_percent: it.igstPercent.toFixed(2),
                igst_amount: it.igstAmount.toFixed(2),
                purchase_price: it.purchasePrice.toFixed(2),
                quantity: it.quantity,
                total_purchase_price: it.totalPurchasePrice.toFixed(2),
                retail_price: "0.00",
              });
            }
          }
          for (let i = 0; i < poItemRows.length; i += 800) {
            await tx`INSERT INTO purchase_order_items ${tx(poItemRows.slice(i, i + 800))}`;
          }

          // Vendor payments ledger
          const ledgerBatch: any[] = [];
          const seenLed = new Set<string>();
          for (const py of purPayRows) {
            const vendor = resolveWhVendor(py.ID);
            if (!vendor?.id) continue;
            const lKey = `${warehouseShopId}:${py.ID}:${py.SNO}:${py.Trans_Type || "TX"}`.slice(0, 140);
            if (seenLed.has(lKey)) continue;
            seenLed.add(lKey);
            const remarks = (py.Remarks || "").trim();
            const refMatch = remarks.match(/REF-NO\s*:\s*(.+)$/i);
            const refPo = refMatch ? refMatch[1].trim() : null;
            ledgerBatch.push({
              shop_id: warehouseShopId,
              organization_id: PRECISION_ORG_ID,
              vendor_id: vendor.id,
              purchase_order_id: refPo ? poNumberToId.get(refPo) || null : null,
              voucher_number: refPo ? refPo.slice(0, 100) : null,
              payment_date: normalizeDrishtiDate(py.Dated) || "2022-01-01",
              payment_mode: py.PayMode && py.PayMode !== "-" ? py.PayMode.slice(0, 50) : "LEDGER",
              transaction_type: (py.Trans_Type || "PURCHASE").slice(0, 40),
              opening_balance: (Number(py.OBalance || 0) || 0).toFixed(2),
              debit_amount: (Number(py.Debit || 0) || 0).toFixed(2),
              credit_amount: (Number(py.Credit || 0) || 0).toFixed(2),
              closing_balance: (Number(py.CBalance || 0) || 0).toFixed(2),
              remarks: remarks || null,
              legacy_external_key: lKey,
            });
          }
          for (let i = 0; i < ledgerBatch.length; i += 600) {
            await tx`
              INSERT INTO vendor_payments ${tx(ledgerBatch.slice(i, i + 600))}
              ON CONFLICT (shop_id, legacy_external_key) DO UPDATE SET
                opening_balance = EXCLUDED.opening_balance,
                debit_amount = EXCLUDED.debit_amount,
                credit_amount = EXCLUDED.credit_amount,
                closing_balance = EXCLUDED.closing_balance,
                updated_at = NOW()
            `;
          }

          // Purchase returns
          if (purRetRows.length > 0) {
            const retBatch: any[] = [];
            const retItemsByKey = new Map<string, any[]>();
            for (const rr of purRetRows) {
              const vendor = resolveWhVendor(rr.ID, rr.CustomerName);
              const rKey = `${warehouseShopId}:RET:${rr.SRNo}`.slice(0, 140);
              retBatch.push({
                shop_id: warehouseShopId,
                organization_id: PRECISION_ORG_ID,
                vendor_id: vendor?.id || null,
                vendor_name: (vendor?.name || rr.CustomerName || "Supplier").slice(0, 255),
                vendor_gstin: GSTIN_FORMAT_REGEX.test((rr.GSTIN || "").trim()) ? rr.GSTIN.trim().toUpperCase() : null,
                return_number: (rr.SRNo || "").slice(0, 100),
                return_date: normalizeDrishtiDate(rr.Dated) || "2022-01-01",
                financial_year: (rr.FinancialYear || "").slice(0, 20) || null,
                gross_amount: (Number(rr.GTotal || 0) || 0).toFixed(2),
                discount_amount: (Number(rr.Discount || 0) || 0).toFixed(2),
                gst_amount: (Number(rr.GST || 0) || 0).toFixed(2),
                net_amount: (Number(rr.NetTotal || 0) || 0).toFixed(2),
                status: "COMPLETED",
                notes: rr.Remarks && rr.Remarks !== "-" ? rr.Remarks : null,
                legacy_external_key: rKey,
              });
              const dts = retDetBySr.get(rr.SRNo) || [];
              retItemsByKey.set(
                rKey,
                dts.map((it, idx) => {
                  const iCode = cleanToken(it.ItemCode);
                  return {
                    inventoryId: iCode ? whSkuMap.get(iCode.toUpperCase()) || null : null,
                    serialNumber: Number(it.SNo) || idx + 1,
                    category: normalizeSystemCategory(it.Item),
                    hsnCode: cleanToken(it.HSNCode)?.slice(0, 20) || null,
                    productCode: iCode?.slice(0, 100) || null,
                    brand: cleanToken(it.Brand)?.slice(0, 255) || null,
                    productName: (it.ItemDescription || it.Item || `Return Item #${idx + 1}`).slice(0, 255),
                    retailPrice: (Number(it.MRP || 0) || 0).toFixed(2),
                    quantity: Math.max(1, Math.round(Number(it.Qty || 1))),
                    discountAmount: (Number(it.Discount || 0) || 0).toFixed(2),
                    gstPercent: (Number(it.P_GST || 0) || 0).toFixed(2),
                    gstAmount: (Number(it.GST || 0) || 0).toFixed(2),
                    netTotal: (Number(it.NetTotal || 0) || 0).toFixed(2),
                  };
                })
              );
            }
            const upRets: Array<{ id: string; legacy_external_key: string }> = await tx`
              INSERT INTO purchase_returns ${tx(retBatch)}
              ON CONFLICT (shop_id, legacy_external_key) DO UPDATE SET
                net_amount = EXCLUDED.net_amount,
                updated_at = NOW()
              RETURNING id, legacy_external_key
            `;
            const retIds = upRets.map((r) => r.id);
            await tx`DELETE FROM purchase_return_items WHERE purchase_return_id = ANY(${retIds}::uuid[])`;
            const retItemRows: any[] = [];
            for (const retRef of upRets) {
              for (const it of retItemsByKey.get(retRef.legacy_external_key) || []) {
                retItemRows.push({
                  purchase_return_id: retRef.id,
                  inventory_id: it.inventoryId,
                  shop_id: warehouseShopId,
                  organization_id: PRECISION_ORG_ID,
                  serial_number: it.serialNumber,
                  category: it.category,
                  hsn_code: it.hsnCode,
                  product_code: it.productCode,
                  brand: it.brand,
                  product_name: it.productName,
                  retail_price: it.retailPrice,
                  quantity: it.quantity,
                  discount_amount: it.discountAmount,
                  gst_percent: it.gstPercent,
                  gst_amount: it.gstAmount,
                  net_total: it.netTotal,
                });
              }
            }
            for (let i = 0; i < retItemRows.length; i += 600) {
              await tx`INSERT INTO purchase_return_items ${tx(retItemRows.slice(i, i + 600))}`;
            }
          }

          // Recompute vendors.current_balance across all 5 branches using latest closing_balance per branch
          await tx`
            WITH latest_branch_bal AS (
              SELECT DISTINCT ON (shop_id, vendor_id)
                vendor_id,
                closing_balance::numeric(12,2) AS bal
              FROM vendor_payments
              WHERE organization_id = ${PRECISION_ORG_ID}
                AND vendor_id IS NOT NULL
              ORDER BY shop_id, vendor_id, payment_date DESC, id DESC
            ),
            vendor_sum AS (
              SELECT vendor_id, COALESCE(SUM(bal), 0)::decimal(12,2) AS total_bal
              FROM latest_branch_bal
              GROUP BY vendor_id
            )
            UPDATE vendors AS v
            SET current_balance = vs.total_bal,
                updated_at = NOW()
            FROM vendor_sum AS vs
            WHERE v.id = vs.vendor_id
              AND v.organization_id = ${PRECISION_ORG_ID}
          `;
        });
      }
    }

    // 5. Load all existing org customers to support cross-branch identity continuity
    const allDbCustomers = await sql<
      Array<{ id: string; shop_id: string; registration_id: string | null; full_name: string; phone: string | null }>
    >`
      SELECT id, shop_id, registration_id, full_name, phone
      FROM customers WHERE organization_id = ${PRECISION_ORG_ID}
    `;
    const customerByRegId = new Map<string, string>();
    const customerByPhoneName = new Map<string, string>();
    for (const c of allDbCustomers) {
      if (c.registration_id) customerByRegId.set(c.registration_id.trim().toUpperCase(), c.id);
      if (isEligibleForOrgMerge(c.phone, c.full_name)) {
        const key = `${normalizePhone10(c.phone)}|${normalizeFullName(c.full_name)}`;
        if (!customerByPhoneName.has(key)) customerByPhoneName.set(key, c.id);
      }
    }

    // Track UI-protected invoices (those carrying PPS- UI receipts) & global org invoice numbers
    const uiReceiptRows = await sql<Array<{ invoice_id: string }>>`
      SELECT DISTINCT invoice_id FROM receipts
      WHERE organization_id = ${PRECISION_ORG_ID} AND receipt_number LIKE 'PPS-%'
    `;
    const protectedInvoiceIds = new Set(uiReceiptRows.map((r) => r.invoice_id));

    const orgInvNumRows = await sql<Array<{ invoice_number: string }>>`
      SELECT invoice_number FROM invoices WHERE organization_id = ${PRECISION_ORG_ID}
    `;
    const allOrgInvoiceNumbers = new Set(orgInvNumRows.map((r) => r.invoice_number));

    // 6. Process Customers, Pre-Sep Settlements, New Post-Sep Invoices/Orders/Receipts, and Post-Sep Prescriptions for all 4 retail branches
    for (const branch of retailShops) {
      const dir = path.join(csvBase, branch.dirName);
      const custRows = readCsvMultiline(path.join(dir, "CUSTOMER_INFO.csv"));
      const bkRows = readCsvMultiline(path.join(dir, "tblBooking.csv"));
      const invRows = readCsvMultiline(path.join(dir, "tblInvoice.csv"));
      const bsummRows = readCsvMultiline(path.join(dir, "BSUMM.csv"));
      const payRows = readCsvMultiline(path.join(dir, "tblPayDetails.csv"));
      const bkDetRows = readCsvMultiline(path.join(dir, "tblBookingDetails.csv"));
      const invDetRows = readCsvMultiline(path.join(dir, "tblInvoiceDetails.csv"));
      const eyeRows = readCsvMultiline(path.join(dir, "EYE_PRESCRIPTION.csv"));
      const clRows = readCsvMultiline(path.join(dir, "CUSTOMER_CL_DETAILS.csv"));
      const orderLensMap = parseOrderLensMap(dir);
      const skuMap = shopSkuToIdMap.get(branch.dirName) || new Map();

      const csvCustById = new Map<string, Record<string, string>>();
      for (const c of custRows) {
        if (c.ID) csvCustById.set(c.ID.trim(), c);
      }

      // Indexes for lookups
      const payByBk = new Map<string, Array<Record<string, string>>>();
      const payByRecp = new Map<string, Array<Record<string, string>>>();
      const bkToInv = new Map<string, string>();
      const invToBk = new Map<string, string>();

      for (const p of payRows) {
        const bk = (p.BookingNo || "").trim();
        const rec = (p.RecpNo || "").trim();
        if (bk) {
          if (!payByBk.has(bk)) payByBk.set(bk, []);
          payByBk.get(bk)!.push(p);
        }
        if (rec && rec.includes("/")) {
          if (!payByRecp.has(rec)) payByRecp.set(rec, []);
          payByRecp.get(rec)!.push(p);
        }
        if (bk && rec && rec.includes("/")) {
          bkToInv.set(bk, rec);
          invToBk.set(rec, bk);
        }
      }
      for (const r of bkRows) {
        const bk = (r.BookingNo || "").trim();
        const rec = (r.B_A_NO || "").trim();
        if (bk && rec && rec.includes("/")) {
          bkToInv.set(bk, rec);
          invToBk.set(rec, bk);
        }
      }
      for (const r of invRows) {
        const rec = (r.InvoiceNo || "").trim();
        const bk = (r.B_A_NO || "").trim();
        if (bk && rec) {
          bkToInv.set(bk, rec);
          invToBk.set(rec, bk);
        }
      }

      const bkHdrMap = new Map(bkRows.map((r) => [(r.BookingNo || "").trim(), r]));
      const invHdrMap = new Map(invRows.map((r) => [(r.InvoiceNo || "").trim(), r]));
      const bsummMap = new Map(bsummRows.map((r) => [(r.InvoiceNo || "").trim(), r]));

      const bkDetMap = new Map<string, Array<Record<string, string>>>();
      for (const d of bkDetRows) {
        const k = (d.InvoiceNo || "").trim();
        if (!k) continue;
        if (!bkDetMap.has(k)) bkDetMap.set(k, []);
        bkDetMap.get(k)!.push(d);
      }
      const invDetMap = new Map<string, Array<Record<string, string>>>();
      for (const d of invDetRows) {
        const k = (d.InvoiceNo || "").trim();
        if (!k) continue;
        if (!invDetMap.has(k)) invDetMap.set(k, []);
        invDetMap.get(k)!.push(d);
      }

      const eyeByOrderNo = new Map<string, Record<string, string>>();
      for (const e of eyeRows) {
        const ord = (e.ORDER_NO || "").trim();
        if (ord && !eyeByOrderNo.has(ord)) eyeByOrderNo.set(ord, e);
      }

      // Load existing DB orders/invoices/receipts/prescriptions for this shop
      const dbOrdInv = await sql<
        Array<{
          order_id: string;
          order_number: string;
          receipt_id: string | null;
          invoice_id: string;
          invoice_number: string;
          status: string;
          total: string;
          amount_paid: string;
          balance_due: string;
          fulfillment_status: string;
          customer_id: string;
        }>
      >`
        SELECT o.id AS order_id, o.order_number, o.receipt_id,
               i.id AS invoice_id, i.invoice_number, i.status, i.total,
               i.amount_paid, i.balance_due, i.fulfillment_status, i.customer_id
        FROM orders o
        JOIN invoices i ON i.id = o.invoice_id
        WHERE o.organization_id = ${PRECISION_ORG_ID} AND o.shop_id = ${branch.shopId}
      `;
      const dbByOrdNo = new Map<string, typeof dbOrdInv[number]>();
      const dbByInvNo = new Map<string, typeof dbOrdInv[number]>();
      for (const r of dbOrdInv) {
        if (r.order_number) dbByOrdNo.set(r.order_number, r);
        if (r.invoice_number) dbByInvNo.set(r.invoice_number, r);
      }

      const dbReceipts = await sql<Array<{ invoice_id: string; receipt_number: string }>>`
        SELECT invoice_id, receipt_number FROM receipts
        WHERE organization_id = ${PRECISION_ORG_ID} AND shop_id = ${branch.shopId}
      `;
      const existingRecKeys = new Set(dbReceipts.map((r) => `${r.invoice_id}|${r.receipt_number}`));

      // Track planned customer resolution helper
      const plannedCustomersToInsert: any[] = [];
      let fallbackWalkinSeq = 1;
      const resolveOrQueueCustomer = (
        csvCustIdRaw: string | null | undefined,
        fallbackName?: string | null,
        fallbackPhone?: string | null,
        fallbackAddr?: string | null,
        createdDate?: string | null
      ): { customerId: string; isPlaceholder: boolean } => {
        const csvId = (csvCustIdRaw || "").trim();
        const csvRec = csvId ? csvCustById.get(csvId) : undefined;
        const regId = csvId ? `${branch.regPrefix}-${csvId}` : null;

        if (regId && customerByRegId.has(regId.toUpperCase())) {
          return { customerId: customerByRegId.get(regId.toUpperCase())!, isPlaceholder: false };
        }

        const rawName = (csvRec?.NAME || fallbackName || "").trim();
        const finalName = rawName && rawName !== "-" ? rawName : "Legacy Walk-In Customer";
        const rawPhone = (csvRec?.MOBILE || csvRec?.PHONE || fallbackPhone || "").trim();
        const cleanPhone10 = normalizePhone10(rawPhone);
        const finalPhone = cleanPhone10 && cleanPhone10.length >= 6 ? cleanPhone10 : "0000000000";

        if (isEligibleForOrgMerge(finalPhone, finalName)) {
          const pKey = `${finalPhone}|${normalizeFullName(finalName)}`;
          if (customerByPhoneName.has(pKey)) {
            return { customerId: customerByPhoneName.get(pKey)!, isPlaceholder: false };
          }
        }

        // Queue deterministic UUID for new customer insert
        const newId = crypto.randomUUID();
        const uniqueRegId =
          regId && !customerByRegId.has(regId.toUpperCase())
            ? regId
            : `${branch.regPrefix}-EXT-${Date.now().toString().slice(-4)}-${fallbackWalkinSeq++}`;

        customerByRegId.set(uniqueRegId.toUpperCase(), newId);
        if (isEligibleForOrgMerge(finalPhone, finalName)) {
          customerByPhoneName.set(`${finalPhone}|${normalizeFullName(finalName)}`, newId);
        }

        const addrParts = [cleanToken(csvRec?.ADDRESS), cleanToken(csvRec?.AREA), cleanToken(fallbackAddr)].filter(Boolean);
        const gradeNote = cleanToken(csvRec?.GRADE) ? `Drishti Grade: ${cleanToken(csvRec?.GRADE)}` : null;

        plannedCustomersToInsert.push({
          id: newId,
          shop_id: branch.shopId,
          organization_id: PRECISION_ORG_ID,
          registration_id: uniqueRegId.slice(0, 50),
          full_name: finalName.slice(0, 255),
          email: cleanToken(csvRec?.EMAIL)?.slice(0, 255) || null,
          phone: finalPhone.slice(0, 20),
          date_of_birth: normalizeDrishtiDate(csvRec?.DOB),
          address: addrParts.length > 0 ? addrParts.join(", ") : cleanToken(csvRec?.ADDRESS) || "-",
          city: cleanToken(csvRec?.CITY)?.slice(0, 100) || null,
          pincode: cleanToken(csvRec?.PINCODE)?.slice(0, 20) || null,
          gender: mapGender(csvRec?.SEX),
          notes: gradeNote,
          store_credit: "0.00",
          created_at: drishtiTimestampIso(normalizeDrishtiDate(csvRec?.ARR_DATE) || createdDate || null),
          updated_at: drishtiTimestampIso(normalizeDrishtiDate(csvRec?.ARR_DATE) || createdDate || null),
        });
        return { customerId: newId, isPlaceholder: false };
      };

      // A. Reconcile Pre-Sep-23 Pending Orders / Booking->Invoice Conversions
      const settlementInvoiceUpdates: any[] = [];
      const settlementOrderUpdates: Array<{ orderId: string; receiptId: string }> = [];
      const settlementReceiptsToInsert: any[] = [];
      const touchedExistingInvoiceIds = new Set<string>();

      for (const existing of dbOrdInv) {
        if (protectedInvoiceIds.has(existing.invoice_id)) continue;
        if (touchedExistingInvoiceIds.has(existing.invoice_id)) continue;

        const bkNo = existing.order_number;
        const pays = payByBk.get(bkNo) || payByRecp.get(existing.invoice_number) || [];
        if (pays.length === 0) continue;

        const hasPostSepActivity = pays.some((p) => {
          const dt = normalizeDrishtiDate(p.PaymentDate) || "";
          return dt > DELTA_CUTOFF_DATE;
        });
        if (!hasPostSepActivity) continue;

        const convertedInvNo = bkToInv.get(bkNo);
        const canUpgradeBookingToInv =
          existing.invoice_number === existing.order_number &&
          Boolean(convertedInvNo && convertedInvNo !== existing.invoice_number && !allOrgInvoiceNumbers.has(convertedInvNo));

        const existingTotal = Number(existing.total || 0);
        const existingPaid = Number(existing.amount_paid || 0);

        let csvPaidSum = 0;
        let lastPayDate: string | null = null;
        let lastPayMethod: "CASH" | "CARD" | "UPI" | "BANK_TRANSFER" = "CASH";
        let isDelivered = existing.fulfillment_status === "DELIVERED";
        let newestReceiptId: string | null = existing.receipt_id;

        const sortedPays = [...pays].sort((a, b) => Number(a.SNO || 0) - Number(b.SNO || 0));
        for (const p of sortedPays) {
          const cash = Math.max(0, Number(p.Cash || 0) || 0);
          const card = Math.max(0, Number(p.Card || 0) || 0);
          const chq = Math.max(0, Number(p.Cheque || 0) || 0);
          const rowPaid = Number((cash + card + chq).toFixed(2));
          csvPaidSum += rowPaid;
          if (p.DEL === "True") isDelivered = true;
          const pDate = normalizeDrishtiDate(p.PaymentDate) || normalizeDrishtiDate(p.BookingDate);
          if (pDate && (!lastPayDate || pDate > lastPayDate)) {
            lastPayDate = pDate;
          }
          if (rowPaid > 0) {
            lastPayMethod = mapPaymentMethod(p.PayMode, cash, card, chq);
            const recpNo = cleanToken(p.RecpNo) || `${bkNo}-S${p.SNO || "1"}`;
            if (!existingRecKeys.has(`${existing.invoice_id}|${recpNo}`)) {
              const recId = crypto.randomUUID();
              existingRecKeys.add(`${existing.invoice_id}|${recpNo}`);
              newestReceiptId = recId;
              const runningBal = Math.max(0, Number((existingTotal - csvPaidSum).toFixed(2)));
              settlementReceiptsToInsert.push({
                id: recId,
                shop_id: branch.shopId,
                organization_id: PRECISION_ORG_ID,
                invoice_id: existing.invoice_id,
                receipt_number: recpNo.slice(0, 50),
                amount_paid: rowPaid.toFixed(2),
                balance_due: runningBal.toFixed(2),
                payment_method: lastPayMethod,
                created_at: drishtiTimestampIso(pDate),
                updated_at: drishtiTimestampIso(pDate),
              });
            }
          }
        }

        // Never downgrade a PAID invoice or reduce amount_paid below DB
        const nextPaid = Math.min(existingTotal, Math.max(existingPaid, Number(csvPaidSum.toFixed(2))));
        const nextBal = existing.status === "PAID" ? 0 : Math.max(0, Number((existingTotal - nextPaid).toFixed(2)));
        const nextStatus = existing.status === "PAID" || nextBal <= 0.01 ? "PAID" : "PENDING";
        const nextFulfill = isDelivered || nextStatus === "PAID" ? "DELIVERED" : existing.fulfillment_status;
        const nextInvNo = canUpgradeBookingToInv && convertedInvNo ? convertedInvNo : existing.invoice_number;

        if (
          nextInvNo !== existing.invoice_number ||
          nextPaid > existingPaid + 0.01 ||
          nextStatus !== existing.status ||
          nextFulfill !== existing.fulfillment_status
        ) {
          touchedExistingInvoiceIds.add(existing.invoice_id);
          if (canUpgradeBookingToInv && convertedInvNo) {
            dbByInvNo.set(convertedInvNo, { ...existing, invoice_number: convertedInvNo });
            allOrgInvoiceNumbers.add(convertedInvNo);
          }
          settlementInvoiceUpdates.push({
            id: existing.invoice_id,
            invoice_number: nextInvNo.slice(0, 50),
            amount_paid: nextPaid.toFixed(2),
            balance_due: nextBal.toFixed(2),
            status: nextStatus,
            fulfillment_status: nextFulfill,
            payment_method: lastPayMethod,
            updated_at: drishtiTimestampIso(lastPayDate),
          });
          if (!existing.receipt_id && newestReceiptId) {
            settlementOrderUpdates.push({ orderId: existing.order_id, receiptId: newestReceiptId });
          }
        }
      }

      // B. Pre-register any remaining post-Sep-23 new customers in CUSTOMER_INFO.csv even without orders
      for (const c of custRows) {
        const arrDt = normalizeDrishtiDate(c.ARR_DATE);
        if (arrDt && arrDt > DELTA_CUTOFF_DATE && c.ID) {
          resolveOrQueueCustomer(c.ID, c.NAME, c.MOBILE || c.PHONE, c.ADDRESS, arrDt);
        }
      }

      // C. Identify brand-new post-Sep-23 Bookings & Direct Invoices
      const newInvoicesToInsert: any[] = [];
      const newOrdersToInsert: any[] = [];
      const newItemsToInsert: any[] = [];
      const newReceiptsToInsert: any[] = [];
      const processedDocKeys = new Set<string>();

      const allCandidateBks = new Set([...bkDetMap.keys(), ...bkHdrMap.keys(), ...payByBk.keys()]);
      for (const bk of allCandidateBks) {
        if (!bk || dbByOrdNo.has(bk) || dbByInvNo.has(bk)) continue;
        const linkedInv = bkToInv.get(bk);
        if (linkedInv && (dbByInvNo.has(linkedInv) || dbByOrdNo.has(linkedInv))) continue;

        const pays = payByBk.get(bk) || (linkedInv ? payByRecp.get(linkedInv) || [] : []);
        const bkHdr = bkHdrMap.get(bk);
        const invHdr = linkedInv ? invHdrMap.get(linkedInv) : undefined;
        const bs = linkedInv ? bsummMap.get(linkedInv) : undefined;
        const eyeRec = eyeByOrderNo.get(bk) || (linkedInv ? eyeByOrderNo.get(linkedInv) : undefined);

        const docDate =
          normalizeDrishtiDate(bkHdr?.BookingDate) ||
          normalizeDrishtiDate(invHdr?.InvoiceDate) ||
          normalizeDrishtiDate(pays[0]?.BookingDate) ||
          normalizeDrishtiDate(pays[0]?.PaymentDate) ||
          normalizeDrishtiDate(bs?.InvoiceDate) ||
          normalizeDrishtiDate(eyeRec?.PRES_DATE);

        if (!docDate || docDate <= DELTA_CUTOFF_DATE) continue;
        const isCancelled = bkHdr?.C_BILL === "True" || invHdr?.C_BILL === "True" || pays.some((p) => p.C_ORDER === "True");
        if (isCancelled) continue;

        const canonicalKey = linkedInv || bk;
        if (processedDocKeys.has(canonicalKey)) continue;
        processedDocKeys.add(canonicalKey);

        const detailRows =
          (linkedInv ? invDetMap.get(linkedInv) : undefined) ||
          bkDetMap.get(bk) ||
          (linkedInv ? bkDetMap.get(linkedInv) : undefined) ||
          [];

        const custIdToken = cleanToken(bkHdr?.ID) || cleanToken(pays[0]?.ID) || cleanToken(eyeRec?.ID);
        const { customerId } = resolveOrQueueCustomer(
          custIdToken,
          bkHdr?.CustomerName || invHdr?.CustomerName || pays[0]?.CustomerName || eyeRec?.NAME,
          bkHdr?.Phone,
          bkHdr?.Address || invHdr?.Address,
          docDate
        );

        const isIgst =
          (invHdr?.B_A_TYPE || bs?.GST_TYPE || "").toUpperCase().includes("IGST");

        const invoiceId = crypto.randomUUID();
        let invoiceNumber = (linkedInv || bk).slice(0, 50);
        if (allOrgInvoiceNumbers.has(invoiceNumber)) {
          invoiceNumber = `${bk}-${branch.regPrefix}`.slice(0, 50);
        }
        allOrgInvoiceNumbers.add(invoiceNumber);

        let invSubtotal = 0;
        let invDiscount = 0;
        let invTax = 0;
        let invTotal = 0;
        let invMrpSum = 0;

        if (detailRows.length > 0) {
          for (const d of detailRows) {
            const qty = Math.max(1, Math.round(Number(d.Qty || 1) || 1));
            const mrp = Math.max(0, Number(d.MRP || 0) || 0);
            const discAmt = Math.max(0, Number(d.Discount || 0) || 0);
            const netTotal = Math.max(0, Number(d.NetTotal || 0) || 0);
            const gstPct = Math.max(0, Number(d.P_GST || 0) || 0);
            let gstAmt = Math.max(0, Number(d.GST || 0) || 0);
            if (gstAmt === 0 && gstPct > 0 && netTotal > 0) {
              gstAmt = Number((netTotal - netTotal / (1 + gstPct / 100)).toFixed(2));
            } else {
              gstAmt = Number(gstAmt.toFixed(2));
            }
            const taxableSub = Number(Math.max(0, netTotal - gstAmt).toFixed(2));
            const grossAmt = mrp * qty;
            const discPct = grossAmt > 0 ? Math.min(100, Number(((discAmt / grossAmt) * 100).toFixed(2))) : 0;

            let cgstPct = 0, cgstAmt = 0, sgstPct = 0, sgstAmt = 0, igstPct = 0, igstAmt = 0;
            if (isIgst) {
              igstPct = gstPct;
              igstAmt = gstAmt;
            } else {
              cgstPct = Number((gstPct / 2).toFixed(2));
              sgstPct = Number((gstPct / 2).toFixed(2));
              cgstAmt = Number((gstAmt / 2).toFixed(2));
              sgstAmt = Number((gstAmt - cgstAmt).toFixed(2));
            }

            const iCode = cleanToken(d.ItemCode);
            const matchedInvId = iCode ? skuMap.get(iCode.toUpperCase()) || null : null;
            const brand = cleanToken(d.Brand);
            const descText = [brand, cleanToken(d.ItemDescription)].filter(Boolean).join(" - ") || cleanToken(d.Item) || "Optical Item";

            newItemsToInsert.push({
              invoice_id: invoiceId,
              inventory_id: matchedInvId,
              shop_id: branch.shopId,
              organization_id: PRECISION_ORG_ID,
              description: descText.slice(0, 255),
              quantity: qty,
              unit_price: mrp.toFixed(2),
              subtotal: taxableSub.toFixed(2),
              discount_percent: discPct.toFixed(2),
              discount_amount: discAmt.toFixed(2),
              cgst_percent: cgstPct.toFixed(2),
              cgst_amount: cgstAmt.toFixed(2),
              sgst_percent: sgstPct.toFixed(2),
              sgst_amount: sgstAmt.toFixed(2),
              igst_percent: igstPct.toFixed(2),
              igst_amount: igstAmt.toFixed(2),
              created_at: drishtiTimestampIso(docDate),
            });

            invSubtotal += taxableSub;
            invDiscount += discAmt;
            invTax += gstAmt;
            invTotal += netTotal;
            invMrpSum += grossAmt;
          }
        } else {
          // Header fallback if detail rows missing
          invTotal = Math.max(0, Number(invHdr?.GrandTotal || bkHdr?.GrandTotal || bs?.NetTotal || pays[0]?.OpenBal || 0));
          invTax = Math.max(0, Number(invHdr?.SalesTaxRs || bkHdr?.SalesTaxRs || 0));
          invDiscount = Math.max(0, Number(invHdr?.DiscountRs || bkHdr?.DiscountRs || bs?.Discount || 0));
          invSubtotal = Number(Math.max(0, invTotal - invTax).toFixed(2));
          invMrpSum = invTotal + invDiscount;
        }

        invSubtotal = Number(invSubtotal.toFixed(2));
        invDiscount = Number(invDiscount.toFixed(2));
        invTax = Number(invTax.toFixed(2));
        invTotal = Number(invTotal.toFixed(2));

        // Payments
        const sortedPays = [...pays].sort((a, b) => Number(a.SNO || 0) - Number(b.SNO || 0));
        let totalPaid = 0;
        let lastPayMethod: "CASH" | "CARD" | "UPI" | "BANK_TRANSFER" = "CASH";
        let isDelivered = invHdr?.DELIVERED === "True" || bkHdr?.DELIVERED === "True";
        let primaryReceiptId: string | null = null;
        let remarksNote: string | null = cleanToken(bkHdr?.Remarks || invHdr?.Remarks);

        for (const p of sortedPays) {
          const cash = Math.max(0, Number(p.Cash || 0) || 0);
          const card = Math.max(0, Number(p.Card || 0) || 0);
          const chq = Math.max(0, Number(p.Cheque || 0) || 0);
          const rowPaid = Number((cash + card + chq).toFixed(2));
          totalPaid += rowPaid;
          if (p.DEL === "True") isDelivered = true;
          if (!remarksNote && cleanToken(p.Remarks)) remarksNote = cleanToken(p.Remarks);
          if (rowPaid > 0) {
            lastPayMethod = mapPaymentMethod(p.PayMode, cash, card, chq);
            const recpNo = cleanToken(p.RecpNo) || `${bk}-S${p.SNO || "1"}`;
            const recId = crypto.randomUUID();
            primaryReceiptId = recId;
            const pDt = normalizeDrishtiDate(p.PaymentDate) || docDate;
            const balAfter = Math.max(0, Number((invTotal - totalPaid).toFixed(2)));
            newReceiptsToInsert.push({
              id: recId,
              shop_id: branch.shopId,
              organization_id: PRECISION_ORG_ID,
              invoice_id: invoiceId,
              receipt_number: recpNo.slice(0, 50),
              amount_paid: rowPaid.toFixed(2),
              balance_due: balAfter.toFixed(2),
              payment_method: lastPayMethod,
              created_at: drishtiTimestampIso(pDt),
              updated_at: drishtiTimestampIso(pDt),
            });
          }
        }

        if (pays.length === 0 && (invHdr || bkHdr)) {
          const fallbackPaid = Math.max(
            0,
            Number(invHdr?.Advance || 0) + Number(invHdr?.Cash || 0) + Number(invHdr?.Card || 0) + Number(invHdr?.Cheque || 0) + Number(bkHdr?.Deposit || 0)
          );
          if (fallbackPaid > 0) {
            totalPaid = Math.min(invTotal, Number(fallbackPaid.toFixed(2)));
            lastPayMethod = mapPaymentMethod(invHdr?.PayMode, Number(invHdr?.Cash || 0), Number(invHdr?.Card || 0), Number(invHdr?.Cheque || 0));
          }
        }

        totalPaid = Math.min(invTotal, Number(totalPaid.toFixed(2)));
        const balDue = Math.max(0, Number((invTotal - totalPaid).toFixed(2)));
        const status = balDue <= 0.01 ? "PAID" : "PENDING";
        const fulfill = isDelivered || status === "PAID" ? "DELIVERED" : "PROCESSING";
        const overallDiscPct = invMrpSum > 0 ? Math.min(100, Number(((invDiscount / invMrpSum) * 100).toFixed(2))) : 0;
        const overallTaxPct = invSubtotal > 0 ? Math.min(28, Number(((invTax / invSubtotal) * 100).toFixed(2))) : 0;

        newInvoicesToInsert.push({
          id: invoiceId,
          shop_id: branch.shopId,
          organization_id: PRECISION_ORG_ID,
          customer_id: customerId,
          invoice_number: invoiceNumber,
          subtotal: invSubtotal.toFixed(2),
          discount: invDiscount.toFixed(2),
          discount_percent: overallDiscPct.toFixed(2),
          tax: invTax.toFixed(2),
          tax_percent: overallTaxPct.toFixed(2),
          total: invTotal.toFixed(2),
          status,
          payment_method: lastPayMethod,
          fulfillment_status: fulfill,
          estimated_delivery: normalizeDrishtiDate(bkHdr?.Due_Date),
          amount_paid: totalPaid.toFixed(2),
          credit_applied: "0.00",
          balance_due: balDue.toFixed(2),
          notes: remarksNote,
          sold_by: cleanToken(bkHdr?.SaleBy)?.slice(0, 255) || null,
          created_at: drishtiTimestampIso(docDate),
          updated_at: drishtiTimestampIso(docDate),
        });

        newOrdersToInsert.push({
          shop_id: branch.shopId,
          organization_id: PRECISION_ORG_ID,
          customer_id: customerId,
          invoice_id: invoiceId,
          receipt_id: primaryReceiptId,
          order_number: bk.slice(0, 50),
          created_at: drishtiTimestampIso(docDate),
          updated_at: drishtiTimestampIso(docDate),
        });
      }

      // D. Post-Sep-23 Prescriptions Sync (EYE_PRESCRIPTION.csv + CUSTOMER_CL_DETAILS.csv)
      const dbRxRows = await sql<Array<{ rx_number: string | null; rx_category: string; customer_id: string; prescribed_at: string | null }>>`
        SELECT rx_number, rx_category, customer_id, prescribed_at::text
        FROM prescriptions WHERE organization_id = ${PRECISION_ORG_ID} AND shop_id = ${branch.shopId}
      `;
      const existingRxByOrder = new Set<string>();
      const existingRxByCustDate = new Set<string>();
      for (const r of dbRxRows) {
        if (r.rx_number) existingRxByOrder.add(`${r.rx_number.trim()}|${r.rx_category}`);
        if (r.prescribed_at) existingRxByCustDate.add(`${r.customer_id}|${r.prescribed_at.slice(0, 10)}|${r.rx_category}`);
      }

      const newPrescriptionsToInsert: any[] = [];

      // D1: Spectacles EYE_PRESCRIPTION.csv
      for (const row of eyeRows) {
        const pDate = normalizeDrishtiDate(row.PRES_DATE);
        const ordNo = cleanToken(row.ORDER_NO);
        if ((!pDate || pDate <= DELTA_CUTOFF_DATE) && (!ordNo || !processedDocKeys.has(ordNo))) continue;
        if (ordNo && existingRxByOrder.has(`${ordNo}|SPECTACLES`)) continue;

        const anomalies: string[] = [];
        const rSph = parseOpticalPowerField(row.R_SPHL, "R_SPHL", { min: -30, max: 30, allowExplicitZero: true }, anomalies);
        const rCyl = parseOpticalPowerField(row.R_CYL, "R_CYL", { min: -20, max: 20 }, anomalies);
        const rAxis = parseOpticalPowerField(row.R_AXIS, "R_AXIS", { min: 0, max: 360, scale: 1 }, anomalies);
        const rAdd = parseOpticalPowerField(row.R_ADDN, "R_ADDN", { min: 0.25, max: 6 }, anomalies);
        const rPd = parseOpticalPowerField(row.R_PD, "R_PD", { min: 15, max: 80, scale: 1 }, anomalies);

        const lSph = parseOpticalPowerField(row.L_SPHL, "L_SPHL", { min: -30, max: 30, allowExplicitZero: true }, anomalies);
        const lCyl = parseOpticalPowerField(row.L_CYL, "L_CYL", { min: -20, max: 20 }, anomalies);
        const lAxis = parseOpticalPowerField(row.L_AXIS, "L_AXIS", { min: 0, max: 360, scale: 1 }, anomalies);
        const lAdd = parseOpticalPowerField(row.L_ADDN, "L_ADDN", { min: 0.25, max: 6 }, anomalies);
        const lPd = parseOpticalPowerField(row.L_PD, "L_PD", { min: 15, max: 80, scale: 1 }, anomalies);

        const rBase = parseEyeBaseField(row.R_BASE);
        const lBase = parseEyeBaseField(row.L_BASE);
        const rPrism = cleanToken(row.R_PRISM);
        const lPrism = cleanToken(row.L_PRISM);

        const rSphFinal = !isZeroNumericToken(rSph) ? rSph : rCyl || rAdd || rBase.acuity ? rSph : null;
        const lSphFinal = !isZeroNumericToken(lSph) ? lSph : lCyl || lAdd || lBase.acuity ? lSph : null;
        const combinedPd = rPd && lPd && Number(rPd) > 0 && Number(lPd) > 0 && Number(rPd) + Number(lPd) <= 95 ? (Number(rPd) + Number(lPd)).toFixed(1) : rPd || lPd || null;

        const cleanMeta = sanitizeClinicalMeta({
          sourceOrderNo: ordNo,
          rawPresNo: cleanToken(row.PRESCRIPTION_NO),
          specs: { rightBase: rBase.rawBase, leftBase: lBase.rawBase, rightPrism: rPrism, leftPrism: lPrism },
          rawAnomalies: anomalies.length > 0 ? anomalies : null,
        } as SanitizedClinicalMeta);

        const hasAnyPower = Boolean(
          rSphFinal || rCyl || rAxis || rAdd || rBase.acuity || rBase.cadd || rPd ||
          lSphFinal || lCyl || lAxis || lAdd || lBase.acuity || lBase.cadd || lPd ||
          rPrism || lPrism
        );
        if (!hasAnyPower) continue;

        const { customerId } = resolveOrQueueCustomer(cleanToken(row.ID), row.NAME, null, null, pDate);
        if (!ordNo && pDate && existingRxByCustDate.has(`${customerId}|${pDate}|SPECTACLES`)) continue;
        if (ordNo) existingRxByOrder.add(`${ordNo}|SPECTACLES`);
        if (pDate) existingRxByCustDate.add(`${customerId}|${pDate}|SPECTACLES`);

        const isNearOnly = Boolean(!rSphFinal && !rCyl && !lSphFinal && !lCyl && (rAdd || lAdd));
        const docName = cleanToken(row["DOC/HOSP"])?.slice(0, 255) || null;
        newPrescriptionsToInsert.push({
          customer_id: customerId,
          shop_id: branch.shopId,
          organization_id: PRECISION_ORG_ID,
          prescription_type: isNearOnly ? "NEAR" : "DISTANCE",
          rx_category: "SPECTACLES",
          rx_number: ordNo?.slice(0, 50) || null,
          lens_type: (ordNo && orderLensMap.get(ordNo)) || null,
          right_sphere: rSphFinal,
          right_cylinder: rCyl,
          right_axis: rAxis,
          right_add: rAdd,
          right_nv: rBase.acuity,
          cadd_right: rBase.cadd,
          left_sphere: lSphFinal,
          left_cylinder: lCyl,
          left_axis: lAxis,
          left_add: lAdd,
          left_nv: lBase.acuity,
          cadd_left: lBase.cadd,
          pd: combinedPd,
          pd_right: rPd,
          pd_left: lPd,
          doctor_name: docName,
          prescribed_by: docName,
          prescribed_at: drishtiTimestampIso(pDate),
          clinical_meta: cleanMeta || null,
          created_at: drishtiTimestampIso(pDate),
          updated_at: drishtiTimestampIso(pDate),
        });
      }

      // D2: Contact Lens CUSTOMER_CL_DETAILS.csv
      for (const row of clRows) {
        const pDate = normalizeDrishtiDate(row.PRES_DATE);
        const ordNo = cleanToken(row.ORDER_NO);
        if ((!pDate || pDate <= DELTA_CUTOFF_DATE) && (!ordNo || !processedDocKeys.has(ordNo))) continue;
        if (ordNo && existingRxByOrder.has(`${ordNo}|CONTACT_LENS`)) continue;

        const anomalies: string[] = [];
        const rSph = parseOpticalPowerField(row["R_POWER/SPH"], "CL_R_SPH", { min: -30, max: 30, allowExplicitZero: true }, anomalies);
        const rCyl = parseOpticalPowerField(row["R_POWER/CYL"], "CL_R_CYL", { min: -20, max: 20 }, anomalies);
        const rAxis = parseOpticalPowerField(row.R_AXIS, "CL_R_AXIS", { min: 0, max: 360, scale: 1 }, anomalies);
        const rVa = parseClVaField(row.R_VA || "");

        const lSph = parseOpticalPowerField(row["L_POWER/SPH"], "CL_L_SPH", { min: -30, max: 30, allowExplicitZero: true }, anomalies);
        const lCyl = parseOpticalPowerField(row["L_POWER/CYL"], "CL_L_CYL", { min: -20, max: 20 }, anomalies);
        const lAxis = parseOpticalPowerField(row.L_AXIS, "CL_L_AXIS", { min: 0, max: 360, scale: 1 }, anomalies);
        const lVa = parseClVaField(row.L_VA || "");

        const cleanMeta = sanitizeClinicalMeta({
          sourceOrderNo: ordNo,
          cl: {
            rightBc: cleanToken(row.R_BC),
            leftBc: cleanToken(row.L_BC),
            rightDia: cleanToken(row.R_DIA),
            leftDia: cleanToken(row.L_DIA),
            rightKrdv: cleanToken(row.R_KRDV),
            leftKrdv: cleanToken(row.L_KRDV),
            rightKrdh: cleanToken(row.R_KRDH),
            leftKrdh: cleanToken(row.L_KRDH),
            addTier: rVa.tier || lVa.tier || null,
          },
          rawAnomalies: anomalies.length > 0 ? anomalies : null,
        } as SanitizedClinicalMeta);

        const rSphFinal = !isZeroNumericToken(rSph) ? rSph : rCyl || rVa.add || rVa.acuity || cleanMeta?.cl ? rSph : null;
        const lSphFinal = !isZeroNumericToken(lSph) ? lSph : lCyl || lVa.add || lVa.acuity || cleanMeta?.cl ? lSph : null;
        const hasAnyCl = Boolean(rSphFinal || rCyl || rAxis || rVa.add || rVa.acuity || lSphFinal || lCyl || lAxis || lVa.add || lVa.acuity || cleanMeta?.cl);
        if (!hasAnyCl) continue;

        const { customerId } = resolveOrQueueCustomer(cleanToken(row.ID), row.NAME, null, null, pDate);
        if (!ordNo && pDate && existingRxByCustDate.has(`${customerId}|${pDate}|CONTACT_LENS`)) continue;
        if (ordNo) existingRxByOrder.add(`${ordNo}|CONTACT_LENS`);
        if (pDate) existingRxByCustDate.add(`${customerId}|${pDate}|CONTACT_LENS`);

        const docName = cleanToken(row["DOC/HOSP"])?.slice(0, 255) || null;
        newPrescriptionsToInsert.push({
          customer_id: customerId,
          shop_id: branch.shopId,
          organization_id: PRECISION_ORG_ID,
          prescription_type: "DISTANCE",
          rx_category: "CONTACT_LENS",
          rx_number: ordNo?.slice(0, 50) || null,
          lens_type: "Contact Lens",
          right_sphere: rSphFinal,
          right_cylinder: rCyl,
          right_axis: rAxis,
          right_add: rVa.add,
          right_nv: rVa.acuity,
          cadd_right: rVa.tier,
          left_sphere: lSphFinal,
          left_cylinder: lCyl,
          left_axis: lAxis,
          left_add: lVa.add,
          left_nv: lVa.acuity,
          cadd_left: lVa.tier,
          pd: null,
          pd_right: null,
          pd_left: null,
          doctor_name: docName,
          prescribed_by: docName,
          prescribed_at: drishtiTimestampIso(pDate),
          clinical_meta: cleanMeta || null,
          created_at: drishtiTimestampIso(pDate),
          updated_at: drishtiTimestampIso(pDate),
        });
      }

      const newRevSum = newInvoicesToInsert.reduce((s, r) => s + Number(r.total || 0), 0);
      console.log(
        `[${branch.shopName}] Customers+= ${plannedCustomersToInsert.length} | Settlements= ${settlementInvoiceUpdates.length} (Receipts+= ${settlementReceiptsToInsert.length}) | NewInvoices= ${newInvoicesToInsert.length} (₹${newRevSum.toFixed(2)}) | LineItems= ${newItemsToInsert.length} | Receipts+= ${newReceiptsToInsert.length} | Rx+= ${newPrescriptionsToInsert.length}`
      );

      if (isApply) {
        await sql.begin(async (tx: any) => {
          // 1. Insert Customers
          for (let i = 0; i < plannedCustomersToInsert.length; i += 400) {
            await tx`
              INSERT INTO customers ${tx(plannedCustomersToInsert.slice(i, i + 400))}
              ON CONFLICT (organization_id, registration_id) DO NOTHING
            `;
          }

          // 2. Apply Pre-Sep Settlements / Booking->Invoice Upgrades
          if (settlementInvoiceUpdates.length > 0) {
            await tx.unsafe(
              `UPDATE invoices AS inv
               SET invoice_number = v.invoice_number,
                   amount_paid = v.amount_paid::decimal(10,2),
                   balance_due = v.balance_due::decimal(10,2),
                   status = v.status::invoice_status,
                   fulfillment_status = v.fulfillment_status::fulfillment_status,
                   payment_method = v.payment_method::payment_method,
                   updated_at = v.updated_at::timestamptz
               FROM jsonb_to_recordset($1::text::jsonb) AS v(
                 id uuid,
                 invoice_number text,
                 amount_paid text,
                 balance_due text,
                 status text,
                 fulfillment_status text,
                 payment_method text,
                 updated_at text
               )
               WHERE inv.id = v.id AND inv.shop_id = $2::uuid`,
              [JSON.stringify(settlementInvoiceUpdates), branch.shopId]
            );
          }
          for (let i = 0; i < settlementReceiptsToInsert.length; i += 400) {
            await tx`INSERT INTO receipts ${tx(settlementReceiptsToInsert.slice(i, i + 400))}`;
          }
          if (settlementOrderUpdates.length > 0) {
            await tx.unsafe(
              `UPDATE orders AS o SET receipt_id = v."receiptId"::uuid
               FROM jsonb_to_recordset($1::text::jsonb) AS v("orderId" uuid, "receiptId" uuid)
               WHERE o.id = v."orderId" AND o.receipt_id IS NULL`,
              [JSON.stringify(settlementOrderUpdates)]
            );
          }

          // 3. Insert New Post-Sep-23 Invoices, Line Items, Receipts & Orders
          for (let i = 0; i < newInvoicesToInsert.length; i += 400) {
            await tx`INSERT INTO invoices ${tx(newInvoicesToInsert.slice(i, i + 400))}`;
          }
          for (let i = 0; i < newItemsToInsert.length; i += 500) {
            await tx`INSERT INTO invoice_items ${tx(newItemsToInsert.slice(i, i + 500))}`;
          }
          for (let i = 0; i < newReceiptsToInsert.length; i += 400) {
            await tx`INSERT INTO receipts ${tx(newReceiptsToInsert.slice(i, i + 400))}`;
          }
          for (let i = 0; i < newOrdersToInsert.length; i += 400) {
            await tx`INSERT INTO orders ${tx(newOrdersToInsert.slice(i, i + 400))}`;
          }

          // 4. Insert Post-Sep-23 Prescriptions
          for (let i = 0; i < newPrescriptionsToInsert.length; i += 400) {
            await tx`INSERT INTO prescriptions ${tx(newPrescriptionsToInsert.slice(i, i + 400))}`;
          }
        });
      }
    }

    console.log(
      isApply
        ? "\nLive database synchronization completed successfully across all 4 retail stores and Warehouse (Sec-104)."
        : "\nDry-run completed with ZERO database writes. Review counts above, then re-run with --apply."
    );
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error("[sync-precision-optics-new-data] Failed:", err);
  process.exit(1);
});
