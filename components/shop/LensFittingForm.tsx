"use client";

import React, { useState, useMemo } from "react";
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
  emerald: "bg-emerald-50 text-emerald-700 border-emerald-200",
  blue: "bg-blue-50 text-[#2563eb] border-blue-200",
  indigo: "bg-indigo-50 text-indigo-700 border-indigo-200",
  amber: "bg-amber-50 text-amber-700 border-amber-200",
  rose: "bg-rose-50 text-rose-700 border-rose-200",
  slate: "bg-slate-100 text-slate-600 border-slate-200",
};

export function LensFittingForm({ initialData }: LensFittingWorkspaceProps) {
  const router = useRouter();
  const { order, prescription, nearPrescription, fitting, suggestedJobCardNumber, vendors } = initialData;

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

  // Fitting Items Ledger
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
    if (!q) return vendors.slice(0, 8);
    return vendors
      .filter((v) => v.name.toLowerCase().includes(q))
      .slice(0, 8);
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
    if (items.length <= 1) {
      toast.error("At least one lens item row is required.");
      return;
    }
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

    if (validItems.length === 0) {
      toast.error("Please enter at least one lens item description.");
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
    <div className="max-w-[1320px] mx-auto space-y-4 pb-14">
      {/* Top Action Header */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:px-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs">
            <Link
              href="/shop/orders"
              className="inline-flex items-center gap-1 font-bold text-slate-500 hover:text-slate-900 transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Orders
            </Link>
            <span className="text-slate-300">/</span>
            <span className="font-bold text-[#0a52c3]">{order.orderNumber}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
              <Glasses className="h-5 w-5 text-[#2563eb]" />
              Lens Fitting Job Card
            </h1>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                STAGE_BADGE_COLORS[stageMeta.tone]
              }`}
            >
              {stageMeta.label}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={isSaving}
            onClick={() => handleSave(false)}
            className="h-9 px-4 rounded-xl border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Save className="h-3.5 w-3.5 mr-1.5 text-[#2563eb]" />}
            Save Job Card
          </Button>
          <Button
            type="button"
            disabled={isSaving}
            onClick={() => handleSave(true)}
            className="h-9 px-4 rounded-xl bg-[#0a52c3] hover:bg-[#0845a8] text-white text-xs font-bold shadow-sm cursor-pointer"
          >
            {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />}
            Save &amp; Back to Orders
          </Button>
        </div>
      </div>

      {/* Patient, Order & Clinical Rx Summary Strip */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-xs space-y-3">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              J.C. No.
            </span>
            <Input
              value={jobCardNumber}
              onChange={(e) => setJobCardNumber(e.target.value)}
              className="h-8 mt-1 text-xs font-extrabold text-[#0a52c3] font-mono bg-blue-50/40 border-blue-200"
              required
            />
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              Patient Name
            </span>
            <p className="font-bold text-slate-900 mt-1.5 truncate">{order.customerName}</p>
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              Phone
            </span>
            <p className="font-semibold text-slate-700 mt-1.5">{order.customerPhone || "—"}</p>
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              Order Date
            </span>
            <p className="font-semibold text-slate-700 mt-1.5">
              {safeFormatDateLocale(order.createdAt)}
            </p>
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              Item Type
            </span>
            <select
              value={itemType}
              onChange={(e) => setItemType(e.target.value)}
              className="h-8 mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-bold text-slate-800 outline-none focus:border-[#2563eb]"
            >
              <option value="SP">SP (Spectacles)</option>
              <option value="RX">RX (Custom Lens)</option>
              <option value="CL">CL (Contact Lens)</option>
            </select>
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              Order Status
            </span>
            <p className="font-bold text-slate-800 mt-1.5">{order.fulfillmentStatus}</p>
          </div>
        </div>

        {(prescription || nearPrescription) && (
          <div className="bg-slate-50/90 border border-slate-200/80 rounded-xl px-3.5 py-2 space-y-1 text-[11px]">
            {prescription && (
              <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
                <span className="font-bold text-slate-500 uppercase tracking-wider inline-flex items-center gap-1.5">
                  <Eye className="h-3.5 w-3.5 text-[#2563eb]" />
                  Rx Reference:
                </span>
                <span className="font-semibold text-slate-800">
                  <strong className="text-[#0a52c3]">OD (R):</strong>{" "}
                  {prescription.rightSphere || "0.00"} / {prescription.rightCylinder || "0.00"} ×{" "}
                  {prescription.rightAxis || "-"} {prescription.rightAdd ? `ADD ${prescription.rightAdd}` : ""}
                </span>
                <span className="font-semibold text-slate-800">
                  <strong className="text-[#0a52c3]">OS (L):</strong>{" "}
                  {prescription.leftSphere || "0.00"} / {prescription.leftCylinder || "0.00"} ×{" "}
                  {prescription.leftAxis || "-"} {prescription.leftAdd ? `ADD ${prescription.leftAdd}` : ""}
                </span>
                {(prescription.pdRight || prescription.pdLeft || prescription.pd) && (
                  <span className="font-semibold text-slate-700">
                    <strong>PD:</strong>{" "}
                    {prescription.pdRight || prescription.pdLeft
                      ? `R ${prescription.pdRight || "-"} / L ${prescription.pdLeft || "-"}`
                      : prescription.pd}
                  </span>
                )}
              </div>
            )}
            {nearPrescription && (
              <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
                <span className="font-bold text-slate-500 uppercase tracking-wider inline-flex items-center gap-1.5">
                  <Eye className="h-3.5 w-3.5 text-indigo-600" />
                  Near Rx:
                </span>
                <span className="font-semibold text-slate-800">
                  <strong className="text-indigo-700">OD (R):</strong>{" "}
                  {nearPrescription.rightSphere || "0.00"} / {nearPrescription.rightCylinder || "0.00"} ×{" "}
                  {nearPrescription.rightAxis || "-"} {nearPrescription.rightAdd ? `ADD ${nearPrescription.rightAdd}` : ""}
                </span>
                <span className="font-semibold text-slate-800">
                  <strong className="text-indigo-700">OS (L):</strong>{" "}
                  {nearPrescription.leftSphere || "0.00"} / {nearPrescription.leftCylinder || "0.00"} ×{" "}
                  {nearPrescription.leftAxis || "-"} {nearPrescription.leftAdd ? `ADD ${nearPrescription.leftAdd}` : ""}
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Lab / Dealer & Challan Schedule + Milestone Workflow Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Lab Challan & Dealer Metadata */}
        <div className="lg:col-span-5 bg-white border border-slate-200/90 rounded-2xl p-4 shadow-xs space-y-3.5">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-2.5">
            <Building2 className="h-4 w-4 text-[#2563eb]" />
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
              Lab Dealer &amp; Challan Details
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                <Calendar className="h-3 w-3" /> Job Date
              </label>
              <Input
                type="date"
                value={jobDate}
                onChange={(e) => setJobDate(e.target.value)}
                className="h-9 text-xs font-semibold"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                <Calendar className="h-3 w-3" /> Due Date
              </label>
              <Input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="h-9 text-xs font-semibold"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                <Clock className="h-3 w-3" /> Order Time
              </label>
              <Input
                type="time"
                value={orderTime}
                onChange={(e) => setOrderTime(e.target.value)}
                className="h-9 text-xs font-semibold"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                <FileText className="h-3 w-3" /> Challan No.
              </label>
              <Input
                type="text"
                value={challanNumber}
                onChange={(e) => setChallanNumber(e.target.value)}
                placeholder="e.g. DN574000055218"
                className="h-9 text-xs font-semibold font-mono"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Challan Dated
              </label>
              <Input
                type="date"
                value={challanDate}
                onChange={(e) => setChallanDate(e.target.value)}
                className="h-9 text-xs font-semibold"
              />
            </div>

            <div className="space-y-1 relative">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Dealer / Optical Lab
              </label>
              <Input
                type="text"
                value={dealerName}
                onFocus={() => setShowVendorDropdown(true)}
                onBlur={() => setTimeout(() => setShowVendorDropdown(false), 160)}
                onChange={(e) => {
                  setDealerName(e.target.value);
                  setVendorId(null);
                  setShowVendorDropdown(true);
                }}
                placeholder="e.g. ESSILOR / ZEISS"
                className="h-9 text-xs font-bold uppercase"
              />
              {showVendorDropdown && filteredVendors.length > 0 && (
                <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-xl shadow-lg z-30 max-h-44 overflow-y-auto py-1">
                  {filteredVendors.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setDealerName(v.name);
                        setVendorId(v.id);
                        setShowVendorDropdown(false);
                      }}
                      className="w-full px-3 py-1.5 text-left text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-[#0a52c3] flex items-center justify-between cursor-pointer"
                    >
                      <span className="truncate">{v.name}</span>
                      {v.category && (
                        <span className="text-[9px] font-bold text-slate-400 uppercase ml-2">
                          {v.category}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="space-y-1 pt-1">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Fitting Remarks &amp; Lab Notes
            </label>
            <textarea
              rows={2}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Edge polish, frame fitting instructions, tint specs, etc."
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-[#2563eb] focus:bg-white resize-none"
            />
          </div>
        </div>

        {/* Right: 5-Stage Pipeline Checkpoints & Exception Flags */}
        <div className="lg:col-span-7 bg-white border border-slate-200/90 rounded-2xl p-4 shadow-xs space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <div className="flex items-center gap-2">
              <PackageCheck className="h-4 w-4 text-emerald-600" />
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
                Fitting Stage Checkpoints &amp; Flags
              </h2>
            </div>

            <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={syncOrderStatus}
                onChange={(e) => setSyncOrderStatus(e.target.checked)}
                className="rounded border-slate-300 text-[#0a52c3]"
              />
              Sync Ready / Delivered to Order Status
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {/* Stage 1: ORDER */}
            <div className={`p-3 rounded-xl border transition-all ${isOrdered ? "border-blue-300 bg-blue-50/30" : "border-slate-200 bg-slate-50/40"}`}>
              <label className="flex items-center justify-between cursor-pointer">
                <span className="inline-flex items-center gap-2 text-xs font-bold text-slate-800">
                  <input
                    type="checkbox"
                    checked={isOrdered}
                    onChange={(e) =>
                      handleToggleStage(setIsOrdered, orderedDate, setOrderedDate, e.target.checked)
                    }
                    className="h-4 w-4 rounded border-slate-300 text-[#0a52c3]"
                  />
                  <Send className="h-3.5 w-3.5 text-amber-600" />
                  1. Ordered to Lab
                </span>
              </label>
              <Input
                type="date"
                value={orderedDate}
                disabled={!isOrdered}
                onChange={(e) => setOrderedDate(e.target.value)}
                className="h-8 mt-2 text-xs font-semibold bg-white"
              />
            </div>

            {/* Stage 2: RECEIVED */}
            <div className={`p-3 rounded-xl border transition-all ${isReceived ? "border-blue-300 bg-blue-50/30" : "border-slate-200 bg-slate-50/40"}`}>
              <label className="flex items-center justify-between cursor-pointer">
                <span className="inline-flex items-center gap-2 text-xs font-bold text-slate-800">
                  <input
                    type="checkbox"
                    checked={isReceived}
                    onChange={(e) =>
                      handleToggleStage(setIsReceived, receivedDate, setReceivedDate, e.target.checked)
                    }
                    className="h-4 w-4 rounded border-slate-300 text-[#0a52c3]"
                  />
                  <PackageCheck className="h-3.5 w-3.5 text-[#2563eb]" />
                  2. Received from Lab
                </span>
              </label>
              <Input
                type="date"
                value={receivedDate}
                disabled={!isReceived}
                onChange={(e) => setReceivedDate(e.target.value)}
                className="h-8 mt-2 text-xs font-semibold bg-white"
              />
            </div>

            {/* Stage 3: QC */}
            <div className={`p-3 rounded-xl border transition-all ${isQcDone ? "border-indigo-300 bg-indigo-50/30" : "border-slate-200 bg-slate-50/40"}`}>
              <label className="flex items-center justify-between cursor-pointer">
                <span className="inline-flex items-center gap-2 text-xs font-bold text-slate-800">
                  <input
                    type="checkbox"
                    checked={isQcDone}
                    onChange={(e) =>
                      handleToggleStage(setIsQcDone, qcDate, setQcDate, e.target.checked)
                    }
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                  />
                  <ShieldCheck className="h-3.5 w-3.5 text-indigo-600" />
                  3. QC Checked
                </span>
              </label>
              <Input
                type="date"
                value={qcDate}
                disabled={!isQcDone}
                onChange={(e) => setQcDate(e.target.value)}
                className="h-8 mt-2 text-xs font-semibold bg-white"
              />
            </div>

            {/* Stage 4: READY */}
            <div className={`p-3 rounded-xl border transition-all ${isReady ? "border-emerald-300 bg-emerald-50/30" : "border-slate-200 bg-slate-50/40"}`}>
              <label className="flex items-center justify-between cursor-pointer">
                <span className="inline-flex items-center gap-2 text-xs font-bold text-slate-800">
                  <input
                    type="checkbox"
                    checked={isReady}
                    onChange={(e) =>
                      handleToggleStage(setIsReady, readyDate, setReadyDate, e.target.checked, () => {
                        if (!readyTime) setReadyTime(nowTime24());
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                  />
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  4. Fitting Ready
                </span>
              </label>
              <div className="grid grid-cols-2 gap-1.5 mt-2">
                <Input
                  type="date"
                  value={readyDate}
                  disabled={!isReady}
                  onChange={(e) => setReadyDate(e.target.value)}
                  className="h-8 text-xs font-semibold bg-white"
                />
                <Input
                  type="time"
                  value={readyTime}
                  disabled={!isReady}
                  onChange={(e) => setReadyTime(e.target.value)}
                  className="h-8 text-xs font-semibold bg-white"
                />
              </div>
            </div>

            {/* Stage 5: DELIVERED */}
            <div className={`sm:col-span-2 p-3 rounded-xl border transition-all ${isDelivered ? "border-emerald-300 bg-emerald-50/30" : "border-slate-200 bg-slate-50/40"}`}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isDelivered}
                    onChange={(e) =>
                      handleToggleStage(setIsDelivered, deliveredDate, setDeliveredDate, e.target.checked)
                    }
                    className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                  />
                  <Truck className="h-3.5 w-3.5 text-emerald-600" />
                  5. Delivered to Patient
                </label>
                <Input
                  type="date"
                  value={deliveredDate}
                  disabled={!isDelivered}
                  onChange={(e) => setDeliveredDate(e.target.value)}
                  className="h-8 sm:w-48 text-xs font-semibold bg-white"
                />
              </div>
            </div>
          </div>

          {/* Exception Flags */}
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-4">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 inline-flex items-center gap-1">
              <AlertTriangle className="h-3 w-3 text-rose-500" /> Exception Flags:
            </span>
            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isCancelled}
                onChange={(e) => setIsCancelled(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-rose-600"
              />
              Cancel
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isReturned}
                onChange={(e) => setIsReturned(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-amber-600"
              />
              Return
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isDamaged}
                onChange={(e) => setIsDamaged(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-rose-600"
              />
              Damage (DMG)
            </label>
          </div>
        </div>
      </div>

      {/* Lens Fitting Items Ledger */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
          <div className="flex items-center gap-2">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
              Lens Fitting Items Ledger
            </h2>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-[#2563eb] border border-blue-100">
              Qty: {totals.totalQuantity}
            </span>
          </div>

          <button
            type="button"
            onClick={handleAddRow}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-blue-50 text-[#0a52c3] hover:bg-blue-100 text-xs font-bold border border-blue-200 transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Lens Row
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse min-w-[760px]">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-2.5 px-3 text-center w-12">SNo.</th>
                <th className="py-2.5 px-3 text-left w-44">Brand</th>
                <th className="py-2.5 px-3 text-left">Item&apos;s Description</th>
                <th className="py-2.5 px-3 text-right w-28">Rate (₹)</th>
                <th className="py-2.5 px-3 text-center w-24">Qty</th>
                <th className="py-2.5 px-3 text-right w-28">Total (₹)</th>
                <th className="py-2.5 px-3 text-center w-24">Return</th>
                <th className="py-2.5 px-2 text-center w-12"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((row, idx) => {
                const rateNum = Math.max(0, parseFloat(row.rate) || 0);
                const qtyNum = typeof row.quantity === "number" ? row.quantity : 0;
                const rowTotal = row.isReturned ? 0 : Number((rateNum * qtyNum).toFixed(2));
                return (
                  <tr key={idx} className="hover:bg-slate-50/50">
                    <td className="py-2 px-3 text-center font-bold text-slate-400">{idx + 1}</td>
                    <td className="py-2 px-3">
                      <Input
                        value={row.brand}
                        onChange={(e) => handleUpdateRow(idx, { brand: e.target.value })}
                        placeholder="e.g. ESSILOR"
                        className="h-8 text-xs font-bold uppercase"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <Input
                        value={row.description}
                        onChange={(e) => handleUpdateRow(idx, { description: e.target.value })}
                        placeholder="e.g. 1.59 D HMC"
                        className="h-8 text-xs font-semibold"
                        required
                      />
                    </td>
                    <td className="py-2 px-3">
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
                        className="h-8 text-xs font-bold text-right"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        step={1}
                        value={row.quantity}
                        onChange={(e) =>
                          handleUpdateRow(idx, {
                            quantity: e.target.value === "" ? "" : Math.max(1, parseInt(e.target.value, 10) || 1),
                          })
                        }
                        className="h-8 text-xs font-bold text-center"
                      />
                    </td>
                    <td className="py-2 px-3 text-right font-extrabold text-slate-900">
                      {formatCurrency(rowTotal)}
                    </td>
                    <td className="py-2 px-3 text-center">
                      <select
                        value={row.isReturned ? "YES" : "NO"}
                        onChange={(e) =>
                          handleUpdateRow(idx, { isReturned: e.target.value === "YES" })
                        }
                        className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold text-slate-700"
                      >
                        <option value="NO">No</option>
                        <option value="YES">Yes</option>
                      </select>
                    </td>
                    <td className="py-2 px-2 text-center">
                      <button
                        type="button"
                        onClick={() => handleRemoveRow(idx)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                        title="Remove Row"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-6 pt-3 border-t border-slate-100 text-xs">
          <div>
            <span className="text-slate-400 font-bold uppercase mr-2">Total Qty:</span>
            <span className="font-extrabold text-slate-900">{totals.totalQuantity}</span>
          </div>
          <div>
            <span className="text-slate-400 font-bold uppercase mr-2">Total Fitting Cost:</span>
            <span className="font-extrabold text-[#0a52c3] text-sm">
              {formatCurrency(totals.totalAmount)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
