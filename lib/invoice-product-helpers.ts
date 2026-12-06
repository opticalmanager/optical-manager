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
  isPairPriced: boolean;
  defaultQuantity: number;
  /** Per-piece GST billing rate (`catalogPrice / 2` for pair-priced lenses, `catalogPrice` otherwise). */
  unitPrice: number;
  /** Reference pair price from the catalog when `isPairPriced` is true. */
  pairCatalogPrice: number | undefined;
}

/**
 * Resolves initial quantity and per-unit rate when selecting a catalog product on New Invoice.
 * For Lenses and Contact Lenses, catalog price represents a pair (2 lenses):
 * defaults quantity to 2 and sets per-lens `unitPrice = catalogPrice / 2`, so:
 * - Qty 2 bills the full catalog pair price (`2 * (pairPrice / 2) = pairPrice`)
 * - Editing Qty to 1 automatically halves the line amount (`1 * (pairPrice / 2) = pairPrice / 2`).
 */
export function resolveOpticalSelectionPricing(
  catalogPrice: number,
  ...categoryCandidates: Array<string | null | undefined>
): OpticalSelectionPricing {
  const safePrice =
    Number.isFinite(catalogPrice) && catalogPrice > 0
      ? Number(catalogPrice.toFixed(2))
      : 0;
  const isPairPriced = isPairPricedOpticalCategory(...categoryCandidates);

  if (!isPairPriced) {
    return {
      isPairPriced: false,
      defaultQuantity: 1,
      unitPrice: safePrice,
      pairCatalogPrice: undefined,
    };
  }

  return {
    isPairPriced: true,
    defaultQuantity: 2,
    unitPrice: safePrice > 0 ? Number((safePrice / 2).toFixed(2)) : 0,
    pairCatalogPrice: safePrice > 0 ? safePrice : undefined,
  };
}

/** Formats concise currency numbers (e.g. `1000` -> `1,000`, `499.5` -> `499.50`) for compact table badges. */
export function formatCompactCurrencyAmount(amount: number): string {
  if (!Number.isFinite(amount)) return "0";
  const rounded = Number(amount.toFixed(2));
  const hasDecimals = Math.abs(rounded % 1) > 0.001;
  return rounded.toLocaleString("en-IN", {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  });
}
