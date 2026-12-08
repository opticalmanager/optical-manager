"use client";

import {
  BarcodeItem,
  DGumFlapConfig,
  LabelSpec,
  PaperSize,
  generateBulkOpticalTagsTSPL,
  generateBulkOpticalTagsZPL,
  printBarcodeDocument,
  resolvePrintPageDimensionsMm,
} from "@/utils/barcode.utils";
import { dispatchDesktopPrintJobAction } from "@/actions/desktop-wa.actions";

export const DESKTOP_PRINT_BRIDGE_URL = "http://127.0.0.1:47821";
const DESKTOP_PRINT_STORAGE_KEY = "om_desktop_printer_v1";

export type PrintEnginePreference =
  | "AUTO"
  | "SILENT_HTML"
  | "RAW_TSPL"
  | "RAW_ZPL"
  | "BROWSER";

export interface WindowsPrinterInfo {
  name: string;
  displayName: string;
  description?: string;
  status?: number;
  isDefault?: boolean;
  driverName?: string;
}

export interface DesktopPrintBridgeHealth {
  reachable: boolean;
  appVersion?: string;
  defaultPrinter?: string;
  printerEngineMode?: string;
  printerDpi?: number;
  printersCount?: number;
  printers: WindowsPrinterInfo[];
  shopId?: string | null;
  shopName?: string | null;
}

export interface SavedDesktopPrinterConfig {
  preferredPrinterName: string;
  engineMode: PrintEnginePreference;
  dpi: 203 | 300;
}

export function loadSavedDesktopPrinterConfig(): SavedDesktopPrinterConfig {
  if (typeof window === "undefined") {
    return { preferredPrinterName: "", engineMode: "AUTO", dpi: 203 };
  }
  try {
    const raw = localStorage.getItem(DESKTOP_PRINT_STORAGE_KEY);
    if (!raw) return { preferredPrinterName: "", engineMode: "AUTO", dpi: 203 };
    const parsed = JSON.parse(raw) as Partial<SavedDesktopPrinterConfig>;
    return {
      preferredPrinterName: parsed.preferredPrinterName || "",
      engineMode: parsed.engineMode || "AUTO",
      dpi: parsed.dpi === 300 ? 300 : 203,
    };
  } catch {
    return { preferredPrinterName: "", engineMode: "AUTO", dpi: 203 };
  }
}

export function saveDesktopPrinterConfig(partial: Partial<SavedDesktopPrinterConfig>): void {
  if (typeof window === "undefined") return;
  try {
    const current = loadSavedDesktopPrinterConfig();
    localStorage.setItem(DESKTOP_PRINT_STORAGE_KEY, JSON.stringify({ ...current, ...partial }));
  } catch {}
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 800): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function checkDesktopPrintBridge(): Promise<DesktopPrintBridgeHealth> {
  if (typeof window === "undefined") {
    return { reachable: false, printers: [] };
  }

  try {
    const healthRes = await fetchWithTimeout(`${DESKTOP_PRINT_BRIDGE_URL}/health`, { method: "GET" }, 900);
    if (!healthRes.ok) {
      return { reachable: false, printers: [] };
    }
    const healthData = await healthRes.json();
    if (!healthData?.ok || healthData?.service !== "optical-manager-print-bridge") {
      return { reachable: false, printers: [] };
    }

    let printers: WindowsPrinterInfo[] = [];
    try {
      const printersRes = await fetchWithTimeout(`${DESKTOP_PRINT_BRIDGE_URL}/printers`, { method: "GET" }, 1500);
      if (printersRes.ok) {
        const printersJson = await printersRes.json();
        if (Array.isArray(printersJson?.printers)) {
          printers = printersJson.printers;
        }
      }
    } catch {}

    return {
      reachable: true,
      appVersion: healthData.appVersion,
      defaultPrinter: healthData.defaultPrinter || "",
      printerEngineMode: healthData.printerEngineMode || "AUTO",
      printerDpi: healthData.printerDpi === 300 ? 300 : 203,
      printersCount: healthData.printersCount ?? printers.length,
      printers,
      shopId: healthData.shopId || null,
      shopName: healthData.shopName || null,
    };
  } catch {
    return { reachable: false, printers: [] };
  }
}

export interface DispatchBarcodePrintParams {
  html: string;
  spec: LabelSpec;
  paperSize: PaperSize;
  dGumConfig?: DGumFlapConfig;
  items: Array<{ item: BarcodeItem; quantity: number }>;
  shopName?: string;
  customHeader?: string;
  currencySymbol?: string;
  isGaplessContinuous?: boolean;
  ribbonInstalled?: boolean;
  showBrand?: boolean;
  showItemName?: boolean;
  showPrice?: boolean;
  showSKU?: boolean;
  showBarcodeText?: boolean;
  printerName?: string;
  engineMode?: PrintEnginePreference;
  dpi?: 203 | 300;
  rotation?: 0 | 180;
  layoutStyle?: "standard" | "precision-optics";
  allowCloudRelay?: boolean;
}

export interface DispatchBarcodePrintResult {
  success: boolean;
  via: "desktop-local" | "desktop-cloud" | "browser";
  printerName?: string;
  engineUsed?: string;
  message?: string;
}

export async function dispatchBarcodePrintJob(
  params: DispatchBarcodePrintParams
): Promise<DispatchBarcodePrintResult> {
  const saved = loadSavedDesktopPrinterConfig();
  const engineMode: PrintEnginePreference = params.engineMode || saved.engineMode || "AUTO";
  const printerName = params.printerName ?? saved.preferredPrinterName ?? "";
  const dpi: 203 | 300 = params.dpi === 300 || saved.dpi === 300 ? 300 : 203;
  const totalLabels = params.items.reduce((sum, entry) => sum + Math.max(1, entry.quantity || 1), 0);

  if (engineMode === "BROWSER") {
    printBarcodeDocument(params.html);
    return {
      success: true,
      via: "browser",
      engineUsed: "BROWSER",
      message: "Opened browser print dialog.",
    };
  }

  const pageSizeMm = resolvePrintPageDimensionsMm(params.spec, params.paperSize, params.dGumConfig);

  // Pre-build thermal command streams for continuous roll jobs so Desktop Engine can choose RAW TSPL/ZPL or Silent HTML
  const thermalOptions = {
    spec: params.spec,
    dGumConfig: params.dGumConfig,
    dpi,
    rotation: params.rotation ?? 180,
    layoutStyle: params.layoutStyle,
    shopName: params.shopName,
    customHeader: params.customHeader,
    isGaplessContinuous: params.isGaplessContinuous,
    ribbonInstalled: params.ribbonInstalled,
    currencySymbol: params.currencySymbol,
    showBrand: params.showBrand,
    showItemName: params.showItemName,
    showPrice: params.showPrice,
    showSKU: params.showSKU,
    showBarcodeText: params.showBarcodeText,
  };

  const tsplData =
    params.paperSize === "continuous" ? generateBulkOpticalTagsTSPL(params.items, thermalOptions) : "";
  const zplData =
    params.paperSize === "continuous" ? generateBulkOpticalTagsZPL(params.items, thermalOptions) : "";

  const isTscContinuous =
    params.paperSize === "continuous" &&
    /tsc/i.test(printerName || "");

  const resolvedDesktopMode =
    params.paperSize !== "continuous"
      ? "SILENT_HTML"
      : engineMode === "AUTO"
      ? params.layoutStyle === "precision-optics" && isTscContinuous
        ? "RAW_TSPL"
        : "SILENT_HTML"
      : engineMode;

  const requestPayload = {
    printerName,
    mode: resolvedDesktopMode,
    rawData: resolvedDesktopMode === "RAW_ZPL" ? zplData : tsplData,
    tsplData,
    zplData,
    html: params.html,
    paperSize: params.paperSize,
    pageSizeMm,
    copies: 1,
    preset: params.spec.displayName || params.spec.id,
    labelCount: Math.max(1, totalLabels),
  };

  // 1. Primary path: Direct Loopback to local Desktop Assistant (works online AND offline!)
  try {
    const res = await fetchWithTimeout(
      `${DESKTOP_PRINT_BRIDGE_URL}/print`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestPayload),
      },
      20000
    );

    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success) {
      return {
        success: true,
        via: "desktop-local",
        printerName: data.printerName || printerName || "Default Printer",
        engineUsed: data.engineUsed || resolvedDesktopMode,
        message: `Printed ${totalLabels} label(s) silently via ${data.printerName || "Desktop Printer"}.`,
      };
    }

    // If bridge responded with an explicit printer/driver failure, surface it clearly before falling back
    if (data?.error) {
      printBarcodeDocument(params.html);
      return {
        success: true,
        via: "browser",
        engineUsed: "BROWSER",
        message: `Desktop printer warning (${data.error}). Opened browser print fallback.`,
      };
    }
  } catch {
    // Localhost bridge not running or blocked; evaluate optional cloud relay before browser fallback
  }

  // 2. Optional Cross-Device Cloud Relay (if online and caller allowed)
  if (
    params.allowCloudRelay !== false &&
    typeof navigator !== "undefined" &&
    navigator.onLine
  ) {
    try {
      const relayRes = await dispatchDesktopPrintJobAction({
        printerName,
        mode: resolvedDesktopMode,
        rawData: requestPayload.rawData,
        tsplData: resolvedDesktopMode === "RAW_TSPL" ? tsplData : "",
        zplData: resolvedDesktopMode === "RAW_ZPL" ? zplData : "",
        html: resolvedDesktopMode === "SILENT_HTML" ? params.html : "",
        paperSize: params.paperSize,
        pageSizeMm,
        copies: 1,
        preset: params.spec.displayName || params.spec.id,
        labelCount: Math.max(1, totalLabels),
      });

      if (relayRes?.success) {
        return {
          success: true,
          via: "desktop-cloud",
          printerName: printerName || "Counter Desktop Printer",
          engineUsed: resolvedDesktopMode,
          message: `Sent ${totalLabels} label(s) to paired Counter Desktop Assistant.`,
        };
      }
    } catch {
      // Cloud relay unavailable; silently drop to browser fallback
    }
  }

  // 3. Universal Zero-Setup Fallback: Existing Browser Print
  printBarcodeDocument(params.html);
  return {
    success: true,
    via: "browser",
    engineUsed: "BROWSER",
    message: "Desktop Assistant offline — opened standard browser print.",
  };
}
