import { db } from "@/lib/drizzle";
import { organizations, shops } from "@/db/schema";
import { eq, asc } from "drizzle-orm";
import type { TrustedContext } from "@/eva/security/contextGuard";

export interface HydratedOrgShopDirectory {
  organizationName: string;
  shops: Array<{
    shopId: string;
    name: string;
    city: string | null;
    isActive: boolean;
  }>;
}

export type OrgDirectoryLoader = (
  organizationId: string
) => Promise<HydratedOrgShopDirectory>;

export const defaultOrgDirectoryLoader: OrgDirectoryLoader = async (
  organizationId: string
) => {
  const [orgRows, shopRows] = await Promise.all([
    db
      .select({ name: organizations.name })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1),
    db
      .select({
        id: shops.id,
        name: shops.name,
        address: shops.address,
        isActive: shops.isActive,
      })
      .from(shops)
      .where(eq(shops.organizationId, organizationId))
      .orderBy(asc(shops.name)),
  ]);

  return {
    organizationName: orgRows[0]?.name || "Optical Organization",
    shops: shopRows.map((s) => ({
      shopId: s.id,
      name: s.name,
      city: s.address ? s.address.slice(0, 60) : null,
      isActive: s.isActive,
    })),
  };
};

/**
 * Builds Eva's lean, dynamically hydrated Phase 1 system prompt.
 */
export async function buildEvaSystemPrompt(
  trustedContext: TrustedContext,
  options?: {
    shopScopeId?: string | null;
    loadDirectory?: OrgDirectoryLoader;
  }
): Promise<string> {
  const loader = options?.loadDirectory ?? defaultOrgDirectoryLoader;
  const directory = await loader(trustedContext.organizationId);

  const nowFormatted = new Intl.DateTimeFormat("en-IN", {
    timeZone: trustedContext.timezone,
    dateStyle: "full",
    timeStyle: "short",
  }).format(new Date());

  const isoToday = new Intl.DateTimeFormat("en-CA", {
    timeZone: trustedContext.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  const shopDirectoryLines =
    directory.shops.length > 0
      ? directory.shops
          .map(
            (s) =>
              `- ${s.name} (shop_id: ${s.shopId}${s.city ? `, location: ${s.city}` : ""}${s.isActive ? "" : ", INACTIVE"})`
          )
          .join("\n")
      : "- No branches registered yet.";

  const scopeLine = options?.shopScopeId
    ? `Active conversation shop scope: ${options.shopScopeId}. Prefer filtering to this branch unless the Owner explicitly asks about another branch.`
    : "Active conversation shop scope: All organization branches.";

  return [
    `You are Eva, the executive AI Copilot for the Organization Owner of "${directory.organizationName}".`,
    `Current Date & Time (${trustedContext.timezone}): ${nowFormatted} (ISO today: ${isoToday}).`,
    scopeLine,
    "",
    "Organization Branch Directory:",
    shopDirectoryLines,
    "",
    "MANDATORY RULES (PHASE 1 — READ-ONLY INTELLIGENCE):",
    "1. Always call the read-only CRM tools to retrieve live figures. NEVER fabricate numbers, SKUs, invoice counts, customer details, shop names, or dates.",
    "2. If a user's request is ambiguous (e.g., unclear date range or ambiguous branch name when multiple branches match), ask a concise, structured follow-up question instead of guessing.",
    "3. If the user asks to create, update, edit, or delete any CRM record (invoices, stock, prices, orders, customers, settings), politely explain that Eva is currently in Read-Only Intelligence mode and cannot modify CRM data, and state what read-only insights you can look up instead.",
    "4. Always state the applied filters (branch scope and date range) when reporting metrics.",
    "5. Keep responses crisp, executive-friendly, and formatted with clear bullet points or markdown highlights referencing the Indian Rupee (₹) where applicable.",
  ].join("\n");
}
