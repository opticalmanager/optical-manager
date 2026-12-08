"use client";

import React, { useState, useMemo, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowLeft,
  Glasses,
  Calendar,
  Clock,
  FileText,
  Building2,
  CheckCircle2,
  Plus,
  Trash2,
  Save,
  Loader2,
  AlertTriangle,
  Eye,
  PackageCheck,
  ShieldCheck,
  Truck,
  Send,
  ChevronDown,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveLensFittingAction } from "@/actions/lens-fitting.actions";
import {
  computeLensFittingTotals,
  deriveLensFittingStageMeta,
} from "@/lib/lens-fitting-utils";
import { formatCurrency } from "@/lib/utils";
import { safeFormatDateLocale } from "@/lib/invoice-helpers";

export interface LensFittingRowState {
  invoiceItemId?: string | null;
  brand: string;
  description: string;
  rate: string;
  quantity: number | "";
  isReturned: boolean;
}

export interface LensFittingWorkspaceProps {
  initialData: {
    order: {
      orderId: string | null;
      orderNumber: string;
      invoiceId: string;
      invoiceNumber: string;
      shopId: string;
      customerId: string;
      customerName: string;
      customerPhone: string | null;
      customerRegId: string | null;
      fulfillmentStatus: string;
      estimatedDelivery: string | null;
      createdAt: string;
    };
    prescription: {
      rightSphere?: string | null;
      rightCylinder?: string | null;
      rightAxis?: string | null;
      rightAdd?: string | null;
      leftSphere?: string | null;
      leftCylinder?: string | null;
      leftAxis?: string | null;
      leftAdd?: string | null;
      pdRight?: string | null;
      pdLeft?: string | null;
      pd?: string | null;
    } | null;
    nearPrescription?: {
      rightSphere?: string | null;
      rightCylinder?: string | null;
      rightAxis?: string | null;
      rightAdd?: string | null;
      leftSphere?: string | null;
      leftCylinder?: string | null;
      leftAxis?: string | null;
      leftAdd?: string | null;
    } | null;
    fitting: {
      id: string;
      jobCardNumber: string;
      jobDate: string;
      dueDate: string;
      orderTime: string;
      challanNumber: string;
      challanDate: string;
      dealerName: string;
      vendorId: string | null;
      itemType: string;
      isOrdered: boolean;
      orderedDate: string;
      isReceived: boolean;
      receivedDate: string;
      isQcDone: boolean;
      qcDate: string;
      isReady: boolean;
      readyDate: string;
      readyTime: string;
      isDelivered: boolean;
      deliveredDate: string;
      isCancelled: boolean;
      isReturned: boolean;
      isDamaged: boolean;
      remarks: string;
    } | null;
    suggestedJobCardNumber: string;
    items: Array<{
      id?: string;
      invoiceItemId?: string | null;
      brand: string;
      description: string;
      rate: number;
      quantity: number;
      isReturned: boolean;
    }>;
    vendors: Array<{
      id: string;
      name: string;
      category: string | null;
      phone: string | null;
    }>;
  };
}

function todayIso(): string {
  return new Date().toISOString().split("T")[0];
}

function nowTime24(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function toDateInput(raw?: string | null): string {
  if (!raw) return "";
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  const parsed = new Date(raw);
  return isNaN(parsed.getTime()) ? "" : parsed.toISOString().split("T")[0];
}

function toTimeInput(raw?: string | null): string {
  if (!raw) return "";
  if (/^\d{2}:\d{2}/.test(raw)) return raw.slice(0, 5);
  const parsed = new Date(raw);
  if (isNaN(parsed.getTime())) return "";
  return `${String(parsed.getHours()).padStart(2, "0")}:${String(parsed.getMinutes()).padStart(2, "0")}`;
}

const STAGE_BADGE_COLORS: Record<string, string> = {
  emerald: "bg-emerald-50 text-emerald-700 border-emerald-300",
  blue: "bg-blue-50 text-[#2563eb] border-blue-300",
  indigo: "bg-indigo-50 text-indigo-700 border-indigo-300",
  amber: "bg-amber-50 text-amber-700 border-amber-300",
  rose: "bg-rose-50 text-rose-700 border-rose-300",
  slate: "bg-slate-100 text-slate-700 border-slate-300",
};

const INPUT_CLASS =
  "h-8 text-xs font-semibold border-slate-300 bg-white focus-visible:border-[#2563eb] focus-visible:ring-1 focus-visible:ring-[#2563eb]/20";

export function LensFittingForm({ initialData }: LensFittingWorkspaceProps) {
  const router = useRouter();
  const dealerInputRef = useRef<HTMLInputElement>(null);
  const { order, prescription, nearPrescription, fitting, suggestedJobCardNumber, vendors } =
    initialData;

  const [isSaving, setIsSaving] = useState(false);

  // Header & Schedule
  const [jobCardNumber, setJobCardNumber] = useState(
    fitting?.jobCardNumber || suggestedJobCardNumber
  );
  const [jobDate, setJobDate] = useState(
    fitting?.jobDate || toDateInput(order.createdAt) || todayIso()
  );
  const [dueDate, setDueDate] = useState(
    fitting?.dueDate || toDateInput(order.estimatedDelivery) || ""
  );
  const [orderTime, setOrderTime] = useState(
    fitting?.orderTime || toTimeInput(order.createdAt) || nowTime24()
  );
  const [challanNumber, setChallanNumber] = useState(fitting?.challanNumber || "");
  const [challanDate, setChallanDate] = useState(fitting?.challanDate || "");
  const [dealerName, setDealerName] = useState(
    fitting?.dealerName || initialData.items[0]?.brand || ""
  );
  const [vendorId, setVendorId] = useState<string | null>(fitting?.vendorId || null);
  const [showVendorDropdown, setShowVendorDropdown] = useState(false);
  const [itemType, setItemType] = useState(fitting?.itemType || "SP");

  // 5-Step Lab Fitting Workflow Checkpoints
  const [isOrdered, setIsOrdered] = useState(fitting?.isOrdered ?? false);
  const [orderedDate, setOrderedDate] = useState(fitting?.orderedDate || "");
  const [isReceived, setIsReceived] = useState(fitting?.isReceived ?? false);
  const [receivedDate, setReceivedDate] = useState(fitting?.receivedDate || "");
  const [isQcDone, setIsQcDone] = useState(fitting?.isQcDone ?? false);
  const [qcDate, setQcDate] = useState(fitting?.qcDate || "");
  const [isReady, setIsReady] = useState(fitting?.isReady ?? false);
  const [readyDate, setReadyDate] = useState(fitting?.readyDate || "");
  const [readyTime, setReadyTime] = useState(fitting?.readyTime || "");
  const [isDelivered, setIsDelivered] = useState(fitting?.isDelivered ?? false);
  const [deliveredDate, setDeliveredDate] = useState(fitting?.deliveredDate || "");

  // Exception Flags & Remarks
  const [isCancelled, setIsCancelled] = useState(fitting?.isCancelled ?? false);
  const [isReturned, setIsReturned] = useState(fitting?.isReturned ?? false);
  const [isDamaged, setIsDamaged] = useState(fitting?.isDamaged ?? false);
  const [remarks, setRemarks] = useState(fitting?.remarks || "");
  const [syncOrderStatus, setSyncOrderStatus] = useState(true);

  // Fitting Items Ledger — strictly populated from actual lens items on this order (empty if none)
  const [items, setItems] = useState<LensFittingRowState[]>(() =>
    initialData.items.map((it) => ({
      invoiceItemId: it.invoiceItemId || null,
      brand: it.brand || "",
      description: it.description || "",
      rate: String(it.rate ?? 0),
      quantity: it.quantity ?? 1,
      isReturned: Boolean(it.isReturned),
    }))
  );

  const stageMeta = deriveLensFittingStageMeta({
    isOrdered,
    isReceived,
    isQcDone,
    isReady,
    isDelivered,
    isCancelled,
    isReturned,
    isDamaged,
  });

  const filteredVendors = useMemo(() => {
    const q = dealerName.trim().toLowerCase();
    if (!q) return vendors.slice(0, 12);
    return vendors.filter((v) => v.name.toLowerCase().includes(q)).slice(0, 12);
  }, [dealerName, vendors]);

  const totals = useMemo(
    () =>
      computeLensFittingTotals(
        items.map((it) => ({
          rate: Math.max(0, parseFloat(it.rate) || 0),
          quantity: typeof it.quantity === "number" ? it.quantity : 0,
          isReturned: it.isReturned,
        }))
      ),
    [items]
  );

  const handleToggleStage = (
    setter: React.Dispatch<React.SetStateAction<boolean>>,
    dateValue: string,
    dateSetter: React.Dispatch<React.SetStateAction<string>>,
    checked: boolean,
    extra?: () => void
  ) => {
    setter(checked);
    if (checked && !dateValue) {
      dateSetter(todayIso());
    }
    if (checked && extra) {
      extra();
    }
  };

  const handleAddRow = () => {
    setItems((prev) => [
      ...prev,
      {
        invoiceItemId: null,
        brand: dealerName || "",
        description: "",
        rate: "0",
        quantity: 1,
        isReturned: false,
      },
    ]);
  };

  const handleRemoveRow = (index: number) => {
    setItems((prev) => prev.filter((_, i) => i !== index));
  };

  const handleUpdateRow = (index: number, patch: Partial<LensFittingRowState>) => {
    setItems((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row))
    );
  };

  const handleSave = async (redirectBack = false) => {
    if (!jobCardNumber.trim()) {
      toast.error("Job Card No. is required.");
      return;
    }

    const validItems = items
      .filter((it) => it.description.trim().length > 0)
      .map((it) => ({
        invoiceItemId: it.invoiceItemId || null,
        brand: it.brand.trim() || null,
        description: it.description.trim(),
        rate: Math.max(0, parseFloat(it.rate) || 0),
        quantity: Math.max(1, Math.round(typeof it.quantity === "number" ? it.quantity : 1)),
        isReturned: Boolean(it.isReturned),
      }));

    if (items.length > 0 && validItems.length === 0) {
      toast.error("Please enter a lens description or remove empty rows.");
      return;
    }

    setIsSaving(true);
    try {
      const res = await saveLensFittingAction({
        orderOrInvoiceId: order.invoiceId,
        jobCardNumber: jobCardNumber.trim(),
        jobDate: jobDate || todayIso(),
        dueDate: dueDate || null,
        orderTime: orderTime || null,
        challanNumber: challanNumber.trim() || null,
        challanDate: challanDate || null,
        dealerName: dealerName.trim() || null,
        vendorId,
        itemType,
        isOrdered,
        orderedDate: orderedDate || null,
        isReceived,
        receivedDate: receivedDate || null,
        isQcDone,
        qcDate: qcDate || null,
        isReady,
        readyDate: readyDate || null,
        readyTime: readyTime || null,
        isDelivered,
        deliveredDate: deliveredDate || null,
        isCancelled,
        isReturned,
        isDamaged,
        remarks: remarks.trim() || null,
        syncOrderStatus,
        items: validItems,
      });

      if (res.success) {
        if (res.jobCardNumber) {
          setJobCardNumber(res.jobCardNumber);
        }
        toast.success(res.message);
        if (redirectBack) {
          router.push("/shop/orders");
          router.refresh();
        } else {
          router.refresh();
        }
      } else {
        toast.error(res.message);
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to save lens fitting details.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="max-w-[1380px] mx-auto space-y-3 pb-6">
      {/* Compact Unified Header + Patient / Order / Rx Strip */}
      <div className="bg-white border border-slate-300 rounded-xl shadow-xs overflow-hidden">
        {/* Top Action Bar */}
        <div className="px-4 py-2.5 bg-slate-50/90 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/shop/orders"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-[11px] font-bold text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Orders
            </Link>
            <div className="h-4 w-px bg-slate-300 hidden sm:block" />
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 flex items-center gap-1.5">
              <Glasses className="h-4 w-4 text-[#2563eb]" />
              Lens Fitting Job Card
            </h1>
            <span className="px-2 py-0.5 rounded-md bg-blue-50 text-[#0a52c3] border border-blue-200 text-[11px] font-bold font-mono">
              {order.orderNumber}
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                STAGE_BADGE_COLORS[stageMeta.tone]
              }`}
            >
              {stageMeta.label}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={isSaving}
              onClick={() => handleSave(false)}
              className="h-8 px-3.5 rounded-lg border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              {isSaving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
              ) : (
                <Save className="h-3.5 w-3.5 mr-1.5 text-[#2563eb]" />
              )}
              Save Job Card
            </Button>
            <Button
              type="button"
              disabled={isSaving}
              onClick={() => handleSave(true)}
              className="h-8 px-3.5 rounded-lg bg-[#0a52c3] hover:bg-[#0845a8] text-white text-xs font-bold shadow-xs cursor-pointer"
            >
              {isSaving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
              )}
              Save &amp; Back to Orders
            </Button>
          </div>
        </div>

        {/* Tight 6-Column Patient & Job Card Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 text-xs">
          <div className="px-3.5 py-2">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
              J.C. No.
            </label>
            <Input
              value={jobCardNumber}
              onChange={(e) => setJobCardNumber(e.target.value)}
              className="h-7 mt-0.5 text-xs font-extrabold text-[#0a52c3] font-mono bg-blue-50/50 border-blue-300 focus-visible:border-[#2563eb]"
              required
            />
          </div>
          <div className="px-3.5 py-2 flex flex-col justify-center">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Patient Name
            </span>
            <p className="font-bold text-slate-900 mt-0.5 truncate">{order.customerName}</p>
          </div>
          <div className="px-3.5 py-2 flex flex-col justify-center">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Phone
            </span>
            <p className="font-semibold text-slate-800 mt-0.5">{order.customerPhone || "—"}</p>
          </div>
          <div className="px-3.5 py-2 flex flex-col justify-center">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Order Date
            </span>
            <p className="font-semibold text-slate-800 mt-0.5">
              {safeFormatDateLocale(order.createdAt)}
            </p>
          </div>
          <div className="px-3.5 py-2">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
              Item Type
            </label>
            <select
              value={itemType}
              onChange={(e) => setItemType(e.target.value)}
              className="h-7 mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 text-xs font-bold text-slate-800 outline-none focus:border-[#2563eb]"
            >
              <option value="SP">SP (Spectacles)</option>
              <option value="RX">RX (Custom Lens)</option>
              <option value="CL">CL (Contact Lens)</option>
            </select>
          </div>
          <div className="px-3.5 py-2 flex flex-col justify-center">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Order Status
            </span>
            <p className="font-bold text-slate-900 mt-0.5">{order.fulfillmentStatus}</p>
          </div>
        </div>

        {/* Inline Clinical Rx Reference Bar (if prescription exists) */}
        {(prescription || nearPrescription) && (
          <div className="bg-blue-50/40 border-t border-slate-200 px-3.5 py-1.5 flex flex-wrap items-center gap-x-6 gap-y-1 text-[11px]">
            {prescription && (
              <>
                <span className="font-bold text-slate-600 uppercase tracking-wider inline-flex items-center gap-1">
                  <Eye className="h-3.5 w-3.5 text-[#2563eb]" />
                  Rx:
                </span>
                <span className="font-semibold text-slate-800">
                  <strong className="text-[#0a52c3]">OD (R):</strong>{" "}
                  {prescription.rightSphere || "0.00"} / {prescription.rightCylinder || "0.00"} ×{" "}
                  {prescription.rightAxis || "-"}{" "}
                  {prescription.rightAdd ? `ADD ${prescription.rightAdd}` : ""}
                </span>
                <span className="font-semibold text-slate-800">
                  <strong className="text-[#0a52c3]">OS (L):</strong>{" "}
                  {prescription.leftSphere || "0.00"} / {prescription.leftCylinder || "0.00"} ×{" "}
                  {prescription.leftAxis || "-"}{" "}
                  {prescription.leftAdd ? `ADD ${prescription.leftAdd}` : ""}
                </span>
                {(prescription.pdRight || prescription.pdLeft || prescription.pd) && (
                  <span className="font-semibold text-slate-700">
                    <strong>PD:</strong>{" "}
                    {prescription.pdRight || prescription.pdLeft
                      ? `R ${prescription.pdRight || "-"} / L ${prescription.pdLeft || "-"}`
                      : prescription.pd}
                  </span>
                )}
              </>
            )}
            {nearPrescription && (
              <span className="font-semibold text-slate-800 border-l border-slate-300 pl-4">
                <strong className="text-indigo-700">Near OD/OS:</strong>{" "}
                {nearPrescription.rightSphere || "0.00"}/{nearPrescription.rightCylinder || "0.00"} •{" "}
                {nearPrescription.leftSphere || "0.00"}/{nearPrescription.leftCylinder || "0.00"}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Main 12-Column Compact Grid: Left (Dealer & Challan) + Right (5-Stage Pipeline) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Left: Lab Dealer & Challan Details */}
        <div className="lg:col-span-5 bg-white border border-slate-300 rounded-xl shadow-xs flex flex-col">
          <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 rounded-t-xl flex items-center gap-2">
            <Building2 className="h-3.5 w-3.5 text-[#2563eb]" />
            <h2 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-800">
              Lab Dealer &amp; Challan Details
            </h2>
          </div>

          <div className="p-3 space-y-2.5 flex-1">
            {/* Primary Row: Challan No. & Dealer / Optical Lab (Select or Enter) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-2.5 rounded-lg bg-blue-50/40 border border-blue-200/90">
              <div className="space-y-1">
                <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1">
                  <FileText className="h-3 w-3 text-[#2563eb]" /> Challan No.
                </label>
                <Input
                  type="text"
                  value={challanNumber}
                  onChange={(e) => setChallanNumber(e.target.value)}
                  placeholder="Enter challan no."
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>

              <div className="space-y-1 relative">
                <label className="text-[10px] font-extrabold uppercase tracking-wider text-slate-700 flex items-center justify-between">
                  <span className="flex items-center gap-1">
                    <Building2 className="h-3 w-3 text-[#2563eb]" /> Dealer / Optical Lab
                  </span>
                  {vendorId && (
                    <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 rounded">
                      Linked
                    </span>
                  )}
                </label>
                <div className="relative">
                  <Input
                    ref={dealerInputRef}
                    type="text"
                    value={dealerName}
                    onFocus={() => setShowVendorDropdown(true)}
                    onBlur={() => setTimeout(() => setShowVendorDropdown(false), 180)}
                    onChange={(e) => {
                      setDealerName(e.target.value);
                      setVendorId(null);
                      setShowVendorDropdown(true);
                    }}
                    placeholder="Select or type dealer"
                    className={`${INPUT_CLASS} pr-12 font-bold uppercase`}
                  />
                  <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
                    {dealerName && (
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setDealerName("");
                          setVendorId(null);
                          dealerInputRef.current?.focus();
                        }}
                        className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                        title="Clear dealer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setShowVendorDropdown((prev) => !prev);
                        dealerInputRef.current?.focus();
                      }}
                      className="p-1 text-slate-500 hover:text-[#0a52c3] rounded cursor-pointer"
                      title="Select saved dealer"
                    >
                      <ChevronDown className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {showVendorDropdown && (
                  <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-300 rounded-lg shadow-lg z-30 max-h-44 overflow-y-auto py-1">
                    {filteredVendors.length > 0 ? (
                      filteredVendors.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setDealerName(v.name);
                            setVendorId(v.id);
                            setShowVendorDropdown(false);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs font-semibold text-slate-800 hover:bg-blue-50 hover:text-[#0a52c3] flex items-center justify-between cursor-pointer"
                        >
                          <span className="truncate">{v.name}</span>
                          {v.category && (
                            <span className="text-[9px] font-bold text-slate-400 uppercase ml-2 shrink-0">
                              {v.category}
                            </span>
                          )}
                        </button>
                      ))
                    ) : (
                      <div className="px-3 py-2 text-[11px] text-slate-500">
                        {dealerName.trim()
                          ? `Use custom dealer "${dealerName.trim()}"`
                          : "No saved dealers yet — type dealer name directly."}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Dates Row: Job Date, Due Date, Challan Date */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="space-y-0.5">
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1">
                  <Calendar className="h-3 w-3 text-slate-400" /> Job Date
                </label>
                <Input
                  type="date"
                  value={jobDate}
                  onChange={(e) => setJobDate(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>

              <div className="space-y-0.5">
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1">
                  <Calendar className="h-3 w-3 text-slate-400" /> Due Date
                </label>
                <Input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>

              <div className="space-y-0.5">
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                  Challan Date
                </label>
                <Input
                  type="date"
                  value={challanDate}
                  onChange={(e) => setChallanDate(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            {/* Order Time + Remarks Row */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <div className="sm:col-span-4 space-y-0.5">
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1">
                  <Clock className="h-3 w-3 text-slate-400" /> Order Time
                </label>
                <Input
                  type="time"
                  value={orderTime}
                  onChange={(e) => setOrderTime(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>

              <div className="sm:col-span-8 space-y-0.5">
                <label className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                  Remarks / Lab Notes
                </label>
                <Input
                  type="text"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Optional fitting or lab instructions"
                  className={INPUT_CLASS}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Right: 5-Stage Pipeline Checkpoints & Exception Flags (Compact Single-Row Cards) */}
        <div className="lg:col-span-7 bg-white border border-slate-300 rounded-xl shadow-xs flex flex-col">
          <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 rounded-t-xl flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <PackageCheck className="h-3.5 w-3.5 text-emerald-600" />
              <h2 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-800">
                Fitting Stage Checkpoints &amp; Flags
              </h2>
            </div>

            <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={syncOrderStatus}
                onChange={(e) => setSyncOrderStatus(e.target.checked)}
                className="rounded border-slate-400 text-[#0a52c3]"
              />
              Sync Ready / Delivered to Order
            </label>
          </div>

          <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {/* Stage 1: ORDER */}
              <div
                className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 transition-colors ${
                  isOrdered
                    ? "border-blue-400 bg-blue-50/40"
                    : "border-slate-300 bg-slate-50/50"
                }`}
              >
                <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={isOrdered}
                    onChange={(e) =>
                      handleToggleStage(setIsOrdered, orderedDate, setOrderedDate, e.target.checked)
                    }
                    className="h-3.5 w-3.5 rounded border-slate-400 text-[#0a52c3]"
                  />
                  <Send className="h-3 w-3 text-amber-600" />
                  <span>1. Ordered</span>
                </label>
                <Input
                  type="date"
                  value={orderedDate}
                  disabled={!isOrdered}
                  onChange={(e) => setOrderedDate(e.target.value)}
                  className="h-7 w-[132px] text-[11px] font-semibold border-slate-300 bg-white px-2"
                />
              </div>

              {/* Stage 2: RECEIVED */}
              <div
                className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 transition-colors ${
                  isReceived
                    ? "border-blue-400 bg-blue-50/40"
                    : "border-slate-300 bg-slate-50/50"
                }`}
              >
                <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={isReceived}
                    onChange={(e) =>
                      handleToggleStage(
                        setIsReceived,
                        receivedDate,
                        setReceivedDate,
                        e.target.checked
                      )
                    }
                    className="h-3.5 w-3.5 rounded border-slate-400 text-[#0a52c3]"
                  />
                  <PackageCheck className="h-3 w-3 text-[#2563eb]" />
                  <span>2. Received</span>
                </label>
                <Input
                  type="date"
                  value={receivedDate}
                  disabled={!isReceived}
                  onChange={(e) => setReceivedDate(e.target.value)}
                  className="h-7 w-[132px] text-[11px] font-semibold border-slate-300 bg-white px-2"
                />
              </div>

              {/* Stage 3: QC */}
              <div
                className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 transition-colors ${
                  isQcDone
                    ? "border-indigo-400 bg-indigo-50/40"
                    : "border-slate-300 bg-slate-50/50"
                }`}
              >
                <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={isQcDone}
                    onChange={(e) =>
                      handleToggleStage(setIsQcDone, qcDate, setQcDate, e.target.checked)
                    }
                    className="h-3.5 w-3.5 rounded border-slate-400 text-indigo-600"
                  />
                  <ShieldCheck className="h-3 w-3 text-indigo-600" />
                  <span>3. QC Checked</span>
                </label>
                <Input
                  type="date"
                  value={qcDate}
                  disabled={!isQcDone}
                  onChange={(e) => setQcDate(e.target.value)}
                  className="h-7 w-[132px] text-[11px] font-semibold border-slate-300 bg-white px-2"
                />
              </div>

              {/* Stage 5: DELIVERED (paired beside QC to save vertical space) */}
              <div
                className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 transition-colors ${
                  isDelivered
                    ? "border-emerald-400 bg-emerald-50/40"
                    : "border-slate-300 bg-slate-50/50"
                }`}
              >
                <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={isDelivered}
                    onChange={(e) =>
                      handleToggleStage(
                        setIsDelivered,
                        deliveredDate,
                        setDeliveredDate,
                        e.target.checked
                      )
                    }
                    className="h-3.5 w-3.5 rounded border-slate-400 text-emerald-600"
                  />
                  <Truck className="h-3 w-3 text-emerald-600" />
                  <span>5. Delivered</span>
                </label>
                <Input
                  type="date"
                  value={deliveredDate}
                  disabled={!isDelivered}
                  onChange={(e) => setDeliveredDate(e.target.value)}
                  className="h-7 w-[132px] text-[11px] font-semibold border-slate-300 bg-white px-2"
                />
              </div>

              {/* Stage 4: READY (full width so Date + Ready Time sit cleanly inline) */}
              <div
                className={`sm:col-span-2 px-2.5 py-1.5 rounded-lg border flex flex-wrap items-center justify-between gap-2 transition-colors ${
                  isReady
                    ? "border-emerald-400 bg-emerald-50/40"
                    : "border-slate-300 bg-slate-50/50"
                }`}
              >
                <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isReady}
                    onChange={(e) =>
                      handleToggleStage(setIsReady, readyDate, setReadyDate, e.target.checked, () => {
                        if (!readyTime) setReadyTime(nowTime24());
                      })
                    }
                    className="h-3.5 w-3.5 rounded border-slate-400 text-emerald-600"
                  />
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  <span>4. Fitting Ready (Date &amp; Time)</span>
                </label>
                <div className="flex items-center gap-2">
                  <Input
                    type="date"
                    value={readyDate}
                    disabled={!isReady}
                    onChange={(e) => setReadyDate(e.target.value)}
                    className="h-7 w-[132px] text-[11px] font-semibold border-slate-300 bg-white px-2"
                  />
                  <Input
                    type="time"
                    value={readyTime}
                    disabled={!isReady}
                    onChange={(e) => setReadyTime(e.target.value)}
                    className="h-7 w-[104px] text-[11px] font-semibold border-slate-300 bg-white px-2"
                  />
                </div>
              </div>
            </div>

            {/* Exception Flags Strip */}
            <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center gap-2.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 inline-flex items-center gap-1 mr-1">
                <AlertTriangle className="h-3 w-3 text-rose-500" /> Exception Flags:
              </span>
              <label
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-bold cursor-pointer transition-colors ${
                  isCancelled
                    ? "bg-rose-50 border-rose-300 text-rose-700"
                    : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
                }`}
              >
                <input
                  type="checkbox"
                  checked={isCancelled}
                  onChange={(e) => setIsCancelled(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-400 text-rose-600"
                />
                Cancel
              </label>
              <label
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-bold cursor-pointer transition-colors ${
                  isReturned
                    ? "bg-amber-50 border-amber-300 text-amber-700"
                    : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
                }`}
              >
                <input
                  type="checkbox"
                  checked={isReturned}
                  onChange={(e) => setIsReturned(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-400 text-amber-600"
                />
                Return
              </label>
              <label
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-bold cursor-pointer transition-colors ${
                  isDamaged
                    ? "bg-rose-50 border-rose-300 text-rose-700"
                    : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
                }`}
              >
                <input
                  type="checkbox"
                  checked={isDamaged}
                  onChange={(e) => setIsDamaged(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-400 text-rose-600"
                />
                Damage (DMG)
              </label>
            </div>
          </div>
        </div>
      </div>

      {/* Lens Fitting Items Ledger */}
      <div className="bg-white border border-slate-300 rounded-xl shadow-xs overflow-hidden">
        <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-800">
              Lens Fitting Items Ledger
            </h2>
            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-blue-50 text-[#0a52c3] border border-blue-200">
              Total Qty: {totals.totalQuantity}
            </span>
            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
              Total Cost: {formatCurrency(totals.totalAmount)}
            </span>
          </div>

          <button
            type="button"
            onClick={handleAddRow}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white text-[#0a52c3] hover:bg-blue-50 text-xs font-bold border border-blue-300 transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Lens Row
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse min-w-[740px]">
            <thead>
              <tr className="bg-slate-100/80 border-b border-slate-300 text-[10px] font-extrabold uppercase tracking-wider text-slate-600">
                <th className="py-2 px-2.5 text-center w-12 border-r border-slate-200">SNo.</th>
                <th className="py-2 px-2.5 text-left w-44 border-r border-slate-200">Brand</th>
                <th className="py-2 px-2.5 text-left border-r border-slate-200">
                  Item&apos;s Description
                </th>
                <th className="py-2 px-2.5 text-right w-28 border-r border-slate-200">Rate (₹)</th>
                <th className="py-2 px-2.5 text-center w-20 border-r border-slate-200">Qty</th>
                <th className="py-2 px-2.5 text-right w-28 border-r border-slate-200">Total (₹)</th>
                <th className="py-2 px-2.5 text-center w-24 border-r border-slate-200">Return</th>
                <th className="py-2 px-2 text-center w-10"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-6 px-4 text-center text-xs text-slate-500">
                    No lens items found on this order. Click{" "}
                    <button
                      type="button"
                      onClick={handleAddRow}
                      className="font-bold text-[#0a52c3] hover:underline cursor-pointer"
                    >
                      + Add Lens Row
                    </button>{" "}
                    to add one manually.
                  </td>
                </tr>
              ) : (
                items.map((row, idx) => {
                  const rateNum = Math.max(0, parseFloat(row.rate) || 0);
                  const qtyNum = typeof row.quantity === "number" ? row.quantity : 0;
                  const rowTotal = row.isReturned ? 0 : Number((rateNum * qtyNum).toFixed(2));
                  return (
                    <tr key={idx} className="hover:bg-slate-50/70">
                      <td className="py-1.5 px-2.5 text-center font-bold text-slate-500 border-r border-slate-200">
                        {idx + 1}
                      </td>
                      <td className="py-1.5 px-2.5 border-r border-slate-200">
                        <Input
                          value={row.brand}
                          onChange={(e) => handleUpdateRow(idx, { brand: e.target.value })}
                          placeholder="Brand"
                          className="h-7 text-xs font-bold uppercase border-slate-300 bg-white"
                        />
                      </td>
                      <td className="py-1.5 px-2.5 border-r border-slate-200">
                        <Input
                          value={row.description}
                          onChange={(e) => handleUpdateRow(idx, { description: e.target.value })}
                          placeholder="Lens description"
                          className="h-7 text-xs font-semibold border-slate-300 bg-white"
                          required
                        />
                      </td>
                      <td className="py-1.5 px-2.5 border-r border-slate-200">
                        <Input
                          type="text"
                          inputMode="decimal"
                          value={row.rate}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === "" || /^\d*(\.\d{0,2})?$/.test(val)) {
                              handleUpdateRow(idx, { rate: val });
                            }
                          }}
                          onBlur={() => {
                            const num = Math.max(0, parseFloat(row.rate) || 0);
                            handleUpdateRow(idx, { rate: String(num) });
                          }}
                          className="h-7 text-xs font-bold text-right border-slate-300 bg-white"
                        />
                      </td>
                      <td className="py-1.5 px-2.5 border-r border-slate-200">
                        <Input
                          type="number"
                          inputMode="numeric"
                          min={1}
                          step={1}
                          value={row.quantity}
                          onChange={(e) =>
                            handleUpdateRow(idx, {
                              quantity:
                                e.target.value === ""
                                  ? ""
                                  : Math.max(1, parseInt(e.target.value, 10) || 1),
                            })
                          }
                          className="h-7 text-xs font-bold text-center border-slate-300 bg-white"
                        />
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-extrabold text-slate-900 border-r border-slate-200">
                        {formatCurrency(rowTotal)}
                      </td>
                      <td className="py-1.5 px-2.5 text-center border-r border-slate-200">
                        <select
                          value={row.isReturned ? "YES" : "NO"}
                          onChange={(e) =>
                            handleUpdateRow(idx, { isReturned: e.target.value === "YES" })
                          }
                          className="h-7 rounded-md border border-slate-300 bg-white px-2 text-xs font-bold text-slate-800 outline-none focus:border-[#2563eb]"
                        >
                          <option value="NO">No</option>
                          <option value="YES">Yes</option>
                        </select>
                      </td>
                      <td className="py-1.5 px-1.5 text-center">
                        <button
                          type="button"
                          onClick={() => handleRemoveRow(idx)}
                          className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
                          title="Remove Row"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
