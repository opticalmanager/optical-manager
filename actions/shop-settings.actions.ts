"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/services/auth.service";
import { updateShop, getShopById } from "@/services/shop.service";
import { db } from "@/lib/drizzle";
import { profiles } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import type { FormState } from "@/utils/validators";
import { hasModulePermission } from "@/utils/permissions";
import { resolveAuthorizedShop } from "@/lib/tenant-guard";
import { parseShopSettings } from "@/utils/shop-settings";
import * as z from "zod";

// Zod schema for Shop Profile & Compliance
const shopProfileSchema = z.object({
  name: z.string().min(2, "Shop name must be at least 2 characters.").trim(),
  nickname: z.string().max(120, "Store nickname is too long.").optional().or(z.literal("")),
  phone: z.string().optional().or(z.literal("")),
  email: z.string().email("Please enter a valid email.").optional().or(z.literal("")),
  address: z.string().optional().or(z.literal("")),
  
  // Compliance
  gstin: z.string().optional().or(z.literal("")),
  cin: z.string().optional().or(z.literal("")),
  msmeUdyam: z.string().optional().or(z.literal("")),
  
  // Banking
  bankName: z.string().optional().or(z.literal("")),
  bankBranch: z.string().optional().or(z.literal("")),
  bankAccountNumber: z.string().optional().or(z.literal("")),
  bankIfsc: z.string().optional().or(z.literal("")),
});

/**
 * Server Action: Update Shop Profile, Compliance, and Bank coordinates.
 */
export async function updateShopProfileAction(
  shopId: string,
  _prevState: FormState,
  formData: FormData
): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user || !user.organizationId) {
    return { success: false, message: "Unauthorized." };
  }

  // Ensure user has access to this shop
  if (user.role === "SHOP_MANAGER" && user.shopId !== shopId) {
    return { success: false, message: "Access denied." };
  }

  // Ensure user has settings module permission
  if (!hasModulePermission(user, "settings")) {
    return { success: false, message: "Access denied. You do not have permission to modify store settings." };
  }

  const rawNickname = formData.get("nickname");
  const validatedFields = shopProfileSchema.safeParse({
    name: formData.get("name"),
    nickname: typeof rawNickname === "string" ? rawNickname.trim() : undefined,
    phone: formData.get("phone"),
    email: formData.get("email"),
    address: formData.get("address"),
    gstin: formData.get("gstin"),
    cin: formData.get("cin"),
    msmeUdyam: formData.get("msmeUdyam"),
    bankName: formData.get("bankName"),
    bankBranch: formData.get("bankBranch"),
    bankAccountNumber: formData.get("bankAccountNumber"),
    bankIfsc: formData.get("bankIfsc"),
  });

  if (!validatedFields.success) {
    return {
      success: false,
      errors: validatedFields.error.flatten().fieldErrors,
    };
  }

  try {
    const { nickname, ...profileColumns } = validatedFields.data;
    const updatePayload: Record<string, any> = { ...profileColumns };

    if (formData.has("nickname")) {
      const existingShop = await getShopById(shopId, user.organizationId);
      if (existingShop) {
        const mergedSettings = parseShopSettings(existingShop.settings);
        const trimmedNickname = (nickname || "").trim();
        if (trimmedNickname) {
          mergedSettings.nickname = trimmedNickname;
        } else {
          delete mergedSettings.nickname;
        }
        updatePayload.settings = mergedSettings;
      }
    }

    await updateShop(shopId, user.organizationId, updatePayload);
    revalidatePath("/shop/settings");
    revalidatePath("/shop", "layout");
    revalidatePath("/owner/shops");
    revalidatePath("/owner");
    return { success: true, message: "Store profile updated successfully." };
  } catch (error: any) {
    console.error("[updateShopProfileAction] error:", error);
    return { success: false, message: "Failed to update store profile." };
  }
}

/**
 * Server Action: Update flexible JSONB settings config.
 */
export async function updateShopSettingsConfigAction(
  shopId: string,
  newSettings: any
): Promise<{ success: boolean; message: string }> {
  const user = await getCurrentUser();
  if (!user || !user.organizationId) {
    return { success: false, message: "Unauthorized." };
  }

  // Ensure user has access
  if (user.role === "SHOP_MANAGER" && user.shopId !== shopId) {
    return { success: false, message: "Access denied." };
  }

  // Ensure user has settings module permission
  if (!hasModulePermission(user, "settings")) {
    return { success: false, message: "Access denied. You do not have permission to modify store settings." };
  }

  try {
    const shop = await getShopById(shopId, user.organizationId);
    if (!shop) {
      return { success: false, message: "Shop not found." };
    }

    const currentSettings = parseShopSettings(shop.settings);
    const mergedSettings = { ...currentSettings, ...newSettings };

    await updateShop(shopId, user.organizationId, {
      settings: mergedSettings,
    });

    revalidatePath("/shop/settings");
    return { success: true, message: "Settings updated successfully." };
  } catch (error: any) {
    console.error("[updateShopSettingsConfigAction] error:", error);
    return { success: false, message: "Failed to save settings." };
  }
}

/**
 * Server Action: Save Clinical Eye Prescription print template settings cleanly,
 * keeping shop.settings.documentTemplates and prescription customization overrides in sync.
 */
export async function updateShopDocumentTemplatesAction(
  shopId: string,
  payload: {
    printRxShowEyewearDetails: boolean;
    printRxShowMedicalHistory: boolean;
    printRxShowDoctorSignature: boolean;
    printRxShowGstin: boolean;
    prescriptionAdvisoryNote: string;
  }
): Promise<{ success: boolean; message: string }> {
  const user = await getCurrentUser();
  if (!user || !user.organizationId) {
    return { success: false, message: "Unauthorized." };
  }
  if (user.role === "SHOP_MANAGER" && user.shopId !== shopId) {
    return { success: false, message: "Access denied." };
  }
  if (!hasModulePermission(user, "settings")) {
    return { success: false, message: "Access denied. You do not have permission to modify store settings." };
  }

  try {
    const shop = await getShopById(shopId, user.organizationId);
    if (!shop) {
      return { success: false, message: "Shop not found." };
    }

    const { getCustomizationSettings } = await import("@/services/customization.service");
    const currentCustomization = await getCustomizationSettings(user.organizationId, shopId);

    const updatesMap: Record<string, { enabled?: boolean; defaultValue?: any }> = {
      print_rx_show_eyewear_details: { enabled: payload.printRxShowEyewearDetails },
      print_rx_show_medical_history: { enabled: payload.printRxShowMedicalHistory },
      print_rx_show_doctor_signature: { enabled: payload.printRxShowDoctorSignature },
      print_rx_show_gstin: { enabled: payload.printRxShowGstin },
    };

    const syncedInvoicesItems = currentCustomization.invoices.items.map((item) => {
      const override = updatesMap[item.id];
      if (!override) return item;
      return {
        ...item,
        ...(typeof override.enabled === "boolean" ? { enabled: override.enabled } : {}),
      };
    });

    const currentSettings = parseShopSettings(shop.settings) as Record<string, any>;
    const existingDocTemplates = (currentSettings.documentTemplates as Record<string, any>) || {};
    const mergedSettings = {
      ...currentSettings,
      prescriptionTermsNotes: payload.prescriptionAdvisoryNote,
      documentTemplates: {
        ...existingDocTemplates,
        printRxShowEyewearDetails: payload.printRxShowEyewearDetails,
        printRxShowMedicalHistory: payload.printRxShowMedicalHistory,
        printRxShowDoctorSignature: payload.printRxShowDoctorSignature,
        printRxShowGstin: payload.printRxShowGstin,
        prescriptionAdvisoryNote: payload.prescriptionAdvisoryNote,
      },
      customization: {
        ...(currentSettings.customization || currentCustomization),
        invoices: {
          ...(currentSettings.customization?.invoices || currentCustomization.invoices),
          items: syncedInvoicesItems,
        },
      },
    };

    await updateShop(shopId, user.organizationId, {
      settings: mergedSettings,
    });

    revalidatePath("/shop/settings");
    revalidatePath("/shop/orders");
    revalidatePath("/shop/prescriptions");
    return { success: true, message: "Prescription template updated successfully." };
  } catch (error: any) {
    console.error("[updateShopDocumentTemplatesAction] error:", error);
    return { success: false, message: "Failed to save prescription template." };
  }
}

/**
 * Server Action: Add a new staff member or update their role.
 */
export async function toggleStaffActiveAction(
  profileId: string,
  isActive: boolean
): Promise<{ success: boolean; message: string }> {
  const user = await getCurrentUser();
  if (!user || user.role !== "OWNER" || !user.organizationId) {
    return { success: false, message: "Only owners can manage staff status." };
  }

  try {
    await db
      .update(profiles)
      .set({ isActive, updatedAt: new Date() })
      .where(
        and(
          eq(profiles.id, profileId),
          eq(profiles.organizationId, user.organizationId)
        )
      );

    revalidatePath("/shop/settings");
    return { success: true, message: `Staff status updated successfully.` };
  } catch (error: any) {
    console.error("[toggleStaffActiveAction] error:", error);
    return { success: false, message: "Failed to update staff status." };
  }
}

/**
 * Server Action: Get Shop settings config (for client components).
 */
export async function getShopSettingsAction(
  requestedShopId?: string
): Promise<{ success: boolean; data?: any; message?: string }> {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId) {
      return { success: false, message: "Unauthorized." };
    }

    const targetShopId = await resolveAuthorizedShop(user, requestedShopId);
    if (!targetShopId) {
      return { success: false, message: "No active shop assigned." };
    }

    const shop = await getShopById(targetShopId, user.organizationId);
    if (!shop) {
      return { success: false, message: "Shop not found." };
    }

    return {
      success: true,
      data: {
        id: shop.id,
        organizationId: shop.organizationId,
        name: shop.name,
        phone: shop.phone,
        address: shop.address || "",
        settings: parseShopSettings(shop.settings),
      },
    };
  } catch (error: any) {
    console.error("[getShopSettingsAction] error:", error);
    return { success: false, message: error.message || "Failed to retrieve settings." };
  }
}
