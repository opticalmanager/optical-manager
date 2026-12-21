"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  ChevronDown,
  ChevronUp,
  History,
  Loader2,
  RefreshCw,
  ShieldAlert,
  X,
} from "lucide-react";

interface TelemetryUsageSummary {
  totalConversations: number;
  totalMessages: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  totalToolCalls: number;
  avgToolLatencyMs: number;
  successRatePct: number;
  errorRatePct: number;
  approvalRatePct: number;
  blockedActionsCount: number;
}

interface TelemetryAuditItem {
  id: string;
  entryType: "audit" | "bulk_job";
  toolName: string;
  actionType: string;
  status: string;
  ownerEditedBeforeConfirm: boolean;
  executionMs: number;
  beforeSnapshot: Record<string, unknown> | null;
  afterSnapshot: Record<string, unknown> | null;
  errorCode: string | null;
  createdAt: string;
}

type AuditFilterKey =
  | "all"
  | "write_auto"
  | "write_confirmed"
  | "write_rejected"
  | "write_reverted"
  | "bulk_jobs";

const FILTER_OPTIONS: Array<{ key: AuditFilterKey; label: string }> = [
  { key: "all", label: "All" },
  { key: "write_auto", label: "Auto-Applied" },
  { key: "write_confirmed", label: "Approved" },
  { key: "write_rejected", label: "Rejected" },
  { key: "write_reverted", label: "Reverted" },
  { key: "bulk_jobs", label: "Bulk Jobs" },
];

function formatActionBadge(actionType: string) {
  switch (actionType) {
    case "write_auto":
      return { label: "Auto-Applied", cls: "bg-sky-50 text-sky-700 border-sky-200" };
    case "write_confirmed":
      return { label: "Approved", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" };
    case "write_rejected":
      return { label: "Rejected", cls: "bg-rose-50 text-rose-700 border-rose-200" };
    case "write_reverted":
      return { label: "Reverted", cls: "bg-amber-50 text-amber-800 border-amber-200" };
    case "blocked_delete":
      return { label: "Blocked Delete", cls: "bg-rose-100 text-rose-800 border-rose-300" };
    case "bulk_job":
      return { label: "Bulk Job", cls: "bg-indigo-50 text-indigo-700 border-indigo-200" };
    default:
      return { label: actionType, cls: "bg-slate-50 text-slate-600 border-slate-200" };
  }
}

export function EvaAuditHeaderButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title="Activity, Audit Trail & AI Usage"
      aria-label="Open Eva Activity and Audit Drawer"
      className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full bg-slate-50 hover:bg-indigo-50 border border-slate-200/90 hover:border-indigo-200 text-xs font-medium text-slate-700 hover:text-indigo-700 transition-colors cursor-pointer"
    >
      <History className="w-3.5 h-3.5 text-slate-500" />
      <span className="hidden xl:inline">Activity &amp; Audit</span>
    </button>
  );
}

export function EvaAuditDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"audit" | "usage">("audit");
  const [filter, setFilter] = useState<AuditFilterKey>("all");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [usage, setUsage] = useState<TelemetryUsageSummary | null>(null);
  const [feed, setFeed] = useState<TelemetryAuditItem[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadTelemetry = useCallback(async (activeFilter: AuditFilterKey) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/eva/telemetry?days=30&limit=30&filter=${encodeURIComponent(activeFilter)}`
      );
      const json = (await res.json().catch(() => ({}))) as {
        usageSummary?: TelemetryUsageSummary;
        auditFeed?: TelemetryAuditItem[];
        error?: string;
      };
      if (!res.ok) {
        setError(json.error || "Unable to load Eva audit & telemetry.");
        return;
      }
      setUsage(json.usageSummary ?? null);
      setFeed(json.auditFeed ?? []);
    } catch {
      setError("Network error while loading telemetry.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    let active = true;
    fetch(`/api/eva/telemetry?days=30&limit=30&filter=${encodeURIComponent(filter)}`)
      .then(async (res) => {
        const json = (await res.json().catch(() => ({}))) as {
          usageSummary?: TelemetryUsageSummary;
          auditFeed?: TelemetryAuditItem[];
          error?: string;
        };
        if (!active) return;
        if (!res.ok) {
          setError(json.error || "Unable to load Eva audit & telemetry.");
          return;
        }
        setError(null);
        setUsage(json.usageSummary ?? null);
        setFeed(json.auditFeed ?? []);
      })
      .catch(() => {
        if (active) setError("Network error while loading telemetry.");
      });
    return () => {
      active = false;
    };
  }, [open, filter]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-slate-900/35 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <div className="relative z-10 w-full max-w-lg bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <History className="w-4 h-4 text-indigo-600 shrink-0" />
            <h2 className="text-sm font-bold text-slate-900 truncate">
              Activity, Audit &amp; AI Usage
            </h2>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => void loadTelemetry(filter)}
              disabled={loading}
              title="Refresh audit feed"
              className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close audit drawer"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="px-4 pt-2.5 pb-2 border-b border-slate-100 flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setTab("audit")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              tab === "audit"
                ? "bg-indigo-50 text-indigo-700 border border-indigo-200"
                : "text-slate-600 hover:bg-slate-100 border border-transparent"
            }`}
          >
            Write Audit Trail
          </button>
          <button
            type="button"
            onClick={() => setTab("usage")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              tab === "usage"
                ? "bg-indigo-50 text-indigo-700 border border-indigo-200"
                : "text-slate-600 hover:bg-slate-100 border border-transparent"
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Usage &amp; Health</span>
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto eva-scrollbar p-4 space-y-3">
          {error && (
            <div className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {error}
            </div>
          )}

          {tab === "usage" ? (
            loading && !usage ? (
              <div className="py-16 flex items-center justify-center gap-2 text-xs text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                <span>Loading 30-day usage metrics...</span>
              </div>
            ) : usage ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                    <p className="text-[11px] font-medium text-slate-500">30d Conversations</p>
                    <p className="text-xl font-extrabold text-slate-900 mt-0.5">
                      {usage.totalConversations.toLocaleString("en-IN")}
                    </p>
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      {usage.totalMessages.toLocaleString("en-IN")} messages
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                    <p className="text-[11px] font-medium text-slate-500">Tokens Used (30d)</p>
                    <p className="text-xl font-extrabold text-slate-900 mt-0.5">
                      {usage.totalTokens.toLocaleString("en-IN")}
                    </p>
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      In {usage.promptTokens.toLocaleString("en-IN")} · Out{" "}
                      {usage.completionTokens.toLocaleString("en-IN")}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-200/80">
                    <p className="text-[11px] font-medium text-emerald-700">Est. AI Cost (30d)</p>
                    <p className="text-xl font-extrabold text-emerald-900 mt-0.5">
                      ${usage.estimatedCostUsd.toFixed(4)}
                    </p>
                    <p className="text-[10px] text-emerald-700/80 mt-0.5">
                      Fast-path routing active
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-indigo-50/60 border border-indigo-200/80">
                    <p className="text-[11px] font-medium text-indigo-700">Avg Tool Speed</p>
                    <p className="text-xl font-extrabold text-indigo-900 mt-0.5">
                      {usage.avgToolLatencyMs} ms
                    </p>
                    <p className="text-[10px] text-indigo-700/80 mt-0.5">
                      {usage.successRatePct}% success ({usage.totalToolCalls} calls)
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                    <p className="text-[11px] font-medium text-slate-500">Approval Rate</p>
                    <p className="text-xl font-extrabold text-slate-900 mt-0.5">
                      {usage.approvalRatePct}%
                    </p>
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      Tier 2 confirmation cards
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-rose-50/60 border border-rose-200/80">
                    <div className="flex items-center gap-1">
                      <ShieldAlert className="w-3.5 h-3.5 text-rose-600" />
                      <p className="text-[11px] font-medium text-rose-700">Blocked / Denied</p>
                    </div>
                    <p className="text-xl font-extrabold text-rose-900 mt-0.5">
                      {usage.blockedActionsCount}
                    </p>
                    <p className="text-[10px] text-rose-700/80 mt-0.5">
                      Deletes &amp; denied requests
                    </p>
                  </div>
                </div>
              </div>
            ) : null
          ) : (
            <>
              {/* Filter Pills */}
              <div className="flex flex-wrap gap-1.5">
                {FILTER_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setFilter(opt.key)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                      filter === opt.key
                        ? "bg-indigo-600 text-white border-indigo-600"
                        : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {loading && feed.length === 0 ? (
                <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                  <span>Loading write audit trail...</span>
                </div>
              ) : feed.length === 0 ? (
                <div className="py-12 text-center">
                  <p className="text-xs font-medium text-slate-500">
                    No matching audit records in the last 30 days.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {feed.map((item) => {
                    const badge = formatActionBadge(item.actionType);
                    const isExpanded = expandedId === item.id;
                    const hasDiff =
                      Boolean(item.beforeSnapshot) || Boolean(item.afterSnapshot);

                    return (
                      <div
                        key={item.id}
                        className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                      >
                        <div className="px-3 py-2.5 flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold border ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                              <span className="text-xs font-semibold text-slate-900 truncate">
                                {item.toolName.replace(/_/g, " ")}
                              </span>
                              {item.ownerEditedBeforeConfirm && (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-violet-50 text-violet-700 border border-violet-200">
                                  Edited
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] text-slate-400 mt-1">
                              {new Date(item.createdAt).toLocaleString("en-IN", {
                                dateStyle: "medium",
                                timeStyle: "short",
                              })}
                              {item.executionMs > 0 ? ` · ${item.executionMs}ms` : ""}
                              {item.errorCode ? ` · ${item.errorCode}` : ""}
                            </p>
                          </div>

                          {hasDiff && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedId((prev) =>
                                  prev === item.id ? null : item.id
                                )
                              }
                              className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md text-[10px] font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer shrink-0"
                            >
                              <span>Diff</span>
                              {isExpanded ? (
                                <ChevronUp className="w-3 h-3" />
                              ) : (
                                <ChevronDown className="w-3 h-3" />
                              )}
                            </button>
                          )}
                        </div>

                        {isExpanded && hasDiff && (
                          <div className="px-3 pb-3 pt-1 border-t border-slate-100 bg-slate-50/70 space-y-2 text-[11px]">
                            {item.beforeSnapshot && (
                              <div>
                                <p className="font-bold text-slate-500 uppercase text-[9px] mb-1">
                                  Before
                                </p>
                                <pre className="p-2 rounded-lg bg-white border border-slate-200 overflow-x-auto eva-scrollbar text-[10px] text-slate-700">
                                  {JSON.stringify(item.beforeSnapshot, null, 2)}
                                </pre>
                              </div>
                            )}
                            {item.afterSnapshot && (
                              <div>
                                <p className="font-bold text-emerald-700 uppercase text-[9px] mb-1">
                                  After
                                </p>
                                <pre className="p-2 rounded-lg bg-white border border-emerald-200/80 overflow-x-auto eva-scrollbar text-[10px] text-slate-800">
                                  {JSON.stringify(item.afterSnapshot, null, 2)}
                                </pre>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
