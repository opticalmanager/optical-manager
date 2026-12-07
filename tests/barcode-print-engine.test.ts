import test from "node:test";
import assert from "node:assert/strict";
import {
  LABEL_SPECS,
  DEFAULT_BARCODE_PRESET,
  generateOpticalTagTSPL,
  generateBulkOpticalTagsTSPL,
  generateBulkOpticalTagsZPL,
  resolvePrintPageDimensionsMm,
  buildBulkLabelsHtml,
} from "../utils/barcode.utils";
import {
  generateBulkBarcodesPdfBytes,
  computePdfSheetGridLayout,
} from "../lib/barcode-pdf";

const sampleItem = {
  id: "item-1",
  name: "Ray-Ban Aviator Classic",
  category: "FRAME",
  brand: "Ray-Ban",
  model: "RB3025",
  sku: "RB3025-GLD-58",
  productCode: "RB3025",
  price: "6990",
};

test("LABEL_SPECS 100x15 mm D-Gum Flap Tag is no longer hardcoded to 81x12", () => {
  const spec100 = LABEL_SPECS["100x15 mm (D-Gum Flap Tag)"];
  assert.equal(spec100.widthMm, 100);
  assert.equal(spec100.heightMm, 15);
  assert.equal(spec100.rollWidthMm, 100);
  assert.equal(spec100.rollHeightMm, 15);
  assert.equal(spec100.dGumConfig?.totalLengthMm, 100);
  assert.equal(spec100.dGumConfig?.widthMm, 15);

  const spec81 = LABEL_SPECS["81x12 mm (D-Gum Flap Tag)"];
  assert.equal(spec81.widthMm, 81);
  assert.equal(spec81.heightMm, 12);
});

test("generateOpticalTagTSPL & generateBulkOpticalTagsTSPL emit dynamic SIZE for every preset", () => {
  const presetsToVerify = [
    { key: "81x12 mm (D-Gum Flap Tag)" as const, expectedSize: "SIZE 81 mm, 12 mm" },
    { key: "100x15 mm (D-Gum Flap Tag)" as const, expectedSize: "SIZE 100 mm, 15 mm" },
    { key: "100x15 mm (Vertical 3-Up)" as const, expectedSize: "SIZE 50 mm, 100 mm" },
    { key: "50x25 mm (Standard)" as const, expectedSize: "SIZE 50 mm, 25 mm" },
    { key: "38x25 mm (Compact Jewel)" as const, expectedSize: "SIZE 38 mm, 25 mm" },
    { key: "40x30 mm (Medium Box)" as const, expectedSize: "SIZE 40 mm, 30 mm" },
    { key: "50x50 mm (Square Box)" as const, expectedSize: "SIZE 50 mm, 50 mm" },
  ];

  for (const { key, expectedSize } of presetsToVerify) {
    const spec = LABEL_SPECS[key];
    const bulkTspl = generateBulkOpticalTagsTSPL([{ item: sampleItem, quantity: 3 }], {
      spec,
      dGumConfig: spec.dGumConfig,
      shopName: "PUNJAB OPTICALS",
    });

    assert.ok(bulkTspl.includes(expectedSize), `Expected ${expectedSize} for ${key}, got:\n${bulkTspl}`);
    if (key !== "81x12 mm (D-Gum Flap Tag)") {
      assert.ok(!bulkTspl.includes("SIZE 81 mm, 12 mm"), `Unexpected hardcoded 81x12 SIZE found for ${key}`);
    }
    assert.ok(bulkTspl.includes("RB3025-GLD-58"));

    const singleTspl = generateOpticalTagTSPL({
      spec,
      dGumConfig: spec.dGumConfig,
      barcodeSku: sampleItem.sku!,
      copies: 2,
    });
    assert.ok(singleTspl.includes(expectedSize), `Single TSPL missing ${expectedSize} for ${key}`);
  }
});

test("Multi-column 3-Up vertical roll batches copies across 3 columns per PRINT command", () => {
  const spec = LABEL_SPECS["100x15 mm (Vertical 3-Up)"];
  const tspl = generateBulkOpticalTagsTSPL([{ item: sampleItem, quantity: 3 }], {
    spec,
    dpi: 203,
    shopName: "OPTICAL STORE",
  });
  // 3 copies on a 3-Up roll -> 1 row -> 1 PRINT 1,1 command containing 3 BARCODE lines
  const barcodeCount = (tspl.match(/BARCODE /g) || []).length;
  const printCount = (tspl.match(/PRINT 1,1/g) || []).length;
  assert.equal(barcodeCount, 3);
  assert.equal(printCount, 1);
});

test("300 DPI scales TSPL coordinates vs 203 DPI", () => {
  const spec = LABEL_SPECS["50x25 mm (Standard)"];
  const tspl203 = generateBulkOpticalTagsTSPL([{ item: sampleItem, quantity: 1 }], { spec, dpi: 203 });
  const tspl300 = generateBulkOpticalTagsTSPL([{ item: sampleItem, quantity: 1 }], { spec, dpi: 300 });
  assert.notEqual(tspl203, tspl300);
  // Barcode Y at 203 DPI = round(9 * 8) = 72; at 300 DPI = round(9 * 11.811) = 106
  assert.ok(tspl203.includes("BARCODE 18,72,"));
  assert.ok(tspl300.includes("BARCODE 26,106,"));
});

test("generateBulkOpticalTagsZPL generates valid ZPL2 blocks with exact width & length dots", () => {
  const spec50x25 = LABEL_SPECS["50x25 mm (Standard)"];
  const zpl = generateBulkOpticalTagsZPL([{ item: sampleItem, quantity: 2 }], {
    spec: spec50x25,
    dpi: 203,
    shopName: "OPTICAL STORE",
  });
  assert.ok(zpl.startsWith("^XA"));
  assert.ok(zpl.includes("^PW400")); // 50mm * 8 = 400
  assert.ok(zpl.includes("^LL200")); // 25mm * 8 = 200
  assert.ok(zpl.includes("^PQ2,0,1,Y"));
  assert.ok(zpl.includes("^FD" + sampleItem.sku + "^FS"));
  assert.ok(zpl.trimEnd().endsWith("^XZ"));
});

test("resolvePrintPageDimensionsMm resolves continuous rolls and sheets accurately", () => {
  assert.deepEqual(resolvePrintPageDimensionsMm(LABEL_SPECS[DEFAULT_BARCODE_PRESET], "a4"), {
    width: 210,
    height: 297,
  });
  assert.deepEqual(resolvePrintPageDimensionsMm(LABEL_SPECS["50x25 mm (Standard)"], "continuous"), {
    width: 50,
    height: 25,
  });
  assert.deepEqual(
    resolvePrintPageDimensionsMm(
      LABEL_SPECS["100x15 mm (D-Gum Flap Tag)"],
      "continuous",
      LABEL_SPECS["100x15 mm (D-Gum Flap Tag)"].dGumConfig
    ),
    { width: 100, height: 15 }
  );
});

test("Existing HTML label format remains intact for 81x12 D-Gum & 50x25 box labels", () => {
  const htmlDGum = buildBulkLabelsHtml(
    [{ item: sampleItem, quantity: 1 }],
    LABEL_SPECS["81x12 mm (D-Gum Flap Tag)"],
    { paperSize: "continuous", dGumConfig: LABEL_SPECS["81x12 mm (D-Gum Flap Tag)"].dGumConfig }
  );
  assert.ok(htmlDGum.includes("size: 81mm 12mm;"));
  assert.ok(htmlDGum.includes(sampleItem.sku));

  const htmlBox = buildBulkLabelsHtml(
    [{ item: sampleItem, quantity: 1 }],
    LABEL_SPECS["50x25 mm (Standard)"],
    { paperSize: "continuous" }
  );
  assert.ok(htmlBox.includes("size: 50mm 25mm;"));
  assert.ok(htmlBox.includes(sampleItem.sku));
});

test("computePdfSheetGridLayout guarantees fit without vertical overflow on A4 and A5", () => {
  for (const preset of Object.keys(LABEL_SPECS) as Array<keyof typeof LABEL_SPECS>) {
    const spec = LABEL_SPECS[preset];
    for (const paper of ["a4", "a5"] as const) {
      const grid = computePdfSheetGridLayout(spec, paper);
      assert.ok(grid.cols >= 1 && grid.rows >= 1);
      assert.equal(grid.labelsPerPage, grid.cols * grid.rows);
      const maxUsedHeight =
        grid.startYMm + grid.rows * spec.heightMm + (grid.rows - 1) * grid.rowGapMm;
      assert.ok(
        maxUsedHeight <= grid.pageHeightMm,
        `${preset} on ${paper} exceeded page height: ${maxUsedHeight} > ${grid.pageHeightMm}`
      );
      const maxUsedWidth =
        grid.startXMm + grid.cols * spec.widthMm + (grid.cols - 1) * grid.colGapMm;
      assert.ok(
        maxUsedWidth <= grid.pageWidthMm,
        `${preset} on ${paper} exceeded page width: ${maxUsedWidth} > ${grid.pageWidthMm}`
      );
    }
  }
});

test("generateBulkBarcodesPdfBytes generates valid physical-mm PDFs for continuous rolls and A4/A5 sheets", async () => {
  const continuousPdf = await generateBulkBarcodesPdfBytes(
    [{ item: sampleItem, quantity: 3 }],
    LABEL_SPECS["81x12 mm (D-Gum Flap Tag)"],
    { paperSize: "continuous", customHeader: "PUNJAB OPTICALS" }
  );
  assert.equal(continuousPdf.pageCount, 3);
  assert.equal(continuousPdf.labelCount, 3);
  assert.equal(continuousPdf.pageWidthMm, 81);
  assert.equal(continuousPdf.pageHeightMm, 12);
  const header81 = Buffer.from(continuousPdf.bytes).subarray(0, 8).toString("ascii");
  assert.ok(header81.startsWith("%PDF-"));

  const multiUpPdf = await generateBulkBarcodesPdfBytes(
    [{ item: sampleItem, quantity: 5 }],
    LABEL_SPECS["100x15 mm (Vertical 3-Up)"],
    { paperSize: "continuous", rotation: 180 }
  );
  assert.equal(multiUpPdf.pageCount, 2); // 5 labels at 3-across = 2 cuts/pages
  assert.equal(multiUpPdf.pageWidthMm, 50);
  assert.equal(multiUpPdf.pageHeightMm, 100);

  const a4Pdf = await generateBulkBarcodesPdfBytes(
    [{ item: sampleItem, quantity: 35 }],
    LABEL_SPECS["50x25 mm (Standard)"],
    { paperSize: "a4", symbology: "code39" }
  );
  assert.equal(a4Pdf.pageCount, 2); // 30 per A4 page -> 2 pages for 35 labels
  assert.equal(a4Pdf.pageWidthMm, 210);
  assert.equal(a4Pdf.pageHeightMm, 297);
});
