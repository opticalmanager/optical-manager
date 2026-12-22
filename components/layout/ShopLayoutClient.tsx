"use client";

import React, { useState, useEffect } from "react";
import { usePathname } from "next/navigation";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";
import { OfflineProvider } from "@/components/providers/OfflineProvider";
import { offlineDB } from "@/lib/offline/db";
import { getInternalShopDisplayName } from "@/utils/shop-settings";

interface BranchOption {
  id: string;
  name: string;
  displayName: string;
}

interface ShopLayoutClientProps {
  children: React.ReactNode;
  user: any;
  shop: any;
  organizationName?: string;
  pendingTransferCount?: number;
  availableShops?: BranchOption[];
  canSwitchBranches?: boolean;
}

export function ShopLayoutClient({
  children,
  user,
  shop,
  organizationName,
  pendingTransferCount = 0,
  availableShops = [],
  canSwitchBranches = false,
}: ShopLayoutClientProps) {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const pathname = usePathname();

  const activeShopId = shop?.id || user?.shopId || null;
  const homeShopId = user?.homeShopId || (user?.role === "SHOP_MANAGER" ? user?.shopId : null) || null;
  const isViewingOtherBranch = Boolean(
    user?.role === "SHOP_MANAGER" &&
      (user?.isViewingOtherBranch || (homeShopId && activeShopId && activeShopId !== homeShopId))
  );
  // Strict home-branch isolation: SHOP_MANAGER offline storage & sync ONLY ever bind to homeShopId
  const offlineShopId =
    user?.role === "SHOP_MANAGER" ? homeShopId || activeShopId : activeShopId;
  const homeBranchName =
    availableShops.find((s) => s.id === homeShopId)?.displayName || undefined;

  // Load sidebar collapse preference from localStorage on mount
  useEffect(() => {
    const saved = localStorage.getItem("optical_manager_sidebar_collapsed");
    if (saved === "true") {
      setIsCollapsed(true);
    }
  }, []);

  const [offlineResolvedShopName, setOfflineResolvedShopName] = useState<string | null>(null);
  const internalShopName =
    offlineResolvedShopName || getInternalShopDisplayName(shop, "Corporate Outlet");

  // If SSR timed out and passed fallback shop, hydrate nickname/name from local IndexedDB
  // Only when viewing the offline-cached home branch so another branch never displays home store's name
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!activeShopId || isViewingOtherBranch) return;
    if (shop && shop.name !== "Corporate Outlet") {
      setOfflineResolvedShopName(null);
      return;
    }
    offlineDB.cached_shop_profile
      .get(activeShopId)
      .then((cached) => {
        if (cached) {
          setOfflineResolvedShopName(getInternalShopDisplayName(cached, "Corporate Outlet"));
        }
      })
      .catch(() => {});
  }, [shop, activeShopId, isViewingOtherBranch]);

  // Persist user and offline home shop context into local offline databanks
  useEffect(() => {
    if (user) {
      const effectiveOrgName = organizationName || internalShopName || "Optical Store";
      const persistedOfflineShopName = isViewingOtherBranch
        ? homeBranchName || effectiveOrgName
        : internalShopName;

      offlineDB.saveUserSession({
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        shopId: offlineShopId,
        organizationId: user.organizationId,
        shopName: persistedOfflineShopName,
      });
      if (typeof window !== "undefined") {
        if (effectiveOrgName) {
          localStorage.setItem("om_organization_name", effectiveOrgName);
        }
        if (offlineShopId) {
          localStorage.setItem("om_active_shop_id", offlineShopId);
        }
        localStorage.setItem(
          "om_cached_user",
          JSON.stringify({
            id: user.id,
            fullName: user.fullName,
            email: user.email,
            role: user.role,
            shopId: offlineShopId,
            shopName: persistedOfflineShopName,
            organizationName: effectiveOrgName,
          })
        );
      }
    }
  }, [user, offlineShopId, organizationName, internalShopName, isViewingOtherBranch, homeBranchName]);

  const handleToggleCollapse = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem("optical_manager_sidebar_collapsed", String(next));
      return next;
    });
  };

  // Close mobile sidebar drawer whenever route path changes
  useEffect(() => {
    setIsSidebarOpen(false);
  }, [pathname]);

  return (
    <OfflineProvider
      shopId={offlineShopId}
      activeShopId={activeShopId}
      homeShopId={homeShopId}
      homeBranchName={homeBranchName}
      isViewingOtherBranch={isViewingOtherBranch}
    >
      <div className="flex flex-1 overflow-hidden relative print:block print:overflow-visible print:h-auto print:static">
        {/* Desktop Sidebar (visible on desktop monitors) */}
        <div className="hidden lg:flex shrink-0 transition-all duration-300 h-full print:hidden" data-sidebar="true">
          <Sidebar 
            shopName={shop ? internalShopName : undefined} 
            shopAddress={shop?.address || undefined} 
            isCollapsed={isCollapsed}
            onToggleCollapse={handleToggleCollapse}
            permissions={user?.permissions}
            role={user?.role}
            pendingTransferCount={pendingTransferCount}
          />
        </div>

        {/* Mobile Sidebar overlay drawer */}
        {isSidebarOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden print:hidden">
            {/* Blur Glassmorphic Backdrop overlay */}
            <div
              onClick={() => setIsSidebarOpen(false)}
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs transition-opacity duration-300 animate-in fade-in"
            />

            {/* Drawer Menu Container */}
            <div className="relative flex w-64 max-w-xs flex-1 flex-col bg-slate-50 border-r border-slate-200 animate-in slide-in-from-left duration-300 shadow-2xl h-full">
              <Sidebar
                shopName={shop ? internalShopName : undefined}
                shopAddress={shop?.address || undefined}
                showCloseButton
                onClose={() => setIsSidebarOpen(false)}
                permissions={user?.permissions}
                role={user?.role}
                pendingTransferCount={pendingTransferCount}
              />
            </div>
          </div>
        )}

        {/* Main content display column */}
        <div className="flex flex-1 flex-col overflow-hidden print:block print:overflow-visible print:h-auto print:static min-w-0">
          <Topbar
            user={user}
            shopName={internalShopName}
            onMenuClick={() => setIsSidebarOpen(true)}
            availableShops={availableShops}
            activeShopId={activeShopId || undefined}
            homeShopId={homeShopId}
            canSwitchBranches={canSwitchBranches}
            isViewingOtherBranch={isViewingOtherBranch}
          />
          <main className="flex-1 overflow-y-auto bg-[#F6F7F9] p-4 md:p-8 print:p-0 print:m-0 print:overflow-visible print:h-auto print:bg-white print:block">
            <div key={activeShopId || "default"} className="contents">
              {children}
            </div>
          </main>
        </div>
      </div>
    </OfflineProvider>
  );
}
