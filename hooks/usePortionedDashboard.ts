"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import type { DashboardData } from "@/services/dashboard.service";
import {
  mergeDashboardPortions,
  applyDistinctRollup,
  buildSingleYearDashboardData,
  type DashboardYearPortionData,
  type DashboardDistinctRollup,
} from "@/lib/dashboard-portions";

interface UsePortionedDashboardOptions {
  initialData: DashboardData;
  shopId: string;
  timeframe: string;
}

function extractInitialYearPortion(
  data: DashboardData,
  year: number
): DashboardYearPortionData {
  return {
    year,
    periodLabel: `Year ${year}`,
    revenue: Number(data.kpis?.revenue || 0),
    collections: Number(data.kpis?.collections || 0),
    accountsReceivable: Number(data.kpis?.pendingPayments || 0),
    salesInvoicesCount: Number(data.kpis?.totalOrdersCount || 0),
    paidInvoicesCount: Number(data.kpis?.paidInvoicesCount || 0),
    activeCustomersCount: Number(data.opticalKPIs?.activeCustomersCount || 0),
    revenueChart: data.revenueChart || [],
    deliveryCounts: data.deliveryCounts || {
      onTimeCount: 0,
      delayedCount: 0,
      cancelledCount: 0,
    },
    deliveryPerformance: data.deliveryPerformance || {
      onTime: 100,
      delayed: 0,
      cancelled: 0,
    },
    customerBifurcation: data.customerBifurcation || {
      onlyFrame: 0,
      onlyFramePercent: 0,
      onlyLens: 0,
      onlyLensPercent: 0,
      bothFrameAndLens: 0,
      bothFrameAndLensPercent: 0,
      totalCustomers: 0,
    },
    returnRate: data.returnRate || {
      totalSales: 0,
      returnedItems: 0,
      returnRatePercent: 0,
    },
    salesBifurcation: data.salesBifurcation || {
      totalSalesAmount: 0,
      byLenses: { slices: [], total: 0 },
      byFrames: { slices: [], total: 0 },
      byBrands: { slices: [], total: 0 },
      byGender: { slices: [], total: 0 },
      byAge: { slices: [], total: 0 },
    },
    retentionRate: data.retentionRate || {
      totalCustomers: 0,
      returningCustomers: 0,
      retentionRatePercent: 0,
    },
    categorySales: data.categorySales || [],
    topSKUs: data.topSKUs || [],
    topCustomers: data.topCustomers || [],
  };
}

export interface PortionProgressState {
  isPortioned: boolean;
  availableYears: number[];
  loadedYears: number[];
  selectedPortion: "all" | number;
  currentFetchingYear: number | null;
  isStreaming: boolean;
  isPaused: boolean;
  isComplete: boolean;
}

/**
 * Progressively hydrates multi-year "All Time" dashboards in disjoint calendar-year
 * portions without blocking initial SSR or saturating database connection pools.
 */
export function usePortionedDashboard({
  initialData,
  shopId,
  timeframe,
}: UsePortionedDashboardOptions) {
  const [displayData, setDisplayData] = useState<DashboardData>(initialData);
  const [selectedPortion, setSelectedPortion] = useState<"all" | number>("all");
  const [isPaused, setIsPaused] = useState(false);
  const [currentFetchingYear, setCurrentFetchingYear] = useState<number | null>(null);
  const [loadedYears, setLoadedYears] = useState<number[]>(
    initialData?.allTimeMeta?.loadedYears || []
  );

  const accumulatedRef = useRef<DashboardData>(initialData);
  const yearCacheRef = useRef<Map<number, DashboardYearPortionData>>(new Map());
  const distinctRollupRef = useRef<DashboardDistinctRollup | null>(null);
  const selectedPortionRef = useRef<"all" | number>("all");
  const isPausedRef = useRef(false);

  const meta = initialData?.allTimeMeta;
  const availableYears = meta?.availableYears || [];
  const isPortioned = timeframe === "all" && Boolean(meta?.isPortioned) && availableYears.length > 1;

  // Reset state whenever SSR props (shopId, timeframe, or server refresh) change
  useEffect(() => {
    accumulatedRef.current = initialData;
    yearCacheRef.current = new Map();
    distinctRollupRef.current = null;
    selectedPortionRef.current = "all";
    setSelectedPortion("all");
    setIsPaused(false);
    isPausedRef.current = false;
    setCurrentFetchingYear(null);
    setDisplayData(initialData);

    const initLoaded = initialData?.allTimeMeta?.loadedYears || [];
    setLoadedYears(initLoaded);
    if (initLoaded.length > 0 && initialData?.allTimeMeta?.isPortioned) {
      const latestY = initLoaded[0];
      yearCacheRef.current.set(latestY, extractInitialYearPortion(initialData, latestY));
    }
  }, [initialData, shopId, timeframe]);

  // Progressive background streamer for remaining year portions
  useEffect(() => {
    if (!isPortioned || isPaused) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;

    const controller = new AbortController();
    let active = true;

    async function streamRemainingPortions() {
      const remaining = availableYears.filter((y) => !yearCacheRef.current.has(y));

      for (const yr of remaining) {
        if (!active || controller.signal.aborted || isPausedRef.current) return;
        setCurrentFetchingYear(yr);
        try {
          const qs = new URLSearchParams({
            shopId: shopId || "all",
            mode: "year",
            year: String(yr),
          });
          const res = await fetch(`/api/dashboard/portion?${qs.toString()}`, {
            signal: controller.signal,
          });
          if (!res.ok) continue;
          const json = await res.json();
          if (!active || controller.signal.aborted || !json?.portion) continue;

          const portion: DashboardYearPortionData = json.portion;
          yearCacheRef.current.set(yr, portion);

          const nextLoaded = Array.from(yearCacheRef.current.keys()).sort((a, b) => b - a);
          setLoadedYears(nextLoaded);

          const nextAccumulated = mergeDashboardPortions(
            accumulatedRef.current,
            portion,
            nextLoaded,
            availableYears
          );
          accumulatedRef.current = nextAccumulated;

          if (selectedPortionRef.current === "all") {
            setDisplayData(nextAccumulated);
          }
        } catch (err: any) {
          if (err?.name === "AbortError") return;
        }
      }

      // Apply exact cross-year distinct rollup once all years finish streaming
      if (
        active &&
        !controller.signal.aborted &&
        !distinctRollupRef.current &&
        availableYears.every((y) => yearCacheRef.current.has(y))
      ) {
        try {
          const qs = new URLSearchParams({
            shopId: shopId || "all",
            mode: "distinct-rollup",
          });
          const res = await fetch(`/api/dashboard/portion?${qs.toString()}`, {
            signal: controller.signal,
          });
          if (res.ok) {
            const json = await res.json();
            if (active && !controller.signal.aborted && json?.rollup) {
              distinctRollupRef.current = json.rollup;
              accumulatedRef.current = applyDistinctRollup(accumulatedRef.current, json.rollup);
              if (selectedPortionRef.current === "all") {
                setDisplayData(accumulatedRef.current);
              }
            }
          }
        } catch (err: any) {
          if (err?.name === "AbortError") return;
        }
      }

      if (active && !controller.signal.aborted) {
        setCurrentFetchingYear(null);
      }
    }

    streamRemainingPortions();

    return () => {
      active = false;
      controller.abort();
    };
  }, [isPortioned, isPaused, shopId, availableYears]);

  const selectPortion = useCallback(
    async (target: "all" | number) => {
      selectedPortionRef.current = target;
      setSelectedPortion(target);

      if (target === "all") {
        setDisplayData(accumulatedRef.current);
        return;
      }

      const cachedYear = yearCacheRef.current.get(target);
      if (cachedYear) {
        const currentLoaded = Array.from(yearCacheRef.current.keys()).sort((a, b) => b - a);
        setDisplayData(
          buildSingleYearDashboardData(
            accumulatedRef.current,
            cachedYear,
            availableYears,
            currentLoaded
          )
        );
        return;
      }

      // Fetch selected year on demand immediately if not yet streamed
      setCurrentFetchingYear(target);
      try {
        const qs = new URLSearchParams({
          shopId: shopId || "all",
          mode: "year",
          year: String(target),
        });
        const res = await fetch(`/api/dashboard/portion?${qs.toString()}`);
        if (!res.ok) return;
        const json = await res.json();
        if (json?.portion && selectedPortionRef.current === target) {
          const portion: DashboardYearPortionData = json.portion;
          const hadAlready = yearCacheRef.current.has(target);
          yearCacheRef.current.set(target, portion);
          const nextLoaded = Array.from(yearCacheRef.current.keys()).sort((a, b) => b - a);
          setLoadedYears(nextLoaded);
          if (!hadAlready) {
            accumulatedRef.current = mergeDashboardPortions(
              accumulatedRef.current,
              portion,
              nextLoaded,
              availableYears
            );
          }
          setDisplayData(
            buildSingleYearDashboardData(
              accumulatedRef.current,
              portion,
              availableYears,
              nextLoaded
            )
          );
        }
      } finally {
        setCurrentFetchingYear(null);
      }
    },
    [availableYears, shopId]
  );

  const togglePause = useCallback(() => {
    setIsPaused((prev) => {
      const next = !prev;
      isPausedRef.current = next;
      return next;
    });
  }, []);

  const isComplete =
    !isPortioned ||
    (availableYears.length > 0 && availableYears.every((y) => loadedYears.includes(y)));

  const progress: PortionProgressState = {
    isPortioned,
    availableYears,
    loadedYears,
    selectedPortion,
    currentFetchingYear,
    isStreaming: isPortioned && !isComplete && !isPaused,
    isPaused,
    isComplete,
  };

  return {
    data: displayData,
    progress,
    selectPortion,
    togglePause,
  };
}
