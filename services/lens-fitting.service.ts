"use server";

import { db } from "@/lib/drizzle";
import {
  lensFittings,
  lensFittingItems,
  invoices,
  orders,
  customers,
  invoiceItems,
  inventory,
  prescriptions,
  vendors,
} from "@/db/schema";
import { eq, and, or, desc, asc, sql } from "drizzle-orm";
import { extractTrailingSerial } from "@/utils/document-series";
import { resolveOrderPrescriptionPair } from "@/lib/prescription-helpers";
import {
  isLensLineItem,
  extractLensBrandAndDesc,
  computeLensFittingTotals,
} from "@/lib/lens-fitting-utils";

export interface LensFittingItemInput {
  invoiceItemId?: string | null;
  brand?: string | null;
  description: string;
  rate: number;
  quantity: number;
  isReturned: boolean;
}

export interface SaveLensFittingInput {
  orderOrInvoiceId: string;
  organizationId: string;
  userId?: string | null;
  userShopId?: string | null;
  userRole?: string | null;
  jobCardNumber: string;
  jobDate: string;
  dueDate?: string | null;
  orderTime?: string | null;
  challanNumber?: string | null;
  challanDate?: string | null;
  dealerName?: string | null;
  vendorId?: string | null;
  itemType?: string;
  isOrdered: boolean;
  orderedDate?: string | null;
  isReceived: boolean;
  receivedDate?: string | null;
  isQcDone: boolean;
  qcDate?: string | null;
  isReady: boolean;
  readyDate?: string | null;
  readyTime?: string | null;
  isDelivered: boolean;
  deliveredDate?: string | null;
  isCancelled: boolean;
  isReturned: boolean;
  isDamaged: boolean;
  remarks?: string | null;
  syncOrderStatus?: boolean;
  items: LensFittingItemInput[];
}

export async function generateNextJobCardNumber(
  shopId: string,
  organizationId: string
): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `JC-${year}-`;

  const existing = await db
    .select({ jobCardNumber: lensFittings.jobCardNumber })
    .from(lensFittings)
    .where(
      and(
        eq(lensFittings.organizationId, organizationId),
        eq(lensFittings.shopId, shopId),
        sql`${lensFittings.jobCardNumber} ILIKE ${prefix + "%"}`
      )
    )
    .orderBy(
      sql`length(${lensFittings.jobCardNumber}) DESC`,
      desc(lensFittings.jobCardNumber)
    )
    .limit(25);

  let maxSerial = 0;
  for (const row of existing) {
    const num = extractTrailingSerial(row.jobCardNumber, prefix);
    if (num !== null && num > maxSerial) {
      maxSerial = num;
    }
  }

  return `${prefix}${String(maxSerial + 1).padStart(4, "0")}`;
}

export async function getLensFittingWorkspaceData(
  orderOrInvoiceId: string,
  organizationId: string
) {
  // Resolve invoice & optional order record cleanly
  const [matchedOrder] = await db
    .select({
      orderId: orders.id,
      orderNumber: orders.orderNumber,
      invoiceId: orders.invoiceId,
    })
    .from(orders)
    .where(
      and(
        or(
          eq(orders.id, orderOrInvoiceId),
          eq(orders.invoiceId, orderOrInvoiceId)
        ),
        eq(orders.organizationId, organizationId)
      )
    )
    .limit(1);

  const targetInvoiceId = matchedOrder?.invoiceId || orderOrInvoiceId;

  const [invRow] = await db
    .select({
      invoiceId: invoices.id,
      invoiceNumber: invoices.invoiceNumber,
      shopId: invoices.shopId,
      organizationId: invoices.organizationId,
      customerId: invoices.customerId,
      fulfillmentStatus: invoices.fulfillmentStatus,
      estimatedDelivery: invoices.estimatedDelivery,
      createdAt: invoices.createdAt,
      customerName: customers.fullName,
      customerPhone: customers.phone,
      customerRegId: customers.registrationId,
    })
    .from(invoices)
    .innerJoin(customers, eq(invoices.customerId, customers.id))
    .where(
      and(
        eq(invoices.id, targetInvoiceId),
        eq(invoices.organizationId, organizationId)
      )
    )
    .limit(1);

  if (!invRow) return null;

  const [
    lineItemsRaw,
    customerRxs,
    existingFittingRows,
    orgVendors,
    nextJobCardNumber,
  ] = await Promise.all([
    db
      .select({
        id: invoiceItems.id,
        description: invoiceItems.description,
        quantity: invoiceItems.quantity,
        category: inventory.category,
        brand: inventory.brand,
        sku: inventory.sku,
      })
      .from(invoiceItems)
      .leftJoin(inventory, eq(invoiceItems.inventoryId, inventory.id))
      .where(eq(invoiceItems.invoiceId, invRow.invoiceId))
      .orderBy(asc(invoiceItems.createdAt)),

    db
      .select()
      .from(prescriptions)
      .where(eq(prescriptions.customerId, invRow.customerId))
      .orderBy(desc(prescriptions.createdAt)),

    db
      .select()
      .from(lensFittings)
      .where(eq(lensFittings.invoiceId, invRow.invoiceId))
      .limit(1),

    db
      .select({
        id: vendors.id,
        name: vendors.name,
        category: vendors.category,
        phone: vendors.phone,
      })
      .from(vendors)
      .where(eq(vendors.organizationId, organizationId))
      .orderBy(asc(vendors.name)),

    generateNextJobCardNumber(invRow.shopId, organizationId),
  ]);

  const existingFitting = existingFittingRows[0] || null;
  const existingItems = existingFitting
    ? await db
        .select()
        .from(lensFittingItems)
        .where(eq(lensFittingItems.fittingId, existingFitting.id))
        .orderBy(asc(lensFittingItems.createdAt))
    : [];

  const matchedRx = resolveOrderPrescriptionPair(customerRxs, invRow.createdAt, {
    orderNumber: matchedOrder?.orderNumber || invRow.invoiceNumber,
    invoiceId: invRow.invoiceId,
  });

  // Pre-seed fitting items from lens products on the invoice when creating a new job card
  const seededLensItems =
    existingItems.length > 0
      ? existingItems.map((it) => ({
          id: it.id,
          invoiceItemId: it.invoiceItemId,
          brand: it.brand || "",
          description: it.description,
          rate: Number(it.rate) || 0,
          quantity: it.quantity,
          isReturned: it.isReturned,
        }))
      : (() => {
          const lensOnly = lineItemsRaw.filter((li) =>
            isLensLineItem({
              description: li.description,
              category: li.category,
              quantity: li.quantity,
              brand: li.brand,
              sku: li.sku,
            })
          );
          const source = lensOnly.length > 0 ? lensOnly : lineItemsRaw;
          return source.map((li) => {
            const parsed = extractLensBrandAndDesc(li.description, li.brand);
            return {
              invoiceItemId: li.id,
              brand: parsed.brand,
              description: parsed.description,
              rate: 0,
              quantity: Math.max(1, li.quantity || 1),
              isReturned: false,
            };
          });
        })();

  return {
    order: {
      orderId: matchedOrder?.orderId || null,
      orderNumber: matchedOrder?.orderNumber || invRow.invoiceNumber,
      invoiceId: invRow.invoiceId,
      invoiceNumber: invRow.invoiceNumber,
      shopId: invRow.shopId,
      customerId: invRow.customerId,
      customerName: invRow.customerName,
      customerPhone: invRow.customerPhone,
      customerRegId: invRow.customerRegId,
      fulfillmentStatus: invRow.fulfillmentStatus,
      estimatedDelivery: invRow.estimatedDelivery,
      createdAt: invRow.createdAt.toISOString(),
    },
    prescription: matchedRx.distRx || matchedRx.nearRx || matchedRx.metaRx || null,
    nearPrescription:
      matchedRx.nearRx && matchedRx.nearRx.id !== (matchedRx.distRx || matchedRx.metaRx)?.id
        ? matchedRx.nearRx
        : null,
    fitting: existingFitting
      ? {
          id: existingFitting.id,
          jobCardNumber: existingFitting.jobCardNumber,
          jobDate: existingFitting.jobDate,
          dueDate: existingFitting.dueDate || "",
          orderTime: existingFitting.orderTime || "",
          challanNumber: existingFitting.challanNumber || "",
          challanDate: existingFitting.challanDate || "",
          dealerName: existingFitting.dealerName || "",
          vendorId: existingFitting.vendorId || null,
          itemType: existingFitting.itemType || "SP",
          isOrdered: existingFitting.isOrdered,
          orderedDate: existingFitting.orderedDate || "",
          isReceived: existingFitting.isReceived,
          receivedDate: existingFitting.receivedDate || "",
          isQcDone: existingFitting.isQcDone,
          qcDate: existingFitting.qcDate || "",
          isReady: existingFitting.isReady,
          readyDate: existingFitting.readyDate || "",
          readyTime: existingFitting.readyTime || "",
          isDelivered: existingFitting.isDelivered,
          deliveredDate: existingFitting.deliveredDate || "",
          isCancelled: existingFitting.isCancelled,
          isReturned: existingFitting.isReturned,
          isDamaged: existingFitting.isDamaged,
          remarks: existingFitting.remarks || "",
        }
      : null,
    suggestedJobCardNumber: nextJobCardNumber,
    items: seededLensItems,
    vendors: orgVendors,
    orderProducts: lineItemsRaw.map((li) => ({
      id: li.id,
      description: li.description,
      category: li.category,
      brand: li.brand,
      quantity: li.quantity,
    })),
  };
}

export async function upsertLensFittingRecord(input: SaveLensFittingInput) {
  const [matchedOrder] = await db
    .select({ id: orders.id, invoiceId: orders.invoiceId })
    .from(orders)
    .where(
      and(
        or(
          eq(orders.id, input.orderOrInvoiceId),
          eq(orders.invoiceId, input.orderOrInvoiceId)
        ),
        eq(orders.organizationId, input.organizationId)
      )
    )
    .limit(1);

  const invoiceId = matchedOrder?.invoiceId || input.orderOrInvoiceId;

  const [inv] = await db
    .select({
      id: invoices.id,
      shopId: invoices.shopId,
      customerId: invoices.customerId,
      fulfillmentStatus: invoices.fulfillmentStatus,
    })
    .from(invoices)
    .where(
      and(
        eq(invoices.id, invoiceId),
        eq(invoices.organizationId, input.organizationId)
      )
    )
    .limit(1);

  if (!inv) {
    throw new Error("Order / Invoice not found.");
  }

  if (input.userRole === "SHOP_MANAGER" && input.userShopId && inv.shopId !== input.userShopId) {
    throw new Error("Forbidden: Sister-branch orders are read-only.");
  }

  const cleanItems = input.items
    .filter((it) => it.description.trim().length > 0 && it.quantity > 0)
    .map((it) => {
      const qty = Math.max(1, Math.round(Number(it.quantity) || 1));
      const rate = Math.max(0, Number(it.rate) || 0);
      const total = it.isReturned ? 0 : Number((rate * qty).toFixed(2));
      return {
        invoiceItemId: it.invoiceItemId || null,
        brand: (it.brand || "").trim() || null,
        description: it.description.trim().slice(0, 255),
        rate: rate.toFixed(2),
        quantity: qty,
        total: total.toFixed(2),
        isReturned: Boolean(it.isReturned),
      };
    });

  if (cleanItems.length === 0) {
    throw new Error("Please keep at least one lens item in the fitting ledger.");
  }

  const summary = computeLensFittingTotals(
    cleanItems.map((it) => ({
      rate: Number(it.rate),
      quantity: it.quantity,
      isReturned: it.isReturned,
    }))
  );

  let jobCardNumber =
    input.jobCardNumber.trim() ||
    (await generateNextJobCardNumber(inv.shopId, input.organizationId));

  return await db.transaction(async (tx) => {
    // Prevent accidental duplicate auto-series Job Card numbers across concurrent tabs
    const [existingForInvoice] = await tx
      .select({ id: lensFittings.id, jobCardNumber: lensFittings.jobCardNumber })
      .from(lensFittings)
      .where(eq(lensFittings.invoiceId, inv.id))
      .limit(1);

    if (!existingForInvoice && /^JC-\d{4}-\d+$/i.test(jobCardNumber)) {
      const [collision] = await tx
        .select({ id: lensFittings.id })
        .from(lensFittings)
        .where(
          and(
            eq(lensFittings.organizationId, input.organizationId),
            eq(lensFittings.shopId, inv.shopId),
            eq(lensFittings.jobCardNumber, jobCardNumber)
          )
        )
        .limit(1);

      if (collision) {
        jobCardNumber = await generateNextJobCardNumber(inv.shopId, input.organizationId);
      }
    }

    const [saved] = await tx
      .insert(lensFittings)
      .values({
        organizationId: input.organizationId,
        shopId: inv.shopId,
        invoiceId: inv.id,
        orderId: matchedOrder?.id || null,
        customerId: inv.customerId,
        vendorId: input.vendorId || null,
        jobCardNumber,
        jobDate: input.jobDate || new Date().toISOString().split("T")[0],
        dueDate: input.dueDate || null,
        orderTime: input.orderTime || null,
        challanNumber: input.challanNumber?.trim() || null,
        challanDate: input.challanDate || null,
        dealerName: input.dealerName?.trim() || null,
        itemType: (input.itemType || "SP").trim() || "SP",
        isOrdered: input.isOrdered,
        orderedDate: input.isOrdered ? input.orderedDate || null : null,
        isReceived: input.isReceived,
        receivedDate: input.isReceived ? input.receivedDate || null : null,
        isQcDone: input.isQcDone,
        qcDate: input.isQcDone ? input.qcDate || null : null,
        isReady: input.isReady,
        readyDate: input.isReady ? input.readyDate || null : null,
        readyTime: input.isReady ? input.readyTime || null : null,
        isDelivered: input.isDelivered,
        deliveredDate: input.isDelivered ? input.deliveredDate || null : null,
        isCancelled: input.isCancelled,
        isReturned: input.isReturned,
        isDamaged: input.isDamaged,
        remarks: input.remarks?.trim() || null,
        totalQuantity: summary.totalQuantity,
        totalAmount: summary.totalAmount.toFixed(2),
        createdBy: input.userId || null,
      })
      .onConflictDoUpdate({
        target: lensFittings.invoiceId,
        set: {
          vendorId: input.vendorId || null,
          jobCardNumber,
          jobDate: input.jobDate || new Date().toISOString().split("T")[0],
          dueDate: input.dueDate || null,
          orderTime: input.orderTime || null,
          challanNumber: input.challanNumber?.trim() || null,
          challanDate: input.challanDate || null,
          dealerName: input.dealerName?.trim() || null,
          itemType: (input.itemType || "SP").trim() || "SP",
          isOrdered: input.isOrdered,
          orderedDate: input.isOrdered ? input.orderedDate || null : null,
          isReceived: input.isReceived,
          receivedDate: input.isReceived ? input.receivedDate || null : null,
          isQcDone: input.isQcDone,
          qcDate: input.isQcDone ? input.qcDate || null : null,
          isReady: input.isReady,
          readyDate: input.isReady ? input.readyDate || null : null,
          readyTime: input.isReady ? input.readyTime || null : null,
          isDelivered: input.isDelivered,
          deliveredDate: input.isDelivered ? input.deliveredDate || null : null,
          isCancelled: input.isCancelled,
          isReturned: input.isReturned,
          isDamaged: input.isDamaged,
          remarks: input.remarks?.trim() || null,
          totalQuantity: summary.totalQuantity,
          totalAmount: summary.totalAmount.toFixed(2),
          updatedAt: new Date(),
        },
      })
      .returning();

    await tx
      .delete(lensFittingItems)
      .where(eq(lensFittingItems.fittingId, saved.id));

    await tx.insert(lensFittingItems).values(
      cleanItems.map((it) => ({
        fittingId: saved.id,
        organizationId: input.organizationId,
        invoiceItemId: it.invoiceItemId,
        brand: it.brand,
        description: it.description,
        rate: it.rate,
        quantity: it.quantity,
        total: it.total,
        isReturned: it.isReturned,
      }))
    );

    if (input.syncOrderStatus && !input.isCancelled) {
      const nextFulfillment = input.isDelivered
        ? "DELIVERED"
        : input.isReady
        ? "READY"
        : input.isOrdered || input.isReceived || input.isQcDone
        ? "PROCESSING"
        : null;
      if (nextFulfillment && nextFulfillment !== inv.fulfillmentStatus) {
        await tx
          .update(invoices)
          .set({
            fulfillmentStatus: nextFulfillment,
            updatedAt: new Date(),
          })
          .where(eq(invoices.id, inv.id));
      }
    }

    return saved;
  });
}
