import { z } from "zod";
import { assertShopsBelongToOrg } from "@/eva/security/contextGuard";
import { strictNoTenantFields, type EvaToolDefinition } from "@/eva/tools/types";
import {
  resolveCustomers,
  resolveInventoryItems,
  resolveOrders,
  resolveOrganizationShops,
  resolveStaffProfiles,
  resolveVendors,
} from "@/eva/tools/resolvers/entityResolvers";

const resolveEntitySchema = strictNoTenantFields({
  entityType: z.enum(["shop", "inventory", "customer", "order", "staff", "vendor"]),
  query: z.string().trim().min(1).max(100),
  shopId: z.string().uuid().optional(),
});

export const resolveCrmEntityTool: EvaToolDefinition<typeof resolveEntitySchema> = {
  name: "resolve_crm_entity",
  domain: "overview",
  description:
    "Resolves a branch, inventory SKU/item, customer, order/invoice, staff member, or vendor by name/code/phone into exact UUIDs and candidate lists before running any write tool.",
  inputSchema: resolveEntitySchema,
  async execute(input, ctx) {
    if (input.shopId) {
      await assertShopsBelongToOrg(ctx.organizationId, [input.shopId], {
        preloadedAllowedShopIds: ctx.allowedShopIds,
      });
    }

    let result;
    switch (input.entityType) {
      case "shop":
        result = await resolveOrganizationShops(ctx.organizationId, input.query);
        break;
      case "inventory":
        result = await resolveInventoryItems(ctx.organizationId, input.query, input.shopId);
        break;
      case "customer":
        result = await resolveCustomers(ctx.organizationId, input.query, input.shopId);
        break;
      case "order":
        result = await resolveOrders(ctx.organizationId, input.query, input.shopId);
        break;
      case "staff":
        result = await resolveStaffProfiles(ctx.organizationId, input.query);
        break;
      case "vendor":
        result = await resolveVendors(ctx.organizationId, input.query);
        break;
    }

    const rows = result.candidates.map((c) => ({
      id: c.id,
      label: c.label,
      details: c.sublabel || "-",
    }));

    return {
      summaryText:
        result.status === "exact"
          ? `Exact match found: ${rows[0].label} (id: ${rows[0].id}).`
          : result.disambiguationPrompt || `No matching ${input.entityType} found.`,
      table: rows.length > 0 ? { columns: ["id", "label", "details"], rows } : undefined,
      summaryTotals: {
        status: result.status,
        matchCount: rows.length,
      },
      totalCount: rows.length,
      truncated: false,
    };
  },
};
