"use client";

import React, { useState } from "react";
import { CheckCircle2, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import type { EvaPendingActionStatus } from "@/db/schema";

export interface ActionReceiptData {
  actionId: string;
  toolName: string;
  targetEntityType?: string;
  targetEntityId?: string | null;
  summaryMessage: string;
  reversible: boolean;
  ownerEditedBeforeConfirm?: boolean;
}

interface ActionReceiptCardProps {
  data: ActionReceiptData;
  persistedStatus?: EvaPendingActionStatus;
  onStatusUpdated?: (actionId: string, nextStatus: EvaPendingActionStatus) => void;
}

export function ActionReceiptCard({
  data,
  persistedStatus,
  onStatusUpdated,
}: ActionReceiptCardProps) {
  const [localStatus, setLocalStatus] = useState<EvaPendingActionStatus | null>(null);
  const status: EvaPendingActionStatus =
    localStatus ?? persistedStatus ?? "committed";
  const [isReverting, setIsReverting] = useState(false);
  const [revertError, setRevertError] = useState<string | null>(null);

  const handleUndo = async () => {
    if (isReverting || status === "reverted") return;
    setIsReverting(true);
    setRevertError(null);

    try {
      const res = await fetch(`/api/eva/actions/${data.actionId}/revert`, {
        method: "POST",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRevertError(
          json.message || json.error || "Cannot undo because the record was modified since."
        );
        return;
      }
      setLocalStatus("reverted");
      onStatusUpdated?.(data.actionId, "reverted");
      toast.success("Action reverted cleanly.");
    } catch {
      setRevertError("Network error while reverting action.");
    } finally {
      setIsReverting(false);
    }
  };

  const isReverted = status === "reverted";

  return (
    <div
      className={`mt-3 rounded-xl border p-3 ${
        isReverted
          ? "border-slate-200 bg-slate-50"
          : "border-emerald-200/80 bg-emerald-50/50"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {isReverted ? (
            <RotateCcw className="w-4 h-4 text-slate-500 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          )}
          <span
            className={`text-xs font-bold ${
              isReverted ? "text-slate-700" : "text-emerald-900"
            }`}
          >
            {isReverted
              ? "Reverted"
              : data.reversible
                ? "Updated automatically (Low Risk)"
                : "Confirmed & Saved"}
          </span>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white border border-slate-200 text-slate-600">
            {data.toolName.replace(/_/g, " ")}
          </span>
        </div>

        {data.reversible && !isReverted && (
          <button
            type="button"
            onClick={() => void handleUndo()}
            disabled={isReverting}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
          >
            {isReverting ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <RotateCcw className="w-3 h-3" />
            )}
            <span>{isReverting ? "Undoing..." : "Undo"}</span>
          </button>
        )}
      </div>

      <p className="mt-1.5 text-xs text-slate-700">{data.summaryMessage}</p>

      {revertError && (
        <p className="mt-1.5 text-[11px] font-medium text-rose-700">{revertError}</p>
      )}
    </div>
  );
}
