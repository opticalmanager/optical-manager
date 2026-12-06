import { NextResponse } from "next/server";
import { getCurrentUser } from "@/services/auth.service";
import { resolveAuthorizedShop } from "@/lib/tenant-guard";
import { canUserDeleteOrders } from "@/utils/permissions";
import { getDeletedOrders } from "@/services/order.service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!canUserDeleteOrders(user)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const requestedShopId = searchParams.get("shopId");
    const shopId = await resolveAuthorizedShop(user, requestedShopId);

    const deletedOrders = await getDeletedOrders(shopId, user.organizationId);
    return NextResponse.json({ deletedOrders });
  } catch (error: any) {
    console.error("[API] Failed to load deleted orders:", error);
    const status = error?.message?.includes("Forbidden")
      ? 403
      : error?.message?.includes("Unauthorized")
        ? 401
        : 500;
    return NextResponse.json(
      { error: error?.message || "Failed to load deleted records" },
      { status }
    );
  }
}
