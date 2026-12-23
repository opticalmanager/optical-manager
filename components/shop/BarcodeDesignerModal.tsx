"use client";

import React, { useState, useMemo, useEffect } from "react";
import { 
  X, 
  Printer, 
  Bolt, 
  Settings, 
  Star, 
  Sparkles, 
  CheckSquare, 
  Square, 
  Eye, 
  LayoutGrid, 
  ChevronDown,
  Tag,
  Glasses,
  Sliders,
  Ruler,
  Scale,
  CheckCircle2,
  RotateCw,
  Download,
} from "lucide-react";
import { toast } from "sonner";
import { 
  resolveDisplayTitle,
  LABEL_SPECS,
  type LabelSizePreset,
  type LabelSpec,
  buildBulkLabelsHtml,
  buildBarcodeSvgString,
  DEFAULT_DGUM_CONFIG,
  type DGumFlapConfig,
  recalculateDGumSections,
  loadBarcodePreferences,
  saveBarcodePreferences,
  DEFAULT_BARCODE_PRESET,
  DEFAULT_PAPER_SIZE,
  getDefaultStoreHeader,
  formatStoreHeaderForLabel,
  generateOpticalTagTSPL,
  generateBulkOpticalTagsTSPL,
  downloadTSPLPrnFile,
  resolvePrintPageDimensionsMm,
  isPrecisionOpticsOrg,
} from "@/utils/barcode.utils";
import { dispatchBarcodePrintJob } from "@/lib/desktop-print";
import { DesktopPrinterBar, type DesktopPrinterSelection } from "@/components/shop/DesktopPrinterBar";
import { getActiveOrganizationNameAction } from "@/actions/organization.actions";

export interface InventoryItem {
  id: string;
  name: string;
  category: string;
  brand: string | null;
  model: string | null;
  sku: string | null;
  productCode?: string | null;
  price: string | null;
  quantity?: number;
  colorCode?: string | null;
  size?: string | null;
}

export interface BarcodeDesignerModalProps {
  isOpen: boolean;
  onClose: () => void;
  item: InventoryItem | null;
  initialQuantity?: number;
}

// ─── React BarcodeSVG component (used in the on-screen preview) ────────────────
interface BarcodeSVGProps {
  text: string;
  height?: number;
  className?: string;
  barScale?: number;
}

export function BarcodeSVG({ text, height = 36, className, barScale = 1.0 }: BarcodeSVGProps) {
  const svgMarkup = useMemo(() => buildBarcodeSvgString(text, height, barScale, "code128"), [text, height, barScale]);
  return (
    <div
      className={className}
      dangerouslySetInnerHTML={{ __html: svgMarkup }}
    />
  );
}

// ─── Main Modal Component ──────────────────────────────────────────────────────
export function BarcodeDesignerModal({ isOpen, onClose, item, initialQuantity }: BarcodeDesignerModalProps) {
  const defaultCustomHeader = useMemo(() => getDefaultStoreHeader("OPTICAL STORE"), []);
  const formattedPrice = item?.price ? `Rs. ${Number(item.price).toLocaleString("en-IN")}/-` : "Rs. 0/-";
  const defaultQuantity = initialQuantity ?? (item?.quantity && item.quantity > 0 ? item.quantity : 1);
  const displaySku =
    item?.sku ||
    (item?.category
      ? `${item.category.slice(0, 3).toUpperCase()}-GEN-00001`
      : "FRM-GEN-00001");
  const displayTitle = item
    ? resolveDisplayTitle(
        item.name,
        item.category,
        item.brand,
        item.model,
        item.productCode || item.sku
      )
    : "";

  // UI state - Default to 81x12 mm (D-Gum Flap Tag) on Continuous Thermal Roll
  const [paperSize, setPaperSize] = useState<"continuous" | "a4" | "a5">(DEFAULT_PAPER_SIZE);
  const [labelSize, setLabelSize] = useState<LabelSizePreset>(DEFAULT_BARCODE_PRESET);
  const [printQuantity, setPrintQuantity] = useState<number | "">(defaultQuantity);
  const [activeTab, setActiveTab] = useState<"single" | "sheet">("single");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [isLoaded, setIsLoaded] = useState<boolean>(false);

  // Dedicated D-Gum Flap Configuration State (follows active D-Gum preset)
  const [dGumConfig, setDGumConfig] = useState<DGumFlapConfig>(DEFAULT_DGUM_CONFIG);
  const [desktopPrinter, setDesktopPrinter] = useState<DesktopPrinterSelection>({
    reachable: false,
    printerName: "",
    engineMode: "AUTO",
    dpi: 203,
  });
  const [isPrinting, setIsPrinting] = useState(false);

  // Keep quantity synchronized when item changes
  useEffect(() => {
    if (item) {
      const q = initialQuantity ?? (item.quantity && item.quantity > 0 ? item.quantity : 1);
      setPrintQuantity(q);
    }
  }, [item, initialQuantity]);

  // Active Label Spec Configuration
  const currentSpec = LABEL_SPECS[labelSize] || LABEL_SPECS[DEFAULT_BARCODE_PRESET];
  const initialSpec = LABEL_SPECS[DEFAULT_BARCODE_PRESET];

  // Element visibility
  const [showBrand, setShowBrand] = useState(true);
  const [showItemName, setShowItemName] = useState(true);
  const [showPrice, setShowPrice] = useState(true);
  const [showSKU, setShowSKU] = useState(true);
  const [showBarcodeText, setShowBarcodeText] = useState(true);

  // Typography & Dimensions
  const [brandFontSize, setBrandFontSize] = useState(initialSpec.defaultBrandFontSize);
  const [priceFontSize, setPriceFontSize] = useState(initialSpec.defaultPriceFontSize);
  const [descriptionFontSize, setDescriptionFontSize] = useState(initialSpec.defaultDescFontSize);
  const [barcodeHeight, setBarcodeHeight] = useState(initialSpec.defaultBarcodeHeight);

  const [alignment, setAlignment] = useState<"left" | "center" | "right">("center");
  const [borderStyle, setBorderStyle] = useState<"dashed" | "solid" | "none">("dashed");
  const [fontFamily, setFontFamily] = useState<"modern" | "mono" | "classic">("modern");
  const [fontWeight, setFontWeight] = useState<"regular" | "bold">("bold");
  const [customHeader, setCustomHeader] = useState(defaultCustomHeader);
  const [rotation, setRotation] = useState<0 | 180>(0);
  const [layoutStyle, setLayoutStyle] = useState<"standard" | "precision-optics">("standard");

  // Restore saved preferences automatically on mount & whenever modal opens
  useEffect(() => {
    const saved = loadBarcodePreferences();
    const storeHeader = getDefaultStoreHeader();
    const cachedOrgName = typeof window !== "undefined" ? localStorage.getItem("om_organization_name") : null;
    if (saved) {
      if (saved.preset && LABEL_SPECS[saved.preset]) {
        setLabelSize(saved.preset);
        const spec = LABEL_SPECS[saved.preset];
        if (spec.dGumConfig) {
          setDGumConfig(spec.dGumConfig);
        }
      }
      if (saved.paperSize) {
        setPaperSize(saved.paperSize);
      }
      if (saved.rotation === 180 || saved.rotation === 0) {
        setRotation(saved.rotation);
      }
      if (saved.layoutStyle === "precision-optics") {
        setLayoutStyle("precision-optics");
      }
      if (saved.showBrand !== undefined) setShowBrand(saved.showBrand);
      if (saved.showItemName !== undefined) setShowItemName(saved.showItemName);
      if (saved.showPrice !== undefined) setShowPrice(saved.showPrice);
      if (saved.showSKU !== undefined) setShowSKU(saved.showSKU);
      if (saved.showBarcodeText !== undefined) setShowBarcodeText(saved.showBarcodeText);
      if (saved.customHeader !== undefined && saved.customHeader.trim().toUpperCase() !== "CLINICAL OPTICAL") {
        setCustomHeader(saved.customHeader);
      } else if (storeHeader && storeHeader !== "OPTICAL STORE") {
        setCustomHeader(storeHeader);
      }
      if (saved.brandFontSize !== undefined) setBrandFontSize(saved.brandFontSize);
      if (saved.priceFontSize !== undefined) setPriceFontSize(saved.priceFontSize);
      if (saved.descriptionFontSize !== undefined) setDescriptionFontSize(saved.descriptionFontSize);
      if (saved.barcodeHeight !== undefined) setBarcodeHeight(saved.barcodeHeight);
      if (saved.alignment !== undefined) setAlignment(saved.alignment);
      if (saved.borderStyle !== undefined) setBorderStyle(saved.borderStyle);
      if (saved.fontFamily !== undefined) setFontFamily(saved.fontFamily);
      if (saved.fontWeight !== undefined) setFontWeight(saved.fontWeight);
    } else if (storeHeader && storeHeader !== "OPTICAL STORE") {
      setCustomHeader(storeHeader);
    }

    const applyPrecisionOpticsDefaults = (orgName?: string | null) => {
      if (!isPrecisionOpticsOrg(orgName)) return false;
      const dGumSpec = LABEL_SPECS[DEFAULT_BARCODE_PRESET];
      setLayoutStyle("precision-optics");
      setLabelSize(DEFAULT_BARCODE_PRESET);
      setPaperSize("continuous");
      if (dGumSpec.dGumConfig) {
        setDGumConfig(dGumSpec.dGumConfig);
      }
      setRotation(0);
      saveBarcodePreferences({
        preset: DEFAULT_BARCODE_PRESET,
        paperSize: "continuous",
        rotation: 0,
        layoutStyle: "precision-optics",
        precisionOpticsProfileApplied: true,
      });
      return true;
    };

    applyPrecisionOpticsDefaults(cachedOrgName);

    // Live server query for organization name to guarantee zero-latency accuracy
    getActiveOrganizationNameAction().then((name) => {
      if (name && name.trim()) {
        const cleanName = formatStoreHeaderForLabel(name);
        if (typeof window !== "undefined") {
          localStorage.setItem("om_organization_name", name.trim());
        }
        setCustomHeader((prev) => {
          if (!prev || prev === "CLINICAL OPTICAL" || prev === "OPTICAL STORE" || prev === "SPECIAL VALUE") {
            return cleanName;
          }
          return prev;
        });

        // Precision Optics TSC TE244 D-Gum roll has its narrow rat-tail on the left (0–31mm),
        // printing [Brand / Model / Color+Size] on the middle flap and [MRP.<price> / Barcode / SKU] on the right flap.
        applyPrecisionOpticsDefaults(name);
      }
    });

    setIsLoaded(true);
  }, [isOpen]);

  // Auto-persist barcode preferences whenever key designer options change
  useEffect(() => {
    if (!isLoaded) return;
    saveBarcodePreferences({
      preset: labelSize,
      paperSize,
      showBrand,
      showItemName,
      showPrice,
      showSKU,
      showBarcodeText,
      customHeader,
      brandFontSize,
      priceFontSize,
      descriptionFontSize,
      barcodeHeight,
      alignment,
      borderStyle,
      fontFamily,
      fontWeight,
      rotation,
      layoutStyle,
    });
  }, [
    isLoaded,
    labelSize,
    paperSize,
    rotation,
    layoutStyle,
    showBrand,
    showItemName,
    showPrice,
    showSKU,
    showBarcodeText,
    customHeader,
    brandFontSize,
    priceFontSize,
    descriptionFontSize,
    barcodeHeight,
    alignment,
    borderStyle,
    fontFamily,
    fontWeight,
  ]);

  // Close on Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  // Calibration handlers for D-Gum Flap Label (100x15mm NTK Standard / 81x12mm)
  const handleUpdateDGumSections = (s1: number, foldOrHead: number) => {
    const recalculated = recalculateDGumSections(s1, foldOrHead, dGumConfig.totalLengthMm);
    setDGumConfig((prev) => ({
      ...prev,
      section1LengthMm: recalculated.section1LengthMm,
      section2LengthMm: recalculated.section2LengthMm,
      headLengthMm: recalculated.headLengthMm,
      tailLengthMm: recalculated.tailLengthMm,
      foldSectionLengthMm: recalculated.foldSectionLengthMm,
      foldPositionMm: recalculated.section1LengthMm,
      adhesiveSectionLengthMm: recalculated.tailLengthMm,
    }));
  };

  const handleUpdateDGumOrientation = (orientation: "horizontal" | "vertical") => {
    setDGumConfig((prev) => ({
      ...prev,
      orientation,
      media: {
        ...prev.media,
        mediaWidthMm: orientation === "horizontal" ? prev.totalLengthMm : prev.widthMm,
        feedLengthMm: orientation === "horizontal" ? prev.widthMm : prev.totalLengthMm,
      },
    }));
  };

  const handleUpdateDGumBarcodeOrientation = (barcodeOrientation: "horizontal" | "vertical") => {
    setDGumConfig((prev) => ({
      ...prev,
      barcode: {
        ...prev.barcode,
        orientation: barcodeOrientation,
      },
    }));
  };

  const handleUpdateDGumMedia = (mediaWidthMm: number, feedLengthMm: number) => {
    setDGumConfig((prev) => ({
      ...prev,
      media: {
        ...prev.media,
        mediaWidthMm: Math.max(10, mediaWidthMm),
        feedLengthMm: Math.max(10, feedLengthMm),
      },
    }));
  };

  const handleUpdateDGumCalibration = (offsetXmm: number, offsetYmm: number) => {
    setDGumConfig((prev) => ({
      ...prev,
      calibration: {
        offsetXmm,
        offsetYmm,
      },
    }));
  };

  const handleResetDGumConfig = () => {
    const fresh = currentSpec.dGumConfig || DEFAULT_DGUM_CONFIG;
    setDGumConfig(fresh);
    toast.info(`Reset D-Gum Flap label to standard factory geometry (${fresh.totalLengthMm}mm).`);
  };

  // Handle Label Size change with adaptive auto-tuning
  const handleLabelSizeChange = (newSize: LabelSizePreset) => {
    setLabelSize(newSize);
    const spec = LABEL_SPECS[newSize];
    if (spec) {
      setBrandFontSize(spec.defaultBrandFontSize);
      setPriceFontSize(spec.defaultPriceFontSize);
      setDescriptionFontSize(spec.defaultDescFontSize);
      setBarcodeHeight(spec.defaultBarcodeHeight);
      if (spec.dGumConfig) {
        setDGumConfig(spec.dGumConfig);
      }
      if (spec.type === "vertical-tag" || spec.type === "dgum-flap") {
        setPaperSize("continuous");
      }
    }
  };

  // Preset configuration handlers
  const applyPreset = (preset: "minimal" | "contrast" | "elegant" | "promo") => {
    switch (preset) {
      case "minimal":
        setFontFamily("modern"); 
        setFontWeight("regular"); 
        setAlignment("left");
        setBorderStyle("none"); 
        setBrandFontSize(currentSpec.type === "tag" ? 9 : 11); 
        setPriceFontSize(currentSpec.type === "tag" ? 10 : 13);
        setDescriptionFontSize(currentSpec.type === "tag" ? 6 : 8); 
        setBarcodeHeight(currentSpec.type === "tag" ? 16 : 28);
        break;
      case "contrast":
        setFontFamily("mono"); 
        setFontWeight("bold"); 
        setAlignment("center");
        setBorderStyle("solid"); 
        setBrandFontSize(currentSpec.type === "tag" ? 10 : 13); 
        setPriceFontSize(currentSpec.type === "tag" ? 12 : 15);
        setDescriptionFontSize(currentSpec.type === "tag" ? 7 : 9); 
        setBarcodeHeight(currentSpec.type === "tag" ? 18 : 34);
        break;
      case "elegant":
        setFontFamily("modern"); 
        setFontWeight("regular"); 
        setAlignment("left");
        setBorderStyle("dashed"); 
        setBrandFontSize(currentSpec.type === "tag" ? 9 : 12); 
        setPriceFontSize(currentSpec.type === "tag" ? 11 : 13);
        setDescriptionFontSize(currentSpec.type === "tag" ? 6 : 8); 
        setBarcodeHeight(currentSpec.type === "tag" ? 16 : 30);
        break;
      case "promo":
        setFontFamily("classic"); 
        setFontWeight("bold"); 
        setAlignment("center");
        setBorderStyle("dashed"); 
        setBrandFontSize(currentSpec.type === "tag" ? 9 : 10); 
        setPriceFontSize(currentSpec.type === "tag" ? 13 : 16);
        setDescriptionFontSize(currentSpec.type === "tag" ? 6 : 8); 
        setBarcodeHeight(currentSpec.type === "tag" ? 15 : 26);
        break;
    }
    toast.success(`Applied ${preset.toUpperCase()} styling preset`);
  };

  const getFontClassName = () => {
    switch (fontFamily) {
      case "mono": return "font-mono";
      case "classic": return "font-serif";
      default: return "font-sans";
    }
  };

  const handlePrint = async () => {
    if (!item || isPrinting) return;
    const qty = Math.max(1, Number(printQuantity) || 1);
    const barcodeItemPayload = {
      id: item.id,
      name: item.name,
      category: item.category,
      brand: item.brand,
      model: item.model,
      sku: displaySku,
      productCode: item.productCode || displaySku,
      price: item.price,
      colorCode: item.colorCode || null,
      size: item.size || null,
    };

    const fullHtml = buildBulkLabelsHtml(
      [{
        item: barcodeItemPayload,
        quantity: qty,
      }],
      currentSpec,
      {
        paperSize,
        showBrand,
        showItemName,
        showPrice,
        showSKU,
        showBarcodeText,
        customHeader,
        brandFontSize,
        priceFontSize,
        descriptionFontSize,
        barcodeHeight,
        borderStyle,
        fontFamily: fontFamily === "modern" ? "sans" : fontFamily,
        fontWeight: fontWeight === "bold" ? "bold" : "normal",
        symbology: "code128",
        dGumConfig,
        rotation,
        layoutStyle,
      }
    );

    setIsPrinting(true);
    try {
      const res = await dispatchBarcodePrintJob({
        html: fullHtml,
        spec: currentSpec,
        paperSize,
        dGumConfig: currentSpec.type === "dgum-flap" ? dGumConfig : currentSpec.dGumConfig,
        items: [{ item: barcodeItemPayload, quantity: qty }],
        shopName: customHeader || defaultCustomHeader,
        customHeader,
        isGaplessContinuous: false,
        ribbonInstalled: true,
        showBrand,
        showItemName,
        showPrice,
        showSKU,
        showBarcodeText,
        printerName: desktopPrinter.printerName,
        engineMode: desktopPrinter.engineMode,
        dpi: desktopPrinter.dpi,
        rotation,
        layoutStyle,
      });

      if (res.via === "browser") {
        if (paperSize === "continuous") {
          toast.info("Browser Print: Select your Thermal Printer, Scale 100%, & Margins 'None'.", {
            duration: 5000,
          });
        }
        toast.success(`Dispatched ${qty} barcode label(s) to browser print.`);
      } else {
        toast.success(res.message || `Printed ${qty} barcode label(s) silently!`);
      }
    } finally {
      setIsPrinting(false);
    }
  };

  const handleDownloadTSPL = () => {
    if (!item) return;
    const qty = Math.max(1, Number(printQuantity) || 1);
    const numPrice = item.price ? parseFloat(item.price) : 0;
    const priceText = numPrice > 0 ? `Rs. ${numPrice.toLocaleString("en-IN")}/-` : "";
    const displayTitle = resolveDisplayTitle(
      item.name,
      item.category,
      item.brand,
      item.model,
      item.productCode || displaySku
    );

    const tspl = generateBulkOpticalTagsTSPL(
      [
        {
          item: {
            id: item.id,
            name: item.name,
            category: item.category,
            brand: item.brand,
            model: item.model,
            sku: displaySku,
            productCode: item.productCode || displaySku,
            price: item.price,
            colorCode: item.colorCode || null,
            size: item.size || null,
          },
          quantity: qty,
        },
      ],
      {
        spec: currentSpec,
        dGumConfig: currentSpec.type === "dgum-flap" ? dGumConfig : currentSpec.dGumConfig,
        dpi: desktopPrinter.dpi,
        rotation,
        layoutStyle,
        shopName: formatStoreHeaderForLabel(customHeader || defaultCustomHeader, 15),
        customHeader: formatStoreHeaderForLabel(customHeader || defaultCustomHeader, 15),
        isGaplessContinuous: false,
        ribbonInstalled: true,
        showBrand,
        showItemName,
        showPrice,
        showSKU,
        showBarcodeText,
      }
    );

    const activeDims = resolvePrintPageDimensionsMm(currentSpec, "continuous", dGumConfig);
    downloadTSPLPrnFile(tspl, `tsc_${displaySku}_${activeDims.width}x${activeDims.height}mm.prn`);
    toast.success(`Downloaded native TSPL .PRN (${activeDims.width}×${activeDims.height} mm) for ${qty} label(s)!`);
  };

  if (!isOpen || !item) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-hidden flex items-center justify-center p-4">
      {/* Modal Backdrop */}
      <div
        className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />

      {/* Modal Container */}
      <div className="bg-slate-50 w-full max-w-7xl max-h-[92vh] rounded-2xl shadow-2xl overflow-hidden flex flex-col relative border border-slate-200 animate-in fade-in zoom-in duration-200">

        {/* Modal Header */}
        <header className="bg-white border-b border-slate-200 flex justify-between items-center h-16 px-6 shrink-0 z-10 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="bg-indigo-50 text-indigo-600 p-2 rounded-xl">
              <Sparkles className="w-5 h-5 text-indigo-600" />
            </div>
            <div>
              <h2 className="font-extrabold text-slate-800 text-base leading-tight flex items-center gap-2">
                Optical Barcode &amp; Tag Designer
                <span className="bg-blue-50 text-[#2563eb] text-[10px] font-bold px-2 py-0.5 rounded-full border border-blue-100 uppercase">
                  {currentSpec.displayName}
                </span>
              </h2>
              <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider mt-0.5">
                Item: {displayTitle} ({displaySku}) • Category: {item.category}
              </p>
            </div>
          </div>
          <button
            className="p-2 hover:bg-slate-100 text-slate-400 hover:text-slate-700 rounded-full transition-colors cursor-pointer"
            onClick={onClose}
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        {/* Modal Body */}
        <div className="flex-1 flex overflow-hidden flex-col lg:flex-row">

          {/* Left Configuration Column */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6">

            {/* 1. Layout Config */}
            <section className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-400 flex items-center gap-2">
                <span className="bg-indigo-50 text-indigo-600 w-6 h-6 rounded-lg flex items-center justify-center font-black">1</span>
                Layout &amp; Paper Size
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Paper Template Selector */}
                <div>
                  <label className="block text-[10px] font-extrabold text-slate-500 mb-1 uppercase tracking-wide">
                    Paper Size / Template
                  </label>
                  <select
                    value={paperSize}
                    onChange={(e) => setPaperSize(e.target.value as "continuous" | "a4" | "a5")}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-bold text-slate-700 outline-none focus:border-indigo-500 focus:bg-white transition-all cursor-pointer"
                  >
                    <option value="continuous">Continuous Roll (Thermal Tag Printer)</option>
                    <option value="a4">{`A4 Sheet (${currentSpec.a4Cols}×${currentSpec.a4Rows} Grid - ${currentSpec.a4Total} labels)`}</option>
                    <option value="a5">{`A5 Sheet (${currentSpec.a5Cols}×${currentSpec.a5Rows} Grid - ${currentSpec.a5Total} labels)`}</option>
                  </select>
                </div>

                {/* Label Card Size Selector with Exact Specs */}
                <div>
                  <label className="block text-[10px] font-extrabold text-slate-500 mb-1 uppercase tracking-wide flex items-center justify-between">
                    <span>Label Card Size</span>
                    <span className="text-[9px] text-indigo-600 font-bold lowercase">({currentSpec.widthMm}×{currentSpec.heightMm}mm)</span>
                  </label>
                  <select
                    value={labelSize}
                    onChange={(e) => handleLabelSizeChange(e.target.value as LabelSizePreset)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-bold text-slate-700 outline-none focus:border-indigo-500 focus:bg-white transition-all cursor-pointer"
                  >
                    <optgroup label="Optical Frame & Eyewear Flap / Barbell Tags">
                      <option value="81x12 mm (D-Gum Flap Tag)">81×12 mm Optical Dumbbell Tag (1-Across Roll) ⭐</option>
                      <option value="100x15 mm (D-Gum Flap Tag)">100×15 mm D-Gum Flap Tag (4&quot; Wide)</option>
                      <option value="81x12 mm (Vertical 2-Up)">81×12 mm Vertical (2-Across Roll)</option>
                      <option value="81x12 mm (Vertical 1-Up)">81×12 mm Vertical (1-Across Roll)</option>
                      <option value="100x15 mm (Vertical 3-Up)">100×15 mm (Vertical 3-Up Roll)</option>
                      <option value="100x15 mm (Vertical 2-Up)">100×15 mm (Vertical 2-Up Roll)</option>
                      <option value="100x15 mm (Vertical 1-Up)">100×15 mm (Vertical 1-Up Roll)</option>
                      <option value="100x15 mm (Tag)">100×15 mm (Horizontal Tag / Sheets)</option>
                    </optgroup>
                    <optgroup label="Box & Case Barcode Labels">
                      <option value="50x25 mm (Standard)">50×25 mm (Standard Box)</option>
                      <option value="38x25 mm (Compact Jewel)">38×25 mm (Compact Jewel)</option>
                      <option value="40x30 mm (Medium Box)">40×30 mm (Medium Box)</option>
                      <option value="50x50 mm (Square Box)">50×50 mm (Square Label)</option>
                    </optgroup>
                  </select>
                </div>
              </div>

              {/* Tag Format Badge Description */}
              <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 flex items-center gap-2.5 text-xs">
                {currentSpec.type === "vertical-tag" || currentSpec.type === "tag" || currentSpec.type === "dgum-flap" ? (
                  <Glasses className="w-4 h-4 text-indigo-600 shrink-0" />
                ) : (
                  <Tag className="w-4 h-4 text-indigo-600 shrink-0" />
                )}
                <div className="flex-1 min-w-0">
                  <span className="font-bold text-slate-800 block text-[11px] leading-tight">
                    {currentSpec.displayName} — {currentSpec.description}
                  </span>
                  <span className="text-[10px] text-slate-400 font-semibold mt-0.5 block">
                    {currentSpec.type === "dgum-flap"
                      ? `Optical frame flap tag (${dGumConfig.totalLengthMm}×${dGumConfig.widthMm} mm): ${dGumConfig.section1LengthMm + dGumConfig.section2LengthMm}mm foldable head (${dGumConfig.section1LengthMm}mm Front + ${dGumConfig.section2LengthMm}mm Back) with ${dGumConfig.adhesiveSectionLengthMm}mm adhesive-free tail.`
                      : currentSpec.type === "vertical-tag"
                      ? `Specialized vertical dumbbell tag (${currentSpec.rollCols}-across roll, ${currentSpec.rollWidthMm}mm roll width). Continuous roll mode recommended.`
                      : currentSpec.type === "tag" 
                      ? "Specialized butterfly dumbbell tag with center fold bridge for eyeglasses frame temples."
                      : "Optimized rectangular thermal barcode label with automatic text scaling."}
                  </span>
                </div>
              </div>

              {/* Dedicated D-Gum Flap Calibration & Validation Card */}
              {currentSpec.type === "dgum-flap" && (
                <div className="bg-gradient-to-br from-indigo-50/70 via-blue-50/50 to-white rounded-2xl border border-indigo-200/80 p-4 shadow-sm space-y-3.5 animate-in fade-in duration-150">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="bg-indigo-600 text-white p-1.5 rounded-lg shadow-xs">
                        <Ruler className="w-4 h-4" />
                      </div>
                      <div>
                        <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                          <span>D-Gum Flap Physical Geometry &amp; Calibration</span>
                          <span className="bg-emerald-100 text-emerald-800 text-[9px] font-extrabold px-1.5 py-0.5 rounded-full border border-emerald-200">
                            Sum Locked = {dGumConfig.totalLengthMm}mm
                          </span>
                        </h4>
                        <p className="text-[10px] text-slate-500 font-medium">
                          NTK Standard: 51mm foldable head (25.5mm Front + 25.5mm Back) + 30mm adhesive-free tail.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleResetDGumConfig}
                      className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCw className="w-3 h-3" />
                      <span>Reset Defaults</span>
                    </button>
                  </div>

                  {/* Calibration Sliders & Exact Numeric Inputs */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
                    {/* Printable Wing 1 */}
                    <div className="bg-white p-3 rounded-xl border border-slate-200/90 shadow-2xs space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] font-extrabold text-slate-700 uppercase tracking-wide">
                          Wing 1: Front Flap Length
                        </label>
                        <span className="text-xs font-black text-indigo-600 font-mono">
                          {(dGumConfig.section1LengthMm || 25.5).toFixed(1)} mm
                        </span>
                      </div>
                      <input
                        type="range"
                        min="20"
                        max="30"
                        step="0.5"
                        value={dGumConfig.section1LengthMm || 25.5}
                        onChange={(e) => handleUpdateDGumSections(parseFloat(e.target.value), dGumConfig.headLengthMm || 51)}
                        className="w-full accent-indigo-600 cursor-pointer h-1.5 bg-slate-100 rounded-lg"
                      />
                      <span className="text-[9px] text-slate-400 block font-medium">
                        Brand, specs, retail price (Default: 25.5 mm)
                      </span>
                    </div>

                    {/* Foldable Head Length */}
                    <div className="bg-white p-3 rounded-xl border border-slate-200/90 shadow-2xs space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] font-extrabold text-slate-700 uppercase tracking-wide">
                          Foldable Head (Wing 1 + Wing 2)
                        </label>
                        <span className="text-xs font-black text-amber-600 font-mono">
                          {(dGumConfig.headLengthMm || 51).toFixed(1)} mm
                        </span>
                      </div>
                      <input
                        type="range"
                        min="40"
                        max="60"
                        step="1"
                        value={dGumConfig.headLengthMm || 51}
                        onChange={(e) => handleUpdateDGumSections(dGumConfig.section1LengthMm || 25.5, parseFloat(e.target.value))}
                        className="w-full accent-amber-500 cursor-pointer h-1.5 bg-slate-100 rounded-lg"
                      />
                      <span className="text-[9px] text-slate-400 block font-medium">
                        Head body: {(dGumConfig.headLengthMm || 51)} mm • Tail: {(dGumConfig.totalLengthMm - (dGumConfig.headLengthMm || 51))} mm
                      </span>
                    </div>
                  </div>

                  {/* Physical Math & Dimension Validation Inspector */}
                  <div className="bg-slate-900 text-white rounded-xl p-3 font-mono text-[11px] space-y-1.5 shadow-sm">
                    <div className="flex items-center justify-between text-slate-400 text-[10px] pb-1 border-b border-slate-800">
                      <span className="flex items-center gap-1.5 text-emerald-400 font-bold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>GEOMETRIC VALIDATION REPORT</span>
                      </span>
                      <span className="text-slate-400">Total Unfolded: {dGumConfig.totalLengthMm} mm × {dGumConfig.widthMm} mm</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-center">
                      <div className="bg-slate-800/80 p-1.5 rounded-lg border border-slate-700">
                        <span className="text-[9px] text-slate-400 block uppercase">Wing 1 (Front)</span>
                        <span className="text-white font-bold">{dGumConfig.section1LengthMm.toFixed(1)} mm</span>
                      </div>
                      <div className="bg-slate-800/80 p-1.5 rounded-lg border border-slate-700">
                        <span className="text-[9px] text-slate-400 block uppercase">Wing 2 (Back)</span>
                        <span className="text-white font-bold">{dGumConfig.section2LengthMm.toFixed(1)} mm</span>
                      </div>
                      <div className="bg-slate-800/80 p-1.5 rounded-lg border border-slate-700">
                        <span className="text-[9px] text-amber-400 block uppercase">Adhesive-Free Tail</span>
                        <span className="text-amber-300 font-bold">{(dGumConfig.tailLengthMm || 30).toFixed(1)} mm</span>
                      </div>
                      <div className="bg-emerald-950/80 p-1.5 rounded-lg border border-emerald-700">
                        <span className="text-[9px] text-emerald-400 block uppercase">Sum Verification</span>
                        <span className="text-emerald-300 font-bold">
                          {(dGumConfig.section1LengthMm + dGumConfig.section2LengthMm + (dGumConfig.tailLengthMm || 30)).toFixed(1)} mm ✅
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between text-[9.5px] text-slate-400 pt-1 border-t border-slate-800">
                      <span>Barcode Physical: <strong>21 mm × 5.5 mm</strong> (Quiet Zone: 1.5 mm)</span>
                      <span className="text-amber-300">
                        NTK Standard: 51mm Head (25.5mm + 25.5mm) + 30mm Tail
                      </span>
                    </div>
                  </div>

                  {/* Calibration Shifts & Stock Orientation */}
                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 pt-1">
                    <div>
                      <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                        Stock Feed
                      </label>
                      <select
                        value={dGumConfig.orientation}
                        onChange={(e) => handleUpdateDGumOrientation(e.target.value as "horizontal" | "vertical")}
                        className="w-full bg-white border border-slate-200 rounded-lg p-1.5 text-xs font-bold text-slate-700 cursor-pointer"
                      >
                        <option value="horizontal">Horizontal (81×12) ⭐</option>
                        <option value="vertical">Vertical (12×81)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-600 mb-1" title="Flip 180° for Driver Direction 0,0">
                        Flip 180° (Direction 0,0)
                      </label>
                      <button
                        type="button"
                        onClick={() => setRotation(rotation === 0 ? 180 : 0)}
                        className={`w-full p-1.5 rounded-lg text-xs font-bold border flex items-center justify-center gap-1 cursor-pointer transition-all ${
                          rotation === 180
                            ? "bg-amber-600 text-white border-amber-700 shadow-2xs"
                            : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                        }`}
                        title="Toggles 180° rotation if workstation TSC driver uses Portrait (0° / DIRECTION 0,0)"
                      >
                        <RotateCw className="w-3 h-3" />
                        <span>{rotation === 180 ? "Flipped (180°)" : "Normal (0°)"}</span>
                      </button>
                    </div>

                    <div>
                      <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                        Barcode Wing 2
                      </label>
                      <select
                        value={dGumConfig.barcode?.orientation || "horizontal"}
                        onChange={(e) => handleUpdateDGumBarcodeOrientation(e.target.value as "horizontal" | "vertical")}
                        className="w-full bg-white border border-slate-200 rounded-lg p-1.5 text-xs font-bold text-slate-700 cursor-pointer"
                      >
                        <option value="horizontal">Horizontal (Picket) ⭐</option>
                        <option value="vertical">Vertical (90° Ladder)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                        Horizontal Alignment Shift
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        min="-5"
                        max="5"
                        value={dGumConfig.calibration.offsetXmm}
                        onChange={(e) => handleUpdateDGumCalibration(parseFloat(e.target.value) || 0, dGumConfig.calibration.offsetYmm)}
                        className="w-full bg-white border border-slate-200 rounded-lg p-1.5 text-xs font-bold text-center text-slate-700"
                        placeholder="0.0 mm"
                      />
                    </div>

                    <div>
                      <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                        Vertical Alignment Shift
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        min="-5"
                        max="5"
                        value={dGumConfig.calibration.offsetYmm}
                        onChange={(e) => handleUpdateDGumCalibration(dGumConfig.calibration.offsetXmm, parseFloat(e.target.value) || 0)}
                        className="w-full bg-white border border-slate-200 rounded-lg p-1.5 text-xs font-bold text-center text-slate-700"
                        placeholder="0.0 mm"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Quantity Selector */}
              <div className="flex flex-col md:flex-row items-start md:items-center gap-4 pt-2">
                <div className="w-full md:w-32">
                  <label className="block text-[10px] font-extrabold text-slate-500 mb-1 uppercase tracking-wide">
                    Print Quantity
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="500"
                    value={printQuantity}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "") {
                        setPrintQuantity("");
                      } else {
                        const parsed = parseInt(val, 10);
                        if (!isNaN(parsed)) setPrintQuantity(parsed);
                      }
                    }}
                    onBlur={() => {
                      if (printQuantity === "" || printQuantity < 1) setPrintQuantity(1);
                      else if (printQuantity > 500) setPrintQuantity(500);
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2 text-center text-sm font-extrabold text-indigo-600 focus:border-indigo-500 focus:bg-white transition-all"
                  />
                </div>
                <div className="flex-1 flex gap-1.5 items-end pb-1.5 overflow-x-auto w-full">
                  <span className="text-[10px] font-extrabold text-slate-400 mr-2 self-center uppercase">Presets:</span>
                  {[1, 5, 8, 12, 16, 32].map((qty) => (
                    <button
                      key={qty}
                      type="button"
                      onClick={() => setPrintQuantity(qty)}
                      className={`px-3 py-1.5 border rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                        printQuantity === qty
                          ? "bg-indigo-600 border-indigo-600 text-white shadow-sm"
                          : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      {qty}
                      {qty === 8 && <Star className="w-3 h-3 fill-current text-amber-300" />}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Advanced Settings Accordion */}
            <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white shadow-sm transition-all duration-200">
              <button
                type="button"
                onClick={() => setShowAdvanced(!showAdvanced)}
                className="w-full flex items-center justify-between p-5 bg-slate-50/50 hover:bg-slate-50 transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <div className="bg-indigo-50 text-indigo-600 p-2 rounded-xl">
                    <Settings className={`w-4 h-4 transition-transform duration-300 ${showAdvanced ? "rotate-90" : ""}`} />
                  </div>
                  <div>
                    <h4 className="font-extrabold text-slate-800 text-xs uppercase tracking-wider">
                      Advanced Design &amp; Styling Settings
                    </h4>
                    <p className="text-[9px] text-slate-400 font-bold uppercase tracking-wider mt-0.5">
                      Presets, element visibility, fine-tune font sizes, custom text
                    </p>
                  </div>
                </div>
                <div className="text-slate-400 hover:text-slate-600 p-1.5 hover:bg-slate-100 rounded-xl transition-all">
                  <ChevronDown className={`w-5 h-5 transition-transform duration-300 ${showAdvanced ? "rotate-180" : ""}`} />
                </div>
              </button>

              {showAdvanced && (
                <div className="p-6 border-t border-slate-200 bg-slate-50/30 space-y-6">
                  {/* 2. Style Presets */}
                  <section className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-400 flex items-center gap-2">
                      <span className="bg-indigo-50 text-indigo-600 w-6 h-6 rounded-lg flex items-center justify-center font-black">2</span>
                      Intelligent Style Presets
                    </h3>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                      {[
                        { id: "minimal", label: "Minimal Clean" },
                        { id: "contrast", label: "High-Contrast" },
                        { id: "elegant", label: "Elegant Left" },
                        { id: "promo", label: "Promo Price" }
                      ].map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => applyPreset(preset.id as "minimal" | "contrast" | "elegant" | "promo")}
                          className="py-2.5 border border-slate-200 hover:border-indigo-500 text-slate-600 hover:text-indigo-600 rounded-xl text-xs font-bold transition-all bg-white hover:bg-indigo-50/10 cursor-pointer"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </section>

                  {/* 3. Visibility Controls */}
                  <section className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-400 flex items-center gap-2">
                      <span className="bg-indigo-50 text-indigo-600 w-6 h-6 rounded-lg flex items-center justify-center font-black">3</span>
                      Visibility of Design Elements
                    </h3>
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                      {[
                        { label: "Brand Name", state: showBrand, setter: setShowBrand },
                        { label: "Item Name", state: showItemName, setter: setShowItemName },
                        { label: "Retail Price", state: showPrice, setter: setShowPrice },
                        { label: "SKU Code", state: showSKU, setter: setShowSKU },
                        { label: "Barcode Text", state: showBarcodeText, setter: setShowBarcodeText }
                      ].map((el, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => el.setter(!el.state)}
                          className={`flex items-center gap-2 px-3 py-2 border rounded-xl transition-all cursor-pointer ${
                            el.state
                              ? "bg-indigo-50 border-indigo-200 text-indigo-700 font-bold"
                              : "bg-white border-slate-200 text-slate-500"
                          }`}
                        >
                          {el.state ? (
                            <CheckSquare className="w-4 h-4 text-indigo-600 shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-300 shrink-0" />
                          )}
                          <span className="text-[11px] truncate">{el.label}</span>
                        </button>
                      ))}
                    </div>
                  </section>

                  {/* 4. Fine-Tune Sizes & Layout */}
                  <section className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-sm space-y-5">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-400 flex items-center gap-2">
                      <span className="bg-indigo-50 text-indigo-600 w-6 h-6 rounded-lg flex items-center justify-center font-black">4</span>
                      Fine-Tune Sizes &amp; Layout Arrange
                    </h3>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4">
                      {[
                        { label: "Brand Font Size", value: brandFontSize, setter: setBrandFontSize, min: 6, max: 20, unit: "px" },
                        { label: "Price Font Size", value: priceFontSize, setter: setPriceFontSize, min: 8, max: 24, unit: "px" },
                        { label: "Description Font Size", value: descriptionFontSize, setter: setDescriptionFontSize, min: 5, max: 14, unit: "px" },
                        { label: "Barcode Height", value: barcodeHeight, setter: setBarcodeHeight, min: 12, max: currentSpec.maxBarcodeHeight + 10, unit: "px" },
                      ].map(({ label, value, setter, min, max, unit }) => (
                        <div key={label} className="space-y-1">
                          <div className="flex justify-between items-center text-[10px] font-extrabold text-slate-500 uppercase tracking-wide">
                            <span>{label}</span>
                            <span className="text-indigo-600">{value}{unit}</span>
                          </div>
                          <input
                            type="range"
                            min={min}
                            max={max}
                            value={value}
                            onChange={(e) => setter(parseInt(e.target.value))}
                            className="w-full h-1.5 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                          />
                        </div>
                      ))}
                    </div>

                    {/* Grid Segmented buttons */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-2">
                      <div>
                        <label className="block text-[10px] font-extrabold text-slate-500 mb-1.5 uppercase tracking-wide">Content Align</label>
                        <div className="flex bg-slate-100 rounded-xl p-0.5 border border-slate-200/50">
                          {["left", "center", "right"].map((align) => (
                            <button
                              key={align}
                              type="button"
                              onClick={() => setAlignment(align as "left" | "center" | "right")}
                              className={`flex-1 py-1.5 text-[10px] font-black uppercase tracking-wider rounded-lg transition-all cursor-pointer ${
                                alignment === align
                                  ? "bg-white text-indigo-600 shadow-sm border border-slate-200/30"
                                  : "text-slate-400 hover:text-slate-800"
                              }`}
                            >
                              {align}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="block text-[10px] font-extrabold text-slate-500 mb-1.5 uppercase tracking-wide">Border Style</label>
                        <select
                          value={borderStyle}
                          onChange={(e) => setBorderStyle(e.target.value as "dashed" | "solid" | "none")}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl p-1.5 text-xs font-bold text-slate-700 outline-none cursor-pointer"
                        >
                          <option value="dashed">Dashed Box</option>
                          <option value="solid">Solid Line</option>
                          <option value="none">No Border</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-extrabold text-slate-500 mb-1.5 uppercase tracking-wide">Font Family</label>
                        <select
                          value={fontFamily}
                          onChange={(e) => setFontFamily(e.target.value as "modern" | "mono" | "classic")}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl p-1.5 text-xs font-bold text-slate-700 outline-none cursor-pointer"
                        >
                          <option value="modern">Inter (Modern)</option>
                          <option value="mono">Courier (Mono)</option>
                          <option value="classic">Times (Serif)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-extrabold text-slate-500 mb-1.5 uppercase tracking-wide">Font Weight</label>
                        <div className="flex bg-slate-100 rounded-xl p-0.5 border border-slate-200/50">
                          {["regular", "bold"].map((weight) => (
                            <button
                              key={weight}
                              type="button"
                              onClick={() => setFontWeight(weight as "regular" | "bold")}
                              className={`flex-1 py-1.5 text-[10px] font-black uppercase tracking-wider rounded-lg transition-all cursor-pointer ${
                                fontWeight === weight
                                  ? "bg-white text-indigo-600 shadow-sm border border-slate-200/30"
                                  : "text-slate-400 hover:text-slate-800"
                              }`}
                            >
                              {weight.slice(0, 3)}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </section>

                  {/* 5. Custom Header */}
                  <section className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-400 flex items-center gap-2">
                      <span className="bg-indigo-50 text-indigo-600 w-6 h-6 rounded-lg flex items-center justify-center font-black">5</span>
                      Custom Tag Header or Store Sub-Text
                    </h3>
                    <div className="relative">
                      <input
                        type="text"
                        value={customHeader}
                        onChange={(e) => setCustomHeader(e.target.value.toUpperCase())}
                        maxLength={25}
                        placeholder="e.g. PUNJAB OPTICS"
                        className="w-full border border-slate-200 rounded-xl px-4 py-3 text-xs font-bold text-slate-700 focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 outline-none transition-all placeholder-slate-300 uppercase font-mono"
                      />
                      <p className="text-[10px] text-slate-500 font-medium mt-1.5 leading-relaxed">
                        Top header printed on frame wing (fits up to 14mm / 15 chars, e.g. <span className="font-bold text-slate-700">PUNJAB OPTICS</span>). Longer names are intelligently abbreviated so they never overlap the price.
                      </p>
                    </div>
                  </section>
                </div>
              )}
            </div>
          </div>

          {/* Right Sticky Preview Column */}
          <div className="w-full lg:w-[480px] bg-slate-100 border-l border-slate-200 p-6 flex flex-col justify-between shrink-0">

            <div className="space-y-5">
              {/* Preview header */}
              <div className="flex flex-col gap-3">
                <div className="flex justify-between items-center">
                  <h3 className="font-extrabold text-slate-800 uppercase text-xs tracking-wider flex items-center gap-1.5">
                    <Eye className="w-4 h-4 text-indigo-600" /> Real-time Preview
                  </h3>
                  <div className="flex items-center gap-1.5">
                    <span className="bg-white border border-slate-200 text-[9px] px-2 py-0.5 rounded font-mono font-bold text-slate-600 shadow-xs">
                      {currentSpec.displayName}
                    </span>
                  </div>
                </div>

                {/* Preview Toggles */}
                <div className="flex bg-slate-200/70 p-0.5 rounded-xl border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setActiveTab("single")}
                    className={`flex-1 py-2 text-xs font-bold uppercase tracking-wider rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                      activeTab === "single" ? "bg-white text-indigo-600 shadow-sm" : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" /> Single Label
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("sheet")}
                    className={`flex-1 py-2 text-xs font-bold uppercase tracking-wider rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                      activeTab === "sheet" ? "bg-white text-indigo-600 shadow-sm" : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    <LayoutGrid className="w-3.5 h-3.5" /> {paperSize === "continuous" ? "Roll Feed Preview" : "Sheet Preview"}
                  </button>
                </div>
              </div>

              {/* Label Visualizer Container */}
              <div
                data-fixed-scale="true"
                className="relative min-h-[220px] bg-slate-200 rounded-2xl flex items-center justify-center border border-slate-300 shadow-inner p-4 overflow-hidden"
              >

                {activeTab === "single" ? (
                  // SINGLE LABEL VIEW
                  currentSpec.type === "dgum-flap" ? (
                    // ─── AUTHENTIC 81x12 mm NTK D-GUM FLAP LABEL PREVIEW ───
                    <div className="flex flex-col items-center w-full max-w-[560px]">
                      {/* Dimension Header Banner */}
                      <div className="w-full flex items-center justify-between text-[9px] font-mono font-bold text-slate-500 mb-1.5 px-1">
                        <span className="flex items-center gap-1 text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
                          <Ruler className="w-3 h-3 text-indigo-600" />
                          <span>81 mm Total Unfolded Length • 12 mm Height</span>
                        </span>
                        <span className="text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 font-bold">
                          NTK Optical Standard ⭐
                        </span>
                      </div>

                      {/* Physical Die-Cut NTK D-Gum Label Shape (Scaled 540px × 72px for 81mm × 12mm) */}
                      {layoutStyle === "precision-optics" ? (
                        <div
                          className="w-full max-w-[540px] h-[72px] flex items-center select-none font-sans relative transition-transform duration-300"
                          style={{
                            transform: rotation === 180 ? "rotate(180deg)" : "none",
                          }}
                        >
                          {/* Zone 1: Left 31mm Unprinted Rat-Tail */}
                          <div
                            style={{ width: `${(31 / 81) * 100}%` }}
                            className="h-full flex items-center justify-end overflow-hidden relative pr-0"
                          >
                            <div className="w-full h-[18px] bg-amber-50 border-t-2 border-b-2 border-l-2 border-dashed border-amber-400 rounded-l-full shadow-2xs flex items-center justify-center px-1 text-center">
                              <span className="text-[6.5px] font-mono font-bold text-amber-800 tracking-wider uppercase select-none truncate">
                                Rat-Tail (Blank)
                              </span>
                            </div>
                          </div>

                          {/* Zone 2 & 3: Right 50mm Head (25mm Spec Flap + 25mm MRP/Barcode/SKU Flap) */}
                          <div
                            style={{ width: `${(50 / 81) * 100}%` }}
                            className="h-full bg-white rounded-r-md shadow-md flex items-stretch overflow-hidden relative border border-slate-300 font-bold"
                          >
                            {/* Middle Flap: Brand / Model / Color + Size */}
                            <div
                              style={{ width: "50%" }}
                              className="h-full flex flex-col justify-between p-1.5 text-left overflow-hidden bg-white border-r border-dashed border-slate-300"
                            >
                              <span className="text-[8px] uppercase text-black font-extrabold truncate block leading-tight">
                                {(item.brand || item.name || item.category || "").toUpperCase()}
                              </span>
                              <span className="text-[7px] uppercase text-black font-bold truncate block leading-tight">
                                {(item.model || (item.name?.toUpperCase() !== (item.brand || "").toUpperCase() ? item.name : "") || "").toUpperCase()}
                              </span>
                              <div className="flex items-center justify-between text-[7px] text-black font-bold leading-tight">
                                <span className="truncate">{(item.colorCode || "").toUpperCase()}</span>
                                <span className="shrink-0 pr-1">{(item.size || "").toUpperCase()}</span>
                              </div>
                            </div>

                            {/* Right Flap: MRP.<price> / Barcode / SKU */}
                            <div
                              style={{ width: "50%" }}
                              className="h-full flex flex-col items-center justify-between text-center overflow-hidden bg-white py-1 px-1"
                            >
                              <span className="text-[8px] font-extrabold text-black leading-none">
                                {item.price && parseFloat(item.price) > 0 ? `MRP.${Math.round(parseFloat(item.price))}` : ""}
                              </span>
                              <div className="w-full flex items-center justify-center overflow-hidden">
                                <BarcodeSVG text={displaySku} height={15} barScale={0.8} className="w-[105px] h-4 flex items-center justify-center overflow-hidden" />
                              </div>
                              <span className="text-[7px] font-mono tracking-wider font-bold text-black leading-none truncate">
                                {displaySku}
                              </span>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div
                          className="w-full max-w-[540px] h-[72px] flex items-center select-none font-sans relative transition-transform duration-300"
                          style={{
                            transform: rotation === 180 ? "rotate(180deg)" : "none",
                          }}
                        >
                        {/* Left 50mm Head: 25mm Text Flap (Zone 1) + 25mm Barcode Flap (Zone 2) */}
                        <div
                          style={{ width: `${(50 / 81) * 100}%` }}
                          className={`h-full bg-white rounded-l-md shadow-md flex items-stretch overflow-hidden relative ${
                            borderStyle === "dashed"
                              ? "border-2 border-dashed border-slate-400"
                              : borderStyle === "solid"
                              ? "border border-black"
                              : "border border-slate-300"
                          } ${getFontClassName()} ${fontWeight === "bold" ? "font-bold" : "font-normal"}`}
                        >
                          {/* Zone 1: Left Text Flap (0 to 25mm) */}
                          <div
                            style={{ width: "50%" }}
                            className="h-full flex flex-col justify-between p-1 text-left overflow-hidden bg-white border-r border-dashed border-black"
                          >
                            <div className="w-full overflow-hidden">
                              <span className="text-[5.5px] uppercase tracking-wider text-black font-bold truncate block">
                                {formatStoreHeaderForLabel(customHeader || defaultCustomHeader, 15)}
                              </span>
                            </div>
                            <div className="w-full overflow-hidden leading-tight">
                              <span className="text-[7px] uppercase text-black font-black block truncate">
                                {item.category ? item.category.trim().toUpperCase() : "FRAME"}
                              </span>
                              <span className="text-[5.2px] text-black font-bold block truncate mt-0.5">
                                {displayTitle}
                              </span>
                            </div>
                            <div className="w-full overflow-hidden">
                              <span className="text-[7.5px] text-black font-black block">
                                {formattedPrice}
                              </span>
                            </div>
                          </div>

                          {/* Zone 2: Middle Barcode Flap (25mm to 50mm) */}
                          <div
                            style={{ width: "50%" }}
                            className="h-full flex flex-col items-center justify-center text-center overflow-hidden bg-white p-0.5"
                          >
                            <div className="w-full flex items-center justify-center overflow-hidden">
                              <BarcodeSVG text={displaySku} height={16} barScale={0.85} className="w-[110px] h-5 flex items-center justify-center overflow-hidden" />
                            </div>
                            {showSKU && showBarcodeText && (
                              <span className="text-[6px] font-mono tracking-wider font-bold text-black mt-0.5 truncate">
                                {displaySku}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Zone 3: Right 31mm Unprinted Rat-Tail (50mm to 81mm = 38.3%) */}
                        <div
                          style={{ width: `${(31 / 81) * 100}%` }}
                          className="h-full flex items-center justify-start overflow-hidden relative pl-0"
                        >
                          <div className="w-full h-[18px] bg-amber-50 border-t-2 border-b-2 border-r-2 border-dashed border-amber-400 rounded-r-full shadow-2xs flex items-center justify-center px-1 text-center relative">
                            <span className="text-[6.5px] font-mono font-bold text-amber-800 tracking-wider uppercase select-none truncate">
                              Zone 3: Rat-Tail (Blank)
                            </span>
                          </div>
                        </div>
                      </div>
                      )}

                      {/* Bottom Dimension Rulers matching physical specifications (25.0mm + 25.0mm + 31.0mm) */}
                      <div className="w-full max-w-[540px] flex items-center justify-between text-[8px] font-mono font-bold text-slate-400 mt-1.5 px-1">
                        <div
                          style={{ width: `${(25 / 81) * 100}%` }}
                          className="text-center text-indigo-600 truncate border-t border-indigo-300 pt-0.5"
                        >
                          ├── Zone 1 (25mm) ──┤
                        </div>
                        <div
                          style={{ width: `${(25 / 81) * 100}%` }}
                          className="text-center text-emerald-600 truncate border-t border-emerald-300 pt-0.5 ml-0.5"
                        >
                          ├── Zone 2 (25mm) ──┤
                        </div>
                        <div
                          style={{ width: `${(31 / 81) * 100}%` }}
                          className="text-center text-amber-700 truncate border-t border-amber-400 pt-0.5 ml-1"
                        >
                          ├── Zone 3: 31mm Tail ──┤
                        </div>
                      </div>
                    </div>
                  ) : currentSpec.type === "vertical-tag" ? (
                    currentSpec.heightMm === 81 ? (
                      // Specialized Vertical 81x12 mm NTK Flap Tag (12x81mm Continuous Roll)
                      <div className="flex flex-col items-center">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-[8px] font-mono font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-200">
                            12mm × 81mm Flap Tag
                          </span>
                          <span className="text-[8px] font-mono font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                            NTK Flap Standard ⭐
                          </span>
                        </div>
                        <div
                          className={`w-[44px] h-[304px] flex flex-col justify-start items-center select-none font-sans shadow-sm ${getFontClassName()} ${fontWeight === "bold" ? "font-bold" : "font-normal"}`}
                        >
                          {/* 51mm Head Body = Wing 1 (25.5mm) + Fold + Wing 2 (25.5mm) */}
                          <div className="w-full h-[192px] bg-white border border-dashed border-slate-700 rounded-t-sm shadow-xs flex flex-col overflow-hidden">
                            {/* Top Wing (Wing 1 - 96px tall, Rotated 90° along length) */}
                            <div className="w-full h-[96px] flex items-center justify-center overflow-hidden relative">
                              <div className="w-[88px] h-[38px] rotate-90 transform-gpu flex flex-col justify-between p-1 select-none leading-tight">
                                <div className="flex justify-between items-center w-full">
                                  <span className="text-[5.5px] uppercase font-bold text-black tracking-wider truncate max-w-[46px]">
                                    {formatStoreHeaderForLabel(customHeader || defaultCustomHeader, 15)}
                                  </span>
                                  {showPrice && (
                                    <span style={{ fontSize: `${Math.min(priceFontSize, 8.5)}px` }} className="text-black font-extrabold shrink-0">
                                      {formattedPrice}
                                    </span>
                                  )}
                                </div>
                                <div className="flex flex-col w-full overflow-hidden">
                                  {showBrand && (
                                    <span style={{ fontSize: `${Math.min(brandFontSize, 7.5)}px` }} className="text-black truncate block font-extrabold">
                                      {item.brand || "GENERIC"}
                                    </span>
                                  )}
                                  {showItemName && (
                                    <span style={{ fontSize: `${Math.min(descriptionFontSize, 6.5)}px` }} className="text-black truncate block mt-0.5">
                                      {displayTitle}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {/* Center Dotted Fold Guideline at 25.5mm */}
                            <div className="w-full h-0 border-t border-dashed border-slate-500 relative shrink-0" />

                            {/* Bottom Wing (Wing 2 - 96px tall, Barcode Rotated 90° along length) */}
                            <div className="w-full h-[96px] flex items-center justify-center overflow-hidden relative">
                              <div className="w-[88px] h-[38px] rotate-90 transform-gpu flex flex-col items-center justify-center select-none p-0.5">
                                <BarcodeSVG text={displaySku} height={18} barScale={0.8} className="w-[80px] h-5 flex items-center justify-center overflow-hidden" />
                                {showSKU && showBarcodeText && (
                                  <span className="text-[6.5px] font-mono font-bold text-black tracking-widest mt-0.5 truncate">
                                    {displaySku}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Adhesive-Free Tail (30mm = 112px, narrow 12px loop) */}
                          <div className="w-full h-[112px] flex flex-col items-center justify-start overflow-hidden bg-transparent shrink-0">
                            <div className="w-[12px] h-full border-x border-b border-dashed border-amber-400 bg-amber-50/80 rounded-b-md flex items-center justify-center">
                              <span className="text-[5px] font-mono font-bold text-amber-800 rotate-90 uppercase tracking-widest whitespace-nowrap">
                                TAIL
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    ) : (
                      // Specialized Vertical 100x15 mm Barbell Tag (15x100mm Narrow Strip Standard)
                      <div className="flex flex-col items-center">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-[8px] font-mono font-bold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                            15mm × 100mm Tag
                          </span>
                          <span className="text-[8px] font-mono font-semibold text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-100">
                            Fold at 50mm Center
                          </span>
                        </div>
                        <div
                          className={`w-[48px] h-[320px] flex flex-col justify-between items-center select-none font-sans shadow-sm ${getFontClassName()} ${fontWeight === "bold" ? "font-bold" : "font-normal"}`}
                        >
                          {/* Top Wing (Wing 1 - 48px wide x 122px tall: Vertical Rectangle, Rotated 90° along length) */}
                          <div className="w-full h-[122px] bg-white border border-dashed border-slate-400 rounded-t-sm shadow-xs flex items-center justify-center overflow-hidden relative">
                            <div className="w-[114px] h-[42px] rotate-90 transform-gpu flex flex-col justify-between p-1 select-none leading-tight">
                              <div className="flex justify-between items-center w-full">
                                <span className="text-[6px] uppercase font-bold text-slate-400 tracking-wider truncate max-w-[50px]">
                                  {formatStoreHeaderForLabel(customHeader || defaultCustomHeader, 15)}
                                </span>
                                {showPrice && (
                                  <span style={{ fontSize: `${Math.min(priceFontSize, 8.5)}px` }} className="text-indigo-600 font-extrabold shrink-0">
                                    {formattedPrice}
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-col w-full overflow-hidden">
                                {showBrand && (
                                  <span style={{ fontSize: `${Math.min(brandFontSize, 7.5)}px` }} className="text-slate-900 truncate block font-extrabold">
                                    {item.brand || "GENERIC"}
                                  </span>
                                )}
                                {showItemName && (
                                  <span style={{ fontSize: `${Math.min(descriptionFontSize, 6.5)}px` }} className="text-slate-600 truncate block mt-0.5">
                                    {displayTitle}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Center Narrow Tail / Strap (16px wide x 76px tall with 50mm Center Fold Divider) */}
                          <div className="w-[16px] h-[76px] bg-white border-x border-dashed border-slate-400 shadow-2xs flex flex-col items-center justify-center my-[-1px] z-1 relative">
                            <div className="w-full border-t border-dashed border-slate-400 absolute top-1/2 left-0 -translate-y-1/2" />
                            <span className="text-[5px] text-slate-400 font-bold uppercase tracking-widest rotate-90 select-none bg-white px-0.5 z-2">
                              FOLD
                            </span>
                          </div>

                          {/* Bottom Wing (Wing 2 - 48px wide x 122px tall: Vertical Rectangle, Barcode Rotated 90° along length) */}
                          <div className="w-full h-[122px] bg-white border border-dashed border-slate-400 rounded-b-sm shadow-xs flex items-center justify-center overflow-hidden relative">
                            <div className="w-[114px] h-[42px] rotate-90 transform-gpu flex flex-col items-center justify-center select-none p-1">
                              <BarcodeSVG text={displaySku} height={22} barScale={0.85} className="w-[104px] h-6 flex items-center justify-center overflow-hidden" />
                              {showSKU && showBarcodeText && (
                                <span className="text-[7px] font-mono font-bold text-slate-800 tracking-widest mt-0.5 truncate">
                                  {displaySku}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    )
                  ) : currentSpec.type === "tag" ? (
                    // Specialized 100x15 mm Butterfly Optical Tag
                    <div
                      className={`bg-white rounded-sm shadow-xl p-2 flex items-center justify-between transition-all select-none font-sans ${
                        borderStyle === "dashed"
                          ? "border-2 border-dashed border-slate-400"
                          : borderStyle === "solid"
                          ? "border border-black"
                          : "border-0 shadow-lg"
                      } ${getFontClassName()} ${fontWeight === "bold" ? "font-bold" : "font-normal"}`}
                      style={{ width: "420px", height: "68px" }}
                    >
                      {/* Left Wing */}
                      <div className="w-[160px] flex flex-col justify-center text-left leading-tight overflow-hidden pr-1">
                        {customHeader && (
                          <span className="text-[6px] uppercase tracking-wider text-slate-400 font-bold block truncate">
                            {formatStoreHeaderForLabel(customHeader, 15)}
                          </span>
                        )}
                        {showBrand && (
                          <span style={{ fontSize: `${brandFontSize}px` }} className="text-slate-900 truncate block font-extrabold">{item.brand || "GENERIC"}</span>
                        )}
                        {showItemName && (
                          <span style={{ fontSize: `${descriptionFontSize}px` }} className="text-slate-500 block truncate">{displayTitle}</span>
                        )}
                        {showPrice && (
                          <span style={{ fontSize: `${priceFontSize}px` }} className="text-indigo-600 font-extrabold block mt-0.5">{formattedPrice}</span>
                        )}
                      </div>

                      {/* Center Fold Bridge */}
                      <div className="w-[70px] h-full border-l border-r border-dashed border-slate-300 flex flex-col items-center justify-center px-1">
                        <span className="text-[6px] font-bold text-slate-400 tracking-widest uppercase">FOLD</span>
                        <span className="text-[5px] text-slate-300">——</span>
                      </div>

                      {/* Right Wing */}
                      <div className="w-[160px] flex flex-col items-center justify-center text-center overflow-hidden pl-1">
                        <BarcodeSVG text={displaySku} height={barcodeHeight} barScale={1.2} className="w-full max-w-[140px]" />
                        {showSKU && showBarcodeText && (
                          <span className="text-[8px] font-mono tracking-[0.15em] font-bold text-slate-800 mt-0.5">{displaySku}</span>
                        )}
                      </div>
                    </div>
                  ) : (
                    // Standard Rectangular Labels (50x25, 38x25, 40x30)
                    <div
                      className={`bg-white rounded-md shadow-xl p-3 flex flex-col justify-between transition-all select-none font-sans ${
                        borderStyle === "dashed"
                          ? "border-2 border-dashed border-slate-400"
                          : borderStyle === "solid"
                          ? "border border-black"
                          : "border-0 shadow-lg"
                      } ${getFontClassName()} ${fontWeight === "bold" ? "font-bold" : "font-normal"}`}
                      style={{
                        width: currentSpec.type === "compact" ? "270px" : currentSpec.type === "box" ? "280px" : "300px",
                        height: currentSpec.type === "compact" ? "170px" : currentSpec.type === "box" ? "200px" : "150px",
                        textAlign: alignment
                      }}
                    >
                      <div className="flex justify-between items-start">
                        <div className="flex flex-col min-w-0">
                          {customHeader && (
                            <span className="text-[7px] uppercase tracking-wider text-slate-400 mb-0.5 truncate block font-bold">
                              {formatStoreHeaderForLabel(customHeader, 20)}
                            </span>
                          )}
                          {showBrand && (
                            <span style={{ fontSize: `${brandFontSize}px` }} className="text-slate-800 truncate block font-extrabold">{item.brand || "GENERIC"}</span>
                          )}
                          {showItemName && (
                            <span style={{ fontSize: `${descriptionFontSize}px` }} className="text-slate-500 block truncate mt-0.5 max-w-[160px]">{displayTitle}</span>
                          )}
                        </div>
                        {showPrice && (
                          <div className="text-right">
                            <span style={{ fontSize: `${priceFontSize}px` }} className="text-indigo-600 font-extrabold">{formattedPrice}</span>
                          </div>
                        )}
                      </div>
                      <div className="flex flex-col items-center gap-0.5 mt-auto">
                        <BarcodeSVG text={displaySku} height={barcodeHeight} className="w-full max-w-[190px]" />
                        {showSKU && showBarcodeText && (
                          <span className="text-[9px] font-mono tracking-[0.2em] font-bold text-slate-700">{displaySku}</span>
                        )}
                      </div>
                    </div>
                  )
                ) : paperSize === "continuous" ? (
                  currentSpec.type === "dgum-flap" ? (
                    // ─── AUTHENTIC D-GUM FLAP CONTINUOUS ROLL MOCKUP ───
                    <div className="w-full flex flex-col items-center justify-center py-1">
                      <div className="w-[300px] bg-white border border-slate-300 rounded-xl shadow-md overflow-hidden transition-all">
                        {/* Spool Header */}
                        <div className="bg-gradient-to-r from-slate-800 via-slate-700 to-slate-900 text-white px-2.5 py-1.5 flex items-center justify-between text-[8px] font-bold">
                          <span className="flex items-center gap-1.5">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                            <span>FEED DIRECTION ↓</span>
                          </span>
                          <span className="font-mono text-slate-300 text-[8px]">
                            {dGumConfig.orientation === "horizontal"
                              ? `${dGumConfig.media.mediaWidthMm}mm Web (Horizontal)`
                              : `${dGumConfig.media.mediaWidthMm}mm Web (Vertical)`}
                          </span>
                        </div>

                        {/* Continuous Liner Web */}
                        <div className="bg-slate-200/90 px-2.5 py-2 border-b border-slate-300 space-y-2">
                          {Array.from({ length: Math.min(Number(printQuantity) || 1, 3) }).map((_, idx) => {
                            const headPct = Math.round(((dGumConfig.headLengthMm || 51) / (dGumConfig.totalLengthMm || 81)) * 100);
                            const tailPct = 100 - headPct;
                            if (layoutStyle === "precision-optics") {
                              const numP = item.price ? parseFloat(item.price) : 0;
                              const mrpStr = numP > 0 ? `MRP.${Math.round(numP)}` : "";
                              const brandStr = (item.brand || item.name || item.category || "").toUpperCase();
                              const modelStr = (item.model || (item.name?.toUpperCase() !== brandStr ? item.name : "") || "").toUpperCase();
                              return (
                                <div key={idx} className="w-full bg-white rounded-[2px] border border-slate-300 shadow-2xs p-1 flex items-stretch h-[40px]">
                                  {/* Left Tail (31mm) */}
                                  <div style={{ width: `${tailPct}%` }} className="flex items-center justify-center pr-1">
                                    <div className="w-full h-[10px] bg-amber-50/90 border border-dashed border-amber-300 rounded-l-full flex items-center justify-center">
                                      <span className="text-[4.5px] font-mono font-bold text-amber-700 uppercase">Tail</span>
                                    </div>
                                  </div>
                                  {/* Right Head (50mm = Middle Spec Flap + Right MRP/Barcode/SKU Flap) */}
                                  <div style={{ width: `${headPct}%` }} className="flex items-stretch border-l border-dashed border-slate-300 pl-1">
                                    <div className="w-1/2 pr-1 flex flex-col justify-between leading-none text-[5.2px] text-slate-900">
                                      <span className="font-extrabold truncate">{brandStr}</span>
                                      <span className="font-bold truncate">{modelStr}</span>
                                      <div className="flex items-center justify-between font-bold text-[5px]">
                                        <span className="truncate">{(item.colorCode || "").toUpperCase()}</span>
                                        <span>{(item.size || "").toUpperCase()}</span>
                                      </div>
                                    </div>
                                    <div className="border-r border-dashed border-slate-300 my-0.5" />
                                    <div className="w-1/2 pl-1 flex flex-col items-center justify-between leading-none">
                                      <span className="text-[5.5px] font-extrabold text-slate-900">{mrpStr}</span>
                                      <BarcodeSVG text={displaySku} height={11} barScale={0.65} className="w-full max-w-[65px] h-2.5 flex items-center justify-center overflow-hidden" />
                                      <span className="text-[4.5px] font-mono font-bold text-slate-800 tracking-wider truncate">{displaySku}</span>
                                    </div>
                                  </div>
                                </div>
                              );
                            }
                            return (
                              <div key={idx} className="w-full bg-white rounded-[2px] border border-slate-300 shadow-2xs p-1 flex items-stretch h-[34px]">
                                {/* Head Section (51mm / ~63%) */}
                                <div style={{ width: `${headPct}%` }} className="flex items-stretch border-r border-dashed border-slate-300 pr-1">
                                  {/* Wing 1 (25.5mm Front Flap) */}
                                  <div className="w-1/2 text-[5.5px] text-slate-600 truncate pr-1 flex flex-col justify-center leading-tight">
                                    <span className="font-bold text-slate-800 truncate">{item.brand || "OPTICAL"}</span>
                                    <span className="text-[#2563eb] font-extrabold">{formattedPrice}</span>
                                  </div>
                                  {/* Central Fold Indicator */}
                                  <div className="border-r border-dashed border-blue-400 my-0.5" />
                                  {/* Wing 2 (25.5mm Back Flap Barcode) */}
                                  <div className="w-1/2 flex flex-col items-center justify-center pl-1">
                                    <BarcodeSVG text={displaySku} height={12} barScale={0.7} className="w-full max-w-[65px] h-3 flex items-center justify-center overflow-hidden" />
                                    <span className="text-[4px] font-mono font-bold text-slate-700 tracking-wider truncate">
                                      {displaySku}
                                    </span>
                                  </div>
                                </div>
                                {/* Tail Section (30mm / ~37%) */}
                                <div style={{ width: `${tailPct}%` }} className="flex items-center justify-center pl-1">
                                  <div className="w-full h-[12px] bg-amber-50/90 border border-dashed border-amber-300 rounded-r-full flex items-center justify-center">
                                    <span className="text-[4.5px] font-mono font-bold text-amber-700 tracking-wider uppercase truncate">
                                      ◀ Tail ▶
                                    </span>
                                  </div>
                                </div>
                              </div>
                            );
                          })}

                          {/* Perforation Cut Guideline */}
                          <div className="pt-1 border-t-2 border-dashed border-indigo-400 flex items-center justify-between text-[7px] font-bold text-indigo-600 px-1">
                            <span>- - -</span>
                            <span className="uppercase tracking-wider">
                              {dGumConfig.media.feedLengthMm}mm Feed Pitch Cut
                            </span>
                            <span>- - -</span>
                          </div>
                        </div>
                      </div>

                      <p className="text-[10px] font-extrabold text-slate-700 mt-2 text-center">
                        D-Gum Flap Continuous Roll ({dGumConfig.media.mediaWidthMm}×{dGumConfig.media.feedLengthMm} mm)
                      </p>
                      <p className="text-[9px] text-slate-400 font-medium text-center">
                        Total {printQuantity} labels queued • Sensor pitch: {dGumConfig.media.feedLengthMm}mm
                      </p>
                    </div>
                  ) : currentSpec.type === "vertical-tag" ? (
                    // ─── AUTHENTIC MULTI-COLUMN VERTICAL ROLL MOCKUP ───
                    <div className="w-full flex flex-col items-center justify-center py-1">
                      <div className={`${currentSpec.rollCols === 1 ? "w-[68px]" : currentSpec.rollCols === 2 ? "w-[110px]" : "w-[154px]"} bg-white border border-slate-300 rounded-xl shadow-md overflow-hidden transition-all`}>
                        {/* Cylinder Spool Header */}
                        <div className="bg-gradient-to-r from-slate-800 via-slate-700 to-slate-900 text-white px-2 py-1.5 flex items-center justify-between text-[8px] font-bold">
                          <span className="flex items-center gap-1">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                            <span>FEED ↓</span>
                          </span>
                          <span className="font-mono text-slate-300 text-[7.5px]">
                            {currentSpec.rollWidthMm || currentSpec.widthMm}mm Web
                          </span>
                        </div>

                        {/* Continuous Paper Liner Web */}
                        <div className="bg-slate-200/90 px-1.5 py-2 border-b border-slate-300">
                          {/* Vertical Tags Grid (Side-by-Side Horizontally Across Web Width) */}
                          <div className="flex flex-row items-center justify-center gap-[3px]">
                            {Array.from({ length: currentSpec.rollCols || 2 }).map((_, colIdx) => (
                              <div key={colIdx} className="flex flex-col items-center shrink-0">
                                {/* Die-Cut Barbell Tag (15mm x 100mm Narrow Strip: 40px x 270px) */}
                                <div className="w-[40px] h-[270px] flex flex-col justify-between items-center select-none shadow-xs rounded-[2px] bg-white">
                                  {/* Top Flap (Wing 1 - 40px wide x 102px tall: Vertical Rectangle, Rotated 90° along length) */}
                                  <div className="w-full h-[102px] bg-white border border-slate-300 rounded-t-[2px] flex items-center justify-center overflow-hidden relative shadow-2xs">
                                    <div className="w-[94px] h-[34px] rotate-90 transform-gpu flex flex-col justify-between p-1 select-none leading-tight">
                                      <div className="flex justify-between items-center w-full">
                                        <span className="text-[4px] uppercase font-bold text-slate-400 tracking-wider truncate max-w-[42px]">
                                          {customHeader || "CLINICAL"}
                                        </span>
                                        <span className="text-[6.5px] font-extrabold text-[#2563eb] shrink-0">
                                          {formattedPrice}
                                        </span>
                                      </div>
                                      <div className="flex flex-col w-full overflow-hidden">
                                        <span className="text-[6px] font-bold text-slate-800 truncate block" title={displayTitle}>
                                          {displayTitle}
                                        </span>
                                        <span className="text-[4.5px] font-semibold text-slate-500 uppercase tracking-wide truncate block mt-0.5">
                                          {item.brand || item.category || "FRAME"}
                                        </span>
                                      </div>
                                    </div>
                                  </div>

                                  {/* Narrow Die-Cut Strap (13px wide x 66px tall with 50mm Center Fold Divider) */}
                                  <div className="w-[13px] h-[66px] bg-white border-x border-dashed border-slate-400 flex flex-col items-center justify-center my-[-1px] z-1 shadow-2xs relative">
                                    <div className="w-full border-t border-dashed border-slate-400 absolute top-1/2 left-0 -translate-y-1/2" />
                                    <span className="text-[4px] font-bold text-slate-400 tracking-widest rotate-90 select-none bg-white px-0.5 z-2">
                                      FOLD
                                    </span>
                                  </div>

                                  {/* Bottom Flap with Barcode (Wing 2 - 40px wide x 102px tall: Vertical Rectangle, Rotated 90° along length) */}
                                  <div className="w-full h-[102px] bg-white border border-slate-300 rounded-b-[2px] flex items-center justify-center overflow-hidden relative shadow-2xs">
                                    <div className="w-[94px] h-[34px] rotate-90 transform-gpu flex flex-col items-center justify-center select-none p-0.5">
                                      <BarcodeSVG text={displaySku} height={14} barScale={0.72} className="w-[86px] h-3.5 flex items-center justify-center overflow-hidden" />
                                      {showSKU && showBarcodeText && (
                                        <span className="text-[4.5px] font-mono font-bold text-slate-700 tracking-wider mt-0.5 truncate">
                                          {displaySku}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                                <span className="text-[7px] font-mono font-bold text-slate-600 bg-white/90 px-1 py-0.5 rounded border border-slate-300 mt-1 shadow-2xs">
                                  #{colIdx + 1}
                                </span>
                              </div>
                            ))}
                          </div>

                          {/* Perforation / Feed Pitch Cut Guideline */}
                          <div className="pt-1.5 mt-1 border-t-2 border-dashed border-indigo-400 flex items-center justify-between text-[7px] font-bold text-indigo-600 px-1">
                            <span>- - -</span>
                            <span className="uppercase tracking-wider">{currentSpec.rollHeightMm || 100}mm Feed Pitch Cut</span>
                            <span>- - -</span>
                          </div>

                          {/* Next Row Peek (Showing Continuous Flow) */}
                          <div className="flex flex-row items-center justify-center gap-[3px] opacity-40 mt-1">
                            {Array.from({ length: currentSpec.rollCols || 2 }).map((_, nextIdx) => (
                              <div key={nextIdx} className="w-[40px] h-6 bg-white border border-slate-300 rounded-t-[2px] flex items-center justify-center text-[5.5px] font-mono font-bold text-slate-600">
                                #{(currentSpec.rollCols || 2) + nextIdx + 1}
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>

                      <p className="text-[10px] font-extrabold text-slate-700 mt-2 text-center">
                        Continuous Thermal Roll ({currentSpec.rollWidthMm || currentSpec.widthMm}×{currentSpec.rollHeightMm || currentSpec.heightMm} mm)
                      </p>
                      <p className="text-[9px] text-slate-400 font-medium text-center">
                        {currentSpec.rollCols}-Across Vertical Tag Roll • {currentSpec.rollHeightMm || 100}mm feed length per pitch • Quantity: <strong className="text-slate-700">{printQuantity} labels</strong>
                      </p>
                    </div>
                  ) : (
                    // Standard Box Continuous Roll Mockup
                    <div className="w-full h-full p-2 flex flex-col items-center justify-center">
                      <div className="w-[190px] bg-slate-300/80 rounded-xl p-2.5 border border-slate-400 shadow-inner flex flex-col items-center">
                        <div className="text-[9px] font-extrabold text-slate-500 uppercase tracking-wider mb-1.5 flex items-center gap-1">
                          <span>FEED DIRECTION ↓</span>
                        </div>
                        <div className="w-full bg-white rounded-lg border border-slate-300 p-2 shadow-xs space-y-2">
                          {Array.from({ length: Math.min(Number(printQuantity) || 1, 3) }).map((_, i) => (
                            <div key={i} className="h-10 border border-dashed border-indigo-400 bg-indigo-50/60 rounded-xs flex items-center justify-between px-2 text-[8px] text-slate-700">
                              <span className="font-extrabold">LABEL #{i+1}</span>
                              <div className="w-12 h-4 bg-slate-800 rounded-[1px] opacity-80" />
                            </div>
                          ))}
                        </div>
                      </div>
                      <p className="text-[10px] font-extrabold text-slate-500 mt-2 uppercase tracking-wide text-center">
                        Continuous Roll ({currentSpec.rollWidthMm || currentSpec.widthMm}×{currentSpec.rollHeightMm || currentSpec.heightMm}mm)
                      </p>
                    </div>
                  )
                ) : (
                  // SHEET PREVIEW
                  <div className="w-full h-full p-3 flex flex-col items-center justify-center">
                    <div 
                      className="bg-white aspect-[1/1.414] w-[160px] shadow-2xl border border-slate-200 p-1.5 grid gap-0.5"
                      style={{ 
                        gridTemplateColumns: `repeat(${paperSize === "a4" ? currentSpec.a4Cols : currentSpec.a5Cols}, minmax(0, 1fr))` 
                      }}
                    >
                      {Array.from({ length: paperSize === "a4" ? currentSpec.a4Total : currentSpec.a5Total }).map((_, i) => {
                        const isFilled = i < (Number(printQuantity) || 0);
                        return (
                          <div
                            key={i}
                            className={`border rounded-[1px] transition-colors ${
                              currentSpec.type === "dgum-flap"
                                ? "aspect-[6.75/1]"
                                : currentSpec.type === "tag" || currentSpec.type === "vertical-tag"
                                ? "aspect-[6/1]"
                                : "aspect-[2/1]"
                            } ${
                              isFilled
                                ? "bg-indigo-500/20 border-indigo-500/40"
                                : "bg-slate-50 border-slate-200 opacity-20"
                            }`}
                          />
                        );
                      })}
                    </div>
                    <p className="text-[10px] font-extrabold text-slate-500 mt-2 uppercase tracking-wide text-center">
                      Visualizing {printQuantity} labels on {paperSize.toUpperCase()} sheet ({paperSize === "a4" ? `${currentSpec.a4Cols}×${currentSpec.a4Rows}` : `${currentSpec.a5Cols}×${currentSpec.a5Rows}`} Grid)
                    </p>
                  </div>
                )}
              </div>

              {/* Spool Commands Card */}
              <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
                <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                  <Settings className="w-4 h-4 text-indigo-600" />
                  <h4 className="font-extrabold text-slate-800 text-xs uppercase tracking-wider">Spool Parameters</h4>
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <div>
                    <span className="block text-slate-400 font-semibold text-[8px] mb-0.5">Quantity:</span>
                    <span className="text-indigo-600 font-extrabold">{printQuantity} labels</span>
                  </div>
                  <div>
                    <span className="block text-slate-400 font-semibold text-[8px] mb-0.5">Label Size:</span>
                    <span className="text-slate-800 font-extrabold">{currentSpec.displayName}</span>
                  </div>
                  <div className="col-span-2 pt-2 border-t border-slate-50">
                    <span className="block text-slate-400 font-semibold text-[8px] mb-0.5">Print Target:</span>
                    <span className="text-slate-700">
                      {paperSize === "continuous"
                        ? currentSpec.type === "dgum-flap"
                          ? `D-Gum Thermal Roll (${dGumConfig.media.mediaWidthMm}×${dGumConfig.media.feedLengthMm}mm • ${dGumConfig.orientation === "horizontal" ? "Horizontal Web" : "Vertical Web"})`
                          : `Continuous Thermal Roll (${currentSpec.rollWidthMm || currentSpec.widthMm}×${currentSpec.rollHeightMm || currentSpec.heightMm}mm${currentSpec.rollCols ? ` • ${currentSpec.rollCols}-Across` : ""})`
                        : `${paperSize.toUpperCase()} Sheet Grid (${paperSize === "a4" ? `${currentSpec.a4Cols}×${currentSpec.a4Rows} = ${currentSpec.a4Total}` : `${currentSpec.a5Cols}×${currentSpec.a5Rows} = ${currentSpec.a5Total}`} labels/page)`}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Desktop Printer Bridge Controls */}
            <div className="pt-3">
              <DesktopPrinterBar active={isOpen} onChange={setDesktopPrinter} />
            </div>

            {/* Print Action Buttons */}
            <div className="pt-3 space-y-2.5">
              <button
                type="button"
                disabled={isPrinting}
                onClick={handlePrint}
                className="w-full bg-[#00a86b] hover:bg-[#008f5a] text-white py-3 px-4 rounded-xl font-extrabold text-xs uppercase tracking-widest flex justify-center items-center gap-2 shadow-lg hover:shadow-xl transition-all active:scale-[0.98] cursor-pointer disabled:opacity-60"
              >
                <Printer className="w-4 h-4" />
                {isPrinting
                  ? "Sending to Printer..."
                  : desktopPrinter.reachable && desktopPrinter.engineMode !== "BROWSER"
                  ? `1-Click Print ${printQuantity} Labels`
                  : `Print ${printQuantity} Labels (${currentSpec.displayName})`}
                <Bolt className="w-4 h-4 ml-0.5 text-amber-200 fill-current animate-pulse" />
              </button>

              <button
                type="button"
                onClick={handleDownloadTSPL}
                className="w-full bg-slate-800 hover:bg-slate-900 text-white py-2.5 px-4 rounded-xl font-extrabold text-xs uppercase tracking-wider flex justify-center items-center gap-2 shadow-sm transition-all active:scale-[0.98] cursor-pointer"
                title="Direct TSPL2 for TSC TTP-244 Plus (Bypasses Windows Print Driver)"
              >
                <Download className="w-4 h-4 text-emerald-400" />
                Download .PRN (Direct TSC Thermal)
              </button>
            </div>

          </div>
        </div>

        {/* Modal Footer */}
        <footer className="bg-white border-t border-slate-200 p-4 flex justify-between items-center shrink-0">
          <button
            type="button"
            className="px-5 py-2.5 text-slate-500 hover:text-slate-800 font-bold text-xs hover:bg-slate-50 border border-slate-200 rounded-xl transition-colors cursor-pointer"
            onClick={onClose}
          >
            Close Designer
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleDownloadTSPL}
              className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 rounded-xl font-extrabold text-xs uppercase tracking-wider flex items-center gap-2 transition-all active:scale-[0.98] cursor-pointer"
              title="Direct Raw TSPL2 for TSC TTP-244 Plus"
            >
              <Download className="w-4 h-4 text-emerald-600" />
              Direct Thermal (.PRN)
            </button>

            <button
              type="button"
              disabled={isPrinting}
              onClick={handlePrint}
              className="bg-[#00a86b] hover:bg-[#008f5a] text-white py-2.5 px-6 rounded-xl font-extrabold text-xs uppercase tracking-widest flex items-center gap-2 shadow-md hover:shadow-lg transition-all active:scale-[0.98] cursor-pointer disabled:opacity-60"
            >
              <Printer className="w-4 h-4" />
              {isPrinting ? "Printing..." : "Print Labels Now"}
            </button>
          </div>
        </footer>

      </div>
    </div>
  );
}
