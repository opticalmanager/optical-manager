"use server";

import { db } from "@/lib/drizzle";
import { eq, and, sql } from "drizzle-orm";
import { customers, prescriptions, invoices, invoiceItems, orders, receipts, customerCreditLedger, inventory } from "@/db/schema";
import { getCurrentUser } from "@/services/auth.service";
import { fireEmailTrigger } from "@/services/email-trigger.service";
import { generateRegistrationId } from "@/services/customer.service";
import { decrementInventoryStock, resolveNegativeStockPermission, ingestCustomProductToInventory } from "@/services/inventory.service";
import { generateInvoiceNumber } from "@/services/invoice.service";
import { generateOrderNumber, generateReceiptNumber } from "@/services/receipt.service";
import { patientVisitSchema } from "@/utils/validators";
import { safeParseDate, safeToISODate } from "@/lib/invoice-helpers";
import { sanitizePrescriptionRow } from "@/lib/numeric-sanitize";
import { findOrgCustomerByPhoneAndName } from "@/lib/customer-identity";
import { revalidatePath } from "next/cache";

export type ActionResponse = {
  success: boolean;
  message: string;
  data?: any;
  errors?: Record<string, string[]>;
};

function isUuid(val: string | null | undefined): boolean {
  if (!val || typeof val !== "string") return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
}

function formatValidationError(error: any): { message: string; errors: Record<string, string[]> } {
  const fieldErrors = error.flatten().fieldErrors;
  const messages: string[] = [];
  for (const [key, val] of Object.entries(fieldErrors)) {
    if (Array.isArray(val) && val.length > 0) {
      messages.push(`${key}: ${val.join(", ")}`);
    }
  }
  const summary = messages.length > 0 ? messages.slice(0, 3).join("; ") : "Invalid form input.";
  return {
    message: `Validation failed: ${summary}`,
    errors: fieldErrors,
  };
}

/**
 * Server Action to register a patient (includes basic info + medical history + prescriptions).
 */
export async function registerPatientAction(
  rawData: unknown
): Promise<ActionResponse> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, message: "Unauthorized. Please log in again." };
    }

    const shopId = user.shopId;
    if (!shopId) {
      return { success: false, message: "No active shop associated with your session." };
    }

    // Parse data
    const validation = patientVisitSchema.safeParse(rawData);
    if (!validation.success) {
      const formatted = formatValidationError(validation.error);
      return {
        success: false,
        message: formatted.message,
        errors: formatted.errors,
      };
    }

    const data = validation.data;

    // Start transaction with concurrency collision retry protection
    let attempts = 0;
    const maxAttempts = 3;
    let result: any;

    while (attempts < maxAttempts) {
      attempts++;
      try {
        result = await db.transaction(async (tx) => {
          // 1. Check org-wide for exact (normalizedPhone + normalizedFullName) to prevent duplicates across stores
          // while preserving family members sharing a phone number as separate profiles
          const existingOrgCust = await findOrgCustomerByPhoneAndName(
            tx,
            user.organizationId!,
            data.customer.phone,
            data.customer.fullName
          );

          let customer: any;
          if (existingOrgCust) {
            const [updated] = await tx
              .update(customers)
              .set({
                email: data.customer.email || undefined,
                dateOfBirth: data.customer.dateOfBirth || undefined,
                address: data.customer.address || undefined,
                city: data.customer.city || undefined,
                state: data.customer.state || undefined,
                pincode: data.customer.pincode || undefined,
                gender: (data.customer.gender as any) || undefined,
                bloodGroup: (data.customer.bloodGroup as any) || undefined,
                referredBy: data.customer.referredBy || undefined,
                chiefComplaint: data.customer.chiefComplaint || undefined,
                familyHistory: data.customer.familyHistory || undefined,
                systemicIllness: data.customer.systemicIllness || undefined,
                allergies: data.customer.allergies || undefined,
                notes: data.customer.notes || undefined,
                gstin: data.customer.gstin || undefined,
                updatedAt: new Date(),
              })
              .where(
                and(
                  eq(customers.id, existingOrgCust.id),
                  eq(customers.organizationId, user.organizationId!)
                )
              )
              .returning();
            customer = updated;
          } else {
            // Generate sequential Registration ID and insert new Customer
            const registrationId = await generateRegistrationId(shopId, tx);

            const [inserted] = await tx
              .insert(customers)
              .values({
                shopId,
                organizationId: user.organizationId!,
                registrationId,
                fullName: data.customer.fullName,
          email: data.customer.email || null,
          phone: data.customer.phone,
          dateOfBirth: data.customer.dateOfBirth || null,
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
          gstin: data.customer.gstin || null,
        })
        .returning();
            customer = inserted;
          }

      // 3. Save Prescriptions if enabled
      if (data.prescriptionEnabled) {
        // Distance prescription
        if (data.prescriptionType.distance && data.distancePrescription) {
          const dp = data.distancePrescription;
          await tx.insert(prescriptions).values({
            customerId: customer.id,
            shopId,
            organizationId: user.organizationId!,
            prescriptionType: "DISTANCE",
            rightSphere: dp.rightSphere || null,
            rightCylinder: dp.rightCylinder || null,
            rightAxis: dp.rightAxis || null,
            rightAdd: dp.rightAdd || null,
            rightNv: dp.rightNv || null,
            caddRight: dp.caddRight || null,
            leftSphere: dp.leftSphere || null,
            leftCylinder: dp.leftCylinder || null,
            leftAxis: dp.leftAxis || null,
            leftAdd: dp.leftAdd || null,
            leftNv: dp.leftNv || null,
            caddLeft: dp.caddLeft || null,
            rxNumber: data.rxNumber || null,
            rxCategory: data.rxCategory || "SPECTACLES",
            lensType: data.lensType || null,
            pdRight: dp.pdRight || null,
            pdLeft: dp.pdLeft || null,
            pd: dp.pd || null,
            doctorName: data.doctorName || null,
            partyName: data.partyName || null,
            frameName: data.frameName || null,
            estimatedDelivery: data.estimatedDelivery || null,
            specialInstructions: data.specialInstructions || null,
            notes: data.prescriptionNotes || null,
            prescribedBy: data.doctorName || null,
            prescribedAt: data.prescribedAt || new Date().toISOString().split("T")[0],
          });
        }

        // Near prescription
        if (data.prescriptionType.near && data.nearPrescription) {
          const np = data.nearPrescription;
          await tx.insert(prescriptions).values({
            customerId: customer.id,
            shopId,
            organizationId: user.organizationId!,
            prescriptionType: "NEAR",
            rightSphere: np.rightSphere || null,
            rightCylinder: np.rightCylinder || null,
            rightAxis: np.rightAxis || null,
            rightAdd: np.rightAdd || null,
            rightNv: np.rightNv || null,
            caddRight: np.caddRight || null,
            leftSphere: np.leftSphere || null,
            leftCylinder: np.leftCylinder || null,
            leftAxis: np.leftAxis || null,
            leftAdd: np.leftAdd || null,
            leftNv: np.leftNv || null,
            caddLeft: np.caddLeft || null,
            rxNumber: data.rxNumber || null,
            rxCategory: data.rxCategory || "SPECTACLES",
            lensType: data.lensType || null,
            pdRight: np.pdRight || null,
            pdLeft: np.pdLeft || null,
            pd: np.pd || null,
            doctorName: data.doctorName || null,
            partyName: data.partyName || null,
            frameName: data.frameName || null,
            estimatedDelivery: data.estimatedDelivery || null,
            specialInstructions: data.specialInstructions || null,
            notes: data.prescriptionNotes || null,
            prescribedBy: data.doctorName || null,
            prescribedAt: data.prescribedAt || new Date().toISOString().split("T")[0],
          });
        }
      }

      return customer;
    });
    break; // Success
  } catch (txErr: any) {
    const isUniqueViolation =
      txErr?.code === "23505" ||
      (typeof txErr?.message === "string" &&
        (txErr.message.includes("customers_org_reg_id_unique") ||
         txErr.message.includes("unique constraint") ||
         txErr.message.includes("duplicate key value")));

    if (isUniqueViolation && attempts < maxAttempts) {
      console.warn(`[registerPatientVisitAction] Registration ID collision detected, retrying (attempt ${attempts + 1}/${maxAttempts})...`);
      await new Promise((resolve) => setTimeout(resolve, 50 * attempts));
      continue;
    }
    throw txErr;
  }
}

    revalidatePath("/shop/dashboard");
    revalidatePath("/shop/analytics");
    revalidatePath("/shop/customers");

    return {
      success: true,
      message: "Patient registered successfully.",
      data: result,
    };
  } catch (error: any) {
    console.error("Error registering patient:", error);
    return {
      success: false,
      message: error.message || "An error occurred while registering patient.",
    };
  }
}

/**
 * Server Action to register patient AND generate invoice (atoms: customer + prescriptions + invoice + stock decrement).
 */
export async function registerPatientAndInvoiceAction(
  rawData: unknown
): Promise<ActionResponse> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, message: "Unauthorized. Please log in again." };
    }

    const shopId = user.shopId;
    if (!shopId) {
      return { success: false, message: "No active shop associated with your session." };
    }

    // Parse data
    const validation = patientVisitSchema.safeParse(rawData);
    if (!validation.success) {
      const formatted = formatValidationError(validation.error);
      return {
        success: false,
        message: formatted.message,
        errors: formatted.errors,
      };
    }

    const data = validation.data;
    if (!data.invoiceEnabled || !data.invoiceItems || data.invoiceItems.length === 0) {
      return {
        success: false,
        message: "Invoice billing information is required for this action.",
      };
    }

    // Start transaction with concurrency collision retry protection
    let attempts = 0;
    const maxAttempts = 3;
    let result: any;

    while (attempts < maxAttempts) {
      attempts++;
      try {
        result = await db.transaction(async (tx) => {
      let customerId = data.customer.id && isUuid(data.customer.id) ? data.customer.id : undefined;
      let customerRecord: any;

      if (!customerId && data.customer.phone) {
        const matchedOrgCust = await findOrgCustomerByPhoneAndName(
          tx,
          user.organizationId!,
          data.customer.phone,
          data.customer.fullName
        );
        if (matchedOrgCust) {
          customerId = matchedOrgCust.id;
        }
      }

      if (customerId) {
        // Upsert: Update existing Customer details
        const [updatedCustomer] = await tx
          .update(customers)
          .set({
            fullName: data.customer.fullName,
            email: data.customer.email || null,
            phone: data.customer.phone,
            dateOfBirth: data.customer.dateOfBirth || null,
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
            gstin: data.customer.gstin || null,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(customers.id, customerId),
              eq(customers.organizationId, user.organizationId!)
            )
          )
          .returning();

        if (!updatedCustomer) {
          throw new Error("Failed to update existing customer record.");
        }
        customerRecord = updatedCustomer;
      } else {
        // Insert: Generate sequential Registration ID and insert new Customer
        const registrationId = await generateRegistrationId(shopId, tx);
        const [newCustomer] = await tx
          .insert(customers)
          .values({
            shopId,
            organizationId: user.organizationId!,
            registrationId,
            fullName: data.customer.fullName,
            email: data.customer.email || null,
            phone: data.customer.phone,
            dateOfBirth: data.customer.dateOfBirth || null,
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
            gstin: data.customer.gstin || null,
          })
          .returning();
        customerRecord = newCustomer;
        customerId = newCustomer.id;
      }

      const invoiceTimestamp = safeParseDate(data.invoiceDate) || new Date();
      const invoiceDateStr = safeToISODate(invoiceTimestamp) || new Date().toISOString().split("T")[0];

      const nowMs = Date.now();
      const rxCreatedAt = invoiceTimestamp.getTime() <= nowMs ? invoiceTimestamp : new Date();
      const rxDateStr = safeToISODate(data.prescribedAt) || (invoiceTimestamp.getTime() <= nowMs ? invoiceDateStr : new Date().toISOString().split("T")[0]);

      // 3. Save Prescriptions if enabled
      if (data.prescriptionEnabled) {
        if (data.prescriptionType.distance && data.distancePrescription) {
          const dp = sanitizePrescriptionRow(data.distancePrescription);
          if (dp) {
            await tx.insert(prescriptions).values({
              customerId: customerRecord.id,
              shopId,
              organizationId: user.organizationId!,
              prescriptionType: "DISTANCE",
              rightSphere: dp.rightSphere,
              rightCylinder: dp.rightCylinder,
              rightAxis: dp.rightAxis,
              rightAdd: dp.rightAdd,
              rightNv: dp.rightNv,
              caddRight: dp.caddRight,
              leftSphere: dp.leftSphere,
              leftCylinder: dp.leftCylinder,
              leftAxis: dp.leftAxis,
              leftAdd: dp.leftAdd,
              leftNv: dp.leftNv,
              caddLeft: dp.caddLeft,
              rxNumber: data.rxNumber || null,
              rxCategory: data.rxCategory || "SPECTACLES",
              lensType: data.lensType || null,
              pdRight: dp.pdRight,
              pdLeft: dp.pdLeft,
              pd: dp.pd,
              doctorName: data.doctorName || null,
              partyName: data.partyName || null,
              frameName: data.frameName || null,
              estimatedDelivery: safeToISODate(data.estimatedDelivery),
              specialInstructions: data.specialInstructions || null,
              notes: data.prescriptionNotes || null,
              prescribedBy: data.doctorName || null,
              prescribedAt: rxDateStr,
              createdAt: rxCreatedAt,
              updatedAt: rxCreatedAt,
            });
          }
        }

        if (data.prescriptionType.near && data.nearPrescription) {
          const np = sanitizePrescriptionRow(data.nearPrescription);
          if (np) {
            await tx.insert(prescriptions).values({
              customerId: customerRecord.id,
              shopId,
              organizationId: user.organizationId!,
              prescriptionType: "NEAR",
              rightSphere: np.rightSphere,
              rightCylinder: np.rightCylinder,
              rightAxis: np.rightAxis,
              rightAdd: np.rightAdd,
              rightNv: np.rightNv,
              caddRight: np.caddRight,
              leftSphere: np.leftSphere,
              leftCylinder: np.leftCylinder,
              leftAxis: np.leftAxis,
              leftAdd: np.leftAdd,
              leftNv: np.leftNv,
              caddLeft: np.caddLeft,
              rxNumber: data.rxNumber || null,
              rxCategory: data.rxCategory || "SPECTACLES",
              lensType: data.lensType || null,
              pdRight: np.pdRight,
              pdLeft: np.pdLeft,
              pd: np.pd,
              doctorName: data.doctorName || null,
              partyName: data.partyName || null,
              frameName: data.frameName || null,
              estimatedDelivery: safeToISODate(data.estimatedDelivery),
              specialInstructions: data.specialInstructions || null,
              notes: data.prescriptionNotes || null,
              prescribedBy: data.doctorName || null,
              prescribedAt: rxDateStr,
              createdAt: rxCreatedAt,
              updatedAt: rxCreatedAt,
            });
          }
        }
      }

      // 4. Calculate Invoice Totals
      const subtotalVal = data.invoiceItems!.reduce(
        (sum, item) => sum + item.quantity * item.unitPrice,
        0
      );
      const discountVal = data.invoiceItems!.reduce(
        (sum, item) => sum + (item.discountAmount || 0),
        0
      );
      const taxVal = data.invoiceItems!.reduce(
        (sum, item) => sum + (item.cgstAmount || 0) + (item.sgstAmount || 0) + (item.igstAmount || 0),
        0
      );
      const totalVal = subtotalVal - discountVal + taxVal;

      const invoiceNumber = await generateInvoiceNumber(shopId, tx);

      // Compute estimated delivery date and fulfillment status based on deliveryDays
      let estimatedDeliveryDate: Date | null = null;
      let fulfillmentStatus: "DELIVERED" | "PROCESSING" = "DELIVERED";

      if (data.deliveryDays > 0) {
        const targetDate = new Date(invoiceTimestamp.getTime() + data.deliveryDays * 86400000);
        estimatedDeliveryDate = isNaN(targetDate.getTime()) ? invoiceTimestamp : targetDate;
        fulfillmentStatus = "PROCESSING";
      } else {
        estimatedDeliveryDate = invoiceTimestamp;
        fulfillmentStatus = "DELIVERED";
      }

      // 5. Handle Store Credit application if applicable
      const requestedCredit = data.creditApplied || 0;
      let actualCreditApplied = 0;

      if (requestedCredit > 0) {
        const [currentCust] = await tx
          .select({ storeCredit: customers.storeCredit })
          .from(customers)
          .where(eq(customers.id, customerRecord.id))
          .limit(1);

        const prevCredit = parseFloat(currentCust?.storeCredit || "0");
        actualCreditApplied = Math.min(prevCredit, requestedCredit);
        const newCredit = Math.max(0, prevCredit - actualCreditApplied);

        await tx
          .update(customers)
          .set({
            storeCredit: newCredit.toFixed(2),
            updatedAt: new Date(),
          })
          .where(eq(customers.id, customerRecord.id));

        await tx.insert(customerCreditLedger).values({
          customerId: customerRecord.id,
          shopId,
          organizationId: user.organizationId!,
          transactionType: "CREDIT_REDEEMED",
          amount: actualCreditApplied.toFixed(2),
          balanceBefore: prevCredit.toFixed(2),
          balanceAfter: newCredit.toFixed(2),
          referenceType: "INVOICE",
          referenceNumber: invoiceNumber,
          notes: `Applied store credit to invoice #${invoiceNumber}`,
          performedBy: user.id,
          createdAt: invoiceTimestamp,
        });
      }

      // 6. Create Invoice
      const [invoice] = await tx
        .insert(invoices)
        .values({
          shopId,
          organizationId: user.organizationId!,
          customerId: customerRecord.id,
          invoiceNumber,
          subtotal: subtotalVal.toFixed(2),
          discount: discountVal.toFixed(2),
          discountPercent: subtotalVal > 0 ? ((discountVal / subtotalVal) * 100).toFixed(2) : "0.00",
          tax: taxVal.toFixed(2),
          taxPercent: (subtotalVal - discountVal) > 0 ? ((taxVal / (subtotalVal - discountVal)) * 100).toFixed(2) : "0.00",
          total: totalVal.toFixed(2),
          creditApplied: actualCreditApplied.toFixed(2),
          status: (data.balanceDue || 0) > 0 ? "PENDING" : "PAID",
          paymentMethod: data.paymentMethod,
          fulfillmentStatus,
          estimatedDelivery: safeToISODate(estimatedDeliveryDate),
          amountPaid: Number(data.amountPaid || 0).toFixed(2),
          balanceDue: Number(data.balanceDue || 0).toFixed(2),
          notes: data.notes || null,
          specialInstructions: data.specialInstructions || null,
          soldBy: data.soldBy || null,
          createdAt: invoiceTimestamp,
          updatedAt: invoiceTimestamp,
        })
        .returning();

      // Always generate an Order Form (Receipt) for every booked order
      const receiptNumber = await generateReceiptNumber(shopId, tx);
      const [receiptRecord] = await tx
        .insert(receipts)
        .values({
          shopId,
          organizationId: user.organizationId!,
          invoiceId: invoice.id,
          receiptNumber,
          amountPaid: Number(data.amountPaid || 0).toFixed(2),
          balanceDue: Number(data.balanceDue || 0).toFixed(2),
          paymentMethod: data.paymentMethod,
          transactionId: data.paymentMethod === "UPI" || data.paymentMethod === "BANK_TRANSFER"
            ? `${Math.floor(10000 + Math.random() * 90000)}-PRECISION-X${Math.floor(100 + Math.random() * 899)}`
            : null,
          createdAt: invoiceTimestamp,
          updatedAt: invoiceTimestamp,
        })
        .returning();
      const receiptId = receiptRecord.id;

      // Create Order linking invoice and receipt (Order Form)
      const orderNumber = await generateOrderNumber(shopId, tx, invoice.invoiceNumber);
      const [order] = await tx
        .insert(orders)
        .values({
          shopId,
          organizationId: user.organizationId!,
          customerId: customerRecord.id,
          invoiceId: invoice.id,
          receiptId: receiptId,
          orderNumber,
          createdAt: invoiceTimestamp,
          updatedAt: invoiceTimestamp,
        })
        .returning();

      // 6. Create Invoice Line Items and Decrement Inventory Stock (with Custom Product Auto-Ingestion)
      for (const item of data.invoiceItems!) {
        const itemSubtotal = item.quantity * item.unitPrice;
        let validInventoryId = item.inventoryId && isUuid(item.inventoryId) ? item.inventoryId : null;

        if (validInventoryId) {
          // Decrement stock atomically for existing catalog product
          const [invItem] = await tx
            .select({
              id: inventory.id,
              quantity: inventory.quantity,
              name: inventory.name,
              productName: inventory.productName,
            })
            .from(inventory)
            .where(
              and(
                eq(inventory.id, validInventoryId),
                eq(inventory.organizationId, user.organizationId!)
              )
            )
            .limit(1);

          if (invItem && invItem.quantity < item.quantity) {
            const isAllowed = await resolveNegativeStockPermission(
              validInventoryId,
              user.organizationId!
            );
            if (!isAllowed) {
              throw new Error(
                `Out of stock: "${invItem.productName || invItem.name}" has only ${invItem.quantity} unit(s) available and negative inventory is disabled.`
              );
            }
          }

          await decrementInventoryStock(
            validInventoryId,
            user.organizationId!,
            item.quantity,
            tx,
            "SALE_INVOICE",
            invoice.invoiceNumber,
            customerRecord.fullName,
            user.id,
            invoiceTimestamp
          );
        } else {
          // Auto-ingest custom on-demand item into inventory with initial negative stock (-quantity) and allowNegativeStock = true
          validInventoryId = await ingestCustomProductToInventory(
            {
              shopId,
              organizationId: user.organizationId!,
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
              invoiceNumber: invoice.invoiceNumber,
              customerName: customerRecord.fullName,
              userId: user.id,
              createdAt: invoiceTimestamp,
            },
            tx
          );
        }

        await tx.insert(invoiceItems).values({
          invoiceId: invoice.id,
          inventoryId: validInventoryId,
          shopId,
          organizationId: user.organizationId!,
          description: item.description,
          quantity: item.quantity,
          unitPrice: Number(item.unitPrice).toFixed(2),
          subtotal: Number(itemSubtotal).toFixed(2),
          discountPercent: Number(item.discountPercent || 0).toFixed(2),
          discountAmount: Number(item.discountAmount || 0).toFixed(2),
          cgstPercent: Number(item.cgstPercent || 0).toFixed(2),
          cgstAmount: Number(item.cgstAmount || 0).toFixed(2),
          sgstPercent: Number(item.sgstPercent || 0).toFixed(2),
          sgstAmount: Number(item.sgstAmount || 0).toFixed(2),
          igstPercent: Number(item.igstPercent || 0).toFixed(2),
          igstAmount: Number(item.igstAmount || 0).toFixed(2),
          createdAt: invoiceTimestamp,
        });
      }

      return { customer: customerRecord, invoice, order, receipt: receiptRecord };
    });
    break; // Successfully completed transaction
  } catch (txErr: any) {
    const isUniqueViolation =
      txErr?.code === "23505" ||
      (typeof txErr?.message === "string" &&
        (txErr.message.includes("invoices_org_invoice_num_unique") ||
         txErr.message.includes("customers_org_reg_id_unique") ||
         txErr.message.includes("unique constraint") ||
         txErr.message.includes("duplicate key value")));

    if (isUniqueViolation && attempts < maxAttempts) {
      console.warn(`[registerPatientAndInvoiceAction] Concurrency unique constraint detected, retrying (attempt ${attempts + 1}/${maxAttempts})...`);
      await new Promise((resolve) => setTimeout(resolve, 50 * attempts));
      continue;
    }
    throw txErr;
  }
}

    revalidatePath("/shop/dashboard");
    revalidatePath("/shop/analytics");
    revalidatePath("/shop/customers");
    revalidatePath("/shop/invoices");
    revalidatePath("/shop/inventory");

    // Fire-and-forget Email Trigger for INVOICE_CREATED
    if (result.customer && result.customer.email) {
      fireEmailTrigger(
        user.organizationId!,
        shopId,
        "INVOICE_CREATED",
        {
          customer_name: result.customer.fullName,
          customer_email: result.customer.email,
          customer_phone: result.customer.phone || "",
          invoice_number: result.invoice.invoiceNumber,
          total: `₹${result.invoice.total}`,
          balance_due: `₹${result.invoice.balanceDue}`,
          amount_paid: `₹${result.invoice.amountPaid}`,
          payment_method: result.invoice.paymentMethod || "UPI",
          shop_name: "Vision Care Store",
        },
        result.customer.email,
        result.customer.fullName
      ).catch(console.error);
    }

    return {
      success: true,
      message: "Order booked and Order Form generated successfully.",
      data: {
        invoiceId: result.invoice.id,
        invoiceNumber: result.invoice.invoiceNumber,
        receiptId: result.receipt?.id || null,
        receiptNumber: result.receipt?.receiptNumber || null,
        total: result.invoice.total,
        balanceDue: result.invoice.balanceDue,
        invoice: {
          id: result.invoice.id,
          invoiceNumber: result.invoice.invoiceNumber,
        },
        receipt: result.receipt
          ? {
              id: result.receipt.id,
              receiptNumber: result.receipt.receiptNumber,
            }
          : null,
      },
    };
  } catch (error: any) {
    console.error("Error registering patient with invoice:", error);
    return {
      success: false,
      message: error.message || "An error occurred during transaction.",
    };
  }
}

/**
 * Server Action: Get the complete patient profile details (basic info + prescriptions) by customer ID.
 */
export async function getPatientDetailsAction(
  customerId: string
): Promise<ActionResponse> {
  try {
    const user = await getCurrentUser();
    if (!user) return { success: false, message: "Unauthorized." };

    // Fetch customer basic details
    const [customer] = await db
      .select()
      .from(customers)
      .where(
        and(
          eq(customers.id, customerId),
          eq(customers.organizationId, user.organizationId!)
        )
      )
      .limit(1);

    if (!customer) return { success: false, message: "Patient not found." };

    // Fetch patient prescriptions
    const patientPrescriptions = await db
      .select()
      .from(prescriptions)
      .where(
        and(
          eq(prescriptions.customerId, customerId),
          eq(prescriptions.organizationId, user.organizationId!)
        )
      )
      .orderBy(sql`created_at DESC`);

    // Extract distance and near prescriptions
    const distancePrescription =
      patientPrescriptions.find((p) => p.prescriptionType === "DISTANCE") ||
      null;
    const nearPrescription =
      patientPrescriptions.find((p) => p.prescriptionType === "NEAR") ||
      null;

    return {
      success: true,
      message: "Success",
      data: {
        customer,
        distancePrescription,
        nearPrescription,
        prescriptions: patientPrescriptions,
      },
    };
  } catch (error: any) {
    console.error("Error in getPatientDetailsAction:", error);
    return {
      success: false,
      message: error.message || "Failed to load patient details.",
    };
  }
}

/**
 * Server Action: Get the next available Registration ID for real-time preview on load.
 */
export async function getNextRegistrationIdAction(): Promise<ActionResponse> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, message: "Unauthorized." };
    }
    const shopId = user.shopId;
    if (!shopId) {
      return { success: false, message: "No active shop associated with your session." };
    }
    const nextId = await generateRegistrationId(shopId);
    return { success: true, message: "Success", data: nextId };
  } catch (error: any) {
    return { success: false, message: error.message || "Failed to generate Registration ID." };
  }
}

/**
 * Server Action to update patient details (demographics + clinical prescriptions).
 */
export async function updatePatientAction(
  customerId: string,
  rawData: unknown
): Promise<ActionResponse> {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, message: "Unauthorized. Please log in again." };
    }

    const shopId = user.shopId;
    if (!shopId) {
      return { success: false, message: "No active shop associated with your session." };
    }

    if (!isUuid(customerId)) {
      return { success: false, message: "Invalid customer ID format." };
    }

    // Parse data
    const validation = patientVisitSchema.safeParse(rawData);
    if (!validation.success) {
      const formatted = formatValidationError(validation.error);
      return {
        success: false,
        message: formatted.message,
        errors: formatted.errors,
      };
    }

    const data = validation.data;

    // Start transaction
    await db.transaction(async (tx) => {
      // 1. Update Customer demographics
      await tx
        .update(customers)
        .set({
          fullName: data.customer.fullName,
          email: data.customer.email || null,
          phone: data.customer.phone,
          dateOfBirth: data.customer.dateOfBirth || null,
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
          gstin: data.customer.gstin || null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(customers.id, customerId),
            eq(customers.organizationId, user.organizationId!)
          )
        );

      // 2. Manage Prescriptions (upsert)
      if (data.prescriptionEnabled) {
        // Distance
        if (data.prescriptionType.distance && data.distancePrescription) {
          const dp = data.distancePrescription;
          
          const [existingDist] = await tx
            .select()
            .from(prescriptions)
            .where(
              and(
                eq(prescriptions.customerId, customerId),
                eq(prescriptions.prescriptionType, "DISTANCE"),
                eq(prescriptions.organizationId, user.organizationId!)
              )
            )
            .limit(1);

          if (existingDist) {
            await tx
              .update(prescriptions)
              .set({
                rightSphere: dp.rightSphere || null,
                rightCylinder: dp.rightCylinder || null,
                rightAxis: dp.rightAxis || null,
                rightAdd: dp.rightAdd || null,
                rightNv: dp.rightNv || null,
                caddRight: dp.caddRight || null,
                leftSphere: dp.leftSphere || null,
                leftCylinder: dp.leftCylinder || null,
                leftAxis: dp.leftAxis || null,
                leftAdd: dp.leftAdd || null,
                leftNv: dp.leftNv || null,
                caddLeft: dp.caddLeft || null,
                rxNumber: data.rxNumber || null,
                rxCategory: data.rxCategory || "SPECTACLES",
                lensType: data.lensType || null,
                pdRight: dp.pdRight || null,
                pdLeft: dp.pdLeft || null,
                pd: dp.pd || null,
                doctorName: data.doctorName || null,
                partyName: data.partyName || null,
                frameName: data.frameName || null,
                notes: data.prescriptionNotes || null,
                prescribedBy: data.doctorName || null,
                updatedAt: new Date(),
              })
              .where(eq(prescriptions.id, existingDist.id));
          } else {
            await tx.insert(prescriptions).values({
              customerId,
              shopId,
              organizationId: user.organizationId!,
              prescriptionType: "DISTANCE",
              rightSphere: dp.rightSphere || null,
              rightCylinder: dp.rightCylinder || null,
              rightAxis: dp.rightAxis || null,
              rightAdd: dp.rightAdd || null,
              rightNv: dp.rightNv || null,
              caddRight: dp.caddRight || null,
              leftSphere: dp.leftSphere || null,
              leftCylinder: dp.leftCylinder || null,
              leftAxis: dp.leftAxis || null,
              leftAdd: dp.leftAdd || null,
              leftNv: dp.leftNv || null,
              caddLeft: dp.caddLeft || null,
              rxNumber: data.rxNumber || null,
              rxCategory: data.rxCategory || "SPECTACLES",
              lensType: data.lensType || null,
              pdRight: dp.pdRight || null,
              pdLeft: dp.pdLeft || null,
              pd: dp.pd || null,
              doctorName: data.doctorName || null,
              partyName: data.partyName || null,
              frameName: data.frameName || null,
              notes: data.prescriptionNotes || null,
              prescribedBy: data.doctorName || null,
              prescribedAt: new Date().toISOString().split("T")[0],
            });
          }
        }

        // Near
        if (data.prescriptionType.near && data.nearPrescription) {
          const np = data.nearPrescription;
          
          const [existingNear] = await tx
            .select()
            .from(prescriptions)
            .where(
              and(
                eq(prescriptions.customerId, customerId),
                eq(prescriptions.prescriptionType, "NEAR"),
                eq(prescriptions.organizationId, user.organizationId!)
              )
            )
            .limit(1);

          if (existingNear) {
            await tx
              .update(prescriptions)
              .set({
                rightSphere: np.rightSphere || null,
                rightCylinder: np.rightCylinder || null,
                rightAxis: np.rightAxis || null,
                rightAdd: np.rightAdd || null,
                rightNv: np.rightNv || null,
                caddRight: np.caddRight || null,
                leftSphere: np.leftSphere || null,
                leftCylinder: np.leftCylinder || null,
                leftAxis: np.leftAxis || null,
                leftAdd: np.leftAdd || null,
                leftNv: np.leftNv || null,
                caddLeft: np.caddLeft || null,
                rxNumber: data.rxNumber || null,
                rxCategory: data.rxCategory || "SPECTACLES",
                lensType: data.lensType || null,
                pdRight: np.pdRight || null,
                pdLeft: np.pdLeft || null,
                pd: np.pd || null,
                doctorName: data.doctorName || null,
                partyName: data.partyName || null,
                frameName: data.frameName || null,
                notes: data.prescriptionNotes || null,
                prescribedBy: data.doctorName || null,
                updatedAt: new Date(),
              })
              .where(eq(prescriptions.id, existingNear.id));
          } else {
            await tx.insert(prescriptions).values({
              customerId,
              shopId,
              organizationId: user.organizationId!,
              prescriptionType: "NEAR",
              rightSphere: np.rightSphere || null,
              rightCylinder: np.rightCylinder || null,
              rightAxis: np.rightAxis || null,
              rightAdd: np.rightAdd || null,
              rightNv: np.rightNv || null,
              caddRight: np.caddRight || null,
              leftSphere: np.leftSphere || null,
              leftCylinder: np.leftCylinder || null,
              leftAxis: np.leftAxis || null,
              leftAdd: np.leftAdd || null,
              leftNv: np.leftNv || null,
              caddLeft: np.caddLeft || null,
              rxNumber: data.rxNumber || null,
              rxCategory: data.rxCategory || "SPECTACLES",
              lensType: data.lensType || null,
              pdRight: np.pdRight || null,
              pdLeft: np.pdLeft || null,
              pd: np.pd || null,
              doctorName: data.doctorName || null,
              partyName: data.partyName || null,
              frameName: data.frameName || null,
              notes: data.prescriptionNotes || null,
              prescribedBy: data.doctorName || null,
              prescribedAt: new Date().toISOString().split("T")[0],
            });
          }
        }
      }
    });

    revalidatePath("/shop/dashboard");
    revalidatePath("/shop/analytics");
    revalidatePath("/shop/customers");
    revalidatePath(`/shop/customers/${customerId}`);

    return {
      success: true,
      message: "Patient profile updated successfully.",
    };
  } catch (error: any) {
    console.error("Error in updatePatientAction:", error);
    return {
      success: false,
      message: error.message || "Failed to update patient profile.",
    };
  }
}

/**
 * Server action to fetch clinical suggestions (Referred By & Prescribed By Doctors).
 */
export async function getClinicalSuggestionsAction(): Promise<{
  success: boolean;
  referredByList: string[];
  doctorNameList: string[];
}> {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId) {
      return { success: false, referredByList: [], doctorNameList: [] };
    }

    const { getClinicalSuggestions } = await import("@/services/customer.service");
    const data = await getClinicalSuggestions(user.organizationId);

    return {
      success: true,
      ...data,
    };
  } catch (error) {
    console.error("Error in getClinicalSuggestionsAction:", error);
    return { success: false, referredByList: [], doctorNameList: [] };
  }
}

/**
 * Server action to save a new optical prescription for an existing patient.
 */
export async function savePatientPrescriptionAction(payload: {
  customerId: string;
  doctorName?: string;
  prescribedAt?: string;
  prescriptionNotes?: string;
  partyName?: string;
  frameName?: string;
  lensType?: string;
  rxNumber?: string;
  rxCategory?: string;
  distanceEnabled: boolean;
  nearEnabled: boolean;
  distancePrescription?: {
    rightSphere?: string;
    rightCylinder?: string;
    rightAxis?: string;
    rightAdd?: string;
    rightNv?: string;
    caddRight?: string;
    leftSphere?: string;
    leftCylinder?: string;
    leftAxis?: string;
    leftAdd?: string;
    leftNv?: string;
    caddLeft?: string;
    pdRight?: string;
    pdLeft?: string;
    pd?: string;
  };
  nearPrescription?: {
    rightSphere?: string;
    rightCylinder?: string;
    rightAxis?: string;
    rightAdd?: string;
    rightNv?: string;
    caddRight?: string;
    leftSphere?: string;
    leftCylinder?: string;
    leftAxis?: string;
    leftAdd?: string;
    leftNv?: string;
    caddLeft?: string;
    pdRight?: string;
    pdLeft?: string;
    pd?: string;
  };
}): Promise<ActionResponse> {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId) {
      return { success: false, message: "Unauthorized." };
    }

    const shopId = user.shopId;
    if (!shopId) {
      return { success: false, message: "No shop associated with your session." };
    }

    const {
      customerId,
      distanceEnabled,
      nearEnabled,
      distancePrescription,
      nearPrescription,
      doctorName,
      prescribedAt,
      prescriptionNotes,
      partyName,
      frameName,
      lensType,
      rxNumber,
      rxCategory,
    } = payload;

    if (!customerId) {
      return { success: false, message: "Invalid customer ID." };
    }

    if (!distanceEnabled && !nearEnabled) {
      return { success: false, message: "Please enable at least Distance Vision or Near Vision prescription." };
    }

    const pDate = prescribedAt || new Date().toISOString().split("T")[0];

    await db.transaction(async (tx) => {
      if (distanceEnabled && distancePrescription) {
        const dp = distancePrescription;
        await tx.insert(prescriptions).values({
          customerId,
          shopId,
          organizationId: user.organizationId!,
          prescriptionType: "DISTANCE",
          rightSphere: dp.rightSphere || null,
          rightCylinder: dp.rightCylinder || null,
          rightAxis: dp.rightAxis || null,
          rightAdd: dp.rightAdd || null,
          rightNv: dp.rightNv || null,
          caddRight: dp.caddRight || null,
          leftSphere: dp.leftSphere || null,
          leftCylinder: dp.leftCylinder || null,
          leftAxis: dp.leftAxis || null,
          leftAdd: dp.leftAdd || null,
          leftNv: dp.leftNv || null,
          caddLeft: dp.caddLeft || null,
          pdRight: dp.pdRight || null,
          pdLeft: dp.pdLeft || null,
          pd: dp.pd || null,
          doctorName: doctorName || null,
          partyName: partyName || null,
          frameName: frameName || null,
          notes: prescriptionNotes || null,
          lensType: lensType || prescriptionNotes || null,
          rxNumber: rxNumber || null,
          rxCategory: rxCategory || "SPECTACLES",
          prescribedBy: doctorName || null,
          prescribedAt: pDate,
        });
      }

      if (nearEnabled && nearPrescription) {
        const np = nearPrescription;
        await tx.insert(prescriptions).values({
          customerId,
          shopId,
          organizationId: user.organizationId!,
          prescriptionType: "NEAR",
          rightSphere: np.rightSphere || null,
          rightCylinder: np.rightCylinder || null,
          rightAxis: np.rightAxis || null,
          rightAdd: np.rightAdd || null,
          rightNv: np.rightNv || null,
          caddRight: np.caddRight || null,
          leftSphere: np.leftSphere || null,
          leftCylinder: np.leftCylinder || null,
          leftAxis: np.leftAxis || null,
          leftAdd: np.leftAdd || null,
          leftNv: np.leftNv || null,
          caddLeft: np.caddLeft || null,
          pdRight: np.pdRight || null,
          pdLeft: np.pdLeft || null,
          pd: np.pd || null,
          doctorName: doctorName || null,
          partyName: partyName || null,
          frameName: frameName || null,
          notes: prescriptionNotes || null,
          lensType: lensType || prescriptionNotes || null,
          rxNumber: rxNumber || null,
          rxCategory: rxCategory || "SPECTACLES",
          prescribedBy: doctorName || null,
          prescribedAt: pDate,
        });
      }
    });

    revalidatePath(`/shop/customers/${customerId}`);
    revalidatePath(`/shop/customers`);
    revalidatePath(`/shop/prescriptions`);

    return {
      success: true,
      message: "Optical prescription recorded successfully.",
    };
  } catch (error: any) {
    console.error("Error saving patient prescription:", error);
    return {
      success: false,
      message: error.message || "Failed to save prescription.",
    };
  }
}

