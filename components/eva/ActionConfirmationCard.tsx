"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  Pencil,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import type { EvaDiffPreviewField, EvaPendingActionStatus } from "@/db/schema";
import {
  BulkJobProgressCard,
  type BulkJobProgressSnapshot,
} from "@/components/eva/BulkJobProgressCard";

export interface ConfirmationCardData {
  actionId: string;
  toolName: string;
  domain: string;
  targetEntityType: string;
  targetEntityId: string | null;
  diffPreview: EvaDiffPreviewField[];
  editableFields: string[];
  proposedPayload: Record<string, unknown>;
  warnings?: string[];
  expiresAt: string;
}

interface ActionConfirmationCardProps {
  data: ConfirmationCardData;
  persistedStatus?: EvaPendingActionStatus;
  onFollowUpPrompt?: (prompt: string) => void;
  onStatusUpdated?: (actionId: string, nextStatus: EvaPendingActionStatus) => void;
}

function formatRemaining(expiresAtIso: string, nowMs: number): {
  expired: boolean;
  label: string;
} {
  const diffMs = new Date(expiresAtIso).getTime() - nowMs;
  if (!Number.isFinite(diffMs) || diffMs <= 0) {
    return { expired: true, label: "Expired" };
  }
  const totalSec = Math.floor(diffMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return {
    expired: false,
    label: `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")} left`,
  };
}

export function ActionConfirmationCard({
  data,
  persistedStatus,
  onFollowUpPrompt,
  onStatusUpdated,
}: ActionConfirmationCardProps) {
  const [localStatus, setLocalStatus] = useState<EvaPendingActionStatus | null>(null);
  const status: EvaPendingActionStatus =
    localStatus ?? persistedStatus ?? "pending_approval";
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [isEditing, setIsEditing] = useState(false);
  const [editedValues, setEditedValues] = useState<Record<string, unknown>>(() => ({
    ...data.proposedPayload,
  }));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [committedSummary, setCommittedSummary] = useState<string | null>(null);
  const [committedAtLabel, setCommittedAtLabel] = useState<string | null>(null);
  const [committedBulkJob, setCommittedBulkJob] =
    useState<BulkJobProgressSnapshot | null>(null);

  useEffect(() => {
    if (status !== "pending_approval") return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [status]);

  const countdown = useMemo(
    () => formatRemaining(data.expiresAt, nowMs),
    [data.expiresAt, nowMs]
  );

  const effectiveExpired = status === "expired" || (status === "pending_approval" && countdown.expired);
  const editableSet = useMemo(() => new Set(data.editableFields || []), [data.editableFields]);

  const computeOverrides = (): Record<string, unknown> | undefined => {
    const overrides: Record<string, unknown> = {};
    for (const key of data.editableFields || []) {
      const orig = data.proposedPayload?.[key];
      const next = editedValues[key];
      if (next !== orig && next !== undefined) {
        overrides[key] = typeof orig === "number" ? Number(next) : next;
      }
    }
    return Object.keys(overrides).length > 0 ? overrides : undefined;
  };

  const handleApprove = async () => {
    if (isSubmitting || effectiveExpired || status !== "pending_approval") return;
    setIsSubmitting(true);
    setInlineError(null);
    setConflictMessage(null);

    try {
      const overrides = computeOverrides();
      const res = await fetch(`/api/eva/actions/${data.actionId}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(overrides ? { overrides } : {}),
      });
      const json = await res.json().catch(() => ({}));

      if (res.status === 409) {
        setConflictMessage(
          json.message || "This record was updated by shop staff while this card was open."
        );
        return;
      }

      if (res.status === 410) {
        setLocalStatus("expired");
        onStatusUpdated?.(data.actionId, "expired");
        setInlineError(json.message || "This confirmation card has expired.");
        return;
      }

      if (!res.ok) {
        setInlineError(json.message || json.error || "Validation failed.");
        return;
      }

      setLocalStatus("committed");
      onStatusUpdated?.(data.actionId, "committed");
      setCommittedSummary(json.receipt?.summaryMessage || json.message || "Changes saved.");
      if (typeof json.receipt?.afterSnapshot?.bulkJobId === "string") {
        setCommittedBulkJob({
          id: json.receipt.afterSnapshot.bulkJobId,
          jobType: String(json.receipt.afterSnapshot.jobType || ""),
          status: String(json.receipt.afterSnapshot.bulkJobStatus || "running"),
          totalItems: Number(json.receipt.afterSnapshot.totalItems || 0),
          processedItems: Number(json.receipt.afterSnapshot.processedItems || 0),
          succeededItems: Number(json.receipt.afterSnapshot.succeededItems || 0),
          failedItems: Number(json.receipt.afterSnapshot.failedItems || 0),
        });
      }
      setCommittedAtLabel(
        new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })
      );
      setIsEditing(false);
      toast.success("Action approved and saved to CRM.");
    } catch {
      setInlineError("Network error while confirming action. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReject = async () => {
    if (isSubmitting || status !== "pending_approval") return;
    setIsSubmitting(true);
    setInlineError(null);
    try {
      const res = await fetch(`/api/eva/actions/${data.actionId}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(rejectReason.trim() ? { reason: rejectReason.trim() } : {}),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setInlineError(json.message || json.error || "Failed to reject action.");
        return;
      }
      setLocalStatus("rejected");
      onStatusUpdated?.(data.actionId, "rejected");
      setShowRejectBox(false);
      toast.info("Action rejected.");
    } catch {
      setInlineError("Unable to reject action right now.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (status === "committed") {
    return (
      <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-emerald-800">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="text-xs font-bold uppercase tracking-wide">
              Approved &amp; Applied
            </span>
          </div>
          {committedAtLabel && (
            <span className="text-[11px] font-medium text-emerald-700">
              {committedAtLabel}
            </span>
          )}
        </div>
        <p className="mt-1.5 text-xs font-medium text-emerald-900">
          {committedSummary || `${data.toolName.replace(/_/g, " ")} committed successfully.`}
        </p>
        {committedBulkJob && (
          <BulkJobProgressCard
            bulkJobId={committedBulkJob.id}
            initialJob={committedBulkJob}
          />
        )}
      </div>
    );
  }

  if (status === "rejected") {
    return (
      <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-slate-700">
            <XCircle className="w-4 h-4 text-slate-500 shrink-0" />
            <span className="text-xs font-bold uppercase tracking-wide">
              Action Rejected
            </span>
          </div>
          {onFollowUpPrompt && (
            <button
              type="button"
              onClick={() =>
                onFollowUpPrompt(
                  `I rejected the ${data.toolName.replace(/_/g, " ")} draft${rejectReason ? ` (${rejectReason})` : ""}. Let's update it with: `
                )
              }
              className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 cursor-pointer"
            >
              Tell Eva what to change
            </button>
          )}
        </div>
        <p className="mt-1 text-xs text-slate-500">
          No CRM changes were made.{rejectReason ? ` Reason: "${rejectReason}"` : ""}
        </p>
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-xl border-2 border-indigo-200 bg-white shadow-xs overflow-hidden">
      {/* Header */}
      <div className="px-3.5 py-2.5 bg-indigo-50/70 border-b border-indigo-100 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <ShieldAlert className="w-4 h-4 text-indigo-600 shrink-0" />
          <span className="text-xs font-bold text-slate-900 capitalize truncate">
            {data.toolName.replace(/_/g, " ")}
          </span>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-indigo-100 text-indigo-700">
            {data.domain}
          </span>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
            Approval Required
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
              effectiveExpired
                ? "bg-rose-100 text-rose-700"
                : "bg-white text-slate-600 border border-slate-200"
            }`}
          >
            <Clock className="w-3 h-3" />
            <span>{effectiveExpired ? "Expired" : countdown.label}</span>
          </span>

          {!effectiveExpired && data.editableFields?.length > 0 && (
            <button
              type="button"
              onClick={() => setIsEditing((prev) => !prev)}
              disabled={isSubmitting}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Pencil className="w-3 h-3" />
              <span>{isEditing ? "Done Editing" : "Edit"}</span>
            </button>
          )}
        </div>
      </div>

      {/* Domain Warnings */}
      {data.warnings && data.warnings.length > 0 && (
        <div className="px-3.5 py-2 bg-amber-50 border-b border-amber-200 space-y-1">
          {data.warnings.map((w, i) => (
            <p key={i} className="text-[11px] font-medium text-amber-900 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span>{w}</span>
            </p>
          ))}
        </div>
      )}

      {/* Bulk Operation Impact Banner (for bulk_price_update / bulk_stock_rebalance) */}
      {(data.toolName === "draft_bulk_price_update" ||
        data.toolName === "draft_bulk_stock_rebalance") && (() => {
        const isPrice = data.toolName === "draft_bulk_price_update";
        const findField = (f: string) =>
          (data.diffPreview || []).find((d) => d.field === f);
        const affected = findField(isPrice ? "totalAffectedCount" : "summary");
        const routeOrRule = findField(isPrice ? "value" : "route");
        const priceImpact = findField("priceImpact");
        const sampleField = findField("samplePreview");
        const sampleLines =
          typeof sampleField?.after === "string"
            ? sampleField.after.split(" | ").filter(Boolean)
            : [];

        return (
          <div className="border-b border-indigo-200 bg-indigo-50/40 p-3.5 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
              <div className="p-2 rounded-lg bg-white border border-indigo-200">
                <p className="text-[10px] font-semibold uppercase text-indigo-600">
                  {isPrice ? "Affected SKUs & Shops" : "Total SKUs / Units"}
                </p>
                <p className="font-bold text-slate-900 mt-0.5">
                  {String(affected?.after ?? "—")}
                </p>
              </div>
              <div className="p-2 rounded-lg bg-white border border-indigo-200">
                <p className="text-[10px] font-semibold uppercase text-indigo-600">
                  {isPrice ? "Adjustment Rule" : "Transfer Route"}
                </p>
                <p className="font-bold text-slate-900 mt-0.5">
                  {isPrice
                    ? `${String(routeOrRule?.label ?? "")}: ${String(routeOrRule?.after ?? "")}`
                    : String(routeOrRule?.after ?? "")}
                </p>
              </div>
              {isPrice && priceImpact && (
                <div className="p-2 rounded-lg bg-white border border-indigo-200">
                  <p className="text-[10px] font-semibold uppercase text-indigo-600">
                    Price Impact (Avg/Min/Max)
                  </p>
                  <p className="font-bold text-slate-900 mt-0.5">
                    {String(priceImpact.after ?? "—")}
                  </p>
                </div>
              )}
            </div>

            {sampleLines.length > 0 && (
              <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
                <div className="px-2.5 py-1.5 bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                  10-Row Sample Before → After Preview
                </div>
                <div className="max-h-40 overflow-y-auto divide-y divide-slate-100">
                  {sampleLines.map((line, idx) => (
                    <div key={idx} className="px-2.5 py-1 text-[11px] font-mono text-slate-800">
                      {line}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* Purchase Bill Rich Preview (for draft_create_purchase_order) */}
      {data.toolName === "draft_create_purchase_order" && (() => {
        const totalsField = (data.diffPreview || []).find(
          (d) => d.field === "_purchase_totals_json"
        );
        const itemsField = (data.diffPreview || []).find(
          (d) => d.field === "_purchase_items_json"
        );
        let headerSummary: {
          targetShopName?: string;
          vendorName?: string;
          vendorGstin?: string | null;
          isNewVendor?: boolean;
          invoiceNumber?: string;
          invoiceDate?: string;
          taxType?: string;
          taxRule?: string;
          totalGst?: number;
          totalAmount?: number;
          totalQty?: number;
        } | null = null;
        let parsedItems: Array<{
          productName: string;
          category: string;
          hsnCode: string;
          barcodeRange: string;
          quantity: number;
          unitPrice: number;
          gstPercent: number;
          totalPurchasePrice: number;
        }> = [];
        try {
          if (typeof totalsField?.after === "string") {
            headerSummary = JSON.parse(totalsField.after);
          }
          if (typeof itemsField?.after === "string") {
            parsedItems = JSON.parse(itemsField.after);
          }
        } catch {
          // fallback to generic diff table
        }

        if (!headerSummary) return null;
        return (
          <div className="border-b border-slate-200 bg-slate-50/40 p-3.5 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
              <div className="p-2 rounded-lg bg-white border border-slate-200">
                <p className="text-[10px] font-semibold uppercase text-slate-400">
                  Target Branch
                </p>
                <p className="font-bold text-slate-900 truncate mt-0.5">
                  {headerSummary.targetShopName || "Branch"}
                </p>
              </div>
              <div className="p-2 rounded-lg bg-white border border-slate-200">
                <p className="text-[10px] font-semibold uppercase text-slate-400">
                  Vendor
                </p>
                <p className="font-bold text-slate-900 truncate mt-0.5">
                  {headerSummary.vendorName}
                </p>
                <div className="flex items-center gap-1 mt-0.5">
                  {headerSummary.vendorGstin && (
                    <span className="text-[10px] text-slate-500 truncate">
                      {headerSummary.vendorGstin}
                    </span>
                  )}
                  {headerSummary.isNewVendor && (
                    <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[9px] font-bold">
                      New Vendor
                    </span>
                  )}
                </div>
              </div>
              <div className="p-2 rounded-lg bg-white border border-slate-200">
                <p className="text-[10px] font-semibold uppercase text-slate-400">
                  Invoice &amp; Date
                </p>
                <p className="font-bold text-slate-900 truncate mt-0.5">
                  #{String(editedValues.invoiceNumber ?? headerSummary.invoiceNumber ?? "")}
                </p>
                <p className="text-[10px] text-slate-500">
                  {String(editedValues.invoiceDate ?? headerSummary.invoiceDate ?? "")} ·{" "}
                  {headerSummary.taxType}
                </p>
              </div>
              <div className="p-2 rounded-lg bg-indigo-50/70 border border-indigo-200">
                <p className="text-[10px] font-semibold uppercase text-indigo-600">
                  Grand Total
                </p>
                <p className="font-extrabold text-indigo-900 text-sm mt-0.5">
                  ₹{Number(headerSummary.totalAmount || 0).toFixed(2)}
                </p>
                <p className="text-[10px] text-indigo-700">
                  GST ₹{Number(headerSummary.totalGst || 0).toFixed(2)} ·{" "}
                  {headerSummary.totalQty ?? parsedItems.length} units
                </p>
              </div>
            </div>

            {parsedItems.length > 0 && (
              <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
                <div className="max-h-56 overflow-auto">
                  <table className="min-w-full text-[11px] text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 sticky top-0">
                      <tr>
                        <th className="px-2.5 py-1.5 font-semibold text-slate-600">Product</th>
                        <th className="px-2.5 py-1.5 font-semibold text-slate-600">Cat</th>
                        <th className="px-2.5 py-1.5 font-semibold text-slate-600">HSN</th>
                        <th className="px-2.5 py-1.5 font-semibold text-slate-600">Barcode Range</th>
                        <th className="px-2.5 py-1.5 font-semibold text-slate-600 text-right">Qty</th>
                        <th className="px-2.5 py-1.5 font-semibold text-slate-600 text-right">Rate</th>
                        <th className="px-2.5 py-1.5 font-semibold text-slate-600 text-right">GST%</th>
                        <th className="px-2.5 py-1.5 font-semibold text-slate-600 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {parsedItems.map((it, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/70">
                          <td className="px-2.5 py-1.5 font-medium text-slate-900 max-w-[180px] truncate">
                            {it.productName}
                          </td>
                          <td className="px-2.5 py-1.5 text-slate-600 whitespace-nowrap">
                            {it.category}
                          </td>
                          <td className="px-2.5 py-1.5 text-slate-500 whitespace-nowrap">
                            {it.hsnCode}
                          </td>
                          <td className="px-2.5 py-1.5 font-mono text-[10px] text-indigo-700 whitespace-nowrap">
                            {it.barcodeRange}
                          </td>
                          <td className="px-2.5 py-1.5 text-right text-slate-800">
                            {it.quantity}
                          </td>
                          <td className="px-2.5 py-1.5 text-right text-slate-800">
                            ₹{Number(it.unitPrice).toFixed(2)}
                          </td>
                          <td className="px-2.5 py-1.5 text-right text-slate-600">
                            {it.gstPercent}%
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-semibold text-slate-900">
                            ₹{Number(it.totalPurchasePrice).toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* Before -> After Diff Table */}
      <div className="overflow-x-auto">
        <table className="min-w-full text-xs text-left">
          <thead className="bg-slate-50 border-b border-slate-200">
            <tr>
              <th className="px-3.5 py-2 font-semibold text-slate-600">Field</th>
              <th className="px-3.5 py-2 font-semibold text-slate-600">Before</th>
              <th className="px-3.5 py-2 font-semibold text-slate-600">Proposed After</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(data.diffPreview || [])
              .filter((row) => {
                if (row.field.startsWith("_")) return false;
                if (
                  (data.toolName === "draft_bulk_price_update" ||
                    data.toolName === "draft_bulk_stock_rebalance") &&
                  row.field === "samplePreview"
                ) {
                  return false;
                }
                if (
                  data.toolName === "draft_create_purchase_order" &&
                  (row.field === "items" || row.field === "summary")
                ) {
                  return false;
                }
                return true;
              })
              .map((row) => {
              const isFieldEditable = isEditing && editableSet.has(row.field);
              const currentEditVal = editedValues[row.field] ?? row.after ?? "";

              return (
                <tr key={row.field} className="hover:bg-slate-50/50">
                  <td className="px-3.5 py-2 font-semibold text-slate-700 whitespace-nowrap">
                    {row.label}
                  </td>
                  <td className="px-3.5 py-2 text-slate-500 whitespace-nowrap">
                    {row.before === null || row.before === undefined ? "—" : String(row.before)}
                  </td>
                  <td className="px-3.5 py-2 font-semibold text-indigo-700 whitespace-nowrap">
                    {isFieldEditable ? (
                      typeof data.proposedPayload?.[row.field] === "boolean" ? (
                        <select
                          value={String(currentEditVal)}
                          onChange={(e) =>
                            setEditedValues((prev) => ({
                              ...prev,
                              [row.field]: e.target.value === "true",
                            }))
                          }
                          className="px-2 py-1 rounded border border-indigo-300 bg-white text-slate-900 text-xs"
                        >
                          <option value="true">Yes (Active)</option>
                          <option value="false">No (Inactive)</option>
                        </select>
                      ) : (
                        <input
                          type={
                            typeof data.proposedPayload?.[row.field] === "number"
                              ? "number"
                              : "text"
                          }
                          value={String(currentEditVal)}
                          onChange={(e) =>
                            setEditedValues((prev) => ({
                              ...prev,
                              [row.field]: e.target.value,
                            }))
                          }
                          className="w-full min-w-[140px] px-2 py-1 rounded border border-indigo-300 bg-white text-slate-900 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                        />
                      )
                    ) : row.after === null || row.after === undefined ? (
                      "—"
                    ) : (
                      String(row.after)
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* 409 Conflict Banner */}
      {conflictMessage && (
        <div className="px-3.5 py-2.5 bg-amber-50 border-t border-amber-200 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-medium text-amber-900 flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{conflictMessage}</span>
          </p>
          {onFollowUpPrompt && (
            <button
              type="button"
              onClick={() =>
                onFollowUpPrompt(
                  `Please refresh and re-draft the ${data.toolName.replace(/_/g, " ")} action using the latest CRM values.`
                )
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-amber-300 text-[11px] font-bold text-amber-800 hover:bg-amber-100 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Refresh Draft</span>
            </button>
          )}
        </div>
      )}

      {/* Inline Validation / Expiry Error */}
      {inlineError && (
        <div className="px-3.5 py-2 bg-rose-50 border-t border-rose-200 text-xs font-medium text-rose-800">
          {inlineError}
        </div>
      )}

      {/* Optional Reject Reason Box */}
      {showRejectBox && !effectiveExpired && (
        <div className="px-3.5 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Optional reason (e.g., use ₹1,800 instead)..."
            className="flex-1 min-w-[180px] px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-indigo-400"
          />
          <button
            type="button"
            onClick={() => void handleReject()}
            disabled={isSubmitting}
            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
          >
            Confirm Reject
          </button>
          <button
            type="button"
            onClick={() => setShowRejectBox(false)}
            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-200 cursor-pointer"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Footer Actions */}
      <div className="px-3.5 py-2.5 bg-slate-50/70 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2">
        {!effectiveExpired && (
          <>
            <button
              type="button"
              onClick={() => setShowRejectBox((prev) => !prev)}
              disabled={isSubmitting}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              Reject
            </button>
            <button
              type="button"
              onClick={() => void handleApprove()}
              disabled={isSubmitting}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-60"
            >
              {isSubmitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              <span>
                {isSubmitting
                  ? "Saving..."
                  : data.toolName === "draft_create_purchase_order"
                    ? "Approve & Save Purchase"
                    : data.toolName === "draft_bulk_price_update" ||
                        data.toolName === "draft_bulk_stock_rebalance"
                      ? "Approve & Run Bulk Job"
                      : "Approve & Save"}
              </span>
            </button>
          </>
        )}
        {effectiveExpired && onFollowUpPrompt && (
          <button
            type="button"
            onClick={() =>
              onFollowUpPrompt(
                `The previous ${data.toolName.replace(/_/g, " ")} confirmation card expired. Please generate a fresh confirmation card.`
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Ask Eva to Re-Draft</span>
          </button>
        )}
      </div>
    </div>
  );
}
