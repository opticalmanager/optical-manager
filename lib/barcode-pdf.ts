import type { jsPDF } from "jspdf";
import {
  BarcodeItem,
  BarcodeLabelOptions,
  DEFAULT_DGUM_CONFIG,
  LabelSpec,
  PaperSize,
  encodeCode128Pattern,
  encodeCode39,
  formatStoreHeaderForLabel,
  getDefaultStoreHeader,
  recalculateDGumSections,
  resolveDisplayTitle,
  resolvePrintPageDimensionsMm,
} from "@/utils/barcode.utils";

export interface BarcodePdfExportOptions extends BarcodeLabelOptions {
  paperSize?: PaperSize;
  rotation?: 0 | 180;
  fileName?: string;
}

export interface PdfSheetGridLayout {
  pageWidthMm: number;
  pageHeightMm: number;
  cols: number;
  rows: number;
  labelsPerPage: number;
  startXMm: number;
  startYMm: number;
  colGapMm: number;
  rowGapMm: number;
}

/**
 * Normalizes text to printable WinAnsi / ASCII characters compatible with built-in PDF Type1 fonts.
 */
function toPdfSafeText(raw?: string | null): string {
  if (!raw) return "";
  return raw
    .replace(/₹/g, "Rs. ")
    .replace(/×/g, "x")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Truncates text cleanly so it fits inside `maxWidthMm` at the active jsPDF font/size.
 */
function fitPdfText(pdf: jsPDF, rawText: string, maxWidthMm: number): string {
  const safe = toPdfSafeText(rawText);
  if (!safe || maxWidthMm <= 0) return "";
  if (pdf.getTextWidth(safe) <= maxWidthMm) return safe;

  const ellipsis = "..";
  const ellipsisW = pdf.getTextWidth(ellipsis);
  let low = 0;
  let high = safe.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const candidate = safe.slice(0, mid);
    if (pdf.getTextWidth(candidate) + ellipsisW <= maxWidthMm) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return low > 0 ? `${safe.slice(0, low).trimEnd()}${ellipsis}` : "";
}

function getBarcodeRuns(
  code: string,
  symbology: "code128" | "code39" = "code128"
): { totalModules: number; runs: Array<{ x: number; width: number }> } {
  if (symbology === "code39") {
    const pattern = encodeCode39(code);
    const runs: Array<{ x: number; width: number }> = [];
    let i = 0;
    while (i < pattern.length) {
      const bit = pattern[i];
      let len = 0;
      while (i + len < pattern.length && pattern[i + len] === bit) len++;
      if (bit === "1") runs.push({ x: i, width: len });
      i += len;
    }
    return { totalModules: Math.max(1, pattern.length), runs };
  }

  const { totalModules, rects } = encodeCode128Pattern(code);
  return { totalModules: Math.max(1, totalModules), runs: rects };
}

/**
 * Coordinate helper that supports transparent 180-degree label rotation without duplicating label geometry.
 */
function createBoxCanvas(
  pdf: jsPDF,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  rotation: 0 | 180
) {
  const isFlipped = rotation === 180;

  return {
    rect(x: number, y: number, w: number, h: number, style: "F" | "S" | "FD" = "F") {
      const absX = isFlipped ? boxX + boxW - (x + w) : boxX + x;
      const absY = isFlipped ? boxY + boxH - (y + h) : boxY + y;
      pdf.rect(absX, absY, w, h, style);
    },
    roundedRect(
      x: number,
      y: number,
      w: number,
      h: number,
      rx: number,
      ry: number,
      style: "S" | "F" | "FD" = "S"
    ) {
      const absX = isFlipped ? boxX + boxW - (x + w) : boxX + x;
      const absY = isFlipped ? boxY + boxH - (y + h) : boxY + y;
      pdf.roundedRect(absX, absY, w, h, rx, ry, style);
    },
    line(x1: number, y1: number, x2: number, y2: number) {
      const ax1 = isFlipped ? boxX + boxW - x1 : boxX + x1;
      const ay1 = isFlipped ? boxY + boxH - y1 : boxY + y1;
      const ax2 = isFlipped ? boxX + boxW - x2 : boxX + x2;
      const ay2 = isFlipped ? boxY + boxH - y2 : boxY + y2;
      pdf.line(ax1, ay1, ax2, ay2);
    },
    text(
      str: string,
      x: number,
      y: number,
      opts?: {
        align?: "left" | "center" | "right";
        angle?: number;
        baseline?: "alphabetic" | "top" | "middle" | "bottom";
      }
    ) {
      if (!str) return;
      const absX = isFlipped ? boxX + boxW - x : boxX + x;
      const absY = isFlipped ? boxY + boxH - y : boxY + y;
      const baseAngle = opts?.angle ?? 0;
      const effAngle = isFlipped ? (baseAngle + 180) % 360 : baseAngle;
      pdf.text(str, absX, absY, {
        align: opts?.align,
        angle: effAngle !== 0 ? effAngle : undefined,
        baseline: opts?.baseline,
      });
    },
  };
}

function drawVectorBarcodeInBox(
  pdf: jsPDF,
  canvas: ReturnType<typeof createBoxCanvas>,
  skuCode: string,
  x: number,
  y: number,
  w: number,
  h: number,
  options: { symbology?: "code128" | "code39"; vertical?: boolean }
) {
  const { totalModules, runs } = getBarcodeRuns(skuCode, options.symbology || "code128");
  pdf.setFillColor(0, 0, 0);

  if (options.vertical) {
    const quiet = Math.min(1.8, h * 0.08);
    const span = Math.max(4, h - quiet * 2);
    const modH = span / totalModules;
    const startY = y + quiet;
    for (const run of runs) {
      canvas.rect(x, startY + run.x * modH, w, run.width * modH, "F");
    }
    return;
  }

  const quiet = Math.min(2.0, w * 0.08);
  const span = Math.max(4, w - quiet * 2);
  const modW = span / totalModules;
  const startX = x + (w - totalModules * modW) / 2;
  for (const run of runs) {
    canvas.rect(startX + run.x * modW, y, run.width * modW, h, "F");
  }
}

function drawCutBorderIfNeeded(
  pdf: jsPDF,
  canvas: ReturnType<typeof createBoxCanvas>,
  w: number,
  h: number,
  borderStyle: "dashed" | "solid" | "none",
  isSheet: boolean
) {
  if (borderStyle === "none" && !isSheet) return;
  if (borderStyle === "solid") {
    pdf.setDrawColor(15, 23, 42);
    pdf.setLineWidth(0.2);
    pdf.setLineDashPattern([], 0);
    canvas.rect(0, 0, w, h, "S");
    return;
  }
  if (isSheet) {
    pdf.setDrawColor(148, 163, 184);
    pdf.setLineWidth(0.18);
    pdf.setLineDashPattern([1.0, 0.8], 0);
    canvas.rect(0, 0, w, h, "S");
    pdf.setLineDashPattern([], 0);
  }
}

function resolveLabelMetadata(item: BarcodeItem, spec: LabelSpec, options?: BarcodePdfExportOptions) {
  const rawHeader =
    options?.customHeader &&
    options.customHeader.trim() &&
    options.customHeader.trim().toUpperCase() !== "CLINICAL OPTICAL"
      ? options.customHeader.trim()
      : getDefaultStoreHeader("OPTICAL STORE");
  const headerText = toPdfSafeText(
    formatStoreHeaderForLabel(rawHeader, spec.type === "standard" || spec.type === "box" || spec.type === "compact" ? 22 : 16)
  );

  const numPrice = item.price ? parseFloat(item.price) : 0;
  const priceText =
    options?.showPrice !== false && numPrice > 0
      ? `Rs. ${numPrice.toLocaleString("en-IN")}/-`
      : "";

  const cleanCategory = toPdfSafeText(item.category ? item.category.trim().toUpperCase() : "FRAME");
  const brandText = toPdfSafeText(item.brand || item.category || "OPTICAL");
  const displayTitle = toPdfSafeText(
    resolveDisplayTitle(item.name, item.category, item.brand, item.model, item.productCode || item.sku)
  );
  const fallbackSku = item.category
    ? `${item.category.slice(0, 3).toUpperCase()}-GEN-00001`
    : "FRM-GEN-00001";
  const skuCode = toPdfSafeText(item.sku || fallbackSku) || fallbackSku;

  return {
    headerText,
    priceText,
    cleanCategory,
    brandText,
    displayTitle,
    skuCode,
    showBrand: options?.showBrand ?? true,
    showItemName: options?.showItemName ?? true,
    showPrice: options?.showPrice ?? true,
    showSKU: (options?.showSKU ?? true) && (options?.showBarcodeText ?? true),
    symbology: options?.symbology || "code128",
    borderStyle: options?.borderStyle ?? "dashed",
  };
}

function drawDGumFlapLabelPdf(
  pdf: jsPDF,
  originX: number,
  originY: number,
  item: BarcodeItem,
  spec: LabelSpec,
  options: BarcodePdfExportOptions,
  isSheet: boolean
) {
  const cfg = options.dGumConfig || spec.dGumConfig || DEFAULT_DGUM_CONFIG;
  const sections = recalculateDGumSections(
    cfg.section1LengthMm,
    cfg.foldSectionLengthMm,
    cfg.totalLengthMm
  );
  const s1Mm = sections.section1LengthMm;
  const s2Mm = sections.section2LengthMm;
  const totalLengthMm = cfg.totalLengthMm || 81;
  const tagWidthMm = cfg.widthMm || 12;
  const isVerticalFeed = cfg.orientation === "vertical";
  const meta = resolveLabelMetadata(item, spec, options);

  if (isVerticalFeed) {
    const canvas = createBoxCanvas(pdf, originX, originY, tagWidthMm, totalLengthMm, options.rotation || 0);
    const headLen = cfg.headLengthMm || s1Mm + s2Mm;
    const tailLen = cfg.tailLengthMm || Math.max(0, totalLengthMm - headLen);

    if (isSheet) {
      pdf.setDrawColor(100, 116, 139);
      pdf.setLineWidth(0.18);
      pdf.setLineDashPattern([0.9, 0.7], 0);
      canvas.roundedRect(0.2, 0.2, tagWidthMm - 0.4, headLen - 0.2, 0.8, 0.8, "S");
      if (tailLen > 2) {
        const tailW = cfg.tailThicknessMm || 2.8;
        canvas.roundedRect((tagWidthMm - tailW) / 2, headLen, tailW, tailLen - 0.3, 1.0, 1.0, "S");
      }
      pdf.setLineDashPattern([], 0);
    }

    // Center fold divider
    pdf.setDrawColor(0, 0, 0);
    pdf.setLineWidth(0.22);
    pdf.setLineDashPattern([0.7, 0.5], 0);
    canvas.line(0.4, s1Mm, tagWidthMm - 0.4, s1Mm);
    pdf.setLineDashPattern([], 0);

    // Wing 1 rotated clockwise (-90deg): header/price on top edge, brand/title below
    const wingLenAvail = Math.max(10, s1Mm - 2.4);
    pdf.setTextColor(0, 0, 0);
    pdf.setFont("helvetica", "bold");

    if (meta.headerText) {
      pdf.setFontSize(4.8);
      canvas.text(fitPdfText(pdf, meta.headerText, wingLenAvail * 0.56), tagWidthMm - 2.2, 1.2, {
        angle: -90,
        baseline: "middle",
      });
    }
    if (meta.priceText) {
      pdf.setFontSize(6.5);
      canvas.text(fitPdfText(pdf, meta.priceText, wingLenAvail * 0.44), tagWidthMm - 2.2, s1Mm - 1.2, {
        angle: -90,
        align: "right",
        baseline: "middle",
      });
    }
    if (meta.showBrand) {
      pdf.setFontSize(6.2);
      canvas.text(fitPdfText(pdf, meta.cleanCategory, wingLenAvail), tagWidthMm * 0.52, 1.2, {
        angle: -90,
        baseline: "middle",
      });
    }
    if (meta.showItemName && meta.displayTitle) {
      pdf.setFontSize(5.0);
      canvas.text(fitPdfText(pdf, meta.displayTitle, wingLenAvail), 2.3, 1.2, {
        angle: -90,
        baseline: "middle",
      });
    }

    // Wing 2 rotated barcode + SKU
    const barcodeW = Math.max(4.5, tagWidthMm - 4.2);
    drawVectorBarcodeInBox(
      pdf,
      canvas,
      meta.skuCode,
      tagWidthMm - 1.3 - barcodeW,
      s1Mm + 1.0,
      barcodeW,
      Math.max(10, s2Mm - 2.0),
      { symbology: meta.symbology, vertical: true }
    );
    if (meta.showSKU) {
      pdf.setFont("courier", "bold");
      pdf.setFontSize(5.0);
      canvas.text(fitPdfText(pdf, meta.skuCode, s2Mm - 2.0), 1.6, s1Mm + s2Mm / 2, {
        angle: -90,
        align: "center",
        baseline: "middle",
      });
    }
    return;
  }

  // Horizontal D-Gum Flap Tag (e.g. 81x12mm or 100x15mm)
  const canvas = createBoxCanvas(pdf, originX, originY, totalLengthMm, tagWidthMm, options.rotation || 0);
  drawCutBorderIfNeeded(pdf, canvas, totalLengthMm, tagWidthMm, meta.borderStyle, isSheet);

  const scaleY = tagWidthMm / 12;
  const padX = 1.0;
  const maxTextW = Math.max(10, s1Mm - padX * 2);

  pdf.setTextColor(0, 0, 0);
  pdf.setFont("helvetica", "bold");

  if (meta.headerText) {
    pdf.setFontSize(tagWidthMm >= 15 ? 5.8 : 4.8);
    canvas.text(fitPdfText(pdf, meta.headerText, maxTextW), padX, 2.2 * scaleY);
  }
  if (meta.showBrand) {
    pdf.setFontSize(tagWidthMm >= 15 ? 7.4 : 6.2);
    canvas.text(fitPdfText(pdf, meta.cleanCategory, maxTextW), padX, 4.7 * scaleY);
  }
  if (meta.showItemName && meta.displayTitle) {
    pdf.setFontSize(tagWidthMm >= 15 ? 5.8 : 4.8);
    canvas.text(fitPdfText(pdf, meta.displayTitle, maxTextW), padX, 7.1 * scaleY);
  }
  if (meta.priceText) {
    pdf.setFontSize(tagWidthMm >= 15 ? 8.2 : 7.0);
    canvas.text(fitPdfText(pdf, meta.priceText, maxTextW), padX, 10.2 * scaleY);
  }

  // Dashed vertical fold divider at X = s1Mm
  pdf.setDrawColor(0, 0, 0);
  pdf.setLineWidth(0.24);
  pdf.setLineDashPattern([0.6, 0.5], 0);
  canvas.line(s1Mm, 0.3, s1Mm, tagWidthMm - 0.3);
  pdf.setLineDashPattern([], 0);

  // Wing 2 Barcode + SKU
  const barcodeTop = 0.8 * scaleY;
  const barcodeH = Math.max(4.5, tagWidthMm - 3.6 * scaleY);
  drawVectorBarcodeInBox(
    pdf,
    canvas,
    meta.skuCode,
    s1Mm + 0.8,
    barcodeTop,
    Math.max(10, s2Mm - 1.6),
    barcodeH,
    { symbology: meta.symbology, vertical: false }
  );

  if (meta.showSKU) {
    pdf.setFont("courier", "bold");
    pdf.setFontSize(tagWidthMm >= 15 ? 6.0 : 5.2);
    canvas.text(
      fitPdfText(pdf, meta.skuCode, Math.max(8, s2Mm - 1.6)),
      s1Mm + s2Mm / 2,
      tagWidthMm - 0.9 * scaleY,
      { align: "center" }
    );
  }
}

function drawVerticalTagLabelPdf(
  pdf: jsPDF,
  originX: number,
  originY: number,
  item: BarcodeItem,
  spec: LabelSpec,
  options: BarcodePdfExportOptions,
  isSheet: boolean
) {
  const tagWidthMm = spec.widthMm;
  const totalHeightMm = spec.heightMm;
  const canvas = createBoxCanvas(pdf, originX, originY, tagWidthMm, totalHeightMm, options.rotation || 0);
  const meta = resolveLabelMetadata(item, spec, options);

  const is81 = totalHeightMm <= 85;
  const wing1Len = is81 ? 25.5 : 38.0;
  const bridgeLen = is81 ? 0 : 24.0;
  const wing2Start = is81 ? 25.5 : 62.0;
  const wing2Len = is81 ? 25.5 : 38.0;
  const headTotal = is81 ? 51.0 : 100.0;

  if (isSheet) {
    pdf.setDrawColor(71, 85, 105);
    pdf.setLineWidth(0.18);
    if (is81) {
      canvas.roundedRect(0.2, 0.2, tagWidthMm - 0.4, headTotal - 0.2, 0.8, 0.8, "S");
      const tailW = 2.8;
      canvas.roundedRect((tagWidthMm - tailW) / 2, headTotal, tailW, 29.7, 1.0, 1.0, "S");
    } else {
      canvas.roundedRect(0.2, 0.2, tagWidthMm - 0.4, wing1Len - 0.2, 0.8, 0.8, "S");
      canvas.rect((tagWidthMm - 5.0) / 2, wing1Len, 5.0, bridgeLen, "S");
      canvas.roundedRect(0.2, wing2Start, tagWidthMm - 0.4, wing2Len - 0.2, 0.8, 0.8, "S");
    }
  }

  // Fold line
  const foldY = is81 ? wing1Len : wing1Len + bridgeLen / 2;
  pdf.setDrawColor(0, 0, 0);
  pdf.setLineWidth(0.22);
  pdf.setLineDashPattern([0.7, 0.5], 0);
  if (is81) {
    canvas.line(0.4, foldY, tagWidthMm - 0.4, foldY);
  } else {
    canvas.line((tagWidthMm - 5.0) / 2, foldY, (tagWidthMm + 5.0) / 2, foldY);
  }
  pdf.setLineDashPattern([], 0);

  // Wing 1 vertical text (clockwise -90 deg)
  const wingLenAvail = wing1Len - 2.4;
  pdf.setTextColor(0, 0, 0);
  pdf.setFont("helvetica", "bold");

  if (meta.headerText) {
    pdf.setFontSize(is81 ? 4.8 : 5.6);
    canvas.text(fitPdfText(pdf, meta.headerText, wingLenAvail * 0.55), tagWidthMm - 2.2, 1.2, {
      angle: -90,
      baseline: "middle",
    });
  }
  if (meta.priceText) {
    pdf.setFontSize(is81 ? 6.5 : 7.8);
    canvas.text(fitPdfText(pdf, meta.priceText, wingLenAvail * 0.45), tagWidthMm - 2.2, wing1Len - 1.2, {
      angle: -90,
      align: "right",
      baseline: "middle",
    });
  }
  if (meta.showBrand) {
    pdf.setFontSize(is81 ? 6.2 : 7.2);
    canvas.text(fitPdfText(pdf, meta.brandText, wingLenAvail), tagWidthMm * 0.52, 1.2, {
      angle: -90,
      baseline: "middle",
    });
  }
  if (meta.showItemName && meta.displayTitle) {
    pdf.setFontSize(is81 ? 5.0 : 5.8);
    canvas.text(fitPdfText(pdf, meta.displayTitle, wingLenAvail), 2.3, 1.2, {
      angle: -90,
      baseline: "middle",
    });
  }

  // Wing 2 vertical vector barcode + SKU
  const barcodeW = Math.max(4.5, tagWidthMm - 4.4);
  drawVectorBarcodeInBox(
    pdf,
    canvas,
    meta.skuCode,
    tagWidthMm - 1.4 - barcodeW,
    wing2Start + 1.0,
    barcodeW,
    wing2Len - 2.0,
    { symbology: meta.symbology, vertical: true }
  );

  if (meta.showSKU) {
    pdf.setFont("courier", "bold");
    pdf.setFontSize(is81 ? 5.0 : 5.8);
    canvas.text(
      fitPdfText(pdf, meta.skuCode, wing2Len - 2.0),
      1.7,
      wing2Start + wing2Len / 2,
      { angle: -90, align: "center", baseline: "middle" }
    );
  }
}

function drawHorizontalTagLabelPdf(
  pdf: jsPDF,
  originX: number,
  originY: number,
  item: BarcodeItem,
  spec: LabelSpec,
  options: BarcodePdfExportOptions,
  isSheet: boolean
) {
  const { widthMm, heightMm } = spec;
  const canvas = createBoxCanvas(pdf, originX, originY, widthMm, heightMm, options.rotation || 0);
  const meta = resolveLabelMetadata(item, spec, options);

  drawCutBorderIfNeeded(pdf, canvas, widthMm, heightMm, meta.borderStyle, isSheet);

  const leftW = 38;
  const foldW = 18;
  const rightStart = leftW + foldW + 2;
  const rightW = Math.max(20, widthMm - rightStart - 2);

  pdf.setTextColor(0, 0, 0);
  pdf.setFont("helvetica", "bold");
  if (meta.headerText) {
    pdf.setFontSize(5.5);
    canvas.text(fitPdfText(pdf, meta.headerText, leftW - 2), 2.0, 2.8);
  }
  if (meta.showBrand) {
    pdf.setFontSize(7.5);
    canvas.text(fitPdfText(pdf, meta.brandText, leftW - 2), 2.0, 5.8);
  }
  if (meta.showItemName && meta.displayTitle) {
    pdf.setFontSize(6.0);
    canvas.text(fitPdfText(pdf, meta.displayTitle, leftW - 2), 2.0, 8.7);
  }
  if (meta.priceText) {
    pdf.setFontSize(8.5);
    canvas.text(fitPdfText(pdf, meta.priceText, leftW - 2), 2.0, 12.6);
  }

  // Fold lines
  pdf.setDrawColor(148, 163, 184);
  pdf.setLineWidth(0.2);
  pdf.setLineDashPattern([0.7, 0.5], 0);
  canvas.line(40, 0.4, 40, heightMm - 0.4);
  canvas.line(58, 0.4, 58, heightMm - 0.4);
  pdf.setLineDashPattern([], 0);

  pdf.setTextColor(100, 116, 139);
  pdf.setFontSize(5.0);
  canvas.text("FOLD", 49, heightMm / 2 + 0.6, { align: "center" });

  // Right barcode + SKU
  pdf.setTextColor(0, 0, 0);
  drawVectorBarcodeInBox(pdf, canvas, meta.skuCode, rightStart, 1.4, rightW, heightMm - 5.2, {
    symbology: meta.symbology,
    vertical: false,
  });

  if (meta.showSKU) {
    pdf.setFont("courier", "bold");
    pdf.setFontSize(6.2);
    canvas.text(
      fitPdfText(pdf, meta.skuCode, rightW),
      rightStart + rightW / 2,
      heightMm - 1.4,
      { align: "center" }
    );
  }
}

function drawBoxStickerLabelPdf(
  pdf: jsPDF,
  originX: number,
  originY: number,
  item: BarcodeItem,
  spec: LabelSpec,
  options: BarcodePdfExportOptions,
  isSheet: boolean
) {
  const { widthMm, heightMm } = spec;
  const canvas = createBoxCanvas(pdf, originX, originY, widthMm, heightMm, options.rotation || 0);
  const meta = resolveLabelMetadata(item, spec, options);

  drawCutBorderIfNeeded(pdf, canvas, widthMm, heightMm, meta.borderStyle, isSheet);

  const padX = 2.0;
  const padY = 2.6;
  const isCompact = widthMm <= 40;

  // Measure price width first so top-left text never overlaps price
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(isCompact ? 8.0 : 9.2);
  const priceStr = meta.priceText;
  const priceReserveW = priceStr ? pdf.getTextWidth(priceStr) + 1.5 : 0;
  const leftMaxW = Math.max(10, widthMm - padX * 2 - priceReserveW);

  pdf.setTextColor(15, 23, 42);
  if (priceStr) {
    canvas.text(priceStr, widthMm - padX, padY + 1.8, { align: "right" });
  }

  let curY = padY + 0.6;
  if (meta.headerText) {
    pdf.setFontSize(5.4);
    pdf.setTextColor(71, 85, 105);
    canvas.text(fitPdfText(pdf, meta.headerText, leftMaxW), padX, curY);
    curY += 2.6;
  }

  pdf.setTextColor(0, 0, 0);
  if (meta.showBrand) {
    pdf.setFontSize(isCompact ? 7.2 : 8.2);
    canvas.text(fitPdfText(pdf, meta.brandText, leftMaxW), padX, curY);
    curY += 3.0;
  }

  if (meta.showItemName && meta.displayTitle) {
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(isCompact ? 5.6 : 6.4);
    canvas.text(
      fitPdfText(pdf, meta.displayTitle, widthMm - padX * 2),
      padX,
      curY
    );
    curY += 2.4;
  }

  const barcodeTop = Math.max(curY + 0.4, heightMm * 0.42);
  const skuFooterH = meta.showSKU ? 3.2 : 1.0;
  const barcodeH = Math.max(5.0, heightMm - barcodeTop - skuFooterH);

  drawVectorBarcodeInBox(
    pdf,
    canvas,
    meta.skuCode,
    padX,
    barcodeTop,
    widthMm - padX * 2,
    barcodeH,
    { symbology: meta.symbology, vertical: false }
  );

  if (meta.showSKU) {
    pdf.setFont("courier", "bold");
    pdf.setFontSize(isCompact ? 5.8 : 6.6);
    canvas.text(
      fitPdfText(pdf, meta.skuCode, widthMm - padX * 2),
      widthMm / 2,
      heightMm - 1.2,
      { align: "center" }
    );
  }
}

function drawSingleBarcodeLabelPdf(
  pdf: jsPDF,
  originX: number,
  originY: number,
  item: BarcodeItem,
  spec: LabelSpec,
  options: BarcodePdfExportOptions,
  isSheet: boolean
) {
  if (spec.type === "dgum-flap") {
    drawDGumFlapLabelPdf(pdf, originX, originY, item, spec, options, isSheet);
  } else if (spec.type === "vertical-tag") {
    drawVerticalTagLabelPdf(pdf, originX, originY, item, spec, options, isSheet);
  } else if (spec.type === "tag") {
    drawHorizontalTagLabelPdf(pdf, originX, originY, item, spec, options, isSheet);
  } else {
    drawBoxStickerLabelPdf(pdf, originX, originY, item, spec, options, isSheet);
  }
}

/**
 * Computes exact printable A4/A5 grid dimensions guaranteeing zero row clipping or overflow.
 */
export function computePdfSheetGridLayout(
  spec: LabelSpec,
  paperSize: "a4" | "a5"
): PdfSheetGridLayout {
  const pageWidthMm = paperSize === "a4" ? 210 : 148;
  const pageHeightMm = paperSize === "a4" ? 297 : 210;
  const marginX = 4;
  const marginY = paperSize === "a4" ? 5 : 4;
  const usableW = pageWidthMm - marginX * 2;
  const usableH = pageHeightMm - marginY * 2;

  const targetCols = paperSize === "a4" ? spec.a4Cols : spec.a5Cols;
  const maxFitCols = Math.max(1, Math.floor((usableW + 1) / (spec.widthMm + 0.5)));
  const cols = Math.max(1, Math.min(targetCols, maxFitCols));

  const rowGapMm = spec.heightMm >= 50 ? 2.5 : 0.9;
  const targetRows = paperSize === "a4" ? spec.a4Rows : spec.a5Rows;
  const maxFitRows = Math.max(1, Math.floor((usableH + rowGapMm) / (spec.heightMm + rowGapMm)));
  const rows = Math.max(1, Math.min(targetRows, maxFitRows));

  const naturalColGap = spec.widthMm >= 95 ? 1.5 : 2.5;
  const maxAllowedGap = cols > 1 ? Math.max(0, (usableW - cols * spec.widthMm) / (cols - 1)) : 0;
  const colGapMm = Math.min(naturalColGap, maxAllowedGap);

  const totalGridW = cols * spec.widthMm + Math.max(0, cols - 1) * colGapMm;
  const startXMm = Math.max(marginX, (pageWidthMm - totalGridW) / 2);

  return {
    pageWidthMm,
    pageHeightMm,
    cols,
    rows,
    labelsPerPage: cols * rows,
    startXMm,
    startYMm: marginY,
    colGapMm,
    rowGapMm,
  };
}

/**
 * Generates a vector-crisp, 1:1 physical-millimeter PDF document for batch barcode printing.
 * Matches every optical preset on either Continuous Thermal Roll pages or A4/A5 sticker sheets.
 */
export async function generateBulkBarcodesPdfBytes(
  items: Array<{ item: BarcodeItem; quantity: number }>,
  spec: LabelSpec,
  options: BarcodePdfExportOptions = {}
): Promise<{
  bytes: ArrayBuffer;
  pageCount: number;
  labelCount: number;
  pageWidthMm: number;
  pageHeightMm: number;
}> {
  const { jsPDF } = await import("jspdf");
  const paperSize: PaperSize = options.paperSize || "continuous";

  const expandedItems: BarcodeItem[] = [];
  for (const entry of items) {
    const qty = Math.max(0, Math.floor(entry.quantity || 0));
    for (let i = 0; i < qty; i++) {
      expandedItems.push(entry.item);
    }
  }

  if (expandedItems.length === 0) {
    throw new Error("No labels queued for PDF export.");
  }

  if (paperSize === "continuous") {
    const dims = resolvePrintPageDimensionsMm(spec, "continuous", options.dGumConfig || spec.dGumConfig);
    const orientation = dims.width > dims.height ? "landscape" : "portrait";
    const isDGum = spec.type === "dgum-flap";
    const dGumCfg = options.dGumConfig || spec.dGumConfig;
    const rollCols = Math.max(
      1,
      (isDGum && dGumCfg?.media?.rollCols ? dGumCfg.media.rollCols : spec.rollCols) || 1
    );
    const colStepMm =
      rollCols > 1
        ? spec.widthMm + Math.max(0, (dims.width - rollCols * spec.widthMm) / (rollCols - 1))
        : 0;

    const pdf = new jsPDF({
      orientation,
      unit: "mm",
      format: [dims.width, dims.height],
      compress: true,
    });

    const pageCount = Math.ceil(expandedItems.length / rollCols);
    for (let p = 0; p < pageCount; p++) {
      if (p > 0) {
        pdf.addPage([dims.width, dims.height], orientation);
      }
      for (let c = 0; c < rollCols; c++) {
        const idx = p * rollCols + c;
        if (idx >= expandedItems.length) break;
        const originX = c * colStepMm;
        drawSingleBarcodeLabelPdf(pdf, originX, 0, expandedItems[idx], spec, options, false);
      }
    }

    return {
      bytes: pdf.output("arraybuffer"),
      pageCount,
      labelCount: expandedItems.length,
      pageWidthMm: dims.width,
      pageHeightMm: dims.height,
    };
  }

  // A4 or A5 Portrait Sticker Sheet Layout
  const grid = computePdfSheetGridLayout(spec, paperSize);
  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: [grid.pageWidthMm, grid.pageHeightMm],
    compress: true,
  });

  const pageCount = Math.ceil(expandedItems.length / grid.labelsPerPage);
  for (let p = 0; p < pageCount; p++) {
    if (p > 0) {
      pdf.addPage([grid.pageWidthMm, grid.pageHeightMm], "portrait");
    }
    const pageStart = p * grid.labelsPerPage;
    for (let slot = 0; slot < grid.labelsPerPage; slot++) {
      const idx = pageStart + slot;
      if (idx >= expandedItems.length) break;
      const row = Math.floor(slot / grid.cols);
      const col = slot % grid.cols;
      const originX = grid.startXMm + col * (spec.widthMm + grid.colGapMm);
      const originY = grid.startYMm + row * (spec.heightMm + grid.rowGapMm);
      drawSingleBarcodeLabelPdf(pdf, originX, originY, expandedItems[idx], spec, options, true);
    }
  }

  return {
    bytes: pdf.output("arraybuffer"),
    pageCount,
    labelCount: expandedItems.length,
    pageWidthMm: grid.pageWidthMm,
    pageHeightMm: grid.pageHeightMm,
  };
}

/**
 * Generates and immediately triggers browser download of a crisp printable barcode PDF.
 */
export async function downloadBulkBarcodesPdf(
  items: Array<{ item: BarcodeItem; quantity: number }>,
  spec: LabelSpec,
  options: BarcodePdfExportOptions = {}
): Promise<{ pageCount: number; labelCount: number; fileName: string }> {
  if (typeof window === "undefined") {
    throw new Error("PDF download is only supported in the browser.");
  }

  const result = await generateBulkBarcodesPdfBytes(items, spec, options);
  const paperSize = options.paperSize || "continuous";
  const fileName =
    options.fileName ||
    (paperSize === "continuous"
      ? `barcodes_${result.pageWidthMm}x${result.pageHeightMm}mm.pdf`
      : `barcodes_${paperSize}.pdf`);

  const blob = new Blob([result.bytes], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return {
    pageCount: result.pageCount,
    labelCount: result.labelCount,
    fileName,
  };
}
