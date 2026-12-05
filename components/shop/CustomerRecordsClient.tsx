"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatCurrency } from "@/lib/utils";
import {
  Filter,
  Download,
  ChevronRight,
  ChevronLeft,
  Search,
  X,
  User,
  Plus,
  UserPlus,
  FileSpreadsheet,
  Receipt,
  ChevronDown,
  Users,
  Clock,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from "lucide-react";
import { offlineDB } from "@/lib/offline/db";

interface CustomerDashboardItem {
  id: string;
  shopId?: string | null;
  shopName?: string | null;
  fullName: string;
  registrationId: string | null;
  phone: string;
  email: string | null;
  referredBy?: string | null;
  gstin?: string | null;
  doctorName?: string | null;
  lastVisitDate: Date | string;
  orderStatus: "READY" | "PROCESSING" | "DELIVERED" | "ON_HOLD";
  pendingDues: number;
}

interface CustomerKPIs {
  totalCustomers: number;
  processingCount: number;
  readyCount: number;
  dueCustomersCount: number;
}

interface CustomerRecordsClientProps {
  initialCustomers: CustomerDashboardItem[];
  initialTotalCount?: number;
  initialKpis?: CustomerKPIs;
  initialReferredBy?: string[];
  initialDoctors?: string[];
  activeShopId?: string | null;
}

const SERVER_PAGE_SIZE = 25;

const getInitials = (name: string) => {
  return (name || "P")
    .split(" ")
    .filter(Boolean)
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
};

const getAvatarColors = (name: string) => {
  const colors = [
    { bg: "bg-blue-50", text: "text-blue-600", border: "border-blue-100" },
    { bg: "bg-indigo-50", text: "text-indigo-600", border: "border-indigo-100" },
    { bg: "bg-emerald-50", text: "text-emerald-600", border: "border-emerald-100" },
    { bg: "bg-rose-50", text: "text-rose-600", border: "border-rose-100" },
    { bg: "bg-amber-50", text: "text-amber-600", border: "border-amber-100" },
    { bg: "bg-cyan-50", text: "text-cyan-600", border: "border-cyan-100" },
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return colors[Math.abs(hash) % colors.length];
};

function getWindowedPages(current: number, total: number): Array<number | "..."> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: Array<number | "..."> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push("...");
  for (let i = start; i <= end; i++) pages.push(i);
  if (end < total - 1) pages.push("...");
  pages.push(total);
  return pages;
}

export function CustomerRecordsClient({
  initialCustomers,
  initialTotalCount,
  initialKpis,
  initialReferredBy,
  initialDoctors,
  activeShopId = null,
}: CustomerRecordsClientProps) {
  const router = useRouter();
  const hasServerPagination = initialTotalCount !== undefined;

  const [customers, setCustomers] = useState<CustomerDashboardItem[]>(initialCustomers);
  const [totalCount, setTotalCount] = useState<number>(initialTotalCount ?? initialCustomers.length);
  const [kpis, setKpis] = useState<CustomerKPIs>(
    initialKpis ?? {
      totalCustomers: initialCustomers.length,
      processingCount: 0,
      readyCount: 0,
      dueCustomersCount: 0,
    }
  );
  const [isOfflineMode, setIsOfflineMode] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [referredFilter, setReferredFilter] = useState<string>("ALL");
  const [doctorFilter, setDoctorFilter] = useState<string>("ALL");
  const [duesFilter, setDuesFilter] = useState<boolean>(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [showFilters, setShowFilters] = useState(false);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const addMenuRef = useRef<HTMLDivElement>(null);
  const hoverTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const isFirstRender = useRef(true);

  const handleMouseEnter = () => {
    if (hoverTimeoutRef.current) {
      clearTimeout(hoverTimeoutRef.current);
      hoverTimeoutRef.current = null;
    }
    setAddMenuOpen(true);
  };

  const handleMouseLeave = () => {
    if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
    hoverTimeoutRef.current = setTimeout(() => setAddMenuOpen(false), 250);
  };

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (addMenuRef.current && !addMenuRef.current.contains(event.target as Node)) {
        if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
        setAddMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
    };
  }, []);

  // Sync server prop updates (e.g. router.refresh() or branch context change) while online
  useEffect(() => {
    if (typeof navigator === "undefined" || navigator.onLine) {
      setCustomers(initialCustomers || []);
      if (initialTotalCount !== undefined) setTotalCount(initialTotalCount);
      if (initialKpis) setKpis(initialKpis);
    }
  }, [initialCustomers, initialTotalCount, initialKpis]);

  // Debounce search input
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setCurrentPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [searchQuery]);

  // Reset page on filter changes
  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, referredFilter, doctorFilter, duesFilter]);

  // Sync Search Query from URL ?q=
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q");
    if (q) {
      setSearchQuery(q);
      setDebouncedSearch(q);
    }
  }, []);

  // Offline fallback to IndexedDB when offline or server returned empty with no pagination
  useEffect(() => {
    async function loadOfflineCustomers() {
      if (typeof navigator === "undefined") return;
      if (!navigator.onLine) {
        setIsOfflineMode(true);
        try {
          const cached = await offlineDB.cached_customers.toArray();
          const mapped: CustomerDashboardItem[] = cached.map((c) => ({
            id: c.id,
            shopId: c.shopId,
            fullName: c.fullName || "Patient",
            registrationId: c.registrationId || "",
            phone: c.phone || "N/A",
            email: c.email || null,
            referredBy: c.referredBy || null,
            doctorName: null,
            lastVisitDate: c.updatedAt || new Date().toISOString(),
            orderStatus: "READY",
            pendingDues: 0,
          }));
          setCustomers(mapped);
          setTotalCount(mapped.length);
        } catch (err) {
          console.warn("[CustomerRecordsClient] Failed to load offline customers:", err);
        }
      } else {
        setIsOfflineMode(false);
      }
    }

    loadOfflineCustomers();
    const handleOnline = () => setIsOfflineMode(false);
    window.addEventListener("offline-databank-updated", loadOfflineCustomers);
    window.addEventListener("offline", loadOfflineCustomers);
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("offline-databank-updated", loadOfflineCustomers);
      window.removeEventListener("offline", loadOfflineCustomers);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  // Fetch paginated slice from API when filters/page/search change while online
  useEffect(() => {
    if (!hasServerPagination || isOfflineMode) return;
    if (isFirstRender.current) {
      isFirstRender.current = false;
      if (
        currentPage === 1 &&
        !debouncedSearch.trim() &&
        statusFilter === "ALL" &&
        referredFilter === "ALL" &&
        doctorFilter === "ALL" &&
        !duesFilter
      ) {
        return;
      }
    }

    const controller = new AbortController();
    setIsLoading(true);
    const qs = new URLSearchParams({
      page: String(currentPage),
      pageSize: String(SERVER_PAGE_SIZE),
      q: debouncedSearch,
      status: statusFilter,
      referredBy: referredFilter,
      doctor: doctorFilter,
      dues: duesFilter ? "true" : "false",
    });

    fetch(`/api/customers/list?${qs.toString()}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Failed to fetch customers"))))
      .then((data) => {
        setCustomers(data.items || []);
        setTotalCount(Number(data.totalCount || 0));
        if (data.kpis) setKpis(data.kpis);
      })
      .catch((err) => {
        if (err?.name !== "AbortError") {
          console.warn("[CustomerRecordsClient] Paginated fetch error:", err);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });

    return () => controller.abort();
  }, [
    hasServerPagination,
    isOfflineMode,
    currentPage,
    debouncedSearch,
    statusFilter,
    referredFilter,
    doctorFilter,
    duesFilter,
  ]);

  const uniqueReferredByList = useMemo(() => {
    if (initialReferredBy && initialReferredBy.length > 0) return initialReferredBy;
    const set = new Set<string>();
    customers.forEach((c) => {
      if (c.referredBy?.trim()) set.add(c.referredBy.trim());
    });
    return Array.from(set).sort();
  }, [customers, initialReferredBy]);

  const uniqueDoctorList = useMemo(() => {
    if (initialDoctors && initialDoctors.length > 0) return initialDoctors;
    const set = new Set<string>();
    customers.forEach((c) => {
      if (c.doctorName?.trim()) set.add(c.doctorName.trim());
    });
    return Array.from(set).sort();
  }, [customers, initialDoctors]);

  // Client-side filter fallback when offline or legacy non-paginated caller
  const clientFiltered = useMemo(() => {
    if (hasServerPagination && !isOfflineMode) return customers;
    let result = [...customers];
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(
        (c) =>
          (c.fullName || "").toLowerCase().includes(q) ||
          (c.registrationId || "").toLowerCase().includes(q) ||
          (c.phone || "").includes(q) ||
          (c.email || "").toLowerCase().includes(q) ||
          (c.referredBy || "").toLowerCase().includes(q) ||
          (c.doctorName || "").toLowerCase().includes(q)
      );
    }
    if (statusFilter !== "ALL") result = result.filter((c) => c.orderStatus === statusFilter);
    if (referredFilter !== "ALL") result = result.filter((c) => (c.referredBy || "").trim() === referredFilter);
    if (doctorFilter !== "ALL") result = result.filter((c) => (c.doctorName || "").trim() === doctorFilter);
    if (duesFilter) result = result.filter((c) => (c.pendingDues || 0) > 0);
    return result;
  }, [
    hasServerPagination,
    isOfflineMode,
    customers,
    searchQuery,
    statusFilter,
    referredFilter,
    doctorFilter,
    duesFilter,
  ]);

  const effectiveTotal = hasServerPagination && !isOfflineMode ? totalCount : clientFiltered.length;
  const totalPages = Math.max(1, Math.ceil(effectiveTotal / SERVER_PAGE_SIZE));
  const paginatedCustomers = useMemo(() => {
    if (hasServerPagination && !isOfflineMode) return customers;
    const startIdx = (currentPage - 1) * SERVER_PAGE_SIZE;
    return clientFiltered.slice(startIdx, startIdx + SERVER_PAGE_SIZE);
  }, [hasServerPagination, isOfflineMode, customers, clientFiltered, currentPage]);

  const startIndex = (currentPage - 1) * SERVER_PAGE_SIZE;
  const endIndex = Math.min(effectiveTotal, currentPage * SERVER_PAGE_SIZE);

  const formatDateStr = (dateVal: Date | string) => {
    const d = typeof dateVal === "string" ? new Date(dateVal) : dateVal;
    if (isNaN(d.getTime())) return String(dateVal);
    return d.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  };

  const handleExportCSV = () => {
    if (hasServerPagination && !isOfflineMode) {
      const qs = new URLSearchParams({
        q: debouncedSearch,
        status: statusFilter,
        referredBy: referredFilter,
        doctor: doctorFilter,
        dues: duesFilter ? "true" : "false",
      });
      window.location.href = `/api/customers/export?${qs.toString()}`;
      return;
    }

    const headers = ["Registration ID", "Full Name", "Phone", "Email", "Last Visit Date", "Latest Order Status", "Pending Dues (INR)"];
    const rows = clientFiltered.map((c) => [
      c.registrationId || "",
      c.fullName,
      c.phone,
      c.email || "",
      formatDateStr(c.lastVisitDate),
      c.orderStatus,
      c.pendingDues.toFixed(2),
    ]);

    const escapeCSVField = (val: any) => {
      const str = String(val ?? "");
      if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const csvContent = [
      headers.map(escapeCSVField).join(","),
      ...rows.map((row) => row.map(escapeCSVField).join(",")),
    ].join("\r\n");

    const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `customer_records_${new Date().toISOString().split("T")[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const pageNumbers = getWindowedPages(currentPage, totalPages);

  return (
    <div className="space-y-4 select-none text-slate-800">
      {/* Subheader: Actions */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Customer Records
          </h1>
          <p className="text-xs text-slate-500 font-medium">
            {effectiveTotal.toLocaleString()} branch &amp; visiting patient records
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Button
              variant="outline"
              onClick={() => setShowFilters(!showFilters)}
              className={`h-9 px-3.5 font-bold shadow-sm rounded-xl cursor-pointer text-xs uppercase tracking-wider flex items-center gap-2 border-slate-200 ${
                showFilters || statusFilter !== "ALL" || duesFilter || referredFilter !== "ALL" || doctorFilter !== "ALL"
                  ? "bg-indigo-50 border-indigo-250 text-indigo-650"
                  : "bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              <Filter className="h-3.5 w-3.5" />
              Filter
            </Button>

            {showFilters && (
              <>
                <div
                  className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-40 md:hidden"
                  onClick={() => setShowFilters(false)}
                />
                <div className="fixed bottom-0 inset-x-0 w-full md:absolute md:bottom-auto md:top-full md:inset-x-auto md:right-0 md:mt-2 md:w-72 bg-white border-t border-slate-200/80 md:border rounded-t-2xl md:rounded-2xl shadow-xl p-6 md:p-4 z-50 md:z-30 space-y-4 max-h-[80vh] overflow-y-auto">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="font-extrabold text-xs uppercase tracking-wider text-slate-700">Refine List</span>
                    <button
                      onClick={() => setShowFilters(false)}
                      className="p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Order Status</label>
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="w-full h-9 px-3 border border-slate-200 rounded-lg text-xs font-bold text-slate-700 outline-none bg-white cursor-pointer"
                    >
                      <option value="ALL">All Statuses</option>
                      <option value="READY">Ready</option>
                      <option value="PROCESSING">Processing</option>
                      <option value="DELIVERED">Delivered</option>
                      <option value="ON_HOLD">On Hold</option>
                    </select>
                  </div>

                  {uniqueReferredByList.length > 0 && (
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Referred By</label>
                      <select
                        value={referredFilter}
                        onChange={(e) => setReferredFilter(e.target.value)}
                        className="w-full h-9 px-3 border border-slate-200 rounded-lg text-xs font-bold text-slate-700 outline-none bg-white cursor-pointer"
                      >
                        <option value="ALL">All Referrals</option>
                        {uniqueReferredByList.map((refName) => (
                          <option key={refName} value={refName}>
                            {refName}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {uniqueDoctorList.length > 0 && (
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Prescribed By Doctor</label>
                      <select
                        value={doctorFilter}
                        onChange={(e) => setDoctorFilter(e.target.value)}
                        className="w-full h-9 px-3 border border-slate-200 rounded-lg text-xs font-bold text-slate-700 outline-none bg-white cursor-pointer"
                      >
                        <option value="ALL">All Doctors</option>
                        {uniqueDoctorList.map((drName) => (
                          <option key={drName} value={drName}>
                            {drName}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-1">
                    <div>
                      <span className="text-xs font-bold text-slate-700 block">Pending Balance Due</span>
                      <span className="text-[10px] text-slate-400 block mt-0.5">Show patients with outstanding balance</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={duesFilter}
                      onChange={(e) => setDuesFilter(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                    />
                  </div>

                  {(statusFilter !== "ALL" || referredFilter !== "ALL" || doctorFilter !== "ALL" || duesFilter) && (
                    <button
                      onClick={() => {
                        setStatusFilter("ALL");
                        setReferredFilter("ALL");
                        setDoctorFilter("ALL");
                        setDuesFilter(false);
                        setShowFilters(false);
                      }}
                      className="w-full text-center py-1.5 text-[10px] font-bold text-rose-500 hover:text-rose-600 hover:bg-rose-50/50 rounded-lg transition-colors border border-rose-100 border-dashed"
                    >
                      Reset Active Filters
                    </button>
                  )}
                </div>
              </>
            )}
          </div>

          <Button
            variant="outline"
            onClick={handleExportCSV}
            disabled={effectiveTotal === 0}
            className="h-9 px-3.5 font-bold shadow-sm rounded-xl cursor-pointer text-xs uppercase tracking-wider bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5 mr-1.5 text-slate-400" />
            Export CSV
          </Button>

          <div
            className="relative"
            ref={addMenuRef}
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
          >
            <Button
              onClick={() => setAddMenuOpen(!addMenuOpen)}
              className="h-9 px-3.5 font-bold shadow-sm rounded-xl cursor-pointer text-xs uppercase tracking-wider flex items-center gap-1.5 bg-[#0a52c3] hover:bg-[#004bb5] text-white shadow-[#0a52c3]/20"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Customer</span>
              <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${addMenuOpen ? "rotate-180" : ""}`} />
            </Button>

            {addMenuOpen && (
              <div
                className="absolute right-0 top-full pt-1.5 w-60 z-40 animate-fade-in"
                onMouseEnter={handleMouseEnter}
                onMouseLeave={handleMouseLeave}
              >
                <div className="bg-white border border-slate-200 rounded-2xl shadow-xl py-1.5 divide-y divide-slate-100">
                  <div className="px-3.5 py-2">
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                      Select Add Method
                    </p>
                  </div>
                  <div className="p-1.5 space-y-1">
                    <button
                      onClick={() => {
                        setAddMenuOpen(false);
                        router.push("/shop/patients/new");
                      }}
                      className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 transition-colors flex items-center gap-3 text-xs font-bold text-slate-700 hover:text-[#0a52c3] group cursor-pointer"
                    >
                      <div className="p-2 rounded-lg bg-blue-50 text-[#0a52c3] group-hover:bg-[#0a52c3] group-hover:text-white transition-colors">
                        <UserPlus className="h-4 w-4" />
                      </div>
                      <div>
                        <span className="block font-bold text-slate-800 group-hover:text-[#0a52c3]">Add Single</span>
                        <span className="block text-[10px] text-slate-400 font-medium">Individual patient registration</span>
                      </div>
                    </button>

                    <button
                      onClick={() => {
                        setAddMenuOpen(false);
                        router.push("/shop/customers/import");
                      }}
                      className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 transition-colors flex items-center gap-3 text-xs font-bold text-slate-700 hover:text-[#0a52c3] group cursor-pointer"
                    >
                      <div className="p-2 rounded-lg bg-emerald-50 text-emerald-600 group-hover:bg-emerald-600 group-hover:text-white transition-colors">
                        <FileSpreadsheet className="h-4 w-4" />
                      </div>
                      <div>
                        <span className="block font-bold text-slate-800 group-hover:text-emerald-700">Add Bulk (Customers)</span>
                        <span className="block text-[10px] text-slate-400 font-medium">Import customer records via CSV</span>
                      </div>
                    </button>

                    <button
                      onClick={() => {
                        setAddMenuOpen(false);
                        router.push("/shop/invoices/import");
                      }}
                      className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 transition-colors flex items-center gap-3 text-xs font-bold text-slate-700 hover:text-[#0a52c3] group cursor-pointer"
                    >
                      <div className="p-2 rounded-lg bg-indigo-50 text-indigo-600 group-hover:bg-[#0a52c3] group-hover:text-white transition-colors">
                        <Receipt className="h-4 w-4" />
                      </div>
                      <div>
                        <span className="block font-bold text-slate-800 group-hover:text-[#0a52c3]">Add Bulk Invoices (CSV)</span>
                        <span className="block text-[10px] text-slate-400 font-medium">Import historical sales bills via CSV</span>
                      </div>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Interactive High-Density KPI Cards */}
      {hasServerPagination && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <button
            type="button"
            onClick={() => {
              setStatusFilter("ALL");
              setDuesFilter(false);
            }}
            className={`text-left bg-white rounded-xl p-3.5 transition-all cursor-pointer ${
              statusFilter === "ALL" && !duesFilter
                ? "border-2 border-[#2563eb] shadow-md scale-[1.01]"
                : "border border-slate-200 hover:border-slate-300 shadow-xs"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Branch Patients</span>
              <span className="p-1.5 rounded-lg bg-blue-50 text-[#2563eb]">
                <Users className="h-3.5 w-3.5" />
              </span>
            </div>
            <p className="text-2xl font-extrabold text-slate-900 mt-1">{kpis.totalCustomers.toLocaleString()}</p>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter("PROCESSING");
              setDuesFilter(false);
            }}
            className={`text-left bg-white rounded-xl p-3.5 transition-all cursor-pointer ${
              statusFilter === "PROCESSING" && !duesFilter
                ? "border-2 border-[#2563eb] shadow-md scale-[1.01]"
                : "border border-slate-200 hover:border-slate-300 shadow-xs"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">In Processing</span>
              <span className="p-1.5 rounded-lg bg-amber-50 text-amber-600">
                <Clock className="h-3.5 w-3.5" />
              </span>
            </div>
            <p className="text-2xl font-extrabold text-slate-900 mt-1">{kpis.processingCount.toLocaleString()}</p>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter("READY");
              setDuesFilter(false);
            }}
            className={`text-left bg-white rounded-xl p-3.5 transition-all cursor-pointer ${
              statusFilter === "READY" && !duesFilter
                ? "border-2 border-[#2563eb] shadow-md scale-[1.01]"
                : "border border-slate-200 hover:border-slate-300 shadow-xs"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Ready Pickup</span>
              <span className="p-1.5 rounded-lg bg-emerald-50 text-emerald-600">
                <CheckCircle2 className="h-3.5 w-3.5" />
              </span>
            </div>
            <p className="text-2xl font-extrabold text-slate-900 mt-1">{kpis.readyCount.toLocaleString()}</p>
          </button>

          <button
            type="button"
            onClick={() => {
              setStatusFilter("ALL");
              setDuesFilter(true);
            }}
            className={`text-left bg-white rounded-xl p-3.5 transition-all cursor-pointer ${
              duesFilter
                ? "border-2 border-[#2563eb] shadow-md scale-[1.01]"
                : "border border-slate-200 hover:border-slate-300 shadow-xs"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Pending Dues</span>
              <span className="p-1.5 rounded-lg bg-rose-50 text-rose-600">
                <AlertCircle className="h-3.5 w-3.5" />
              </span>
            </div>
            <p className="text-2xl font-extrabold text-slate-900 mt-1">{kpis.dueCustomersCount.toLocaleString()}</p>
          </button>
        </div>
      )}

      {/* Search bar */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1 max-w-md bg-white border border-slate-200/80 rounded-xl px-3.5 py-2 shadow-sm focus-within:ring-2 focus-within:ring-indigo-500/25 focus-within:border-indigo-500 transition-all flex items-center gap-2">
          <Search className="h-4 w-4 text-slate-400 shrink-0" />
          <input
            type="text"
            placeholder="Search by patient name, registration ID, or phone..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-transparent text-xs font-semibold outline-none text-slate-800 placeholder:text-slate-400/80"
          />
          {isLoading && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0a52c3] shrink-0" />}
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="p-0.5 text-slate-400 hover:text-slate-600 rounded-md"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Customers Table Card */}
      <Card className="border-slate-200 shadow-sm rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-slate-500 uppercase font-bold bg-slate-50/40 border-b border-slate-100 tracking-wider">
              <tr>
                <th className="px-4 py-3">Customer Details</th>
                <th className="px-4 py-3">Contact</th>
                <th className="px-4 py-3">Last Visit</th>
                <th className="px-4 py-3 text-center">Order Status</th>
                <th className="px-4 py-3 text-right">Pending Dues</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {paginatedCustomers.length > 0 ? (
                paginatedCustomers.map((customer) => {
                  const avatarColors = getAvatarColors(customer.fullName);
                  const isDues = customer.pendingDues > 0;
                  const isSisterRegistered =
                    Boolean(activeShopId && customer.shopId && customer.shopId !== activeShopId);

                  const getStatusBadge = (status: string) => {
                    switch (status) {
                      case "READY":
                        return (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold tracking-wider bg-blue-50 text-[#2563eb] uppercase">
                            Ready
                          </span>
                        );
                      case "PROCESSING":
                        return (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold tracking-wider bg-amber-50 text-amber-700 uppercase">
                            Processing
                          </span>
                        );
                      case "DELIVERED":
                        return (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold tracking-wider bg-emerald-50 text-emerald-700 uppercase">
                            Delivered
                          </span>
                        );
                      case "ON_HOLD":
                        return (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold tracking-wider bg-rose-50 text-rose-600 uppercase">
                            On Hold
                          </span>
                        );
                      default:
                        return (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold tracking-wider bg-slate-100 text-slate-600 uppercase">
                            {status}
                          </span>
                        );
                    }
                  };

                  return (
                    <tr
                      key={customer.id}
                      onClick={() => router.push(`/shop/customers/${customer.id}`)}
                      className="group hover:bg-slate-50/90 transition-colors align-middle cursor-pointer border-l-2 border-l-transparent hover:border-l-[#0a52c3]"
                    >
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-3">
                          <div className={`h-8 w-8 flex-shrink-0 rounded-full border ${avatarColors.bg} ${avatarColors.text} ${avatarColors.border} flex items-center justify-center text-[10px] font-extrabold`}>
                            {getInitials(customer.fullName)}
                          </div>
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="font-bold text-slate-800 text-xs group-hover:text-[#0a52c3] transition-colors">
                                {customer.fullName}
                              </p>
                              {isSisterRegistered && customer.shopName && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 uppercase">
                                  Reg: {customer.shopName}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 font-mono font-semibold uppercase tracking-wide">
                              #{customer.registrationId || "OP-XXXXX"}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-2.5 font-semibold text-slate-700 text-xs whitespace-nowrap">
                        {customer.phone}
                      </td>

                      <td className="px-4 py-2.5 font-semibold text-slate-700 text-xs whitespace-nowrap">
                        {formatDateStr(customer.lastVisitDate)}
                      </td>

                      <td className="px-4 py-2.5 text-center">
                        {getStatusBadge(customer.orderStatus)}
                      </td>

                      <td className={`px-4 py-2.5 text-right text-xs font-bold whitespace-nowrap ${
                        isDues ? "text-rose-600" : "text-slate-500 font-semibold"
                      }`}>
                        {formatCurrency(customer.pendingDues)}
                      </td>

                      <td className="px-4 py-2.5 text-right">
                        <span
                          className="p-1.5 text-slate-400 group-hover:text-[#0a52c3] group-hover:bg-[#0a52c3]/5 rounded-lg transition-all inline-block"
                          title="View customer profile details"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </span>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={6} className="py-16 text-center">
                    <div className="flex flex-col items-center justify-center max-w-sm mx-auto space-y-3">
                      <div className="p-3.5 bg-slate-50 text-indigo-500 rounded-full border border-slate-100">
                        <User className="h-7 w-7" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-slate-800">No Customer Records Found</p>
                        <p className="text-xs text-slate-500 leading-normal">
                          {searchQuery
                            ? `No customer profiles match "${searchQuery}".`
                            : statusFilter !== "ALL" || duesFilter
                            ? "No customer records found matching the active filter."
                            : "Onboard your first customer to build your clinical database."}
                        </p>
                      </div>
                      <Button
                        onClick={() => router.push("/shop/patients/new")}
                        className="h-8 px-4 bg-[#0a52c3] hover:bg-[#004bb5] text-xs font-bold text-white shadow-sm rounded-xl cursor-pointer"
                      >
                        Add Patient Record
                      </Button>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Windowed Table Footer / Pagination */}
        {effectiveTotal > 0 && (
          <div className="px-4 py-3 border-t border-slate-100 flex flex-col sm:flex-row gap-3 items-center justify-between text-xs text-slate-500 font-bold uppercase tracking-wider bg-slate-50/30">
            <p>
              Showing {(startIndex + 1).toLocaleString()} - {endIndex.toLocaleString()} of {effectiveTotal.toLocaleString()} patients
            </p>
            {totalPages > 1 && (
              <div className="flex gap-1 items-center">
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                  disabled={currentPage === 1}
                  className="h-8 w-8 rounded-lg cursor-pointer border-slate-200 hover:bg-slate-100"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <div className="flex items-center gap-1">
                  {pageNumbers.map((page, idx) =>
                    page === "..." ? (
                      <span key={`ellipsis-${idx}`} className="px-1.5 text-slate-400 font-bold">
                        ...
                      </span>
                    ) : (
                      <Button
                        key={page}
                        variant={page === currentPage ? "default" : "outline"}
                        onClick={() => setCurrentPage(page)}
                        className={`h-8 min-w-8 px-2 text-xs font-extrabold rounded-lg cursor-pointer flex items-center justify-center ${
                          page === currentPage
                            ? "bg-[#0a52c3] hover:bg-[#004bb5] text-white"
                            : "border-slate-200 text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        {page}
                      </Button>
                    )
                  )}
                </div>
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                  disabled={currentPage === totalPages}
                  className="h-8 w-8 rounded-lg cursor-pointer border-slate-200 hover:bg-slate-100"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
