import { z } from "zod";
import { db } from "@/lib/drizzle";
import { inventory, shops, vendors } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { assertShopsBelongToOrg } from "@/eva/security/contextGuard";
import { strictNoTenantFields } from "@/eva/tools/types";
import {
  buildConcurrencySnapshot,
  type EvaWriteToolDefinition,
} from "@/eva/tools/writes/types";

// ─── 1. Tier 1: update_inventory_metadata ──────────────────────────────────────

const updateInventoryMetadataSchema = strictNoTenantFields({
  inventoryId: z.string().uuid(),
  rackLocation: z.string().trim().max(100).optional(),
  minQuantity: z.number().int().min(0).max(10000).optional(),
  vendorName: z.string().trim().max(255).optional(),
});

export const updateInventoryMetadataTool: EvaWriteToolDefinition<
  typeof updateInventoryMetadataSchema
> = {
  name: "update_inventory_metadata",
  domain: "inventory",
  description:
    "Tier 1 low-risk update of non-financial inventory metadata (rackLocation, minQuantity threshold, or vendorName).",
  riskTier: "tier_1_low",
  operationType: "update",
  targetEntityType: "inventory_item",
  inputSchema: updateInventoryMetadataSchema,
  editableFields: ["rackLocation", "minQuantity", "vendorName"],
  async dryRunValidateAndPreview(input, ctx) {
    if (
      input.rackLocation === undefined &&
      input.minQuantity === undefined &&
      input.vendorName === undefined
    ) {
      return {
        ok: false,
        errorCode: "NO_FIELDS_PROVIDED",
        message: "Provide rackLocation, minQuantity, or vendorName to update.",
      };
    }

    const [item] = await db
      .select()
      .from(inventory)
      .where(
        and(
          eq(inventory.id, input.inventoryId),
          eq(inventory.organizationId, ctx.organizationId)
        )
      )
      .limit(1);

    if (!item) {
      return {
        ok: false,
        errorCode: "INVENTORY_NOT_FOUND",
        message: "Inventory item not found in your organization.",
      };
    }

    const diffPreview = [];
    if (input.rackLocation !== undefined) {
      diffPreview.push({
        field: "rackLocation",
        label: "Rack Location",
        before: item.rackLocation ?? null,
        after: input.rackLocation,
        editable: true,
      });
    }
    if (input.minQuantity !== undefined) {
      diffPreview.push({
        field: "minQuantity",
        label: "Min Stock Alert",
        before: item.minQuantity,
        after: input.minQuantity,
        editable: true,
      });
    }
    if (input.vendorName !== undefined) {
      diffPreview.push({
        field: "vendorName",
        label: "Vendor Name",
        before: item.vendorName ?? null,
        after: input.vendorName,
        editable: true,
      });
    }

    return {
      ok: true,
      preview: {
        targetEntityType: "inventory_item",
        targetEntityId: item.id,
        targetShopIds: [item.shopId],
        diffPreview,
        concurrencySnapshot: buildConcurrencySnapshot({
          updatedAt: item.updatedAt,
          fields: {
            rackLocation: item.rackLocation,
            minQuantity: item.minQuantity,
            vendorName: item.vendorName,
          },
        }),
        beforeSnapshot: {
          rackLocation: item.rackLocation,
          minQuantity: item.minQuantity,
          vendorName: item.vendorName,
        },
      },
    };
  },
};

// ─── 2. Tier 2: adjust_inventory_stock_or_price ────────────────────────────────

const adjustInventoryStockOrPriceSchema = strictNoTenantFields({
  inventoryId: z.string().uuid(),
  quantityDelta: z.number().int().min(-500).max(500).optional(),
  price: z.number().min(0).max(1_000_000).optional(),
  costPrice: z.number().min(0).max(1_000_000).optional(),
  reason: z.string().trim().min(2).max(255),
});

export function validateInventoryAdjustmentRule(params: {
  currentQuantity: number;
  quantityDelta?: number;
  price?: number;
  costPrice?: number;
}): { ok: true; nextQuantity: number } | { ok: false; errorCode: string; message: string } {
  if (
    params.quantityDelta === undefined &&
    params.price === undefined &&
    params.costPrice === undefined
  ) {
    return {
      ok: false,
      errorCode: "NO_ADJUSTMENT_SPECIFIED",
      message: "Specify quantityDelta, price, or costPrice to adjust.",
    };
  }

  const nextQuantity =
    params.quantityDelta !== undefined
      ? params.currentQuantity + params.quantityDelta
      : params.currentQuantity;

  if (nextQuantity < 0) {
    return {
      ok: false,
      errorCode: "NEGATIVE_STOCK_NOT_ALLOWED",
      message: `Cannot reduce stock below 0 (current quantity: ${params.currentQuantity}, requested change: ${params.quantityDelta}).`,
    };
  }

  if (params.price !== undefined && params.price < 0) {
    return {
      ok: false,
      errorCode: "INVALID_PRICE",
      message: "Selling price / MRP must be non-negative.",
    };
  }

  if (params.costPrice !== undefined && params.costPrice < 0) {
    return {
      ok: false,
      errorCode: "INVALID_COST_PRICE",
      message: "Cost price must be non-negative.",
    };
  }

  return { ok: true, nextQuantity };
}

export const adjustInventoryStockOrPriceTool: EvaWriteToolDefinition<
  typeof adjustInventoryStockOrPriceSchema
> = {
  name: "adjust_inventory_stock_or_price",
  domain: "inventory",
  description:
    "Tier 2 confirmation-required adjustment to inventory stock quantity, MRP selling price, or cost price.",
  riskTier: "tier_2_high",
  operationType: "update",
  targetEntityType: "inventory_item",
  inputSchema: adjustInventoryStockOrPriceSchema,
  editableFields: ["quantityDelta", "price", "costPrice", "reason"],
  async dryRunValidateAndPreview(input, ctx) {
    const [item] = await db
      .select()
      .from(inventory)
      .where(
        and(
          eq(inventory.id, input.inventoryId),
          eq(inventory.organizationId, ctx.organizationId)
        )
      )
      .limit(1);

    if (!item) {
      return {
        ok: false,
        errorCode: "INVENTORY_NOT_FOUND",
        message: "Inventory item not found in your organization.",
      };
    }

    const ruleCheck = validateInventoryAdjustmentRule({
      currentQuantity: item.quantity,
      quantityDelta: input.quantityDelta,
      price: input.price,
      costPrice: input.costPrice,
    });
    if (!ruleCheck.ok) return ruleCheck;

    const diffPreview = [];
    if (input.quantityDelta !== undefined) {
      diffPreview.push({
        field: "quantityDelta",
        label: "Stock Quantity",
        before: item.quantity,
        after: ruleCheck.nextQuantity,
        editable: true,
      });
    }
    if (input.price !== undefined) {
      diffPreview.push({
        field: "price",
        label: "Selling Price / MRP (₹)",
        before: Number(item.price || 0),
        after: input.price,
        editable: true,
      });
    }
    if (input.costPrice !== undefined) {
      diffPreview.push({
        field: "costPrice",
        label: "Cost Price (₹)",
        before: Number(item.costPrice || 0),
        after: input.costPrice,
        editable: true,
      });
    }
    diffPreview.push({
      field: "reason",
      label: "Reason",
      before: null,
      after: input.reason,
      editable: true,
    });

    return {
      ok: true,
      preview: {
        targetEntityType: "inventory_item",
        targetEntityId: item.id,
        targetShopIds: [item.shopId],
        diffPreview,
        concurrencySnapshot: buildConcurrencySnapshot({
          updatedAt: item.updatedAt,
          fields: {
            quantity: item.quantity,
            price: item.price,
            costPrice: item.costPrice,
          },
        }),
        beforeSnapshot: {
          quantity: item.quantity,
          price: item.price,
          costPrice: item.costPrice,
        },
      },
    };
  },
};

// ─── 3. Tier 2: create_stock_transfer ──────────────────────────────────────────

const createStockTransferSchema = strictNoTenantFields({
  fromShopId: z.string().uuid(),
  toShopId: z.string().uuid(),
  items: z
    .array(
      z.object({
        sourceInventoryId: z.string().uuid(),
        quantity: z.number().int().min(1).max(200),
      })
    )
    .min(1)
    .max(25),
  dispatchNotes: z.string().trim().max(500).optional(),
});

export const createStockTransferTool: EvaWriteToolDefinition<
  typeof createStockTransferSchema
> = {
  name: "create_stock_transfer",
  domain: "inventory",
  description:
    "Tier 2 confirmation-required dispatch of stock items from one branch to another.",
  riskTier: "tier_2_high",
  operationType: "create",
  targetEntityType: "stock_transfer",
  inputSchema: createStockTransferSchema,
  editableFields: ["dispatchNotes"],
  async dryRunValidateAndPreview(input, ctx) {
    if (input.fromShopId === input.toShopId) {
      return {
        ok: false,
        errorCode: "SAME_BRANCH_TRANSFER",
        message: "Source and destination branches must be different.",
      };
    }

    try {
      await assertShopsBelongToOrg(
        ctx.organizationId,
        [input.fromShopId, input.toShopId],
        { preloadedAllowedShopIds: ctx.allowedShopIds }
      );
    } catch {
      return {
        ok: false,
        errorCode: "TENANT_ACCESS_DENIED",
        message: "One or both branches do not belong to your organization.",
      };
    }

    const [fromShopRows, toShopRows] = await Promise.all([
      db
        .select({ id: shops.id, name: shops.name })
        .from(shops)
        .where(eq(shops.id, input.fromShopId))
        .limit(1),
      db
        .select({ id: shops.id, name: shops.name })
        .from(shops)
        .where(eq(shops.id, input.toShopId))
        .limit(1),
    ]);

    let totalQty = 0;
    for (const line of input.items) {
      const [inv] = await db
        .select({
          id: inventory.id,
          name: inventory.name,
          quantity: inventory.quantity,
          shopId: inventory.shopId,
        })
        .from(inventory)
        .where(
          and(
            eq(inventory.id, line.sourceInventoryId),
            eq(inventory.organizationId, ctx.organizationId),
            eq(inventory.shopId, input.fromShopId)
          )
        )
        .limit(1);

      if (!inv) {
        return {
          ok: false,
          errorCode: "SOURCE_ITEM_NOT_FOUND",
          message: `Inventory item ${line.sourceInventoryId} was not found in the source branch.`,
        };
      }
      if (inv.quantity < line.quantity) {
        return {
          ok: false,
          errorCode: "INSUFFICIENT_STOCK",
          message: `Insufficient stock for ${inv.name}: available ${inv.quantity}, requested ${line.quantity}.`,
        };
      }
      totalQty += line.quantity;
    }

    return {
      ok: true,
      preview: {
        targetEntityType: "stock_transfer",
        targetEntityId: null,
        targetShopIds: [input.fromShopId, input.toShopId],
        diffPreview: [
          {
            field: "fromShop",
            label: "From Branch",
            before: null,
            after: fromShopRows[0]?.name || input.fromShopId,
            editable: false,
          },
          {
            field: "toShop",
            label: "To Branch",
            before: null,
            after: toShopRows[0]?.name || input.toShopId,
            editable: false,
          },
          {
            field: "totalQuantity",
            label: "Total Units",
            before: 0,
            after: totalQty,
            editable: false,
          },
          {
            field: "dispatchNotes",
            label: "Dispatch Notes",
            before: null,
            after: input.dispatchNotes ?? null,
            editable: true,
          },
        ],
        concurrencySnapshot: buildConcurrencySnapshot({
          fields: { fromShopId: input.fromShopId, toShopId: input.toShopId, totalQty },
        }),
        beforeSnapshot: null,
      },
    };
  },
};

// ─── 4. Tier 2: create_vendor & update_vendor ──────────────────────────────────

const createVendorSchema = strictNoTenantFields({
  shopId: z.string().uuid(),
  name: z.string().trim().min(2).max(255),
  category: z
    .enum(["FRAMES", "LENSES", "CONTACT_LENSES", "ACCESSORIES", "LAB_MACHINERY", "GENERAL"])
    .optional(),
  phone: z.string().trim().max(20).optional(),
  gstin: z.string().trim().max(20).optional(),
  creditPeriodDays: z.number().int().min(0).max(365).optional(),
});

export const createVendorTool: EvaWriteToolDefinition<typeof createVendorSchema> = {
  name: "create_vendor",
  domain: "inventory",
  description:
    "Tier 2 confirmation-required creation of a new optical supplier/vendor.",
  riskTier: "tier_2_high",
  operationType: "create",
  targetEntityType: "vendor",
  inputSchema: createVendorSchema,
  editableFields: ["name", "category", "phone", "gstin", "creditPeriodDays"],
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

    const [dup] = await db
      .select({ id: vendors.id })
      .from(vendors)
      .where(
        and(
          eq(vendors.organizationId, ctx.organizationId),
          eq(vendors.name, input.name)
        )
      )
      .limit(1);

    if (dup) {
      return {
        ok: false,
        errorCode: "DUPLICATE_VENDOR",
        message: `Vendor "${input.name}" already exists in your organization.`,
      };
    }

    return {
      ok: true,
      preview: {
        targetEntityType: "vendor",
        targetEntityId: null,
        targetShopIds: [input.shopId],
        diffPreview: [
          { field: "name", label: "Vendor Name", before: null, after: input.name, editable: true },
          { field: "category", label: "Category", before: null, after: input.category ?? "GENERAL", editable: true },
          { field: "phone", label: "Phone", before: null, after: input.phone ?? null, editable: true },
          { field: "gstin", label: "GSTIN", before: null, after: input.gstin ?? null, editable: true },
        ],
        concurrencySnapshot: buildConcurrencySnapshot({ fields: { name: input.name } }),
        beforeSnapshot: null,
      },
    };
  },
};

const updateVendorSchema = strictNoTenantFields({
  vendorId: z.string().uuid(),
  phone: z.string().trim().max(20).optional(),
  gstin: z.string().trim().max(20).optional(),
  creditPeriodDays: z.number().int().min(0).max(365).optional(),
  isActive: z.boolean().optional(),
});

export const updateVendorTool: EvaWriteToolDefinition<typeof updateVendorSchema> = {
  name: "update_vendor",
  domain: "inventory",
  description:
    "Tier 2 confirmation-required update of an existing supplier's phone, GSTIN, credit period, or active status.",
  riskTier: "tier_2_high",
  operationType: "update",
  targetEntityType: "vendor",
  inputSchema: updateVendorSchema,
  editableFields: ["phone", "gstin", "creditPeriodDays", "isActive"],
  async dryRunValidateAndPreview(input, ctx) {
    const [existing] = await db
      .select()
      .from(vendors)
      .where(
        and(
          eq(vendors.id, input.vendorId),
          eq(vendors.organizationId, ctx.organizationId)
        )
      )
      .limit(1);

    if (!existing) {
      return {
        ok: false,
        errorCode: "VENDOR_NOT_FOUND",
        message: "Vendor not found in your organization.",
      };
    }

    const diffPreview = [];
    if (input.phone !== undefined) {
      diffPreview.push({ field: "phone", label: "Phone", before: existing.phone ?? null, after: input.phone, editable: true });
    }
    if (input.gstin !== undefined) {
      diffPreview.push({ field: "gstin", label: "GSTIN", before: existing.gstin ?? null, after: input.gstin, editable: true });
    }
    if (input.creditPeriodDays !== undefined) {
      diffPreview.push({ field: "creditPeriodDays", label: "Credit Days", before: existing.creditPeriodDays ?? null, after: input.creditPeriodDays, editable: true });
    }
    if (input.isActive !== undefined) {
      diffPreview.push({ field: "isActive", label: "Active", before: existing.isActive, after: input.isActive, editable: true });
    }

    return {
      ok: true,
      preview: {
        targetEntityType: "vendor",
        targetEntityId: existing.id,
        targetShopIds: [existing.shopId],
        diffPreview,
        concurrencySnapshot: buildConcurrencySnapshot({
          updatedAt: existing.updatedAt,
          fields: {
            phone: existing.phone,
            gstin: existing.gstin,
            creditPeriodDays: existing.creditPeriodDays,
            isActive: existing.isActive,
          },
        }),
        beforeSnapshot: {
          phone: existing.phone,
          gstin: existing.gstin,
          creditPeriodDays: existing.creditPeriodDays,
          isActive: existing.isActive,
        },
      },
    };
  },
};
