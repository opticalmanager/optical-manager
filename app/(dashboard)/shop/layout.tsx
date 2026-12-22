import { redirect } from "next/navigation";
import { getCurrentUser } from "@/services/auth.service";
import { getShopById, getShopsByOrganization } from "@/services/shop.service";
import { getOrganizationById } from "@/services/organization.service";
import { getPendingIncomingTransferCount } from "@/services/stock-transfer.service";
import { ShopLayoutClient } from "@/components/layout/ShopLayoutClient";
import { exitShopConsoleAction } from "@/actions/auth.actions";
import { getInternalShopDisplayName } from "@/utils/shop-settings";
import { canUserSwitchBranches } from "@/utils/permissions";
import { Sparkles, ArrowLeft } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function ShopDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  
  if (!user || !user.organizationId) {
    redirect("/login");
  }
  
  // Allow both Shop Managers and Owners with an active shop context
  if (user.role !== "SHOP_MANAGER" && user.role !== "OWNER") {
    redirect("/login");
  }

  if (user.role === "OWNER" && !user.shopId) {
    redirect("/owner");
  }
  
  if (!user.isActive) {
    redirect("/login?error=deactivated");
  }

  // Fetch shop metadata on the server to display in layout widgets
  let shop: any = null;
  if (user.shopId) {
    try {
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Shop lookup timeout")), 8000)
      );
      shop = await Promise.race([
        getShopById(user.shopId, user.organizationId),
        timeoutPromise,
      ]);
    } catch (shopErr) {
      console.warn("[ShopDashboardLayout] Shop lookup offline fallback:", shopErr);
      shop = {
        id: user.shopId,
        name: "Corporate Outlet",
        address: null,
        organizationId: user.organizationId,
      };
    }
  }

  // Fetch organization metadata with offline resilience
  let organization: any = null;
  if (user.organizationId) {
    try {
      const orgTimeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Org lookup timeout")), 8000)
      );
      organization = await Promise.race([
        getOrganizationById(user.organizationId),
        orgTimeoutPromise,
      ]);
    } catch (orgErr) {
      console.warn("[ShopDashboardLayout] Org lookup offline fallback:", orgErr);
    }
  }

  const effectiveOrganizationName =
    organization?.name || shop?.name || "OPTICAL STORE";
  const internalShopName = getInternalShopDisplayName(shop, "Corporate Outlet");

  let availableShops: Array<{ id: string; name: string; displayName: string }> = [];
  const allowBranchSwitch = canUserSwitchBranches(user);
  if (allowBranchSwitch && user.organizationId) {
    try {
      const orgShops = await Promise.race([
        getShopsByOrganization(user.organizationId),
        new Promise<any[]>((resolve) => setTimeout(() => resolve([]), 2500)),
      ]);
      availableShops = orgShops.map((s) => ({
        id: s.id,
        name: s.name,
        displayName: getInternalShopDisplayName(s, s.name),
      }));
    } catch {
      availableShops = [];
    }
  }
  const canSwitchBranches = allowBranchSwitch && availableShops.length > 1;

  let pendingTransferCount = 0;
  if (user.shopId && user.organizationId) {
    try {
      pendingTransferCount = await Promise.race([
        getPendingIncomingTransferCount(user.shopId, user.organizationId),
        new Promise<number>((resolve) => setTimeout(() => resolve(0), 1500)),
      ]);
    } catch {
      pendingTransferCount = 0;
    }
  }

  return (
    <div className="flex flex-col h-screen overflow-hidden bg-[#F6F7F9] print:h-auto print:overflow-visible print:bg-white print:block">
      {user.isImpersonating && (
        <div className="bg-indigo-900 text-white px-4 sm:px-6 py-2 sm:py-2.5 flex items-center justify-between gap-3 border-b border-indigo-950 shrink-0 shadow-md z-40 relative print:hidden">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 text-indigo-200 shrink-0 animate-pulse" />
            <span className="text-[11px] sm:text-xs font-bold tracking-wider uppercase truncate">
              Owner Console <span className="mx-1.5 text-indigo-400">•</span> Managing Branch: <strong className="font-extrabold text-white text-xs sm:text-sm normal-case">{internalShopName}</strong>
            </span>
          </div>
          <form action={exitShopConsoleAction} className="shrink-0">
            <button
              type="submit"
              className="flex items-center gap-1.5 bg-white text-indigo-900 px-3 py-1 sm:px-4 sm:py-1.5 rounded-lg text-xs font-extrabold hover:bg-indigo-50 active:bg-indigo-100 transition-all shadow-xs cursor-pointer border-none"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Back to Owner Portal</span>
              <span className="sm:hidden">Exit</span>
            </button>
          </form>
        </div>
      )}
      <ShopLayoutClient
        user={user}
        shop={shop}
        organizationName={effectiveOrganizationName}
        pendingTransferCount={pendingTransferCount}
        availableShops={availableShops}
        canSwitchBranches={canSwitchBranches}
      >
        {children}
      </ShopLayoutClient>
    </div>
  );
}
