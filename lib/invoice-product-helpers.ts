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
