import { resolveAuthorizedShop } from "@/lib/tenant-guard";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/services/auth.service";
import { db } from "@/lib/drizzle";
import {
  customers,
  prescriptions,
  invoices,
  invoiceItems,
  orders,
  receipts,
  profiles,
} from "@/db/schema";
import { eq, and, ilike } from "drizzle-orm";
import { patientVisitSchema } from "@/utils/validators";
import { generateRegistrationId } from "@/services/customer.service";
import { generateInvoiceNumber } from "@/services/invoice.service";
import { generateReceiptNumber, generateOrderNumber } from "@/services/receipt.service";
import { decrementInventoryStock, ingestCustomProductToInventory } from "@/services/inventory.service";
import {
  sanitizeOfflinePayloadForSync,
  sanitizePrescriptionRow,
} from "@/lib/numeric-sanitize";
import { safeToISODate } from "@/lib/invoice-helpers";

function isUuid(val: string | null | undefined): boolean {
  if (!val || typeof val !== "string") return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
}

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();

    if (!user || !user.organizationId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { shopId, invoices: rawInvoices } = body;

    let effectiveShopId: string;
    try {
      effectiveShopId = await resolveAuthorizedShop(user, shopId);
    } catch (authErr: any) {
      return NextResponse.json({ error: authErr.message || "Forbidden" }, { status: 403 });
    }
    const organizationId = user.organizationId;

    if (!Array.isArray(rawInvoices) || rawInvoices.length === 0) {
      return NextResponse.json({ results: [] });
    }

    const results = [];

    for (const item of rawInvoices) {
      const { offlineQueueId, offlineInvoiceNumber, payload, createdAt: offlineCreatedAt } = item;

      if (!offlineQueueId) {
        results.push({
          offlineQueueId: offlineQueueId || "unknown",
          success: false,
          error: "Missing offlineQueueId",
        });
        continue;
      }

      try {
        // 1. Idempotency check: Look for existing invoice with this offlineQueueId
        const queueMarker = `[OFFLINE_QUEUE_ID:${offlineQueueId}]`;
        const [existingInvoice] = await db
          .select({
            id: invoices.id,
            invoiceNumber: invoices.invoiceNumber,
          })
          .from(invoices)
          .where(
            and(
              eq(invoices.shopId, effectiveShopId),
              ilike(invoices.specialInstructions, `%${queueMarker}%`)
            )
          )
          .limit(1);

        if (existingInvoice) {
          results.push({
            offlineQueueId,
            success: true,
            serverInvoiceId: existingInvoice.id,
            serverInvoiceNumber: existingInvoice.invoiceNumber,
          });
          continue;
        }

        // 2. Sanitize legacy/dirty numeric fields before Zod validation & DB insertion
        const sanitizedPayload = sanitizeOfflinePayloadForSync(payload);
        const validation = patientVisitSchema.safeParse(sanitizedPayload);
        if (!validation.success) {
          const errList = validation.error.errors
            .map((e) => `${e.path.join(".")}: ${e.message}`)
            .join(", ");
          console.warn("[SyncOfflineInvoices] Validation failed on payload:", errList);
          results.push({
            offlineQueueId,
            success: false,
            error: `Validation failed: ${errList}`,
          });
          continue;
        }

        const data = validation.data;

        // 3. Process inside database transaction
        const syncResult = await db.transaction(async (tx) => {
          let customerId = data.customer.id && isUuid(data.customer.id) ? data.customer.id : undefined;

          // Resolve customer
          if (customerId) {
            const [existingCust] = await tx
              .select({ id: customers.id })
              .from(customers)
              .where(
                and(
                  eq(customers.id, customerId),
                  eq(customers.shopId, effectiveShopId)
                )
              )
              .limit(1);

            if (!existingCust) {
              customerId = undefined; // reset if ID not found in shop
            }
          }

          if (!customerId) {
            // Check by phone number in shop
            const [phoneCust] = await tx
              .select({ id: customers.id, fullName: customers.fullName })
              .from(customers)
              .where(
                and(
                  eq(customers.shopId, effectiveShopId),
                  eq(customers.phone, data.customer.phone)
                )
              )
              .limit(1);

            if (
              phoneCust &&
              phoneCust.fullName.trim().toLowerCase() === data.customer.fullName.trim().toLowerCase()
            ) {
              customerId = phoneCust.id;
            } else {
              // Create customer
              const registrationId = await generateRegistrationId(effectiveShopId, tx);
              const [newCust] = await tx
                .insert(customers)
                .values({
                  shopId: effectiveShopId,
                  organizationId,
                  registrationId,
                  fullName: data.customer.fullName,
                  email: data.customer.email || null,
                  phone: data.customer.phone,
                  dateOfBirth: safeToISODate(data.customer.dateOfBirth),
                  address: data.customer.address || null,
                  city: data.customer.city || null,
                  state: data.customer.state || null,
                  pincode: data.customer.pincode || null,
                  gender: (data.customer.gender as any) || null,
                  bloodGroup: (data.customer.bloodGroup as any) || null,
                  referredBy: data.customer.referredBy || null,
                  chiefComplaint: data.customer.chiefComplaint || null,
                  familyHistory: data.customer.familyHistory || null,
                  systemicIllness: data.customer.systemicIllness || null,
                  allergies: data.customer.allergies || null,
                  notes: data.customer.notes || null,
                })
                .returning();
              customerId = newCust.id;
            }
          }

          // Compute shared optical Rx timestamps/dates safely
          const offlineEffectiveDate = offlineCreatedAt ? new Date(offlineCreatedAt) : new Date();
          const rxDateStr =
            safeToISODate(data.prescribedAt) ||
            safeToISODate(offlineEffectiveDate) ||
            new Date().toISOString().split("T")[0];
          const explicitEstDelivery = safeToISODate(data.estimatedDelivery);

          // Save Prescriptions if enabled (strictly sanitized for PostgreSQL DECIMAL columns)
          if (data.prescriptionEnabled) {
            const commonRxMeta = {
              rxNumber: data.rxNumber || null,
              rxCategory: data.rxCategory || "SPECTACLES",
              lensType: data.lensType || null,
              doctorName: data.doctorName || null,
              partyName: data.partyName || null,
              frameName: data.frameName || null,
              estimatedDelivery: explicitEstDelivery,
              specialInstructions: data.specialInstructions || null,
              notes: data.prescriptionNotes || null,
              prescribedBy: data.doctorName || null,
              prescribedAt: rxDateStr,
              createdAt: offlineEffectiveDate,
              updatedAt: offlineEffectiveDate,
            };

            if (data.prescriptionType.distance && data.distancePrescription) {
              const dp = sanitizePrescriptionRow(data.distancePrescription);
              if (dp) {
                await tx.insert(prescriptions).values({
                  customerId: customerId!,
                  shopId: effectiveShopId,
                  organizationId,
                  prescriptionType: "DISTANCE",
                  rightSphere: dp.rightSphere,
                  rightCylinder: dp.rightCylinder,
                  rightAxis: dp.rightAxis,
                  rightNv: dp.rightNv,
                  rightAdd: dp.rightAdd,
                  caddRight: dp.caddRight,
                  leftSphere: dp.leftSphere,
                  leftCylinder: dp.leftCylinder,
                  leftAxis: dp.leftAxis,
                  leftNv: dp.leftNv,
                  leftAdd: dp.leftAdd,
                  caddLeft: dp.caddLeft,
                  pd: dp.pd,
                  pdRight: dp.pdRight,
                  pdLeft: dp.pdLeft,
                  ...commonRxMeta,
                });
              }
            }

            if (data.prescriptionType.near && data.nearPrescription) {
              const np = sanitizePrescriptionRow(data.nearPrescription);
              if (np) {
                await tx.insert(prescriptions).values({
                  customerId: customerId!,
                  shopId: effectiveShopId,
                  organizationId,
                  prescriptionType: "NEAR",
                  rightSphere: np.rightSphere,
                  rightCylinder: np.rightCylinder,
                  rightAxis: np.rightAxis,
                  rightNv: np.rightNv,
                  rightAdd: np.rightAdd,
                  caddRight: np.caddRight,
                  leftSphere: np.leftSphere,
                  leftCylinder: np.leftCylinder,
                  leftAxis: np.leftAxis,
                  leftNv: np.leftNv,
                  leftAdd: np.leftAdd,
                  caddLeft: np.caddLeft,
                  pd: np.pd,
                  pdRight: np.pdRight,
                  pdLeft: np.pdLeft,
                  ...commonRxMeta,
                });
              }
            }
          }

          // Generate official sequential invoice number
          const serverInvoiceNumber = await generateInvoiceNumber(effectiveShopId, tx);

          // Authoritative server-side recalculation of subtotal, discounts & statutory tax
          let subtotal = 0;
          let totalTax = 0;
          let calculatedDiscount = 0;

          if (data.invoiceItems) {
            for (const item of data.invoiceItems) {
              const qty = Math.max(1, item.quantity || 1);
              const price = Math.max(0, item.unitPrice || 0);
              const lineSubtotal = qty * price;
              const lineDiscount = Math.min(Math.max(0, item.discountAmount || 0), lineSubtotal);
              const lineTaxable = Math.max(0, lineSubtotal - lineDiscount);

              const cgst = (lineTaxable * Math.max(0, item.cgstPercent || 0)) / 100;
              const sgst = (lineTaxable * Math.max(0, item.sgstPercent || 0)) / 100;
              const igst = (lineTaxable * Math.max(0, item.igstPercent || 0)) / 100;

              subtotal += lineSubtotal;
              calculatedDiscount += lineDiscount;
              totalTax += (cgst + sgst + igst);
            }
          }

          const extraDiscount = Math.max(0, Number(data.additionalDiscount || 0) || 0);
          const effectiveDiscount = calculatedDiscount + extraDiscount;
          const taxableAmount = Math.max(0, subtotal - calculatedDiscount);
          const computedGrandTotal = Math.round((taxableAmount + totalTax) * 100) / 100;
          const grandTotal = Math.max(0, Math.round((computedGrandTotal - extraDiscount) * 100) / 100);

          const appliedCredit = typeof data.creditApplied === "number" ? Math.max(0, data.creditApplied) : 0;
          const netPayable = Math.max(0, grandTotal - appliedCredit);
          const amountPaid = typeof data.amountPaid === "number" ? Math.max(0, data.amountPaid) : netPayable;
          const balanceDue = Math.max(0, Math.round((netPayable - amountPaid) * 100) / 100);
          const paymentStatus = balanceDue <= 0 ? "PAID" : "PENDING";

          // Calculate estimated delivery (preferring explicit QuickEdit override if present)
          let deliveryDate: string | null = explicitEstDelivery;
          if (!deliveryDate && data.deliveryDays && data.deliveryDays > 0) {
            const d = new Date(offlineEffectiveDate);
            d.setDate(d.getDate() + data.deliveryDays);
            deliveryDate = d.toISOString().split("T")[0];
          }

          const resolvedFulfillmentStatus = data.fulfillmentStatus || "PROCESSING";
          const instructionsWithQueue = `${data.specialInstructions || ""} ${queueMarker} [TEMP_OFFLINE_NO:${offlineInvoiceNumber}]`.trim();

          const [invoice] = await tx
            .insert(invoices)
            .values({
              shopId: effectiveShopId,
              organizationId,
              customerId: customerId!,
              invoiceNumber: serverInvoiceNumber,
              subtotal: String(subtotal.toFixed(2)),
              discount: String(effectiveDiscount.toFixed(2)),
              discountPercent: String((data.discountPercent || 0).toFixed(2)),
              tax: String(totalTax.toFixed(2)),
              taxPercent: String((data.taxPercent || 0).toFixed(2)),
              total: String(grandTotal.toFixed(2)),
              status: paymentStatus,
              paymentMethod: (data.paymentMethod as any) || "CASH",
              fulfillmentStatus: resolvedFulfillmentStatus,
              amountPaid: String(amountPaid.toFixed(2)),
              creditApplied: String(appliedCredit.toFixed(2)),
              balanceDue: String(balanceDue.toFixed(2)),
              notes: data.notes || null,
              specialInstructions: instructionsWithQueue,
              soldBy: data.soldBy || null,
              estimatedDelivery: deliveryDate,
              createdAt: offlineEffectiveDate,
            })
            .returning();

          // Insert invoice items & decrement inventory (with Custom Product Auto-Ingestion)
          if (data.invoiceItems && data.invoiceItems.length > 0) {
            for (const item of data.invoiceItems) {
              let validInventoryId = item.inventoryId && isUuid(item.inventoryId) ? item.inventoryId : null;

              if (validInventoryId && item.quantity > 0) {
                await decrementInventoryStock(
                  validInventoryId,
                  organizationId,
                  item.quantity,
                  tx,
                  "SALE_INVOICE",
                  serverInvoiceNumber,
                  data.customer?.fullName || null,
                  user.id,
                  offlineCreatedAt ? new Date(offlineCreatedAt) : new Date()
                );
              } else if (!validInventoryId && item.quantity > 0) {
                validInventoryId = await ingestCustomProductToInventory(
                  {
                    shopId: effectiveShopId,
                    organizationId,
                    description: item.description,
                    category: item.category || "General",
                    quantity: item.quantity,
                    unitPrice: item.unitPrice,
                    cgstPercent: item.cgstPercent,
                    sgstPercent: item.sgstPercent,
                    igstPercent: item.igstPercent,
                    barcode: item.barcode,
                    productCode: item.productCode,
                    sku: item.sku,
                    invoiceNumber: serverInvoiceNumber,
                    customerName: data.customer?.fullName || null,
                    userId: user.id,
                    createdAt: offlineCreatedAt ? new Date(offlineCreatedAt) : new Date(),
                  },
                  tx
                );
              }

              await tx.insert(invoiceItems).values({
                invoiceId: invoice.id,
                inventoryId: validInventoryId,
                shopId: effectiveShopId,
                organizationId,
                description: item.description,
                quantity: item.quantity,
                unitPrice: String(item.unitPrice.toFixed(2)),
                subtotal: String(item.subtotal.toFixed(2)),
                discountPercent: String((item.discountPercent || 0).toFixed(2)),
                discountAmount: String((item.discountAmount || 0).toFixed(2)),
                cgstPercent: String((item.cgstPercent || 0).toFixed(2)),
                cgstAmount: String((item.cgstAmount || 0).toFixed(2)),
                sgstPercent: String((item.sgstPercent || 0).toFixed(2)),
                sgstAmount: String((item.sgstAmount || 0).toFixed(2)),
                igstPercent: String((item.igstPercent || 0).toFixed(2)),
                igstAmount: String((item.igstAmount || 0).toFixed(2)),
              });
            }
          }

          // Generate Order Form Receipt for every booked order
          const receiptNumber = await generateReceiptNumber(effectiveShopId, tx);
          const effectiveDate = offlineCreatedAt ? new Date(offlineCreatedAt) : new Date();
          const [receiptRecord] = await tx
            .insert(receipts)
            .values({
              shopId: effectiveShopId,
              organizationId,
              invoiceId: invoice.id,
              receiptNumber,
              amountPaid: String(amountPaid.toFixed(2)),
              balanceDue: String(balanceDue.toFixed(2)),
              paymentMethod: (data.paymentMethod as any) || "CASH",
              transactionId: data.transactionId || null,
              createdAt: effectiveDate,
              updatedAt: effectiveDate,
            })
            .returning();

          // Generate Order Record linking invoice and receipt (Order Form)
          const orderNumber = await generateOrderNumber(effectiveShopId, tx, invoice.invoiceNumber);
          await tx.insert(orders).values({
            shopId: effectiveShopId,
            organizationId,
            customerId: customerId!,
            invoiceId: invoice.id,
            receiptId: receiptRecord.id,
            orderNumber,
            createdAt: effectiveDate,
            updatedAt: effectiveDate,
          });

          return {
            serverInvoiceId: invoice.id,
            serverInvoiceNumber: invoice.invoiceNumber,
          };
        });

        results.push({
          offlineQueueId,
          success: true,
          serverInvoiceId: syncResult.serverInvoiceId,
          serverInvoiceNumber: syncResult.serverInvoiceNumber,
        });
      } catch (invoiceErr: any) {
        console.error(`[Sync] Failed to process invoice ${offlineQueueId}:`, invoiceErr);
        results.push({
          offlineQueueId,
          success: false,
          error: invoiceErr.message || "Database sync failed",
        });
      }
    }

    return NextResponse.json({ results });
  } catch (error: any) {
    console.error("[Sync] Top-level sync route error:", error);
    return NextResponse.json(
      { error: error.message || "Failed to process offline sync" },
      { status: 500 }
    );
  }
}
