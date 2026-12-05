import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/services/auth.service";
import {
  getDashboardYearPortion,
  getDashboardDistinctRollup,
} from "@/services/dashboard.service";
import { resolveAuthorizedShop } from "@/lib/tenant-guard";
import { hasModulePermission } from "@/utils/permissions";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user || !user.organizationId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!hasModulePermission(user, "analytics") && !hasModulePermission(user, "dashboard")) {
      return NextResponse.json(
        { error: "Forbidden: You do not have permission to view dashboard analytics." },
        { status: 403 }
      );
    }

    const searchParams = req.nextUrl.searchParams;
    const requestedShopId = (searchParams.get("shopId") || "").trim();
    const mode = (searchParams.get("mode") || "year").trim();

    let effectiveShopId: string;
    if (requestedShopId === "all") {
      if (user.role !== "OWNER" && user.role !== "SUPER_ADMIN") {
        return NextResponse.json(
          { error: "Forbidden: Only owners can query chain-wide portions." },
          { status: 403 }
        );
      }
      effectiveShopId = "all";
    } else {
      effectiveShopId = await resolveAuthorizedShop(user, requestedShopId || undefined);
    }

    if (mode === "distinct-rollup") {
      const rollup = await getDashboardDistinctRollup(effectiveShopId, user.organizationId);
      return NextResponse.json(
        { mode: "distinct-rollup", rollup },
        {
          status: 200,
          headers: { "Cache-Control": "private, max-age=15" },
        }
      );
    }

    const yearRaw = searchParams.get("year");
    const year = yearRaw ? parseInt(yearRaw, 10) : NaN;
    if (!Number.isFinite(year) || year < 1990 || year > 2100) {
      return NextResponse.json({ error: "Invalid year parameter." }, { status: 400 });
    }

    const portion = await getDashboardYearPortion(effectiveShopId, user.organizationId, year);
    const currentYear = new Date().getFullYear();

    return NextResponse.json(
      { mode: "year", year, portion },
      {
        status: 200,
        headers: {
          "Cache-Control": year < currentYear ? "private, max-age=300" : "private, max-age=15",
        },
      }
    );
  } catch (err: any) {
    const msg = err?.message || "Failed to load dashboard portion";
    const status = msg.startsWith("Forbidden") ? 403 : msg === "Unauthorized" ? 401 : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}
