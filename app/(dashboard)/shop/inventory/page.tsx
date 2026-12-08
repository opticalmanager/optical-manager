import { getCurrentUser } from "@/services/auth.service";
import { getInventoryPaginated } from "@/services/inventory.service";
import { getShopsByOrganization } from "@/services/shop.service";
import { AlertCircle } from "lucide-react";
import { InventoryDashboardClient } from "@/components/shop/InventoryDashboardClient";

import { getOrganizationCategories } from "@/services/category.service";
import {
  getAllowCrossStoreInventoryView,
  getShowOnlyActiveSkuCounts,
} from "@/services/customization.service";
import { hasModulePermission } from "@/utils/permissions";
import { AccessDenied } from "@/components/shop/AccessDenied";
import { getInternalShopDisplayName } from "@/utils/shop-settings";
import {
  resolveCrossStoreInventoryAccess,
  type InventoryStoreOption,
} from "@/lib/inventory-store-scope";

interface PageProps {
  searchParams: Promise<{
    category?: string;
    sort?: string;
    filter?: string;
    shopId?: string;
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

  const params = await searchParams;
  const initialCategory = params.category || "";
  const initialSort = params.sort || "SKU";
  const initialFilter = params.filter || "";

  let categories: any[] = [];
  let showOnlyActiveSkuCounts = false;
  let allowCrossStoreView = true;
  let orgStoreOptions: InventoryStoreOption[] = [];

  if (user?.organizationId) {
    try {
      const [cats, onlyActive, allowCrossStore, orgShops] = await Promise.all([
        getOrganizationCategories(user.organizationId),
        getShowOnlyActiveSkuCounts(user.organizationId),
        getAllowCrossStoreInventoryView(user.organizationId),
        getShopsByOrganization(user.organizationId),
      ]);
      categories = cats;
      showOnlyActiveSkuCounts = onlyActive;
      allowCrossStoreView = allowCrossStore;
      orgStoreOptions = orgShops.map((shop) => ({
        id: shop.id,
        name: shop.name,
        displayName: getInternalShopDisplayName(shop),
      }));
    } catch {}
  }

  let ownShopId = user?.shopId || "";
  if (!ownShopId && user?.role === "OWNER" && orgStoreOptions.length > 0) {
    ownShopId = orgStoreOptions[0].id;
  }

  if (!ownShopId) {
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

  const storeScope = resolveCrossStoreInventoryAccess({
    ownShopId,
    requestedShopId: params.shopId,
    orgShops: orgStoreOptions,
    allowCrossStoreToggle: allowCrossStoreView,
  });

  let initialData: Awaited<ReturnType<typeof getInventoryPaginated>> | null = null;
  try {
    initialData = await getInventoryPaginated({
      shopId: storeScope.activeShopId,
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
      ownShopId={ownShopId}
      initialSelectedShopId={storeScope.activeShopId}
      canSwitchStores={storeScope.canSwitchStores}
      availableShops={storeScope.availableShops}
    />
  );
}
