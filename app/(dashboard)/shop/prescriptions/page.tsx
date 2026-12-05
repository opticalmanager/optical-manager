import { redirect } from "next/navigation";
import { getCurrentUser } from "@/services/auth.service";
import { getPrescriptionsPaginatedByShop } from "@/services/prescription.service";
import { getShopsByOrganization } from "@/services/shop.service";
import { hasModulePermission } from "@/utils/permissions";
import { AccessDenied } from "@/components/shop/AccessDenied";
import { PrescriptionsLedgerClient } from "@/components/shop/PrescriptionsLedgerClient";

export default async function PrescriptionsPage() {
  const user = await getCurrentUser();
  if (!user || !user.organizationId) {
    redirect("/login");
  }

  if (!hasModulePermission(user, "customers") && !hasModulePermission(user, "sales")) {
    return (
      <AccessDenied
        moduleName="Prescriptions"
        userRole={user.customRoleName || user.role}
      />
    );
  }

  let shopId = user.shopId;
  if (!shopId && user.role === "OWNER" && user.organizationId) {
    try {
      const orgShops = await getShopsByOrganization(user.organizationId);
      if (orgShops.length > 0) shopId = orgShops[0].id;
    } catch {}
  }

  if (!shopId) {
    return <div className="p-6 text-slate-500 font-semibold">No active shop selected.</div>;
  }

  let data: Awaited<ReturnType<typeof getPrescriptionsPaginatedByShop>> = {
    items: [],
    totalCount: 0,
    page: 1,
    pageSize: 25,
    kpis: {
      totalRecords: 0,
      todaysExams: 0,
      spectacleCount: 0,
      contactLensCount: 0,
    },
  };
  try {
    data = await getPrescriptionsPaginatedByShop({
      shopId,
      organizationId: user.organizationId,
      page: 1,
      pageSize: 25,
    });
  } catch (err) {
    console.warn("[PrescriptionsPage] Failed to fetch paginated prescriptions:", err);
  }

  return (
    <PrescriptionsLedgerClient
      initialItems={data.items}
      initialTotalCount={data.totalCount}
      initialKpis={data.kpis}
    />
  );
}
