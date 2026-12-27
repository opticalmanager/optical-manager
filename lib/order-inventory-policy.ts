/**
 * Policy helpers governing whether an organization/store permits booking orders
 * with custom (non-inventory / out-of-stock) products on the New Invoice page.
 *
 * Key rule:
 * - Default is ON (allowCustomProductOrder = true) for full backwards compatibility.
 * - When turned OFF (allowCustomProductOrder = false):
 *   - Non-lens items MUST be selected from active store inventory with sufficient stock.
 *   - Items whose selected category is "Lenses" (spectacle/ophthalmic lenses) are ALWAYS
 *     exempt so staff can enter custom lens descriptions even when the toggle is OFF.
 */

export interface OrderInventoryPolicyItem {
  description?: string | null;
  category?: string | null;
  inventoryId?: string | null;
  quantity: number;
  availableStock?: number | null;
}

export interface OrderInventoryPolicyResult {
  allowed: boolean;
  code?: "NOT_IN_INVENTORY" | "INSUFFICIENT_STOCK";
  reason?: string;
}

/**
 * Returns true strictly when the selected product category is Lenses (ophthalmic/spectacle lenses).
 * Excludes Contact Lenses, Solutions, Frames, Sunglasses, and Accessories.
 */
export function isExemptCustomLensCategory(category?: string | null): boolean {
  if (!category || typeof category !== "string") return false;
  const normalized = category
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");

  if (!normalized) return false;
  if (normalized.includes("contact") || normalized.includes("solution")) {
    return false;
  }

  return (
    normalized === "lens" ||
    normalized === "lenses" ||
    normalized === "optical lens" ||
    normalized === "optical lenses" ||
    normalized === "ophthalmic lens" ||
    normalized === "ophthalmic lenses" ||
    normalized === "spectacle lens" ||
    normalized === "spectacle lenses" ||
    normalized === "rx lens" ||
    normalized === "rx lenses"
  );
}

/**
 * Evaluates a single order line item against the store's custom product booking policy.
 */
export function validateOrderItemAgainstInventoryPolicy(
  item: OrderInventoryPolicyItem,
  allowCustomProductOrder: boolean
): OrderInventoryPolicyResult {
  // 1. Default / enabled mode allows custom non-inventory items freely
  if (allowCustomProductOrder) {
    return { allowed: true };
  }

  // 2. Lenses category is always exempt even when custom product booking is OFF
  if (isExemptCustomLensCategory(item.category)) {
    return { allowed: true };
  }

  const label = (item.description || "").trim() || "This item";
  const hasInventoryLink = Boolean(item.inventoryId && String(item.inventoryId).trim().length > 0);

  if (!hasInventoryLink) {
    return {
      allowed: false,
      code: "NOT_IN_INVENTORY",
      reason: `"${label}" is not available in store inventory. Select an in-stock item from inventory, or set category to Lenses for custom lens orders.`,
    };
  }

  if (
    typeof item.availableStock === "number" &&
    !Number.isNaN(item.availableStock) &&
    (item.availableStock <= 0 || item.quantity > item.availableStock)
  ) {
    const safeStock = Math.max(0, item.availableStock);
    return {
      allowed: false,
      code: "INSUFFICIENT_STOCK",
      reason: `"${label}" is not available in sufficient stock (${safeStock} in inventory, requested ${item.quantity}).`,
    };
  }

  return { allowed: true };
}

export interface FirstColumnIdentifierItem {
  description?: string | null;
  category?: string | null;
  inventoryId?: string | null;
  searchQuery?: string | null;
  barcode?: string | null;
  productCode?: string | null;
  sku?: string | null;
}

/**
 * Enforces that non-lens categories MUST have a product code / barcode / inventory selection
 * in the first column ("Product") of the New Invoice product table, while Lenses category rows
 * can be booked even when the first column is completely blank.
 */
export function validateFirstColumnProductIdentifier(
  item: FirstColumnIdentifierItem
): { allowed: boolean; reason?: string } {
  if (isExemptCustomLensCategory(item.category)) {
    return { allowed: true };
  }

  const hasIdentifier = Boolean(
    (item.inventoryId && item.inventoryId.trim().length > 0) ||
      (item.searchQuery && item.searchQuery.trim().length > 0) ||
      (item.barcode && item.barcode.trim().length > 0) ||
      (item.productCode && item.productCode.trim().length > 0) ||
      (item.sku && item.sku.trim().length > 0)
  );

  if (hasIdentifier) {
    return { allowed: true };
  }

  const label = (item.description || "").trim() || "this item";
  const catLabel = (item.category || "non-lens").trim();
  return {
    allowed: false,
    reason: `Barcode / Product Code in the first column is required for "${label}" (${catLabel}). Only Lenses can be booked without a barcode or product code.`,
  };
}

/**
 * Pure smart policy resolver for auto-adding custom/non-inventory billed items to inventory.
 *
 * Rules:
 * - Only allowed when BOTH `allow_custom_product_order` is ON AND
 *   `auto_add_custom_items_to_inventory` is explicitly ON.
 * - Whenever `allow_custom_product_order` is OFF, returns `false` unconditionally
 *   (so exempt custom Lenses billed without a barcode/code do NOT pollute inventory).
 */
export function resolveAutoAddCustomItemsToInventory(
  allowCustomProductOrder: boolean,
  autoAddCustomItemsToInventory: boolean
): boolean {
  return Boolean(allowCustomProductOrder && autoAddCustomItemsToInventory);
}
