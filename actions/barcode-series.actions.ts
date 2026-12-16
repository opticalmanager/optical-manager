"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/services/auth.service";
import {
  getBarcodeSeriesOverview,
  saveBarcodeSeriesSettings,
  resetShopBarcodeSeriesOverride,
  previewNextBarcodeCodes,
  getStoreBarcodeSeriesSeeds,
  type BarcodeSeriesOverview,
} from "@/services/barcode-series.service";
import type { BarcodeSeriesConfig, StoreBarcodeSeriesSeeds } from "@/utils/barcode-series";

export async function getBarcodeSeriesOverviewAction(): Promise<{
  success: boolean;
  data?: BarcodeSeriesOverview;
  error?: string;
}> {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId) {
      return { success: false, error: "Unauthorized" };
    }
    const data = await getBarcodeSeriesOverview(user.organizationId);
    return { success: true, data };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to load barcode series settings." };
  }
}

export async function saveBarcodeSeriesSettingsAction(params: {
  shopId: string; // "org" or shop UUID
  config: Partial<BarcodeSeriesConfig>;
}): Promise<{
  success: boolean;
  config?: BarcodeSeriesConfig;
  message: string;
}> {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId) {
      return { success: false, message: "Unauthorized." };
    }
    if (user.role !== "OWNER" && user.role !== "SUPER_ADMIN") {
      if (params.shopId === "org" || params.shopId !== user.shopId) {
        return { success: false, message: "You can only edit your own store's barcode series." };
      }
    }

    const saved = await saveBarcodeSeriesSettings({
      organizationId: user.organizationId,
      shopId: params.shopId,
      config: params.config,
    });

    revalidatePath("/owner/settings");
    revalidatePath("/shop/settings");
    revalidatePath("/shop/purchases/new");
    return {
      success: true,
      config: saved,
      message:
        params.shopId === "org"
          ? "Organization default barcode series saved."
          : "Store-specific barcode series override saved.",
    };
  } catch (err: any) {
    return { success: false, message: err?.message || "Failed to save barcode series." };
  }
}

export async function resetShopBarcodeSeriesOverrideAction(shopId: string): Promise<{
  success: boolean;
  message: string;
}> {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId) {
      return { success: false, message: "Unauthorized." };
    }
    if (user.role !== "OWNER" && user.role !== "SUPER_ADMIN" && shopId !== user.shopId) {
      return { success: false, message: "Unauthorized." };
    }

    await resetShopBarcodeSeriesOverride(user.organizationId, shopId);
    revalidatePath("/owner/settings");
    revalidatePath("/shop/settings");
    return {
      success: true,
      message: "Store reset to Organization default barcode series.",
    };
  } catch (err: any) {
    return { success: false, message: err?.message || "Failed to reset store override." };
  }
}

export async function previewNextBarcodeCodesAction(
  categories: string[],
  shopId?: string | null
): Promise<{ success: boolean; codes: string[]; error?: string }> {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId) {
      return { success: false, codes: [], error: "Unauthorized" };
    }
    const targetShop = shopId || user.shopId || null;
    const codes = await previewNextBarcodeCodes({
      organizationId: user.organizationId,
      shopId: targetShop,
      categories,
    });
    return { success: true, codes };
  } catch (err: any) {
    return { success: false, codes: [], error: err?.message || "Preview failed" };
  }
}

export async function getStoreBarcodeSeriesSeedsAction(
  shopId?: string | null
): Promise<{ success: boolean; seeds?: StoreBarcodeSeriesSeeds; error?: string }> {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId) {
      return { success: false, error: "Unauthorized" };
    }
    const targetShop = shopId || user.shopId || null;
    const seeds = await getStoreBarcodeSeriesSeeds(user.organizationId, targetShop);
    return { success: true, seeds };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to load barcode series seeds" };
  }
}
