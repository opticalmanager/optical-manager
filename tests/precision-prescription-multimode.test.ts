import test from "node:test";
import assert from "node:assert/strict";

import {
  normalizeOpticalNumericToken,
  sanitizeDecimalInput,
  sanitizeAcuityText,
  sanitizeClinicalMeta,
  sanitizeClinicalZeroNoise,
} from "../lib/numeric-sanitize";
import {
  groupPrescriptionsByExamVisit,
  deriveNearFromDistance,
  resolvePrescriptionDisplaySections,
} from "../lib/prescription-helpers";
import {
  rankProductSuggestions,
  formatInvoiceProductDescription,
  resolveProductSearchDisplayToken,
  normalizeCloudInventoryRecord,
  isLineItemFilled,
  ensureTrailingBlankRow,
} from "../lib/invoice-product-helpers";
import type { Prescription } from "../types";

function makeRx(overrides: Partial<Prescription>): Prescription {
  return {
    id: "rx-1",
    organizationId: "org-1",
    shopId: "shop-1",
    customerId: "cust-1",
    rxNumber: null,
    rxCategory: "SPECTACLES",
    prescriptionType: "DISTANCE",
    rightSphere: null,
    rightCylinder: null,
    rightAxis: null,
    rightAdd: null,
    rightNv: null,
    caddRight: null,
    leftSphere: null,
    leftCylinder: null,
    leftAxis: null,
    leftAdd: null,
    leftNv: null,
    caddLeft: null,
    pd: null,
    pdRight: null,
    pdLeft: null,
    lensType: null,
    doctorName: null,
    partyName: null,
    frameName: null,
    estimatedDelivery: null,
    specialInstructions: null,
    notes: null,
    clinicalMeta: null,
    prescribedBy: null,
    prescribedAt: "2026-12-01",
    createdAt: new Date("2026-12-01T10:00:00Z"),
    updatedAt: new Date("2026-12-01T10:00:00Z"),
    ...overrides,
  } as Prescription;
}

test("1. Lossless optical typo recovery repairs CSV artifacts without guessing contradictory tokens", () => {
  assert.equal(normalizeOpticalNumericToken("+4..00"), "+4.00");
  assert.equal(normalizeOpticalNumericToken("-0.25."), "-0.25");
  assert.equal(normalizeOpticalNumericToken("-1.00\\"), "-1.00");
  assert.equal(normalizeOpticalNumericToken("-O.50"), "-0.50");
  assert.equal(normalizeOpticalNumericToken("-3.5O"), "-3.50");
  assert.equal(normalizeOpticalNumericToken("--1.75"), "-1.75");
  assert.equal(normalizeOpticalNumericToken("0+2.50"), "+2.50");
  assert.equal(normalizeOpticalNumericToken("0-.75"), "-.75");
  assert.equal(normalizeOpticalNumericToken("PALNO"), "0.00");

  assert.equal(
    sanitizeDecimalInput("+4..00", { min: -999.99, max: 999.99, scale: 2, recoverOpticalTypos: true }),
    "4.00"
  );
  // Contradictory signs must NOT be guessed
  assert.equal(normalizeOpticalNumericToken("+-0.25"), null);
  assert.equal(normalizeOpticalNumericToken("-+0.75"), null);
  assert.equal(
    sanitizeDecimalInput("+-0.25", { min: -999.99, max: 999.99, scale: 2, recoverOpticalTypos: true }),
    null
  );
});

test("2. Visual acuity normalization & CL clinicalMeta sanitization suppress zero clutter", () => {
  assert.equal(sanitizeAcuityText("6\\6"), "6/6");
  assert.equal(sanitizeAcuityText("6/6/"), "6/6");
  assert.equal(sanitizeAcuityText("6/6 p"), "6/6P");
  assert.equal(sanitizeAcuityText("0.00"), null);
  assert.equal(sanitizeAcuityText("N/6"), "N/6");

  const cleanMeta = sanitizeClinicalMeta({
    cl: {
      rightBc: "8.6",
      leftBc: "0.00",
      rightDia: "14.2",
      leftDia: "0.00",
      rightKrdv: "0.00",
      leftKrdv: "180",
      addTier: "HIGH",
    },
  });
  assert.ok(cleanMeta?.cl);
  assert.equal(cleanMeta.cl?.rightBc, "8.60");
  assert.equal(cleanMeta.cl?.leftBc, null);
  assert.equal(cleanMeta.cl?.rightDia, "14.20");
  assert.equal(cleanMeta.cl?.leftDia, null);
  assert.equal(cleanMeta.cl?.rightKrdv, null);
  assert.equal(cleanMeta.cl?.leftKrdv, "180");
  assert.equal(cleanMeta.cl?.addTier, "HIGH");

  const stripped = sanitizeClinicalZeroNoise({
    rightSphere: "-1.50",
    rightCylinder: "0.00",
    rightAxis: "0.0",
    rightAdd: "0.00",
    pdRight: "0.0",
    rightNv: "0.00",
  });
  assert.equal(stripped.rightSphere, "-1.50");
  assert.equal(stripped.rightCylinder, null);
  assert.equal(stripped.rightAxis, null);
  assert.equal(stripped.rightAdd, null);
  assert.equal(stripped.pdRight, null);
  assert.equal(stripped.rightNv, null);
});

test("3. groupPrescriptionsByExamVisit & resolvePrescriptionDisplaySections preserve co-located Spectacles and CL", () => {
  const orderDate = new Date("2025-08-02T11:00:00Z");
  const records: Prescription[] = [
    makeRx({
      id: "rx-specs",
      rxNumber: "2025-2026/CK10504",
      rxCategory: "SPECTACLES",
      prescriptionType: "DISTANCE",
      rightSphere: "-2.25",
      rightCylinder: "-0.75",
      rightAxis: "180",
      rightNv: "6/6",
      leftSphere: "-2.00",
      prescribedAt: "2025-08-02",
      createdAt: orderDate,
    }),
    makeRx({
      id: "rx-cl",
      rxNumber: "2025-2026/CK10504",
      rxCategory: "CONTACT_LENS",
      prescriptionType: "DISTANCE",
      rightSphere: "-2.00",
      leftSphere: "-1.75",
      clinicalMeta: { cl: { rightBc: "8.60", rightDia: "14.20" } },
      prescribedAt: "2025-08-02",
      createdAt: new Date("2025-08-02T11:00:02Z"),
    }),
  ];

  const groups = groupPrescriptionsByExamVisit(records);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].specsDistance?.id, "rx-specs");
  assert.equal(groups[0].contactLens?.id, "rx-cl");

  const display = resolvePrescriptionDisplaySections(records, orderDate);
  assert.equal(display.isDualDistinct, true);
  assert.equal(display.sections.length, 2);
  assert.equal(display.sections[0].rx.id, "rx-specs");
  assert.equal(display.sections[1].rx.id, "rx-cl");
});

test("4. deriveNearFromDistance calculates Near Sphere accurately from Distance SPH + ADD", () => {
  const derived = deriveNearFromDistance({
    rightSphere: "-1.50",
    rightCylinder: "-0.75",
    rightAxis: "90",
    rightAdd: "+2.00",
    leftSphere: "0.00",
    leftCylinder: "0.00",
    leftAxis: "",
    leftAdd: "+2.00",
    pdRight: "31.5",
    pdLeft: "31.5",
  });

  assert.equal(derived.isDerived, true);
  assert.equal(derived.rightSphere, "+0.50");
  assert.equal(derived.rightCylinder, "-0.75");
  assert.equal(derived.rightAxis, "90");
  assert.equal(derived.leftSphere, "+2.00");
  assert.equal(derived.leftCylinder, "");
});

test("5. rankProductSuggestions & formatInvoiceProductDescription rank exact code/in-stock first cleanly", () => {
  const raw = [
    normalizeCloudInventoryRecord({
      id: "p1",
      name: "Ray-Ban Aviator Frame",
      productName: "Ray-Ban Aviator Frame",
      brand: "Ray-Ban",
      model: "RB3025",
      productCode: "RB-3025-BLK",
      sku: "SKU-100",
      price: "4500",
      quantity: 3,
      category: "FRAME",
    }),
    normalizeCloudInventoryRecord({
      id: "p2",
      name: "RB3025 Classic Case",
      productName: "RB3025 Classic Case",
      brand: "Generic",
      model: "Case",
      productCode: "RB3025",
      sku: "RB3025",
      price: "350",
      quantity: 10,
      category: "ACCESSORY",
    }),
  ];

  // Exact code/SKU match ("RB3025") ranks #1 ahead of partial substring match
  const rankedByCode = rankProductSuggestions(raw, "RB3025");
  assert.equal(rankedByCode[0].id, "p2");

  // Brand is NOT duplicated when productName already starts with brand
  assert.equal(formatInvoiceProductDescription(raw[0]), "Ray-Ban Aviator Frame • RB3025");
  assert.equal(resolveProductSearchDisplayToken(raw[0]), "RB-3025-BLK");
});

test("6. ensureTrailingBlankRow appends single clean blank row when filled and excludes blank rows from billing", () => {
  type TestRow = { inventoryId: string | null; description: string; searchQuery: string; unitPrice: number; rowTotal: number };
  const mkBlank = (): TestRow => ({ inventoryId: null, description: "", searchQuery: "", unitPrice: 0, rowTotal: 0 });
  const filled: TestRow = { inventoryId: "p1", description: "Frame", searchQuery: "FR-01", unitPrice: 1200, rowTotal: 1344 };

  // Appends blank row after filled last row
  const afterFill = ensureTrailingBlankRow([filled], mkBlank);
  assert.equal(afterFill.length, 2);
  assert.equal(isLineItemFilled(afterFill[0]), true);
  assert.equal(isLineItemFilled(afterFill[1]), false);

  // Collapses excess consecutive trailing blank rows down to 1
  const collapsed = ensureTrailingBlankRow([filled, mkBlank(), mkBlank()], mkBlank);
  assert.equal(collapsed.length, 2);

  // Billable filter strictly excludes empty trailing row
  const billable = collapsed.filter(isLineItemFilled);
  assert.equal(billable.length, 1);
  assert.equal(billable[0].inventoryId, "p1");
});
