"use client";

import React, { useEffect, useState, useCallback, useRef } from "react";
import { RefreshCw, Printer, Wifi, WifiOff } from "lucide-react";
import {
  checkDesktopPrintBridge,
  loadSavedDesktopPrinterConfig,
  saveDesktopPrinterConfig,
  type DesktopPrintBridgeHealth,
  type PrintEnginePreference,
} from "@/lib/desktop-print";

export interface DesktopPrinterSelection {
  reachable: boolean;
  printerName: string;
  engineMode: PrintEnginePreference;
  dpi: 203 | 300;
}

interface DesktopPrinterBarProps {
  active?: boolean;
  onChange?: (selection: DesktopPrinterSelection) => void;
}

export function DesktopPrinterBar({ active = true, onChange }: DesktopPrinterBarProps) {
  const [health, setHealth] = useState<DesktopPrintBridgeHealth>({ reachable: false, printers: [] });
  const [isChecking, setIsChecking] = useState(false);
  const [printerName, setPrinterName] = useState<string>("");
  const [engineMode, setEngineMode] = useState<PrintEnginePreference>("AUTO");
  const [dpi, setDpi] = useState<203 | 300>(203);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const applyProbeResult = useCallback((res: DesktopPrintBridgeHealth) => {
    setHealth(res);

    const saved = loadSavedDesktopPrinterConfig();
    let resolvedPrinter = saved.preferredPrinterName;
    if (res.reachable) {
      const printerNames = res.printers.map((p) => p.name);
      if (!resolvedPrinter || (printerNames.length > 0 && !printerNames.includes(resolvedPrinter))) {
        resolvedPrinter =
          res.defaultPrinter ||
          res.printers.find((p) => p.isDefault)?.name ||
          res.printers[0]?.name ||
          "";
      }
    }

    const resolvedDpi: 203 | 300 = res.printerDpi === 300 || saved.dpi === 300 ? 300 : 203;
    const resolvedMode: PrintEnginePreference = saved.engineMode || "AUTO";

    setPrinterName(resolvedPrinter);
    setEngineMode(resolvedMode);
    setDpi(resolvedDpi);

    onChangeRef.current?.({
      reachable: res.reachable,
      printerName: resolvedPrinter,
      engineMode: resolvedMode,
      dpi: resolvedDpi,
    });
  }, []);

  const probeBridge = useCallback(async () => {
    setIsChecking(true);
    try {
      const res = await checkDesktopPrintBridge();
      applyProbeResult(res);
    } finally {
      setIsChecking(false);
    }
  }, [applyProbeResult]);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    checkDesktopPrintBridge().then((res) => {
      if (!cancelled) {
        applyProbeResult(res);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [active, applyProbeResult]);

  const handlePrinterSelect = (nextPrinter: string) => {
    setPrinterName(nextPrinter);
    saveDesktopPrinterConfig({ preferredPrinterName: nextPrinter });
    onChangeRef.current?.({ reachable: health.reachable, printerName: nextPrinter, engineMode, dpi });
  };

  const handleEngineSelect = (nextEngine: PrintEnginePreference) => {
    setEngineMode(nextEngine);
    saveDesktopPrinterConfig({ engineMode: nextEngine });
    onChangeRef.current?.({ reachable: health.reachable, printerName, engineMode: nextEngine, dpi });
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-2.5 shadow-2xs space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Printer className="w-3.5 h-3.5 text-[#2563eb] shrink-0" />
          <span className="text-[10px] font-black uppercase tracking-wider text-slate-700 truncate">
            Desktop Print Bridge
          </span>
          {health.reachable ? (
            <span className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 border border-emerald-200 text-[9px] font-extrabold px-1.5 py-0.5 rounded-full">
              <Wifi className="w-2.5 h-2.5" />
              Ready (:47821)
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 bg-amber-50 text-amber-700 border border-amber-200 text-[9px] font-extrabold px-1.5 py-0.5 rounded-full">
              <WifiOff className="w-2.5 h-2.5" />
              Browser / Cloud Mode
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={probeBridge}
          disabled={isChecking}
          className="text-[10px] font-bold text-[#2563eb] hover:text-blue-800 flex items-center gap-1 cursor-pointer disabled:opacity-50"
          title="Re-detect Optical Manager Desktop Assistant printer bridge on 127.0.0.1:47821"
        >
          <RefreshCw className={`w-3 h-3 ${isChecking ? "animate-spin" : ""}`} />
          <span>{isChecking ? "Scanning" : "Detect"}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <select
            value={printerName}
            disabled={!health.reachable || health.printers.length === 0}
            onChange={(e) => handlePrinterSelect(e.target.value)}
            className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 text-[11px] font-bold text-slate-700 outline-none focus:border-[#2563eb] disabled:opacity-60"
            title="Target Windows Printer"
          >
            {health.reachable && health.printers.length > 0 ? (
              health.printers.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.displayName || p.name}
                  {p.isDefault ? " (Default)" : ""}
                </option>
              ))
            ) : (
              <option value="">Open Desktop App for Direct Print</option>
            )}
          </select>
        </div>

        <div>
          <select
            value={engineMode}
            onChange={(e) => handleEngineSelect(e.target.value as PrintEnginePreference)}
            className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 text-[11px] font-bold text-slate-700 outline-none focus:border-[#2563eb]"
            title="Barcode Printing Mode"
          >
            <option value="AUTO">1-Click Silent Exact Print</option>
            <option value="SILENT_HTML">Silent Exact Driver Mode</option>
            <option value="RAW_TSPL">Direct RAW TSPL2 (TSC / TVS)</option>
            <option value="RAW_ZPL">Direct RAW ZPL2 (Zebra)</option>
            <option value="BROWSER">Standard Browser Dialog</option>
          </select>
        </div>
      </div>
    </div>
  );
}
