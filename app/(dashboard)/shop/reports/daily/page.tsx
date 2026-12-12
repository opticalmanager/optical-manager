import { Metadata } from "next";
import { getCurrentUser } from "@/services/auth.service";
import { getSingleDayCollectionReport } from "@/services/report.service";
import { hasModulePermission } from "@/utils/permissions";
import { AccessDenied } from "@/components/shop/AccessDenied";
import DailyReportClient from "@/components/shop/DailyReportClient";
import { db } from "@/lib/drizzle";
import { shops } from "@/db/schema";
import { and, eq } from "drizzle-orm";

export const metadata: Metadata = {
  title: "Daily Collection & Cash Drawer Report | Optical Manager",
  description: "Comprehensive day-wise customer collection ledger, cash reconciliation, payment methods, and EOD register audit.",
};

interface PageProps {
  searchParams: Promise<{
    date?: string;
    shopId?: string;
  }>;
}

export default async function DailyReportPage({ searchParams }: PageProps) {
  const user = await getCurrentUser();
  if (!hasModulePermission(user, "reports")) {
    return (
      <AccessDenied
        moduleName="Reports & Financials"
        userRole={user?.customRoleName || user?.role}
      />
    );
  }

  if (!user || !user.organizationId) {
    return (
      <div className="flex h-[50vh] items-center justify-center">
        <div className="text-center">
          <h2 className="text-lg font-bold text-slate-800">Unauthorized</h2>
          <p className="text-xs font-semibold text-slate-400 mt-1">
            Please log in again to view daily reports.
          </p>
        </div>
      </div>
    );
  }

  const params = await searchParams;
  const isOwner = user.role === "OWNER" || user.role === "SUPER_ADMIN";
  const targetShopId = isOwner
    ? params.shopId || user.shopId || "all"
    : user.shopId || "";

  if (!targetShopId) {
    return (
      <div className="flex h-[50vh] items-center justify-center">
        <div className="text-center">
          <h2 className="text-lg font-bold text-slate-800">No shop assigned</h2>
          <p className="text-xs font-semibold text-slate-400 mt-1">
            Please contact system administrator to assign a shop.
          </p>
        </div>
      </div>
    );
  }

  const todayStr = new Date().toISOString().split("T")[0];
  const dateStr = params.date || todayStr;

  const [data, shopRows] = await Promise.all([
    getSingleDayCollectionReport(targetShopId, dateStr, user.organizationId),
    targetShopId !== "all"
      ? db
          .select({
            id: shops.id,
            name: shops.name,
            phone: shops.phone,
            settings: shops.settings,
          })
          .from(shops)
          .where(and(eq(shops.id, targetShopId), eq(shops.organizationId, user.organizationId)))
          .limit(1)
      : db
          .select({
            id: shops.id,
            name: shops.name,
            phone: shops.phone,
            settings: shops.settings,
          })
          .from(shops)
          .where(eq(shops.organizationId, user.organizationId))
          .limit(1),
  ]);

  const activeShop = shopRows[0];

  return (
    <DailyReportClient
      data={data}
      shopId={targetShopId}
      shopName={targetShopId === "all" ? "All Stores" : activeShop?.name || "Optical Store"}
      shopPhone={activeShop?.phone || ""}
      shopSettings={activeShop?.settings || null}
    />
  );
}
