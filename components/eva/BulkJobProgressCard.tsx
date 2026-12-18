"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

export interface BulkJobProgressSnapshot {
  id: string;
  jobType?: string;
  status: string;
  totalItems: number;
  processedItems: number;
  succeededItems: number;
  failedItems: number;
}

interface FailedItemInfo {
  id: string;
  targetEntityId: string;
  errorCode: string | null;
  errorMessage: string | null;
}

interface BulkJobProgressCardProps {
  bulkJobId: string;
  initialJob?: Partial<BulkJobProgressSnapshot>;
}

const TERMINAL_STATUSES = new Set([
  "completed",
  "partial_failed",
  "failed",
  "cancelled",
]);

export function BulkJobProgressCard({
  bulkJobId,
  initialJob,
}: BulkJobProgressCardProps) {
  const [job, setJob] = useState<BulkJobProgressSnapshot>({
    id: bulkJobId,
    jobType: initialJob?.jobType,
    status: initialJob?.status || "queued",
    totalItems: initialJob?.totalItems ?? 0,
    processedItems: initialJob?.processedItems ?? 0,
    succeededItems: initialJob?.succeededItems ?? 0,
    failedItems: initialJob?.failedItems ?? 0,
  });
  const [failedItems, setFailedItems] = useState<FailedItemInfo[]>([]);
  const [showFailures, setShowFailures] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const unmountedRef = useRef(false);

  useEffect(() => {
    unmountedRef.current = false;
    if (TERMINAL_STATUSES.has(job.status)) return;

    let running = true;
    const driveTicks = async () => {
      let currentStatus = job.status;
      while (running && !unmountedRef.current && !TERMINAL_STATUSES.has(currentStatus)) {
        try {
          const res = await fetch(`/api/eva/jobs/${bulkJobId}/tick`, {
            method: "POST",
          });
          if (!res.ok) break;
          const data = (await res.json()) as {
            job?: BulkJobProgressSnapshot;
            recentFailedItems?: FailedItemInfo[];
          };
          if (unmountedRef.current || !data.job) break;
          setJob(data.job);
          setFailedItems(data.recentFailedItems || []);
          currentStatus = data.job.status;
          if (TERMINAL_STATUSES.has(currentStatus)) break;
        } catch {
          break;
        }
      }
    };

    void driveTicks();
    return () => {
      running = false;
      unmountedRef.current = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bulkJobId]);

  const handleCancel = async () => {
    if (isCancelling || TERMINAL_STATUSES.has(job.status)) return;
    setIsCancelling(true);
    try {
      const res = await fetch(`/api/eva/jobs/${bulkJobId}/cancel`, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.job) {
        setJob(data.job);
        setFailedItems(data.recentFailedItems || []);
        toast.info("Remaining bulk items cancelled.");
      }
    } finally {
      setIsCancelling(false);
    }
  };

  const pct =
    job.totalItems > 0
      ? Math.min(100, Math.round((job.processedItems / job.totalItems) * 100))
      : 100;
  const isTerminal = TERMINAL_STATUSES.has(job.status);

  return (
    <div className="mt-2.5 rounded-xl border border-indigo-200 bg-white p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
          {!isTerminal ? (
            <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
          ) : job.status === "completed" ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          ) : job.status === "cancelled" ? (
            <XCircle className="w-4 h-4 text-slate-500" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          )}
          <span className="capitalize">
            {job.jobType?.replace(/_/g, " ") || "Bulk Job"} ·{" "}
            {job.status.replace(/_/g, " ")}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] font-bold text-slate-700">
            {job.processedItems} / {job.totalItems} ({pct}%)
          </span>
          {!isTerminal && (
            <button
              type="button"
              onClick={() => void handleCancel()}
              disabled={isCancelling}
              className="px-2 py-0.5 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 text-[11px] font-bold text-rose-700 cursor-pointer disabled:opacity-50"
            >
              {isCancelling ? "Cancelling..." : "Cancel Remaining"}
            </button>
          )}
        </div>
      </div>

      {/* Progress Bar */}
      <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
        <div
          className={`h-full transition-all duration-300 ${
            job.status === "cancelled"
              ? "bg-slate-400"
              : job.failedItems > 0
                ? "bg-amber-500"
                : "bg-indigo-600"
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>

      {/* Counts */}
      <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold">
        <span className="text-emerald-700">Succeeded: {job.succeededItems}</span>
        <span className={job.failedItems > 0 ? "text-rose-700" : "text-slate-500"}>
          Failed: {job.failedItems}
        </span>

        {failedItems.length > 0 && (
          <button
            type="button"
            onClick={() => setShowFailures((p) => !p)}
            className="ml-auto inline-flex items-center gap-1 text-rose-700 hover:text-rose-900 cursor-pointer"
          >
            <span>{showFailures ? "Hide" : "View"} Failed SKUs</span>
            {showFailures ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        )}
      </div>

      {showFailures && failedItems.length > 0 && (
        <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-2 space-y-1 max-h-36 overflow-y-auto">
          {failedItems.map((fi) => (
            <div key={fi.id} className="text-[11px] text-rose-900">
              <span className="font-mono font-semibold">{fi.targetEntityId.slice(0, 8)}</span>
              {": "}
              <span>{fi.errorMessage || fi.errorCode || "Update failed"}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
