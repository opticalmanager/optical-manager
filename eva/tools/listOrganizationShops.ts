import { z } from "zod";
import { db } from "@/lib/drizzle";
import { shops } from "@/db/schema";
import { eq, and, asc } from "drizzle-orm";
import {
  capDetailRows,
  strictNoTenantFields,
  type EvaToolDefinition,
} from "@/eva/tools/types";

const listOrganizationShopsInputSchema = strictNoTenantFields({
  includeInactive: z.boolean().optional(),
});

export const listOrganizationShopsTool: EvaToolDefinition<
  typeof listOrganizationShopsInputSchema
> = {
  name: "list_organization_shops",
  domain: "overview",
  description:
    "Lists all branch outlets / stores (ID, name, nickname, location, active status) in the owner's organization.",
  inputSchema: listOrganizationShopsInputSchema,
  async execute(input, trustedContext) {
    const conditions = [eq(shops.organizationId, trustedContext.organizationId)];
    if (!input.includeInactive) {
      conditions.push(eq(shops.isActive, true));
    }

    const rows = await db
      .select({
        id: shops.id,
        name: shops.name,
        address: shops.address,
        phone: shops.phone,
        isActive: shops.isActive,
        gstin: shops.gstin,
        settings: shops.settings,
      })
      .from(shops)
      .where(and(...conditions))
      .orderBy(asc(shops.name));

    const mapped = rows.map((s) => {
      const nickname =
        s.settings && typeof s.settings === "object" && "nickname" in s.settings
          ? String((s.settings as { nickname?: string }).nickname || "").trim() || null
          : null;

      return {
        shopId: s.id,
        name: s.name,
        nickname,
        location: s.address || "Not specified",
        phone: s.phone || null,
        gstin: s.gstin || null,
        status: s.isActive ? "Active" : "Inactive",
      };
    });

    const activeCount = mapped.filter((m) => m.status === "Active").length;
    const capped = capDetailRows(mapped);

    return {
      summaryText: `Found ${mapped.length} store(s) in your organization (${activeCount} active).`,
      metrics: [
        { label: "Total Branches", value: mapped.length },
        { label: "Active Branches", value: activeCount },
      ],
      table: {
        columns: ["shopId", "name", "nickname", "location", "status"],
        rows: capped.rows,
      },
      summaryTotals: {
        totalBranches: mapped.length,
        activeBranches: activeCount,
      },
      totalCount: capped.totalCount,
      truncated: capped.truncated,
    };
  },
};
