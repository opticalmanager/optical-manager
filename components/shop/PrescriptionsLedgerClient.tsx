"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/utils";
import {
  ChevronRight,
  ChevronLeft,
  BriefcaseMedical,
  Search,
  X,
  Eye,
  Glasses,
  Contact,
  Loader2,
  Calendar,
} from "lucide-react";
import type { PrescriptionLedgerItem } from "@/services/prescription.service";

interface PrescriptionsLedgerClientProps {
  initialItems: PrescriptionLedgerItem[];
  initialTotalCount: number;
  initialKpis: {
    totalRecords: number;
    todaysExams: number;
    spectacleCount: number;
    contactLensCount: number;
  };
}

const PAGE_SIZE = 25;

export function PrescriptionsLedgerClient({
  initialItems,
  initialTotalCount,
  initialKpis,
}: PrescriptionsLedgerClientProps) {
  const router = useRouter();
  const [items, setItems] = useState<PrescriptionLedgerItem[]>(initialItems);
  const [totalCount, setTotalCount] = useState<number>(initialTotalCount);
  const [kpis, setKpis] = useState(initialKpis);
  const [rxCategory, setRxCategory] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const isFirstRender = useRef(true);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setCurrentPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [rxCategory]);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      if (currentPage === 1 && !debouncedSearch.trim() && rxCategory === "ALL") {
        return;
      }
    }

    const controller = new AbortController();
    setIsLoading(true);
    const qs = new URLSearchParams({
      page: String(currentPage),
      pageSize: String(PAGE_SIZE),
      q: debouncedSearch,
      rxCategory,
    });

    fetch(`/api/prescriptions/list?${qs.toString()}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("Failed to fetch"))))
      .then((data) => {
        setItems(data.items || []);
        setTotalCount(Number(data.totalCount || 0));
        if (data.kpis) setKpis(data.kpis);
      })
      .catch((err) => {
        if (err?.name !== "AbortError") {
          console.warn("[PrescriptionsLedgerClient] Fetch failed:", err);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });

    return () => controller.abort();
  }, [currentPage, debouncedSearch, rxCategory]);

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const startIdx = (currentPage - 1) * PAGE_SIZE;
  const endIdx = Math.min(totalCount, currentPage * PAGE_SIZE);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Prescription Ledger</h1>
          <p className="text-xs text-slate-500 font-medium">
            {kpis.totalRecords.toLocaleString()} clinical refraction records
          </p>
        </div>

        <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200/80 gap-1">
          {[
            { key: "ALL", label: "All Rx" },
            { key: "SPECTACLES", label: "Spectacles" },
            { key: "CONTACT_LENS", label: "Contact Lenses" },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setRxCategory(tab.key)}
              className={`h-8 px-3.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                rxCategory === tab.key
                  ? "bg-white text-[#2563eb] shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* High-Density KPIs */}
      <div className="grid gap-3.5 grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => setRxCategory("ALL")}
          className={`text-left bg-white rounded-xl p-3.5 transition-all cursor-pointer ${
            rxCategory === "ALL"
              ? "border-2 border-[#2563eb] shadow-md scale-[1.01]"
              : "border border-slate-200 hover:border-slate-300 shadow-xs"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Records</span>
            <span className="p-1.5 rounded-lg bg-blue-50 text-[#2563eb]">
              <Eye className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{kpis.totalRecords.toLocaleString()}</p>
        </button>

        <div className="bg-white rounded-xl p-3.5 border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Today&apos;s Exams</span>
            <span className="p-1.5 rounded-lg bg-emerald-50 text-emerald-600">
              <Calendar className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{kpis.todaysExams.toLocaleString()}</p>
        </div>

        <button
          type="button"
          onClick={() => setRxCategory("SPECTACLES")}
          className={`text-left bg-white rounded-xl p-3.5 transition-all cursor-pointer ${
            rxCategory === "SPECTACLES"
              ? "border-2 border-[#2563eb] shadow-md scale-[1.01]"
              : "border border-slate-200 hover:border-slate-300 shadow-xs"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Spectacle Rx</span>
            <span className="p-1.5 rounded-lg bg-indigo-50 text-indigo-600">
              <Glasses className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{kpis.spectacleCount.toLocaleString()}</p>
        </button>

        <button
          type="button"
          onClick={() => setRxCategory("CONTACT_LENS")}
          className={`text-left bg-white rounded-xl p-3.5 transition-all cursor-pointer ${
            rxCategory === "CONTACT_LENS"
              ? "border-2 border-[#2563eb] shadow-md scale-[1.01]"
              : "border border-slate-200 hover:border-slate-300 shadow-xs"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Contact Lens Rx</span>
            <span className="p-1.5 rounded-lg bg-cyan-50 text-cyan-600">
              <Contact className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{kpis.contactLensCount.toLocaleString()}</p>
        </button>
      </div>

      {/* Search */}
      <div className="relative max-w-md bg-white border border-slate-200/80 rounded-xl px-3.5 py-2 shadow-sm focus-within:ring-2 focus-within:ring-blue-500/20 flex items-center gap-2">
        <Search className="h-4 w-4 text-slate-400 shrink-0" />
        <input
          type="text"
          placeholder="Search patient name, phone, Rx #, or doctor..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full bg-transparent text-xs font-semibold outline-none text-slate-800 placeholder:text-slate-400"
        />
        {isLoading && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2563eb] shrink-0" />}
        {searchQuery && (
          <button onClick={() => setSearchQuery("")} className="p-0.5 text-slate-400 hover:text-slate-600">
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Table */}
      <Card className="border-slate-200 shadow-sm rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-[10px] text-slate-500 uppercase font-bold bg-slate-50/50 border-b border-slate-100 tracking-wider">
              <tr>
                <th className="px-4 py-3">Patient</th>
                <th className="px-4 py-3">Rx # / Category</th>
                <th className="px-4 py-3">Exam Date</th>
                <th className="px-4 py-3">Optometrist</th>
                <th className="px-4 py-3 text-center">Right (OD)</th>
                <th className="px-4 py-3 text-center">Left (OS)</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {items.length > 0 ? (
                items.map((rx) => (
                  <tr
                    key={rx.id}
                    onClick={() => router.push(`/shop/customers/${rx.customerId}`)}
                    className="hover:bg-slate-50/80 cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-2.5">
                      <p className="font-bold text-slate-800">{rx.customerName}</p>
                      <p className="text-[11px] text-slate-500 font-mono">
                        #{rx.registrationId || "N/A"} · {rx.customerPhone || "—"}
                      </p>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="font-mono font-bold text-slate-700 block">
                        {rx.rxNumber || "—"}
                      </span>
                      <span className={`inline-block mt-0.5 px-2 py-0.5 rounded-full text-[9px] font-bold uppercase ${
                        rx.rxCategory === "CONTACT_LENS"
                          ? "bg-cyan-50 text-cyan-700"
                          : "bg-blue-50 text-[#2563eb]"
                      }`}>
                        {rx.rxCategory === "CONTACT_LENS" ? "Contact Lens" : `Spectacles · ${rx.prescriptionType}`}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-slate-700 whitespace-nowrap">
                      {rx.prescribedAt
                        ? formatDate(new Date(rx.prescribedAt))
                        : formatDate(new Date(rx.createdAt))}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-1.5 text-slate-700 font-medium">
                        <BriefcaseMedical className="h-3.5 w-3.5 text-[#2563eb] shrink-0" />
                        <span>{rx.prescribedBy || rx.doctorName || "Optometrist"}</span>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-center font-mono">
                      <span className="font-bold text-[#2563eb]">
                        {rx.rightSphere || "0.00"} / {rx.rightCylinder || "DS"} × {rx.rightAxis || "—"}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-center font-mono">
                      <span className="font-bold text-slate-800">
                        {rx.leftSphere || "0.00"} / {rx.leftCylinder || "DS"} × {rx.leftAxis || "—"}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-400">
                      <ChevronRight className="h-4 w-4 ml-auto" />
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="py-14 text-center text-slate-500 font-semibold">
                    No clinical prescription records found matching your filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {totalCount > 0 && (
          <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500 font-bold uppercase tracking-wider bg-slate-50/40">
            <p>
              Showing {(startIdx + 1).toLocaleString()} - {endIdx.toLocaleString()} of {totalCount.toLocaleString()} records
            </p>
            {totalPages > 1 && (
              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="h-8 w-8 rounded-lg cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <span className="px-2">Page {currentPage} of {totalPages}</span>
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  className="h-8 w-8 rounded-lg cursor-pointer"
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
