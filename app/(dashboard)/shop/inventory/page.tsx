import { getCurrentUser } from "@/services/auth.service";
import { getInventoryPaginated } from "@/services/inventory.service";
import { getShopsByOrganization } from "@/services/shop.service";
import { AlertCircle } from "lucide-react";
import { InventoryDashboardClient } from "@/components/shop/InventoryDashboardClient";

import { getOrganizationCategories } from "@/services/category.service";
import { getShowOnlyActiveSkuCounts } from "@/services/customization.service";
import { hasModulePermission } from "@/utils/permissions";
import { AccessDenied } from "@/components/shop/AccessDenied";

interface PageProps {
  searchParams: Promise<{
    category?: string;
    sort?: string;
    filter?: string;
  }>;
}

export default async function InventoryPage({ searchParams }: PageProps) {
  const user = await getCurrentUser();
  if (!hasModulePermission(user, "inventory")) {
    return (
      <AccessDenied
        moduleName="Inventory & Stock"
        userRole={user?.customRoleName || user?.role}
      />
    );
  }

  let shopId = user?.shopId;

  if (!shopId && user?.role === "OWNER" && user?.organizationId) {
    try {
      const orgShops = await getShopsByOrganization(user.organizationId);
      if (orgShops.length > 0) {
        shopId = orgShops[0].id;
      }
    } catch {}
  }

  if (!shopId) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] text-center p-6 bg-white border rounded-2xl shadow-sm">
        <AlertCircle className="h-10 w-10 text-rose-500 mb-2" />
        <h3 className="text-lg font-bold text-slate-800">No Associated Shop</h3>
        <p className="text-sm text-slate-500 mt-1 max-w-sm">
          Please contact your administrator to associate your profile with an active shop outlet.
        </p>
      </div>
    );
  }

  const params = await searchParams;
  const initialCategory = params.category || "";
  const initialSort = params.sort || "SKU";
  const initialFilter = params.filter || "";

  let categories: any[] = [];
  let showOnlyActiveSkuCounts = false;
  if (user?.organizationId) {
    try {
      const [cats, onlyActive] = await Promise.all([
        getOrganizationCategories(user.organizationId),
        getShowOnlyActiveSkuCounts(user.organizationId),
      ]);
      categories = cats;
      showOnlyActiveSkuCounts = onlyActive;
    } catch {}
  }

  let initialData: Awaited<ReturnType<typeof getInventoryPaginated>> | null = null;
  try {
    initialData = await getInventoryPaginated({
      shopId,
      category: initialCategory,
      filter: initialFilter,
      sort: initialSort,
      includeInactive: false,
      showOnlyActiveSkuCounts,
      page: 1,
      pageSize: 25,
    });
  } catch (err) {
    console.warn("[InventoryPage] Failed to fetch paginated inventory (offline fallback):", err);
    initialData = null;
  }

  return (
    <InventoryDashboardClient
      initialItems={initialData?.items || []}
      initialTotalCount={initialData?.totalCount}
      initialKpis={initialData?.kpis}
      initialCategory={initialCategory}
      initialFilter={initialFilter}
      initialSort={initialSort}
      categories={categories}
      showOnlyActiveSkuCounts={showOnlyActiveSkuCounts}
    />
  );
}
