"use client";

import React, { useEffect, useState, useTransition } from "react";
import {
  Barcode,
  Building2,
  Store,
  Save,
  Loader2,
  RotateCcw,
  Sparkles,
  CheckCircle2,
  ChevronDown,
  Info,
} from "lucide-react";
import { toast } from "sonner";
import {
  getBarcodeSeriesOverviewAction,
  saveBarcodeSeriesSettingsAction,
  resetShopBarcodeSeriesOverrideAction,
} from "@/actions/barcode-series.actions";
import type { BarcodeSeriesOverview } from "@/services/barcode-series.service";
import {
  BARCODE_CATEGORIES,
  DEFAULT_BARCODE_SERIES_CONFIG,
  formatBarcodeCode,
  formatShopDisplayLabel,
  mergeBarcodeSeriesConfig,
  sanitizeCodeAffix,
  type BarcodeCategoryKey,
  type BarcodeSeriesConfig,
} from "@/utils/barcode-series";

interface BarcodeSeriesSettingsProps {
  /** If lockedShopId is passed (e.g. Shop Manager settings), restricts selector to that store */
  lockedShopId?: string;
  onSaved?: () => void;
}

export function BarcodeSeriesSettings({ lockedShopId, onSaved }: BarcodeSeriesSettingsProps) {
  const [isLoading, setIsLoading] = useState(true);
  const [isPending, startTransition] = useTransition();
  const [overview, setOverview] = useState<BarcodeSeriesOverview | null>(null);
  const [selectedScope, setSelectedScope] = useState<string>(lockedShopId || "org");
  const [draft, setDraft] = useState<BarcodeSeriesConfig>(DEFAULT_BARCODE_SERIES_CONFIG);
  const [isDirty, setIsDirty] = useState(false);

  const loadData = async (preserveScope?: string) => {
    setIsLoading(true);
    try {
      const res = await getBarcodeSeriesOverviewAction();
      if (!res.success || !res.data) {
        toast.error(res.error || "Failed to load barcode series settings.");
        return;
      }
      setOverview(res.data);
      const targetScope = preserveScope || lockedShopId || "org";
      setSelectedScope(targetScope);
      if (targetScope === "org") {
        setDraft(mergeBarcodeSeriesConfig(res.data.orgConfig));
      } else {
        const shop = res.data.shops.find((s) => s.id === targetScope);
        setDraft(mergeBarcodeSeriesConfig(shop?.config || res.data.orgConfig));
      }
      setIsDirty(false);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData(lockedShopId || "org");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockedShopId]);

  const handleScopeChange = (nextScope: string) => {
    if (!overview) return;
    setSelectedScope(nextScope);
    if (nextScope === "org") {
      setDraft(mergeBarcodeSeriesConfig(overview.orgConfig));
    } else {
      const shop = overview.shops.find((s) => s.id === nextScope);
      setDraft(mergeBarcodeSeriesConfig(shop?.config || overview.orgConfig));
    }
    setIsDirty(false);
  };

  const selectedShop = overview?.shops.find((s) => s.id === selectedScope) || null;
  const isStoreOverride = selectedScope !== "org" && Boolean(selectedShop?.hasOverride);

  const updateDraft = (updater: (prev: BarcodeSeriesConfig) => BarcodeSeriesConfig) => {
    setDraft((prev) => updater(prev));
    setIsDirty(true);
  };

  const updateCategoryRule = (
    catKey: BarcodeCategoryKey,
    patch: Partial<BarcodeSeriesConfig["categories"][BarcodeCategoryKey]>
  ) => {
    updateDraft((prev) => ({
      ...prev,
      categories: {
        ...prev.categories,
        [catKey]: {
          ...prev.categories[catKey],
          ...patch,
        },
      },
    }));
  };

  const handleApplyGlobalSuffix = () => {
    const clean = sanitizeCodeAffix(draft.defaultSuffix, 6);
    updateDraft((prev) => {
      const nextCats = { ...prev.categories };
      for (const meta of BARCODE_CATEGORIES) {
        nextCats[meta.key] = { ...nextCats[meta.key], suffix: clean };
      }
      return { ...prev, defaultSuffix: clean, categories: nextCats };
    });
    toast.info(clean ? `Applied suffix "${clean}" to all categories.` : "Cleared suffix across all categories.");
  };

  const handleApplyGlobalPadding = (pad: number) => {
    const safePad = Math.min(8, Math.max(2, pad));
    updateDraft((prev) => {
      const nextCats = { ...prev.categories };
      for (const meta of BARCODE_CATEGORIES) {
        nextCats[meta.key] = { ...nextCats[meta.key], paddingDigits: safePad };
      }
      return { ...prev, paddingDigits: safePad, categories: nextCats };
    });
  };

  const handleSave = () => {
    startTransition(async () => {
      const res = await saveBarcodeSeriesSettingsAction({
        shopId: selectedScope,
        config: draft,
      });
      if (res.success) {
        toast.success(res.message);
        await loadData(selectedScope);
        onSaved?.();
      } else {
        toast.error(res.message || "Failed to save barcode series.");
      }
    });
  };

  const handleResetOverride = () => {
    if (selectedScope === "org") return;
    startTransition(async () => {
      const res = await resetShopBarcodeSeriesOverrideAction(selectedScope);
      if (res.success) {
        toast.success(res.message);
        await loadData(selectedScope);
        onSaved?.();
      } else {
        toast.error(res.message);
      }
    });
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12 text-slate-500 text-xs font-semibold gap-2">
        <Loader2 className="h-4 w-4 animate-spin text-[#2563eb]" />
        <span>Loading Barcode &amp; Product Code series...</span>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Scope Switcher Bar */}
      <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Apply Barcode Series To
            </label>
            {selectedScope === "org" ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-[#2563eb] border border-blue-200">
                <Building2 className="h-3 w-3" />
                Organization Default
              </span>
            ) : isStoreOverride ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                <Store className="h-3 w-3" />
                Custom Store Override
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                <CheckCircle2 className="h-3 w-3" />
                Inheriting Org Default
              </span>
            )}
          </div>

          {!lockedShopId ? (
            <div className="relative max-w-md">
              <Store className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
              <select
                value={selectedScope}
                onChange={(e) => handleScopeChange(e.target.value)}
                className="w-full h-9 pl-8 pr-8 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-[#2563eb] appearance-none cursor-pointer"
              >
                <option value="org">Whole Organization (Default for All Stores)</option>
                {overview?.shops.map((shop) => (
                  <option key={shop.id} value={shop.id}>
                    {formatShopDisplayLabel(shop)} {shop.hasOverride ? " • Custom" : ""}
                  </option>
                ))}
              </select>
              <ChevronDown className="h-3.5 w-3.5 text-slate-400 absolute right-2.5 top-2.5 pointer-events-none" />
            </div>
          ) : (
            <p className="text-xs font-bold text-slate-800">
              {selectedShop ? formatShopDisplayLabel(selectedShop) : "Current Store"}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isStoreOverride && (
            <button
              type="button"
              disabled={isPending}
              onClick={handleResetOverride}
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset to Org Default
            </button>
          )}
          <button
            type="button"
            disabled={isPending}
            onClick={handleSave}
            className="h-9 px-4 rounded-lg bg-[#2563eb] hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
          >
            {isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            {isDirty ? "Save Changes" : "Save Series"}
          </button>
        </div>
      </div>

      {/* Global Controls & Quick Suffix Setter */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 p-3.5 bg-white rounded-xl border border-slate-200">
        <div className="md:col-span-3 space-y-1">
          <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Series Mode
          </label>
          <select
            value={draft.mode}
            onChange={(e) =>
              updateDraft((prev) => ({
                ...prev,
                mode: e.target.value === "global" ? "global" : "category",
              }))
            }
            className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-800 bg-slate-50 focus:bg-white focus:border-[#2563eb] outline-none cursor-pointer"
          >
            <option value="category">Category-Wise (FR, SG, CL, GL…)</option>
            <option value="global">Single Global Series</option>
          </select>
        </div>

        <div className="md:col-span-3 space-y-1">
          <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Store / Default Suffix
          </label>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={draft.defaultSuffix}
              maxLength={6}
              placeholder="e.g. Z, S, A"
              onChange={(e) =>
                updateDraft((prev) => ({
                  ...prev,
                  defaultSuffix: sanitizeCodeAffix(e.target.value, 6),
                }))
              }
              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-mono font-bold text-slate-900 bg-slate-50 focus:bg-white focus:border-[#2563eb] outline-none uppercase"
            />
            <button
              type="button"
              onClick={handleApplyGlobalSuffix}
              title="Apply this suffix to all categories below"
              className="h-9 px-2.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#2563eb] border border-blue-200 text-[10px] font-bold whitespace-nowrap cursor-pointer"
            >
              Apply All
            </button>
          </div>
        </div>

        <div className="md:col-span-2 space-y-1">
          <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Separator
          </label>
          <select
            value={draft.separator}
            onChange={(e) => {
              const sep = e.target.value;
              updateDraft((prev) => {
                const nextCats = { ...prev.categories };
                for (const meta of BARCODE_CATEGORIES) {
                  nextCats[meta.key] = { ...nextCats[meta.key], separator: sep };
                }
                return { ...prev, separator: sep, categories: nextCats };
              });
            }}
            className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-800 bg-slate-50 focus:bg-white focus:border-[#2563eb] outline-none cursor-pointer"
          >
            <option value="">None (FR00001Z)</option>
            <option value="-">Dash (FR-00001-Z)</option>
            <option value="/">Slash (FR/00001/Z)</option>
          </select>
        </div>

        <div className="md:col-span-2 space-y-1">
          <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Digits (Padding)
          </label>
          <select
            value={draft.paddingDigits}
            onChange={(e) => handleApplyGlobalPadding(Number(e.target.value))}
            className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-800 bg-slate-50 focus:bg-white focus:border-[#2563eb] outline-none cursor-pointer"
          >
            {[3, 4, 5, 6, 7].map((d) => (
              <option key={d} value={d}>
                {d} digits ({String(1).padStart(d, "0")})
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2 flex flex-col justify-end">
          <label className="flex items-center gap-2 h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={draft.autoFillOnBlank}
              onChange={(e) =>
                updateDraft((prev) => ({ ...prev, autoFillOnBlank: e.target.checked }))
              }
              className="rounded border-slate-300 text-[#2563eb] focus:ring-blue-500"
            />
            <span className="text-[11px] font-bold text-slate-700 leading-tight">
              Auto-fill blank
            </span>
          </label>
        </div>
      </div>

      {/* Category-Wise or Global Series Table */}
      {draft.mode === "global" ? (
        <div className="p-4 bg-white rounded-xl border border-slate-200 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-slate-500">Prefix</label>
              <input
                type="text"
                maxLength={8}
                value={draft.defaultPrefix}
                onChange={(e) =>
                  updateDraft((prev) => ({ ...prev, defaultPrefix: sanitizeCodeAffix(e.target.value, 8) }))
                }
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 font-mono text-xs font-bold uppercase"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-slate-500">Suffix</label>
              <input
                type="text"
                maxLength={6}
                value={draft.defaultSuffix}
                onChange={(e) =>
                  updateDraft((prev) => ({ ...prev, defaultSuffix: sanitizeCodeAffix(e.target.value, 6) }))
                }
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 font-mono text-xs font-bold uppercase"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-slate-500">Next Number</label>
              <input
                type="number"
                min={1}
                inputMode="numeric"
                value={draft.nextNumber}
                onChange={(e) =>
                  updateDraft((prev) => ({
                    ...prev,
                    nextNumber: Math.max(1, parseInt(e.target.value || "1", 10) || 1),
                  }))
                }
                className="w-full h-9 px-2.5 rounded-lg border border-slate-200 font-mono text-xs font-bold"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-slate-500">Live Preview</label>
              <div className="h-9 px-3 rounded-lg bg-blue-50 border border-blue-200 flex items-center gap-1.5">
                <Barcode className="h-3.5 w-3.5 text-[#2563eb] shrink-0" />
                <span className="font-mono text-xs font-extrabold text-[#2563eb] truncate">
                  {formatBarcodeCode(
                    {
                      prefix: draft.defaultPrefix,
                      suffix: draft.defaultSuffix,
                      separator: draft.separator,
                      paddingDigits: draft.paddingDigits,
                    },
                    draft.nextNumber
                  )}
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                <th className="py-2.5 px-3.5">Category</th>
                <th className="py-2.5 px-3">Prefix</th>
                <th className="py-2.5 px-3">Suffix</th>
                <th className="py-2.5 px-3">Digits</th>
                <th className="py-2.5 px-3">Next #</th>
                <th className="py-2.5 px-3.5 text-right">Live Preview</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {BARCODE_CATEGORIES.map((meta) => {
                const rule = draft.categories[meta.key];
                const preview = formatBarcodeCode(rule, rule.nextNumber);
                return (
                  <tr key={meta.key} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-2 px-3.5">
                      <span className="text-xs font-bold text-slate-800">{meta.label}</span>
                      <span className="block text-[10px] font-mono text-slate-400">{meta.key}</span>
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        maxLength={8}
                        value={rule.prefix}
                        onChange={(e) =>
                          updateCategoryRule(meta.key, {
                            prefix: sanitizeCodeAffix(e.target.value, 8),
                          })
                        }
                        className="w-20 h-8 px-2 rounded-md border border-slate-200 font-mono text-xs font-bold text-slate-900 uppercase focus:border-[#2563eb] outline-none"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        maxLength={6}
                        value={rule.suffix}
                        placeholder="—"
                        onChange={(e) =>
                          updateCategoryRule(meta.key, {
                            suffix: sanitizeCodeAffix(e.target.value, 6),
                          })
                        }
                        className="w-16 h-8 px-2 rounded-md border border-slate-200 font-mono text-xs font-bold text-slate-900 uppercase focus:border-[#2563eb] outline-none"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="number"
                        min={2}
                        max={8}
                        inputMode="numeric"
                        value={rule.paddingDigits}
                        onChange={(e) =>
                          updateCategoryRule(meta.key, {
                            paddingDigits: Math.min(8, Math.max(2, parseInt(e.target.value || "5", 10) || 5)),
                          })
                        }
                        className="w-14 h-8 px-2 rounded-md border border-slate-200 font-mono text-xs font-bold text-slate-900 focus:border-[#2563eb] outline-none"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="number"
                        min={1}
                        inputMode="numeric"
                        value={rule.nextNumber}
                        onChange={(e) =>
                          updateCategoryRule(meta.key, {
                            nextNumber: Math.max(1, parseInt(e.target.value || "1", 10) || 1),
                          })
                        }
                        className="w-24 h-8 px-2 rounded-md border border-slate-200 font-mono text-xs font-bold text-slate-900 focus:border-[#2563eb] outline-none"
                      />
                    </td>
                    <td className="py-2 px-3.5 text-right">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-50 border border-blue-200 font-mono text-xs font-extrabold text-[#2563eb]">
                        <Sparkles className="h-3 w-3" />
                        {preview}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Helper Callout */}
      <div className="flex items-start gap-2.5 p-3 rounded-xl bg-blue-50/70 border border-blue-200/70 text-[11px] text-blue-900">
        <Info className="h-4 w-4 text-[#2563eb] shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          During <strong>Add Purchase</strong> or <strong>Product Import</strong>, the{" "}
          <strong>Product Code</strong> column is <strong>optional</strong>. Staff can enter a custom
          code manually or leave it blank — blank codes are automatically allocated using this
          series with live collision checking against existing inventory.
        </p>
      </div>
    </div>
  );
}
