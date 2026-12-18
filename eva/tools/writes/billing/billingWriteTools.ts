import { z } from "zod";
import { db } from "@/lib/drizzle";
import { invoices } from "@/db/schema";
import { eq, and, isNull } from "drizzle-orm";
import { strictNoTenantFields } from "@/eva/tools/types";
import {
  buildConcurrencySnapshot,
  type EvaWriteToolDefinition,
} from "@/eva/tools/writes/types";

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

// ─── 1. Tier 1: update_invoice_or_order_notes ────────────────────────────────

const updateInvoiceNotesSchema = strictNoTenantFields({
  invoiceId: z.string().uuid(),
  notes: z.string().trim().max(1000).optional(),
  specialInstructions: z.string().trim().max(1000).optional(),
});

export const updateInvoiceOrOrderNotesTool: EvaWriteToolDefinition<
  typeof updateInvoiceNotesSchema
> = {
  name: "update_invoice_or_order_notes",
  domain: "billing",
  description:
    "Tier 1 low-risk update of internal notes or special fitting instructions on an existing invoice/order.",
  riskTier: "tier_1_low",
  operationType: "update",
  targetEntityType: "invoice",
  inputSchema: updateInvoiceNotesSchema,
  editableFields: ["notes", "specialInstructions"],
  async dryRunValidateAndPreview(input, ctx) {
    if (input.notes === undefined && input.specialInstructions === undefined) {
      return {
        ok: false,
        errorCode: "NO_FIELDS_PROVIDED",
        message: "Provide notes or specialInstructions to update.",
      };
    }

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
        errorCode: "INVOICE_NOT_FOUND",
        message: "Invoice not found in your organization.",
      };
    }

    const diffPreview = [];
    if (input.notes !== undefined) {
      diffPreview.push({
        field: "notes",
        label: "Invoice Notes",
        before: inv.notes ?? null,
        after: input.notes,
        editable: true,
      });
    }
    if (input.specialInstructions !== undefined) {
      diffPreview.push({
        field: "specialInstructions",
        label: "Special Instructions",
        before: inv.specialInstructions ?? null,
        after: input.specialInstructions,
        editable: true,
      });
    }

    return {
      ok: true,
      preview: {
        targetEntityType: "invoice",
        targetEntityId: inv.id,
        targetShopIds: [inv.shopId],
        diffPreview,
        concurrencySnapshot: buildConcurrencySnapshot({
          updatedAt: inv.updatedAt,
          fields: {
            notes: inv.notes,
            specialInstructions: inv.specialInstructions,
          },
        }),
        beforeSnapshot: {
          notes: inv.notes,
          specialInstructions: inv.specialInstructions,
        },
      },
    };
  },
};

// ─── 2. Tier 2: record_invoice_payment ─────────────────────────────────────────

const recordInvoicePaymentSchema = strictNoTenantFields({
  invoiceId: z.string().uuid(),
  amountPaid: z.number().positive().max(10_000_000),
  paymentMethod: z.enum(["CASH", "CARD", "UPI", "BANK_TRANSFER"]),
  paymentDate: z.string().regex(DATE_REGEX, "Expected YYYY-MM-DD").optional(),
  transactionId: z.string().trim().max(100).optional(),
});

export function validateInvoicePaymentRule(params: {
  status: string;
  currentBalanceDue: number;
  amountPaid: number;
}): { ok: true; nextBalanceDue: number; nextStatus: "PAID" | "PENDING" } | { ok: false; errorCode: string; message: string } {
  if (params.status === "CANCELLED") {
    return {
      ok: false,
      errorCode: "INVOICE_CANCELLED",
      message: "Cannot record payment on a cancelled invoice.",
    };
  }
  if (params.currentBalanceDue <= 0) {
    return {
      ok: false,
      errorCode: "ALREADY_PAID",
      message: "This invoice already has zero pending balance.",
    };
  }
  if (params.amountPaid <= 0) {
    return {
      ok: false,
      errorCode: "INVALID_PAYMENT_AMOUNT",
      message: "Payment amount must be greater than zero.",
    };
  }
  if (params.amountPaid > params.currentBalanceDue + 0.01) {
    return {
      ok: false,
      errorCode: "PAYMENT_EXCEEDS_BALANCE",
      message: `Payment amount (₹${params.amountPaid.toFixed(2)}) exceeds pending balance due (₹${params.currentBalanceDue.toFixed(2)}).`,
    };
  }

  const nextBalanceDue = Math.max(
    0,
    Number((params.currentBalanceDue - params.amountPaid).toFixed(2))
  );
  return {
    ok: true,
    nextBalanceDue,
    nextStatus: nextBalanceDue <= 0 ? "PAID" : "PENDING",
  };
}

export const recordInvoicePaymentTool: EvaWriteToolDefinition<
  typeof recordInvoicePaymentSchema
> = {
  name: "record_invoice_payment",
  domain: "billing",
  description:
    "Tier 2 confirmation-required payment collection against an open invoice, generating a receipt and updating balance due.",
  riskTier: "tier_2_high",
  operationType: "update",
  targetEntityType: "invoice",
  inputSchema: recordInvoicePaymentSchema,
  editableFields: ["amountPaid", "paymentMethod", "paymentDate", "transactionId"],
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
        errorCode: "INVOICE_NOT_FOUND",
        message: "Invoice not found in your organization.",
      };
    }

    const currentBalance = Number(inv.balanceDue || 0);
    const rule = validateInvoicePaymentRule({
      status: inv.status,
      currentBalanceDue: currentBalance,
      amountPaid: input.amountPaid,
    });
    if (!rule.ok) return rule;

    return {
      ok: true,
      preview: {
        targetEntityType: "invoice",
        targetEntityId: inv.id,
        targetShopIds: [inv.shopId],
        diffPreview: [
          {
            field: "amountPaid",
            label: "Payment Amount (₹)",
            before: Number(inv.amountPaid || 0),
            after: Number((Number(inv.amountPaid || 0) + input.amountPaid).toFixed(2)),
            editable: true,
          },
          {
            field: "balanceDue",
            label: "Remaining Balance (₹)",
            before: currentBalance,
            after: rule.nextBalanceDue,
            editable: false,
          },
          {
            field: "paymentMethod",
            label: "Payment Mode",
            before: inv.paymentMethod ?? null,
            after: input.paymentMethod,
            editable: true,
          },
          {
            field: "status",
            label: "Invoice Status",
            before: inv.status,
            after: rule.nextStatus,
            editable: false,
          },
        ],
        concurrencySnapshot: buildConcurrencySnapshot({
          updatedAt: inv.updatedAt,
          fields: {
            amountPaid: inv.amountPaid,
            balanceDue: inv.balanceDue,
            status: inv.status,
          },
        }),
        beforeSnapshot: {
          amountPaid: inv.amountPaid,
          balanceDue: inv.balanceDue,
          status: inv.status,
          paymentMethod: inv.paymentMethod,
        },
      },
    };
  },
};
