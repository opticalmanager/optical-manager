"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Package,
  Printer,
  Receipt,
  Search,
  Store,
  User,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/utils";
import { formatDateOfSale } from "@/lib/gst-utils";
import type { SalespersonDetailReportData } from "@/services/report.service";

interface SalespersonDetailClientProps {
  data: SalespersonDetailReportData;
  shopId: string;
  basePath: "/shop/reports" | "/owner/reports";
  fromDate: string;
  toDate: string;
  scopeLabel: string;
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function SalespersonDetailClient({
  data,
  shopId,
  basePath,
  fromDate,
  toDate,
  scopeLabel,
}: SalespersonDetailClientProps) {
  const router = useRouter();
  const [viewMode, setViewMode] = useState<"invoices" | "items">("invoices");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedInvoiceIds, setExpandedInvoiceIds] = useState<Set<string>>(new Set());
  const [customFrom, setCustomFrom] = useState(fromDate);
  const [customTo, setCustomTo] = useState(toDate);

  const initials = data.isUnassigned
    ? "?"
    : data.salespersonName
        .split(" ")
        .map((p) => p[0])
        .join("")
        .slice(0, 2)
        .toUpperCase();

  const buildDetailUrl = (nextFrom: string, nextTo: string) => {
    const qs = new URLSearchParams();
    qs.set("from", nextFrom);
    qs.set("to", nextTo);
    if (shopId && shopId !== "all" && basePath === "/owner/reports") {
      qs.set("shopId", shopId);
    }
    return `${basePath}/salesmen/${encodeURIComponent(data.key)}?${qs.toString()}`;
  };

  const applyDateRange = (nextFrom: string, nextTo: string) => {
    if (!nextFrom || !nextTo) return;
    setCustomFrom(nextFrom);
    setCustomTo(nextTo);
    router.push(buildDetailUrl(nextFrom, nextTo));
  };

  const handleSelectMonth = (monthOneIndexed: number, year: number) => {
    const startStr = `${year}-${String(monthOneIndexed).padStart(2, "0")}-01`;
    const lastDay = new Date(year, monthOneIndexed, 0).getDate();
    const endStr = `${year}-${String(monthOneIndexed).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
    applyDateRange(startStr, endStr);
  };

  const handleExportExcel = () => {
    const qs = new URLSearchParams({
      type: "salesperson",
      format: "xlsx",
      salesperson: data.key,
    });
    if (fromDate && toDate) {
      qs.set("from", fromDate);
      qs.set("to", toDate);
    }
    if (shopId && shopId !== "all") {
      qs.set("shopId", shopId);
    }
    if (typeof window !== "undefined" && window.location.origin) {
      qs.set("origin", window.location.origin);
    }
    window.open(`/api/reports/export?${qs.toString()}`, "_blank");
  };

  const handleExportCSV = () => {
    const qs = new URLSearchParams({
      type: "salesperson",
      format: "csv",
      salesperson: data.key,
    });
    if (fromDate && toDate) {
      qs.set("from", fromDate);
      qs.set("to", toDate);
    }
    if (shopId && shopId !== "all") {
      qs.set("shopId", shopId);
    }
    if (typeof window !== "undefined" && window.location.origin) {
      qs.set("origin", window.location.origin);
    }
    window.open(`/api/reports/export?${qs.toString()}`, "_blank");
  };

  const handlePrintPDF = () => {
    window.print();
  };

  const toggleInvoiceExpand = (id: string) => {
    setExpandedInvoiceIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const backHref = useMemo(() => {
    const qs = new URLSearchParams({ sub: "salesmen" });
    if (fromDate) qs.set("from", fromDate);
    if (toDate) qs.set("to", toDate);
    if (shopId && shopId !== "all" && basePath === "/owner/reports") {
      qs.set("shopId", shopId);
    }
    return `${basePath}?${qs.toString()}`;
  }, [basePath, fromDate, toDate, shopId]);

  const query = searchQuery.trim().toLowerCase();

  const filteredInvoices = useMemo(() => {
    if (!query) return data.invoices;
    return data.invoices.filter(
      (inv) =>
        inv.invoiceNumber.toLowerCase().includes(query) ||
        inv.customerName.toLowerCase().includes(query) ||
        (inv.customerPhone || "").toLowerCase().includes(query) ||
        inv.shopName.toLowerCase().includes(query) ||
        inv.lineItems.some(
          (li) =>
            li.description.toLowerCase().includes(query) ||
            li.category.toLowerCase().includes(query) ||
            li.hsnCode.toLowerCase().includes(query)
        )
    );
  }, [data.invoices, query]);

  const flatItems = useMemo(() => {
    const rows: Array<{
      rowKey: string;
      invoiceId: string;
      invoiceNumber: string;
      invoiceDate: Date;
      customerName: string;
      shopName: string;
      description: string;
      category: string;
      hsnCode: string;
      quantity: number;
      unitPrice: number;
      discountAmount: number;
      taxableValue: number;
      gstRatePercent: number;
      totalTax: number;
      lineTotal: number;
    }> = [];

    for (const inv of filteredInvoices) {
      inv.lineItems.forEach((li, idx) => {
        if (
          query &&
          !inv.invoiceNumber.toLowerCase().includes(query) &&
          !inv.customerName.toLowerCase().includes(query) &&
          !li.description.toLowerCase().includes(query) &&
          !li.category.toLowerCase().includes(query) &&
          !li.hsnCode.toLowerCase().includes(query)
        ) {
          return;
        }
        rows.push({
          rowKey: `${inv.invoiceId}-${idx}`,
          invoiceId: inv.invoiceId,
          invoiceNumber: inv.invoiceNumber,
          invoiceDate: inv.invoiceDate,
          customerName: inv.customerName,
          shopName: inv.shopName,
          description: li.description,
          category: li.category,
          hsnCode: li.hsnCode,
          quantity: li.quantity,
          unitPrice: li.unitPrice,
          discountAmount: li.discountAmount,
          taxableValue: li.taxableValue,
          gstRatePercent: li.gstRatePercent,
          totalTax: li.totalTax,
          lineTotal: li.lineTotal,
        });
      });
    }
    return rows;
  }, [filteredInvoices, query]);

  const currentYear = new Date().getFullYear();
  const parsedMonth = fromDate ? Number(fromDate.split("-")[1]) : new Date().getMonth() + 1;
  const parsedYear = fromDate ? Number(fromDate.split("-")[0]) : currentYear;

  return (
    <div className="space-y-4 max-w-[1400px] mx-auto pb-12 print:p-0 print:max-w-none print:space-y-3">
      {/* Screen Header */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs print:hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <Link
              href={backHref}
              className="mt-0.5 inline-flex items-center justify-center w-8 h-8 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 transition-colors shrink-0"
              title="Back to Salesmen Report"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div
              className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-extrabold shrink-0 ${
                data.isUnassigned
                  ? "bg-amber-100 text-amber-700"
                  : "bg-blue-100 text-[#2563eb]"
              }`}
            >
              {initials}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-slate-900 truncate">
                  {data.salespersonName}
                </h1>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-[#2563eb] border border-blue-200/80">
                  Salesperson Ledger
                </span>
                {data.isUnassigned && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                    Blank &ldquo;Sold By&rdquo; Fallback
                  </span>
                )}
              </div>
              <p className="text-xs font-semibold text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                <span className="inline-flex items-center gap-1">
                  <Store className="h-3 w-3 text-slate-400" />
                  {scopeLabel}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3 w-3 text-slate-400" />
                  {fromDate} to {toDate}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExportCSV}
              className="h-8.5 text-xs font-bold border-slate-200 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 mr-1.5 text-slate-500" />
              CSV
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExportExcel}
              className="h-8.5 text-xs font-bold border-emerald-200 bg-emerald-50/70 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 mr-1.5 text-emerald-600" />
              Export Excel (.xlsx)
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handlePrintPDF}
              className="h-8.5 text-xs font-bold bg-[#2563eb] hover:bg-[#1d4ed8] text-white cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5 mr-1.5" />
              Export PDF
            </Button>
          </div>
        </div>

        {/* Period Filter Bar */}
        <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              aria-label="Select month"
              value={parsedMonth}
              onChange={(e) => handleSelectMonth(Number(e.target.value), parsedYear)}
              className="h-8 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
            >
              {MONTH_NAMES.map((m, idx) => (
                <option key={m} value={idx + 1}>
                  {m}
                </option>
              ))}
            </select>
            <select
              aria-label="Select year"
              value={parsedYear}
              onChange={(e) => handleSelectMonth(parsedMonth, Number(e.target.value))}
              className="h-8 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
            >
              {[currentYear - 2, currentYear - 1, currentYear, currentYear + 1].map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-1.5 ml-1">
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700"
              />
              <span className="text-[11px] font-bold text-slate-400">to</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => applyDateRange(customFrom, customTo)}
                className="h-8 px-2.5 text-xs font-bold cursor-pointer"
              >
                Apply
              </Button>
            </div>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
            <input
              type="text"
              placeholder="Search invoice, customer, product, HSN..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-8 pl-8 pr-3 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2563eb]/20 focus:border-[#2563eb]"
            />
          </div>
        </div>
      </div>

      {/* Print-Only Header */}
      <div className="hidden print:block border-b border-slate-300 pb-2 mb-2">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-lg font-extrabold text-slate-900">
              Salesperson Sales Report — {data.salespersonName}
            </h1>
            <p className="text-xs text-slate-600">
              {scopeLabel} • Period: {fromDate} to {toDate}
            </p>
          </div>
          <div className="text-right text-xs text-slate-500">
            <div>Invoices: {data.invoiceCount} | Items: {data.itemsSold}</div>
            <div>Total Sales: {formatCurrency(data.totalSales)}</div>
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-xl border border-slate-200/80 p-3.5 shadow-xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Total Sales
          </span>
          <div className="text-2xl font-extrabold text-[#2563eb] mt-0.5">
            {formatCurrency(data.totalSales)}
          </div>
          <span className="text-[10px] font-semibold text-slate-500">
            Discount: {formatCurrency(data.totalDiscount)}
          </span>
        </div>
        <div className="bg-white rounded-xl border border-slate-200/80 p-3.5 shadow-xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Invoices
          </span>
          <div className="text-2xl font-extrabold text-slate-900 mt-0.5">
            {data.invoiceCount}
          </div>
          <span className="text-[10px] font-semibold text-slate-500">
            Avg: {formatCurrency(data.avgOrderValue)}
          </span>
        </div>
        <div className="bg-white rounded-xl border border-slate-200/80 p-3.5 shadow-xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Items Sold
          </span>
          <div className="text-2xl font-extrabold text-slate-900 mt-0.5">
            {data.itemsSold}
          </div>
          <span className="text-[10px] font-semibold text-slate-500">
            Tax: {formatCurrency(data.totalTax)}
          </span>
        </div>
        <div className="bg-white rounded-xl border border-slate-200/80 p-3.5 shadow-xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 block">
            Amount Collected
          </span>
          <div className="text-2xl font-extrabold text-emerald-600 mt-0.5">
            {formatCurrency(data.totalCollected)}
          </div>
          <span className="text-[10px] font-semibold text-slate-500">
            Received payments
          </span>
        </div>
        <div className="bg-white rounded-xl border border-slate-200/80 p-3.5 shadow-xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-rose-500 block">
            Balance Due
          </span>
          <div className="text-2xl font-extrabold text-rose-600 mt-0.5">
            {formatCurrency(data.totalDue)}
          </div>
          <span className="text-[10px] font-semibold text-slate-500">
            Pending collection
          </span>
        </div>
      </div>

      {/* Category & Payment Mode Pills */}
      {(data.categoryBreakdown.length > 0 || data.paymentBreakdown.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="bg-white rounded-xl border border-slate-200/80 p-3.5 shadow-xs">
            <h2 className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-2 flex items-center gap-1.5">
              <Package className="h-3.5 w-3.5 text-[#2563eb]" />
              Category Breakdown
            </h2>
            <div className="flex flex-wrap gap-2">
              {data.categoryBreakdown.map((cat) => (
                <div
                  key={cat.category}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200/80 text-xs"
                >
                  <span className="font-bold text-slate-800">{cat.category}</span>
                  <span className="text-slate-400 mx-1.5">•</span>
                  <span className="font-semibold text-slate-600">{cat.quantity} qty</span>
                  <span className="text-slate-400 mx-1.5">•</span>
                  <span className="font-extrabold text-[#2563eb]">
                    {formatCurrency(cat.revenue)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200/80 p-3.5 shadow-xs">
            <h2 className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-2 flex items-center gap-1.5">
              <Receipt className="h-3.5 w-3.5 text-emerald-600" />
              Payment Mode Breakdown
            </h2>
            <div className="flex flex-wrap gap-2">
              {data.paymentBreakdown.map((pm) => (
                <div
                  key={pm.method}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200/80 text-xs"
                >
                  <span className="font-bold text-slate-800">{pm.method}</span>
                  <span className="text-slate-400 mx-1.5">•</span>
                  <span className="font-semibold text-slate-600">{pm.count} bills</span>
                  <span className="text-slate-400 mx-1.5">•</span>
                  <span className="font-extrabold text-emerald-600">
                    {formatCurrency(pm.amount)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Detailed Ledger Card */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 print:hidden">
          <div className="inline-flex rounded-xl bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("invoices")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewMode === "invoices"
                  ? "bg-white text-[#2563eb] shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Invoice View ({filteredInvoices.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode("items")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewMode === "items"
                  ? "bg-white text-[#2563eb] shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Itemized Products View ({flatItems.length})
            </button>
          </div>
          <span className="text-[11px] font-semibold text-slate-400">
            Excel export includes both sheets (Invoices + Products Sold Breakdown)
          </span>
        </div>

        {/* Invoice View Table */}
        {viewMode === "invoices" ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-100 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                <tr>
                  <th className="px-3 py-2.5 w-8 print:hidden" />
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Invoice No</th>
                  <th className="px-3 py-2.5">Customer</th>
                  <th className="px-3 py-2.5">Products Sold</th>
                  <th className="px-3 py-2.5 text-center">Qty</th>
                  <th className="px-3 py-2.5 text-right">Discount</th>
                  <th className="px-3 py-2.5 text-right">Tax</th>
                  <th className="px-3 py-2.5 text-right">Total</th>
                  <th className="px-3 py-2.5 text-right">Paid</th>
                  <th className="px-3 py-2.5 text-right">Due</th>
                  <th className="px-3 py-2.5 text-center">Mode</th>
                  <th className="px-3 py-2.5 text-center print:hidden">Link</th>
                </tr>
              </thead>
              <tbody>
                {filteredInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={13} className="text-center py-10 text-xs font-semibold text-slate-400">
                      No invoices found for {data.salespersonName} in this date range
                    </td>
                  </tr>
                ) : (
                  filteredInvoices.map((inv) => {
                    const isExpanded = expandedInvoiceIds.has(inv.invoiceId);
                    return (
                      <React.Fragment key={inv.invoiceId}>
                        <tr
                          onClick={() => toggleInvoiceExpand(inv.invoiceId)}
                          className="border-b border-slate-100 hover:bg-slate-50/70 transition-colors cursor-pointer"
                        >
                          <td className="px-3 py-2.5 print:hidden">
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5 text-[#2563eb]" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-xs font-semibold text-slate-600 whitespace-nowrap">
                            {formatDateOfSale(inv.invoiceDate)}
                          </td>
                          <td className="px-3 py-2.5 text-xs font-extrabold text-[#2563eb] whitespace-nowrap">
                            {inv.invoiceNumber}
                          </td>
                          <td className="px-3 py-2.5 text-xs">
                            <div className="font-bold text-slate-800 flex items-center gap-1">
                              <User className="h-3 w-3 text-slate-400 shrink-0 print:hidden" />
                              <span>{inv.customerName}</span>
                            </div>
                            {inv.customerPhone && (
                              <div className="text-[10px] font-medium text-slate-400">
                                {inv.customerPhone}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-[11px] font-medium text-slate-700 max-w-[260px]">
                            {inv.lineItems.length > 0
                              ? inv.lineItems
                                  .map((li) => `${li.description} (x${li.quantity})`)
                                  .join(", ")
                              : "—"}
                          </td>
                          <td className="px-3 py-2.5 text-xs font-bold text-slate-700 text-center">
                            {inv.itemsCount}
                          </td>
                          <td className="px-3 py-2.5 text-xs font-semibold text-slate-600 text-right">
                            {formatCurrency(inv.discount)}
                          </td>
                          <td className="px-3 py-2.5 text-xs font-semibold text-slate-600 text-right">
                            {formatCurrency(inv.tax)}
                          </td>
                          <td className="px-3 py-2.5 text-xs font-extrabold text-slate-900 text-right">
                            {formatCurrency(inv.total)}
                          </td>
                          <td className="px-3 py-2.5 text-xs font-bold text-emerald-600 text-right">
                            {formatCurrency(inv.amountPaid)}
                          </td>
                          <td
                            className={`px-3 py-2.5 text-xs font-bold text-right ${
                              inv.balanceDue > 0 ? "text-rose-600" : "text-slate-400"
                            }`}
                          >
                            {formatCurrency(inv.balanceDue)}
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                              {inv.paymentMethod}
                            </span>
                          </td>
                          <td
                            className="px-3 py-2.5 text-center print:hidden"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <a
                              href={`/share/invoice/${inv.invoiceId}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex p-1 rounded hover:bg-blue-50 text-slate-500 hover:text-[#2563eb]"
                              title="Open Invoice"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          </td>
                        </tr>
                        {isExpanded && inv.lineItems.length > 0 && (
                          <tr className="bg-slate-50/70 border-b border-slate-100">
                            <td colSpan={13} className="px-6 py-2.5">
                              <table className="w-full text-left text-[11px]">
                                <thead>
                                  <tr className="text-[10px] font-bold text-slate-400 uppercase">
                                    <th className="py-1 pr-3">Product</th>
                                    <th className="py-1 pr-3">Category</th>
                                    <th className="py-1 pr-3">HSN</th>
                                    <th className="py-1 pr-3 text-center">Qty</th>
                                    <th className="py-1 pr-3 text-right">Unit Rate</th>
                                    <th className="py-1 pr-3 text-right">Discount</th>
                                    <th className="py-1 pr-3 text-right">Tax</th>
                                    <th className="py-1 text-right">Line Total</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {inv.lineItems.map((li, idx) => (
                                    <tr key={idx} className="border-t border-slate-200/60">
                                      <td className="py-1.5 pr-3 font-semibold text-slate-800">
                                        {li.description}
                                      </td>
                                      <td className="py-1.5 pr-3">
                                        <span className="px-1.5 py-0.5 rounded bg-blue-50 text-[#2563eb] font-bold text-[10px]">
                                          {li.category}
                                        </span>
                                      </td>
                                      <td className="py-1.5 pr-3 font-mono text-slate-600">
                                        {li.hsnCode}
                                      </td>
                                      <td className="py-1.5 pr-3 text-center font-bold">
                                        {li.quantity}
                                      </td>
                                      <td className="py-1.5 pr-3 text-right text-slate-700">
                                        {formatCurrency(li.unitPrice)}
                                      </td>
                                      <td className="py-1.5 pr-3 text-right text-slate-600">
                                        {formatCurrency(li.discountAmount)}
                                      </td>
                                      <td className="py-1.5 pr-3 text-right text-slate-600">
                                        {formatCurrency(li.totalTax)}
                                      </td>
                                      <td className="py-1.5 text-right font-bold text-slate-900">
                                        {formatCurrency(li.lineTotal)}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : (
          /* Itemized Products View */
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-100 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                <tr>
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Invoice No</th>
                  <th className="px-3 py-2.5">Customer</th>
                  <th className="px-3 py-2.5">Product / Item Sold</th>
                  <th className="px-3 py-2.5">Category</th>
                  <th className="px-3 py-2.5">HSN Code</th>
                  <th className="px-3 py-2.5 text-center">Qty</th>
                  <th className="px-3 py-2.5 text-right">Unit Rate</th>
                  <th className="px-3 py-2.5 text-right">Discount</th>
                  <th className="px-3 py-2.5 text-right">Taxable</th>
                  <th className="px-3 py-2.5 text-right">Tax</th>
                  <th className="px-3 py-2.5 text-right">Line Total</th>
                </tr>
              </thead>
              <tbody>
                {flatItems.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="text-center py-10 text-xs font-semibold text-slate-400">
                      No line items found for {data.salespersonName} in this date range
                    </td>
                  </tr>
                ) : (
                  flatItems.map((item) => (
                    <tr
                      key={item.rowKey}
                      className="border-b border-slate-100 hover:bg-slate-50/60 transition-colors"
                    >
                      <td className="px-3 py-2.5 text-xs font-semibold text-slate-600 whitespace-nowrap">
                        {formatDateOfSale(item.invoiceDate)}
                      </td>
                      <td className="px-3 py-2.5 text-xs font-extrabold text-[#2563eb] whitespace-nowrap">
                        {item.invoiceNumber}
                      </td>
                      <td className="px-3 py-2.5 text-xs font-semibold text-slate-700">
                        {item.customerName}
                      </td>
                      <td className="px-3 py-2.5 text-xs font-bold text-slate-900">
                        {item.description}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="px-2 py-0.5 rounded bg-blue-50 text-[#2563eb] font-bold text-[10px]">
                          {item.category}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-xs font-mono text-slate-600">
                        {item.hsnCode}
                      </td>
                      <td className="px-3 py-2.5 text-xs font-bold text-slate-800 text-center">
                        {item.quantity}
                      </td>
                      <td className="px-3 py-2.5 text-xs font-semibold text-slate-700 text-right">
                        {formatCurrency(item.unitPrice)}
                      </td>
                      <td className="px-3 py-2.5 text-xs font-semibold text-slate-600 text-right">
                        {formatCurrency(item.discountAmount)}
                      </td>
                      <td className="px-3 py-2.5 text-xs font-semibold text-slate-700 text-right">
                        {formatCurrency(item.taxableValue)}
                      </td>
                      <td className="px-3 py-2.5 text-xs font-semibold text-slate-600 text-right">
                        {formatCurrency(item.totalTax)}
                      </td>
                      <td className="px-3 py-2.5 text-xs font-extrabold text-slate-900 text-right">
                        {formatCurrency(item.lineTotal)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
