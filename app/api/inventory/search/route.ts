import { NextResponse } from "next/server";
import { getCurrentUser } from "@/services/auth.service";
import { resolveAuthorizedShop } from "@/lib/tenant-guard";
import { searchInventoryItems } from "@/services/inventory.service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const requestedShopId = searchParams.get("shopId");

    let shopId: string;
    try {
      shopId = await resolveAuthorizedShop(user, requestedShopId);
    } catch (authErr: any) {
      return NextResponse.json(
        { error: authErr?.message || "Forbidden" },
        { status: authErr?.message?.includes("Forbidden") ? 403 : 400 }
      );
    }

    const query = searchParams.get("q") ?? "";
    const vendorName =
      searchParams.get("vendor")?.trim() ||
      searchParams.get("vendorName")?.trim() ||
      undefined;

    const items = await searchInventoryItems(shopId, query, vendorName);

    return NextResponse.json(items);
  } catch (error: any) {
    console.error("Error searching inventory:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
