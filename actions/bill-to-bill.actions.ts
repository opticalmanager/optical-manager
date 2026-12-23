"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { eq, and, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import {
  customers,
  invoices,
  invoiceItems,
  orders,
  receipts,
  inventory,
} from "@/db/schema";
import { getCurrentUser } from "@/services/auth.service";
import { resolveAuthorizedShop } from "@/lib/tenant-guard";
import { hasModulePermission } from "@/utils/permissions";
import {
  getAllowCustomProductOrder,
  isBillToBillEnabledForShop,
} from "@/services/customization.service";
import { generateRegistrationId } from "@/services/customer.service";
import {
  decrementInventoryStock,
  resolveNegativeStockPermission,
} from "@/services/inventory.service";
import { generateInvoiceNumber } from "@/services/invoice.service";
import {
  generateOrderNumber,
  generateReceiptNumber,
} from "@/services/receipt.service";
import {
  isExemptCustomLensCategory,
  validateOrderItemAgainstInventoryPolicy,
} from "@/lib/order-inventory-policy";
import {
  computeBillToBillLineTax,
  computeBillToBillTotals,
  normalizePartyKey,
} from "@/lib/bill-to-bill-helpers";
import { isValidGSTIN, normalizeGSTIN } from "@/utils/gstin";
import { safeParseDate, safeToISODate } from "@/lib/invoice-helpers";

const isUuid = (val?: string | null): boolean =>
  Boolean(
    val &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)
  );

const billToBillLineSchema = z.object({
  inventoryId: z.string().nullable().optional(),
  productCode: z.string().nullable().optional(),
  sku: z.string().nullable().optional(),
  category: z.string().min(1).default("FRAME"),
  description: z.string().trim().min(1, "Product description is required.").max(255),
  quantity: z.number().int().min(1, "Quantity must be at least 1."),
  unitPrice: z.number().positive("Cost price rate must be greater than ₹0."),
  discountAmount: z.number().min(0).default(0),
  discountPercent: z.number().min(0).max(100).default(0),
  gstPercent: z.number().min(0).max(100).default(0),
});

const createBillToBillSchema = z.object({
  buyer: z.object({
    name: z.string().trim().min(1, "Receiving branch / party name is required.").max(255),
    gstin: z.string().trim().max(20).optional().nullable(),
    phone: z.string().trim().max(20).optional().nullable(),
    address: z.string().trim().max(500).optional().nullable(),
    city: z.string().trim().max(100).optional().nullable(),
    state: z.string().trim().max(100).optional().nullable(),
    pincode: z.string().trim().max(20).optional().nullable(),
  }),
  invoiceDateTime: z.string().optional().nullable(),
  taxRule: z.enum(["INCLUDE", "EXCLUDE"]).default("INCLUDE"),
  isInterState: z.boolean().default(false),
  paymentMethod: z.enum(["BANK_TRANSFER", "CASH", "CARD", "UPI"]).default("BANK_TRANSFER"),
  paymentType: z.enum(["FULL", "PARTIAL", "PENDING"]).default("FULL"),
  amountPaid: z.number().min(0).default(0),
  soldBy: z.string().trim().max(255).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
  items: z.array(billToBillLineSchema).min(1, "Add at least one product line item."),
});

export type CreateBillToBillPayload = z.infer<typeof createBillToBillSchema>;

export interface CreateBillToBillResult {
  success: boolean;
  message: string;
  invoiceId?: string;
  invoiceNumber?: string;
}

export async function createBillToBillInvoiceAction(
  rawPayload: CreateBillToBillPayload
): Promise<CreateBillToBillResult> {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId) {
      return { success: false, message: "Unauthorized. Please log in again." };
    }
    if (!hasModulePermission(user, "sales")) {
      return { success: false, message: "Forbidden: you do not have sales/billing permission." };
    }

    let shopId = "";
    try {
      shopId = await resolveAuthorizedShop(user);
    } catch {
      shopId = "";
    }
    if (!shopId) {
      return { success: false, message: "No active store branch selected." };
    }

    const enabled = await isBillToBillEnabledForShop(user.organizationId, shopId);
    if (!enabled) {
      return {
        success: false,
        message: "Bill-to-Bill is not enabled for this branch. Ask your Owner to enable it in Settings → Customization → Invoices.",
      };
    }

    const parsed = createBillToBillSchema.safeParse(rawPayload);
    if (!parsed.success) {
      const firstErr = parsed.error.issues[0]?.message || "Invalid Bill-to-Bill invoice data.";
      return { success: false, message: firstErr };
    }

    const data = parsed.data;
    const rawGstin = (data.buyer.gstin || "").trim();
    const cleanGstin = rawGstin ? normalizeGSTIN(rawGstin) : "";
    if (cleanGstin && !isValidGSTIN(cleanGstin)) {
      return {
        success: false,
        message: `Invalid GSTIN "${cleanGstin}". Please check the 15-character GSTIN or leave it blank.`,
      };
    }

    const rawPhone = (data.buyer.phone || "").trim();
    const digitsPhone = rawPhone.replace(/\D/g, "");
    if (rawPhone && digitsPhone.length < 10) {
      return {
        success: false,
        message: "Buyer phone number must be at least 10 digits or left blank.",
      };
    }
    const cleanPhone = digitsPhone ? digitsPhone.slice(-10) : null;

    const allowCustomProductOrder = await getAllowCustomProductOrder(
      user.organizationId,
      shopId
    );
    const invoiceTimestamp = data.invoiceDateTime
      ? safeParseDate(data.invoiceDateTime) || new Date()
      : new Date();

    // Server-side authoritative tax & total calculation (never trust client totals)
    const computedLines = data.items.map((item) =>
      computeBillToBillLineTax({
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        discountAmount: item.discountAmount,
        discountPercent: item.discountPercent,
        gstPercent: item.gstPercent,
        taxRule: data.taxRule,
        isInterState: data.isInterState,
      })
    );
    const totals = computeBillToBillTotals(computedLines, true);

    if (totals.grandTotal <= 0) {
      return { success: false, message: "Invoice grand total must be greater than ₹0." };
    }

    let finalAmountPaid = 0;
    if (data.paymentType === "FULL") {
      finalAmountPaid = totals.grandTotal;
    } else if (data.paymentType === "PARTIAL") {
      finalAmountPaid = Math.min(totals.grandTotal, Math.max(0, Number(data.amountPaid) || 0));
    } else {
      finalAmountPaid = 0;
    }
    const finalBalanceDue = Math.max(
      0,
      Math.round((totals.grandTotal - finalAmountPaid + Number.EPSILON) * 100) / 100
    );

    const orgId = user.organizationId;
    const MAX_ATTEMPTS = 3;
    let result: { invoiceId: string; invoiceNumber: string } | null = null;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        result = await db.transaction(async (tx) => {
      // 1. Deduplicate / Reuse B2B Buyer Record in `customers`
      let buyerRecord: { id: string; fullName: string } | null = null;

      if (cleanGstin) {
        const [foundByGstin] = await tx
          .select({
            id: customers.id,
            fullName: customers.fullName,
            phone: customers.phone,
            address: customers.address,
            city: customers.city,
            state: customers.state,
            pincode: customers.pincode,
          })
          .from(customers)
          .where(
            and(
              eq(customers.organizationId, orgId),
              sql`UPPER(TRIM(COALESCE(${customers.gstin}, ''))) = ${cleanGstin}`
            )
          )
          .limit(1);

        if (foundByGstin) {
          buyerRecord = { id: foundByGstin.id, fullName: foundByGstin.fullName };
          // Fill ONLY blank metadata fields — never overwrite existing details
          const patch: Record<string, unknown> = {};
          if (!foundByGstin.phone && cleanPhone) patch.phone = cleanPhone;
          if (!foundByGstin.address && data.buyer.address) patch.address = data.buyer.address;
          if (!foundByGstin.city && data.buyer.city) patch.city = data.buyer.city;
          if (!foundByGstin.state && data.buyer.state) patch.state = data.buyer.state;
          if (!foundByGstin.pincode && data.buyer.pincode) patch.pincode = data.buyer.pincode;
          if (Object.keys(patch).length > 0) {
            patch.updatedAt = new Date();
            await tx.update(customers).set(patch).where(eq(customers.id, foundByGstin.id));
          }
        }
      } else {
        const normName = normalizePartyKey(data.buyer.name);
        const [foundByName] = await tx
          .select({
            id: customers.id,
            fullName: customers.fullName,
            phone: customers.phone,
            address: customers.address,
            city: customers.city,
            state: customers.state,
            pincode: customers.pincode,
          })
          .from(customers)
          .where(
            and(
              eq(customers.shopId, shopId),
              sql`LOWER(REGEXP_REPLACE(TRIM(${customers.fullName}), '\\s+', ' ', 'g')) = ${normName}`
            )
          )
          .limit(1);

        if (foundByName) {
          buyerRecord = { id: foundByName.id, fullName: foundByName.fullName };
          const patch: Record<string, unknown> = {};
          if (!foundByName.phone && cleanPhone) patch.phone = cleanPhone;
          if (!foundByName.address && data.buyer.address) patch.address = data.buyer.address;
          if (!foundByName.city && data.buyer.city) patch.city = data.buyer.city;
          if (!foundByName.state && data.buyer.state) patch.state = data.buyer.state;
          if (!foundByName.pincode && data.buyer.pincode) patch.pincode = data.buyer.pincode;
          if (Object.keys(patch).length > 0) {
            patch.updatedAt = new Date();
            await tx.update(customers).set(patch).where(eq(customers.id, foundByName.id));
          }
        }
      }

      if (!buyerRecord) {
        const registrationId = await generateRegistrationId(shopId, tx);
        const [createdBuyer] = await tx
          .insert(customers)
          .values({
            shopId,
            organizationId: orgId,
            registrationId,
            fullName: data.buyer.name,
            phone: cleanPhone,
            gstin: cleanGstin || null,
            address: data.buyer.address || null,
            city: data.buyer.city || null,
            state: data.buyer.state || null,
            pincode: data.buyer.pincode || null,
            notes: "Bill-to-Bill B2B Party",
            createdAt: invoiceTimestamp,
            updatedAt: invoiceTimestamp,
          })
          .returning({ id: customers.id, fullName: customers.fullName });
        buyerRecord = createdBuyer;
      }

      // 2. Allocate invoice number from the store's EXACT existing series
      const invoiceNumber = await generateInvoiceNumber(shopId, tx);

      // 3. Insert Invoice (normal retail bill semantics; immediate handover = DELIVERED)
      // Store tax-exclusive base subtotal so (subtotal - discount + tax === rawTotal) matches InvoiceDocument & GST reports exactly
      const invoiceBaseSubtotal =
        Math.round((totals.totalTaxable + totals.totalDiscount + Number.EPSILON) * 100) / 100;
      const [invoice] = await tx
        .insert(invoices)
        .values({
          shopId,
          organizationId: orgId,
          customerId: buyerRecord.id,
          invoiceNumber,
          subtotal: invoiceBaseSubtotal.toFixed(2),
          discount: totals.totalDiscount.toFixed(2),
          discountPercent:
            invoiceBaseSubtotal > 0
              ? ((totals.totalDiscount / invoiceBaseSubtotal) * 100).toFixed(2)
              : "0.00",
          tax: totals.totalTax.toFixed(2),
          taxPercent:
            totals.totalTaxable > 0
              ? ((totals.totalTax / totals.totalTaxable) * 100).toFixed(2)
              : "0.00",
          total: totals.grandTotal.toFixed(2),
          creditApplied: "0.00",
          status: finalBalanceDue > 0 ? "PENDING" : "PAID",
          paymentMethod: data.paymentMethod,
          fulfillmentStatus: "DELIVERED",
          estimatedDelivery: safeToISODate(invoiceTimestamp),
          amountPaid: finalAmountPaid.toFixed(2),
          balanceDue: finalBalanceDue.toFixed(2),
          notes: data.notes
            ? `Bill-to-Bill | ${data.notes}`
            : `Bill-to-Bill -> ${data.buyer.name}`,
          soldBy: data.soldBy || "BILL TO BILL",
          createdAt: invoiceTimestamp,
          updatedAt: invoiceTimestamp,
        })
        .returning();

      // 4. Create Order Form / Receipt matching normal invoice flow
      const receiptNumber = await generateReceiptNumber(shopId, tx);
      const [receiptRecord] = await tx
        .insert(receipts)
        .values({
          shopId,
          organizationId: orgId,
          invoiceId: invoice.id,
          receiptNumber,
          amountPaid: finalAmountPaid.toFixed(2),
          balanceDue: finalBalanceDue.toFixed(2),
          paymentMethod: data.paymentMethod,
          transactionId:
            data.paymentMethod === "UPI" || data.paymentMethod === "BANK_TRANSFER"
              ? `B2B-${Date.now().toString().slice(-6)}`
              : null,
          createdAt: invoiceTimestamp,
          updatedAt: invoiceTimestamp,
        })
        .returning({ id: receipts.id });

      const orderNumber = await generateOrderNumber(shopId, tx, invoice.invoiceNumber);
      await tx.insert(orders).values({
        shopId,
        organizationId: orgId,
        customerId: buyerRecord.id,
        invoiceId: invoice.id,
        receiptId: receiptRecord.id,
        orderNumber,
        createdAt: invoiceTimestamp,
        updatedAt: invoiceTimestamp,
      });

      // 5. Create invoice_items and decrement inventory atomically
      for (let i = 0; i < data.items.length; i++) {
        const item = data.items[i];
        const calc = computedLines[i];
        const validInventoryId =
          item.inventoryId && isUuid(item.inventoryId) ? item.inventoryId : null;
        const isExemptLens = isExemptCustomLensCategory(item.category);

        if (validInventoryId) {
          const [invItem] = await tx
            .select({
              id: inventory.id,
              shopId: inventory.shopId,
              isActive: inventory.isActive,
              quantity: inventory.quantity,
              name: inventory.name,
              productName: inventory.productName,
            })
            .from(inventory)
            .where(
              and(
                eq(inventory.id, validInventoryId),
                eq(inventory.organizationId, orgId)
              )
            )
            .limit(1);

          if (!invItem || invItem.shopId !== shopId) {
            throw new Error(
              `"${item.description}" does not belong to this store's inventory.`
            );
          }

          if (!invItem.isActive && !isExemptLens) {
            throw new Error(
              `"${invItem.productName || invItem.name}" is inactive/archived and cannot be billed again.`
            );
          }

          if (!allowCustomProductOrder && !isExemptLens) {
            const policyCheck = validateOrderItemAgainstInventoryPolicy(
              {
                description: invItem.productName || invItem.name || item.description,
                category: item.category,
                inventoryId: invItem.id,
                quantity: item.quantity,
                availableStock: invItem.quantity,
              },
              allowCustomProductOrder
            );
            if (!policyCheck.allowed) {
              throw new Error(policyCheck.reason);
            }
          } else if (invItem.quantity < item.quantity) {
            const allowedNeg = await resolveNegativeStockPermission(
              validInventoryId,
              orgId
            );
            if (!allowedNeg) {
              throw new Error(
                `Out of stock: "${invItem.productName || invItem.name}" has only ${invItem.quantity} unit(s) available and negative inventory is disabled.`
              );
            }
          }

          await decrementInventoryStock(
            validInventoryId,
            orgId,
            item.quantity,
            tx,
            "SALE_INVOICE",
            invoice.invoiceNumber,
            `Bill-to-Bill -> ${buyerRecord.fullName}`,
            user.id,
            invoiceTimestamp
          );
        } else if (!allowCustomProductOrder && !isExemptLens) {
          throw new Error(
            `Custom non-inventory item "${item.description}" is blocked by your store's inventory policy. Pick an item from store stock.`
          );
        }

        // Back out tax-exclusive base unitPrice/subtotal when taxRule === "INCLUDE" so InvoiceDocument & GSTR-1 reconcile exactly
        const baseSubtotal =
          data.taxRule === "INCLUDE"
            ? Math.round((calc.taxableValue + calc.discountAmount + Number.EPSILON) * 100) / 100
            : calc.grossAmount;
        const baseUnitPrice =
          item.quantity > 0
            ? Math.round(((baseSubtotal / item.quantity) + Number.EPSILON) * 100) / 100
            : item.unitPrice;
        const baseDiscountPct =
          baseSubtotal > 0
            ? Math.round(((calc.discountAmount / baseSubtotal) * 100 + Number.EPSILON) * 100) / 100
            : 0;

        await tx.insert(invoiceItems).values({
          invoiceId: invoice.id,
          inventoryId: validInventoryId,
          shopId,
          organizationId: orgId,
          description: item.description.slice(0, 255),
          quantity: item.quantity,
          unitPrice: baseUnitPrice.toFixed(2),
          subtotal: baseSubtotal.toFixed(2),
          discountPercent: baseDiscountPct.toFixed(2),
          discountAmount: calc.discountAmount.toFixed(2),
          cgstPercent: calc.cgstPercent.toFixed(2),
          cgstAmount: calc.cgstAmount.toFixed(2),
          sgstPercent: calc.sgstPercent.toFixed(2),
          sgstAmount: calc.sgstAmount.toFixed(2),
          igstPercent: calc.igstPercent.toFixed(2),
          igstAmount: calc.igstAmount.toFixed(2),
          createdAt: invoiceTimestamp,
        });
      }

      return {
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
      };
        });
        break;
      } catch (txErr: unknown) {
        const pgCode = (txErr as { code?: string })?.code;
        const msg = txErr instanceof Error ? txErr.message : "";
        const isUniqueViolation =
          pgCode === "23505" ||
          msg.includes("invoices_org_invoice_num_unique") ||
          msg.includes("customers_org_reg_id_unique");
        if (isUniqueViolation && attempt < MAX_ATTEMPTS) {
          continue;
        }
        throw txErr;
      }
    }

    if (!result) {
      return {
        success: false,
        message: "Failed to allocate a unique invoice number. Please try again.",
      };
    }

    revalidatePath("/shop/orders");
    revalidatePath("/shop/invoices");
    revalidatePath("/shop/inventory");
    revalidatePath("/shop/dashboard");
    revalidatePath("/shop/analytics");
    revalidatePath("/shop/reports");

    return {
      success: true,
      message: `Bill-to-Bill invoice ${result.invoiceNumber} created successfully!`,
      invoiceId: result.invoiceId,
      invoiceNumber: result.invoiceNumber,
    };
  } catch (err: unknown) {
    console.error("[createBillToBillInvoiceAction] Error:", err);
    return {
      success: false,
      message: err instanceof Error ? err.message : "Failed to create Bill-to-Bill invoice.",
    };
  }
}
