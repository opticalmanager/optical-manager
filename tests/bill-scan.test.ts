import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  extractJsonFromText,
  normalizeIndianDate,
  matchCategoryByHsn,
  extractOpticalSpecs,
  parseSafeNumber,
} from "@/services/bill-scan.service";
import {
  resolveGeminiModel,
  sanitizeGeminiApiKey,
  RETIRED_MODELS,
} from "@/utils/ai.utils";
import type { CategoryItem } from "@/services/category.service";

describe("AI Bill Scan Parsing & Normalization", () => {
  it("parses direct and code-fenced Gemini JSON cleanly", () => {
    const fenced = [
      "Here is the invoice data:",
      "```json",
      `{"vendorName":"Luxottica India","invoiceNumber":"INV-001","items":[{"productName":"Ray-Ban RB2140","quantity":2,"unitPrice":3500,}]}`,
      "```",
    ].join("\n");

    const parsed = extractJsonFromText(fenced);
    assert.equal(parsed.vendorName, "Luxottica India");
    assert.equal(parsed.invoiceNumber, "INV-001");
    assert.equal(parsed.items.length, 1);
    assert.equal(parsed.items[0].quantity, 2);
  });

  it("recovers complete line items and headers when large Gemini output truncates mid-array", () => {
    const truncated = `{
      "vendorName": "EssilorLuxottica India Pvt Ltd",
      "vendorGstin": "07AAACE1234F1Z9",
      "invoiceNumber": "9204511",
      "invoiceDate": "2026-12-01",
      "taxType": "IGST",
      "items": [
        {"productName": "0RB2140901/5850", "hsnCode": "90041000", "quantity": 1, "unitPrice": 4200, "gstPercent": 12},
        {"productName": "0VO5421W4452", "hsnCode": "90031100", "quantity": 2, "unitPrice": 2100, "gstPercent": 12},
        {"productName": "0OX81560154", "hsnCode": "90031100", "quantity": 1, "unitPric`;

    const recovered = extractJsonFromText(truncated);
    assert.equal(recovered.vendorName, "EssilorLuxottica India Pvt Ltd");
    assert.equal(recovered.vendorGstin, "07AAACE1234F1Z9");
    assert.equal(recovered.invoiceNumber, "9204511");
    assert.equal(recovered.taxType, "IGST");
    assert.equal(Array.isArray(recovered.items), true);
    assert.equal(recovered.items.length, 2);
    assert.equal(recovered.items[0].productName, "0RB2140901/5850");
    assert.equal(recovered.items[1].unitPrice, 2100);
  });

  it("normalizes Indian invoice dates across DMY and ISO formats", () => {
    assert.equal(normalizeIndianDate("2026-12-05"), "2026-12-05");
    assert.equal(normalizeIndianDate("05/12/2026"), "2026-12-05");
    assert.equal(normalizeIndianDate("5-3-26"), "2026-03-05");
  });

  it("sanitizes Gemini API keys and migrates retired models to stable defaults", () => {
    assert.equal(sanitizeGeminiApiKey('Bearer "AQ.Ab8RN_testKey" \n '), "AQ.Ab8RN_testKey");
    assert.equal(sanitizeGeminiApiKey("GEMINI_API_KEY=AQ.Ab8RN_testKey"), "AQ.Ab8RN_testKey");
    assert.equal(resolveGeminiModel("gemini-3.5-flash-lite"), "gemini-3.5-flash-lite");
    for (const retired of RETIRED_MODELS) {
      assert.equal(resolveGeminiModel(retired), "gemini-3.5-flash-lite");
    }
  });

  it("parses Indian currency strings safely", () => {
    assert.equal(parseSafeNumber("₹12,450.75"), 12450.75);
    assert.equal(parseSafeNumber("18%"), 18);
    assert.equal(parseSafeNumber(null, 0), 0);
  });

  it("maps optical HSN chapters to store categories accurately", () => {
    const makeCat = (
      id: string,
      name: string,
      code: string,
      hsnCode: string,
      gst: number
    ): CategoryItem => ({
      id,
      organizationId: "org-test",
      name,
      printName: name,
      code,
      hsnCode,
      cgstPercent: String(gst / 2),
      sgstPercent: String(gst / 2),
      igstPercent: String(gst),
      isStockable: true,
      defaultSaleDiscount: "0.00",
      defaultPurchaseDiscount: "0.00",
      isSystem: true,
      isActive: true,
      allowNegativeStock: true,
      displayOrder: Number(id),
    });

    const categories: CategoryItem[] = [
      makeCat("1", "Frames", "FRAME", "9003", 12),
      makeCat("2", "Sunglasses", "SUNGLASSES", "900410", 12),
      makeCat("3", "Contact Lenses", "CONTACT_LENS", "90013000", 12),
      makeCat("4", "Solutions", "SOLUTION", "3307", 18),
    ];

    assert.equal(matchCategoryByHsn("90031100", categories)?.code, "FRAME");
    assert.equal(matchCategoryByHsn("90041000", categories)?.code, "SUNGLASSES");
    assert.equal(matchCategoryByHsn("90013000", categories)?.code, "CONTACT_LENS");
    assert.equal(matchCategoryByHsn("33079090", categories)?.code, "SOLUTION");
  });

  it("extracts Luxottica article specs cleanly", () => {
    const specs = extractOpticalSpecs("Ray-Ban Aviator", "0RB2140901/5850");
    assert.equal(specs.brand, "Ray-Ban");
    assert.equal(specs.model, "RB2140");
    assert.equal(specs.size, "50");
  });
});
