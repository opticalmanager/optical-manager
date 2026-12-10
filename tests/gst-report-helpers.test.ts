import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyGSTCustomer,
  formatReportItemCategory,
  summarizeInvoiceLineItems,
  type GSTInvoiceLineItem,
} from "../lib/gst-report-helpers";

test("classifyGSTCustomer classifies valid GSTIN as B2B without invalid flag", () => {
  const res = classifyGSTCustomer("07AABCU9603R1ZM");
  assert.equal(res.hasGstin, true);
  assert.equal(res.isGstinValid, true);
  assert.equal(res.isB2B, true);
  assert.equal(res.isInvalidGstin, false);
  assert.equal(res.normalizedGstin, "07AABCU9603R1ZM");
});

test("classifyGSTCustomer keeps entered GSTIN with format typo in B2B (never leaks into B2C) and flags invalid", () => {
  const res = classifyGSTCustomer("07AABCU9603R1A5");
  assert.equal(res.hasGstin, true);
  assert.equal(res.isGstinValid, false);
  assert.equal(res.isB2B, true);
  assert.equal(res.isInvalidGstin, true);
});

test("classifyGSTCustomer treats empty and placeholder GSTINs as B2C", () => {
  for (const val of [null, undefined, "", "   ", "URP", "unregistered", "N/A", "NA", "None", "-", "0"]) {
    const res = classifyGSTCustomer(val);
    assert.equal(res.isB2B, false, `Expected ${String(val)} to be B2C`);
    assert.equal(res.hasGstin, false);
    assert.equal(res.isInvalidGstin, false);
  }
});

test("formatReportItemCategory resolves standard, custom, and fallback categories", () => {
  assert.equal(formatReportItemCategory("FRAME", "Ray-Ban", "90031100"), "Frame");
  assert.equal(formatReportItemCategory("LENS", "Essilor", "90015000"), "Lens");
  assert.equal(formatReportItemCategory("CONTACT_LENS", "Acuvue", "90013000"), "Contact Lens");
  assert.equal(formatReportItemCategory("READING_GLASSES", "Reader", "90049000"), "Reading Glasses");

  // Custom / non-inventory item fallback inference
  assert.equal(formatReportItemCategory(null, "Vector Digital 1.5 Lens", "90015000"), "Lens");
  assert.equal(formatReportItemCategory(null, "Acuvue Oasys", "90013000"), "Contact Lens");
  assert.equal(formatReportItemCategory(null, "Titanium Frame", null), "Frame");
  assert.equal(formatReportItemCategory(null, "Polarized Sunglass", null), "Sunglasses");
  assert.equal(formatReportItemCategory(null, "Lab Fitting Charge", null), "Service / Custom");
  assert.equal(formatReportItemCategory(null, "Misc Item", null), "Custom / Uncategorized");
});

test("summarizeInvoiceLineItems produces clean products, categories, and HSN summaries", () => {
  const items: GSTInvoiceLineItem[] = [
    {
      description: "Ray-Ban RB5154",
      category: "Frame",
      hsnCode: "90031100",
      quantity: 1,
      unitPrice: 5000,
      discountAmount: 0,
      taxableValue: 5000,
      gstRatePercent: 12,
      cgstAmount: 300,
      sgstAmount: 300,
      igstAmount: 0,
      totalTax: 600,
      lineTotal: 5600,
    },
    {
      description: "Essilor Crizal 1.56",
      category: "Lens",
      hsnCode: "90015000",
      quantity: 2,
      unitPrice: 1500,
      discountAmount: 0,
      taxableValue: 3000,
      gstRatePercent: 12,
      cgstAmount: 180,
      sgstAmount: 180,
      igstAmount: 0,
      totalTax: 360,
      lineTotal: 3360,
    },
  ];

  const summary = summarizeInvoiceLineItems(items);
  assert.equal(summary.productsSummary, "Ray-Ban RB5154 (x1), Essilor Crizal 1.56 (x2)");
  assert.equal(summary.categoriesSummary, "Frame, Lens");
  assert.equal(summary.hsnSummary, "90031100, 90015000");
});
