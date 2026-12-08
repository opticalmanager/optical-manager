"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/services/auth.service";
import { canUserEditOrders, hasModulePermission } from "@/utils/permissions";
import {
  upsertLensFittingRecord,
  type LensFittingItemInput,
} from "@/services/lens-fitting.service";

export interface SaveLensFittingPayload {
  orderOrInvoiceId: string;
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

export async function saveLensFittingAction(
  payload: SaveLensFittingPayload
): Promise<{ success: boolean; message: string; fittingId?: string; jobCardNumber?: string }> {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId) {
      return { success: false, message: "Unauthorized. Please log in again." };
    }

    const canAccess =
      canUserEditOrders(user) ||
      hasModulePermission(user, "sales");

    if (!canAccess) {
      return {
        success: false,
        message: "Permission denied. You do not have permission to manage lens fitting records.",
      };
    }

    const saved = await upsertLensFittingRecord({
      ...payload,
      organizationId: user.organizationId,
      userId: user.id,
      userShopId: user.shopId,
      userRole: user.role,
    });

    revalidatePath("/shop/orders");
    revalidatePath(`/shop/orders/${saved.invoiceId}/lens-fitting`);

    return {
      success: true,
      message: `Lens fitting Job Card #${saved.jobCardNumber} saved successfully.`,
      fittingId: saved.id,
      jobCardNumber: saved.jobCardNumber,
    };
  } catch (err: any) {
    console.error("[saveLensFittingAction] error:", err);
    return {
      success: false,
      message: err?.message || "Failed to save lens fitting details.",
    };
  }
}
