import { getCurrentUser } from "@/services/auth.service";
import { resolveAuthorizedInventoryShop } from "@/lib/tenant-guard";
import { hasModulePermission } from "@/utils/permissions";
import { exportInventoryCSVData } from "@/services/inventory.service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId) {
      return new Response("Unauthorized", { status: 401 });
    }
    if (!hasModulePermission(user, "inventory")) {
      return new Response("Forbidden", { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    let shopId: string;
    try {
      shopId = await resolveAuthorizedInventoryShop(user, searchParams.get("shopId"));
    } catch (authErr: any) {
      return new Response(authErr?.message || "Forbidden", {
        status: authErr?.message?.includes("Forbidden") ? 403 : 400,
      });
    }

    const csvContent = await exportInventoryCSVData({
      shopId,
      category: searchParams.get("category") || "",
      filter: searchParams.get("filter") || "",
      search: searchParams.get("q") || "",
      includeInactive:
        searchParams.get("includeInactive") === "true" ||
        searchParams.get("includeInactive") === "1",
    });

    const dateStr = new Date().toISOString().split("T")[0];
    return new Response(csvContent, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="inventory_export_${dateStr}.csv"`,
        "Cache-Control": "no-cache, no-store, must-revalidate",
      },
    });
  } catch (error: any) {
    console.error("[API] Error exporting inventory CSV:", error);
    return new Response(error.message || "Internal Server Error", { status: 500 });
  }
}
