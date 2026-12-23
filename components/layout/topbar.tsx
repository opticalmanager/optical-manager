"use client";

import React, { useState, useEffect, useRef, useTransition } from "react";
import { useRouter, usePathname } from "next/navigation";
import { 
  Search, 
  Bell, 
  LogOut, 
  ChevronDown, 
  Loader2, 
  User, 
  ReceiptText, 
  Package, 
  ArrowRight,
  Sparkles,
  Menu,
  Download,
  Monitor,
  RefreshCw,
  WifiOff,
  Store,
  X
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useOffline } from "@/components/providers/OfflineProvider";
import { SyncStatusControls } from "@/components/layout/SyncStatusControls";
import { searchOfflineUnified } from "@/lib/offline/search";
import { switchActiveBranchAction } from "@/actions/auth.actions";

interface BranchOption {
  id: string;
  name: string;
  displayName: string;
}

interface TopbarProps {
  user?: {
    fullName: string;
    email: string;
    avatarUrl?: string | null;
    role?: string;
  } | null;
  shopName: string;
  onMenuClick?: () => void;
  availableShops?: BranchOption[];
  activeShopId?: string;
  homeShopId?: string | null;
  canSwitchBranches?: boolean;
  isViewingOtherBranch?: boolean;
}

function getBranchSwitchRedirectPath(pathname: string): string | null {
  if (/^\/shop\/orders\/[^/]+/.test(pathname)) return "/shop/orders";
  if (/^\/shop\/invoices\/offline\/[^/]+/.test(pathname)) return "/shop/orders";
  if (/^\/shop\/invoices\/(?!new(?:\/|$)|import(?:\/|$))[^/]+/.test(pathname)) return "/shop/orders";
  if (/^\/shop\/customers\/[^/]+/.test(pathname)) return "/shop/customers";
  if (/^\/shop\/purchases\/(?!new(?:\/|$)|vendors(?:\/|$))[^/]+/.test(pathname)) return "/shop/purchases";
  if (/^\/shop\/receipts\/[^/]+/.test(pathname)) return "/shop/orders";
  if (/^\/shop\/prescriptions\/[^/]+/.test(pathname)) return "/shop/customers";
  if (/^\/shop\/inventory\/edit\/[^/]+/.test(pathname)) return "/shop/inventory";
  return null;
}

export function Topbar({
  user,
  shopName,
  onMenuClick,
  availableShops = [],
  activeShopId,
  homeShopId = null,
  canSwitchBranches = false,
  isViewingOtherBranch = false,
}: TopbarProps) {
  const router = useRouter();
  const supabase = createClient();
  const { isOnline, isSyncing, pendingCount, isInstallable, installPwa, syncNow } = useOffline();
  const [isSwitchingBranch, startBranchTransition] = useTransition();
  
  const pathname = usePathname();
  const showBranchSwitcher = Boolean(canSwitchBranches && availableShops.length > 1);
  const currentBranchId = activeShopId || (user as any)?.shopId || "";
  const isNonHomeBranchSelected = Boolean(
    isViewingOtherBranch || (homeShopId && currentBranchId && currentBranchId !== homeShopId)
  );
  
  // Dropdown states
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  
  // Search autocomplete states
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<{
    customers: any[];
    inventory: any[];
    invoices: any[];
  }>({ customers: [], inventory: [], invoices: [] });
  const [isSearching, setIsSearching] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [activeResultIndex, setActiveResultIndex] = useState(-1);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchRequestIdRef = useRef(0);

  // Flattened ordered list of autocomplete results for ArrowUp/ArrowDown/Enter keyboard nav
  const flatSearchResults = React.useMemo(() => {
    const list: Array<{ key: string; href: string }> = [];
    for (const c of searchResults.customers) {
      if (c?.id) list.push({ key: `c-${c.id}`, href: `/shop/customers/${c.id}` });
    }
    for (const item of searchResults.inventory) {
      if (item?.id) list.push({ key: `i-${item.id}`, href: `/shop/inventory/edit/${item.id}` });
    }
    for (const inv of searchResults.invoices) {
      if (inv?.id) list.push({ key: `v-${inv.id}`, href: `/shop/invoices/${inv.id}` });
    }
    return list;
  }, [searchResults]);

  const navigateToSearchResult = (href: string) => {
    setSearchFocused(false);
    setSearchQuery("");
    setActiveResultIndex(-1);
    setSearchResults({ customers: [], inventory: [], invoices: [] });
    searchInputRef.current?.blur();
    router.push(href);
  };

  // Close menus on click outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
      if (searchContainerRef.current && !searchContainerRef.current.contains(event.target as Node)) {
        setSearchFocused(false);
        setActiveResultIndex(-1);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Debounced search trigger (Online via API with AbortController, Offline via IndexedDB)
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      searchRequestIdRef.current += 1;
      setSearchResults({ customers: [], inventory: [], invoices: [] });
      setIsSearching(false);
      setActiveResultIndex(-1);
      return;
    }

    const requestId = ++searchRequestIdRef.current;
    const controller = new AbortController();
    setIsSearching(true);
    setActiveResultIndex(-1);

    const delayDebounce = setTimeout(async () => {
      // Offline mode check
      if (!navigator.onLine || !isOnline) {
        if (isNonHomeBranchSelected) {
          if (searchRequestIdRef.current === requestId) {
            setSearchResults({ customers: [], inventory: [], invoices: [] });
            setIsSearching(false);
          }
          return;
        }
        try {
          const offlineTargetShopId = homeShopId || (user as any)?.shopId || "";
          const offlineData = await searchOfflineUnified(offlineTargetShopId, trimmed);
          if (searchRequestIdRef.current === requestId) {
            setSearchResults({
              customers: offlineData?.customers || [],
              inventory: offlineData?.inventory || [],
              invoices: offlineData?.invoices || [],
            });
          }
        } catch (offlineErr) {
          console.error("Offline autocomplete search failed:", offlineErr);
        } finally {
          if (searchRequestIdRef.current === requestId) {
            setIsSearching(false);
          }
        }
        return;
      }

      try {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(trimmed)}&includeSoldOut=1&shopId=${encodeURIComponent(currentBranchId)}`,
          { signal: controller.signal }
        );
        if (res.ok && searchRequestIdRef.current === requestId) {
          const data = await res.json();
          setSearchResults({
            customers: Array.isArray(data?.customers) ? data.customers : [],
            inventory: Array.isArray(data?.inventory) ? data.inventory : [],
            invoices: Array.isArray(data?.invoices) ? data.invoices : [],
          });
        }
      } catch (err: any) {
        if (err?.name !== "AbortError") {
          console.error("Autocomplete search failed:", err);
        }
      } finally {
        if (searchRequestIdRef.current === requestId) {
          setIsSearching(false);
        }
      }
    }, 250);

    return () => {
      clearTimeout(delayDebounce);
      controller.abort();
    };
  }, [searchQuery, isOnline, user, currentBranchId, homeShopId, isNonHomeBranchSelected]);

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      setSearchFocused(false);
      setActiveResultIndex(-1);
      searchInputRef.current?.blur();
      return;
    }

    if (e.key === "ArrowDown") {
      if (flatSearchResults.length === 0) return;
      e.preventDefault();
      setSearchFocused(true);
      setActiveResultIndex((prev) => {
        const next = prev + 1 >= flatSearchResults.length ? 0 : prev + 1;
        const el = searchContainerRef.current?.querySelector(`[data-search-idx="${next}"]`);
        el?.scrollIntoView({ block: "nearest" });
        return next;
      });
      return;
    }

    if (e.key === "ArrowUp") {
      if (flatSearchResults.length === 0) return;
      e.preventDefault();
      setSearchFocused(true);
      setActiveResultIndex((prev) => {
        const next = prev <= 0 ? flatSearchResults.length - 1 : prev - 1;
        const el = searchContainerRef.current?.querySelector(`[data-search-idx="${next}"]`);
        el?.scrollIntoView({ block: "nearest" });
        return next;
      });
      return;
    }

    if (e.key === "Enter") {
      e.preventDefault();
      if (isSearching) return;
      const target =
        activeResultIndex >= 0 && flatSearchResults[activeResultIndex]
          ? flatSearchResults[activeResultIndex]
          : flatSearchResults[0];
      if (target) {
        navigateToSearchResult(target.href);
      }
    }
  };

  const handleBranchSwitch = (nextShopId: string) => {
    if (!nextShopId || nextShopId === currentBranchId || isSwitchingBranch) return;
    if ((!navigator.onLine || !isOnline) && (!homeShopId || nextShopId !== homeShopId)) {
      toast.error(
        "You are offline. Branch switching requires an internet connection. Offline data is locked to your home branch."
      );
      return;
    }

    startBranchTransition(async () => {
      const res = await switchActiveBranchAction(nextShopId);
      if (!res.success) {
        toast.error(res.message || "Failed to switch branch.");
        return;
      }
      setSearchQuery("");
      setSearchResults({ customers: [], inventory: [], invoices: [] });
      setSearchFocused(false);
      toast.success(`Switched to ${res.shopName || "selected branch"}`);

      const redirectPath = getBranchSwitchRedirectPath(pathname);
      if (redirectPath) {
        router.push(redirectPath);
        router.refresh();
      } else if (typeof window !== "undefined" && window.location.search.includes("shopId=")) {
        const params = new URLSearchParams(window.location.search);
        params.delete("shopId");
        const cleanQs = params.toString();
        router.replace(cleanQs ? `${pathname}?${cleanQs}` : pathname);
        router.refresh();
      } else {
        router.refresh();
      }
    });
  };

  const handleLogout = async () => {
    try {
      toast.success("Logging out...");
      const { performLogout } = await import("@/utils/auth-logout");
      await performLogout("/");
    } catch (error: any) {
      console.error("Logout error:", error);
      toast.error(error.message || "Failed to log out");
    }
  };

  const initials = user?.fullName
    ? user.fullName
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2)
    : "SM";

  const humanReadableRole = user?.role === "SHOP_MANAGER" ? "Shop Manager" : "Owner";

  // Dynamic placeholder based on route
  const searchPlaceholder = pathname.startsWith("/shop/customers")
    ? "Search patient name, ID, or phone..."
    : "Search patients, invoices, or stock...";

  return (
    <header className="flex h-16 shrink-0 items-center justify-between border-b border-[#E5E7EB] bg-white px-4 md:px-8 select-none z-20 print:hidden" data-topbar="true">
      
      {/* Autocomplete Search Bar */}
      <div className="relative flex-1 max-w-md flex items-center gap-2.5" ref={searchContainerRef}>
        {onMenuClick && (
          <button
            type="button"
            onClick={onMenuClick}
            className="lg:hidden p-2 rounded-xl border border-[#E5E7EB] hover:bg-[#F9FAFB] text-[#6B7280] hover:text-[#111827] transition-colors shrink-0 cursor-pointer flex items-center justify-center bg-white"
          >
            <Menu className="h-4 w-4" />
          </button>
        )}
        <div className="flex flex-1 items-center gap-2 rounded-xl bg-[#F6F7F9] border border-[#E5E7EB] px-3.5 py-2 focus-within:ring-2 focus-within:ring-[#2563EB]/20 focus-within:border-[#2563EB] focus-within:bg-white transition-all">
          <Search className="h-4 w-4 text-[#6B7280] shrink-0" />
          <input
            ref={searchInputRef}
            type="text"
            placeholder={searchPlaceholder}
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSearchFocused(true);
            }}
            onFocus={() => setSearchFocused(true)}
            onKeyDown={handleSearchKeyDown}
            aria-label="Global search"
            autoComplete="off"
            className="w-full bg-transparent text-xs outline-none text-slate-800 placeholder:text-slate-400/80 font-medium"
          />
          {isSearching ? (
            <Loader2 className="h-3.5 w-3.5 text-indigo-500 animate-spin shrink-0" />
          ) : searchQuery.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setSearchResults({ customers: [], inventory: [], invoices: [] });
                setActiveResultIndex(-1);
                searchInputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="p-0.5 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer shrink-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        {/* Autocomplete Dropdown floating results */}
        {searchFocused && (searchQuery.trim().length >= 2) && (
          <div className="absolute top-full left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-2xl shadow-xl z-30 overflow-hidden divide-y divide-slate-100 max-h-[380px] overflow-y-auto animate-fade-in">
            
            {/* Loading Indicator */}
            {isSearching && (
              <div className="px-4 py-3 text-xs text-slate-400 flex items-center gap-1.5 justify-center">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" />
                Searching clinical databanks...
              </div>
            )}

            {/* Empty State */}
            {!isSearching && 
              searchResults.customers.length === 0 && 
              searchResults.inventory.length === 0 && 
              searchResults.invoices.length === 0 && (
                <div className="px-4 py-6 text-center text-xs text-slate-400">
                  No matching patients, invoices, or stock items.
                </div>
            )}

            {/* Customers Group */}
            {searchResults.customers.length > 0 && (
              <div className="p-2 space-y-1">
                <div className="px-2 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1">
                  <User className="h-3 w-3 text-slate-400" />
                  Patients
                </div>
                {searchResults.customers.map((c, idx) => {
                  const isActive = activeResultIndex === idx;
                  const isOtherBranch = Boolean(c.shopId && currentBranchId && c.shopId !== currentBranchId && c.shopName);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      data-search-idx={idx}
                      onMouseEnter={() => setActiveResultIndex(idx)}
                      onClick={() => navigateToSearchResult(`/shop/customers/${c.id}`)}
                      className={cn(
                        "w-full text-left px-2 py-1.5 rounded-lg transition-colors flex items-center justify-between text-xs group cursor-pointer",
                        isActive ? "bg-blue-50/80 ring-1 ring-blue-100" : "hover:bg-slate-50"
                      )}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-semibold text-slate-800 truncate">{c.name || c.fullName}</span>
                          {isOtherBranch && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-50 text-amber-700 border border-amber-200/70 shrink-0">
                              {c.shopName}
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-400 block mt-0.5 truncate">
                          Phone: {c.phone || "N/A"}
                          {c.registrationId ? ` • ID: ${c.registrationId}` : ""}
                        </span>
                      </div>
                      <ArrowRight
                        className={cn(
                          "h-3.5 w-3.5 shrink-0 transition-all",
                          isActive
                            ? "text-[#2563EB] opacity-100 translate-x-0"
                            : "text-slate-300 opacity-0 group-hover:opacity-100 translate-x-1 group-hover:translate-x-0"
                        )}
                      />
                    </button>
                  );
                })}
              </div>
            )}

            {/* Inventory Group */}
            {searchResults.inventory.length > 0 && (
              <div className="p-2 space-y-1">
                <div className="px-2 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1">
                  <Package className="h-3 w-3 text-slate-400" />
                  Stock & Assets
                </div>
                {searchResults.inventory.map((item, rawIdx) => {
                  const idx = searchResults.customers.length + rawIdx;
                  const isActive = activeResultIndex === idx;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-search-idx={idx}
                      onMouseEnter={() => setActiveResultIndex(idx)}
                      onClick={() => navigateToSearchResult(`/shop/inventory/edit/${item.id}`)}
                      className={cn(
                        "w-full text-left px-2 py-1.5 rounded-lg transition-colors flex items-center justify-between text-xs group cursor-pointer",
                        isActive ? "bg-blue-50/80 ring-1 ring-blue-100" : "hover:bg-slate-50"
                      )}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-semibold text-slate-800 truncate">{item.productName || item.name}</span>
                          {(item.isActive === false || Number(item.quantity) <= 0) && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-rose-50 text-rose-700 border border-rose-200 shrink-0">
                              Sold Out
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-400 block mt-0.5 truncate">
                          Code: {item.productCode || item.sku || "N/A"}
                          {item.brand ? ` • ${item.brand}` : ""}
                          {item.category ? ` • ${item.category}` : ""}
                        </span>
                      </div>
                      <ArrowRight
                        className={cn(
                          "h-3.5 w-3.5 shrink-0 transition-all",
                          isActive
                            ? "text-[#2563EB] opacity-100 translate-x-0"
                            : "text-slate-300 opacity-0 group-hover:opacity-100 translate-x-1 group-hover:translate-x-0"
                        )}
                      />
                    </button>
                  );
                })}
              </div>
            )}

            {/* Invoices Group */}
            {searchResults.invoices.length > 0 && (
              <div className="p-2 space-y-1">
                <div className="px-2 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1">
                  <ReceiptText className="h-3 w-3 text-slate-400" />
                  Invoices Ledger
                </div>
                {searchResults.invoices.map((inv, rawIdx) => {
                  const idx = searchResults.customers.length + searchResults.inventory.length + rawIdx;
                  const isActive = activeResultIndex === idx;
                  return (
                    <button
                      key={inv.id}
                      type="button"
                      data-search-idx={idx}
                      onMouseEnter={() => setActiveResultIndex(idx)}
                      onClick={() => navigateToSearchResult(`/shop/invoices/${inv.id}`)}
                      className={cn(
                        "w-full text-left px-2 py-1.5 rounded-lg transition-colors flex items-center justify-between text-xs group cursor-pointer",
                        isActive ? "bg-blue-50/80 ring-1 ring-blue-100" : "hover:bg-slate-50"
                      )}
                    >
                      <div className="min-w-0 pr-2">
                        <span className="font-semibold text-slate-800 block truncate">{inv.invoiceNumber}</span>
                        <span className="text-[10px] text-slate-400 block mt-0.5">
                          Total Amount: ₹{Number(inv.total || 0).toLocaleString("en-IN")}
                        </span>
                      </div>
                      <ArrowRight
                        className={cn(
                          "h-3.5 w-3.5 shrink-0 transition-all",
                          isActive
                            ? "text-[#2563EB] opacity-100 translate-x-0"
                            : "text-slate-300 opacity-0 group-hover:opacity-100 translate-x-1 group-hover:translate-x-0"
                        )}
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Header Buttons & Avatar Dropdown */}
      <div className="flex items-center gap-2 sm:gap-3 ml-auto">
        {/* Global Multi-Branch Switcher (visible only for multi-store orgs & permitted users) */}
        {showBranchSwitcher && (
          <div className="relative shrink-0" title={isNonHomeBranchSelected ? "Viewing switched branch (offline cache remains locked to home branch)" : "Switch active branch"}>
            {isSwitchingBranch ? (
              <Loader2 className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#2563eb] animate-spin" />
            ) : (
              <Store
                className={cn(
                  "pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5",
                  isNonHomeBranchSelected ? "text-[#2563eb]" : "text-slate-400"
                )}
              />
            )}
            <select
              aria-label="Switch active branch"
              value={currentBranchId}
              disabled={isSwitchingBranch}
              onChange={(e) => handleBranchSwitch(e.target.value)}
              className={cn(
                "h-9 max-w-[140px] sm:max-w-[190px] md:max-w-[220px] pl-8 pr-7 rounded-xl border text-xs font-bold shadow-xs appearance-none cursor-pointer transition-all focus:outline-none focus:ring-2 focus:ring-[#2563eb]/20 truncate disabled:opacity-60",
                isNonHomeBranchSelected
                  ? "border-[#2563eb] bg-blue-50/70 text-[#2563eb]"
                  : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
              )}
            >
              {availableShops.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.displayName}
                  {homeShopId && branch.id === homeShopId ? " (Home)" : ""}
                </option>
              ))}
            </select>
            <ChevronDown
              className={cn(
                "pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5",
                isNonHomeBranchSelected ? "text-[#2563eb]" : "text-slate-400"
              )}
            />
          </div>
        )}

        {/* Unified Online/Offline & Syncing/Synced Indicator Controls */}
        <SyncStatusControls />

        <button
          onClick={() => router.push("/shop/patients/new")}
          className="h-10 px-4 rounded-xl bg-white border border-[#D1D5DB] hover:bg-[#F9FAFB] text-xs font-semibold text-[#374151] transition-colors cursor-pointer hidden sm:block shadow-2xs"
        >
          Add Patient
        </button>
        <button
          onClick={() => router.push("/shop/invoices/new")}
          className="h-10 w-10 md:w-auto md:px-4 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-xs font-bold text-white shadow-xs transition-colors cursor-pointer flex items-center justify-center gap-1.5 shrink-0"
        >
          <ReceiptText className="h-4 w-4" />
          <span className="hidden md:inline">New Invoice</span>
        </button>
        
        <div className="h-6 w-px bg-[#E5E7EB] mx-0.5 hidden sm:block" />
        
        <button className="h-10 w-10 flex items-center justify-center text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6] rounded-xl transition-colors cursor-pointer bg-transparent">
          <Bell className="h-4.5 w-4.5" />
        </button>
        
        {/* User Dropdown Menus */}
        <div className="relative" ref={dropdownRef}>
          <button
            onClick={() => setDropdownOpen(!dropdownOpen)}
            className="flex items-center gap-2 p-1 rounded-xl hover:bg-slate-100 transition-colors text-left cursor-pointer group"
          >
            {user?.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img 
                src={user.avatarUrl} 
                alt={user.fullName} 
                className="w-8 h-8 rounded-lg object-cover border border-slate-200"
              />
            ) : (
              <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-150 flex items-center justify-center text-[10px] font-extrabold text-indigo-650 shadow-inner group-hover:bg-indigo-100 transition-colors">
                {initials}
              </div>
            )}
            <ChevronDown className="w-4 h-4 text-slate-400 group-hover:text-slate-600 transition-colors hidden sm:block" />
          </button>

          {/* Profile Dropdown */}
          {dropdownOpen && (
            <div className="absolute right-0 mt-2 w-56 bg-white border border-slate-200 rounded-2xl shadow-xl py-1.5 text-xs z-30 animate-fade-in divide-y divide-slate-100">
              {/* User Bio Details */}
              <div className="px-4 py-3 space-y-1">
                <span className="font-extrabold text-slate-800 block leading-tight truncate">
                  {user?.fullName || "User Profile"}
                </span>
                <span className="text-[10px] text-slate-400 font-bold block truncate">
                  {user?.email || "manager@optics.com"}
                </span>
                <div className="flex items-center gap-1.5 pt-1.5">
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[9px] font-bold bg-slate-100 text-slate-600 border border-slate-200/50 uppercase truncate max-w-[100px]">
                    {shopName}
                  </span>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[9px] font-bold bg-indigo-50 text-indigo-650 border border-indigo-100 uppercase">
                    {humanReadableRole}
                  </span>
                </div>
              </div>

              {/* Action Buttons Link */}
              <div className="py-1">
                {isInstallable && (
                  <button
                    onClick={() => {
                      installPwa();
                      setDropdownOpen(false);
                    }}
                    className="w-full px-4 py-2 text-indigo-600 hover:bg-indigo-50 transition-colors text-left font-bold flex items-center gap-2 cursor-pointer"
                  >
                    <Monitor className="w-3.5 h-3.5" />
                    <span>Install Desktop App (PC)</span>
                  </button>
                )}
                <button
                  onClick={() => {
                    router.push("/shop/settings");
                    setDropdownOpen(false);
                  }}
                  className="w-full px-4 py-2 text-slate-600 hover:bg-slate-50 transition-colors text-left font-semibold cursor-pointer"
                >
                  My Profile Settings
                </button>
              </div>

              {/* Log out */}
              <div className="py-1">
                <button
                  onClick={handleLogout}
                  className="w-full flex items-center gap-2.5 px-4 py-2 text-rose-600 hover:bg-rose-50 transition-colors text-left font-bold cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5 text-rose-500" />
                  <span>Log out Profile</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
