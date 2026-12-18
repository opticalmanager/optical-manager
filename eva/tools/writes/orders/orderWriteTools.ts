import { z } from "zod";
import { db } from "@/lib/drizzle";
import { invoices, lensFittings } from "@/db/schema";
import { eq, and, isNull } from "drizzle-orm";
import type { EvaDiffPreviewField } from "@/db/schema";
import { strictNoTenantFields } from "@/eva/tools/types";
import {
  buildConcurrencySnapshot,
  type EvaWriteToolDefinition,
} from "@/eva/tools/writes/types";

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

// ─── 1. Tier 2: update_order_fulfillment ───────────────────────────────────────

const updateOrderFulfillmentSchema = strictNoTenantFields({
  invoiceId: z.string().uuid(),
  fulfillmentStatus: z.enum(["PROCESSING", "READY", "DELIVERED", "ON_HOLD"]),
  estimatedDelivery: z.string().regex(DATE_REGEX, "Expected YYYY-MM-DD").optional(),
});

export const updateOrderFulfillmentTool: EvaWriteToolDefinition<
  typeof updateOrderFulfillmentSchema
> = {
  name: "update_order_fulfillment",
  domain: "orders",
  description:
    "Tier 2 confirmation-required update of an optical order's fulfillment status or estimated delivery date.",
  riskTier: "tier_2_high",
  operationType: "update",
  targetEntityType: "order",
  inputSchema: updateOrderFulfillmentSchema,
  editableFields: ["fulfillmentStatus", "estimatedDelivery"],
  async dryRunValidateAndPreview(input, ctx) {
    const [inv] = await db
      .select()
      .from(invoices)
      .where(
        and(
          eq(invoices.id, input.invoiceId),
          eq(invoices.organizationId, ctx.organizationId),
          isNull(invoices.deletedAt)
        )
      )
      .limit(1);

    if (!inv) {
      return {
        ok: false,
        errorCode: "ORDER_NOT_FOUND",
        message: "Order/invoice not found in your organization.",
      };
    }

    if (inv.status === "CANCELLED") {
      return {
        ok: false,
        errorCode: "INVOICE_CANCELLED",
        message: `Invoice ${inv.invoiceNumber} is cancelled and cannot change fulfillment status.`,
      };
    }

    const diffPreview: EvaDiffPreviewField[] = [
      {
        field: "fulfillmentStatus",
        label: "Fulfillment Status",
        before: inv.fulfillmentStatus,
        after: input.fulfillmentStatus,
        editable: true,
      },
    ];

    if (input.estimatedDelivery !== undefined) {
      diffPreview.push({
        field: "estimatedDelivery",
        label: "Estimated Delivery",
        before: inv.estimatedDelivery ?? null,
        after: input.estimatedDelivery,
        editable: true,
      });
    }

    return {
      ok: true,
      preview: {
        targetEntityType: "order",
        targetEntityId: inv.id,
        targetShopIds: [inv.shopId],
        diffPreview,
        concurrencySnapshot: buildConcurrencySnapshot({
          updatedAt: inv.updatedAt,
          fields: {
            fulfillmentStatus: inv.fulfillmentStatus,
            estimatedDelivery: inv.estimatedDelivery,
          },
        }),
        beforeSnapshot: {
          fulfillmentStatus: inv.fulfillmentStatus,
          estimatedDelivery: inv.estimatedDelivery,
          isRescheduled: inv.isRescheduled,
        },
      },
    };
  },
};

// ─── 2. Tier 2: update_lab_fitting_stage ───────────────────────────────────────

const updateLabFittingStageSchema = strictNoTenantFields({
  fittingId: z.string().uuid(),
  stage: z.enum(["ORDERED", "RECEIVED", "QC_DONE", "READY", "DELIVERED"]),
  stageDate: z.string().regex(DATE_REGEX, "Expected YYYY-MM-DD").optional(),
  remarks: z.string().trim().max(500).optional(),
});

export const updateLabFittingStageTool: EvaWriteToolDefinition<
  typeof updateLabFittingStageSchema
> = {
  name: "update_lab_fitting_stage",
  domain: "orders",
  description:
    "Tier 2 confirmation-required update of a lens fitting lab job card stage.",
  riskTier: "tier_2_high",
  operationType: "update",
  targetEntityType: "lens_fitting",
  inputSchema: updateLabFittingStageSchema,
  editableFields: ["stage", "stageDate", "remarks"],
  async dryRunValidateAndPreview(input, ctx) {
    const [fitting] = await db
      .select()
      .from(lensFittings)
      .where(
        and(
          eq(lensFittings.id, input.fittingId),
          eq(lensFittings.organizationId, ctx.organizationId)
        )
      )
      .limit(1);

    if (!fitting) {
      return {
        ok: false,
        errorCode: "LAB_FITTING_NOT_FOUND",
        message: "Lab fitting job card not found in your organization.",
      };
    }

    if (fitting.isCancelled) {
      return {
        ok: false,
        errorCode: "LAB_JOB_CANCELLED",
        message: `Job card ${fitting.jobCardNumber} is cancelled.`,
      };
    }

    const currentStage = fitting.isDelivered
      ? "DELIVERED"
      : fitting.isReady
        ? "READY"
        : fitting.isQcDone
          ? "QC_DONE"
          : fitting.isReceived
            ? "RECEIVED"
            : fitting.isOrdered
              ? "ORDERED"
              : "CREATED";

    const diffPreview: EvaDiffPreviewField[] = [
      {
        field: "stage",
        label: "Lab Stage",
        before: currentStage,
        after: input.stage,
        editable: true,
      },
    ];
    if (input.remarks !== undefined) {
      diffPreview.push({
        field: "remarks",
        label: "Remarks",
        before: fitting.remarks ?? null,
        after: input.remarks,
        editable: true,
      });
    }

    return {
      ok: true,
      preview: {
        targetEntityType: "lens_fitting",
        targetEntityId: fitting.id,
        targetShopIds: [fitting.shopId],
        diffPreview,
        concurrencySnapshot: buildConcurrencySnapshot({
          updatedAt: fitting.updatedAt,
          fields: {
            isOrdered: fitting.isOrdered,
            isReceived: fitting.isReceived,
            isQcDone: fitting.isQcDone,
            isReady: fitting.isReady,
            isDelivered: fitting.isDelivered,
            remarks: fitting.remarks,
          },
        }),
        beforeSnapshot: {
          isOrdered: fitting.isOrdered,
          isReceived: fitting.isReceived,
          isQcDone: fitting.isQcDone,
          isReady: fitting.isReady,
          isDelivered: fitting.isDelivered,
          remarks: fitting.remarks,
        },
      },
    };
  },
};
