import { z } from "zod";
import { db } from "@/lib/drizzle";
import { profiles, shops } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { assertShopsBelongToOrg } from "@/eva/security/contextGuard";
import { strictNoTenantFields } from "@/eva/tools/types";
import {
  buildConcurrencySnapshot,
  type EvaWriteToolDefinition,
} from "@/eva/tools/writes/types";

// ─── 1. Tier 2: update_shop_profile ────────────────────────────────────────────

const updateShopProfileSchema = strictNoTenantFields({
  shopId: z.string().uuid(),
  name: z.string().trim().min(2).max(255).optional(),
  phone: z.string().trim().max(20).optional(),
  address: z.string().trim().max(500).optional(),
  nickname: z.string().trim().max(100).optional(),
});

export const updateShopProfileTool: EvaWriteToolDefinition<
  typeof updateShopProfileSchema
> = {
  name: "update_shop_profile",
  domain: "shops",
  description:
    "Tier 2 confirmation-required update of a branch shop's display name, phone, address, or internal nickname.",
  riskTier: "tier_2_high",
  operationType: "update",
  targetEntityType: "shop",
  inputSchema: updateShopProfileSchema,
  editableFields: ["name", "phone", "address", "nickname"],
  async dryRunValidateAndPreview(input, ctx) {
    try {
      await assertShopsBelongToOrg(ctx.organizationId, [input.shopId], {
        preloadedAllowedShopIds: ctx.allowedShopIds,
      });
    } catch {
      return {
        ok: false,
        errorCode: "TENANT_ACCESS_DENIED",
        message: "Requested branch does not belong to your organization.",
      };
    }

    const [shop] = await db
      .select()
      .from(shops)
      .where(and(eq(shops.id, input.shopId), eq(shops.organizationId, ctx.organizationId)))
      .limit(1);

    if (!shop) {
      return {
        ok: false,
        errorCode: "SHOP_NOT_FOUND",
        message: "Branch not found in your organization.",
      };
    }

    const currentNickname =
      shop.settings && typeof shop.settings === "object" && "nickname" in shop.settings
        ? String((shop.settings as { nickname?: string }).nickname || "").trim() || null
        : null;

    const diffPreview = [];
    if (input.name !== undefined) {
      diffPreview.push({ field: "name", label: "Legal Branch Name", before: shop.name, after: input.name, editable: true });
    }
    if (input.phone !== undefined) {
      diffPreview.push({ field: "phone", label: "Phone", before: shop.phone ?? null, after: input.phone, editable: true });
    }
    if (input.address !== undefined) {
      diffPreview.push({ field: "address", label: "Address", before: shop.address ?? null, after: input.address, editable: true });
    }
    if (input.nickname !== undefined) {
      diffPreview.push({ field: "nickname", label: "Internal Nickname", before: currentNickname, after: input.nickname, editable: true });
    }

    return {
      ok: true,
      preview: {
        targetEntityType: "shop",
        targetEntityId: shop.id,
        targetShopIds: [shop.id],
        diffPreview,
        concurrencySnapshot: buildConcurrencySnapshot({
          updatedAt: shop.updatedAt,
          fields: {
            name: shop.name,
            phone: shop.phone,
            address: shop.address,
            nickname: currentNickname,
          },
        }),
        beforeSnapshot: {
          name: shop.name,
          phone: shop.phone,
          address: shop.address,
          nickname: currentNickname,
        },
      },
    };
  },
};

// ─── 2. Tier 2: toggle_staff_status ────────────────────────────────────────────

const toggleStaffStatusSchema = strictNoTenantFields({
  profileId: z.string().uuid(),
  isActive: z.boolean(),
});

export const toggleStaffStatusTool: EvaWriteToolDefinition<
  typeof toggleStaffStatusSchema
> = {
  name: "toggle_staff_status",
  domain: "shops",
  description:
    "Tier 2 confirmation-required activation or deactivation of a branch staff/manager account.",
  riskTier: "tier_2_high",
  operationType: "update",
  targetEntityType: "staff_profile",
  inputSchema: toggleStaffStatusSchema,
  editableFields: ["isActive"],
  async dryRunValidateAndPreview(input, ctx) {
    if (input.profileId === ctx.ownerUserId) {
      return {
        ok: false,
        errorCode: "CANNOT_DEACTIVATE_SELF",
        message: "You cannot deactivate your own Owner account.",
      };
    }

    const [staff] = await db
      .select()
      .from(profiles)
      .where(
        and(
          eq(profiles.id, input.profileId),
          eq(profiles.organizationId, ctx.organizationId)
        )
      )
      .limit(1);

    if (!staff) {
      return {
        ok: false,
        errorCode: "STAFF_NOT_FOUND",
        message: "Staff member not found in your organization.",
      };
    }

    if (staff.role === "OWNER" || staff.role === "SUPER_ADMIN") {
      return {
        ok: false,
        errorCode: "ROLE_PROTECTED",
        message: "Owner and Super Admin accounts cannot be toggled via Eva.",
      };
    }

    return {
      ok: true,
      preview: {
        targetEntityType: "staff_profile",
        targetEntityId: staff.id,
        targetShopIds: staff.shopId ? [staff.shopId] : [],
        diffPreview: [
          {
            field: "fullName",
            label: "Staff Member",
            before: staff.fullName,
            after: staff.fullName,
            editable: false,
          },
          {
            field: "isActive",
            label: "Account Active",
            before: staff.isActive,
            after: input.isActive,
            editable: true,
          },
        ],
        concurrencySnapshot: buildConcurrencySnapshot({
          updatedAt: staff.updatedAt,
          fields: { isActive: staff.isActive },
        }),
        beforeSnapshot: { isActive: staff.isActive },
      },
    };
  },
};
