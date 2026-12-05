import { getCurrentUser } from "@/services/auth.service";
import { resolveAuthorizedShop } from "@/lib/tenant-guard";
import { hasModulePermission } from "@/utils/permissions";
import { exportCustomersCSVData } from "@/services/customer.service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId) {
      return new Response("Unauthorized", { status: 401 });
    }
    if (!hasModulePermission(user, "customers")) {
      return new Response("Forbidden", { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    let shopId: string;
    try {
      shopId = await resolveAuthorizedShop(user, searchParams.get("shopId"));
    } catch (authErr: any) {
      return new Response(authErr?.message || "Forbidden", {
        status: authErr?.message?.includes("Forbidden") ? 403 : 400,
      });
    }

    const csvContent = await exportCustomersCSVData({
      shopId,
      organizationId: user.organizationId,
      search: searchParams.get("q") || "",
      statusFilter: searchParams.get("status") || "ALL",
      referredFilter: searchParams.get("referredBy") || "ALL",
      doctorFilter: searchParams.get("doctor") || "ALL",
      duesFilter: searchParams.get("dues") === "true" || searchParams.get("dues") === "1",
    });

    const dateStr = new Date().toISOString().split("T")[0];
    return new Response(csvContent, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="customer_records_${dateStr}.csv"`,
        "Cache-Control": "no-cache, no-store, must-revalidate",
      },
    });
  } catch (error: any) {
    console.error("[API] Error exporting customers CSV:", error);
    return new Response(error.message || "Internal Server Error", { status: 500 });
  }
}
