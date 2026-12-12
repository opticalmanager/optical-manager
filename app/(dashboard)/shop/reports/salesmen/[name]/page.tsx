import { redirect } from "next/navigation";
import { getCurrentUser } from "@/services/auth.service";
import { getSalespersonDetailReport } from "@/services/report.service";
import { getShopById } from "@/services/shop.service";
import { hasModulePermission } from "@/utils/permissions";
import { AccessDenied } from "@/components/shop/AccessDenied";
import { SalespersonDetailClient } from "@/components/shop/SalespersonDetailClient";

export const metadata = {
  title: "Salesperson Report | Optical Manager",
  description: "Detailed itemized sales ledger, categories, HSN codes, and Excel/PDF exports for a salesperson.",
};

interface PageProps {
  params: Promise<{ name: string }>;
  searchParams: Promise<{ from?: string; to?: string }>;
}

export default async function ShopSalespersonDetailPage({ params, searchParams }: PageProps) {
  const user = await getCurrentUser();
  if (!user || !user.organizationId || !user.shopId) {
    redirect("/login");
  }

  if (!hasModulePermission(user, "reports")) {
    return (
      <AccessDenied
        moduleName="Salesperson Report"
        userRole={user.customRoleName || user.role}
      />
    );
  }

  const { name } = await params;
  const query = await searchParams;
  const end = new Date();
  const start = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const from = query.from || start.toISOString().split("T")[0];
  const to = query.to || end.toISOString().split("T")[0];

  const [data, shop] = await Promise.all([
    getSalespersonDetailReport(user.shopId, name, from, to, user.organizationId),
    getShopById(user.shopId, user.organizationId),
  ]);

  return (
    <SalespersonDetailClient
      data={data}
      shopId={user.shopId}
      basePath="/shop/reports"
      fromDate={from}
      toDate={to}
      scopeLabel={shop?.name || "Store Outlet"}
    />
  );
}
