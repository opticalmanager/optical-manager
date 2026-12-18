import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { purchaseOrders, shops } from "@/db/schema";
import { assertShopsBelongToOrg } from "@/eva/security/contextGuard";
import {
  PurchaseBillAdapterError,
  prepareShopPurchasePayload,
  scanPurchaseBillAttachments,
} from "@/eva/adapters/purchaseBillAdapter";
import type { TrustedContext } from "@/eva/security/contextGuard";
import {
  buildConcurrencySnapshot,
  type EvaWriteToolDefinition,
} from "@/eva/tools/writes/types";
import type { ExtractedBillData, ExtractedBillItem } from "@/types/bill-scan";

const purchaseDraftItemSchema = z
  .object({
    productName: z.string().trim().min(1).max(200),
    productCode: z.string().trim().max(60).optional(),
    category: z
      .enum([
        "FRAME",
        "LENS",
        "CONTACT_LENS",
        "ACCESSORY",
        "SOLUTION",
        "SUNGLASSES",
      ])
      .default("FRAME"),
    hsnCode: z.string().trim().max(20).optional(),
    brand: z.string().trim().max(80).optional(),
    model: z.string().trim().max(80).optional(),
    details: z.string().trim().max(300).optional(),
    quantity: z.number().int().min(1).max(500),
    unitPrice: z.number().min(0).max(1_000_000),
    gstPercent: z.number().min(0).max(28).default(0),
    retailPrice: z.number().min(0).max(1_000_000).default(0),
    discountPercent: z.number().min(0).max(100).default(0),
  })
  .strict();

export const draftCreatePurchaseOrderSchema = z
  .object({
    targetShopId: z
      .string()
      .uuid()
      .describe("Target branch/shop UUID where stock will be inwarded."),
    attachmentIds: z
      .array(z.string().uuid())
      .max(5)
      .optional()
      .describe("Optional attachment UUIDs associated with this purchase bill."),
    vendorId: z
      .string()
      .uuid()
      .optional()
      .describe("Existing vendor UUID if matched."),
    newVendorName: z
      .string()
      .trim()
      .min(1)
      .max(160)
      .optional()
      .describe("Vendor name if creating or recording an unmatched vendor."),
    vendorGstin: z.string().trim().max(30).optional(),
    invoiceNumber: z.string().trim().min(1).max(80).optional(),
    invoiceDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Must be YYYY-MM-DD format")
      .optional(),
    taxType: z.enum(["SGST_CGST", "IGST"]).default("SGST_CGST"),
    taxRule: z.enum(["EXCLUDE", "INCLUDE"]).default("EXCLUDE"),
    paidAmount: z.number().min(0).max(50_000_000).optional(),
    paymentMode: z
      .enum(["CASH", "UPI", "CARD", "BANK_TRANSFER", "CHEQUE"])
      .optional(),
    notes: z.string().trim().max(500).optional(),
    items: z.array(purchaseDraftItemSchema).min(1).max(100).optional(),
  })
  .strict();

export type DraftCreatePurchaseOrderInput = z.infer<
  typeof draftCreatePurchaseOrderSchema
>;

export function buildExtractedBillFromDraftInput(
  input: DraftCreatePurchaseOrderInput
): ExtractedBillData {
  const items: ExtractedBillItem[] = (input.items || []).map((it, idx) => {
    const qty = Math.max(1, Math.round(it.quantity));
    const unitPrice = Math.max(0, Number(it.unitPrice) || 0);
    const discPct = Math.max(0, Math.min(100, Number(it.discountPercent) || 0));
    const discountedUnit = unitPrice * (1 - discPct / 100);
    const gstPct = Math.max(0, Number(it.gstPercent) || 0);

    let baseUnit = discountedUnit;
    let totalGstLine = 0;
    if (input.taxRule === "INCLUDE" && gstPct > 0) {
      baseUnit = discountedUnit / (1 + gstPct / 100);
      totalGstLine = (discountedUnit - baseUnit) * qty;
    } else {
      totalGstLine = baseUnit * qty * (gstPct / 100);
    }

    const cgstAmount =
      input.taxType === "SGST_CGST" ? Number((totalGstLine / 2).toFixed(2)) : 0;
    const sgstAmount =
      input.taxType === "SGST_CGST" ? Number((totalGstLine / 2).toFixed(2)) : 0;
    const igstAmount =
      input.taxType === "IGST" ? Number(totalGstLine.toFixed(2)) : 0;
    const totalPurchasePrice = Number(
      (baseUnit * qty + cgstAmount + sgstAmount + igstAmount).toFixed(2)
    );

    return {
      id: `draft-item-${idx + 1}`,
      productName: it.productName,
      productCode: it.productCode,
      category: it.category,
      hsnCode: it.hsnCode,
      brand: it.brand,
      model: it.model,
      quantity: qty,
      unitPrice,
      basePrice: Number(baseUnit.toFixed(2)),
      gstPercent: gstPct,
      cgstPercent: input.taxType === "SGST_CGST" ? gstPct / 2 : 0,
      cgstAmount,
      sgstPercent: input.taxType === "SGST_CGST" ? gstPct / 2 : 0,
      sgstAmount,
      igstPercent: input.taxType === "IGST" ? gstPct : 0,
      igstAmount,
      purchasePrice: Number((totalPurchasePrice / qty).toFixed(2)),
      totalPurchasePrice,
      retailPrice: Math.max(0, Number(it.retailPrice) || 0),
      discountPercent: discPct,
    };
  });

  return {
    vendorName: input.newVendorName,
    vendorGstin: input.vendorGstin,
    matchedVendorId: input.vendorId ?? null,
    isNewVendor: !input.vendorId,
    invoiceNumber: input.invoiceNumber,
    invoiceDate: input.invoiceDate,
    taxType: input.taxType,
    taxRule: input.taxRule,
    items,
    rawItemCount: items.length,
    totalAmount: Number(
      items.reduce((s, it) => s + it.totalPurchasePrice, 0).toFixed(2)
    ),
    totalGst: Number(
      items
        .reduce((s, it) => s + it.cgstAmount + it.sgstAmount + it.igstAmount, 0)
        .toFixed(2)
    ),
  };
}

export async function resolveDraftPurchaseExtractedBill(
  input: DraftCreatePurchaseOrderInput,
  ctx: Pick<TrustedContext, "organizationId" | "ownerUserId">
): Promise<{
  extractedBill: ExtractedBillData;
  warnings: string[];
}> {
  if (input.items && input.items.length > 0) {
    return {
      extractedBill: buildExtractedBillFromDraftInput(input),
      warnings: [],
    };
  }

  if (!input.attachmentIds || input.attachmentIds.length === 0) {
    throw new PurchaseBillAdapterError(
      "ITEMS_OR_ATTACHMENT_REQUIRED",
      "Provide either line items or attachmentIds from a scanned purchase bill."
    );
  }

  const scanRes = await scanPurchaseBillAttachments({
    attachmentIds: input.attachmentIds,
    organizationId: ctx.organizationId,
    ownerUserId: ctx.ownerUserId,
  });

  return {
    extractedBill: scanRes.extractedBill,
    warnings: scanRes.warnings,
  };
}

export const draftCreatePurchaseOrderTool: EvaWriteToolDefinition<
  typeof draftCreatePurchaseOrderSchema
> = {
  name: "draft_create_purchase_order",
  domain: "inventory",
  description:
    "Creates a confirmation-gated Purchase Order & inventory inward draft for a specific branch using that shop's Barcode Series. When drafting from a scanned bill, pass attachmentIds (to load all cached line items accurately without truncation) plus targetShopId. Tier 2 High-Risk: never saves until the Owner clicks Approve on the confirmation card.",
  riskTier: "tier_2_high",
  operationType: "create",
  targetEntityType: "purchase_order",
  inputSchema: draftCreatePurchaseOrderSchema,
  editableFields: [
    "targetShopId",
    "invoiceNumber",
    "invoiceDate",
    "paidAmount",
    "paymentMode",
    "notes",
  ],
  async dryRunValidateAndPreview(input, ctx) {
    await assertShopsBelongToOrg(ctx.organizationId, [input.targetShopId]);

    let resolvedBill;
    try {
      resolvedBill = await resolveDraftPurchaseExtractedBill(input, ctx);
    } catch (err: unknown) {
      if (err instanceof PurchaseBillAdapterError) {
        return { ok: false, errorCode: err.code, message: err.message };
      }
      throw err;
    }

    const effectiveVendorName =
      input.newVendorName?.trim() || resolvedBill.extractedBill.vendorName?.trim();
    const effectiveVendorId =
      input.vendorId ?? resolvedBill.extractedBill.matchedVendorId ?? undefined;

    if (!effectiveVendorId && !effectiveVendorName) {
      return {
        ok: false,
        errorCode: "VENDOR_REQUIRED",
        message:
          "Either vendorId or newVendorName is required to draft a purchase order.",
      };
    }

    const effectiveInvoiceNumber =
      input.invoiceNumber?.trim() ||
      resolvedBill.extractedBill.invoiceNumber?.trim() ||
      `PO-${Date.now().toString().slice(-6)}`;
    const effectiveInvoiceDate =
      input.invoiceDate?.trim() ||
      resolvedBill.extractedBill.invoiceDate?.trim() ||
      new Date().toISOString().slice(0, 10);

    const [shopRow] = await db
      .select({ id: shops.id, name: shops.name })
      .from(shops)
      .where(
        and(
          eq(shops.id, input.targetShopId),
          eq(shops.organizationId, ctx.organizationId)
        )
      )
      .limit(1);

    const [existingPo] = await db
      .select({ id: purchaseOrders.id })
      .from(purchaseOrders)
      .where(
        and(
          eq(purchaseOrders.organizationId, ctx.organizationId),
          eq(purchaseOrders.shopId, input.targetShopId),
          eq(purchaseOrders.purchaseNumber, effectiveInvoiceNumber)
        )
      )
      .limit(1);

    let prepared;
    try {
      prepared = await prepareShopPurchasePayload({
        extractedBill: resolvedBill.extractedBill,
        organizationId: ctx.organizationId,
        targetShopId: input.targetShopId,
        overrides: {
          vendorId: effectiveVendorId ?? null,
          newVendorName: effectiveVendorName,
          vendorGstin: input.vendorGstin ?? resolvedBill.extractedBill.vendorGstin,
          invoiceNumber: effectiveInvoiceNumber,
          invoiceDate: effectiveInvoiceDate,
          taxType: input.taxType ?? resolvedBill.extractedBill.taxType,
          taxRule: input.taxRule ?? resolvedBill.extractedBill.taxRule,
        },
      });
    } catch (err: unknown) {
      if (err instanceof PurchaseBillAdapterError) {
        return { ok: false, errorCode: err.code, message: err.message };
      }
      throw err;
    }

    const warnings = Array.from(
      new Set([...resolvedBill.warnings, ...prepared.warnings])
    );
    if (existingPo) {
      warnings.push(
        `Invoice number "${effectiveInvoiceNumber}" already exists in ${shopRow?.name || "this shop"}. Edit the invoice number if this is not intentional.`
      );
    }

    const totalQty = prepared.items.reduce((s, it) => s + it.quantity, 0);
    const itemsSummary = prepared.items
      .slice(0, 10)
      .map((it) => {
        const rangeLabel =
          it.barcodeRangeCodes.length > 1
            ? `${it.barcodeRangeCodes[0]}..${it.barcodeRangeCodes[it.barcodeRangeCodes.length - 1]}`
            : it.productCode;
        return `${it.productName} (${it.category}, HSN ${it.hsnCode || "N/A"}, Code ${rangeLabel}, Qty ${it.quantity} × ₹${it.unitPrice}, GST ${it.gstPercent}% = ₹${it.totalPurchasePrice})`;
      })
      .join(" | ");

    return {
      ok: true,
      preview: {
        targetEntityType: "purchase_order",
        targetEntityId: null,
        targetShopIds: [input.targetShopId],
        diffPreview: [
          {
            field: "targetShopId",
            label: "Target Branch",
            before: null,
            after: shopRow?.name || input.targetShopId,
          },
          {
            field: "vendor",
            label: "Vendor",
            before: null,
            after: `${prepared.vendorName}${prepared.isNewVendor ? " (New Vendor)" : ""}`,
          },
          {
            field: "invoiceNumber",
            label: "Invoice Number",
            before: null,
            after: prepared.invoiceNumber,
          },
          {
            field: "invoiceDate",
            label: "Invoice Date",
            before: null,
            after: prepared.invoiceDate,
          },
          {
            field: "taxType",
            label: "Tax Regime",
            before: null,
            after: `${prepared.taxType} (${prepared.taxRule})`,
          },
          {
            field: "summary",
            label: "Totals",
            before: null,
            after: `${prepared.items.length} item(s), ${totalQty} unit(s), GST ₹${prepared.totalGst.toFixed(2)}, Grand Total ₹${prepared.totalAmount.toFixed(2)}`,
          },
          {
            field: "items",
            label: "Line Items & Assigned Barcodes",
            before: null,
            after:
              prepared.items.length > 10
                ? `${itemsSummary} | ... (+${prepared.items.length - 10} more)`
                : itemsSummary,
          },
          {
            field: "_purchase_totals_json",
            label: "Purchase Header JSON",
            before: null,
            after: JSON.stringify({
              targetShopName: shopRow?.name || input.targetShopId,
              vendorName: prepared.vendorName,
              vendorGstin: prepared.vendorGstin || null,
              isNewVendor: prepared.isNewVendor,
              invoiceNumber: prepared.invoiceNumber,
              invoiceDate: prepared.invoiceDate,
              taxType: prepared.taxType,
              taxRule: prepared.taxRule,
              totalGst: prepared.totalGst,
              totalAmount: prepared.totalAmount,
              totalQty,
            }),
          },
          {
            field: "_purchase_items_json",
            label: "Purchase Items JSON",
            before: null,
            after: JSON.stringify(
              prepared.items.map((it) => ({
                productName: it.productName,
                category: it.category,
                hsnCode: it.hsnCode || "-",
                barcodeRange:
                  it.barcodeRangeCodes.length > 1
                    ? `${it.barcodeRangeCodes[0]}..${it.barcodeRangeCodes[it.barcodeRangeCodes.length - 1]}`
                    : it.productCode,
                quantity: it.quantity,
                unitPrice: it.unitPrice,
                gstPercent: it.gstPercent,
                totalPurchasePrice: it.totalPurchasePrice,
              }))
            ),
          },
        ],
        warnings: warnings.length > 0 ? warnings : undefined,
        concurrencySnapshot: buildConcurrencySnapshot({
          fields: {
            targetShopId: input.targetShopId,
            invoiceNumber: prepared.invoiceNumber,
            totalAmount: prepared.totalAmount,
            itemCount: prepared.items.length,
          },
        }),
        beforeSnapshot: null,
      },
    };
  },
};
