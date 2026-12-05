"use client";

import React from "react";
import { Layers, Loader2, CheckCircle2, Pause, Play } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PortionProgressState } from "@/hooks/usePortionedDashboard";

interface PortionedTimeframeBarProps {
  progress: PortionProgressState;
  onSelectPortion: (year: "all" | number) => void;
  onTogglePause: () => void;
}

/**
 * Compact multi-year portion controller shown when "All Time" is selected.
 * Renders progressive streaming feedback and lets users switch cleanly between
 * individual historical year slices and the combined rolled-up view.
 */
export function PortionedTimeframeBar({
  progress,
  onSelectPortion,
  onTogglePause,
}: PortionedTimeframeBarProps) {
  if (!progress.isPortioned || progress.availableYears.length <= 1) {
    return null;
  }

  const {
    availableYears,
    loadedYears,
    selectedPortion,
    currentFetchingYear,
    isStreaming,
    isPaused,
    isComplete,
  } = progress;

  const loadedCount = loadedYears.length;
  const totalCount = availableYears.length;
  const pct = totalCount > 0 ? Math.round((loadedCount / totalCount) * 100) : 100;

  return (
    <div className="bg-white border border-blue-200/80 rounded-2xl p-3 sm:px-4 shadow-2xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 select-none">
      {/* Left: Streaming status & portion control */}
      <div className="flex items-center justify-between lg:justify-start gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <div className="p-1.5 rounded-lg bg-blue-50 text-[#2563EB] shrink-0">
            <Layers className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-bold text-slate-800">
                All-Time Portioned Loader
              </span>
              {isComplete ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/70 text-[10px] font-bold">
                  <CheckCircle2 className="h-3 w-3" />
                  All {totalCount} Years Loaded ({availableYears[availableYears.length - 1]}–{availableYears[0]})
                </span>
              ) : isPaused ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200/70 text-[10px] font-bold">
                  Paused ({loadedCount}/{totalCount} years)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-[#2563EB] border border-blue-200/70 text-[10px] font-bold">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Loading {currentFetchingYear || "portion"} ({loadedCount}/{totalCount} • {pct}%)
                </span>
              )}
            </div>
            <p className="text-[10px] font-medium text-slate-400 truncate mt-0.5">
              {selectedPortion === "all"
                ? "Showing cumulative totals across loaded portions — select any year to isolate."
                : `Isolated view for Year ${selectedPortion} — click "All Combined" to view multi-year totals.`}
            </p>
          </div>
        </div>

        {!isComplete && (
          <button
            type="button"
            onClick={onTogglePause}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-bold text-slate-700 transition-colors cursor-pointer shrink-0"
          >
            {isPaused || !isStreaming ? (
              <>
                <Play className="h-3 w-3 text-[#2563EB]" /> Resume
              </>
            ) : (
              <>
                <Pause className="h-3 w-3 text-slate-600" /> Pause
              </>
            )}
          </button>
        )}
      </div>

      {/* Right: Interactive Year-by-Year Portion Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 lg:pb-0 scrollbar-none">
        <button
          type="button"
          onClick={() => onSelectPortion("all")}
          className={cn(
            "px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer shrink-0 border",
            selectedPortion === "all"
              ? "bg-[#2563EB] text-white border-[#2563EB] shadow-2xs"
              : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900"
          )}
        >
          All Combined
        </button>

        {availableYears.map((yr) => {
          const isLoaded = loadedYears.includes(yr);
          const isActive = selectedPortion === yr;
          const isLoadingNow = currentFetchingYear === yr;
          return (
            <button
              key={yr}
              type="button"
              onClick={() => onSelectPortion(yr)}
              className={cn(
                "px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer shrink-0 border inline-flex items-center gap-1",
                isActive
                  ? "bg-[#2563EB] text-white border-[#2563EB] shadow-2xs"
                  : isLoaded
                  ? "bg-white text-slate-700 border-slate-200 hover:border-blue-300 hover:text-[#2563EB]"
                  : "bg-slate-50/70 text-slate-400 border-slate-200/70 hover:text-slate-700"
              )}
              title={isLoaded ? `View Year ${yr} portion` : `Load Year ${yr} portion`}
            >
              {isLoadingNow && !isActive && <Loader2 className="h-2.5 w-2.5 animate-spin text-[#2563EB]" />}
              <span>{yr}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
