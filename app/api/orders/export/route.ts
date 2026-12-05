import { getCurrentUser } from "@/services/auth.service";
import { resolveAuthorizedShop } from "@/lib/tenant-guard";
import { exportOrdersToCSVData, TimeframeType } from "@/services/order.service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return new Response("Unauthorized", { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const requestedShopId = searchParams.get("shopId");

    let shopId: string;
    try {
      shopId = await resolveAuthorizedShop(user, requestedShopId);
    } catch (authErr: any) {
      return new Response(authErr?.message || "Forbidden", {
        status: authErr?.message?.includes("Forbidden") ? 403 : 400,
      });
    }

    const tab = searchParams.get("tab") || "ALL";
    const search = searchParams.get("search") || "";
    const timeframe = (searchParams.get("timeframe") || "30d") as TimeframeType;
    const filter = (searchParams.get("filter") || "ALL").toUpperCase();
    const paymentMethod = searchParams.get("paymentMethod") || "ALL";
    const hasDues = searchParams.get("hasDues") === "true" || searchParams.get("hasDues") === "1";

    const csvContent = await exportOrdersToCSVData({
      shopId,
      tab,
      search,
      timeframe,
      filter,
      paymentMethod,
      hasDues,
    });

    const timestamp = new Date().toISOString().slice(0, 10);
    const filename = `orders-export-${timestamp}.csv`;

    return new Response(csvContent, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-cache, no-store, must-revalidate",
        "Pragma": "no-cache",
        "Expires": "0",
      },
    });
  } catch (error: any) {
    console.error("Error exporting orders CSV:", error);
    return new Response(error.message || "Internal Server Error", { status: 500 });
  }
}
