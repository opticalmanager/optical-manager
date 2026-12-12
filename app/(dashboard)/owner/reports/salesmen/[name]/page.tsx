import { redirect } from "next/navigation";
import { getCurrentUser } from "@/services/auth.service";
import { getSalespersonDetailReport } from "@/services/report.service";
import { getShopsByOrganization } from "@/services/shop.service";
import { getInternalShopDisplayName } from "@/utils/shop-settings";
import { SalespersonDetailClient } from "@/components/shop/SalespersonDetailClient";

export const metadata = {
  title: "Salesperson Report (Owner) | Optical Manager",
  description: "Cross-branch itemized sales ledger, categories, HSN codes, and Excel/PDF exports for a salesperson.",
};

interface PageProps {
  params: Promise<{ name: string }>;
  searchParams: Promise<{ from?: string; to?: string; shopId?: string }>;
}

export default async function OwnerSalespersonDetailPage({ params, searchParams }: PageProps) {
  const user = await getCurrentUser();
  if (!user || !user.organizationId) {
    redirect("/login");
  }

  const { name } = await params;
  const query = await searchParams;
  const currentShopId = query.shopId || "all";

  const end = new Date();
  const start = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const from = query.from || start.toISOString().split("T")[0];
  const to = query.to || end.toISOString().split("T")[0];

  const [data, orgShops] = await Promise.all([
    getSalespersonDetailReport(currentShopId, name, from, to, user.organizationId),
    getShopsByOrganization(user.organizationId),
  ]);

  let scopeLabel = "All Branches";
  if (currentShopId !== "all") {
    const matched = orgShops.find((s) => s.id === currentShopId);
    if (matched) scopeLabel = getInternalShopDisplayName(matched);
  }

  return (
    <SalespersonDetailClient
      data={data}
      shopId={currentShopId}
      basePath="/owner/reports"
      fromDate={from}
      toDate={to}
      scopeLabel={scopeLabel}
    />
  );
}
