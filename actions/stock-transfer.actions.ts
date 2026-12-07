"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/services/auth.service";
import { resolveAuthorizedShop } from "@/lib/tenant-guard";
import { hasModulePermission } from "@/utils/permissions";
import {
  getStockTransferWorkspaceData,
  searchTransferableInventory,
  getPurchaseBillItemsForTransfer,
  getStockTransferDetail,
  createStockTransfer,
  approveStockTransfer,
  rejectOrCancelStockTransfer,
} from "@/services/stock-transfer.service";

async function requireTransferContext() {
  const user = await getCurrentUser();
  if (!user || !user.organizationId || user.isActive === false) {
    throw new Error("Unauthorized: Active store session required.");
  }
  if (!hasModulePermission(user, "inventory")) {
    throw new Error("Forbidden: Inventory module permission required.");
  }
  const shopId = await resolveAuthorizedShop(user);
  if (!shopId) {
    throw new Error("No active branch outlet resolved for your session.");
  }
  return { user, shopId, organizationId: user.organizationId };
}

export async function getStockTransferWorkspaceAction() {
  try {
    const { shopId, organizationId } = await requireTransferContext();
    const data = await getStockTransferWorkspaceData(shopId, organizationId);
    return { success: true as const, data };
  } catch (err: any) {
    return {
      success: false as const,
      error: err?.message || "Failed to load stock transfer workspace.",
    };
  }
}

export async function searchTransferInventoryAction(query: string) {
  try {
    const { shopId } = await requireTransferContext();
    const items = await searchTransferableInventory(shopId, query);
    return { success: true as const, items };
  } catch (err: any) {
    return {
      success: false as const,
      items: [],
      error: err?.message || "Search failed.",
    };
  }
}

export async function loadPurchaseItemsForTransferAction(
  purchaseOrderId: string
) {
  try {
    const { shopId, organizationId } = await requireTransferContext();
    const result = await getPurchaseBillItemsForTransfer(
      purchaseOrderId,
      shopId,
      organizationId
    );
    return { success: true as const, ...result };
  } catch (err: any) {
    return {
      success: false as const,
      error: err?.message || "Failed to load items from purchase bill.",
    };
  }
}

export async function getStockTransferDetailAction(transferId: string) {
  try {
    const { shopId, organizationId } = await requireTransferContext();
    const detail = await getStockTransferDetail(transferId, shopId, organizationId);
    if (!detail) {
      return { success: false as const, error: "Transfer challan not found." };
    }
    return { success: true as const, data: detail };
  } catch (err: any) {
    return {
      success: false as const,
      error: err?.message || "Failed to load transfer details.",
    };
  }
}

export async function createStockTransferAction(payload: {
  toShopId: string;
  transferNumber?: string;
  transferDate: string;
  sourcePurchaseOrderId?: string | null;
  dispatchNotes?: string | null;
  items: Array<{ sourceInventoryId: string; quantity: number }>;
}) {
  try {
    const { user, shopId, organizationId } = await requireTransferContext();
    const created = await createStockTransfer({
      organizationId,
      fromShopId: shopId,
      toShopId: payload.toShopId,
      transferNumber: payload.transferNumber,
      transferDate: payload.transferDate,
      sourcePurchaseOrderId: payload.sourcePurchaseOrderId,
      dispatchNotes: payload.dispatchNotes,
      userId: user.id,
      userName: user.fullName || user.email,
      items: payload.items,
    });

    revalidatePath("/shop/inventory");
    revalidatePath("/shop/inventory/transfers");
    revalidatePath("/shop/dashboard");

    return {
      success: true as const,
      data: created,
      message: `Dispatched Challan #${created.transferNumber} (${created.totalQuantity} units).`,
    };
  } catch (err: any) {
    return {
      success: false as const,
      error: err?.message || "Failed to create stock transfer.",
    };
  }
}

export async function approveStockTransferAction(transferId: string) {
  try {
    const { user, shopId, organizationId } = await requireTransferContext();
    const approved = await approveStockTransfer({
      transferId,
      receivingShopId: shopId,
      organizationId,
      userId: user.id,
      userName: user.fullName || user.email,
    });

    revalidatePath("/shop/inventory");
    revalidatePath("/shop/inventory/transfers");
    revalidatePath("/shop/dashboard");

    return {
      success: true as const,
      data: approved,
      message: `Approved Challan #${approved.transferNumber}: added ${approved.totalQuantity} units (${approved.itemsAdded} items) to inventory.`,
    };
  } catch (err: any) {
    return {
      success: false as const,
      error: err?.message || "Failed to approve incoming stock transfer.",
    };
  }
}

export async function rejectStockTransferAction(
  transferId: string,
  reason: string
) {
  try {
    const { user, shopId, organizationId } = await requireTransferContext();
    const res = await rejectOrCancelStockTransfer({
      transferId,
      actorShopId: shopId,
      organizationId,
      mode: "REJECT",
      reason,
      userId: user.id,
      userName: user.fullName || user.email,
    });

    revalidatePath("/shop/inventory");
    revalidatePath("/shop/inventory/transfers");

    return {
      success: true as const,
      message: `Rejected Challan #${res.transferNumber}. Returned ${res.restoredQuantity} units back to source store.`,
    };
  } catch (err: any) {
    return {
      success: false as const,
      error: err?.message || "Failed to reject incoming transfer.",
    };
  }
}

export async function cancelStockTransferAction(transferId: string) {
  try {
    const { user, shopId, organizationId } = await requireTransferContext();
    const res = await rejectOrCancelStockTransfer({
      transferId,
      actorShopId: shopId,
      organizationId,
      mode: "CANCEL",
      userId: user.id,
      userName: user.fullName || user.email,
    });

    revalidatePath("/shop/inventory");
    revalidatePath("/shop/inventory/transfers");

    return {
      success: true as const,
      message: `Cancelled Challan #${res.transferNumber}. Restored ${res.restoredQuantity} units to stock.`,
    };
  } catch (err: any) {
    return {
      success: false as const,
      error: err?.message || "Failed to cancel transfer.",
    };
  }
}
