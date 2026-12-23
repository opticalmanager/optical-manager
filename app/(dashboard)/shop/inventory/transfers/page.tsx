import { AlertCircle } from "lucide-react";
import { getCurrentUser } from "@/services/auth.service";
import { resolveAuthorizedShop } from "@/lib/tenant-guard";
import { hasModulePermission } from "@/utils/permissions";
import { AccessDenied } from "@/components/shop/AccessDenied";
import { getStockTransferWorkspaceData } from "@/services/stock-transfer.service";
import { isBillToBillEnabledForShop } from "@/services/customization.service";
import { StockTransferClient } from "@/components/shop/StockTransferClient";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Stock Transfers | Optical Manager",
  description:
    "Dispatch optical stock across multi-branch stores, scan barcodes, and approve incoming store receipts.",
};

interface PageProps {
  searchParams: Promise<{ tab?: string }>;
}

export default async function StockTransfersPage({ searchParams }: PageProps) {
  const user = await getCurrentUser();
  if (!hasModulePermission(user, "inventory")) {
    return (
      <AccessDenied
        moduleName="Stock Transfers"
        userRole={user?.customRoleName || user?.role}
      />
    );
  }

  let shopId = "";
  if (user) {
    try {
      shopId = await resolveAuthorizedShop(user);
    } catch {
      shopId = "";
    }
  }

  if (!shopId || !user?.organizationId) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] text-center p-6 bg-white border rounded-2xl shadow-sm">
        <AlertCircle className="h-10 w-10 text-rose-500 mb-2" />
        <h3 className="text-lg font-bold text-slate-800">No Associated Store</h3>
        <p className="text-sm text-slate-500 mt-1 max-w-sm">
          Please select an active store branch to manage inter-store stock transfers.
        </p>
      </div>
    );
  }

  const params = await searchParams;
  const initialTab =
    params.tab === "received"
      ? "received"
      : params.tab === "history"
      ? "history"
      : "dispatch";

  const [workspaceData, showBillToBill] = await Promise.all([
    getStockTransferWorkspaceData(shopId, user.organizationId),
    isBillToBillEnabledForShop(user.organizationId, shopId),
  ]);

  return (
    <StockTransferClient
      initialData={workspaceData}
      initialTab={initialTab}
      showBillToBill={showBillToBill}
    />
  );
}
