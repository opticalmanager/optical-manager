export interface InventoryStoreOption {
  id: string;
  name: string;
  displayName: string;
}

export interface CrossStoreInventoryScopeInput {
  ownShopId: string | null | undefined;
  requestedShopId?: string | null;
  orgShops: InventoryStoreOption[];
  allowCrossStoreToggle: boolean;
}

export interface CrossStoreInventoryScopeResult {
  activeShopId: string;
  isViewingOtherStore: boolean;
  canSwitchStores: boolean;
  availableShops: InventoryStoreOption[];
  requestedShopRejected: boolean;
}

function sanitizeShopId(value?: string | null): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed === "undefined" || trimmed === "null") {
    return undefined;
  }
  return trimmed;
}

/**
 * Pure domain resolver for Cross-Store Inventory Switcher access.
 *
 * Rules:
 * - Single-store organizations (orgShops.length <= 1): dropdown is hidden (`canSwitchStores = false`),
 *   and users are always locked to their own store.
 * - Multi-store organizations with toggle OFF: dropdown is hidden (`canSwitchStores = false`),
 *   and users are locked to their own store.
 * - Multi-store organizations with toggle ON: dropdown is shown (`canSwitchStores = true`),
 *   and users can view/update any shop belonging to their organization (foreign shopIds are rejected).
 */
export function resolveCrossStoreInventoryAccess(
  input: CrossStoreInventoryScopeInput
): CrossStoreInventoryScopeResult {
  const ownShopId = sanitizeShopId(input.ownShopId) || input.orgShops[0]?.id || "";
  const requestedShopId = sanitizeShopId(input.requestedShopId);
  const isMultiStoreOrg = input.orgShops.length > 1;
  const canSwitchStores = isMultiStoreOrg && Boolean(input.allowCrossStoreToggle);

  if (!canSwitchStores) {
    const requestedShopRejected = Boolean(requestedShopId && requestedShopId !== ownShopId);
    return {
      activeShopId: ownShopId,
      isViewingOtherStore: false,
      canSwitchStores: false,
      availableShops: [],
      requestedShopRejected,
    };
  }

  const matchedRequestedShop = requestedShopId
    ? input.orgShops.find((shop) => shop.id === requestedShopId)
    : undefined;

  const requestedShopRejected = Boolean(requestedShopId && !matchedRequestedShop);
  const activeShopId = matchedRequestedShop ? matchedRequestedShop.id : ownShopId;

  return {
    activeShopId,
    isViewingOtherStore: Boolean(ownShopId) && activeShopId !== ownShopId,
    canSwitchStores: true,
    availableShops: input.orgShops,
    requestedShopRejected,
  };
}

/**
 * Determines whether a user can edit/update/delete an inventory item belonging to `targetItemShopId`
 * (assuming `organizationId` ownership has already been verified).
 */
export function canMutateInventoryForShop(params: {
  userRole: string;
  userShopId?: string | null;
  targetItemShopId?: string | null;
  allowCrossStoreToggle: boolean;
  isMultiStoreOrg: boolean;
}): boolean {
  if (params.userRole === "SUPER_ADMIN" || params.userRole === "OWNER") {
    return true;
  }
  if (!params.targetItemShopId || !params.userShopId) {
    return true;
  }
  if (params.targetItemShopId === params.userShopId) {
    return true;
  }
  return Boolean(params.isMultiStoreOrg && params.allowCrossStoreToggle);
}
