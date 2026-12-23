import { db } from "@/lib/drizzle";
import { shops, invoices } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { getAllowCrossStoreInventoryView } from "@/services/customization.service";
import type { ModulePermissions } from "@/db/schema/profiles";
import { canUserSwitchBranches } from "@/utils/permissions";

export interface TenantUser {
  id?: string;
  role: string;
  organizationId?: string | null;
  shopId?: string | null;
  homeShopId?: string | null;
  permissions?: ModulePermissions | Record<string, any> | null;
  isActive?: boolean;
}

/**
 * Resolves and validates the authorized shop for the current user session.
 * - SHOP_MANAGER: Can ONLY operate in their assigned shopId. If requestedShopId is supplied and differs, throws 403 Forbidden.
 * - OWNER: Can operate across any shop within their organization. Validates that requestedShopId belongs to their organization.
 * - SUPER_ADMIN: Can operate globally.
 */
export async function resolveAuthorizedShop(
  user: TenantUser,
  requestedShopId?: string | null
): Promise<string> {
  if (!user) {
    throw new Error("Unauthorized");
  }

  if (user.isActive === false) {
    throw new Error("Account is deactivated.");
  }

  const cleanRequestedShopId =
    requestedShopId &&
    requestedShopId !== "undefined" &&
    requestedShopId !== "null" &&
    requestedShopId.trim() !== ""
      ? requestedShopId.trim()
      : undefined;

  if (user.role === "SUPER_ADMIN") {
    return cleanRequestedShopId || user.shopId || "";
  }

  if (user.role === "SHOP_MANAGER") {
    if (!user.shopId) {
      throw new Error("Forbidden: No assigned branch outlet found for your account.");
    }
    if (!cleanRequestedShopId || cleanRequestedShopId === user.shopId) {
      return user.shopId;
    }
    // Allow explicit same-org branch switching when `switch_branches` permission is granted
    if (canUserSwitchBranches(user) && user.organizationId) {
      const [targetShop] = await db
        .select({ id: shops.id })
        .from(shops)
        .where(
          and(
            eq(shops.id, cleanRequestedShopId),
            eq(shops.organizationId, user.organizationId)
          )
        )
        .limit(1);

      if (targetShop) {
        return targetShop.id;
      }
      throw new Error("Forbidden: The requested shop outlet does not belong to your organization.");
    }
    throw new Error("Forbidden: You cannot access or modify records of another shop outlet.");
  }

  if (user.role === "OWNER") {
    if (!user.organizationId) {
      throw new Error("Forbidden: No organization linked to owner account.");
    }

    const targetShopId = cleanRequestedShopId || user.shopId;
    if (!targetShopId) {
      // Resolve first shop in organization
      const [firstShop] = await db
        .select({ id: shops.id })
        .from(shops)
        .where(eq(shops.organizationId, user.organizationId))
        .limit(1);

      if (!firstShop) {
        throw new Error("No branch outlets registered in this organization.");
      }
      return firstShop.id;
    }

    // Strictly verify target shop belongs to owner's organization
    const [shop] = await db
      .select({ id: shops.id })
      .from(shops)
      .where(and(eq(shops.id, targetShopId), eq(shops.organizationId, user.organizationId)))
      .limit(1);

    if (!shop) {
      throw new Error("Forbidden: The requested shop outlet does not belong to your organization.");
    }

    return shop.id;
  }

  throw new Error("Forbidden: Invalid user role.");
}

/**
 * Assert that a record belonging to a shop/org can be accessed by the user.
 */
export function assertEntityAccess(
  user: TenantUser,
  recordOrgId: string | null | undefined,
  recordShopId?: string | null | undefined
): void {
  if (!user || user.isActive === false) {
    throw new Error("Unauthorized");
  }

  if (user.role === "SUPER_ADMIN") return;

  if (user.organizationId !== recordOrgId) {
    throw new Error("Forbidden: Access denied to foreign organization record.");
  }

  if (
    user.role === "SHOP_MANAGER" &&
    !canUserSwitchBranches(user) &&
    recordShopId &&
    recordShopId !== user.shopId
  ) {
    throw new Error("Forbidden: Access denied to foreign shop outlet record.");
  }
}

/**
 * Constructs an authorized SQL condition for accessing invoices.
 * Restricts SHOP_MANAGER to their assigned shopId while allowing OWNER access across the organization.
 */
export function getInvoiceAccessCondition(invoiceId: string, user: TenantUser) {
  if (user.role === "SUPER_ADMIN") {
    return eq(invoices.id, invoiceId);
  }
  const conds = [
    eq(invoices.id, invoiceId),
    eq(invoices.organizationId, user.organizationId!),
  ];
  if (user.role === "SHOP_MANAGER" && user.shopId && !canUserSwitchBranches(user)) {
    conds.push(eq(invoices.shopId, user.shopId));
  }
  return and(...conds);
}

/**
 * Resolves the authorized shopId for Inventory read/export/edit operations.
 * Unlike strict `resolveAuthorizedShop`, allows SHOP_MANAGER / STAFF to access
 * another branch within their SAME organization when:
 * 1. The organization has > 1 stores, AND
 * 2. The owner customization toggle `allow_cross_store_inventory_view` is ON, AND
 * 3. The requested shop strictly belongs to `user.organizationId`.
 */
export async function resolveAuthorizedInventoryShop(
  user: TenantUser,
  requestedShopId?: string | null
): Promise<string> {
  if (!user) {
    throw new Error("Unauthorized");
  }

  if (user.isActive === false) {
    throw new Error("Account is deactivated.");
  }

  const cleanRequestedShopId =
    requestedShopId &&
    requestedShopId !== "undefined" &&
    requestedShopId !== "null" &&
    requestedShopId.trim() !== ""
      ? requestedShopId.trim()
      : undefined;

  // Own shop or non-SHOP_MANAGER roles use standard authorization
  if (
    user.role !== "SHOP_MANAGER" ||
    !cleanRequestedShopId ||
    cleanRequestedShopId === user.shopId
  ) {
    return resolveAuthorizedShop(user, cleanRequestedShopId);
  }

  // SHOP_MANAGER requesting a different store in their organization
  if (!user.organizationId || !user.shopId) {
    throw new Error("Forbidden: No assigned branch outlet found for your account.");
  }

  const [allowCrossStore, orgShops] = await Promise.all([
    getAllowCrossStoreInventoryView(user.organizationId),
    db
      .select({ id: shops.id })
      .from(shops)
      .where(eq(shops.organizationId, user.organizationId)),
  ]);

  if (!allowCrossStore || orgShops.length <= 1) {
    throw new Error(
      "Forbidden: Cross-store inventory access is disabled for your organization."
    );
  }

  const targetShop = orgShops.find((s) => s.id === cleanRequestedShopId);
  if (!targetShop) {
    throw new Error(
      "Forbidden: The requested shop outlet does not belong to your organization."
    );
  }

  return targetShop.id;
}
