"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Bell,
  ChevronDown,
  ChevronUp,
  Loader2,
  RefreshCw,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";

export interface EvaInsightItem {
  id: string;
  shopId: string | null;
  insightType: string;
  severity: "info" | "warning" | "critical";
  title: string;
  summary: string;
  suggestedEvaPrompt: string;
  status: string;
  createdAt: string;
}

export interface EvaBriefingPrefsItem {
  enabled: boolean;
  deliverEmail: boolean;
  deliverWhatsapp: boolean;
  recipientEmail: string | null;
  recipientPhone: string | null;
  staleStockDays: number;
  dueAlertThreshold: number;
}

export function EvaInsightsHeaderButton({
  alertCount,
  onClick,
}: {
  alertCount: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50/90 hover:bg-amber-100 border border-amber-200 text-xs font-bold text-amber-800 transition-colors cursor-pointer"
    >
      <Bell className="w-3.5 h-3.5 text-amber-600" />
      <span className="hidden sm:inline">Daily Brief &amp; Alerts</span>
      {alertCount > 0 && (
        <span className="px-1.5 py-0.2 rounded-full bg-rose-600 text-white text-[10px] font-extrabold">
          {alertCount}
        </span>
      )}
    </button>
  );
}

export function EvaPriorityAlertsStrip({
  insights,
  onAskEva,
  onDismiss,
  onOpenDrawer,
}: {
  insights: EvaInsightItem[];
  onAskEva: (prompt: string) => void;
  onDismiss: (id: string) => void;
  onOpenDrawer: () => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const priorityAlerts = insights.filter(
    (i) => i.severity === "critical" || i.severity === "warning"
  );

  if (priorityAlerts.length === 0) return null;

  return (
    <div className="w-full mb-5 rounded-xl border border-amber-200 bg-amber-50/60 text-left overflow-hidden">
      <div className="px-3.5 py-2 flex items-center justify-between gap-2 border-b border-amber-200/70">
        <button
          type="button"
          onClick={() => setCollapsed((p) => !p)}
          className="flex items-center gap-2 text-xs font-bold text-amber-900 cursor-pointer"
        >
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          <span>Today&apos;s Priority Alerts ({priorityAlerts.length})</span>
          {collapsed ? (
            <ChevronDown className="w-3.5 h-3.5 text-amber-700" />
          ) : (
            <ChevronUp className="w-3.5 h-3.5 text-amber-700" />
          )}
        </button>
        <button
          type="button"
          onClick={onOpenDrawer}
          className="text-[11px] font-semibold text-indigo-700 hover:text-indigo-900 cursor-pointer"
        >
          View all &amp; settings
        </button>
      </div>

      {!collapsed && (
        <div className="divide-y divide-amber-200/60">
          {priorityAlerts.slice(0, 3).map((alert) => (
            <div
              key={alert.id}
              className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white/70"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                      alert.severity === "critical"
                        ? "bg-rose-100 text-rose-700"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {alert.severity}
                  </span>
                  <p className="text-xs font-bold text-slate-900 truncate">
                    {alert.title}
                  </p>
                </div>
                <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-1">
                  {alert.summary}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onAskEva(alert.suggestedEvaPrompt)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Ask Eva to resolve</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDismiss(alert.id)}
                  className="px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-600 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function EvaInsightsDrawer({
  open,
  onClose,
  insights,
  isRefreshing,
  onRefresh,
  onDismiss,
  onAskEva,
}: {
  open: boolean;
  onClose: () => void;
  insights: EvaInsightItem[];
  isRefreshing: boolean;
  onRefresh: () => void;
  onDismiss: (id: string) => void;
  onAskEva: (prompt: string) => void;
}) {
  const [tab, setTab] = useState<"alerts" | "settings">("alerts");
  const [prefs, setPrefs] = useState<EvaBriefingPrefsItem | null>(null);
  const [savingPrefs, setSavingPrefs] = useState(false);

  useEffect(() => {
    if (!open || tab !== "settings" || prefs) return;
    void fetch("/api/eva/insights/preferences")
      .then((r) => r.json())
      .then((d) => {
        if (d.preferences) setPrefs(d.preferences);
      })
      .catch(() => {});
  }, [open, tab, prefs]);

  if (!open) return null;

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prefs || savingPrefs) return;
    setSavingPrefs(true);
    try {
      const res = await fetch("/api/eva/insights/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: prefs.enabled,
          deliverEmail: prefs.deliverEmail,
          deliverWhatsapp: prefs.deliverWhatsapp,
          recipientEmail: prefs.recipientEmail?.trim() || null,
          recipientPhone: prefs.recipientPhone?.trim() || null,
          staleStockDays: Number(prefs.staleStockDays) || 90,
          dueAlertThreshold: Number(prefs.dueAlertThreshold) || 5000,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error || "Unable to save briefing settings.");
        return;
      }
      setPrefs(json.preferences);
      toast.success("Briefing preferences saved.");
    } finally {
      setSavingPrefs(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
        onClick={onClose}
      />
      <div className="relative z-10 w-full max-w-md bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-amber-600" />
            <h2 className="text-sm font-bold text-slate-900">
              Daily Brief &amp; Proactive Alerts
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-2 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTab("alerts")}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                tab === "alerts"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-600 hover:bg-slate-200/70"
              }`}
            >
              Alerts ({insights.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("settings")}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                tab === "settings"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-600 hover:bg-slate-200/70"
              }`}
            >
              <Settings className="w-3 h-3" />
              <span>Briefing Settings</span>
            </button>
          </div>

          {tab === "alerts" && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-700 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3 h-3 ${isRefreshing ? "animate-spin" : ""}`}
              />
              <span>{isRefreshing ? "Scanning..." : "Refresh"}</span>
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {tab === "alerts" ? (
            insights.length === 0 ? (
              <div className="text-center py-10 space-y-2">
                <p className="text-xs font-semibold text-slate-700">
                  No active alerts yet.
                </p>
                <p className="text-[11px] text-slate-500">
                  Click Refresh to scan branches for overdue lab orders, low stock, dues, and yesterday&apos;s briefing.
                </p>
              </div>
            ) : (
              insights.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-slate-200 bg-white p-3 space-y-2 shadow-2xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase shrink-0 ${
                          item.severity === "critical"
                            ? "bg-rose-100 text-rose-700"
                            : item.severity === "warning"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-indigo-100 text-indigo-700"
                        }`}
                      >
                        {item.severity}
                      </span>
                      <p className="text-xs font-bold text-slate-900 truncate">
                        {item.title}
                      </p>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    {item.summary}
                  </p>
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onDismiss(item.id)}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      Dismiss
                    </button>
                    <button
                      type="button"
                      onClick={() => onAskEva(item.suggestedEvaPrompt)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Ask Eva to resolve</span>
                    </button>
                  </div>
                </div>
              ))
            )
          ) : !prefs ? (
            <div className="flex items-center justify-center py-10 text-xs text-slate-500 gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
              <span>Loading preferences...</span>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSavePrefs(e)} className="space-y-3 text-xs">
              <label className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
                <span className="font-semibold text-slate-800">
                  Enable Daily Briefing &amp; Alerts
                </span>
                <input
                  type="checkbox"
                  checked={prefs.enabled}
                  onChange={(e) => setPrefs({ ...prefs, enabled: e.target.checked })}
                />
              </label>

              <label className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
                <span className="font-semibold text-slate-800">Deliver via Email</span>
                <input
                  type="checkbox"
                  checked={prefs.deliverEmail}
                  onChange={(e) =>
                    setPrefs({ ...prefs, deliverEmail: e.target.checked })
                  }
                />
              </label>

              {prefs.deliverEmail && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Recipient Email
                  </label>
                  <input
                    type="email"
                    value={prefs.recipientEmail || ""}
                    onChange={(e) =>
                      setPrefs({ ...prefs, recipientEmail: e.target.value })
                    }
                    placeholder="owner@clinic.com"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                  />
                </div>
              )}

              <label className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
                <span className="font-semibold text-slate-800">
                  Deliver via WhatsApp
                </span>
                <input
                  type="checkbox"
                  checked={prefs.deliverWhatsapp}
                  onChange={(e) =>
                    setPrefs({ ...prefs, deliverWhatsapp: e.target.checked })
                  }
                />
              </label>

              {prefs.deliverWhatsapp && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Recipient WhatsApp Number
                  </label>
                  <input
                    type="tel"
                    value={prefs.recipientPhone || ""}
                    onChange={(e) =>
                      setPrefs({ ...prefs, recipientPhone: e.target.value })
                    }
                    placeholder="+919876543210"
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Stale Stock Days
                  </label>
                  <input
                    type="number"
                    min={7}
                    max={365}
                    value={prefs.staleStockDays}
                    onChange={(e) =>
                      setPrefs({
                        ...prefs,
                        staleStockDays: Number(e.target.value) || 90,
                      })
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Due Alert Threshold (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={prefs.dueAlertThreshold}
                    onChange={(e) =>
                      setPrefs({
                        ...prefs,
                        dueAlertThreshold: Number(e.target.value) || 5000,
                      })
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingPrefs}
                className="w-full py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {savingPrefs ? "Saving..." : "Save Preferences"}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
