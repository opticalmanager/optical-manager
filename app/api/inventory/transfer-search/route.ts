import { NextResponse } from "next/server";
import { getCurrentUser } from "@/services/auth.service";
import { resolveAuthorizedShop } from "@/lib/tenant-guard";
import { hasModulePermission } from "@/utils/permissions";
import { searchTransferableInventory } from "@/services/stock-transfer.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/inventory/transfer-search?q=...
 * Low-latency inventory search + barcode/SKU exact-match prioritization for Stock Transfers.
 */
export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user || user.isActive === false) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!hasModulePermission(user, "inventory")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const requestedShopId = searchParams.get("shopId");
    const shopId = await resolveAuthorizedShop(user, requestedShopId);

    const query = searchParams.get("q") ?? "";
    const items = await searchTransferableInventory(shopId, query);

    return NextResponse.json({ items });
  } catch (err: any) {
    const msg = err?.message || "Search failed";
    return NextResponse.json(
      { error: msg },
      { status: msg.includes("Forbidden") ? 403 : 500 }
    );
  }
}
