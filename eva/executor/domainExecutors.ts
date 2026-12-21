import {
  appointments,
  customers,
  inventory,
  invoices,
  lensFittings,
  orderEditHistory,
  orders,
  prescriptions,
  profiles,
  purchaseOrders,
  receipts,
  shops,
  vendorPayments,
  vendors,
  type EvaConcurrencySnapshot,
} from "@/db/schema";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { TrustedContext } from "@/eva/security/contextGuard";
import { computeSnapshotHash } from "@/eva/tools/writes/types";
import {
  cloneInventoryCompanionDetails,
  recordStockMovement,
} from "@/services/inventory.service";
import { getUniqueBarcodePerStockUnit } from "@/services/customization.service";
import { expandCodeRangeForUnits } from "@/services/barcode-series.service";
import { ensureUniqueShopSku } from "@/services/sku.service";
import { generateRegistrationId } from "@/services/customer.service";
import { generateReceiptNumber } from "@/services/receipt.service";
import { createStockTransfer } from "@/services/stock-transfer.service";
import { createPurchaseOrder } from "@/services/purchase.service";
import {
  prepareShopPurchasePayload,
} from "@/eva/adapters/purchaseBillAdapter";
import {
  resolveDraftPurchaseExtractedBill,
  type DraftCreatePurchaseOrderInput,
} from "@/eva/tools/writes/purchases/purchaseWriteTools";
import { enqueueBulkJobInTx } from "@/eva/executor/bulkJobExecutor";
import { validateInventoryAdjustmentRule } from "@/eva/tools/writes/inventory/inventoryWriteTools";
import { validateInvoicePaymentRule } from "@/eva/tools/writes/billing/billingWriteTools";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DrizzleTx = any;

export interface DomainExecutionOutput {
  targetEntityId: string | null;
  beforeSnapshot: Record<string, unknown> | null;
  afterSnapshot: Record<string, unknown>;
  summaryMessage: string;
}

export interface InitialPurchasePaymentLedger {
  appliedPayment: number;
  balanceDue: number;
  paymentStatus: "UNPAID" | "PARTIAL" | "PAID";
  openingBalance: number;
  closingBalance: number;
}

/**
 * Computes the exact purchase order balance, payment status, and vendor ledger deltas
 * for an initial payment applied alongside `createPurchaseOrder()` (which leaves
 * `balanceDue = totalNetPurchase` and never mutates `vendors.currentBalance`).
 */
export function computeInitialPurchasePaymentLedger(params: {
  totalNetPurchase: number;
  paidAmount: number;
  vendorOpeningBalance: number;
}): InitialPurchasePaymentLedger {
  const total = Math.max(0, Number(params.totalNetPurchase || 0));
  const paid = Math.min(total, Math.max(0, Number(params.paidAmount || 0)));
  const balanceDue = Math.max(0, Number((total - paid).toFixed(2)));
  const paymentStatus: "UNPAID" | "PARTIAL" | "PAID" =
    total <= 0 || balanceDue <= 0.01
      ? "PAID"
      : paid > 0
        ? "PARTIAL"
        : "UNPAID";
  const openingBalance = Number((params.vendorOpeningBalance || 0).toFixed(2));
  const closingBalance = Number((openingBalance - paid).toFixed(2));

  return {
    appliedPayment: Number(paid.toFixed(2)),
    balanceDue,
    paymentStatus,
    openingBalance,
    closingBalance,
  };
}

export class OptimisticConflictError extends Error {
  public readonly freshDiff: Record<string, unknown>;

  constructor(message: string, freshDiff: Record<string, unknown> = {}) {
    super(message);
    this.name = "OptimisticConflictError";
    this.freshDiff = freshDiff;
  }
}

export class BusinessValidationError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "BusinessValidationError";
    this.code = code;
  }
}

export function verifyOptimisticConcurrency(params: {
  snapshot?: EvaConcurrencySnapshot | null;
  currentUpdatedAt?: Date | string | null;
  currentFields: Record<string, unknown>;
}): void {
  const { snapshot, currentUpdatedAt, currentFields } = params;
  if (!snapshot) return;

  if (snapshot.updatedAt && currentUpdatedAt) {
    const expectedIso = new Date(snapshot.updatedAt).toISOString();
    const actualIso =
      currentUpdatedAt instanceof Date
        ? currentUpdatedAt.toISOString()
        : new Date(currentUpdatedAt).toISOString();

    if (expectedIso !== actualIso) {
      throw new OptimisticConflictError(
        "This record was modified by another user after Eva prepared the draft. Please review the latest values and retry.",
        currentFields
      );
    }
  }

  if (snapshot.fieldHash) {
    const actualHash = computeSnapshotHash(currentFields);
    if (actualHash !== snapshot.fieldHash) {
      throw new OptimisticConflictError(
        "Record fields changed since Eva prepared this draft. Please review and retry.",
        currentFields
      );
    }
  }
}

export async function executeDomainMutation(params: {
  tx: DrizzleTx;
  toolName: string;
  payload: Record<string, unknown>;
  ctx: TrustedContext;
  concurrencySnapshot?: EvaConcurrencySnapshot | null;
  actionId?: string;
  conversationId?: string;
}): Promise<DomainExecutionOutput> {
  const { tx, toolName, payload, ctx, concurrencySnapshot, actionId, conversationId } = params;
  const now = new Date();

  switch (toolName) {
    // ─── TIER 1 TOOLS ──────────────────────────────────────────────────────────
    case "update_customer_contact_or_notes": {
      const customerId = String(payload.customerId);
      const [existing] = await tx
        .select()
        .from(customers)
        .where(
          and(
            eq(customers.id, customerId),
            eq(customers.organizationId, ctx.organizationId)
          )
        )
        .for("update")
        .limit(1);

      if (!existing) {
        throw new BusinessValidationError("CUSTOMER_NOT_FOUND", "Customer not found.");
      }

      const beforeFields = {
        phone: existing.phone,
        email: existing.email,
        address: existing.address,
        city: existing.city,
        pincode: existing.pincode,
        notes: existing.notes,
      };
      verifyOptimisticConcurrency({
        snapshot: concurrencySnapshot,
        currentUpdatedAt: existing.updatedAt,
        currentFields: beforeFields,
      });

      const updateSet: Record<string, unknown> = { updatedAt: now };
      if (payload.phone !== undefined) updateSet.phone = payload.phone;
      if (payload.email !== undefined) updateSet.email = payload.email;
      if (payload.address !== undefined) updateSet.address = payload.address;
      if (payload.city !== undefined) updateSet.city = payload.city;
      if (payload.pincode !== undefined) updateSet.pincode = payload.pincode;
      if (payload.notes !== undefined) updateSet.notes = payload.notes;

      const [updated] = await tx
        .update(customers)
        .set(updateSet)
        .where(
          and(
            eq(customers.id, customerId),
            eq(customers.organizationId, ctx.organizationId)
          )
        )
        .returning();

      return {
        targetEntityId: updated.id,
        beforeSnapshot: { ...beforeFields, updatedAt: existing.updatedAt?.toISOString() },
        afterSnapshot: {
          phone: updated.phone,
          email: updated.email,
          address: updated.address,
          city: updated.city,
          pincode: updated.pincode,
          notes: updated.notes,
          updatedAt: updated.updatedAt?.toISOString(),
        },
        summaryMessage: `Updated contact details for ${updated.fullName}.`,
      };
    }

    case "update_inventory_metadata": {
      const inventoryId = String(payload.inventoryId);
      const [item] = await tx
        .select()
        .from(inventory)
        .where(
          and(
            eq(inventory.id, inventoryId),
            eq(inventory.organizationId, ctx.organizationId)
          )
        )
        .for("update")
        .limit(1);

      if (!item) {
        throw new BusinessValidationError("INVENTORY_NOT_FOUND", "Inventory item not found.");
      }

      const beforeFields = {
        rackLocation: item.rackLocation,
        minQuantity: item.minQuantity,
        vendorName: item.vendorName,
      };
      verifyOptimisticConcurrency({
        snapshot: concurrencySnapshot,
        currentUpdatedAt: item.updatedAt,
        currentFields: beforeFields,
      });

      const updateSet: Record<string, unknown> = { updatedAt: now };
      if (payload.rackLocation !== undefined) updateSet.rackLocation = payload.rackLocation;
      if (payload.minQuantity !== undefined) updateSet.minQuantity = Number(payload.minQuantity);
      if (payload.vendorName !== undefined) updateSet.vendorName = payload.vendorName;

      const [updated] = await tx
        .update(inventory)
        .set(updateSet)
        .where(
          and(
            eq(inventory.id, inventoryId),
            eq(inventory.organizationId, ctx.organizationId)
          )
        )
        .returning();

      return {
        targetEntityId: updated.id,
        beforeSnapshot: { ...beforeFields, updatedAt: item.updatedAt?.toISOString() },
        afterSnapshot: {
          rackLocation: updated.rackLocation,
          minQuantity: updated.minQuantity,
          vendorName: updated.vendorName,
          updatedAt: updated.updatedAt?.toISOString(),
        },
        summaryMessage: `Updated metadata for ${updated.name} (${updated.productCode || updated.sku || updated.id}).`,
      };
    }

    case "update_invoice_or_order_notes": {
      const invoiceId = String(payload.invoiceId);
      const [inv] = await tx
        .select()
        .from(invoices)
        .where(
          and(
            eq(invoices.id, invoiceId),
            eq(invoices.organizationId, ctx.organizationId),
            isNull(invoices.deletedAt)
          )
        )
        .for("update")
        .limit(1);

      if (!inv) {
        throw new BusinessValidationError("INVOICE_NOT_FOUND", "Invoice not found.");
      }

      const beforeFields = {
        notes: inv.notes,
        specialInstructions: inv.specialInstructions,
      };
      verifyOptimisticConcurrency({
        snapshot: concurrencySnapshot,
        currentUpdatedAt: inv.updatedAt,
        currentFields: beforeFields,
      });

      const updateSet: Record<string, unknown> = { updatedAt: now };
      if (payload.notes !== undefined) updateSet.notes = payload.notes;
      if (payload.specialInstructions !== undefined) {
        updateSet.specialInstructions = payload.specialInstructions;
      }

      const [updated] = await tx
        .update(invoices)
        .set(updateSet)
        .where(
          and(
            eq(invoices.id, invoiceId),
            eq(invoices.organizationId, ctx.organizationId)
          )
        )
        .returning();

      return {
        targetEntityId: updated.id,
        beforeSnapshot: { ...beforeFields, updatedAt: inv.updatedAt?.toISOString() },
        afterSnapshot: {
          notes: updated.notes,
          specialInstructions: updated.specialInstructions,
          updatedAt: updated.updatedAt?.toISOString(),
        },
        summaryMessage: `Updated notes on invoice ${updated.invoiceNumber}.`,
      };
    }

    case "update_appointment_status": {
      const appointmentId = String(payload.appointmentId);
      const [existing] = await tx
        .select()
        .from(appointments)
        .where(
          and(
            eq(appointments.id, appointmentId),
            eq(appointments.organizationId, ctx.organizationId)
          )
        )
        .for("update")
        .limit(1);

      if (!existing) {
        throw new BusinessValidationError("APPOINTMENT_NOT_FOUND", "Appointment not found.");
      }

      const beforeFields = { status: existing.status };
      verifyOptimisticConcurrency({
        snapshot: concurrencySnapshot,
        currentUpdatedAt: existing.updatedAt,
        currentFields: beforeFields,
      });

      const [updated] = await tx
        .update(appointments)
        .set({ status: String(payload.status), updatedAt: now })
        .where(
          and(
            eq(appointments.id, appointmentId),
            eq(appointments.organizationId, ctx.organizationId)
          )
        )
        .returning();

      return {
        targetEntityId: updated.id,
        beforeSnapshot: { ...beforeFields, updatedAt: existing.updatedAt?.toISOString() },
        afterSnapshot: {
          status: updated.status,
          updatedAt: updated.updatedAt?.toISOString(),
        },
        summaryMessage: `Updated appointment status to ${updated.status}.`,
      };
    }

    // ─── TIER 2 TOOLS ──────────────────────────────────────────────────────────
    case "create_customer": {
      const shopId = String(payload.shopId);
      const registrationId = await generateRegistrationId(shopId, tx);
      const [created] = await tx
        .insert(customers)
        .values({
          organizationId: ctx.organizationId,
          shopId,
          registrationId,
          fullName: String(payload.fullName),
          phone: payload.phone ? String(payload.phone) : null,
          email: payload.email ? String(payload.email) : null,
          gender: (payload.gender as "MALE" | "FEMALE" | "OTHER" | undefined) ?? null,
          city: payload.city ? String(payload.city) : null,
          address: payload.address ? String(payload.address) : null,
          notes: payload.notes ? String(payload.notes) : null,
        })
        .returning();

      return {
        targetEntityId: created.id,
        beforeSnapshot: null,
        afterSnapshot: {
          id: created.id,
          registrationId: created.registrationId,
          fullName: created.fullName,
          phone: created.phone,
        },
        summaryMessage: `Created customer ${created.fullName} (${created.registrationId}).`,
      };
    }

    case "create_prescription": {
      const [created] = await tx
        .insert(prescriptions)
        .values({
          organizationId: ctx.organizationId,
          shopId: String(payload.shopId),
          customerId: String(payload.customerId),
          prescriptionType: String(payload.prescriptionType) as "DISTANCE" | "NEAR",
          rxCategory: payload.rxCategory ? String(payload.rxCategory) : "SPECTACLES",
          rightSphere: payload.rightSphere ? String(payload.rightSphere) : null,
          rightCylinder: payload.rightCylinder ? String(payload.rightCylinder) : null,
          rightAxis: payload.rightAxis !== undefined ? String(payload.rightAxis) : null,
          rightAdd: payload.rightAdd ? String(payload.rightAdd) : null,
          leftSphere: payload.leftSphere ? String(payload.leftSphere) : null,
          leftCylinder: payload.leftCylinder ? String(payload.leftCylinder) : null,
          leftAxis: payload.leftAxis !== undefined ? String(payload.leftAxis) : null,
          leftAdd: payload.leftAdd ? String(payload.leftAdd) : null,
          pd: payload.pd !== undefined ? String(payload.pd) : null,
          doctorName: payload.doctorName ? String(payload.doctorName) : null,
          notes: payload.notes ? String(payload.notes) : null,
          prescribedAt: now.toISOString().slice(0, 10),
        })
        .returning();

      return {
        targetEntityId: created.id,
        beforeSnapshot: null,
        afterSnapshot: {
          id: created.id,
          customerId: created.customerId,
          prescriptionType: created.prescriptionType,
        },
        summaryMessage: `Saved ${created.prescriptionType} prescription (${created.rxCategory}).`,
      };
    }

    case "adjust_inventory_stock_or_price": {
      const inventoryId = String(payload.inventoryId);
      const [item] = await tx
        .select()
        .from(inventory)
        .where(
          and(
            eq(inventory.id, inventoryId),
            eq(inventory.organizationId, ctx.organizationId)
          )
        )
        .for("update")
        .limit(1);

      if (!item) {
        throw new BusinessValidationError("INVENTORY_NOT_FOUND", "Inventory item not found.");
      }

      const beforeFields = {
        quantity: item.quantity,
        price: item.price,
        costPrice: item.costPrice,
      };
      verifyOptimisticConcurrency({
        snapshot: concurrencySnapshot,
        currentUpdatedAt: item.updatedAt,
        currentFields: beforeFields,
      });

      const quantityDelta =
        payload.quantityDelta !== undefined ? Number(payload.quantityDelta) : undefined;
      const price = payload.price !== undefined ? Number(payload.price) : undefined;
      const costPrice =
        payload.costPrice !== undefined ? Number(payload.costPrice) : undefined;

      const ruleCheck = validateInventoryAdjustmentRule({
        currentQuantity: item.quantity,
        quantityDelta,
        price,
        costPrice,
      });
      if (!ruleCheck.ok) {
        throw new BusinessValidationError(ruleCheck.errorCode, ruleCheck.message);
      }

      const uniquePerUnit = await getUniqueBarcodePerStockUnit(
        ctx.organizationId,
        item.shopId
      );

      if (uniquePerUnit && quantityDelta && quantityDelta > 0) {
        const expanded = await expandCodeRangeForUnits({
          organizationId: ctx.organizationId,
          shopId: item.shopId,
          category: item.category || "GENERAL",
          isAutoGeneratedCode: true,
          count: quantityDelta,
        });

        const spawnedCodes: string[] = [];
        for (const code of expanded) {
          const finalCode = await ensureUniqueShopSku(
            item.shopId,
            code,
            ctx.organizationId
          );
          spawnedCodes.push(finalCode);

          const [unitInv] = await tx
            .insert(inventory)
            .values({
              shopId: item.shopId,
              organizationId: ctx.organizationId,
              name: item.name === item.productCode ? finalCode : item.name,
              productName: item.productName,
              productCode: finalCode,
              category: item.category,
              brand: item.brand,
              model: item.model,
              sku: finalCode,
              price: price !== undefined ? price.toFixed(2) : item.price,
              costPrice: costPrice !== undefined ? costPrice.toFixed(2) : item.costPrice,
              quantity: 1,
              minQuantity: item.minQuantity,
              allowNegativeStock: item.allowNegativeStock,
              isActive: true,
              hsnCode: item.hsnCode,
              cgstPercent: item.cgstPercent,
              sgstPercent: item.sgstPercent,
              igstPercent: item.igstPercent,
              vendorId: item.vendorId,
              vendorName: item.vendorName,
            })
            .returning();

          await cloneInventoryCompanionDetails({
            tx,
            sourceInventoryId: item.id,
            targetInventoryId: unitInv.id,
            category: item.category,
          });

          await recordStockMovement(
            {
              inventoryId: unitInv.id,
              shopId: item.shopId,
              organizationId: ctx.organizationId,
              movementType: "INITIAL",
              quantityChange: 1,
              balanceAfter: 1,
              referenceType: "EVA_ADJUSTMENT",
              referenceNumber: `EVA-${Date.now()}`,
              costPriceAtTime: costPrice !== undefined ? costPrice.toFixed(2) : item.costPrice || "0.00",
              notes: String(payload.reason || "Eva stock addition"),
              performedBy: ctx.ownerUserId,
            },
            tx
          );
        }

        return {
          targetEntityId: item.id,
          beforeSnapshot: beforeFields,
          afterSnapshot: {
            spawnedUnits: spawnedCodes.length,
            spawnedCodes,
            price: price !== undefined ? price.toFixed(2) : item.price,
          },
          summaryMessage: `Added ${spawnedCodes.length} unique serialized unit(s) (${spawnedCodes[0]}${spawnedCodes.length > 1 ? ` → ${spawnedCodes[spawnedCodes.length - 1]}` : ""}).`,
        };
      }

      const updateSet: Record<string, unknown> = { updatedAt: now };
      if (quantityDelta !== undefined) updateSet.quantity = ruleCheck.nextQuantity;
      if (price !== undefined) updateSet.price = price.toFixed(2);
      if (costPrice !== undefined) updateSet.costPrice = costPrice.toFixed(2);

      const [updated] = await tx
        .update(inventory)
        .set(updateSet)
        .where(
          and(
            eq(inventory.id, inventoryId),
            eq(inventory.organizationId, ctx.organizationId)
          )
        )
        .returning();

      if (quantityDelta !== undefined && quantityDelta !== 0) {
        await recordStockMovement(
          {
            inventoryId: updated.id,
            shopId: updated.shopId,
            organizationId: ctx.organizationId,
            movementType: quantityDelta > 0 ? "STOCK_IN" : "ADJUSTMENT",
            quantityChange: Math.abs(quantityDelta),
            balanceAfter: updated.quantity,
            referenceType: "EVA_ADJUSTMENT",
            referenceNumber: `EVA-${Date.now()}`,
            costPriceAtTime: updated.costPrice || "0.00",
            notes: String(payload.reason || "Eva inventory adjustment"),
            performedBy: ctx.ownerUserId,
          },
          tx
        );
      }

      return {
        targetEntityId: updated.id,
        beforeSnapshot: beforeFields,
        afterSnapshot: {
          quantity: updated.quantity,
          price: updated.price,
          costPrice: updated.costPrice,
          updatedAt: updated.updatedAt?.toISOString(),
        },
        summaryMessage: `Updated ${updated.name} (Qty: ${updated.quantity}, MRP: ₹${updated.price || "0.00"}).`,
      };
    }

    case "create_stock_transfer": {
      const items = (payload.items as Array<{ sourceInventoryId: string; quantity: number }>)
        .slice()
        .sort((a, b) => a.sourceInventoryId.localeCompare(b.sourceInventoryId));

      // Lock source inventory rows in deterministic ascending ID order to avoid deadlocks
      const lockedIds = items.map((i) => i.sourceInventoryId);
      await tx
        .select({ id: inventory.id })
        .from(inventory)
        .where(
          and(
            eq(inventory.organizationId, ctx.organizationId),
            inArray(inventory.id, lockedIds)
          )
        )
        .orderBy(asc(inventory.id))
        .for("update");

      const transferResult = await createStockTransfer({
        organizationId: ctx.organizationId,
        fromShopId: String(payload.fromShopId),
        toShopId: String(payload.toShopId),
        transferDate: now.toISOString().slice(0, 10),
        dispatchNotes: payload.dispatchNotes ? String(payload.dispatchNotes) : "Dispatched via Eva",
        userId: ctx.ownerUserId,
        items,
      });

      return {
        targetEntityId: transferResult.id,
        beforeSnapshot: null,
        afterSnapshot: {
          transferId: transferResult.id,
          transferNumber: transferResult.transferNumber,
          totalQuantity: transferResult.totalQuantity,
        },
        summaryMessage: `Dispatched Stock Transfer ${transferResult.transferNumber} (${transferResult.totalQuantity} unit(s), pending destination approval).`,
      };
    }

    case "create_vendor": {
      const [created] = await tx
        .insert(vendors)
        .values({
          organizationId: ctx.organizationId,
          shopId: String(payload.shopId),
          name: String(payload.name),
          category: payload.category ? String(payload.category) : "GENERAL",
          phone: payload.phone ? String(payload.phone) : null,
          gstin: payload.gstin ? String(payload.gstin) : null,
          creditPeriodDays:
            payload.creditPeriodDays !== undefined ? Number(payload.creditPeriodDays) : null,
        })
        .returning();

      return {
        targetEntityId: created.id,
        beforeSnapshot: null,
        afterSnapshot: { id: created.id, name: created.name, category: created.category },
        summaryMessage: `Created supplier ${created.name}.`,
      };
    }

    case "update_vendor": {
      const vendorId = String(payload.vendorId);
      const [existing] = await tx
        .select()
        .from(vendors)
        .where(
          and(
            eq(vendors.id, vendorId),
            eq(vendors.organizationId, ctx.organizationId)
          )
        )
        .for("update")
        .limit(1);

      if (!existing) {
        throw new BusinessValidationError("VENDOR_NOT_FOUND", "Vendor not found.");
      }

      const beforeFields = {
        phone: existing.phone,
        gstin: existing.gstin,
        creditPeriodDays: existing.creditPeriodDays,
        isActive: existing.isActive,
      };
      verifyOptimisticConcurrency({
        snapshot: concurrencySnapshot,
        currentUpdatedAt: existing.updatedAt,
        currentFields: beforeFields,
      });

      const updateSet: Record<string, unknown> = { updatedAt: now };
      if (payload.phone !== undefined) updateSet.phone = payload.phone;
      if (payload.gstin !== undefined) updateSet.gstin = payload.gstin;
      if (payload.creditPeriodDays !== undefined) {
        updateSet.creditPeriodDays = Number(payload.creditPeriodDays);
      }
      if (payload.isActive !== undefined) updateSet.isActive = Boolean(payload.isActive);

      const [updated] = await tx
        .update(vendors)
        .set(updateSet)
        .where(
          and(
            eq(vendors.id, vendorId),
            eq(vendors.organizationId, ctx.organizationId)
          )
        )
        .returning();

      return {
        targetEntityId: updated.id,
        beforeSnapshot: beforeFields,
        afterSnapshot: {
          phone: updated.phone,
          gstin: updated.gstin,
          creditPeriodDays: updated.creditPeriodDays,
          isActive: updated.isActive,
        },
        summaryMessage: `Updated vendor ${updated.name}.`,
      };
    }

    case "update_order_fulfillment": {
      const invoiceId = String(payload.invoiceId);
      const [inv] = await tx
        .select()
        .from(invoices)
        .where(
          and(
            eq(invoices.id, invoiceId),
            eq(invoices.organizationId, ctx.organizationId),
            isNull(invoices.deletedAt)
          )
        )
        .for("update")
        .limit(1);

      if (!inv) {
        throw new BusinessValidationError("ORDER_NOT_FOUND", "Order/invoice not found.");
      }

      const beforeFields = {
        fulfillmentStatus: inv.fulfillmentStatus,
        estimatedDelivery: inv.estimatedDelivery,
      };
      verifyOptimisticConcurrency({
        snapshot: concurrencySnapshot,
        currentUpdatedAt: inv.updatedAt,
        currentFields: beforeFields,
      });

      const nextStatus = String(payload.fulfillmentStatus) as
        | "PROCESSING"
        | "READY"
        | "DELIVERED"
        | "ON_HOLD";
      const nextEst =
        payload.estimatedDelivery !== undefined
          ? String(payload.estimatedDelivery)
          : inv.estimatedDelivery;

      const [updated] = await tx
        .update(invoices)
        .set({
          fulfillmentStatus: nextStatus,
          estimatedDelivery: nextEst,
          updatedAt: now,
        })
        .where(
          and(
            eq(invoices.id, invoiceId),
            eq(invoices.organizationId, ctx.organizationId)
          )
        )
        .returning();

      const [ord] = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(eq(orders.invoiceId, invoiceId))
        .limit(1);

      if (ord) {
        await tx.insert(orderEditHistory).values({
          orderId: ord.id,
          shopId: inv.shopId,
          organizationId: ctx.organizationId,
          userId: ctx.ownerUserId,
          userName: "Eva AI (Owner Approved)",
          userRole: "OWNER",
          summary: `Fulfillment status updated to ${nextStatus}`,
        });
      }

      return {
        targetEntityId: updated.id,
        beforeSnapshot: beforeFields,
        afterSnapshot: {
          fulfillmentStatus: updated.fulfillmentStatus,
          estimatedDelivery: updated.estimatedDelivery,
        },
        summaryMessage: `Updated order/invoice ${updated.invoiceNumber} fulfillment to ${updated.fulfillmentStatus}.`,
      };
    }

    case "update_lab_fitting_stage": {
      const fittingId = String(payload.fittingId);
      const [fitting] = await tx
        .select()
        .from(lensFittings)
        .where(
          and(
            eq(lensFittings.id, fittingId),
            eq(lensFittings.organizationId, ctx.organizationId)
          )
        )
        .for("update")
        .limit(1);

      if (!fitting) {
        throw new BusinessValidationError("LAB_FITTING_NOT_FOUND", "Lab fitting not found.");
      }

      const beforeFields = {
        isOrdered: fitting.isOrdered,
        isReceived: fitting.isReceived,
        isQcDone: fitting.isQcDone,
        isReady: fitting.isReady,
        isDelivered: fitting.isDelivered,
        remarks: fitting.remarks,
      };
      verifyOptimisticConcurrency({
        snapshot: concurrencySnapshot,
        currentUpdatedAt: fitting.updatedAt,
        currentFields: beforeFields,
      });

      const stage = String(payload.stage);
      const dateStr = payload.stageDate
        ? String(payload.stageDate)
        : now.toISOString().slice(0, 10);

      const updateSet: Record<string, unknown> = { updatedAt: now };
      if (payload.remarks !== undefined) updateSet.remarks = String(payload.remarks);
      if (stage === "ORDERED") {
        updateSet.isOrdered = true;
        updateSet.orderedDate = dateStr;
      } else if (stage === "RECEIVED") {
        updateSet.isOrdered = true;
        updateSet.isReceived = true;
        updateSet.receivedDate = dateStr;
      } else if (stage === "QC_DONE") {
        updateSet.isOrdered = true;
        updateSet.isReceived = true;
        updateSet.isQcDone = true;
        updateSet.qcDate = dateStr;
      } else if (stage === "READY") {
        updateSet.isOrdered = true;
        updateSet.isReceived = true;
        updateSet.isQcDone = true;
        updateSet.isReady = true;
        updateSet.readyDate = dateStr;
      } else if (stage === "DELIVERED") {
        updateSet.isOrdered = true;
        updateSet.isReceived = true;
        updateSet.isQcDone = true;
        updateSet.isReady = true;
        updateSet.isDelivered = true;
        updateSet.deliveredDate = dateStr;
      }

      const [updated] = await tx
        .update(lensFittings)
        .set(updateSet)
        .where(
          and(
            eq(lensFittings.id, fittingId),
            eq(lensFittings.organizationId, ctx.organizationId)
          )
        )
        .returning();

      return {
        targetEntityId: updated.id,
        beforeSnapshot: beforeFields,
        afterSnapshot: { stage, dateStr, remarks: updated.remarks },
        summaryMessage: `Updated lab job card ${updated.jobCardNumber} to stage ${stage}.`,
      };
    }

    case "record_invoice_payment": {
      const invoiceId = String(payload.invoiceId);
      const [inv] = await tx
        .select()
        .from(invoices)
        .where(
          and(
            eq(invoices.id, invoiceId),
            eq(invoices.organizationId, ctx.organizationId),
            isNull(invoices.deletedAt)
          )
        )
        .for("update")
        .limit(1);

      if (!inv) {
        throw new BusinessValidationError("INVOICE_NOT_FOUND", "Invoice not found.");
      }

      const beforeFields = {
        amountPaid: inv.amountPaid,
        balanceDue: inv.balanceDue,
        status: inv.status,
      };
      verifyOptimisticConcurrency({
        snapshot: concurrencySnapshot,
        currentUpdatedAt: inv.updatedAt,
        currentFields: beforeFields,
      });

      const payAmount = Number(payload.amountPaid);
      const currentBalance = Number(inv.balanceDue || 0);
      const rule = validateInvoicePaymentRule({
        status: inv.status,
        currentBalanceDue: currentBalance,
        amountPaid: payAmount,
      });
      if (!rule.ok) {
        throw new BusinessValidationError(rule.errorCode, rule.message);
      }

      const newAmountPaid = Number((Number(inv.amountPaid || 0) + payAmount).toFixed(2));
      const payMethod = String(payload.paymentMethod) as
        | "CASH"
        | "CARD"
        | "UPI"
        | "BANK_TRANSFER";

      const [updated] = await tx
        .update(invoices)
        .set({
          amountPaid: newAmountPaid.toFixed(2),
          balanceDue: rule.nextBalanceDue.toFixed(2),
          status: rule.nextStatus,
          paymentMethod: payMethod,
          updatedAt: now,
        })
        .where(
          and(
            eq(invoices.id, invoiceId),
            eq(invoices.organizationId, ctx.organizationId)
          )
        )
        .returning();

      const receiptNumber = await generateReceiptNumber(inv.shopId, tx);
      const [receipt] = await tx
        .insert(receipts)
        .values({
          shopId: inv.shopId,
          organizationId: ctx.organizationId,
          invoiceId: inv.id,
          receiptNumber,
          amountPaid: payAmount.toFixed(2),
          balanceDue: rule.nextBalanceDue.toFixed(2),
          paymentMethod: payMethod,
          transactionId: payload.transactionId ? String(payload.transactionId) : null,
          createdAt: payload.paymentDate ? new Date(`${String(payload.paymentDate)}T12:00:00.000Z`) : now,
          updatedAt: now,
        })
        .returning();

      return {
        targetEntityId: updated.id,
        beforeSnapshot: beforeFields,
        afterSnapshot: {
          amountPaid: updated.amountPaid,
          balanceDue: updated.balanceDue,
          status: updated.status,
          receiptId: receipt.id,
          receiptNumber: receipt.receiptNumber,
        },
        summaryMessage: `Recorded ₹${payAmount.toFixed(2)} (${payMethod}) on ${updated.invoiceNumber}. Receipt ${receipt.receiptNumber} generated; remaining balance ₹${rule.nextBalanceDue.toFixed(2)}.`,
      };
    }

    case "update_shop_profile": {
      const shopId = String(payload.shopId);
      const [shop] = await tx
        .select()
        .from(shops)
        .where(and(eq(shops.id, shopId), eq(shops.organizationId, ctx.organizationId)))
        .for("update")
        .limit(1);

      if (!shop) {
        throw new BusinessValidationError("SHOP_NOT_FOUND", "Shop not found.");
      }

      const currentNickname =
        shop.settings && typeof shop.settings === "object" && "nickname" in shop.settings
          ? String((shop.settings as { nickname?: string }).nickname || "").trim() || null
          : null;

      const beforeFields = {
        name: shop.name,
        phone: shop.phone,
        address: shop.address,
        nickname: currentNickname,
      };
      verifyOptimisticConcurrency({
        snapshot: concurrencySnapshot,
        currentUpdatedAt: shop.updatedAt,
        currentFields: beforeFields,
      });

      const updateSet: Record<string, unknown> = { updatedAt: now };
      if (payload.name !== undefined) updateSet.name = String(payload.name);
      if (payload.phone !== undefined) updateSet.phone = String(payload.phone);
      if (payload.address !== undefined) updateSet.address = String(payload.address);
      if (payload.nickname !== undefined) {
        updateSet.settings = {
          ...(shop.settings || {}),
          nickname: String(payload.nickname),
        };
      }

      const [updated] = await tx
        .update(shops)
        .set(updateSet)
        .where(and(eq(shops.id, shopId), eq(shops.organizationId, ctx.organizationId)))
        .returning();

      return {
        targetEntityId: updated.id,
        beforeSnapshot: beforeFields,
        afterSnapshot: {
          name: updated.name,
          phone: updated.phone,
          address: updated.address,
        },
        summaryMessage: `Updated branch profile for ${updated.name}.`,
      };
    }

    case "toggle_staff_status": {
      const profileId = String(payload.profileId);
      const [staff] = await tx
        .select()
        .from(profiles)
        .where(
          and(
            eq(profiles.id, profileId),
            eq(profiles.organizationId, ctx.organizationId)
          )
        )
        .for("update")
        .limit(1);

      if (!staff) {
        throw new BusinessValidationError("STAFF_NOT_FOUND", "Staff member not found.");
      }

      const beforeFields = { isActive: staff.isActive };
      verifyOptimisticConcurrency({
        snapshot: concurrencySnapshot,
        currentUpdatedAt: staff.updatedAt,
        currentFields: beforeFields,
      });

      const nextActive = Boolean(payload.isActive);
      const [updated] = await tx
        .update(profiles)
        .set({ isActive: nextActive, updatedAt: now })
        .where(
          and(
            eq(profiles.id, profileId),
            eq(profiles.organizationId, ctx.organizationId)
          )
        )
        .returning();

      return {
        targetEntityId: updated.id,
        beforeSnapshot: beforeFields,
        afterSnapshot: { isActive: updated.isActive },
        summaryMessage: `${updated.fullName} is now ${updated.isActive ? "Active" : "Inactive"}.`,
      };
    }

    case "draft_create_purchase_order": {
      const draftInput = payload as unknown as DraftCreatePurchaseOrderInput;
      const resolvedBill = await resolveDraftPurchaseExtractedBill(draftInput, ctx);
      const prepared = await prepareShopPurchasePayload({
        extractedBill: resolvedBill.extractedBill,
        organizationId: ctx.organizationId,
        targetShopId: draftInput.targetShopId,
        overrides: {
          vendorId: draftInput.vendorId ?? resolvedBill.extractedBill.matchedVendorId ?? null,
          newVendorName: draftInput.newVendorName ?? resolvedBill.extractedBill.vendorName,
          vendorGstin: draftInput.vendorGstin ?? resolvedBill.extractedBill.vendorGstin,
          invoiceNumber: draftInput.invoiceNumber ?? resolvedBill.extractedBill.invoiceNumber,
          invoiceDate: draftInput.invoiceDate ?? resolvedBill.extractedBill.invoiceDate,
          taxType: draftInput.taxType ?? resolvedBill.extractedBill.taxType,
          taxRule: draftInput.taxRule ?? resolvedBill.extractedBill.taxRule,
        },
      });

      const poResult = await createPurchaseOrder({
        shopId: prepared.shopId,
        organizationId: ctx.organizationId,
        vendorId: prepared.vendorId,
        vendorName: prepared.vendorName,
        purchaseNumber: prepared.invoiceNumber,
        purchaseDate: prepared.invoiceDate,
        documentType: "TAX_INVOICE",
        status: "COMPLETED",
        taxRule: prepared.taxRule,
        taxType: prepared.taxType,
        roundOff: 0,
        notes: draftInput.notes || "Created via Eva AI Copilot",
        createdBy: ctx.ownerUserId,
        items: prepared.items,
      });

      // Verified against services/purchase.service.ts:
      // createPurchaseOrder() sets balanceDue = totalNetPurchase and paymentStatus = UNPAID/PAID,
      // and does NOT insert a vendor_payments row or mutate vendors.currentBalance.
      // When paidAmount > 0, record the matching payment ledger entry and update balanceDue/paymentStatus
      // without double-counting vendors.currentBalance.
      const totalNetPurchase = Number(
        poResult.order.totalNetPurchase ?? prepared.totalAmount
      );
      const paymentLedger = computeInitialPurchasePaymentLedger({
        totalNetPurchase,
        paidAmount: draftInput.paidAmount ?? 0,
        vendorOpeningBalance: 0,
      });

      if (paymentLedger.appliedPayment > 0) {
        await tx
          .update(purchaseOrders)
          .set({
            balanceDue: paymentLedger.balanceDue.toFixed(2),
            paymentStatus: paymentLedger.paymentStatus,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(purchaseOrders.id, poResult.order.id),
              eq(purchaseOrders.organizationId, ctx.organizationId)
            )
          );

        if (prepared.vendorId) {
          const [vendorRow] = await tx
            .select({ id: vendors.id, currentBalance: vendors.currentBalance })
            .from(vendors)
            .where(
              and(
                eq(vendors.id, prepared.vendorId),
                eq(vendors.organizationId, ctx.organizationId)
              )
            )
            .limit(1);

          if (vendorRow) {
            const vendorLedger = computeInitialPurchasePaymentLedger({
              totalNetPurchase,
              paidAmount: paymentLedger.appliedPayment,
              vendorOpeningBalance: Number(vendorRow.currentBalance ?? 0),
            });

            await tx.insert(vendorPayments).values({
              shopId: prepared.shopId,
              organizationId: ctx.organizationId,
              vendorId: vendorRow.id,
              purchaseOrderId: poResult.order.id,
              voucherNumber: `PAY-${poResult.order.purchaseNumber}`.slice(0, 100),
              paymentDate: prepared.invoiceDate,
              paymentMode: draftInput.paymentMode || "CASH",
              transactionType: "PAYMENT",
              openingBalance: vendorLedger.openingBalance.toFixed(2),
              debitAmount: vendorLedger.appliedPayment.toFixed(2),
              creditAmount: "0.00",
              closingBalance: vendorLedger.closingBalance.toFixed(2),
              remarks: "Initial payment recorded via Eva AI Copilot",
              createdBy: ctx.ownerUserId,
            });

            await tx
              .update(vendors)
              .set({
                currentBalance: vendorLedger.closingBalance.toFixed(2),
                updatedAt: new Date(),
              })
              .where(
                and(
                  eq(vendors.id, vendorRow.id),
                  eq(vendors.organizationId, ctx.organizationId)
                )
              );
          }
        }
      }

      const assignedBarcodes = prepared.items.flatMap(
        (it) => it.barcodeRangeCodes
      );

      return {
        targetEntityId: poResult.order.id,
        beforeSnapshot: null,
        afterSnapshot: {
          purchaseOrderId: poResult.order.id,
          purchaseNumber: poResult.order.purchaseNumber,
          shopId: prepared.shopId,
          vendorName: prepared.vendorName,
          itemCount: poResult.items.length,
          totalAmount: prepared.totalAmount,
          paidAmount: paymentLedger.appliedPayment,
          balanceDue: paymentLedger.balanceDue,
          paymentStatus: paymentLedger.paymentStatus,
          assignedBarcodes,
        },
        summaryMessage:
          paymentLedger.appliedPayment > 0
            ? `Created Purchase Order #${poResult.order.purchaseNumber} for ${prepared.vendorName} (${poResult.items.length} line item(s), Grand Total ₹${prepared.totalAmount.toFixed(2)}, Paid ₹${paymentLedger.appliedPayment.toFixed(2)}, Balance Due ₹${paymentLedger.balanceDue.toFixed(2)}).`
            : `Created Purchase Order #${poResult.order.purchaseNumber} for ${prepared.vendorName} (${poResult.items.length} line item(s), Grand Total ₹${prepared.totalAmount.toFixed(2)}).`,
      };
    }

    case "draft_bulk_price_update":
    case "draft_bulk_stock_rebalance": {
      if (!actionId || !conversationId) {
        throw new BusinessValidationError(
          "BULK_ACTION_CONTEXT_MISSING",
          "Bulk jobs require a confirmed pending action context."
        );
      }
      const jobType =
        toolName === "draft_bulk_price_update"
          ? "bulk_price_update"
          : "bulk_stock_rebalance";
      const enqueued = await enqueueBulkJobInTx({
        tx,
        organizationId: ctx.organizationId,
        ownerUserId: ctx.ownerUserId,
        conversationId,
        pendingActionId: actionId,
        jobType,
        payload,
        ctx,
      });
      return {
        targetEntityId: enqueued.bulkJobId,
        beforeSnapshot: null,
        afterSnapshot: {
          bulkJobId: enqueued.bulkJobId,
          jobType,
          totalItems: enqueued.totalItems,
          status: enqueued.totalItems === 0 ? "completed" : "queued",
        },
        summaryMessage: `Queued ${jobType.replace(/_/g, " ")} (${enqueued.totalItems} item(s)) for chunked execution.`,
      };
    }

    default:
      throw new BusinessValidationError(
        "UNSUPPORTED_WRITE_TOOL",
        `Tool ${toolName} is not registered for transactional execution.`
      );
  }
}

export async function revertTier1DomainMutation(params: {
  tx: DrizzleTx;
  toolName: string;
  targetEntityId: string;
  beforeSnapshot: Record<string, unknown>;
  afterSnapshot: Record<string, unknown>;
  ctx: TrustedContext;
}): Promise<string> {
  const { tx, toolName, targetEntityId, beforeSnapshot, afterSnapshot, ctx } = params;
  const now = new Date();

  switch (toolName) {
    case "update_customer_contact_or_notes": {
      const [current] = await tx
        .select()
        .from(customers)
        .where(
          and(
            eq(customers.id, targetEntityId),
            eq(customers.organizationId, ctx.organizationId)
          )
        )
        .for("update")
        .limit(1);

      if (!current) {
        throw new BusinessValidationError("CUSTOMER_NOT_FOUND", "Customer no longer exists.");
      }

      verifyOptimisticConcurrency({
        snapshot: {
          updatedAt: (afterSnapshot.updatedAt as string | null) ?? null,
        },
        currentUpdatedAt: current.updatedAt,
        currentFields: { phone: current.phone, email: current.email },
      });

      await tx
        .update(customers)
        .set({
          phone: (beforeSnapshot.phone as string | null) ?? null,
          email: (beforeSnapshot.email as string | null) ?? null,
          address: (beforeSnapshot.address as string | null) ?? null,
          city: (beforeSnapshot.city as string | null) ?? null,
          pincode: (beforeSnapshot.pincode as string | null) ?? null,
          notes: (beforeSnapshot.notes as string | null) ?? null,
          updatedAt: now,
        })
        .where(
          and(
            eq(customers.id, targetEntityId),
            eq(customers.organizationId, ctx.organizationId)
          )
        );

      return `Reverted contact/notes update for ${current.fullName}.`;
    }

    case "update_inventory_metadata": {
      const [current] = await tx
        .select()
        .from(inventory)
        .where(
          and(
            eq(inventory.id, targetEntityId),
            eq(inventory.organizationId, ctx.organizationId)
          )
        )
        .for("update")
        .limit(1);

      if (!current) {
        throw new BusinessValidationError("INVENTORY_NOT_FOUND", "Inventory item no longer exists.");
      }

      verifyOptimisticConcurrency({
        snapshot: {
          updatedAt: (afterSnapshot.updatedAt as string | null) ?? null,
        },
        currentUpdatedAt: current.updatedAt,
        currentFields: { rackLocation: current.rackLocation },
      });

      await tx
        .update(inventory)
        .set({
          rackLocation: (beforeSnapshot.rackLocation as string | null) ?? null,
          minQuantity: Number(beforeSnapshot.minQuantity ?? current.minQuantity),
          vendorName: (beforeSnapshot.vendorName as string | null) ?? null,
          updatedAt: now,
        })
        .where(
          and(
            eq(inventory.id, targetEntityId),
            eq(inventory.organizationId, ctx.organizationId)
          )
        );

      return `Reverted metadata update for ${current.name}.`;
    }

    case "update_invoice_or_order_notes": {
      const [current] = await tx
        .select()
        .from(invoices)
        .where(
          and(
            eq(invoices.id, targetEntityId),
            eq(invoices.organizationId, ctx.organizationId)
          )
        )
        .for("update")
        .limit(1);

      if (!current) {
        throw new BusinessValidationError("INVOICE_NOT_FOUND", "Invoice no longer exists.");
      }

      verifyOptimisticConcurrency({
        snapshot: {
          updatedAt: (afterSnapshot.updatedAt as string | null) ?? null,
        },
        currentUpdatedAt: current.updatedAt,
        currentFields: { notes: current.notes },
      });

      await tx
        .update(invoices)
        .set({
          notes: (beforeSnapshot.notes as string | null) ?? null,
          specialInstructions: (beforeSnapshot.specialInstructions as string | null) ?? null,
          updatedAt: now,
        })
        .where(
          and(
            eq(invoices.id, targetEntityId),
            eq(invoices.organizationId, ctx.organizationId)
          )
        );

      return `Reverted notes update on invoice ${current.invoiceNumber}.`;
    }

    case "update_appointment_status": {
      const [current] = await tx
        .select()
        .from(appointments)
        .where(
          and(
            eq(appointments.id, targetEntityId),
            eq(appointments.organizationId, ctx.organizationId)
          )
        )
        .for("update")
        .limit(1);

      if (!current) {
        throw new BusinessValidationError("APPOINTMENT_NOT_FOUND", "Appointment no longer exists.");
      }

      verifyOptimisticConcurrency({
        snapshot: {
          updatedAt: (afterSnapshot.updatedAt as string | null) ?? null,
        },
        currentUpdatedAt: current.updatedAt,
        currentFields: { status: current.status },
      });

      await tx
        .update(appointments)
        .set({
          status: String(beforeSnapshot.status || "PENDING"),
          updatedAt: now,
        })
        .where(
          and(
            eq(appointments.id, targetEntityId),
            eq(appointments.organizationId, ctx.organizationId)
          )
        );

      return `Reverted appointment status back to ${String(beforeSnapshot.status)}.`;
    }

    default:
      throw new BusinessValidationError(
        "NOT_REVERSIBLE",
        `Tool ${toolName} does not support 1-click revert.`
      );
  }
}

export { sql };
