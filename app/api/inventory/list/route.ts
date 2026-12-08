import { NextResponse } from "next/server";
import { getCurrentUser } from "@/services/auth.service";
import { resolveAuthorizedInventoryShop } from "@/lib/tenant-guard";
import { hasModulePermission } from "@/utils/permissions";
import { getInventoryPaginated } from "@/services/inventory.service";
import { getShowOnlyActiveSkuCounts } from "@/services/customization.service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!hasModulePermission(user, "inventory")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    let shopId: string;
    try {
      shopId = await resolveAuthorizedInventoryShop(user, searchParams.get("shopId"));
    } catch (authErr: any) {
      return NextResponse.json(
        { error: authErr?.message || "Forbidden" },
        { status: authErr?.message?.includes("Forbidden") ? 403 : 400 }
      );
    }

    const showOnlyActiveSkuCounts = await getShowOnlyActiveSkuCounts(user.organizationId);

    const data = await getInventoryPaginated({
      shopId,
      category: searchParams.get("category") || "",
      filter: searchParams.get("filter") || "",
      sort: searchParams.get("sort") || "SKU",
      search: searchParams.get("q") || "",
      includeInactive:
        searchParams.get("includeInactive") === "true" ||
        searchParams.get("includeInactive") === "1",
      showOnlyActiveSkuCounts,
      page: Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1),
      pageSize: Math.min(100, Math.max(5, parseInt(searchParams.get("pageSize") || "25", 10) || 25)),
    });

    return NextResponse.json(data);
  } catch (error: any) {
    console.error("[API] Error listing inventory:", error);
    return NextResponse.json({ error: error.message || "Internal server error" }, { status: 500 });
  }
}
