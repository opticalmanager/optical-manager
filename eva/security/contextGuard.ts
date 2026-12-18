import { db } from "@/lib/drizzle";
import { shops } from "@/db/schema";
import { getCurrentUser } from "@/services/auth.service";
import type { SessionUser } from "@/types";
import { eq } from "drizzle-orm";

export interface TrustedContext {
  organizationId: string;
  ownerUserId: string;
  timezone: string;
  allowedShopIds: string[];
}

export class EvaAuthError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message = "Forbidden: Owner access required.", statusCode = 403, code = "EVA_FORBIDDEN") {
    super(message);
    this.name = "EvaAuthError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class TenantAccessError extends Error {
  public readonly statusCode = 403;
  public readonly code = "TENANT_ACCESS_DENIED";

  constructor(message = "Forbidden: Requested shop does not belong to your organization.") {
    super(message);
    this.name = "TenantAccessError";
  }
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type ShopIdsLookup = (organizationId: string) => Promise<string[]>;

const defaultShopIdsLookup: ShopIdsLookup = async (organizationId: string) => {
  const rows = await db
    .select({ id: shops.id })
    .from(shops)
    .where(eq(shops.organizationId, organizationId));
  return rows.map((r) => r.id);
};

/**
 * Resolves a verified Owner-only Eva execution context from a SessionUser.
 * Exposed separately so unit tests can exercise role/tenant gates cleanly.
 */
export async function resolveOwnerEvaContextFromUser(
  user: SessionUser | null | undefined,
  options?: {
    timezone?: string;
    lookupOrgShopIds?: ShopIdsLookup;
  }
): Promise<TrustedContext> {
  if (!user || user.isActive === false) {
    throw new EvaAuthError("Forbidden: Valid authenticated owner session required.", 403, "UNAUTHENTICATED");
  }

  if (user.role !== "OWNER") {
    throw new EvaAuthError(
      "Forbidden: Eva AI Copilot is restricted exclusively to Organization Owners.",
      403,
      "OWNER_ROLE_REQUIRED"
    );
  }

  if (!user.organizationId || !UUID_REGEX.test(user.organizationId)) {
    throw new EvaAuthError(
      "Forbidden: Owner account is missing a valid organization binding.",
      403,
      "MISSING_ORGANIZATION"
    );
  }

  if (!user.id || !UUID_REGEX.test(user.id)) {
    throw new EvaAuthError("Forbidden: Invalid owner user identity.", 403, "MISSING_OWNER_ID");
  }

  const lookup = options?.lookupOrgShopIds ?? defaultShopIdsLookup;
  const allowedShopIds = await lookup(user.organizationId);

  return {
    organizationId: user.organizationId,
    ownerUserId: user.id,
    timezone: options?.timezone || "Asia/Kolkata",
    allowedShopIds,
  };
}

/**
 * Server-side entry guard for Eva API routes & actions.
 * Strictly derives organizationId and ownerUserId from the verified server session.
 */
export async function resolveOwnerEvaContext(
  _request?: Request
): Promise<TrustedContext> {
  void _request;
  const user = await getCurrentUser();
  return resolveOwnerEvaContextFromUser(user);
}

/**
 * Anti-IDOR gate: verifies every requested shopId belongs to the authenticated organization.
 * Throws TenantAccessError if any requested shopId is invalid or belongs to another org.
 */
export async function assertShopsBelongToOrg(
  organizationId: string,
  shopIds: string[] | undefined | null,
  options?: {
    lookupOrgShopIds?: ShopIdsLookup;
    preloadedAllowedShopIds?: string[];
  }
): Promise<string[]> {
  if (!shopIds || shopIds.length === 0) {
    return [];
  }

  const cleanIds = Array.from(
    new Set(shopIds.map((id) => (typeof id === "string" ? id.trim() : "")).filter(Boolean))
  );

  for (const id of cleanIds) {
    if (!UUID_REGEX.test(id)) {
      throw new TenantAccessError(`Forbidden: Invalid shop identifier (${id}).`);
    }
  }

  const allowedIds =
    options?.preloadedAllowedShopIds ??
    (await (options?.lookupOrgShopIds ?? defaultShopIdsLookup)(organizationId));
  const allowedSet = new Set(allowedIds);

  for (const id of cleanIds) {
    if (!allowedSet.has(id)) {
      throw new TenantAccessError(
        "Forbidden: One or more requested shop IDs do not belong to your organization."
      );
    }
  }

  return cleanIds;
}

/**
 * Resolves effective shopIds to filter by: either validated requested shopIds,
 * or all allowedShopIds for the organization when none are specified.
 */
export async function resolveScopedShopIds(
  trustedContext: TrustedContext,
  requestedShopIds?: string[] | null,
  options?: { lookupOrgShopIds?: ShopIdsLookup }
): Promise<string[]> {
  if (!requestedShopIds || requestedShopIds.length === 0) {
    return trustedContext.allowedShopIds;
  }
  return assertShopsBelongToOrg(trustedContext.organizationId, requestedShopIds, {
    preloadedAllowedShopIds: trustedContext.allowedShopIds,
    lookupOrgShopIds: options?.lookupOrgShopIds,
  });
}
