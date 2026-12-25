"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatCompactCurrency } from "@/lib/utils";
import { 
  Download, 
  Plus, 
  Image as ImageIcon, 
  ChevronLeft, 
  ChevronRight, 
  ChevronDown,
  Package, 
  Box, 
  Pencil, 
  TrendingUp, 
  AlertTriangle,
  MinusCircle,
  PiggyBank,
  Search,
  X,
  Barcode,
  PackagePlus,
  FileSpreadsheet,
  Store,
  Cloud,
  WifiOff,
  RotateCcw,
} from "lucide-react";
import { BarcodeDesignerModal } from "@/components/shop/BarcodeDesignerModal";
import { offlineDB } from "@/lib/offline/db";
import { CategoryItem } from "@/services/category.service";
import type { InventoryStoreOption } from "@/lib/inventory-store-scope";
import {
  buildInventoryItemDescription,
  resolveInventoryBrand,
} from "@/utils/inventory-display";

interface InventoryItem {
  id: string;
  shopId: string;
  organizationId: string;
  productCode?: string | null;
  productName?: string | null;
  name: string;
  category: "FRAME" | "LENS" | "CONTACT_LENS" | "ACCESSORY" | "SOLUTION" | "SUNGLASSES" | string;
  brand: string | null;
  model: string | null;
  modelNumber?: string | null;
  sku: string | null;
  colorCode?: string | null;
  size?: string | null;
  frameShape?: string | null;
  material?: string | null;
  lensColor?: string | null;
  isPolarized?: boolean | null;
  lensDesign?: string | null;
  refractiveIndex?: string | null;
  stockPower?: string | null;
  lensSphere?: string | null;
  lensCylinder?: string | null;
  lensAxis?: string | null;
  lensAddPower?: string | null;
  isBlueControl?: boolean | null;
  isAntiReflective?: boolean | null;
  isPhotochromic?: boolean | null;
  clModality?: string | null;
  clColor?: string | null;
  clSphere?: string | null;
  clCylinder?: string | null;
  clAxis?: string | null;
  clAddPower?: string | null;
  clBoxQuantity?: number | null;
  accessoryType?: string | null;
  sizeVolume?: string | null;
  colorPattern?: string | null;
  price: string | null; // decimal is returned as string from drizzle, null if unpriced
  costPrice?: string | null;
  quantity: number;
  minQuantity: number;
  isActive: boolean;
  imageUrl?: string | null;
  hsnCode?: string | null;
  cgstPercent: string;
  sgstPercent: string;
  igstPercent: string;
  vendorName: string | null;
  rackLocation: string | null;
  requiresExpiryTracking: boolean;
  batchNumber: string | null;
  expiryDate: string | null;
  purchaseInvoiceNo: string | null;
  inwardDate: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface InventoryDashboardKPIs {
  totalSkuCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  backorderedCount: number;
  inventoryCostValue: number;
  inventoryRetailValue: number;
  historicalCount?: number;
}

interface InventoryDashboardClientProps {
  initialItems: InventoryItem[];
  initialTotalCount?: number;
  initialKpis?: InventoryDashboardKPIs;
  initialCategory?: string;
  initialFilter?: string;
  initialSort?: string;
  categories?: CategoryItem[];
  showOnlyActiveSkuCounts?: boolean;
  ownShopId?: string;
  initialSelectedShopId?: string;
  canSwitchStores?: boolean;
  availableShops?: InventoryStoreOption[];
}

const ITEMS_PER_PAGE = 25;

export function InventoryDashboardClient({
  initialItems,
  initialTotalCount,
  initialKpis,
  initialCategory = "",
  initialFilter = "",
  initialSort = "SKU",
  categories = [],
  showOnlyActiveSkuCounts = false,
  ownShopId = "",
  initialSelectedShopId = "",
  canSwitchStores = false,
  availableShops = [],
}: InventoryDashboardClientProps) {
  const router = useRouter();
  const hasServerPagination = initialTotalCount !== undefined;
  const effectiveInitialShopId = initialSelectedShopId || ownShopId || "";
  const [selectedShopId, setSelectedShopId] = useState<string>(effectiveInitialShopId);

  // Sync local store selector when parent SSR switches active branch via the upper navbar
  useEffect(() => {
    if (effectiveInitialShopId && effectiveInitialShopId !== selectedShopId) {
      setSelectedShopId(effectiveInitialShopId);
      setCurrentPage(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveInitialShopId]);
  const [items, setItems] = useState<InventoryItem[]>(initialItems);
  const [totalCount, setTotalCount] = useState<number>(initialTotalCount ?? initialItems.length);
  const [serverKpis, setServerKpis] = useState<InventoryDashboardKPIs | undefined>(initialKpis);
  const [isOfflineMode, setIsOfflineMode] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const isViewingOtherStore = Boolean(
    ownShopId && selectedShopId && selectedShopId !== ownShopId
  );
  const selectedShop = useMemo(
    () => availableShops.find((s) => s.id === selectedShopId),
    [availableShops, selectedShopId]
  );
  const showStoreDropdown = Boolean(canSwitchStores && availableShops.length > 1);

  const [category, setCategory] = useState<string>(initialCategory.toUpperCase());
  const [filter, setFilter] = useState<string>(initialFilter.toLowerCase());
  const [sort, setSort] = useState<string>(initialSort.toUpperCase());
  const [includeInactive, setIncludeInactive] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [debouncedSearch, setDebouncedSearch] = useState<string>("");
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [activeBarcodeItem, setActiveBarcodeItem] = useState<InventoryItem | null>(null);
  const isFirstRender = useRef(true);

  // Top-Right Add Item Dropdown State
  const [isAddMenuOpen, setIsAddMenuOpen] = useState(false);
  const addMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) {
        setIsAddMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Derive dynamic list of categories from props and items
  const availableCategories = useMemo(() => {
    const list: Array<{ code: string; name: string }> = [];
    const seen = new Set<string>();

    if (categories && categories.length > 0) {
      for (const c of categories) {
        const upper = c.code.toUpperCase();
        if (!seen.has(upper)) {
          seen.add(upper);
          list.push({ code: upper, name: c.name });
        }
      }
    } else {
      const defaults = [
        { code: "FRAME", name: "Frames" },
        { code: "LENS", name: "Lenses" },
        { code: "CONTACT_LENS", name: "Contacts" },
        { code: "ACCESSORY", name: "Accessories" },
        { code: "SUNGLASSES", name: "Sunglasses" },
      ];
      for (const d of defaults) {
        seen.add(d.code);
        list.push(d);
      }
    }

    for (const item of items) {
      if (item.category) {
        const upper = String(item.category).toUpperCase();
        if (!seen.has(upper)) {
          seen.add(upper);
          list.push({ code: upper, name: upper.replace(/_/g, " ") });
        }
      }
    }

    return list;
  }, [categories, items]);

  // Sync server prop changes to local state whenever online
  useEffect(() => {
    if (typeof navigator === "undefined" || navigator.onLine) {
      setItems(initialItems || []);
      if (initialTotalCount !== undefined) setTotalCount(initialTotalCount);
      if (initialKpis) setServerKpis(initialKpis);
    }
  }, [initialItems, initialTotalCount, initialKpis]);

  // Debounce search query
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setCurrentPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [searchQuery]);

  // Resilient IndexedDB hydration: strictly scoped to the user's OWN store.
  // Cross-store inventory is NEVER synced to or read from local IndexedDB to prevent UI/PC freezes at scale.
  useEffect(() => {
    async function loadOfflineInventory() {
      if (typeof navigator === "undefined") return;

      if (isViewingOtherStore) {
        if (!navigator.onLine) {
          setIsOfflineMode(true);
          setItems([]);
          setTotalCount(0);
          setServerKpis({
            totalSkuCount: 0,
            lowStockCount: 0,
            outOfStockCount: 0,
            backorderedCount: 0,
            inventoryCostValue: 0,
            inventoryRetailValue: 0,
            historicalCount: 0,
          });
        } else {
          setIsOfflineMode(false);
        }
        return;
      }

      if (!navigator.onLine || (!hasServerPagination && (!initialItems || initialItems.length === 0))) {
        if (!navigator.onLine) setIsOfflineMode(true);
        try {
          const cached = await offlineDB.cached_inventory.toArray();
          const ownStoreCached = ownShopId
            ? cached.filter((c) => c.shopId === ownShopId)
            : cached;
          if (ownStoreCached && ownStoreCached.length > 0) {
            const mapped: InventoryItem[] = ownStoreCached.map((c) => ({
              id: c.id,
              shopId: c.shopId,
              organizationId: c.organizationId,
              productCode: c.productCode || null,
              productName: c.productName || null,
              name: c.productName || c.name,
              category: c.category as any,
              brand: c.brand,
              model: c.model,
              sku: c.sku,
              price: c.price,
              costPrice: null,
              quantity: c.quantity,
              minQuantity: 5,
              isActive: c.isActive,
              imageUrl: null,
              hsnCode: null,
              cgstPercent: c.cgstPercent,
              sgstPercent: c.sgstPercent,
              igstPercent: c.igstPercent,
              vendorName: null,
              rackLocation: null,
              requiresExpiryTracking: false,
              batchNumber: null,
              expiryDate: null,
              purchaseInvoiceNo: null,
              inwardDate: null,
              createdAt: new Date(),
              updatedAt: new Date(c.updatedAt),
            }));
            setItems(mapped);
            setTotalCount(mapped.length);
          }
        } catch (err) {
          console.warn("[InventoryDashboardClient] Failed to load offline inventory:", err);
        }
      } else {
        setIsOfflineMode(false);
      }
    }

    loadOfflineInventory();

    const handleDataUpdated = () => {
      if (!navigator.onLine && !isViewingOtherStore) {
        loadOfflineInventory();
      }
    };
    const handleOnline = () => setIsOfflineMode(false);

    window.addEventListener("offline-databank-updated", handleDataUpdated);
    window.addEventListener("offline", loadOfflineInventory);
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("offline-databank-updated", handleDataUpdated);
      window.removeEventListener("offline", loadOfflineInventory);
      window.removeEventListener("online", handleOnline);
    };
  }, [initialItems, hasServerPagination, isViewingOtherStore, ownShopId]);

  // Fetch paginated slice from API when filters/search/page/toggle/store change while online
  useEffect(() => {
    if ((!hasServerPagination && !isViewingOtherStore) || isOfflineMode) return;
    if (isFirstRender.current) {
      isFirstRender.current = false;
      if (
        currentPage === 1 &&
        !debouncedSearch.trim() &&
        !includeInactive &&
        category === initialCategory.toUpperCase() &&
        filter === initialFilter.toLowerCase() &&
        sort === initialSort.toUpperCase() &&
        selectedShopId === effectiveInitialShopId
      ) {
        return;
      }
    }

    const controller = new AbortController();
    setIsLoading(true);
    setFetchError(null);
    const qs = new URLSearchParams({
      page: String(currentPage),
      pageSize: String(ITEMS_PER_PAGE),
      category,
      filter,
      sort,
      q: debouncedSearch,
      includeInactive: includeInactive ? "true" : "false",
    });
    if (selectedShopId) {
      qs.set("shopId", selectedShopId);
    }

    fetch(`/api/inventory/list?${qs.toString()}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (res) => {
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          throw new Error(errBody?.error || "Failed to fetch inventory");
        }
        return res.json();
      })
      .then((data) => {
        setItems(data.items || []);
        setTotalCount(Number(data.totalCount || 0));
        if (data.kpis) setServerKpis(data.kpis);
      })
      .catch((err) => {
        if (err?.name !== "AbortError") {
          console.warn("[InventoryDashboardClient] Paginated fetch error:", err);
          setFetchError(err?.message || "Unable to load inventory for the selected store.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });

    return () => controller.abort();
  }, [
    hasServerPagination,
    isViewingOtherStore,
    isOfflineMode,
    currentPage,
    category,
    filter,
    sort,
    debouncedSearch,
    includeInactive,
    selectedShopId,
    effectiveInitialShopId,
    initialCategory,
    initialFilter,
    initialSort,
  ]);

  // Synced URL parameters on interaction without Next.js page re-rendering lag
  useEffect(() => {
    const params = new URLSearchParams();
    if (isViewingOtherStore && selectedShopId) params.set("shopId", selectedShopId);
    if (category) params.set("category", category.toLowerCase());
    if (filter) params.set("filter", filter);
    if (sort && sort !== "SKU") params.set("sort", sort);
    if (searchQuery) params.set("q", searchQuery);

    const queryString = params.toString();
    const newUrl = queryString ? `${window.location.pathname}?${queryString}` : window.location.pathname;
    
    // Using history.replaceState so that the URL is updated for bookmarks/shares 
    // but Next.js does not trigger a full Server Component execution roundtrip.
    window.history.replaceState(null, "", newUrl);
  }, [category, filter, sort, searchQuery, isViewingOtherStore, selectedShopId]);

  // Reset pagination when filter/search/category/toggle/store changes
  useEffect(() => {
    setCurrentPage(1);
  }, [category, filter, searchQuery, includeInactive, selectedShopId]);

  // Read search parameter query on initial mount (in case they entered through a shared URL with ?q=...)
  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const q = searchParams.get("q");
    if (q) {
      setSearchQuery(q);
      setDebouncedSearch(q);
    }
  }, []);

  // Compute live KPIs (preferring full SQL aggregates when online & paginated)
  const kpis = useMemo(() => {
    if (hasServerPagination && !isOfflineMode && serverKpis) {
      return serverKpis;
    }

    const activeItems = items.filter((i) => i.isActive !== false);
    const itemsToCompute = category
      ? activeItems.filter((i) => i.category === category)
      : activeItems;

    const totalSkuCount = itemsToCompute.length;
    const lowStockCount = itemsToCompute.filter(
      (i) => i.quantity > 0 && i.quantity <= i.minQuantity
    ).length;
    const outOfStockCount = itemsToCompute.filter((i) => i.quantity === 0).length;
    const backorderedCount = itemsToCompute.filter((i) => i.quantity < 0).length;

    const inventoryCostValue = itemsToCompute.reduce(
      (sum, i) => sum + Number(i.costPrice || 0) * i.quantity,
      0
    );

    const inventoryRetailValue = itemsToCompute.reduce(
      (sum, i) => sum + Number(i.price) * i.quantity,
      0
    );

    return {
      totalSkuCount,
      lowStockCount,
      outOfStockCount,
      backorderedCount,
      inventoryCostValue,
      inventoryRetailValue,
      historicalCount: items.filter((i) => i.isActive === false).length,
    };
  }, [hasServerPagination, isOfflineMode, serverKpis, items, category]);

  // Filter, Search, and Sort Logic (Client-side when offline or unpaginated)
  const filteredAndSortedItems = useMemo(() => {
    if (hasServerPagination && !isOfflineMode) return items;

    const hasSearch = Boolean(searchQuery.trim());
    let result = includeInactive
      ? [...items]
      : showOnlyActiveSkuCounts && !hasSearch && !filter
      ? items.filter((i) => i.isActive !== false && i.quantity > 0)
      : showOnlyActiveSkuCounts && hasSearch
      ? [...items]
      : items.filter((i) => i.isActive !== false);

    // 1. Category filter
    if (category) {
      result = result.filter((item) => item.category === category);
    }

    // 2. Stock levels filter
    if (filter === "low-stock") {
      result = result.filter((item) => item.quantity > 0 && item.quantity <= item.minQuantity);
    } else if (filter === "out-of-stock") {
      result = result.filter((item) => item.quantity === 0);
    } else if (filter === "backordered") {
      result = result.filter((item) => item.quantity < 0);
    }

    // 3. Search query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(
        (item) =>
          (item.productCode || "").toLowerCase().includes(q) ||
          (item.productName || "").toLowerCase().includes(q) ||
          (item.name || "").toLowerCase().includes(q) ||
          (item.brand || "").toLowerCase().includes(q) ||
          (item.model || "").toLowerCase().includes(q) ||
          (item.modelNumber || "").toLowerCase().includes(q) ||
          (item.colorCode || "").toLowerCase().includes(q) ||
          (item.sku || "").toLowerCase().includes(q)
      );
    }

    // 4. Sort
    if (sort === "PRICE") {
      result.sort((a, b) => Number(b.price) - Number(a.price));
    } else if (sort === "STOCK") {
      result.sort((a, b) => b.quantity - a.quantity);
    } else {
      result.sort((a, b) => (a.sku || "").localeCompare(b.sku || ""));
    }

    return result;
  }, [hasServerPagination, isOfflineMode, includeInactive, items, category, filter, searchQuery, sort]);

  const effectiveTotalCount =
    hasServerPagination && !isOfflineMode ? totalCount : filteredAndSortedItems.length;

  const paginatedItems = useMemo(() => {
    if (hasServerPagination && !isOfflineMode) return items;
    const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredAndSortedItems.slice(startIndex, startIndex + ITEMS_PER_PAGE);
  }, [hasServerPagination, isOfflineMode, items, filteredAndSortedItems, currentPage]);

  const totalPages = Math.max(1, Math.ceil(effectiveTotalCount / ITEMS_PER_PAGE));

  // Export CSV Handler
  const handleExportCSV = () => {
    if ((hasServerPagination || isViewingOtherStore) && !isOfflineMode) {
      const qs = new URLSearchParams({
        category,
        filter,
        q: debouncedSearch,
        includeInactive: includeInactive ? "true" : "false",
      });
      if (selectedShopId) {
        qs.set("shopId", selectedShopId);
      }
      window.location.href = `/api/inventory/export?${qs.toString()}`;
      return;
    }
    const headers = [
      "Product Code",
      "Product Name",
      "SKU",
      "Item Name",
      "Brand",
      "Model",
      "Category",
      "Current Stock",
      "Min Stock Level",
      "Stock Status",
      "Cost Price",
      "Selling Price",
      "Stock Value (Cost)",
      "Stock Value (Retail)",
      "Vendor",
      "HSN Code",
      "CGST %",
      "SGST %",
      "Rack Location",
      "Purchase Invoice No.",
      "Purchase Date"
    ];

    const getStockStatus = (qty: number, minQty: number) => {
      if (qty < 0) return "Backordered";
      if (qty === 0) return "Out of Stock";
      if (qty <= minQty) return "Low Stock";
      return "In Stock";
    };

    const formatCategory = (cat: string) => {
      const found = availableCategories.find((c) => c.code === (cat || "").toUpperCase());
      if (found) return found.name;
      switch (cat) {
        case "FRAME": return "Frame";
        case "LENS": return "Lens";
        case "CONTACT_LENS": return "Contact Lens";
        case "ACCESSORY": return "Accessory";
        case "SOLUTION": return "Solution";
        case "SUNGLASSES": return "Sunglasses";
        default: return cat;
      }
    };

    const formatDate = (dateStr: string | null) => {
      if (!dateStr) return "";
      try {
        const d = new Date(dateStr);
        if (isNaN(d.getTime())) return dateStr;
        const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        const day = String(d.getDate()).padStart(2, "0");
        const month = months[d.getMonth()];
        const year = d.getFullYear();
        return `${day}-${month}-${year}`;
      } catch {
        return dateStr;
      }
    };

    const rows = filteredAndSortedItems.map((item) => {
      const stockStatus = getStockStatus(item.quantity, item.minQuantity);
      const categoryText = formatCategory(item.category);
      const stockValueCost = (Number(item.costPrice || 0) * item.quantity).toFixed(2);
      const stockValueRetail = (Number(item.price) * item.quantity).toFixed(2);
      const formattedPurchaseDate = formatDate(item.inwardDate);

      return [
        item.productCode || item.sku || "",
        item.productName || item.name || "",
        item.sku || "",
        item.name || "",
        item.brand || "",
        item.modelNumber || item.model || "",
        categoryText,
        item.quantity,
        item.minQuantity,
        stockStatus,
        item.costPrice || "0.00",
        item.price,
        stockValueCost,
        stockValueRetail,
        item.vendorName || "",
        item.hsnCode || "",
        item.cgstPercent,
        item.sgstPercent,
        item.rackLocation || "",
        item.purchaseInvoiceNo || "",
        formattedPurchaseDate
      ];
    });

    // RFC 4180 escaping helper
    const escapeCSVField = (val: any) => {
      const str = String(val ?? "");
      if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const csvContent = [
      headers.map(escapeCSVField).join(","),
      ...rows.map((row) => row.map(escapeCSVField).join(","))
    ].join("\r\n");

    // Prepend UTF-8 BOM so MS Excel reads it with correct encoding (e.g. ₹ or special chars)
    const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);

    // Dynamic clean filename reflecting filter state
    const categoryPart = category ? category : "ALL";
    const filterPart = filter ? `_${filter.toUpperCase()}` : "";
    const dateStr = new Date().toISOString().split("T")[0];
    const filename = `optical_inventory_${categoryPart}${filterPart}_${dateStr}.csv`;

    link.setAttribute("download", filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };


  return (
    <div className="space-y-5 select-none max-w-[1400px] mx-auto pb-10">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Inventory Ledger
          </h1>
          <p className="text-xs font-semibold text-slate-400 mt-0.5">
            Manage your clinical supply chain with precision. High-fidelity tracking of frames, lenses, and optical accessories.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5 items-center">
          {showStoreDropdown && (
            <div className="relative">
              <Store
                className={`pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 ${
                  isViewingOtherStore ? "text-[#2563eb]" : "text-slate-400"
                }`}
              />
              <select
                aria-label="Select store inventory"
                value={selectedShopId}
                onChange={(e) => setSelectedShopId(e.target.value)}
                className={`h-9 pl-8 pr-8 rounded-xl border text-xs font-bold shadow-xs appearance-none cursor-pointer transition-all focus:outline-none focus:ring-2 focus:ring-[#2563eb]/20 ${
                  isViewingOtherStore
                    ? "border-[#2563eb] bg-blue-50/60 text-[#2563eb]"
                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                }`}
              >
                {availableShops.map((shop) => (
                  <option key={shop.id} value={shop.id}>
                    {shop.displayName}
                    {shop.id === ownShopId ? " (Your Store)" : ""}
                  </option>
                ))}
              </select>
              <ChevronDown
                className={`pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 ${
                  isViewingOtherStore ? "text-[#2563eb]" : "text-slate-400"
                }`}
              />
            </div>
          )}

          <Button 
            variant="outline" 
            className="font-bold text-xs shadow-xs h-9 cursor-pointer border-slate-200"
            onClick={handleExportCSV}
            disabled={effectiveTotalCount === 0}
          >
            <Download className="mr-1.5 h-3.5 w-3.5 text-slate-500" /> Export CSV
          </Button>
          {/* Interactive 3-Option Add Item Dropdown */}
          <div 
            className="relative" 
            ref={addMenuRef}
            onMouseEnter={() => setIsAddMenuOpen(true)}
            onMouseLeave={() => setIsAddMenuOpen(false)}
          >
            <Button 
              type="button"
              onClick={() => setIsAddMenuOpen(!isAddMenuOpen)}
              className="inline-flex items-center justify-center px-3.5 h-9 text-xs font-bold bg-[#2563eb] hover:bg-[#1d4ed8] text-white rounded-xl shadow-md shadow-blue-500/20 transition-all cursor-pointer gap-1.5"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Item</span>
              <ChevronDown className={`h-3 w-3 transition-transform duration-200 ${isAddMenuOpen ? "rotate-180" : ""}`} />
            </Button>

            {isAddMenuOpen && (
              <div 
                className="absolute right-0 top-full pt-1.5 w-64 z-50 animate-in fade-in zoom-in-95 duration-150 select-none"
              >
                <div className="bg-white border border-slate-200/90 rounded-2xl shadow-xl p-1.5 space-y-1">
                  {/* Option 1: Add Single */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddMenuOpen(false);
                      router.push("/shop/inventory/add");
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 transition-colors flex items-center gap-3 text-xs font-bold text-slate-700 hover:text-[#2563eb] group cursor-pointer"
                  >
                    <div className="p-2 rounded-lg bg-blue-50 text-[#2563eb] group-hover:bg-[#2563eb] group-hover:text-white transition-colors">
                      <Plus className="h-4 w-4" />
                    </div>
                    <div>
                      <span className="block font-bold text-slate-800 group-hover:text-[#2563eb]">Add Single</span>
                      <span className="block text-[10px] text-slate-400 font-medium">Individual product registration</span>
                    </div>
                  </button>

                  {/* Option 2: Add Bulk Purchase */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddMenuOpen(false);
                      router.push("/shop/purchases/new");
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 transition-colors flex items-center gap-3 text-xs font-bold text-slate-700 hover:text-purple-700 group cursor-pointer"
                  >
                    <div className="p-2 rounded-lg bg-purple-50 text-purple-700 group-hover:bg-purple-700 group-hover:text-white transition-colors">
                      <PackagePlus className="h-4 w-4" />
                    </div>
                    <div>
                      <span className="block font-bold text-slate-800 group-hover:text-purple-700">Add Bulk Purchase</span>
                      <span className="block text-[10px] text-slate-400 font-medium">Inward stock supply &amp; vendor bill</span>
                    </div>
                  </button>

                  {/* Option 3: Add Bulk (CSV) */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddMenuOpen(false);
                      router.push("/shop/inventory/import");
                    }}
                    className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 transition-colors flex items-center gap-3 text-xs font-bold text-slate-700 hover:text-emerald-700 group cursor-pointer"
                  >
                    <div className="p-2 rounded-lg bg-emerald-50 text-emerald-600 group-hover:bg-emerald-600 group-hover:text-white transition-colors">
                      <FileSpreadsheet className="h-4 w-4" />
                    </div>
                    <div>
                      <span className="block font-bold text-slate-800 group-hover:text-emerald-700">Add Bulk (CSV)</span>
                      <span className="block text-[10px] text-slate-400 font-medium">Import purchase inventory via CSV</span>
                    </div>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Cross-Store Live Cloud Banner */}
      {isViewingOtherStore && (
        <div
          className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl border text-xs ${
            isOfflineMode
              ? "bg-amber-50/80 border-amber-200 text-amber-900"
              : "bg-blue-50/70 border-blue-200 text-blue-950"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {isOfflineMode ? (
              <WifiOff className="h-4 w-4 text-amber-600 shrink-0" />
            ) : (
              <Cloud className="h-4 w-4 text-[#2563eb] shrink-0" />
            )}
            <p className="font-semibold leading-snug">
              {isOfflineMode ? (
                <>
                  You are offline. Cross-store inventory for{" "}
                  <span className="font-extrabold">{selectedShop?.displayName || "this branch"}</span>{" "}
                  is live cloud-only and not synced locally.
                </>
              ) : (
                <>
                  Viewing{" "}
                  <span className="font-extrabold text-[#2563eb]">
                    {selectedShop?.displayName || "Sister Branch"}
                  </span>{" "}
                  inventory in live cloud mode (not synced to this device). Any updates apply directly to this store.
                </>
              )}
            </p>
          </div>
          {ownShopId && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSelectedShopId(ownShopId)}
              className="h-7 px-2.5 text-[11px] font-bold bg-white border-blue-200 text-[#2563eb] hover:bg-blue-50 shrink-0 cursor-pointer self-start sm:self-auto"
            >
              <RotateCcw className="h-3 w-3 mr-1" />
              Back to My Store
            </Button>
          )}
        </div>
      )}

      {fetchError && (
        <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold">
          <span>{fetchError}</span>
          <button
            type="button"
            onClick={() => setFetchError(null)}
            className="text-rose-500 hover:text-rose-700 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Interactive KPIs Grid */}
      {(() => {
        const getCategoryPlural = (cat: string) => {
          if (!cat) return "catalog items";
          const found = availableCategories.find((c) => c.code === cat.toUpperCase());
          if (found) return found.name.toLowerCase();
          switch (cat) {
            case "FRAME": return "frames";
            case "LENS": return "lenses";
            case "CONTACT_LENS": return "contact lenses";
            case "ACCESSORY": return "accessories";
            case "SOLUTION": return "solutions";
            case "SUNGLASSES": return "sunglasses";
            default: return "catalog items";
          }
        };

        const getCategorySingular = (cat: string) => {
          if (!cat) return "Inventory";
          const found = availableCategories.find((c) => c.code === cat.toUpperCase());
          if (found) return found.name;
          switch (cat) {
            case "FRAME": return "Frame";
            case "LENS": return "Lens";
            case "CONTACT_LENS": return "Contact Lens";
            case "ACCESSORY": return "Accessory";
            case "SOLUTION": return "Solution";
            case "SUNGLASSES": return "Sunglasses";
            default: return "Inventory";
          }
        };

        const categoryPlural = getCategoryPlural(category);
        const categorySingular = getCategorySingular(category);

        return (
          <div className="grid gap-3.5 grid-cols-2 lg:grid-cols-4">
            {/* KPI 1: Total SKU Count */}
            <div 
              onClick={() => setFilter("")} 
              className="block transition-all cursor-pointer"
            >
              <Card className={`shadow-xs transition-all border p-4 rounded-xl flex flex-col justify-between min-h-[110px] ${
                !filter 
                  ? "border-2 border-[#2563eb] bg-blue-50/20 shadow-md scale-[1.01]" 
                  : "border-slate-200/80 hover:border-slate-300"
              }`}>
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Total SKU Count
                  </span>
                  <TrendingUp className={`h-4 w-4 ${!filter ? "text-[#2563eb]" : "text-slate-400"}`} />
                </div>
                <div className="mt-2 space-y-0.5">
                  <div className="text-2xl font-extrabold text-[#2563eb]">
                    {kpis.totalSkuCount}
                  </div>
                  <span className="text-[10px] font-bold text-blue-600 flex items-center gap-1 uppercase tracking-wider">
                    📈 Active {categoryPlural}
                  </span>
                </div>
              </Card>
            </div>

            {/* KPI 2: Low Stock Alerts */}
            <div 
              onClick={() => setFilter("low-stock")} 
              className="block transition-all cursor-pointer"
            >
              <Card className={`shadow-xs transition-all border p-4 rounded-xl flex flex-col justify-between min-h-[110px] ${
                filter === "low-stock" 
                  ? "border-2 border-amber-500 bg-amber-50/20 shadow-md scale-[1.01]" 
                  : "border-slate-200/80 hover:border-slate-300"
              }`}>
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Low Stock Alerts
                  </span>
                  <AlertTriangle className={`h-4 w-4 ${filter === "low-stock" ? "text-amber-500" : "text-slate-400"}`} />
                </div>
                <div className="mt-2 space-y-0.5">
                  <div className="text-2xl font-extrabold text-amber-600">
                    {kpis.lowStockCount}
                  </div>
                  <span className={`text-[10px] font-bold flex items-center gap-1 uppercase tracking-wider ${kpis.lowStockCount > 0 ? "text-amber-600" : "text-slate-400"}`}>
                    ⚠️ {kpis.lowStockCount > 0 ? `Alerts for ${categoryPlural}` : `${categoryPlural} stable`}
                  </span>
                </div>
              </Card>
            </div>

            {/* KPI 3: Out of Stock & Backorders */}
            <div 
              onClick={() => setFilter(filter === "out-of-stock" ? "" : "out-of-stock")} 
              className="block transition-all cursor-pointer"
            >
              <Card className={`shadow-xs transition-all border p-4 rounded-xl flex flex-col justify-between min-h-[110px] ${
                filter === "out-of-stock" 
                  ? "border-2 border-rose-500 bg-rose-50/20 shadow-md scale-[1.01]" 
                  : filter === "backordered"
                  ? "border-2 border-purple-500 bg-purple-50/20 shadow-md scale-[1.01]"
                  : "border-slate-200/80 hover:border-slate-300"
              }`}>
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Out of Stock / Backorders
                  </span>
                  <MinusCircle className={`h-4 w-4 ${filter === "out-of-stock" ? "text-rose-600" : filter === "backordered" ? "text-purple-600" : "text-slate-400"}`} />
                </div>
                <div className="mt-2 space-y-0.5">
                  <div className="flex items-baseline justify-between">
                    <div className="text-2xl font-extrabold text-rose-600">
                      {kpis.outOfStockCount}
                    </div>
                    {kpis.backorderedCount > 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setFilter(filter === "backordered" ? "" : "backordered");
                        }}
                        className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border transition-all cursor-pointer ${
                          filter === "backordered"
                            ? "bg-purple-600 text-white border-purple-600 shadow-xs"
                            : "bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100"
                        }`}
                        title="Filter backordered items"
                      >
                        ⚡ {kpis.backorderedCount} Backorder{kpis.backorderedCount > 1 ? "s" : ""}
                      </button>
                    )}
                  </div>
                  <span className={`text-[10px] font-bold flex items-center gap-1 uppercase tracking-wider ${kpis.outOfStockCount > 0 ? "text-rose-600" : "text-slate-400"}`}>
                    🚫 {kpis.outOfStockCount > 0 ? `${categoryPlural} outages` : `No ${categoryPlural} outages`}
                  </span>
                </div>
              </Card>
            </div>

            {/* KPI 4: Inventory Valuation */}
            <div className="block">
              <Card className="shadow-xs border border-slate-200/80 bg-emerald-50/10 p-4 rounded-xl flex flex-col justify-between min-h-[110px]">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {categorySingular} Value
                  </span>
                  <PiggyBank className="h-4 w-4 text-emerald-500" />
                </div>
                <div className="mt-2 space-y-0.5">
                  <div className="text-2xl font-extrabold text-emerald-600">
                    {formatCompactCurrency(kpis.inventoryCostValue)}
                  </div>
                  <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider">
                    💵 Retail: {formatCompactCurrency(kpis.inventoryRetailValue)}
                  </span>
                </div>
              </Card>
            </div>
          </div>
        );
      })()}

      {/* Tabs & Filters */}
      <div className="flex flex-col md:flex-row items-center justify-between gap-4 bg-slate-50 p-1.5 rounded-xl border border-slate-200/60 shadow-sm">
        <div className="flex gap-1 w-full md:w-auto overflow-x-auto pb-1.5 md:pb-0">
          <Button
            variant={!category ? "default" : "ghost"}
            onClick={() => setCategory("")}
            className={`h-9 px-4 font-bold rounded-lg text-xs uppercase tracking-wider cursor-pointer whitespace-nowrap ${
              !category
                ? "bg-[#2563eb] text-white"
                : "text-slate-550 hover:bg-white hover:text-slate-800"
            }`}
          >
            All Items
          </Button>
          {availableCategories.map((cat) => (
            <Button
              key={cat.code}
              variant={category === cat.code ? "default" : "ghost"}
              onClick={() => setCategory(cat.code)}
              className={`h-9 px-4 font-bold rounded-lg text-xs uppercase tracking-wider cursor-pointer whitespace-nowrap ${
                category === cat.code
                  ? "bg-[#2563eb] text-white"
                  : "text-slate-550 hover:bg-white hover:text-slate-800"
              }`}
            >
              {cat.name}
            </Button>
          ))}
        </div>

        {/* Live Search and Sorting */}
        <div className="w-full md:w-auto flex flex-col md:flex-row items-center gap-3">
          {/* Search bar */}
          <div className="relative w-full md:w-64">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="Search SKU, brand, name..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-9 w-full pl-9 pr-8 border border-slate-200 rounded-lg bg-white text-xs font-semibold text-slate-700 shadow-sm outline-none focus:ring-2 focus:ring-indigo-500/25 transition-all placeholder-slate-400"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-650 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex w-full md:w-auto items-center gap-2 justify-end">
            {filter && (
              <Badge 
                variant="neutral" 
                onClick={() => setFilter("")}
                className="h-9 px-3 rounded-lg text-[10px] font-bold bg-slate-200 border-slate-300 text-slate-600 flex items-center gap-1.5 cursor-pointer uppercase select-none hover:bg-slate-300 transition-colors"
              >
                Filter: {filter} <span className="text-slate-400 font-normal">×</span>
              </Badge>
            )}
            
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="h-9 w-full md:w-auto px-3.5 border border-slate-200 rounded-lg bg-white text-xs font-bold text-slate-700 shadow-sm outline-none focus:ring-2 focus:ring-indigo-500/25 cursor-pointer"
            >
              <option value="SKU">SORT BY: SKU</option>
              <option value="PRICE">SORT BY: PRICE</option>
              <option value="STOCK">SORT BY: STOCK</option>
            </select>

            <label
              className={`h-9 px-3 border rounded-lg text-xs font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap select-none transition-colors ${
                includeInactive
                  ? "bg-indigo-50 border-indigo-300 text-indigo-700"
                  : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
              }`}
              title="Toggle visibility of historical / sold unique tags (isActive = false)"
            >
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(e) => setIncludeInactive(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-[#2563eb] focus:ring-[#2563eb] cursor-pointer"
              />
              <span>
                Show Historical/Sold Tags
                {typeof kpis.historicalCount === "number" && kpis.historicalCount > 0
                  ? ` (${kpis.historicalCount.toLocaleString()})`
                  : ""}
              </span>
            </label>
          </div>
        </div>
      </div>

      {/* Inventory Table */}
      <Card className="border-slate-200/80 shadow-xs rounded-2xl overflow-hidden bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="text-[10px] font-bold text-slate-400 uppercase bg-slate-50/50 border-b border-slate-100 tracking-wider">
              <tr>
                <th className="px-4 py-2.5">Product Code</th>
                <th className="px-4 py-2.5">Product Name</th>
                <th className="px-4 py-2.5">Item Description</th>
                <th className="px-4 py-2.5">Category</th>
                <th className="px-4 py-2.5 text-center">Stock Level</th>
                <th className="px-4 py-2.5 text-right">Unit Price</th>
                <th className="px-4 py-2.5 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {paginatedItems.length > 0 ? (
                paginatedItems.map((item) => {
                  const brandLabel = resolveInventoryBrand(item.brand);
                  const description = buildInventoryItemDescription(item);
                  return (
                  <tr
                    key={item.id}
                    onClick={() => router.push(`/shop/inventory/edit/${item.id}`)}
                    className={`hover:bg-blue-50/40 transition-colors group cursor-pointer ${
                      item.isActive === false || item.quantity === 0 ? "opacity-80 bg-slate-50/40" : ""
                    }`}
                  >
                    <td className="px-4 py-2.5 font-mono font-bold text-[#2563eb] text-xs whitespace-nowrap">
                      <div>{item.productCode || item.sku}</div>
                      {item.productCode && item.sku && item.productCode !== item.sku && (
                        <div className="text-[10px] text-slate-400 font-normal">{item.sku}</div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 min-w-[180px]">
                      <div className="flex items-center gap-2.5">
                        <div className="h-8 w-8 flex-shrink-0 bg-white border border-slate-200/80 rounded-lg flex items-center justify-center text-slate-400 overflow-hidden shadow-xs">
                          {item.imageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={item.imageUrl}
                              alt={item.productName || item.name}
                              className="object-cover h-full w-full"
                            />
                          ) : (
                            <ImageIcon className="h-4 w-4 text-slate-350" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 text-xs leading-snug truncate max-w-[220px]" title={item.productName || item.name}>
                            {item.productName || item.name}
                          </p>
                          {brandLabel && (
                            <p className="text-[10px] text-slate-500 uppercase font-semibold tracking-wide truncate max-w-[220px]" title={brandLabel}>
                              {brandLabel}
                            </p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 min-w-[160px] max-w-[240px]" title={description.fullText || undefined}>
                      {description.modelNumber || description.specs.length > 0 ? (
                        <div className="flex flex-col gap-0.5 min-w-0">
                          {description.modelNumber && (
                            <div className="flex items-center gap-1 min-w-0">
                              <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 shrink-0">
                                Model
                              </span>
                              <span className="font-mono font-semibold text-slate-700 text-[11px] truncate">
                                {description.modelNumber}
                              </span>
                            </div>
                          )}
                          {description.specs.length > 0 && (
                            <p className="text-[10px] text-slate-500 font-medium leading-tight truncate">
                              {description.specs.join(" • ")}
                            </p>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-300 text-xs font-medium">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <Badge
                        variant="secondary"
                        className="font-bold uppercase tracking-wider text-[10px] bg-slate-100 text-slate-600 border border-slate-200/60"
                      >
                        {item.category.replace("_", " ")}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <div className="flex flex-col items-center gap-0.5">
                        {item.isActive === false || item.quantity === 0 ? (
                          <span className="text-[9px] font-black uppercase tracking-wider py-0.5 px-2 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                            SOLD OUT
                          </span>
                        ) : item.quantity < 0 ? (
                          <span className="text-[9px] font-black uppercase tracking-wider py-0.5 px-2 rounded-full bg-purple-50 text-purple-700 border border-purple-200/80">
                            BACKORDERED
                          </span>
                        ) : (
                          <Badge
                            variant={
                              item.quantity > item.minQuantity
                                ? "info"
                                : "neutral"
                            }
                            className="text-[9px] font-bold py-0.5 px-2"
                          >
                            {item.quantity > item.minQuantity ? "IN STOCK" : "LOW STOCK"}
                          </Badge>
                        )}
                        <span
                          className={`text-[11px] ${
                            item.quantity < 0
                              ? "text-purple-600 font-extrabold"
                              : item.quantity > item.minQuantity
                              ? "text-slate-400 font-medium"
                              : "text-rose-500 font-bold"
                          }`}
                        >
                          {item.quantity < 0 ? `${item.quantity} Units (Backorder)` : `${item.quantity} Units`}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 font-bold text-slate-900 text-right text-xs">
                      {formatCurrency(Number(item.price))}
                    </td>
                    <td className="px-4 py-2.5 text-center whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveBarcodeItem(item);
                        }}
                        className="p-1.5 text-slate-400 hover:text-[#2563eb] hover:bg-blue-50 rounded-lg transition-colors inline-block cursor-pointer bg-transparent border-none"
                        title="Generate Barcodes"
                      >
                        <Barcode className="h-4 w-4" />
                      </button>
                      <Link 
                        href={`/shop/inventory/edit/${item.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="p-1.5 text-slate-400 hover:text-[#2563eb] hover:bg-blue-50 rounded-lg transition-colors inline-block"
                        title="View Details & Transactions"
                      >
                        <Pencil className="h-4 w-4" />
                      </Link>
                    </td>
                  </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} className="py-16 text-center">
                    <div className="flex flex-col items-center justify-center max-w-sm mx-auto space-y-3">
                      <div className="p-4 bg-slate-50 text-indigo-500 rounded-full border border-slate-100 shadow-inner">
                        <Box className="h-8 w-8" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-slate-800">
                          No Stock Items Found
                        </p>
                        <p className="text-xs text-slate-500 leading-normal">
                          {searchQuery
                            ? `No items found matching "${searchQuery}".`
                            : filter
                            ? `No items found matching the active "${filter}" stock level filter.`
                            : category
                            ? `You haven't cataloged any items under the "${category}" category yet.`
                            : "Get started by ingesting your first frames or optical stock items."}
                        </p>
                      </div>
                      <Link 
                        href="/shop/inventory/add" 
                        className="inline-flex items-center justify-center px-3.5 py-2 bg-[#2563eb] hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-sm transition-colors"
                      >
                        <Plus className="h-3.5 w-3.5 mr-1" />
                        Add Stock Item
                      </Link>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {effectiveTotalCount > 0 && (
          <div className="p-4 border-t border-slate-100 flex flex-col sm:flex-row gap-3 items-center justify-between text-xs text-slate-455 uppercase tracking-wider font-bold bg-slate-50/50 text-center sm:text-left">
            <p>
              Showing {Math.min(effectiveTotalCount, (currentPage - 1) * ITEMS_PER_PAGE + 1).toLocaleString()} to{" "}
              {Math.min(effectiveTotalCount, currentPage * ITEMS_PER_PAGE).toLocaleString()} of{" "}
              {effectiveTotalCount.toLocaleString()} items{isLoading ? " (updating...)" : ""}
            </p>
            {totalPages > 1 && (
              <div className="flex gap-1 items-center">
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                  disabled={currentPage === 1}
                  className={`h-8 w-8 rounded-lg cursor-pointer ${currentPage === 1 ? "opacity-50 cursor-not-allowed" : ""}`}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <span className="px-3 text-slate-600 font-bold select-none">
                  Page {currentPage} of {totalPages}
                </span>
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                  disabled={currentPage === totalPages}
                  className={`h-8 w-8 rounded-lg cursor-pointer ${currentPage === totalPages ? "opacity-50 cursor-not-allowed" : ""}`}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            )}
          </div>
        )}
      </Card>

      <BarcodeDesignerModal
        isOpen={activeBarcodeItem !== null}
        onClose={() => setActiveBarcodeItem(null)}
        item={activeBarcodeItem}
      />

    </div>
  );
}
