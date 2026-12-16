import test from "node:test";
import assert from "node:assert/strict";

import {
  computeRowBarcodeRange,
  splitAmountExact,
  type StoreBarcodeSeriesSeeds,
} from "../utils/barcode-series";

const MOCK_SEEDS: StoreBarcodeSeriesSeeds = {
  enabled: true,
  autoFillOnBlank: true,
  uniqueBarcodePerUnit: true,
  mode: "category",
  global: {
    enabled: true,
    code: "PR00001Z",
    prefix: "PR",
    suffix: "Z",
    separator: "",
    paddingDigits: 5,
    nextNumber: 1,
  },
  byCategory: {
    FRAME: {
      enabled: true,
      code: "FR16699Z",
      prefix: "FR",
      suffix: "Z",
      separator: "",
      paddingDigits: 5,
      nextNumber: 16699,
    },
    SUNGLASSES: {
      enabled: true,
      code: "SG01963Z",
      prefix: "SG",
      suffix: "Z",
      separator: "",
      paddingDigits: 5,
      nextNumber: 1963,
    },
    CONTACT_LENS: {
      enabled: true,
      code: "CL04938Z",
      prefix: "CL",
      suffix: "Z",
      separator: "",
      paddingDigits: 5,
      nextNumber: 4938,
    },
    LENS: {
      enabled: true,
      code: "GL00001Z",
      prefix: "GL",
      suffix: "Z",
      separator: "",
      paddingDigits: 5,
      nextNumber: 1,
    },
    SOLUTION: {
      enabled: true,
      code: "SL00001Z",
      prefix: "SL",
      suffix: "Z",
      separator: "",
      paddingDigits: 5,
      nextNumber: 1,
    },
    ACCESSORY: {
      enabled: true,
      code: "AC00001Z",
      prefix: "AC",
      suffix: "Z",
      separator: "",
      paddingDigits: 5,
      nextNumber: 1,
    },
  },
};

test("1. computeRowBarcodeRange generates sequential codes for qty=10 and shifts Row 2 cleanly", () => {
  const used = new Set<string>();

  const row1 = computeRowBarcodeRange(MOCK_SEEDS, "Frames", 10, used);
  assert.equal(row1.count, 10);
  assert.equal(row1.startCode, "FR16699Z");
  assert.equal(row1.endCode, "FR16708Z");
  assert.equal(row1.codes.length, 10);
  assert.equal(new Set(row1.codes).size, 10);
  assert.equal(used.size, 10);

  const row2 = computeRowBarcodeRange(MOCK_SEEDS, "FRAME", 3, used);
  assert.equal(row2.count, 3);
  assert.equal(row2.startCode, "FR16709Z");
  assert.equal(row2.endCode, "FR16711Z");
  assert.deepEqual(row2.codes, ["FR16709Z", "FR16710Z", "FR16711Z"]);
  assert.equal(used.size, 13);
});

test("2. computeRowBarcodeRange increments custom numeric start code while skipping collisions", () => {
  const used = new Set<string>(["CL04952Z"]);

  const batch = computeRowBarcodeRange(MOCK_SEEDS, "Contact Lens", 4, used, "cl04950z");
  assert.equal(batch.count, 4);
  assert.equal(batch.startCode, "CL04950Z");
  assert.equal(batch.endCode, "CL04954Z");
  assert.deepEqual(batch.codes, ["CL04950Z", "CL04951Z", "CL04953Z", "CL04954Z"]);
});

test("3. computeRowBarcodeRange produces non-overlapping codes across multi-row AI-style batches", () => {
  const used = new Set<string>();
  const rows = [
    { category: "Frames", qty: 5 },
    { category: "Frames", qty: 7 },
    { category: "Sunglasses", qty: 4 },
    { category: "Frames", qty: 2 },
  ];

  const allCodes: string[] = [];
  for (const r of rows) {
    const res = computeRowBarcodeRange(MOCK_SEEDS, r.category, r.qty, used);
    allCodes.push(...res.codes);
  }

  assert.equal(allCodes.length, 18);
  assert.equal(new Set(allCodes).size, 18, "Every serialized unit across rows must have a unique code");
  assert.equal(allCodes[0], "FR16699Z");
  assert.equal(allCodes[11], "FR16710Z");
  assert.equal(allCodes[12], "SG01963Z");
  assert.equal(allCodes[15], "SG01966Z");
  assert.equal(allCodes[16], "FR16711Z");
  assert.equal(allCodes[17], "FR16712Z");
});

test("4. splitAmountExact preserves penny/paise totals without rounding drift", () => {
  const split3 = splitAmountExact(100.0, 3);
  assert.deepEqual(split3, [33.33, 33.33, 33.34]);
  const sum3 = Number(split3.reduce((a, b) => a + b, 0).toFixed(2));
  assert.equal(sum3, 100.0);

  const oddGstSplit = splitAmountExact(123.47, 7);
  assert.equal(oddGstSplit.length, 7);
  const sum7 = Number(oddGstSplit.reduce((a, b) => a + b, 0).toFixed(2));
  assert.equal(sum7, 123.47);

  const zeroSplit = splitAmountExact(0, 4);
  assert.deepEqual(zeroSplit, [0, 0, 0, 0]);
});
