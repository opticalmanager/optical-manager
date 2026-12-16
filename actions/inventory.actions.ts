"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/services/auth.service";
import {
  frameItemSchema,
  editFrameItemSchema,
  sunglassItemSchema,
  editSunglassItemSchema,
  lensItemSchema,
  editLensItemSchema,
  contactLensItemSchema,
  editContactLensItemSchema,
  accessoryItemSchema,
  editAccessoryItemSchema,
  generalItemSchema,
  FormState
} from "@/utils/validators";
import { db } from "@/lib/drizzle";
import { inventory, frameDetails, lensDetails, contactLensDetails, accessoryDetails, sunglassDetails } from "@/db/schema";
import { ensureUniqueShopSku } from "@/services/sku.service";
import { allocateNextBarcodeCodes, isCodeUsedInOrganization, syncBarcodeSeriesCountersFromCodes } from "@/services/barcode-series.service";
import { formatBarcodeCode, normalizeBarcodeCategoryKey, DEFAULT_BARCODE_SERIES_CONFIG } from "@/utils/barcode-series";
import { deleteProductImage } from "@/lib/supabase/storage";
import { eq, and, sql } from "drizzle-orm";
import { recordStockMovement, checkProductCodeExists } from "@/services/inventory.service";
import { resolveAuthorizedInventoryShop } from "@/lib/tenant-guard";


function formatInventoryValidationError(error: any): { success: false; message: string; errors: Record<string, string[]> } {
  const fieldErrors: Record<string, string[]> = {};
  const messages: string[] = [];
  error.errors.forEach((err: any) => {
    const path = err.path.join(".");
    if (!fieldErrors[path]) fieldErrors[path] = [];
    fieldErrors[path].push(err.message);
    messages.push(`${path}: ${err.message}`);
  });
  return {
    success: false,
    message: messages.length > 0 ? `Validation failed: ${messages.slice(0, 3).join("; ")}` : "Validation failed. Please check the inputs.",
    errors: fieldErrors,
  };
}

/**
 * Creates a new Frame inventory item along with its specific frame details.
 * Performed within an atomic transaction.
 */
async function resolveInventoryCanonicalCode(params: {
  organizationId: string;
  shopId: string;
  category: string;
  productCode?: string | null;
  brand?: string | null;
  modelNumber?: string | null;
  colorCode?: string | null;
}): Promise<string> {
  const custom = params.productCode?.trim().toUpperCase();
  if (custom) {
    await syncBarcodeSeriesCountersFromCodes({
      organizationId: params.organizationId,
      shopId: params.shopId,
      entries: [{ code: custom, category: params.category }],
    });
    return custom;
  }

  const [allocated] = await allocateNextBarcodeCodes({
    organizationId: params.organizationId,
    shopId: params.shopId,
    categories: [params.category],
    forceSeries: true,
  });
  if (allocated) {
    return await ensureUniqueShopSku(params.shopId, allocated, params.organizationId);
  }

  const catKey = normalizeBarcodeCategoryKey(params.category);
  const defRule = DEFAULT_BARCODE_SERIES_CONFIG.categories[catKey];
  return await ensureUniqueShopSku(
    params.shopId,
    formatBarcodeCode(defRule, 1),
    params.organizationId
  );
}

async function checkOrgUniqueProductCode(
  organizationId: string,
  productCode?: string | null,
  excludeItemId?: string,
  previousCode?: string | null
): Promise<boolean> {
  const clean = (productCode || "").trim().toUpperCase();
  if (!clean) return false;
  if (excludeItemId && previousCode && clean === previousCode.trim().toUpperCase()) {
    return false;
  }
  if (!excludeItemId) {
    return await isCodeUsedInOrganization(organizationId, clean);
  }
  return await checkProductCodeExists(organizationId, clean, excludeItemId, false);
}

export async function createFrameItemAction(
  prevState: FormState,
  formData: FormData | any
): Promise<FormState> {
  try {
    const user = await getCurrentUser();
    if (!user || !user.shopId || !user.organizationId) {
      return { success: false, message: "Unauthorized or missing session details." };
    }

    // Support both direct object pass or standard FormData
    const rawData = formData instanceof FormData 
      ? Object.fromEntries(formData.entries())
      : formData;

    // Validate request fields
    const validatedFields = frameItemSchema.safeParse(rawData);
    if (!validatedFields.success) {
      return formatInventoryValidationError(validatedFields.error);
    }

    const data = validatedFields.data;

    // Verify productCode uniqueness organization-wide across all stores
    if (data.productCode) {
      const codeExists = await checkOrgUniqueProductCode(user.organizationId!, data.productCode);
      if (codeExists) {
        return {
          success: false,
          message: "Code already exists in your organization. Please choose a unique product code.",
          errors: { productCode: ["Code already exists"] },
        };
      }
    }

    const canonicalCode = await resolveInventoryCanonicalCode({
      organizationId: user.organizationId!,
      shopId: user.shopId!,
      category: "FRAME",
      productCode: data.productCode,
      brand: data.brand,
      modelNumber: data.modelNumber,
      colorCode: data.colorCode,
    });

    // Execute atomic transaction
    await db.transaction(async (tx) => {
      // 1. Create base inventory item record
      const [newInv] = await tx
        .insert(inventory)
        .values({
          shopId: user.shopId!,
          organizationId: user.organizationId!,
          name: data.productName || data.name || canonicalCode,
          productName: data.productName,
          productCode: canonicalCode,
          category: "FRAME",
          brand: data.brand || null,
          model: data.modelNumber || null,
          sku: canonicalCode,
          price: data.price.toString(),
          costPrice: data.costPrice ? data.costPrice.toString() : "0.00",
          quantity: data.quantity,
          minQuantity: data.minQuantity,
          allowNegativeStock: data.allowNegativeStock !== undefined ? data.allowNegativeStock : null,
          isActive: true,
          
          // Shared additions
          imageUrl: data.imageUrl || null,
          hsnCode: data.hsnCode || null,
          cgstPercent: data.cgstPercent.toString(),
          sgstPercent: data.sgstPercent.toString(),
          igstPercent: data.igstPercent.toString(),
          vendorName: data.vendorName || null,
          rackLocation: data.rackLocation || null,
          requiresExpiryTracking: data.requiresExpiryTracking,
          batchNumber: data.requiresExpiryTracking ? (data.batchNumber || null) : null,
          expiryDate: data.requiresExpiryTracking ? (data.expiryDate || null) : null,
          purchaseInvoiceNo: data.purchaseInvoiceNo || null,
          inwardDate: data.inwardDate || null,
        })
        .returning();

      // 2. Create detailed frame parameters mapping
      await tx.insert(frameDetails).values({
        inventoryId: newInv.id,
        modelNumber: data.modelNumber || null,
        colorCode: data.colorCode || null,
        size: data.size || null,
        material: data.material || null,
        frameShape: data.frameShape || null,
        targetDemographic: data.targetDemographic || null,
      });

      // 3. Log initial stock movement
      await recordStockMovement({
        inventoryId: newInv.id,
        shopId: user.shopId!,
        organizationId: user.organizationId!,
        movementType: "INITIAL",
        quantityChange: data.quantity,
        balanceAfter: data.quantity,
        referenceType: "INITIAL_STOCK",
        referenceNumber: data.purchaseInvoiceNo || "Initial stock",
        vendorParty: data.vendorName || null,
        costPriceAtTime: data.costPrice ? data.costPrice.toString() : "0.00",
        notes: "Initial inventory setup.",
        performedBy: user.id,
      }, tx);
    });

    revalidatePath("/shop/inventory");
    return { success: true, message: "Frame item record saved successfully." };
  } catch (error: any) {
    console.error("Error creating frame inventory item:", error);
    return {
      success: false,
      message: error.message || "An unexpected error occurred while saving.",
    };
  }
}

/**
 * Updates an existing Frame inventory item record.
 */
export async function updateFrameItemAction(
  itemId: string,
  prevState: FormState,
  formData: FormData | any
): Promise<FormState> {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId) {
      return { success: false, message: "Unauthorized or missing session details." };
    }

    // Support both direct object pass or standard FormData
    const rawData = formData instanceof FormData 
      ? Object.fromEntries(formData.entries())
      : formData;

    const validatedFields = editFrameItemSchema.safeParse(rawData);
    if (!validatedFields.success) {
      return formatInventoryValidationError(validatedFields.error);
    }

    const data = validatedFields.data;

    // Check if item exists and belongs to the organization
    const [existing] = await db
      .select({ id: inventory.id, shopId: inventory.shopId, productCode: inventory.productCode })
      .from(inventory)
      .where(
        and(
          eq(inventory.id, itemId),
          eq(inventory.organizationId, user.organizationId)
        )
      )
      .limit(1);

    if (!existing) {
      return { success: false, message: "Item not found or unauthorized access." };
    }

    await resolveAuthorizedInventoryShop(user, existing.shopId);

    // Verify productCode uniqueness organization-wide across all stores
    if (data.productCode) {
      const codeExists = await checkOrgUniqueProductCode(
        user.organizationId!,
        data.productCode,
        itemId,
        existing.productCode
      );
      if (codeExists) {
        return {
          success: false,
          message: "Code already exists in your organization. Please choose a unique product code.",
          errors: { productCode: ["Code already exists"] },
        };
      }
    }

    // Execute atomic transaction to update base and child tables
    await db.transaction(async (tx) => {
      // 1. Update base inventory
      const [updatedInv] = await tx
        .update(inventory)
        .set({
          name: data.productName || data.name || "Item",
          productName: data.productName,
          productCode: data.productCode,
          sku: data.productCode || undefined,
          brand: data.brand || null,
          model: data.modelNumber || null,
          price: data.price.toString(),
          costPrice: data.costPrice ? data.costPrice.toString() : "0.00",
          // Increment stock atomically
          quantity: sql`${inventory.quantity} + ${data.addStockQuantity}`,
          minQuantity: data.minQuantity,
          allowNegativeStock: data.allowNegativeStock !== undefined ? data.allowNegativeStock : null,
          imageUrl: data.imageUrl || null,
          hsnCode: data.hsnCode || null,
          cgstPercent: data.cgstPercent.toString(),
          sgstPercent: data.sgstPercent.toString(),
          igstPercent: data.igstPercent.toString(),
          vendorName: data.vendorName || null,
          rackLocation: data.rackLocation || null,
          requiresExpiryTracking: data.requiresExpiryTracking,
          batchNumber: data.requiresExpiryTracking ? (data.batchNumber || null) : null,
          expiryDate: data.requiresExpiryTracking ? (data.expiryDate || null) : null,
          purchaseInvoiceNo: data.purchaseInvoiceNo || null,
          inwardDate: data.inwardDate || null,
          updatedAt: new Date(),
        })
        .where(eq(inventory.id, itemId))
        .returning();

      // 2. Update frame specific details
      await tx
        .update(frameDetails)
        .set({
          modelNumber: data.modelNumber || null,
          colorCode: data.colorCode || null,
          size: data.size || null,
          material: data.material || null,
          frameShape: data.frameShape || null,
          targetDemographic: data.targetDemographic || null,
          updatedAt: new Date(),
        })
        .where(eq(frameDetails.inventoryId, itemId));

      // 3. Log stock movement if quantity was added
      if (data.addStockQuantity > 0 && updatedInv) {
        await recordStockMovement({
          inventoryId: updatedInv.id,
          shopId: updatedInv.shopId,
          organizationId: updatedInv.organizationId,
          movementType: "STOCK_IN",
          quantityChange: data.addStockQuantity,
          balanceAfter: updatedInv.quantity,
          referenceType: "PURCHASE_INVOICE",
          referenceNumber: data.purchaseInvoiceNo || null,
          vendorParty: data.vendorName || null,
          costPriceAtTime: data.costPrice ? data.costPrice.toString() : "0.00",
          notes: "Stock added via edit form.",
          performedBy: user.id,
        }, tx);
      }
    });

    revalidatePath("/shop/inventory");
    return { success: true, message: "Frame item record updated successfully." };
  } catch (error: any) {
    console.error("Error updating frame inventory item:", error);
    return {
      success: false,
      message: error.message || "An unexpected error occurred while saving updates.",
    };
  }
}

/**
 * Deletes an inventory item and cleans up its assets from storage if present.
 */
export async function deleteInventoryItemAction(itemId: string): Promise<{
  success: boolean;
  message: string;
}> {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId) {
      return { success: false, message: "Unauthorized request." };
    }

    // Verify ownership and fetch image URL
    const [item] = await db
      .select({ imageUrl: inventory.imageUrl, shopId: inventory.shopId })
      .from(inventory)
      .where(
        and(
          eq(inventory.id, itemId),
          eq(inventory.organizationId, user.organizationId)
        )
      )
      .limit(1);

    if (!item) {
      return { success: false, message: "Item not found or unauthorized access." };
    }

    await resolveAuthorizedInventoryShop(user, item.shopId);

    // Cleanup Supabase Storage file
    if (item.imageUrl) {
      await deleteProductImage(item.imageUrl);
    }

    // Delete base item (cascade triggers deletion on frame_details)
    await db.delete(inventory).where(eq(inventory.id, itemId));

    revalidatePath("/shop/inventory");
    return { success: true, message: "Item deleted successfully." };
  } catch (error: any) {
    console.error("Error deleting inventory item:", error);
    return {
      success: false,
      message: error.message || "Failed to delete item from inventory.",
    };
  }
}

/**
 * Creates a new Lens inventory item along with its specific lens details.
 */
export async function createLensItemAction(
  prevState: FormState,
  formData: FormData | any
): Promise<FormState> {
  try {
    const user = await getCurrentUser();
    if (!user || !user.shopId || !user.organizationId) {
      return { success: false, message: "Unauthorized or missing session details." };
    }

    const rawData = formData instanceof FormData 
      ? Object.fromEntries(formData.entries())
      : formData;

    const booleanFields = [
      "requiresExpiryTracking",
      "isUncoated",
      "isAntiReflective",
      "isBlueControl",
      "isTinted",
      "isPolarized",
      "isHardCoat",
      "isPhotochromic"
    ];
    booleanFields.forEach((field) => {
      if (typeof rawData[field] === "string") {
        rawData[field] = rawData[field] === "true" || rawData[field] === "on";
      }
    });

    const validatedFields = lensItemSchema.safeParse(rawData);
    if (!validatedFields.success) {
      return formatInventoryValidationError(validatedFields.error);
    }

    const data = validatedFields.data;

    // Verify productCode uniqueness organization-wide across all stores
    if (data.productCode) {
      const codeExists = await checkOrgUniqueProductCode(user.organizationId!, data.productCode);
      if (codeExists) {
        return {
          success: false,
          message: "Code already exists in your organization. Please choose a unique product code.",
          errors: { productCode: ["Code already exists"] },
        };
      }
    }

    const canonicalCode = await resolveInventoryCanonicalCode({
      organizationId: user.organizationId!,
      shopId: user.shopId!,
      category: "LENS",
      productCode: data.productCode,
      brand: data.brand,
    });

    await db.transaction(async (tx) => {
      const [newInv] = await tx
        .insert(inventory)
        .values({
          shopId: user.shopId!,
          organizationId: user.organizationId!,
          name: data.productName || data.name || canonicalCode,
          productName: data.productName,
          productCode: canonicalCode,
          category: "LENS",
          brand: data.brand || null,
          model: null,
          sku: canonicalCode,
          price: data.price.toString(),
          costPrice: data.costPrice ? data.costPrice.toString() : "0.00",
          quantity: data.quantity,
          minQuantity: data.minQuantity,
          allowNegativeStock: data.allowNegativeStock !== undefined ? data.allowNegativeStock : null,
          isActive: true,
          imageUrl: data.imageUrl || null,
          hsnCode: data.hsnCode || null,
          cgstPercent: data.cgstPercent.toString(),
          sgstPercent: data.sgstPercent.toString(),
          igstPercent: data.igstPercent.toString(),
          vendorName: data.vendorName || null,
          rackLocation: data.rackLocation || null,
          requiresExpiryTracking: data.requiresExpiryTracking,
          batchNumber: data.requiresExpiryTracking ? (data.batchNumber || null) : null,
          expiryDate: data.requiresExpiryTracking ? (data.expiryDate || null) : null,
          purchaseInvoiceNo: data.purchaseInvoiceNo || null,
          inwardDate: data.inwardDate || null,
        })
        .returning();

      await tx.insert(lensDetails).values({
        inventoryId: newInv.id,
        design: data.design || null,
        refractiveIndex: data.refractiveIndex || null,
        material: data.material || null,
        blankDiameter: data.blankDiameter,
        stockPower: data.stockPower || null,
        isUncoated: data.isUncoated,
        isAntiReflective: data.isAntiReflective,
        isBlueControl: data.isBlueControl,
        isTinted: data.isTinted,
        isPolarized: data.isPolarized,
        isHardCoat: data.isHardCoat,
        isPhotochromic: data.isPhotochromic,
      });

      // Log initial stock movement
      await recordStockMovement({
        inventoryId: newInv.id,
        shopId: user.shopId!,
        organizationId: user.organizationId!,
        movementType: "INITIAL",
        quantityChange: data.quantity,
        balanceAfter: data.quantity,
        referenceType: "INITIAL_STOCK",
        referenceNumber: data.purchaseInvoiceNo || "Initial stock",
        vendorParty: data.vendorName || null,
        costPriceAtTime: data.costPrice ? data.costPrice.toString() : "0.00",
        notes: "Initial inventory setup.",
        performedBy: user.id,
      }, tx);
    });

    revalidatePath("/shop/inventory");
    return { success: true, message: "Lens item record saved successfully." };
  } catch (error: any) {
    console.error("Error creating lens inventory item:", error);
    return {
      success: false,
      message: error.message || "An unexpected error occurred while saving.",
    };
  }
}

/**
 * Updates an existing Lens inventory item record.
 */
export async function updateLensItemAction(
  itemId: string,
  prevState: FormState,
  formData: FormData | any
): Promise<FormState> {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId) {
      return { success: false, message: "Unauthorized or missing session details." };
    }

    const rawData = formData instanceof FormData 
      ? Object.fromEntries(formData.entries())
      : formData;

    const booleanFields = [
      "requiresExpiryTracking",
      "isUncoated",
      "isAntiReflective",
      "isBlueControl",
      "isTinted",
      "isPolarized",
      "isHardCoat",
      "isPhotochromic"
    ];
    booleanFields.forEach((field) => {
      if (typeof rawData[field] === "string") {
        rawData[field] = rawData[field] === "true" || rawData[field] === "on";
      }
    });

    const validatedFields = editLensItemSchema.safeParse(rawData);
    if (!validatedFields.success) {
      return formatInventoryValidationError(validatedFields.error);
    }

    const data = validatedFields.data;

    const [existing] = await db
      .select({ id: inventory.id, shopId: inventory.shopId, productCode: inventory.productCode })
      .from(inventory)
      .where(
        and(
          eq(inventory.id, itemId),
          eq(inventory.organizationId, user.organizationId)
        )
      )
      .limit(1);

    if (!existing) {
      return { success: false, message: "Item not found or unauthorized access." };
    }

    await resolveAuthorizedInventoryShop(user, existing.shopId);

    // Verify productCode uniqueness organization-wide across all stores
    if (data.productCode) {
      const codeExists = await checkOrgUniqueProductCode(
        user.organizationId!,
        data.productCode,
        itemId,
        existing.productCode
      );
      if (codeExists) {
        return {
          success: false,
          message: "Code already exists in your organization. Please choose a unique product code.",
          errors: { productCode: ["Code already exists"] },
        };
      }
    }

    await db.transaction(async (tx) => {
      const [updatedInv] = await tx
        .update(inventory)
        .set({
          name: data.productName || data.name || "Item",
          productName: data.productName,
          productCode: data.productCode,
          sku: data.productCode || undefined,
          brand: data.brand || null,
          price: data.price.toString(),
          costPrice: data.costPrice ? data.costPrice.toString() : "0.00",
          quantity: sql`${inventory.quantity} + ${data.addStockQuantity}`,
          minQuantity: data.minQuantity,
          allowNegativeStock: data.allowNegativeStock !== undefined ? data.allowNegativeStock : null,
          imageUrl: data.imageUrl || null,
          hsnCode: data.hsnCode || null,
          cgstPercent: data.cgstPercent.toString(),
          sgstPercent: data.sgstPercent.toString(),
          igstPercent: data.igstPercent.toString(),
          vendorName: data.vendorName || null,
          rackLocation: data.rackLocation || null,
          requiresExpiryTracking: data.requiresExpiryTracking,
          batchNumber: data.requiresExpiryTracking ? (data.batchNumber || null) : null,
          expiryDate: data.requiresExpiryTracking ? (data.expiryDate || null) : null,
          purchaseInvoiceNo: data.purchaseInvoiceNo || null,
          inwardDate: data.inwardDate || null,
          updatedAt: new Date(),
        })
        .where(eq(inventory.id, itemId))
        .returning();

      await tx
        .update(lensDetails)
        .set({
          design: data.design || null,
          refractiveIndex: data.refractiveIndex || null,
          material: data.material || null,
          blankDiameter: data.blankDiameter,
          stockPower: data.stockPower || null,
          isUncoated: data.isUncoated,
          isAntiReflective: data.isAntiReflective,
          isBlueControl: data.isBlueControl,
          isTinted: data.isTinted,
          isPolarized: data.isPolarized,
          isHardCoat: data.isHardCoat,
          isPhotochromic: data.isPhotochromic,
          updatedAt: new Date(),
        })
        .where(eq(lensDetails.inventoryId, itemId));

      // Log stock movement if quantity was added
      if (data.addStockQuantity > 0 && updatedInv) {
        await recordStockMovement({
          inventoryId: updatedInv.id,
          shopId: updatedInv.shopId,
          organizationId: updatedInv.organizationId,
          movementType: "STOCK_IN",
          quantityChange: data.addStockQuantity,
          balanceAfter: updatedInv.quantity,
          referenceType: "PURCHASE_INVOICE",
          referenceNumber: data.purchaseInvoiceNo || null,
          vendorParty: data.vendorName || null,
          costPriceAtTime: data.costPrice ? data.costPrice.toString() : "0.00",
          notes: "Stock added via edit form.",
          performedBy: user.id,
        }, tx);
      }
    });

    revalidatePath("/shop/inventory");
    return { success: true, message: "Lens item record updated successfully." };
  } catch (error: any) {
    console.error("Error updating lens inventory item:", error);
    return {
      success: false,
      message: error.message || "An unexpected error occurred while saving updates.",
    };
  }
}

/**
 * Creates a new Contact Lens inventory item along with its specific details.
 */
export async function createContactLensItemAction(
  prevState: FormState,
  formData: FormData | any
): Promise<FormState> {
  try {
    const user = await getCurrentUser();
    if (!user || !user.shopId || !user.organizationId) {
      return { success: false, message: "Unauthorized or missing session details." };
    }

    const rawData = formData instanceof FormData 
      ? Object.fromEntries(formData.entries())
      : formData;

    if (typeof rawData.requiresExpiryTracking === "string") {
      rawData.requiresExpiryTracking = rawData.requiresExpiryTracking === "true" || rawData.requiresExpiryTracking === "on";
    }

    const validatedFields = contactLensItemSchema.safeParse(rawData);
    if (!validatedFields.success) {
      return formatInventoryValidationError(validatedFields.error);
    }

    const data = validatedFields.data;

    // Verify productCode uniqueness organization-wide across all stores
    if (data.productCode) {
      const codeExists = await checkOrgUniqueProductCode(user.organizationId!, data.productCode);
      if (codeExists) {
        return {
          success: false,
          message: "Code already exists in your organization. Please choose a unique product code.",
          errors: { productCode: ["Code already exists"] },
        };
      }
    }

    const canonicalCode = await resolveInventoryCanonicalCode({
      organizationId: user.organizationId!,
      shopId: user.shopId!,
      category: "CONTACT_LENS",
      productCode: data.productCode,
      brand: data.brand,
    });

    await db.transaction(async (tx) => {
      const [newInv] = await tx
        .insert(inventory)
        .values({
          shopId: user.shopId!,
          organizationId: user.organizationId!,
          name: data.productName || data.name || canonicalCode,
          productName: data.productName,
          productCode: canonicalCode,
          category: "CONTACT_LENS",
          brand: data.brand || null,
          model: null,
          sku: canonicalCode,
          price: data.price.toString(),
          costPrice: data.costPrice ? data.costPrice.toString() : "0.00",
          quantity: data.quantity,
          minQuantity: data.minQuantity,
          allowNegativeStock: data.allowNegativeStock !== undefined ? data.allowNegativeStock : null,
          isActive: true,
          imageUrl: data.imageUrl || null,
          hsnCode: data.hsnCode || null,
          cgstPercent: data.cgstPercent.toString(),
          sgstPercent: data.sgstPercent.toString(),
          igstPercent: data.igstPercent.toString(),
          vendorName: data.vendorName || null,
          rackLocation: data.rackLocation || null,
          requiresExpiryTracking: data.requiresExpiryTracking,
          batchNumber: data.requiresExpiryTracking ? (data.batchNumber || null) : null,
          expiryDate: data.requiresExpiryTracking ? (data.expiryDate || null) : null,
          purchaseInvoiceNo: data.purchaseInvoiceNo || null,
          inwardDate: data.inwardDate || null,
        })
        .returning();

      await tx.insert(contactLensDetails).values({
        inventoryId: newInv.id,
        modality: data.modality || null,
        boxQuantity: data.boxQuantity,
        baseCurve: data.baseCurve || null,
        diameter: data.diameter || null,
        color: data.color || null,
        sphere: data.sphere || null,
        cylinder: data.cylinder || null,
        axis: data.axis || null,
        addPower: data.addPower || null,
      });

      // Log initial stock movement
      await recordStockMovement({
        inventoryId: newInv.id,
        shopId: user.shopId!,
        organizationId: user.organizationId!,
        movementType: "INITIAL",
        quantityChange: data.quantity,
        balanceAfter: data.quantity,
        referenceType: "INITIAL_STOCK",
        referenceNumber: data.purchaseInvoiceNo || "Initial stock",
        vendorParty: data.vendorName || null,
        costPriceAtTime: data.costPrice ? data.costPrice.toString() : "0.00",
        notes: "Initial inventory setup.",
        performedBy: user.id,
      }, tx);
    });

    revalidatePath("/shop/inventory");
    return { success: true, message: "Contact lens item record saved successfully." };
  } catch (error: any) {
    console.error("Error creating contact lens inventory item:", error);
    return {
      success: false,
      message: error.message || "An unexpected error occurred while saving.",
    };
  }
}

/**
 * Updates an existing Contact Lens inventory item record.
 */
export async function updateContactLensItemAction(
  itemId: string,
  prevState: FormState,
  formData: FormData | any
): Promise<FormState> {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId) {
      return { success: false, message: "Unauthorized or missing session details." };
    }

    const rawData = formData instanceof FormData 
      ? Object.fromEntries(formData.entries())
      : formData;

    if (typeof rawData.requiresExpiryTracking === "string") {
      rawData.requiresExpiryTracking = rawData.requiresExpiryTracking === "true" || rawData.requiresExpiryTracking === "on";
    }

    const validatedFields = editContactLensItemSchema.safeParse(rawData);
    if (!validatedFields.success) {
      return formatInventoryValidationError(validatedFields.error);
    }

    const data = validatedFields.data;

    const [existing] = await db
      .select({ id: inventory.id, shopId: inventory.shopId, productCode: inventory.productCode })
      .from(inventory)
      .where(
        and(
          eq(inventory.id, itemId),
          eq(inventory.organizationId, user.organizationId)
        )
      )
      .limit(1);

    if (!existing) {
      return { success: false, message: "Item not found or unauthorized access." };
    }

    await resolveAuthorizedInventoryShop(user, existing.shopId);

    // Verify productCode uniqueness organization-wide across all stores
    if (data.productCode) {
      const codeExists = await checkOrgUniqueProductCode(
        user.organizationId!,
        data.productCode,
        itemId,
        existing.productCode
      );
      if (codeExists) {
        return {
          success: false,
          message: "Code already exists in your organization. Please choose a unique product code.",
          errors: { productCode: ["Code already exists"] },
        };
      }
    }

    await db.transaction(async (tx) => {
      const [updatedInv] = await tx
        .update(inventory)
        .set({
          name: data.productName || data.name || "Item",
          productName: data.productName,
          productCode: data.productCode,
          sku: data.productCode || undefined,
          brand: data.brand || null,
          price: data.price.toString(),
          costPrice: data.costPrice ? data.costPrice.toString() : "0.00",
          quantity: sql`${inventory.quantity} + ${data.addStockQuantity}`,
          minQuantity: data.minQuantity,
          allowNegativeStock: data.allowNegativeStock !== undefined ? data.allowNegativeStock : null,
          imageUrl: data.imageUrl || null,
          hsnCode: data.hsnCode || null,
          cgstPercent: data.cgstPercent.toString(),
          sgstPercent: data.sgstPercent.toString(),
          igstPercent: data.igstPercent.toString(),
          vendorName: data.vendorName || null,
          rackLocation: data.rackLocation || null,
          requiresExpiryTracking: data.requiresExpiryTracking,
          batchNumber: data.requiresExpiryTracking ? (data.batchNumber || null) : null,
          expiryDate: data.requiresExpiryTracking ? (data.expiryDate || null) : null,
          purchaseInvoiceNo: data.purchaseInvoiceNo || null,
          inwardDate: data.inwardDate || null,
          updatedAt: new Date(),
        })
        .where(eq(inventory.id, itemId))
        .returning();

      await tx
        .update(contactLensDetails)
        .set({
          modality: data.modality || null,
          boxQuantity: data.boxQuantity,
          baseCurve: data.baseCurve || null,
          diameter: data.diameter || null,
          color: data.color || null,
          sphere: data.sphere || null,
          cylinder: data.cylinder || null,
          axis: data.axis || null,
          addPower: data.addPower || null,
          updatedAt: new Date(),
        })
        .where(eq(contactLensDetails.inventoryId, itemId));

      // Log stock movement if quantity was added
      if (data.addStockQuantity > 0 && updatedInv) {
        await recordStockMovement({
          inventoryId: updatedInv.id,
          shopId: updatedInv.shopId,
          organizationId: updatedInv.organizationId,
          movementType: "STOCK_IN",
          quantityChange: data.addStockQuantity,
          balanceAfter: updatedInv.quantity,
          referenceType: "PURCHASE_INVOICE",
          referenceNumber: data.purchaseInvoiceNo || null,
          vendorParty: data.vendorName || null,
          costPriceAtTime: data.costPrice ? data.costPrice.toString() : "0.00",
          notes: "Stock added via edit form.",
          performedBy: user.id,
        }, tx);
      }
    });

    revalidatePath("/shop/inventory");
    return { success: true, message: "Contact lens item record updated successfully." };
  } catch (error: any) {
    console.error("Error updating contact lens inventory item:", error);
    return {
      success: false,
      message: error.message || "An unexpected error occurred while saving updates.",
    };
  }
}

/**
 * Creates a new Accessory inventory item along with its specific details.
 */
export async function createAccessoryItemAction(
  prevState: FormState,
  formData: FormData | any
): Promise<FormState> {
  try {
    const user = await getCurrentUser();
    if (!user || !user.shopId || !user.organizationId) {
      return { success: false, message: "Unauthorized or missing session details." };
    }

    const rawData = formData instanceof FormData 
      ? Object.fromEntries(formData.entries())
      : formData;

    if (typeof rawData.requiresExpiryTracking === "string") {
      rawData.requiresExpiryTracking = rawData.requiresExpiryTracking === "true" || rawData.requiresExpiryTracking === "on";
    }

    const validatedFields = accessoryItemSchema.safeParse(rawData);
    if (!validatedFields.success) {
      return formatInventoryValidationError(validatedFields.error);
    }

    const data = validatedFields.data;

    // Verify productCode uniqueness organization-wide across all stores
    if (data.productCode) {
      const codeExists = await checkOrgUniqueProductCode(user.organizationId!, data.productCode);
      if (codeExists) {
        return {
          success: false,
          message: "Code already exists in your organization. Please choose a unique product code.",
          errors: { productCode: ["Code already exists"] },
        };
      }
    }

    const canonicalCode = await resolveInventoryCanonicalCode({
      organizationId: user.organizationId!,
      shopId: user.shopId!,
      category: "ACCESSORY",
      productCode: data.productCode,
      brand: data.brand,
    });

    await db.transaction(async (tx) => {
      const [newInv] = await tx
        .insert(inventory)
        .values({
          shopId: user.shopId!,
          organizationId: user.organizationId!,
          name: data.productName || data.name || canonicalCode,
          productName: data.productName,
          productCode: canonicalCode,
          category: "ACCESSORY",
          brand: data.brand || null,
          model: null,
          sku: canonicalCode,
          price: data.price.toString(),
          costPrice: data.costPrice ? data.costPrice.toString() : "0.00",
          quantity: data.quantity,
          minQuantity: data.minQuantity,
          allowNegativeStock: data.allowNegativeStock !== undefined ? data.allowNegativeStock : null,
          isActive: true,
          imageUrl: data.imageUrl || null,
          hsnCode: data.hsnCode || null,
          cgstPercent: data.cgstPercent.toString(),
          sgstPercent: data.sgstPercent.toString(),
          igstPercent: data.igstPercent.toString(),
          vendorName: data.vendorName || null,
          rackLocation: data.rackLocation || null,
          requiresExpiryTracking: data.requiresExpiryTracking,
          batchNumber: data.requiresExpiryTracking ? (data.batchNumber || null) : null,
          expiryDate: data.requiresExpiryTracking ? (data.expiryDate || null) : null,
          purchaseInvoiceNo: data.purchaseInvoiceNo || null,
          inwardDate: data.inwardDate || null,
        })
        .returning();

      await tx.insert(accessoryDetails).values({
        inventoryId: newInv.id,
        type: data.type,
        sizeVolume: data.sizeVolume || null,
        colorPattern: data.colorPattern || null,
      });

      // Log initial stock movement
      await recordStockMovement({
        inventoryId: newInv.id,
        shopId: user.shopId!,
        organizationId: user.organizationId!,
        movementType: "INITIAL",
        quantityChange: data.quantity,
        balanceAfter: data.quantity,
        referenceType: "INITIAL_STOCK",
        referenceNumber: data.purchaseInvoiceNo || "Initial stock",
        vendorParty: data.vendorName || null,
        costPriceAtTime: data.costPrice ? data.costPrice.toString() : "0.00",
        notes: "Initial inventory setup.",
        performedBy: user.id,
      }, tx);
    });

    revalidatePath("/shop/inventory");
    return { success: true, message: "Accessory item record saved successfully." };
  } catch (error: any) {
    console.error("Error creating accessory inventory item:", error);
    return {
      success: false,
      message: error.message || "An unexpected error occurred while saving.",
    };
  }
}

/**
 * Updates an existing Accessory inventory item record.
 */
export async function updateAccessoryItemAction(
  itemId: string,
  prevState: FormState,
  formData: FormData | any
): Promise<FormState> {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId) {
      return { success: false, message: "Unauthorized or missing session details." };
    }

    const rawData = formData instanceof FormData 
      ? Object.fromEntries(formData.entries())
      : formData;

    if (typeof rawData.requiresExpiryTracking === "string") {
      rawData.requiresExpiryTracking = rawData.requiresExpiryTracking === "true" || rawData.requiresExpiryTracking === "on";
    }

    const validatedFields = editAccessoryItemSchema.safeParse(rawData);
    if (!validatedFields.success) {
      return formatInventoryValidationError(validatedFields.error);
    }

    const data = validatedFields.data;

    const [existing] = await db
      .select({ id: inventory.id, shopId: inventory.shopId, productCode: inventory.productCode })
      .from(inventory)
      .where(
        and(
          eq(inventory.id, itemId),
          eq(inventory.organizationId, user.organizationId)
        )
      )
      .limit(1);

    if (!existing) {
      return { success: false, message: "Item not found or unauthorized access." };
    }

    await resolveAuthorizedInventoryShop(user, existing.shopId);

    // Verify productCode uniqueness organization-wide across all stores
    if (data.productCode) {
      const codeExists = await checkOrgUniqueProductCode(
        user.organizationId!,
        data.productCode,
        itemId,
        existing.productCode
      );
      if (codeExists) {
        return {
          success: false,
          message: "Code already exists in your organization. Please choose a unique product code.",
          errors: { productCode: ["Code already exists"] },
        };
      }
    }

    await db.transaction(async (tx) => {
      const [updatedInv] = await tx
        .update(inventory)
        .set({
          name: data.productName || data.name || "Item",
          productName: data.productName,
          productCode: data.productCode,
          sku: data.productCode || undefined,
          brand: data.brand || null,
          price: data.price.toString(),
          costPrice: data.costPrice ? data.costPrice.toString() : "0.00",
          quantity: sql`${inventory.quantity} + ${data.addStockQuantity}`,
          minQuantity: data.minQuantity,
          allowNegativeStock: data.allowNegativeStock !== undefined ? data.allowNegativeStock : null,
          imageUrl: data.imageUrl || null,
          hsnCode: data.hsnCode || null,
          cgstPercent: data.cgstPercent.toString(),
          sgstPercent: data.sgstPercent.toString(),
          igstPercent: data.igstPercent.toString(),
          vendorName: data.vendorName || null,
          rackLocation: data.rackLocation || null,
          requiresExpiryTracking: data.requiresExpiryTracking,
          batchNumber: data.requiresExpiryTracking ? (data.batchNumber || null) : null,
          expiryDate: data.requiresExpiryTracking ? (data.expiryDate || null) : null,
          purchaseInvoiceNo: data.purchaseInvoiceNo || null,
          inwardDate: data.inwardDate || null,
          updatedAt: new Date(),
        })
        .where(eq(inventory.id, itemId))
        .returning();

      await tx
        .update(accessoryDetails)
        .set({
          type: data.type,
          sizeVolume: data.sizeVolume || null,
          colorPattern: data.colorPattern || null,
          updatedAt: new Date(),
        })
        .where(eq(accessoryDetails.inventoryId, itemId));

      // Log stock movement if quantity was added
      if (data.addStockQuantity > 0 && updatedInv) {
        await recordStockMovement({
          inventoryId: updatedInv.id,
          shopId: updatedInv.shopId,
          organizationId: updatedInv.organizationId,
          movementType: "STOCK_IN",
          quantityChange: data.addStockQuantity,
          balanceAfter: updatedInv.quantity,
          referenceType: "PURCHASE_INVOICE",
          referenceNumber: data.purchaseInvoiceNo || null,
          vendorParty: data.vendorName || null,
          costPriceAtTime: data.costPrice ? data.costPrice.toString() : "0.00",
          notes: "Stock added via edit form.",
          performedBy: user.id,
        }, tx);
      }
    });

    revalidatePath("/shop/inventory");
    return { success: true, message: "Accessory item record updated successfully." };
  } catch (error: any) {
    console.error("Error updating accessory inventory item:", error);
    return {
      success: false,
      message: error.message || "An unexpected error occurred while saving updates.",
    };
  }
}

/**
 * Creates a new Sunglasses inventory item along with its specific sunglasses details.
 * Performed within an atomic transaction.
 */
export async function createSunglassItemAction(
  prevState: FormState,
  formData: FormData | any
): Promise<FormState> {
  try {
    const user = await getCurrentUser();
    if (!user || !user.shopId || !user.organizationId) {
      return { success: false, message: "Unauthorized or missing session details." };
    }

    const rawData = formData instanceof FormData 
      ? Object.fromEntries(formData.entries())
      : formData;

    if (typeof rawData.requiresExpiryTracking === "string") {
      rawData.requiresExpiryTracking = rawData.requiresExpiryTracking === "true" || rawData.requiresExpiryTracking === "on";
    }
    if (typeof rawData.isPolarized === "string") {
      rawData.isPolarized = rawData.isPolarized === "true" || rawData.isPolarized === "on";
    }

    const validatedFields = sunglassItemSchema.safeParse(rawData);
    if (!validatedFields.success) {
      return formatInventoryValidationError(validatedFields.error);
    }

    const data = validatedFields.data;

    // Verify productCode uniqueness organization-wide across all stores
    const codeExists = await checkOrgUniqueProductCode(user.organizationId!, data.productCode);
    if (codeExists) {
      return {
        success: false,
        message: "Code already exists in your organization. Please choose a unique product code.",
        errors: { productCode: ["Code already exists"] },
      };
    }

    const canonicalCode = await resolveInventoryCanonicalCode({
      organizationId: user.organizationId!,
      shopId: user.shopId!,
      category: "SUNGLASSES",
      productCode: data.productCode,
      brand: data.brand,
      modelNumber: data.modelNumber,
    });

    // Execute atomic transaction
    await db.transaction(async (tx) => {
      // 1. Create base inventory item record
      const [newInv] = await tx
        .insert(inventory)
        .values({
          shopId: user.shopId!,
          organizationId: user.organizationId!,
          name: data.productName || data.name || canonicalCode,
          productName: data.productName,
          productCode: canonicalCode,
          category: "SUNGLASSES",
          brand: data.brand || null,
          model: data.modelNumber || null,
          sku: canonicalCode,
          price: data.price.toString(),
          costPrice: data.costPrice ? data.costPrice.toString() : "0.00",
          quantity: data.quantity,
          minQuantity: data.minQuantity,
          allowNegativeStock: data.allowNegativeStock !== undefined ? data.allowNegativeStock : null,
          isActive: true,
          
          imageUrl: data.imageUrl || null,
          hsnCode: data.hsnCode || null,
          cgstPercent: data.cgstPercent.toString(),
          sgstPercent: data.sgstPercent.toString(),
          igstPercent: data.igstPercent.toString(),
          vendorName: data.vendorName || null,
          rackLocation: data.rackLocation || null,
          requiresExpiryTracking: data.requiresExpiryTracking,
          batchNumber: data.requiresExpiryTracking ? (data.batchNumber || null) : null,
          expiryDate: data.requiresExpiryTracking ? (data.expiryDate || null) : null,
          purchaseInvoiceNo: data.purchaseInvoiceNo || null,
          inwardDate: data.inwardDate || null,
        })
        .returning();

      // 2. Create detailed sunglasses parameters mapping
      await tx.insert(sunglassDetails).values({
        inventoryId: newInv.id,
        modelNumber: data.modelNumber || null,
        frameShape: data.frameShape || null,
        frameColor: data.frameColor || null,
        lensColor: data.lensColor || null,
        size: data.size || null,
        gender: data.gender || null,
        isPolarized: data.isPolarized ?? false,
        uvProtection: data.uvProtection || null,
      });

      // 3. Log initial stock movement
      if (data.quantity > 0) {
        await recordStockMovement({
          inventoryId: newInv.id,
          shopId: user.shopId!,
          organizationId: user.organizationId!,
          movementType: "STOCK_IN",
          quantityChange: data.quantity,
          balanceAfter: data.quantity,
          referenceType: "PURCHASE_INVOICE",
          referenceNumber: data.purchaseInvoiceNo || null,
          vendorParty: data.vendorName || null,
          costPriceAtTime: data.costPrice ? data.costPrice.toString() : "0.00",
          notes: "Initial inventory setup.",
          performedBy: user.id,
        }, tx);
      }
    });

    revalidatePath("/shop/inventory");
    return { success: true, message: "Sunglasses item record saved successfully." };
  } catch (error: any) {
    console.error("Error creating sunglasses inventory item:", error);
    return {
      success: false,
      message: error.message || "An unexpected error occurred while saving.",
    };
  }
}

/**
 * Updates an existing Sunglasses inventory item record.
 */
export async function updateSunglassItemAction(
  itemId: string,
  prevState: FormState,
  formData: FormData | any
): Promise<FormState> {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId) {
      return { success: false, message: "Unauthorized or missing session details." };
    }

    const rawData = formData instanceof FormData 
      ? Object.fromEntries(formData.entries())
      : formData;

    if (typeof rawData.requiresExpiryTracking === "string") {
      rawData.requiresExpiryTracking = rawData.requiresExpiryTracking === "true" || rawData.requiresExpiryTracking === "on";
    }
    if (typeof rawData.isPolarized === "string") {
      rawData.isPolarized = rawData.isPolarized === "true" || rawData.isPolarized === "on";
    }

    const validatedFields = editSunglassItemSchema.safeParse(rawData);
    if (!validatedFields.success) {
      return formatInventoryValidationError(validatedFields.error);
    }

    const data = validatedFields.data;

    // Check if item exists and belongs to the organization
    const [existing] = await db
      .select({ id: inventory.id, shopId: inventory.shopId, productCode: inventory.productCode })
      .from(inventory)
      .where(
        and(
          eq(inventory.id, itemId),
          eq(inventory.organizationId, user.organizationId)
        )
      )
      .limit(1);

    if (!existing) {
      return { success: false, message: "Item not found or unauthorized access." };
    }

    await resolveAuthorizedInventoryShop(user, existing.shopId);

    // Verify productCode uniqueness organization-wide across all stores
    if (data.productCode) {
      const codeExists = await checkOrgUniqueProductCode(
        user.organizationId!,
        data.productCode,
        itemId,
        existing.productCode
      );
      if (codeExists) {
        return {
          success: false,
          message: "Code already exists in your organization. Please choose a unique product code.",
          errors: { productCode: ["Code already exists"] },
        };
      }
    }

    // Execute atomic transaction to update base and child tables
    await db.transaction(async (tx) => {
      // 1. Update base inventory
      const [updatedInv] = await tx
        .update(inventory)
        .set({
          name: data.productName || data.name || "Item",
          productName: data.productName,
          productCode: data.productCode,
          sku: data.productCode || undefined,
          brand: data.brand || null,
          model: data.modelNumber || null,
          price: data.price.toString(),
          costPrice: data.costPrice ? data.costPrice.toString() : "0.00",
          quantity: sql`${inventory.quantity} + ${data.addStockQuantity}`,
          minQuantity: data.minQuantity,
          allowNegativeStock: data.allowNegativeStock !== undefined ? data.allowNegativeStock : null,
          imageUrl: data.imageUrl || null,
          hsnCode: data.hsnCode || null,
          cgstPercent: data.cgstPercent.toString(),
          sgstPercent: data.sgstPercent.toString(),
          igstPercent: data.igstPercent.toString(),
          vendorName: data.vendorName || null,
          rackLocation: data.rackLocation || null,
          requiresExpiryTracking: data.requiresExpiryTracking,
          batchNumber: data.requiresExpiryTracking ? (data.batchNumber || null) : null,
          expiryDate: data.requiresExpiryTracking ? (data.expiryDate || null) : null,
          purchaseInvoiceNo: data.purchaseInvoiceNo || null,
          inwardDate: data.inwardDate || null,
          updatedAt: new Date(),
        })
        .where(eq(inventory.id, itemId))
        .returning();

      // 2. Upsert sunglasses specific details
      await tx
        .insert(sunglassDetails)
        .values({
          inventoryId: itemId,
          modelNumber: data.modelNumber || null,
          frameShape: data.frameShape || null,
          frameColor: data.frameColor || null,
          lensColor: data.lensColor || null,
          size: data.size || null,
          gender: data.gender || null,
          isPolarized: data.isPolarized ?? false,
          uvProtection: data.uvProtection || null,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: sunglassDetails.inventoryId,
          set: {
            modelNumber: data.modelNumber || null,
            frameShape: data.frameShape || null,
            frameColor: data.frameColor || null,
            lensColor: data.lensColor || null,
            size: data.size || null,
            gender: data.gender || null,
            isPolarized: data.isPolarized ?? false,
            uvProtection: data.uvProtection || null,
            updatedAt: new Date(),
          },
        });

      // 3. Log stock movement if quantity was added
      if (data.addStockQuantity > 0 && updatedInv) {
        await recordStockMovement({
          inventoryId: updatedInv.id,
          shopId: updatedInv.shopId,
          organizationId: updatedInv.organizationId,
          movementType: "STOCK_IN",
          quantityChange: data.addStockQuantity,
          balanceAfter: updatedInv.quantity,
          referenceType: "PURCHASE_INVOICE",
          referenceNumber: data.purchaseInvoiceNo || null,
          vendorParty: data.vendorName || null,
          costPriceAtTime: data.costPrice ? data.costPrice.toString() : "0.00",
          notes: "Stock added via edit form.",
          performedBy: user.id,
        }, tx);
      }
    });

    revalidatePath("/shop/inventory");
    return { success: true, message: "Sunglasses item record updated successfully." };
  } catch (error: any) {
    console.error("Error updating sunglasses inventory item:", error);
    return {
      success: false,
      message: error.message || "An unexpected error occurred while saving updates.",
    };
  }
}

export interface QuickUpdateInventoryPayload {
  itemId: string;
  name?: string;
  brand?: string;
  model?: string;
  price?: string | number;
  costPrice?: string | number;
  minQuantity?: number;
  quantityAdjustment?: number; // +/- delta to apply to stock
  adjustmentReason?: string;
}

/**
 * High-density zero-latency server action to quick-update pricing, models, and stock adjustments.
 */
export async function quickUpdateInventoryAction(payload: QuickUpdateInventoryPayload): Promise<{
  success: boolean;
  message: string;
  updatedItem?: any;
}> {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId) {
      return { success: false, message: "Unauthorized session." };
    }

    const { itemId, name, brand, model, price, costPrice, minQuantity, quantityAdjustment, adjustmentReason } = payload;
    if (!itemId) {
      return { success: false, message: "Item ID is required." };
    }

    const [existing] = await db
      .select()
      .from(inventory)
      .where(
        and(
          eq(inventory.id, itemId),
          eq(inventory.organizationId, user.organizationId)
        )
      )
      .limit(1);

    if (!existing) {
      return { success: false, message: "Inventory item not found or unauthorized access." };
    }

    await resolveAuthorizedInventoryShop(user, existing.shopId);

    const newQuantity = quantityAdjustment
      ? Math.max(0, existing.quantity + quantityAdjustment)
      : existing.quantity;

    let updatedRecord: any = null;

    await db.transaction(async (tx) => {
      const updateData: any = {
        updatedAt: new Date(),
      };
      if (name !== undefined) updateData.name = name.trim();
      if (brand !== undefined) updateData.brand = brand.trim() || null;
      if (model !== undefined) updateData.model = model.trim() || null;
      if (price !== undefined) updateData.price = Number(price).toFixed(2);
      if (costPrice !== undefined) updateData.costPrice = Number(costPrice).toFixed(2);
      if (minQuantity !== undefined) updateData.minQuantity = Math.max(0, Math.floor(Number(minQuantity)));
      if (quantityAdjustment !== undefined && quantityAdjustment !== 0) updateData.quantity = newQuantity;

      const [updated] = await tx
        .update(inventory)
        .set(updateData)
        .where(eq(inventory.id, itemId))
        .returning();

      updatedRecord = updated;

      if (quantityAdjustment && quantityAdjustment !== 0) {
        await recordStockMovement(
          {
            inventoryId: itemId,
            shopId: existing.shopId,
            organizationId: user.organizationId!,
            movementType: quantityAdjustment > 0 ? "STOCK_IN" : "ADJUSTMENT",
            quantityChange: Math.abs(quantityAdjustment),
            balanceAfter: newQuantity,
            referenceType: "STOCK_ADJUSTMENT",
            referenceNumber: `ADJ-${Date.now()}`,
            costPriceAtTime: updateData.costPrice || existing.costPrice || "0.00",
            notes: adjustmentReason || "Quick stock adjustment",
            performedBy: user.id,
          },
          tx
        );
      }
    });

    revalidatePath("/shop/inventory");
    return {
      success: true,
      message: "Inventory item updated successfully.",
      updatedItem: updatedRecord,
    };
  } catch (error: any) {
    console.error("Error in quickUpdateInventoryAction:", error);
    return {
      success: false,
      message: error.message || "Failed to update inventory item.",
    };
  }
}

/**
 * Creates a new Inventory item for any general or custom product category.
 */
export async function createGeneralItemAction(
  prevState: FormState,
  formData: FormData | any
): Promise<FormState> {
  try {
    const user = await getCurrentUser();
    if (!user || !user.shopId || !user.organizationId) {
      return { success: false, message: "Unauthorized or missing session details." };
    }

    const rawData = formData instanceof FormData 
      ? Object.fromEntries(formData.entries())
      : formData;

    if (typeof rawData.requiresExpiryTracking === "string") {
      rawData.requiresExpiryTracking = rawData.requiresExpiryTracking === "true" || rawData.requiresExpiryTracking === "on";
    }

    const validatedFields = generalItemSchema.safeParse(rawData);
    if (!validatedFields.success) {
      return formatInventoryValidationError(validatedFields.error);
    }

    const data = validatedFields.data;

    // Verify productCode uniqueness organization-wide across all stores
    if (data.productCode) {
      const codeExists = await checkOrgUniqueProductCode(user.organizationId!, data.productCode);
      if (codeExists) {
        return {
          success: false,
          message: "Code already exists in your organization. Please choose a unique product code.",
          errors: { productCode: ["Code already exists"] },
        };
      }
    }

    const skuCode = await resolveInventoryCanonicalCode({
      organizationId: user.organizationId!,
      shopId: user.shopId!,
      category: data.category.toUpperCase(),
      productCode: data.productCode,
      brand: data.brand,
    });

    let newInventoryItem: any = null;

    await db.transaction(async (tx) => {
      const [newInv] = await tx
        .insert(inventory)
        .values({
          shopId: user.shopId!,
          organizationId: user.organizationId!,
          name: data.productName || data.name || skuCode,
          productName: data.productName,
          productCode: skuCode,
          category: data.category.toUpperCase(),
          brand: data.brand || null,
          model: null,
          sku: skuCode,
          price: data.price.toString(),
          costPrice: data.costPrice ? data.costPrice.toString() : "0.00",
          quantity: data.quantity,
          minQuantity: data.minQuantity,
          allowNegativeStock: data.allowNegativeStock !== undefined ? data.allowNegativeStock : null,
          isActive: true,
          imageUrl: data.imageUrl || null,
          hsnCode: data.hsnCode || null,
          cgstPercent: data.cgstPercent.toString(),
          sgstPercent: data.sgstPercent.toString(),
          igstPercent: data.igstPercent.toString(),
          vendorName: data.vendorName || null,
          rackLocation: data.rackLocation || null,
          requiresExpiryTracking: data.requiresExpiryTracking,
          batchNumber: data.requiresExpiryTracking ? (data.batchNumber || null) : null,
          expiryDate: data.requiresExpiryTracking ? (data.expiryDate || null) : null,
          purchaseInvoiceNo: data.purchaseInvoiceNo || null,
          inwardDate: data.inwardDate || null,
        })
        .returning();

      newInventoryItem = newInv;

      // Log initial stock movement
      if (data.quantity > 0) {
        await recordStockMovement({
          inventoryId: newInv.id,
          shopId: user.shopId!,
          organizationId: user.organizationId!,
          movementType: "INITIAL",
          quantityChange: data.quantity,
          balanceAfter: data.quantity,
          referenceType: "INITIAL_STOCK",
          referenceNumber: data.purchaseInvoiceNo || "Initial stock",
          vendorParty: data.vendorName || null,
          costPriceAtTime: data.costPrice ? data.costPrice.toString() : "0.00",
          notes: "Initial inventory onboarding for category " + data.category,
          performedBy: user.id,
        }, tx);
      }
    });

    revalidatePath("/shop/inventory");
    return {
      success: true,
      message: `${data.category} item created successfully.`,
    };
  } catch (error: any) {
    console.error("Error creating general inventory item:", error);
    return {
      success: false,
      message: error.message || "An unexpected error occurred while saving the item.",
    };
  }
}


