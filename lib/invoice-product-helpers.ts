/**
 * Pure inventory search ranking and billing line-item formatting helpers
 * shared across live search, offline IndexedDB autocomplete, barcode ingestion,
 * and Enter-key quick selection in NewInvoiceForm.
 */

export function cleanProductToken(val: unknown): string {
  if (val === null || val === undefined) return "";
  const s = String(val).trim();
  if (!s) return "";
  const lower = s.toLowerCase();
  if (lower === "n/a" || lower === "na" || lower === "null" || lower === "undefined") {
    return "";
  }
  return s;
}

/**
 * Formats an inventory record into a crisp, non-duplicated billing description
 * (e.g. avoids repeating Brand when Product Name already starts with Brand).
 */
export function formatInvoiceProductDescription(product: any): string {
  if (!product || typeof product !== "object") return "Product";

  const prodName = cleanProductToken(product.productName) || cleanProductToken(product.name);
  const brand = cleanProductToken(product.brand);
  const model = cleanProductToken(product.model);

  const parts: string[] = [];
  if (prodName) {
    parts.push(prodName);
  }
  const lowerJoined = () => parts.join(" ").toLowerCase();

  if (brand && !lowerJoined().includes(brand.toLowerCase())) {
    parts.push(brand);
  }
  if (model && !lowerJoined().includes(model.toLowerCase())) {
    parts.push(model);
  }

  return parts.join(" • ") || "Product";
}

/**
 * Normalizes a cloud `/api/search` inventory item so cloud and offline suggestions share
 * an identical field shape before ranking and selection.
 */
export function normalizeCloudInventoryRecord(p: any) {
  const numPrice = parseFloat(String(p.price ?? p.sellingPrice ?? p.selling_price ?? 0)) || 0;
  const intQty = parseInt(String(p.quantity ?? p.stockQuantity ?? p.stock_quantity ?? 0), 10) || 0;
  return {
    ...p,
    id: p.id,
    name: p.name || p.productName || "Product",
    productName: p.productName || p.name || "Product",
    productCode: cleanProductToken(p.productCode),
    barcode: cleanProductToken(p.barcode),
    sku: cleanProductToken(p.sku),
    category: p.category || "GENERAL",
    brand: cleanProductToken(p.brand),
    model: cleanProductToken(p.model),
    price: numPrice,
    sellingPrice: numPrice,
    quantity: intQty,
    stockQuantity: intQty,
    cgstPercent: parseFloat(String(p.cgstPercent ?? 0)) || 0,
    sgstPercent: parseFloat(String(p.sgstPercent ?? 0)) || 0,
    igstPercent: parseFloat(String(p.igstPercent ?? 0)) || 0,
  };
}

/**
 * Deduplicates and deterministically ranks inventory suggestions so the top item (`index 0`)
 * selected by pressing Enter is always the strongest match (exact barcode/SKU/code > exact name
 * > starts-with code/name > substring match, prioritizing available in-stock items on ties).
 */
export function rankProductSuggestions<T extends Record<string, any>>(
  products: T[] | null | undefined,
  query: string
): T[] {
  if (!Array.isArray(products) || products.length === 0) return [];
  const q = query.trim().toLowerCase();

  // Deduplicate by id (or composite code+name fallback)
  const deduped: T[] = [];
  const seen = new Set<string>();
  for (const p of products) {
    if (!p || typeof p !== "object") continue;
    const key = p.id
      ? String(p.id)
      : `${cleanProductToken(p.productCode)}|${cleanProductToken(p.sku)}|${cleanProductToken(p.name)}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(p);
    }
  }

  if (!q) return deduped;

  const scoreItem = (p: Record<string, any>): number => {
    const code = cleanProductToken(p.productCode).toLowerCase();
    const sku = cleanProductToken(p.sku).toLowerCase();
    const barcode = cleanProductToken(p.barcode).toLowerCase();
    const prodName = cleanProductToken(p.productName).toLowerCase();
    const name = cleanProductToken(p.name).toLowerCase();
    const brand = cleanProductToken(p.brand).toLowerCase();
    const model = cleanProductToken(p.model).toLowerCase();
    const qty = Number(p.stockQuantity ?? p.quantity ?? 0) || 0;

    let score = 0;

    // Tier 1: Exact code/SKU/barcode match (fastest cashier/scanner priority)
    if ((barcode && barcode === q) || (code && code === q) || (sku && sku === q)) {
      score += 1000;
    } else if (
      (barcode && barcode.startsWith(q)) ||
      (code && code.startsWith(q)) ||
      (sku && sku.startsWith(q))
    ) {
      score += 550;
    }

    // Tier 2: Exact or prefix match on Product Name / Brand / Model
    if ((prodName && prodName === q) || (name && name === q)) {
      score += 750;
    } else if (
      (prodName && prodName.startsWith(q)) ||
      (name && name.startsWith(q)) ||
      (model && model === q)
    ) {
      score += 360;
    } else if ((brand && brand.startsWith(q)) || (model && model.startsWith(q))) {
      score += 240;
    }

    // Tier 3: Word-boundary match inside name/brand/model
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const wordRegex = new RegExp(`\\b${escaped}`);
    if (wordRegex.test(prodName) || wordRegex.test(name) || wordRegex.test(model)) {
      score += 120;
    }

    // Stock tie-breaker: prefer items with positive on-hand stock over 0/negative stock
    if (qty > 0) {
      score += 40;
    }

    return score;
  };

  return [...deduped].sort((a, b) => {
    const diff = scoreItem(b) - scoreItem(a);
    if (diff !== 0) return diff;
    const lenA = (cleanProductToken(a.productName || a.name) || "").length;
    const lenB = (cleanProductToken(b.productName || b.name) || "").length;
    if (lenA !== lenB) return lenA - lenB;
    return String(a.productName || a.name || "").localeCompare(
      String(b.productName || b.name || "")
    );
  });
}

/**
 * Picks the cleanest non-empty code or display token for the row's Product Search cell.
 */
export function resolveProductSearchDisplayToken(product: any): string {
  const code =
    cleanProductToken(product?.barcode) ||
    cleanProductToken(product?.productCode) ||
    cleanProductToken(product?.sku);
  if (code) return code;
  return cleanProductToken(product?.productName) || cleanProductToken(product?.name) || "Product";
}

export interface MinimalLineItemState {
  inventoryId?: string | null;
  description?: string | null;
  searchQuery?: string | null;
  unitPrice?: number | null;
  sellingPrice?: number | null;
  rowTotal?: number | null;
}

/**
 * Determines whether a billing row has real selected or manually entered product info.
 * Empty trailing rows return false so they are excluded from totals, validation, and saved invoices.
 */
export function isLineItemFilled(item: MinimalLineItemState | null | undefined): boolean {
  if (!item) return false;
  return Boolean(
    item.inventoryId ||
      (item.description || "").trim().length > 0 ||
      (item.searchQuery || "").trim().length > 0 ||
      (Number(item.unitPrice) || 0) > 0 ||
      (Number(item.sellingPrice) || 0) > 0 ||
      (Number(item.rowTotal) || 0) > 0
  );
}

/**
 * Maintains the POS trailing-blank-row invariant:
 * - If the final row contains product info, appends one fresh blank row via `createBlank`.
 * - Collapses redundant consecutive empty rows at the tail down to a single clean blank row.
 */
export function ensureTrailingBlankRow<T extends MinimalLineItemState>(
  items: T[],
  createBlank: () => T
): T[] {
  if (!Array.isArray(items) || items.length === 0) {
    return [createBlank()];
  }

  const next = [...items];
  while (
    next.length > 1 &&
    !isLineItemFilled(next[next.length - 1]) &&
    !isLineItemFilled(next[next.length - 2])
  ) {
    next.pop();
  }

  if (isLineItemFilled(next[next.length - 1])) {
    next.push(createBlank());
  }

  return next;
}

const NON_PAIR_CATEGORY_EXCLUSION_PATTERN =
  /\b(solution|solutions|cleaner|cleaners|spray|drop|drops|case|cases|kit|kits|cloth|wipe|wipes|frame|frames|sunglass|sunglasses|goggle|goggles|reader|readers|reading|accessory|accessories)\b/i;

const EXACT_PAIR_CATEGORY_TOKENS = new Set([
  "lens",
  "lenses",
  "rxlens",
  "rxlenses",
  "opticallens",
  "opticallenses",
  "spectaclelens",
  "spectaclelenses",
  "contactlens",
  "contactlenses",
  "cl",
  "scl",
  "rgp",
]);

/**
 * Identifies optical categories priced per pair (2 lenses) by default in optical catalogs:
 * specifically Lens (`LENS`, `Lenses`, etc.) and Contact Lens (`CONTACT_LENS`, `Contact Lenses`, etc.).
 * Explicitly excludes non-pair items that contain "lens" (e.g. `Contact Lens Solution`, `Lens Cleaner`, `Lens Case`).
 */
export function isPairPricedOpticalCategory(
  ...categoryCandidates: Array<string | null | undefined>
): boolean {
  const nonEmpty = categoryCandidates
    .map((c) => (typeof c === "string" ? c.trim() : ""))
    .filter(Boolean);

  if (nonEmpty.length === 0) return false;

  // Reject immediately if any candidate names an accessory, solution, cleaner, case, or frame/sunglass.
  for (const candidate of nonEmpty) {
    if (NON_PAIR_CATEGORY_EXCLUSION_PATTERN.test(candidate)) {
      return false;
    }
  }

  return nonEmpty.some((candidate) => {
    const compact = candidate.toLowerCase().replace(/[\s_-]+/g, "");
    if (EXACT_PAIR_CATEGORY_TOKENS.has(compact)) {
      return true;
    }
    return /(^|[\s_-])(?:contact\s*)?lens(?:es)?$/i.test(candidate);
  });
}

export interface OpticalSelectionPricing {
  /** True when the selected product belongs to Lenses or Contact Lenses and should default to Qty 2. */
  isPairDefaultQty: boolean;
  defaultQuantity: number;
  /** Real per-unit catalog selling price as saved in inventory (never altered or halved). */
  unitPrice: number;
}

export interface OpticalQuantityContext {
  inventoryId?: string | null;
  barcode?: string | null;
  productCode?: string | null;
  sku?: string | null;
}

/**
 * Returns true when an optical product is linked to a real inventory record AND has
 * at least one authentic barcode / product code / SKU (excluding synthetic auto-ingested `CUST-...` codes).
 */
export function hasInventoryLensIdentifier(
  ctx?: OpticalQuantityContext | null
): boolean {
  if (!ctx) return false;
  if (!cleanProductToken(ctx.inventoryId)) return false;
  const candidates = [
    cleanProductToken(ctx.barcode),
    cleanProductToken(ctx.productCode),
    cleanProductToken(ctx.sku),
  ].filter(Boolean);
  return candidates.some((code) => !/^CUST-/i.test(code));
}

/**
 * Smart pair-quantity policy for Lenses & Contact Lenses:
 * - Real inventoried lenses with a barcode / product code / SKU default to Qty `1`.
 * - Custom / uncoded lenses (no inventory link, no barcode/code, or synthetic `CUST-...`) default to Qty `2` (pair).
 * - Non-lens categories (Frames, Sunglasses, Solutions, Accessories, etc.) always default to Qty `1`.
 */
export function shouldDefaultToPairQuantity(
  categoryCandidates: Array<string | null | undefined>,
  ctx?: OpticalQuantityContext | null
): boolean {
  if (!isPairPricedOpticalCategory(...categoryCandidates)) return false;
  if (hasInventoryLensIdentifier(ctx)) return false;
  return true;
}

export interface SmartOpticalPricingInput extends OpticalQuantityContext {
  price: number;
  categories: Array<string | null | undefined>;
}

/**
 * Centralized optical quantity & unit price resolver shared across New Invoice and Bill-to-Bill.
 * Keeps `unitPrice` as the exact catalog selling/cost price (never altered or halved).
 */
export function resolveSmartOpticalPricing(
  input: SmartOpticalPricingInput
): OpticalSelectionPricing {
  const safePrice =
    Number.isFinite(input.price) && input.price > 0
      ? Number(input.price.toFixed(2))
      : 0;
  const isPairDefaultQty = shouldDefaultToPairQuantity(input.categories, {
    inventoryId: input.inventoryId,
    barcode: input.barcode,
    productCode: input.productCode,
    sku: input.sku,
  });

  return {
    isPairDefaultQty,
    defaultQuantity: isPairDefaultQty ? 2 : 1,
    unitPrice: safePrice,
  };
}

/**
 * Resolves initial quantity and per-unit rate when selecting a catalog product on New Invoice.
 * For Lenses and Contact Lenses without a real inventory code/barcode, automatically suggests `defaultQuantity = 2`
 * while keeping `unitPrice` as the exact catalog selling price per unit so line totals scale linearly:
 * Qty 1 = 1 × price, Qty 2 = 2 × price, Qty 3 = 3 × price, Qty 4 = 4 × price, etc.
 */
export function resolveOpticalSelectionPricing(
  catalogPrice: number,
  ...categoryCandidates: Array<string | null | undefined>
): OpticalSelectionPricing {
  return resolveSmartOpticalPricing({
    price: catalogPrice,
    categories: categoryCandidates,
  });
}

export interface RoundedPayableResult {
  exactTotal: number;
  roundedTotal: number;
  roundOff: number;
}

/**
 * Smartly rounds a payable invoice total UP to the nearest higher whole rupee integer.
 * Normalizes to paise first so floating-point noise (e.g. 2689.0000000004) never adds a phantom ₹1.
 */
export function roundUpToNearestRupee(rawAmount: number): RoundedPayableResult {
  const safe = Number.isFinite(rawAmount) ? Math.max(0, rawAmount) : 0;
  const exactTotal = Number(safe.toFixed(2));
  const paise = Math.round(exactTotal * 100);
  const roundedTotal = paise % 100 === 0 ? paise / 100 : Math.ceil(paise / 100);
  const roundOff = Number((roundedTotal - exactTotal).toFixed(2));
  return { exactTotal, roundedTotal, roundOff };
}

/**
 * Computes the line-level display price (`qty * unitPrice`) shown in the New Invoice
 * Price cell so changing quantity updates the displayed Price proportionally.
 */
export function computeLineDisplayPrice(
  quantity: number | "" | null | undefined,
  unitOrSellingPrice: number | null | undefined
): number {
  const qty = quantity === "" || quantity === null || quantity === undefined ? 0 : Math.max(0, Number(quantity) || 0);
  const unit = Math.max(0, Number(unitOrSellingPrice) || 0);
  if (qty <= 0 || unit <= 0) return 0;
  return Number((qty * unit).toFixed(2));
}

/**
 * Converts a user-entered line price back into a per-unit price (`linePrice / qty`)
 * so `unitPrice` / `sellingPrice` remain accurate for subsequent quantity changes and DB storage.
 */
export function resolveUnitPriceFromLinePrice(
  linePrice: number | null | undefined,
  quantity: number | "" | null | undefined
): number {
  const safeLine = Math.max(0, Number(linePrice) || 0);
  const effectiveQty =
    quantity === "" || quantity === null || quantity === undefined
      ? 1
      : Math.max(1, Number(quantity) || 1);
  return safeLine / effectiveQty;
}
