"use client";

import { useState, useEffect } from "react";
import {
  X,
  CheckCircle2,
  XCircle,
  Printer,
  ArrowRight,
  Building2,
  Calendar,
  FileText,
  PackageCheck,
  Loader2,
  AlertTriangle,
  Barcode,
  Ban,
} from "lucide-react";
import type { StockTransferDetailRecord } from "@/services/stock-transfer.service";
import { Button } from "@/components/ui/button";

interface TransferChallanModalProps {
  transfer: StockTransferDetailRecord | null;
  mode: "incoming" | "outgoing";
  isProcessing: boolean;
  onClose: () => void;
  onApprove?: (transferId: string) => Promise<void>;
  onReject?: (transferId: string, reason: string) => Promise<void>;
  onCancel?: (transferId: string) => Promise<void>;
}

const STATUS_BADGE_MAP: Record<string, string> = {
  PENDING: "bg-amber-50 text-amber-700 border-amber-200",
  APPROVED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  REJECTED: "bg-rose-50 text-rose-700 border-rose-200",
  CANCELLED: "bg-slate-100 text-slate-600 border-slate-200",
};

const CATEGORY_BADGE_MAP: Record<string, string> = {
  FRAME: "bg-blue-50 text-blue-700 border-blue-200",
  SUNGLASSES: "bg-indigo-50 text-indigo-700 border-indigo-200",
  LENS: "bg-cyan-50 text-cyan-700 border-cyan-200",
  CONTACT_LENS: "bg-violet-50 text-violet-700 border-violet-200",
  SOLUTION: "bg-teal-50 text-teal-700 border-teal-200",
  ACCESSORY: "bg-slate-100 text-slate-700 border-slate-200",
};

export function TransferChallanModal({
  transfer,
  mode,
  isProcessing,
  onClose,
  onApprove,
  onReject,
  onCancel,
}: TransferChallanModalProps) {
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [rejectReason, setRejectReason] = useState("");

  useEffect(() => {
    setShowRejectBox(false);
    setRejectReason("");
  }, [transfer?.id]);

  useEffect(() => {
    if (!transfer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isProcessing) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [transfer, isProcessing, onClose]);

  if (!transfer) return null;

  const isPending = transfer.status === "PENDING";

  const handleConfirmReject = async () => {
    if (!onReject) return;
    if (!rejectReason.trim()) return;
    await onReject(transfer.id, rejectReason.trim());
    setShowRejectBox(false);
    setRejectReason("");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-2 sm:p-4 print:static print:bg-white print:p-0 print:block">
      <div className="relative flex flex-col w-full max-w-4xl max-h-[92vh] bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden print:max-w-none print:max-h-none print:border-0 print:shadow-none print:rounded-none">
        {/* Modal Chrome Header (Hidden on Print) */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50/80 shrink-0 print:hidden">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white shadow-xs shrink-0">
              <PackageCheck className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold tracking-tight text-slate-900">
                  Transfer Challan #{transfer.transferNumber}
                </h2>
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                    STATUS_BADGE_MAP[transfer.status] || STATUS_BADGE_MAP.PENDING
                  }`}
                >
                  {transfer.status === "PENDING"
                    ? mode === "incoming"
                      ? "Pending Your Approval"
                      : "Pending Receipt"
                    : transfer.status}
                </span>
              </div>
              <p className="text-xs text-slate-500 truncate">
                {transfer.fromShopName} → {transfer.toShopName} ·{" "}
                {transfer.totalItems} SKUs ({transfer.totalQuantity} units)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => window.print()}
              className="h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5 text-slate-600" />
              <span>Print Challan</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          </div>
        </div>

        {/* Scrollable Challan Body (Also Printable Voucher Layout) */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 print:overflow-visible print:p-4">
          {/* Print Header Title */}
          <div className="hidden print:flex items-center justify-between border-b-2 border-slate-900 pb-3 mb-3">
            <div>
              <h1 className="text-lg font-extrabold tracking-tight text-slate-900 uppercase">
                Inter-Store Stock Transfer Challan
              </h1>
              <p className="text-xs text-slate-600">
                Internal Optical Branch Stock Movement Voucher
              </p>
            </div>
            <div className="text-right">
              <div className="text-sm font-bold text-slate-900">
                Challan No: {transfer.transferNumber}
              </div>
              <div className="text-xs text-slate-600">
                Date: {transfer.transferDate} · Status: {transfer.status}
              </div>
            </div>
          </div>

          {/* Sender / Receiver / Challan Meta Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3">
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                <Building2 className="h-3 w-3 text-blue-600" />
                <span>From Store (Dispatcher)</span>
              </div>
              <p className="text-sm font-bold text-slate-900">
                {transfer.fromShopName}
              </p>
              {transfer.fromShopAddress && (
                <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                  {transfer.fromShopAddress}
                </p>
              )}
              {transfer.fromShopGstin && (
                <p className="text-[10px] font-mono text-slate-500 mt-1">
                  GSTIN: {transfer.fromShopGstin}
                </p>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3">
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                <ArrowRight className="h-3 w-3 text-emerald-600" />
                <span>To Store (Receiver)</span>
              </div>
              <p className="text-sm font-bold text-slate-900">
                {transfer.toShopName}
              </p>
              {transfer.toShopAddress && (
                <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                  {transfer.toShopAddress}
                </p>
              )}
              {transfer.toShopGstin && (
                <p className="text-[10px] font-mono text-slate-500 mt-1">
                  GSTIN: {transfer.toShopGstin}
                </p>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-blue-50/30 p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <Calendar className="h-3 w-3 text-blue-600" />
                <span>Dispatch Audit</span>
              </div>
              <div className="text-xs text-slate-700 flex justify-between">
                <span className="text-slate-500">Transfer Date:</span>
                <span className="font-bold">{transfer.transferDate}</span>
              </div>
              {transfer.sourcePurchaseNumber && (
                <div className="text-xs text-slate-700 flex justify-between">
                  <span className="text-slate-500">Source Bill:</span>
                  <span className="font-mono font-bold">
                    {transfer.sourcePurchaseNumber}
                  </span>
                </div>
              )}
              <div className="text-xs text-slate-700 flex justify-between">
                <span className="text-slate-500">Dispatched By:</span>
                <span className="font-semibold truncate max-w-[140px]">
                  {transfer.dispatchedByName || "Store Staff"}
                </span>
              </div>
              {transfer.approvedAt && (
                <div className="text-xs text-slate-700 flex justify-between">
                  <span className="text-slate-500">
                    {transfer.status === "APPROVED" ? "Approved By:" : "Updated By:"}
                  </span>
                  <span className="font-semibold truncate max-w-[140px]">
                    {transfer.approvedByName || "Store Staff"}
                  </span>
                </div>
              )}
            </div>
          </div>

          {transfer.dispatchNotes && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex items-start gap-2 text-xs text-slate-700">
              <FileText className="h-3.5 w-3.5 text-slate-400 mt-0.5 shrink-0" />
              <div>
                <span className="font-bold text-slate-800 mr-1.5">Notes:</span>
                {transfer.dispatchNotes}
              </div>
            </div>
          )}

          {transfer.rejectionReason && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 flex items-start gap-2 text-xs text-rose-800">
              <AlertTriangle className="h-4 w-4 text-rose-600 mt-0.5 shrink-0" />
              <div>
                <span className="font-bold mr-1.5">Rejection / Cancel Reason:</span>
                {transfer.rejectionReason}
              </div>
            </div>
          )}

          {/* Transferred Items Table */}
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-900 text-white text-[11px] font-bold uppercase tracking-wider">
                    <th className="py-2.5 px-3 w-10 text-center">#</th>
                    <th className="py-2.5 px-3">Product &amp; Barcode / SKU</th>
                    <th className="py-2.5 px-3">Category</th>
                    <th className="py-2.5 px-3">Optical Specs / Batch</th>
                    <th className="py-2.5 px-3 text-center">Qty</th>
                    <th className="py-2.5 px-3 text-right">Cost Rate</th>
                    <th className="py-2.5 px-3 text-right">Retail MRP</th>
                    <th className="py-2.5 px-3 text-right">Stock Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {transfer.items.map((item, idx) => (
                    <tr key={item.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 text-center font-bold text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900">
                          {item.productName}
                        </div>
                        {(item.sku || item.productCode) && (
                          <div className="inline-flex items-center gap-1 mt-0.5 text-[10px] font-mono font-bold text-blue-700 bg-blue-50 px-1.5 py-px rounded border border-blue-200">
                            <Barcode className="h-2.5 w-2.5" />
                            <span>{item.sku || item.productCode}</span>
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            CATEGORY_BADGE_MAP[item.category] ||
                            CATEGORY_BADGE_MAP.ACCESSORY
                          }`}
                        >
                          {item.category.replace(/_/g, " ")}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 text-[11px]">
                        {item.specSummary || "-"}
                      </td>
                      <td className="py-2.5 px-3 text-center font-extrabold text-slate-900">
                        {item.quantity}
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold text-slate-700">
                        ₹{Number(item.costPrice).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold text-slate-600">
                        ₹{Number(item.sellingPrice).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-slate-900">
                        ₹{Number(item.lineTotal).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-50 border-t border-slate-200 text-xs font-extrabold text-slate-900">
                    <td colSpan={4} className="py-2.5 px-3 text-right uppercase text-[11px] text-slate-500">
                      Totals ({transfer.totalItems} Products)
                    </td>
                    <td className="py-2.5 px-3 text-center text-blue-700">
                      {transfer.totalQuantity} units
                    </td>
                    <td colSpan={2} />
                    <td className="py-2.5 px-3 text-right text-slate-900">
                      ₹{Number(transfer.totalValue).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Inline Reject Reason Prompt */}
          {showRejectBox && isPending && mode === "incoming" && (
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5 space-y-2 print:hidden">
              <label className="block text-xs font-bold text-rose-900">
                Reason for Rejecting &amp; Returning Stock to {transfer.fromShopName}
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="e.g., Damaged frame box, wrong power batch, quantity mismatch..."
                  className="flex-1 h-9 px-3 rounded-lg border border-rose-300 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isProcessing}
                    onClick={() => setShowRejectBox(false)}
                    className="h-9 text-xs font-bold cursor-pointer"
                  >
                    Keep Pending
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={isProcessing || !rejectReason.trim()}
                    onClick={handleConfirmReject}
                    className="h-9 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                  >
                    {isProcessing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 mr-1.5" />
                    )}
                    Confirm Reject
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* Print Signatory Strip */}
          <div className="hidden print:grid grid-cols-2 gap-12 pt-10 text-xs text-slate-600">
            <div className="border-t border-slate-400 pt-1.5">
              Authorized Signatory ({transfer.fromShopName})
            </div>
            <div className="border-t border-slate-400 pt-1.5 text-right">
              Receiving Store Verification ({transfer.toShopName})
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-t border-slate-200 bg-slate-50 shrink-0 print:hidden">
          <div className="text-xs text-slate-500">
            {isPending && mode === "incoming" ? (
              <span>
                Approving adds all <strong>{transfer.totalQuantity} units</strong> directly into{" "}
                <strong>{transfer.toShopName}</strong> inventory.
              </span>
            ) : (
              <span>Total Transfer Cost Value: <strong>₹{Number(transfer.totalValue).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong></span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {isPending && mode === "outgoing" && onCancel && (
              <Button
                type="button"
                variant="outline"
                disabled={isProcessing}
                onClick={() => onCancel(transfer.id)}
                className="h-9 border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-bold cursor-pointer"
              >
                {isProcessing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                ) : (
                  <Ban className="h-3.5 w-3.5 mr-1.5" />
                )}
                Cancel &amp; Restore Stock
              </Button>
            )}

            {isPending && mode === "incoming" && (
              <>
                {!showRejectBox && onReject && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isProcessing}
                    onClick={() => setShowRejectBox(true)}
                    className="h-9 border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-bold cursor-pointer"
                  >
                    <XCircle className="h-3.5 w-3.5 mr-1.5" />
                    Reject &amp; Return
                  </Button>
                )}
                {onApprove && (
                  <Button
                    type="button"
                    disabled={isProcessing}
                    onClick={() => onApprove(transfer.id)}
                    className="h-9 px-4 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm cursor-pointer"
                  >
                    {isProcessing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
                    )}
                    Approve &amp; Add to Inventory
                  </Button>
                )}
              </>
            )}

            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="h-9 text-xs font-bold cursor-pointer"
            >
              Close
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
