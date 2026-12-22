"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { 
  ClipboardList, 
  ShoppingBag, 
  AlertTriangle, 
  Calendar, 
  ChevronRight, 
  ChevronDown,
  AlertCircle, 
  Package, 
  Truck,
  RotateCcw,
  Receipt,
  MessageSquare, 
  Clock, 
  Activity, 
  ArrowUpRight, 
  CheckCircle2, 
  Phone, 
  Inbox, 
  TrendingUp, 
  Wallet, 
  CircleDollarSign, 
  CreditCard,
  Plus
} from "lucide-react";
import { formatCurrency, cn } from "@/lib/utils";
import { 
  DashboardData, 
  AppointmentItem, 
  RecentOrder, 
  StockAlert, 
  RecentActivityItem 
} from "@/services/dashboard.service";
import { AppointmentDetailsModal } from "./AppointmentDetailsModal";
import { offlineDB } from "@/lib/offline/db";
import { openWhatsAppChat } from "@/utils/whatsapp-parser";
import { isPlaceholderPhoneNumber } from "@/lib/invoice-customer-policy";
import { WhatsAppPhonePromptModal } from "@/components/shop/WhatsAppPhonePromptModal";
import { usePortionedDashboard } from "@/hooks/usePortionedDashboard";
import { PortionedTimeframeBar } from "@/components/dashboard/PortionedTimeframeBar";
import { shopScopeKey, sanitizeTimeframe, saveClientUiPreference } from "@/lib/ui-preferences";

interface StoreOverviewClientProps {
  data: DashboardData;
  shopName?: string;
  internalShopName?: string;
  currentTimeframe?: string;
  shopId?: string;
}

const timeframeOptions = [
  { value: "24h", label: "Today (24h)" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7d", label: "Last 7 Days" },
  { value: "30d", label: "Last 30 Days" },
  { value: "90d", label: "Last 90 Days" },
  { value: "12m", label: "Last 12 Months" },
  { value: "ytd", label: "Year to Date" },
  { value: "all", label: "All Time" },
];

function getRelativeTimeString(dateIso: string) {
  try {
    const d = new Date(dateIso);
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffSec = Math.floor(diffMs / 1000);
    const diffMin = Math.floor(diffSec / 60);
    const diffHrs = Math.floor(diffMin / 60);
    const diffDays = Math.floor(diffHrs / 24);

    if (diffMin < 1) return "Just now";
    if (diffMin < 60) return `${diffMin}m ago`;
    if (diffHrs < 24) return `${diffHrs}h ago`;
    if (diffDays === 1) return "Yesterday";
    if (diffDays < 7) return `${diffDays}d ago`;
    return d.toLocaleDateString("en-IN", { month: "short", day: "numeric" });
  } catch {
    return dateIso;
  }
}

export default function StoreOverviewClient({ 
  data: initialData, 
  shopName = "Vision Plus Outlet", 
  internalShopName,
  currentTimeframe = "24h",
  shopId,
}: StoreOverviewClientProps) {
  const displayCounterName = internalShopName || shopName;
  const router = useRouter();
  const { data, progress, selectPortion, togglePause } = usePortionedDashboard({
    initialData,
    shopId: shopId || "all",
    timeframe: currentTimeframe || "24h",
  });

  // DEFAULT ACTIVE TAB: Starts with 1st KPI Card (Pending Orders)
  const [activeTab, setActiveTab] = useState<"pending" | "pickup" | "delayed" | "appointments">("pending");
  const [selectedAppointment, setSelectedAppointment] = useState<AppointmentItem | null>(null);

  const [appointmentsList, setAppointmentsList] = useState<AppointmentItem[]>(data?.todayAppointments || data?.appointments || []);
  const [kpis, setKpis] = useState(data?.kpis || {
    revenue: 0,
    collections: 0,
    pendingOrders: 0,
    readyForPickupOrders: 0,
    delayedOrders: 0,
    appointmentsToday: 0,
    lowStockAlerts: 0,
    pendingPayments: 0,
    totalOrdersCount: 0,
    avgOrderValue: 0,
    paidInvoicesCount: 0,
    patientVisitsCount: 0,
  });
  const [recentOrders, setRecentOrders] = useState<RecentOrder[]>(data?.recentOrders || []);
  const [pendingOrders, setPendingOrders] = useState<RecentOrder[]>(data?.pendingOrders || []);
  const [pickupOrders, setPickupOrders] = useState<RecentOrder[]>(data?.pickupOrders || []);
  const [delayedOrders, setDelayedOrders] = useState<RecentOrder[]>(data?.delayedOrders || []);
  const [recentActivities, setRecentActivities] = useState<RecentActivityItem[]>(data?.recentActivities || []);
  const [stockAlerts, setStockAlerts] = useState<StockAlert[]>(data?.stockAlerts || []);

  // Bottom tabs state
  const [bottomTab, setBottomTab] = useState<"activities" | "orders" | "stock">("activities");
  const [activityFilter, setActivityFilter] = useState<string>("ALL");

  // Sync server props when online or refreshed
  useEffect(() => {
    if (typeof navigator === "undefined" || navigator.onLine) {
      if (data?.kpis) setKpis(data.kpis);
      if (data?.todayAppointments || data?.appointments) {
        setAppointmentsList(data.todayAppointments || data.appointments);
      }
      if (data?.recentOrders) setRecentOrders(data.recentOrders);
      if (data?.pendingOrders) setPendingOrders(data.pendingOrders);
      if (data?.pickupOrders) setPickupOrders(data.pickupOrders);
      if (data?.delayedOrders) setDelayedOrders(data.delayedOrders);
      if (data?.recentActivities) setRecentActivities(data.recentActivities);
      if (data?.stockAlerts) setStockAlerts(data.stockAlerts);
    }
  }, [data]);

  // Resilient IndexedDB hydration for offline mode
  useEffect(() => {
    async function loadOfflineStoreData() {
      if (typeof navigator === "undefined") return;
      if (!navigator.onLine || !data?.kpis || (data?.recentOrders && data.recentOrders.length === 0)) {
        try {
          const [cachedApps, cachedOrders, cachedInv, offlineQueue] = await Promise.all([
            offlineDB.cached_appointments.toArray(),
            offlineDB.cached_orders.toArray(),
            offlineDB.cached_inventory.toArray(),
            offlineDB.offline_invoices_queue.toArray(),
          ]);

          const todayStr = new Date().toISOString().split("T")[0];

          // 1. Appointments Today
          if (cachedApps.length > 0) {
            const mappedApps: AppointmentItem[] = cachedApps
              .filter((a) => a.appointmentDate === todayStr || !a.appointmentDate)
              .map((a) => ({
                id: a.id,
                customerName: a.patientName,
                customerPhone: a.patientPhone,
                visitTime: a.appointmentTime || "10:00 AM",
                purposeOfVisit: a.type || "Routine Eye Exam",
                status: (a.status as any) || "CONFIRMED",
                notes: a.notes,
              }));
            if (mappedApps.length > 0) {
              setAppointmentsList(mappedApps);
            }
          }

          // 2. Orders & KPIs
          let pendingCount = 0;
          let pickupCount = 0;
          let delayedCount = 0;
          const mappedRecentOrders: RecentOrder[] = [];
          const mappedPendingOrders: RecentOrder[] = [];
          const mappedPickupOrders: RecentOrder[] = [];
          const mappedDelayedOrders: RecentOrder[] = [];

          // Queue items first
          const seenOrderIds = new Set<string>();
          for (const q of offlineQueue) {
            const p = q.payload;
            const items = p?.invoiceItems || p?.items || [];
            let subtotal = 0;
            let calculatedDiscount = 0;
            let totalTax = 0;
            for (const it of items) {
              subtotal += (Number(it.unitPrice) || 0) * (Number(it.quantity) || 1);
              calculatedDiscount += Number(it.discountAmount) || 0;
              totalTax += (Number(it.cgstAmount) || 0) + (Number(it.sgstAmount) || 0) + (Number(it.igstAmount) || 0);
            }
            const grandTotal = Math.max(0, subtotal - calculatedDiscount) + totalTax;
            const amount = p?.total !== undefined ? parseFloat(p.total) : (grandTotal || subtotal);

            const orderKey = q.offlineInvoiceNumber || q.id;
            seenOrderIds.add(orderKey);

            const row: RecentOrder = {
              id: q.id,
              invoiceNumber: q.offlineInvoiceNumber || `OFF-${q.id.slice(0, 8)}`,
              customerName: p?.customer?.fullName || "Walk-in Patient",
              customerPhone: p?.customer?.phone || undefined,
              amount,
              status: q.syncStatus === "SYNCED" ? "PAID" : "PENDING",
              fulfillmentStatus: "UNDER_PROCESSING",
              dateStr: new Date(q.createdAt).toLocaleDateString(),
            };

            mappedRecentOrders.push(row);
            mappedPendingOrders.push(row);
            pendingCount++;
          }

          // Cached orders (avoid duplicate counts)
          for (const o of cachedOrders) {
            const orderKey = o.invoiceNumber || o.id;
            if (seenOrderIds.has(orderKey)) {
              continue;
            }
            seenOrderIds.add(orderKey);

            const row: RecentOrder = {
              id: o.id,
              invoiceNumber: o.invoiceNumber,
              customerName: o.customerName,
              customerPhone: o.customerPhone || undefined,
              amount: parseFloat(o.totalAmount) || 0,
              status: parseFloat(o.dueAmount) === 0 ? "PAID" : parseFloat(o.paidAmount) > 0 ? "PARTIALLY_PAID" : "PENDING",
              fulfillmentStatus: o.status,
              dateStr: new Date(o.createdAt).toLocaleDateString(),
              estimatedDelivery: o.deliveryDate || undefined,
            };

            if (mappedRecentOrders.length < 8) {
              mappedRecentOrders.push(row);
            }

            if (o.status !== "DELIVERED") {
              pendingCount++;
              mappedPendingOrders.push(row);
              if (o.status === "READY" || o.status === "PROCESSING") {
                pickupCount++;
                mappedPickupOrders.push(row);
              }
              if (o.deliveryDate && o.deliveryDate < todayStr) {
                delayedCount++;
                mappedDelayedOrders.push(row);
              }
            }
          }

          if (mappedRecentOrders.length > 0) setRecentOrders(mappedRecentOrders);
          if (mappedPendingOrders.length > 0) setPendingOrders(mappedPendingOrders);
          if (mappedPickupOrders.length > 0) setPickupOrders(mappedPickupOrders);
          if (mappedDelayedOrders.length > 0) setDelayedOrders(mappedDelayedOrders);

          // 3. Stock Alerts
          const lowStock = cachedInv
            .filter((i) => i.quantity <= ((i as any).minQuantity || 5))
            .slice(0, 8)
            .map((i) => ({
              id: i.id,
              name: i.name,
              units: i.quantity,
              sku: i.sku || undefined,
              status: (i.quantity <= 0 ? "OUT_OF_STOCK" : "LOW_STOCK") as any,
            }));

          if (lowStock.length > 0) {
            setStockAlerts(lowStock);
          }

          setKpis((prev) => ({
            ...prev,
            pendingOrders: pendingCount,
            readyForPickupOrders: pickupCount,
            delayedOrders: delayedCount,
            appointmentsToday: cachedApps.filter((a) => a.appointmentDate === todayStr).length,
          }));
        } catch (err) {
          console.warn("[StoreOverviewClient] Failed to load offline dashboard data:", err);
        }
      }
    }

    loadOfflineStoreData();

    const handleDataUpdated = () => {
      if (!navigator.onLine) {
        loadOfflineStoreData();
      }
    };

    window.addEventListener("offline-databank-updated", handleDataUpdated);
    window.addEventListener("offline", loadOfflineStoreData);
    return () => {
      window.removeEventListener("offline-databank-updated", handleDataUpdated);
      window.removeEventListener("offline", loadOfflineStoreData);
    };
  }, [data]);

  const handleStatusUpdated = (appointmentId: string, newStatus: "COMPLETED" | "CANCELLED" | "CONFIRMED") => {
    setAppointmentsList((prev) =>
      prev.map((app) => (app.id === appointmentId ? { ...app, status: newStatus } : app))
    );
  };

  const getInitials = (name: string) => {
    const parts = name.trim().split(" ");
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  };

  const handleTimeframeChange = (newTf: string) => {
    const clean = sanitizeTimeframe(newTf);
    if (clean) {
      saveClientUiPreference(shopScopeKey(shopId), "dashboardTimeframe", clean);
    }
    router.push(`/shop/dashboard?timeframe=${newTf}`);
  };

  const [waPromptTarget, setWaPromptTarget] = useState<{
    name?: string;
    orderNum?: string;
  } | null>(null);

  const handleWhatsAppContact = (e: React.MouseEvent, phone?: string, name?: string, orderNum?: string) => {
    e.stopPropagation();
    const digits = (phone || "").replace(/\D/g, "");
    if (!digits || digits.length < 10 || isPlaceholderPhoneNumber(digits)) {
      setWaPromptTarget({ name, orderNum });
      return;
    }
    const greeting = `Hello ${name || "Customer"}, this is ${shopName} regarding your order ${orderNum || ""}.`;
    openWhatsAppChat(digits, greeting);
  };

  // Filtered Activities
  const filteredActivities = useMemo(() => {
    if (activityFilter === "ALL") return recentActivities;
    return recentActivities.filter((a) => a.type === activityFilter);
  }, [recentActivities, activityFilter]);

  return (
    <div className="space-y-4 sm:space-y-4.5 select-none max-w-[1400px] mx-auto pb-8">
      {/* ========================================================================= */}
      {/* PAGE HEADER & DYNAMIC TIMEFRAME CONTROLS */}
      {/* ========================================================================= */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200/90 rounded-2xl p-4 sm:px-5 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900">
              Store Overview
            </h1>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200/80">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Live Outlet
            </span>
          </div>
          <p className="text-xs text-slate-500 font-medium mt-0.5 flex items-center gap-1.5">
            <span>Managing counter:</span>
            <strong className="text-slate-800 font-bold">{displayCounterName}</strong>
            <span className="text-slate-300">•</span>
            <span>Real-time POS queue & fulfillment tracking</span>
          </p>
        </div>

        {/* Timeframe Selector Controls */}
        <div className="flex items-center gap-2 self-start sm:self-center">
          <div className="relative">
            <select
              value={currentTimeframe}
              onChange={(e) => handleTimeframeChange(e.target.value)}
              className="appearance-none bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold py-2 pl-3 pr-8 rounded-xl cursor-pointer transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              {timeframeOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <ChevronDown className="h-3.5 w-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          <Link
            href="/shop/invoices/new"
            className="h-9 px-3.5 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">New Invoice</span>
            <span className="sm:hidden">Bill</span>
          </Link>
        </div>
      </div>

      <PortionedTimeframeBar
        progress={progress}
        onSelectPortion={selectPortion}
        onTogglePause={togglePause}
      />

      {/* ========================================================================= */}
      {/* FINANCIAL OVERVIEW SNAPSHOT STRIP (Live Revenue, Cash Inflow, Dues, Ticket) */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3 bg-white border border-slate-200/90 rounded-2xl p-2.5 sm:p-3 shadow-xs">
        {/* Metric 1: Billed Sales */}
        <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-slate-50/70 border border-slate-100/90">
          <div className="h-8 w-8 rounded-lg bg-blue-50 text-[#2563EB] flex items-center justify-center shrink-0">
            <TrendingUp className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
              Billed Revenue
            </span>
            <span className="text-sm sm:text-base font-black text-slate-900 tracking-tight truncate block">
              {formatCurrency(kpis.revenue || 0)}
            </span>
          </div>
        </div>

        {/* Metric 2: Cash Collections */}
        <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-slate-50/70 border border-slate-100/90">
          <div className="h-8 w-8 rounded-lg bg-emerald-50 text-[#059669] flex items-center justify-center shrink-0">
            <Wallet className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
              Cash Collected
            </span>
            <span className="text-sm sm:text-base font-black text-emerald-600 tracking-tight truncate block">
              {formatCurrency(kpis.collections || 0)}
            </span>
          </div>
        </div>

        {/* Metric 3: Active Dues */}
        <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-slate-50/70 border border-slate-100/90">
          <div className={cn(
            "h-8 w-8 rounded-lg flex items-center justify-center shrink-0",
            (kpis.pendingPayments || 0) > 0 ? "bg-rose-50 text-[#DC2626]" : "bg-emerald-50 text-[#059669]"
          )}>
            <CircleDollarSign className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
              Pending Dues
            </span>
            <span className={cn(
              "text-sm sm:text-base font-black tracking-tight truncate block",
              (kpis.pendingPayments || 0) > 0 ? "text-rose-600" : "text-slate-900"
            )}>
              {formatCurrency(kpis.pendingPayments || 0)}
            </span>
          </div>
        </div>

        {/* Metric 4: Average Order Value */}
        <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-slate-50/70 border border-slate-100/90">
          <div className="h-8 w-8 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
            <CreditCard className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
              Avg Ticket Size
            </span>
            <span className="text-sm sm:text-base font-black text-slate-900 tracking-tight truncate block">
              {formatCurrency(kpis.avgOrderValue || 0)}
            </span>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* TOP 4 INTERACTIVE FULFILLMENT KPI CARDS (0ms Table Filter Switch) */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-3.5">
        {/* Card 1: PENDING ORDERS (Default Landing Selection) */}
        <div 
          onClick={() => setActiveTab("pending")}
          className={cn(
            "rounded-2xl p-3.5 sm:p-4 flex flex-col justify-between transition-all duration-200 cursor-pointer min-h-[104px] relative",
            activeTab === "pending"
              ? "bg-blue-50/25 border-2 border-[#2563EB] shadow-md shadow-blue-500/10 scale-[1.01]"
              : "bg-white border border-[#E5E7EB] hover:border-slate-300 hover:shadow-xs"
          )}
        >
          <div className="flex items-center justify-between">
            <div className="p-2 rounded-xl bg-blue-50 text-[#2563EB]">
              <ClipboardList className="h-4.5 w-4.5" />
            </div>
            <span className="bg-[#EFF6FF] text-[#2563EB] text-[10px] font-extrabold px-2 py-0.5 rounded-full border border-blue-200">
              In Fulfillment
            </span>
          </div>
          <div>
            <span className="text-[10px] font-bold text-[#6B7280] uppercase tracking-wider block mt-2.5">
              PENDING ORDERS
            </span>
            <div className="text-2xl font-black text-[#111827] tracking-tight mt-0.5 flex items-baseline gap-1.5">
              <span>{kpis.pendingOrders}</span>
              <span className="text-[11px] font-bold text-slate-400">active jobs</span>
            </div>
          </div>
        </div>

        {/* Card 2: READY FOR PICKUP */}
        <div 
          onClick={() => setActiveTab("pickup")}
          className={cn(
            "rounded-2xl p-3.5 sm:p-4 flex flex-col justify-between transition-all duration-200 cursor-pointer min-h-[104px] relative",
            activeTab === "pickup"
              ? "bg-emerald-50/25 border-2 border-[#2563EB] shadow-md shadow-emerald-500/10 scale-[1.01]"
              : "bg-white border border-[#E5E7EB] hover:border-slate-300 hover:shadow-xs"
          )}
        >
          <div className="flex items-center justify-between">
            <div className="p-2 rounded-xl bg-emerald-50 text-[#059669]">
              <ShoppingBag className="h-4.5 w-4.5" />
            </div>
            <span className="bg-[#ECFDF5] text-[#059669] text-[10px] font-extrabold px-2 py-0.5 rounded-full border border-emerald-200">
              Ready
            </span>
          </div>
          <div>
            <span className="text-[10px] font-bold text-[#6B7280] uppercase tracking-wider block mt-2.5">
              READY FOR PICKUP
            </span>
            <div className="text-2xl font-black text-[#111827] tracking-tight mt-0.5 flex items-baseline gap-1.5">
              <span>{kpis.readyForPickupOrders}</span>
              <span className="text-[11px] font-bold text-slate-400">awaiting pickup</span>
            </div>
          </div>
        </div>

        {/* Card 3: DELAYED ORDERS */}
        <div 
          onClick={() => setActiveTab("delayed")}
          className={cn(
            "rounded-2xl p-3.5 sm:p-4 flex flex-col justify-between transition-all duration-200 cursor-pointer min-h-[104px] relative",
            activeTab === "delayed"
              ? "bg-rose-50/25 border-2 border-[#2563EB] shadow-md shadow-rose-500/10 scale-[1.01]"
              : "bg-white border border-[#E5E7EB] hover:border-slate-300 hover:shadow-xs"
          )}
        >
          <div className="flex items-center justify-between">
            <div className="p-2 rounded-xl bg-rose-50 text-[#DC2626]">
              <AlertTriangle className="h-4.5 w-4.5" />
            </div>
            <span className={cn(
              "text-[10px] font-extrabold px-2 py-0.5 rounded-full border",
              kpis.delayedOrders > 0
                ? "bg-[#FEF2F2] text-[#DC2626] border-rose-200"
                : "bg-emerald-50 text-[#059669] border-emerald-200"
            )}>
              {kpis.delayedOrders > 0 ? "Requires Action" : "All On Track"}
            </span>
          </div>
          <div>
            <span className="text-[10px] font-bold text-[#6B7280] uppercase tracking-wider block mt-2.5">
              DELAYED ORDERS
            </span>
            <div className={cn(
              "text-2xl font-black tracking-tight mt-0.5 flex items-baseline gap-1.5",
              kpis.delayedOrders > 0 ? "text-[#DC2626]" : "text-[#111827]"
            )}>
              <span>{kpis.delayedOrders}</span>
              <span className="text-[11px] font-bold text-slate-400">overdue</span>
            </div>
          </div>
        </div>

        {/* Card 4: APPOINTMENTS TODAY */}
        <div 
          onClick={() => setActiveTab("appointments")}
          className={cn(
            "rounded-2xl p-3.5 sm:p-4 flex flex-col justify-between transition-all duration-200 cursor-pointer min-h-[104px] relative",
            activeTab === "appointments"
              ? "bg-indigo-50/25 border-2 border-[#2563EB] shadow-md shadow-indigo-500/10 scale-[1.01]"
              : "bg-white border border-[#E5E7EB] hover:border-slate-300 hover:shadow-xs"
          )}
        >
          <div className="flex items-center justify-between">
            <div className="p-2 rounded-xl bg-indigo-50 text-indigo-600">
              <Calendar className="h-4.5 w-4.5" />
            </div>
            <span className="bg-indigo-50 text-indigo-700 text-[10px] font-extrabold px-2 py-0.5 rounded-full border border-indigo-200">
              Consultations
            </span>
          </div>
          <div>
            <span className="text-[10px] font-bold text-[#6B7280] uppercase tracking-wider block mt-2.5">
              APPOINTMENTS TODAY
            </span>
            <div className="text-2xl font-black text-[#111827] tracking-tight mt-0.5 flex items-baseline gap-1.5">
              <span>{kpis.appointmentsToday}</span>
              <span className="text-[11px] font-bold text-slate-400">scheduled</span>
            </div>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* DYNAMIC UPPER TABLE CONTAINER (Updates in 0ms when clicking any KPI Card) */}
      {/* ========================================================================= */}
      <div className="bg-white border border-[#E5E7EB] rounded-2xl shadow-xs overflow-hidden">
        {/* Table Header Bar */}
        <div className="px-4 sm:px-5 py-3 border-b border-[#E5E7EB] flex items-center justify-between bg-white">
          <div className="flex items-center gap-2.5">
            {activeTab === "pending" && <ClipboardList className="h-4.5 w-4.5 text-[#2563EB]" />}
            {activeTab === "pickup" && <ShoppingBag className="h-4.5 w-4.5 text-[#059669]" />}
            {activeTab === "delayed" && <AlertTriangle className="h-4.5 w-4.5 text-[#DC2626]" />}
            {activeTab === "appointments" && <Calendar className="h-4.5 w-4.5 text-indigo-600 text-[#2563EB]" />}
            
            <h2 className="text-sm sm:text-base font-black text-[#111827] tracking-tight">
              {activeTab === "pending" && `Pending Orders in Fulfillment (${pendingOrders.length})`}
              {activeTab === "pickup" && `Orders Ready for Pickup (${pickupOrders.length})`}
              {activeTab === "delayed" && `Delayed Orders Requiring Follow-Up (${delayedOrders.length})`}
              {activeTab === "appointments" && `Today's Optometry Appointments (${appointmentsList.length})`}
            </h2>
          </div>

          <div>
            {activeTab === "appointments" ? (
              <Link 
                href="/shop/appointments" 
                className="text-xs font-bold text-[#2563EB] hover:underline flex items-center gap-1"
              >
                <span>Full Calendar</span>
                <ChevronRight className="h-3 w-3" />
              </Link>
            ) : (
              <Link 
                href="/shop/orders" 
                className="text-xs font-bold text-[#2563EB] hover:underline flex items-center gap-1"
              >
                <span>All Orders</span>
                <ChevronRight className="h-3 w-3" />
              </Link>
            )}
          </div>
        </div>

        {/* Dynamic Table Content based on activeTab */}
        <div className="overflow-x-auto">
          {/* TAB 1: PENDING ORDERS (Default Landing Selection) */}
          {activeTab === "pending" && (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F3F6FA] text-[10px] font-bold text-[#6B7280] uppercase tracking-wider">
                  <th className="py-2.5 px-4 sm:px-5">ORDER #</th>
                  <th className="py-2.5 px-4 sm:px-5">PATIENT / CUSTOMER</th>
                  <th className="py-2.5 px-4 sm:px-5 text-right">TOTAL AMOUNT</th>
                  <th className="py-2.5 px-4 sm:px-5 text-center">PAYMENT</th>
                  <th className="py-2.5 px-4 sm:px-5 text-center">FULFILLMENT</th>
                  <th className="py-2.5 px-4 sm:px-5 text-right">ACTION</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] bg-white">
                {pendingOrders.length === 0 ? (
                  <tr>
                    <td colSpan={6}>
                      <div className="py-12 px-4 text-center">
                        <div className="h-12 w-12 rounded-2xl bg-blue-50 text-[#2563EB] flex items-center justify-center mx-auto mb-3 shadow-inner">
                          <ClipboardList className="h-6 w-6" />
                        </div>
                        <h3 className="text-sm font-bold text-slate-800">All Orders Fulfilled</h3>
                        <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                          There are currently zero pending jobs in the optical lab or edging queue.
                        </p>
                        <div className="mt-4">
                          <Link
                            href="/shop/invoices/new"
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold transition-all shadow-xs"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>Create New Bill</span>
                          </Link>
                        </div>
                      </div>
                    </td>
                  </tr>
                ) : (
                  pendingOrders.map((order) => (
                    <tr key={order.id} className="hover:bg-[#F9FAFB] transition-colors group">
                      <td className="py-2.5 px-4 sm:px-5 font-mono text-xs font-bold text-[#2563EB]">
                        <Link href="/shop/orders" className="hover:underline">
                          {order.invoiceNumber || order.id}
                        </Link>
                      </td>
                      <td className="py-2.5 px-4 sm:px-5">
                        <div className="flex items-center gap-2">
                          <div>
                            <span className="text-xs font-bold text-[#111827] block">
                              {order.customerName}
                            </span>
                            {order.customerPhone && (
                              <div className="flex items-center gap-1.5 mt-0.5">
                                <span className="text-[10px] text-[#6B7280]">{order.customerPhone}</span>
                                <button
                                  type="button"
                                  onClick={(e) => handleWhatsAppContact(e, order.customerPhone, order.customerName, order.invoiceNumber)}
                                  className="text-emerald-600 hover:text-emerald-700 p-0.5 rounded cursor-pointer"
                                  title="Contact on WhatsApp"
                                >
                                  <MessageSquare className="h-3 w-3" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-4 sm:px-5 text-right text-xs font-black text-[#111827]">
                        {formatCurrency(order.amount)}
                      </td>
                      <td className="py-2.5 px-4 sm:px-5 text-center">
                        <span className={cn(
                          "inline-block px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border",
                          order.status === "PAID"
                            ? "bg-[#ECFDF5] text-[#059669] border-emerald-200"
                            : order.status === "PARTIALLY_PAID"
                            ? "bg-[#FFFBEB] text-[#D97706] border-amber-200"
                            : "bg-[#FEF2F2] text-[#DC2626] border-red-200"
                        )}>
                          {order.status === "PARTIALLY_PAID" ? "Partial" : order.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 sm:px-5 text-center">
                        <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-100 text-[#374151] border border-slate-200">
                          {order.fulfillmentStatus || "UNDER_PROCESSING"}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 sm:px-5 text-right">
                        <Link 
                          href="/shop/orders" 
                          className="h-7 px-2.5 rounded-lg bg-white border border-[#D1D5DB] hover:bg-[#F9FAFB] text-[#374151] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                        >
                          Manage <ChevronRight className="h-3 w-3 text-[#6B7280]" />
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {/* TAB 2: READY FOR PICKUP */}
          {activeTab === "pickup" && (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F3F6FA] text-[10px] font-bold text-[#6B7280] uppercase tracking-wider">
                  <th className="py-2.5 px-4 sm:px-5">ORDER #</th>
                  <th className="py-2.5 px-4 sm:px-5">CUSTOMER NAME</th>
                  <th className="py-2.5 px-4 sm:px-5">CONTACT PHONE</th>
                  <th className="py-2.5 px-4 sm:px-5 text-right">TOTAL AMOUNT</th>
                  <th className="py-2.5 px-4 sm:px-5 text-center">STATUS</th>
                  <th className="py-2.5 px-4 sm:px-5 text-right">ACTION</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] bg-white">
                {pickupOrders.length === 0 ? (
                  <tr>
                    <td colSpan={6}>
                      <div className="py-12 px-4 text-center">
                        <div className="h-12 w-12 rounded-2xl bg-emerald-50 text-[#059669] flex items-center justify-center mx-auto mb-3 shadow-inner">
                          <ShoppingBag className="h-6 w-6" />
                        </div>
                        <h3 className="text-sm font-bold text-slate-800">No Orders Awaiting Pickup</h3>
                        <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                          All completed spectacles and contact lenses have been handed over to customers.
                        </p>
                        <div className="mt-4">
                          <Link
                            href="/shop/orders"
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold transition-all shadow-2xs"
                          >
                            <span>View All Orders</span>
                            <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                          </Link>
                        </div>
                      </div>
                    </td>
                  </tr>
                ) : (
                  pickupOrders.map((order) => (
                    <tr key={order.id} className="hover:bg-[#F9FAFB] transition-colors group">
                      <td className="py-2.5 px-4 sm:px-5 font-mono text-xs font-bold text-[#2563EB]">
                        {order.invoiceNumber || order.id}
                      </td>
                      <td className="py-2.5 px-4 sm:px-5">
                        <span className="text-xs font-bold text-[#111827]">
                          {order.customerName}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 sm:px-5">
                        {order.customerPhone ? (
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-[#6B7280]">{order.customerPhone}</span>
                            <button
                              type="button"
                              onClick={(e) => handleWhatsAppContact(e, order.customerPhone, order.customerName, order.invoiceNumber)}
                              className="text-emerald-600 hover:text-emerald-700 p-0.5 rounded cursor-pointer"
                              title="Notify ready for pickup via WhatsApp"
                            >
                              <MessageSquare className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">N/A</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 sm:px-5 text-right text-xs font-black text-[#111827]">
                        {formatCurrency(order.amount)}
                      </td>
                      <td className="py-2.5 px-4 sm:px-5 text-center">
                        <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-[#ECFDF5] text-[#059669] border border-emerald-200">
                          Ready In Store
                        </span>
                      </td>
                      <td className="py-2.5 px-4 sm:px-5 text-right">
                        <Link 
                          href="/shop/orders" 
                          className="h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                        >
                          Deliver <ChevronRight className="h-3 w-3 text-emerald-100" />
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {/* TAB 3: DELAYED ORDERS */}
          {activeTab === "delayed" && (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F3F6FA] text-[10px] font-bold text-[#6B7280] uppercase tracking-wider">
                  <th className="py-2.5 px-4 sm:px-5">ORDER #</th>
                  <th className="py-2.5 px-4 sm:px-5">CUSTOMER NAME</th>
                  <th className="py-2.5 px-4 sm:px-5">ESTIMATED DELIVERY</th>
                  <th className="py-2.5 px-4 sm:px-5 text-right">TOTAL AMOUNT</th>
                  <th className="py-2.5 px-4 sm:px-5 text-center">URGENCY</th>
                  <th className="py-2.5 px-4 sm:px-5 text-right">ACTION</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] bg-white">
                {delayedOrders.length === 0 ? (
                  <tr>
                    <td colSpan={6}>
                      <div className="py-12 px-4 text-center">
                        <div className="h-12 w-12 rounded-2xl bg-emerald-50 text-[#059669] flex items-center justify-center mx-auto mb-3 shadow-inner">
                          <CheckCircle2 className="h-6 w-6" />
                        </div>
                        <h3 className="text-sm font-bold text-slate-800">All Delivery Promises On Track</h3>
                        <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                          Outstanding! Zero delayed customer orders across active glazing and delivery schedules.
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  delayedOrders.map((order) => (
                    <tr key={order.id} className="hover:bg-[#F9FAFB] transition-colors group">
                      <td className="py-2.5 px-4 sm:px-5 font-mono text-xs font-bold text-[#DC2626]">
                        {order.invoiceNumber || order.id}
                      </td>
                      <td className="py-2.5 px-4 sm:px-5">
                        <span className="text-xs font-bold text-[#111827] block">
                          {order.customerName}
                        </span>
                        {order.customerPhone && (
                          <span className="text-[10px] text-[#6B7280]">{order.customerPhone}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 sm:px-5 text-xs font-bold text-[#DC2626]">
                        {order.estimatedDelivery ? new Date(order.estimatedDelivery).toLocaleDateString() : "Overdue"}
                      </td>
                      <td className="py-2.5 px-4 sm:px-5 text-right text-xs font-black text-[#111827]">
                        {formatCurrency(order.amount)}
                      </td>
                      <td className="py-2.5 px-4 sm:px-5 text-center">
                        <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-[#FEF2F2] text-[#DC2626] border border-red-200">
                          Delayed
                        </span>
                      </td>
                      <td className="py-2.5 px-4 sm:px-5 text-right">
                        <Link 
                          href="/shop/orders" 
                          className="h-7 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                        >
                          Expedite <ChevronRight className="h-3 w-3 text-rose-100" />
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {/* TAB 4: APPOINTMENTS TODAY */}
          {activeTab === "appointments" && (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F3F6FA] text-[10px] font-bold text-[#6B7280] uppercase tracking-wider">
                  <th className="py-2.5 px-4 sm:px-5">PATIENT NAME</th>
                  <th className="py-2.5 px-4 sm:px-5">PHONE NUMBER</th>
                  <th className="py-2.5 px-4 sm:px-5">SCHEDULED TIME</th>
                  <th className="py-2.5 px-4 sm:px-5">PURPOSE OF VISIT</th>
                  <th className="py-2.5 px-4 sm:px-5">STATUS</th>
                  <th className="py-2.5 px-4 sm:px-5 text-right">ACTIONS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] bg-white">
                {appointmentsList.length === 0 ? (
                  <tr>
                    <td colSpan={6}>
                      <div className="py-12 px-4 text-center">
                        <div className="h-12 w-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto mb-3 shadow-inner">
                          <Calendar className="h-6 w-6" />
                        </div>
                        <h3 className="text-sm font-bold text-slate-800">No Appointments Scheduled Today</h3>
                        <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                          The optometry calendar has open consultation slots available for walk-in patients.
                        </p>
                        <div className="mt-4">
                          <Link
                            href="/shop/appointments"
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold transition-all shadow-xs"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>Book Consultation</span>
                          </Link>
                        </div>
                      </div>
                    </td>
                  </tr>
                ) : (
                  appointmentsList.map((app) => (
                    <tr 
                      key={app.id} 
                      onClick={() => setSelectedAppointment(app)}
                      className="hover:bg-[#F9FAFB] transition-colors group cursor-pointer"
                    >
                      <td className="py-2.5 px-4 sm:px-5">
                        <div className="flex items-center gap-2.5">
                          <div className="h-7 w-7 rounded-full bg-blue-100 text-[#2563EB] font-bold text-[10px] flex items-center justify-center shrink-0">
                            {getInitials(app.customerName)}
                          </div>
                          <span className="text-xs font-bold text-[#111827]">
                            {app.customerName}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-4 sm:px-5 text-xs font-semibold text-[#6B7280]">
                        {app.customerPhone}
                      </td>
                      <td className="py-2.5 px-4 sm:px-5 text-xs font-semibold text-[#111827]">
                        {app.visitTime}
                      </td>
                      <td className="py-2.5 px-4 sm:px-5">
                        <span className="text-xs font-medium text-[#111827]">
                          {app.purposeOfVisit}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 sm:px-5">
                        <span className={cn(
                          "inline-block px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border",
                          app.status === "COMPLETED"
                            ? "bg-[#ECFDF5] text-[#059669] border-emerald-200"
                            : app.status === "CANCELLED"
                            ? "bg-[#FEF2F2] text-[#DC2626] border-red-200"
                            : "bg-[#EFF6FF] text-[#2563EB] border-blue-200"
                        )}>
                          {app.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 sm:px-5 text-right">
                        <button
                          type="button"
                          className="h-7 px-2.5 rounded-lg bg-white border border-[#D1D5DB] hover:bg-[#F9FAFB] text-[#374151] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                        >
                          Check In <ChevronRight className="h-3 w-3 text-[#6B7280]" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>

        {/* Card Table Footer Link */}
        <div className="py-2.5 border-t border-[#E5E7EB] text-center bg-[#F9FAFB]">
          {activeTab === "appointments" ? (
            <Link 
              href="/shop/appointments" 
              className="text-xs font-bold text-[#6B7280] hover:text-[#2563EB] transition-colors"
            >
              Show All Optometry Appointments →
            </Link>
          ) : (
            <Link 
              href="/shop/orders" 
              className="text-xs font-bold text-[#6B7280] hover:text-[#2563EB] transition-colors"
            >
              Show Full Orders Ledger →
            </Link>
          )}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* BOTTOM SECTION: Dedicated Tabbed Panel (Recent Activity, Orders, Stock Alerts) */}
      {/* ========================================================================= */}
      <div className="bg-white border border-[#E5E7EB] rounded-2xl shadow-xs overflow-hidden">
        {/* Navigation Tabs Bar */}
        <div className="px-4 sm:px-5 pt-3 border-b border-[#E5E7EB] flex items-center justify-between flex-wrap gap-2 bg-white">
          <div className="flex items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={() => setBottomTab("activities")}
              className={cn(
                "px-3.5 py-2 rounded-t-xl text-xs font-bold transition-colors cursor-pointer border-b-2 flex items-center gap-2",
                bottomTab === "activities"
                  ? "border-[#2563EB] text-[#2563EB] bg-[#EFF6FF]/40"
                  : "border-transparent text-[#6B7280] hover:text-[#111827] hover:bg-[#F9FAFB]"
              )}
            >
              <Activity className="h-4 w-4" />
              <span>Recent Activity</span>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-extrabold bg-blue-100 text-[#2563EB]">
                {recentActivities.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setBottomTab("orders")}
              className={cn(
                "px-3.5 py-2 rounded-t-xl text-xs font-bold transition-colors cursor-pointer border-b-2 flex items-center gap-2",
                bottomTab === "orders"
                  ? "border-[#2563EB] text-[#2563EB] bg-[#EFF6FF]/40"
                  : "border-transparent text-[#6B7280] hover:text-[#111827] hover:bg-[#F9FAFB]"
              )}
            >
              <ShoppingBag className="h-4 w-4" />
              <span>Recent Orders</span>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-extrabold bg-slate-100 text-[#374151]">
                {recentOrders.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setBottomTab("stock")}
              className={cn(
                "px-3.5 py-2 rounded-t-xl text-xs font-bold transition-colors cursor-pointer border-b-2 flex items-center gap-2",
                bottomTab === "stock"
                  ? "border-[#2563EB] text-[#2563EB] bg-[#EFF6FF]/40"
                  : "border-transparent text-[#6B7280] hover:text-[#111827] hover:bg-[#F9FAFB]"
              )}
            >
              <AlertCircle className="h-4 w-4 text-[#D97706]" />
              <span>Low Stock Alerts</span>
              {stockAlerts.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-extrabold bg-amber-100 text-[#D97706]">
                  {stockAlerts.length}
                </span>
              )}
            </button>
          </div>

          <div className="pb-2">
            {bottomTab === "activities" && (
              <span className="text-[11px] font-semibold text-[#6B7280] flex items-center gap-1">
                <Clock className="h-3 w-3" /> Live Store Log
              </span>
            )}
            {bottomTab === "orders" && (
              <Link href="/shop/orders" className="text-xs font-bold text-[#2563EB] hover:underline flex items-center gap-0.5">
                Full Orders Ledger <ChevronRight className="h-3 w-3" />
              </Link>
            )}
            {bottomTab === "stock" && (
              <Link href="/shop/inventory" className="text-xs font-bold text-[#2563EB] hover:underline flex items-center gap-0.5">
                Full Inventory <ChevronRight className="h-3 w-3" />
              </Link>
            )}
          </div>
        </div>

        {/* Tab 1 Body: Store Recent Activity Feed */}
        {bottomTab === "activities" && (
          <div className="p-4 sm:p-5 space-y-4">
            {/* Activity Type Filters */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
              {[
                { key: "ALL", label: "All Activities" },
                { key: "INVOICE", label: "Invoices" },
                { key: "PURCHASE", label: "Purchases" },
                { key: "RETURN", label: "Returns" },
                { key: "STOCK", label: "Stock Movements" },
                { key: "APPOINTMENT", label: "Appointments" },
                { key: "COMMUNICATION", label: "WhatsApp" },
              ].map((pill) => (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setActivityFilter(pill.key)}
                  className={cn(
                    "px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap transition-all cursor-pointer border",
                    activityFilter === pill.key
                      ? "bg-[#2563EB] text-white border-[#2563EB] shadow-2xs"
                      : "bg-white text-[#374151] border-[#D1D5DB] hover:bg-[#F9FAFB]"
                  )}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            {/* Activities List */}
            {filteredActivities.length === 0 ? (
              <div className="py-12 text-center text-[#6B7280]">
                <Inbox className="h-8 w-8 mx-auto text-slate-300 mb-2" />
                <p className="text-xs font-semibold">No recent activity recorded for this filter.</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredActivities.map((act) => {
                  return (
                    <div
                      key={act.id}
                      className="p-3 sm:p-3.5 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F9FAFB] transition-all flex items-center justify-between gap-3 group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {/* Type Icon Container */}
                        <div className={cn(
                          "h-9 w-9 rounded-xl flex items-center justify-center shrink-0 border",
                          act.type === "INVOICE" && "bg-blue-50 text-[#2563EB] border-blue-100",
                          act.type === "PURCHASE" && "bg-emerald-50 text-[#059669] border-emerald-100",
                          act.type === "RETURN" && "bg-amber-50 text-[#D97706] border-amber-100",
                          act.type === "STOCK" && "bg-purple-50 text-purple-600 border-purple-100",
                          act.type === "APPOINTMENT" && "bg-cyan-50 text-cyan-600 border-cyan-100",
                          act.type === "COMMUNICATION" && "bg-emerald-50 text-[#059669] border-emerald-100"
                        )}>
                          {act.type === "INVOICE" && <Receipt className="h-4 w-4" />}
                          {act.type === "PURCHASE" && <Truck className="h-4 w-4" />}
                          {act.type === "RETURN" && <RotateCcw className="h-4 w-4" />}
                          {act.type === "STOCK" && <Package className="h-4 w-4" />}
                          {act.type === "APPOINTMENT" && <Calendar className="h-4 w-4" />}
                          {act.type === "COMMUNICATION" && <MessageSquare className="h-4 w-4" />}
                        </div>

                        {/* Title and details */}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-bold text-[#111827] truncate">
                              {act.title}
                            </span>
                            <span className="text-[10px] font-semibold text-[#6B7280] hidden sm:inline">
                              • {act.action}
                            </span>
                            <span className={cn(
                              "px-2 py-0.2 rounded-full text-[9px] font-bold uppercase border",
                              act.badgeVariant === "success" && "bg-[#ECFDF5] text-[#059669] border-emerald-200",
                              act.badgeVariant === "warning" && "bg-[#FFFBEB] text-[#D97706] border-amber-200",
                              act.badgeVariant === "danger" && "bg-[#FEF2F2] text-[#DC2626] border-red-200",
                              act.badgeVariant === "info" && "bg-[#EFF6FF] text-[#2563EB] border-blue-200",
                              act.badgeVariant === "neutral" && "bg-slate-100 text-[#374151] border-slate-200"
                            )}>
                              {act.status}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#6B7280] truncate mt-0.5">
                            {act.subtitle}
                          </p>
                        </div>
                      </div>

                      {/* Right info & shortcut action */}
                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-right hidden sm:block">
                          <span className="text-[10px] font-bold text-[#6B7280] block">
                            {getRelativeTimeString(act.timestamp)}
                          </span>
                        </div>
                        {act.actionHref && (
                          <Link
                            href={act.actionHref}
                            className="h-7 px-2.5 rounded-lg bg-white border border-[#D1D5DB] hover:bg-[#F9FAFB] text-[#374151] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                          >
                            <span>View</span>
                            <ArrowUpRight className="h-3 w-3 text-[#6B7280]" />
                          </Link>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Tab 2 Body: Recent Orders */}
        {bottomTab === "orders" && (
          <div className="p-0 overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#F3F6FA] border-b border-[#E5E7EB] text-[10px] font-bold text-[#6B7280] uppercase tracking-wider">
                <tr>
                  <th className="px-5 py-2.5">ORDER #</th>
                  <th className="px-5 py-2.5">CUSTOMER</th>
                  <th className="px-5 py-2.5 text-right">AMOUNT</th>
                  <th className="px-5 py-2.5 text-center">PAYMENT</th>
                  <th className="px-5 py-2.5 text-right">ACTION</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] bg-white">
                {recentOrders.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="text-center py-8 text-xs text-[#6B7280] font-semibold">
                      No recent orders recorded
                    </td>
                  </tr>
                ) : (
                  recentOrders.map((order, idx) => (
                    <tr key={order.id || idx} className="hover:bg-[#F9FAFB] transition-colors">
                      <td className="px-5 py-2.5 font-mono text-xs font-bold text-[#2563EB]">
                        {order.invoiceNumber || order.id}
                      </td>
                      <td className="px-5 py-2.5">
                        <span className="text-xs font-bold text-[#111827] block">
                          {order.customerName}
                        </span>
                        {order.dateStr && (
                          <span className="text-[10px] text-[#6B7280]">{order.dateStr}</span>
                        )}
                      </td>
                      <td className="px-5 py-2.5 text-right">
                        <span className="text-xs font-extrabold text-[#111827]">
                          {formatCurrency(order.amount)}
                        </span>
                      </td>
                      <td className="px-5 py-2.5 text-center">
                        <span 
                          className={cn(
                            "inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold border",
                            order.status === "PAID" 
                              ? "bg-[#ECFDF5] text-[#059669] border-emerald-200" 
                              : order.status === "PARTIALLY_PAID"
                              ? "bg-[#FFFBEB] text-[#D97706] border-amber-200"
                              : "bg-[#FEF2F2] text-[#DC2626] border-red-200"
                          )}
                        >
                          {order.status === "PARTIALLY_PAID" ? "Partially Paid" : order.status}
                        </span>
                      </td>
                      <td className="px-5 py-2.5 text-right">
                        <Link
                          href="/shop/orders"
                          className="h-7 px-2.5 rounded-lg bg-white border border-[#D1D5DB] hover:bg-[#F9FAFB] text-[#374151] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                        >
                          Details <ChevronRight className="h-3 w-3 text-[#6B7280]" />
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 3 Body: Low Stock Alerts */}
        {bottomTab === "stock" && (
          <div className="p-0 overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#F3F6FA] border-b border-[#E5E7EB] text-[10px] font-bold text-[#6B7280] uppercase tracking-wider">
                <tr>
                  <th className="px-5 py-2.5">ITEM NAME</th>
                  <th className="px-5 py-2.5 text-center">UNITS IN STOCK</th>
                  <th className="px-5 py-2.5 text-center">STATUS</th>
                  <th className="px-5 py-2.5 text-right">ACTION</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] bg-white">
                {stockAlerts.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="text-center py-8 text-xs text-[#059669] font-semibold bg-[#ECFDF5]/30">
                      All inventory items are currently healthy!
                    </td>
                  </tr>
                ) : (
                  stockAlerts.map((alert, idx) => (
                    <tr key={alert.id || idx} className="hover:bg-[#F9FAFB] transition-colors">
                      <td className="px-5 py-2.5">
                        <span className="text-xs font-bold text-[#111827] block">
                          {alert.name}
                        </span>
                        {alert.sku && (
                          <span className="text-[10px] font-mono text-[#6B7280]">SKU: {alert.sku}</span>
                        )}
                      </td>
                      <td className="px-5 py-2.5 text-center">
                        <span className="text-xs font-extrabold text-[#111827]">
                          {alert.units}
                        </span>
                      </td>
                      <td className="px-5 py-2.5 text-center">
                        <span 
                          className={cn(
                            "inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold border",
                            alert.status === "IN_STOCK" 
                              ? "bg-[#ECFDF5] text-[#059669] border-emerald-200" 
                              : alert.status === "LOW_STOCK"
                              ? "bg-[#FFFBEB] text-[#D97706] border-amber-200"
                              : "bg-[#FEF2F2] text-[#DC2626] border-red-200"
                          )}
                        >
                          {alert.status === "LOW_STOCK" ? "Low Stock" : alert.status === "OUT_OF_STOCK" ? "Out of Stock" : "In Stock"}
                        </span>
                      </td>
                      <td className="px-5 py-2.5 text-right">
                        <Link
                          href="/shop/purchases/new"
                          className="h-7 px-2.5 rounded-lg bg-white border border-[#D1D5DB] hover:bg-[#F9FAFB] text-[#374151] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                        >
                          Restock <ChevronRight className="h-3 w-3 text-[#6B7280]" />
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Appointment Details & Check-In Modal */}
      <AppointmentDetailsModal
        appointment={selectedAppointment}
        shopName={shopName}
        onClose={() => setSelectedAppointment(null)}
        onStatusUpdated={handleStatusUpdated}
      />
      {/* WhatsApp Missing Phone Prompt */}
      <WhatsAppPhonePromptModal
        isOpen={Boolean(waPromptTarget)}
        customerName={waPromptTarget?.name}
        canSaveToProfile={false}
        onClose={() => setWaPromptTarget(null)}
        onConfirm={(phone10) => {
          const greeting = `Hello ${waPromptTarget?.name || "Customer"}, this is ${shopName} regarding your order ${waPromptTarget?.orderNum || ""}.`;
          setWaPromptTarget(null);
          openWhatsAppChat(phone10, greeting);
        }}
      />
    </div>
  );
}
