import { redirect } from "next/navigation";
import { getCurrentUser } from "@/services/auth.service";
import { getCustomersPaginated } from "@/services/customer.service";
import { getShopsByOrganization } from "@/services/shop.service";
import { hasModulePermission } from "@/utils/permissions";
import { AccessDenied } from "@/components/shop/AccessDenied";
import { CustomerRecordsClient } from "@/components/shop/CustomerRecordsClient";

export default async function CustomersPage() {
  const user = await getCurrentUser();

  if (!user || !user.organizationId) {
    redirect("/login");
  }

  if (!hasModulePermission(user, "customers")) {
    return (
      <AccessDenied
        moduleName="Patients & Customers"
        userRole={user.customRoleName || user.role}
      />
    );
  }

  let shopId = user.shopId;
  if (!shopId && user.role === "OWNER" && user.organizationId) {
    try {
      const orgShops = await getShopsByOrganization(user.organizationId);
      if (orgShops.length > 0) {
        shopId = orgShops[0].id;
      }
    } catch {}
  }

  if (!shopId) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] space-y-4">
        <p className="text-slate-500 font-semibold">No active shop associated with your session.</p>
      </div>
    );
  }

  let initialData: Awaited<ReturnType<typeof getCustomersPaginated>> | null = null;
  try {
    initialData = await getCustomersPaginated({
      shopId,
      organizationId: user.organizationId,
      page: 1,
      pageSize: 25,
    });
  } catch (err) {
    console.warn("[CustomersPage] Failed to fetch paginated customers (offline fallback):", err);
    initialData = null;
  }

  return (
    <CustomerRecordsClient
      initialCustomers={initialData?.items || []}
      initialTotalCount={initialData?.totalCount}
      initialKpis={initialData?.kpis}
      initialReferredBy={initialData?.uniqueReferredBy}
      initialDoctors={initialData?.uniqueDoctors}
      activeShopId={shopId}
    />
  );
}
