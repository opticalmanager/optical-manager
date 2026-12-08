import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  parseShopSettings,
  resolveShopTaxRule,
  getShopNickname,
  getInternalShopDisplayName,
  isNetTaxableSubtotalInvoice,
  resolveInvoiceLineDisplay,
} from "../utils/shop-settings";

describe("Shop Settings Normalization & GST Inclusive Logic", () => {
  it("parses JSONB object, JSON string, double-encoded string, and char-indexed spread objects", () => {
    assert.equal(parseShopSettings(null).taxationLogic, undefined);
    assert.equal(parseShopSettings({ taxationLogic: "inclusive" }).taxationLogic, "inclusive");

    const singleEncoded = JSON.stringify({ taxationLogic: "inclusive", gstRates: [5, 12] });
    assert.equal(parseShopSettings(singleEncoded).taxationLogic, "inclusive");

    const doubleEncoded = JSON.stringify(singleEncoded);
    assert.equal(parseShopSettings(doubleEncoded).taxationLogic, "inclusive");

    const charIndexed = Object.assign({}, ...singleEncoded.split("").map((ch, idx) => ({ [String(idx)]: ch })));
    assert.equal(parseShopSettings(charIndexed).taxationLogic, "inclusive");
    assert.deepEqual(parseShopSettings(charIndexed).gstRates, [5, 12]);
  });

  it("resolves taxRule to INCLUDE for inclusive shops and EXCLUDE by default otherwise", () => {
    assert.equal(resolveShopTaxRule({ taxationLogic: "inclusive" }), "INCLUDE");
    assert.equal(
      resolveShopTaxRule(JSON.stringify({ taxationLogic: "inclusive" })),
      "INCLUDE"
    );
    assert.equal(resolveShopTaxRule({ taxationLogic: "exclusive" }), "EXCLUDE");
    assert.equal(resolveShopTaxRule({}), "EXCLUDE");
    assert.equal(resolveShopTaxRule(null), "EXCLUDE");
  });

  it("detects post-discount net-taxable synced invoices and avoids double-subtracting discount", () => {
    // Drishti synced Precision Optics sample: 2026-2027/SI1430 (MRP 29,900, Disc 4,900 -> Final 25,000)
    const drishtiHeader = {
      subtotal: "21186.44",
      discount: "4900.00",
      tax: "3813.56",
      total: "25000.00",
    };
    const isNet = isNetTaxableSubtotalInvoice(drishtiHeader);
    assert.equal(isNet, true);

    const display = resolveInvoiceLineDisplay(
      {
        quantity: 1,
        unitPrice: "29900.00",
        subtotal: "21186.44",
        discountAmount: "4900.00",
        cgstAmount: "1906.78",
        sgstAmount: "1906.78",
        igstAmount: "0.00",
      },
      isNet
    );
    assert.equal(display.taxable, 21186.44);
    assert.equal(display.gst, 3813.56);
    assert.equal(display.amount, 25000.0);
  });

  it("preserves canonical pre-discount subtotal math for POS-created inclusive and exclusive invoices", () => {
    // Canonical inclusive sample: item ₹1000 incl 5% GST, ₹100 incl discount -> Final ₹900 (taxable 857.14, gst 42.86, gross ex 952.38, disc ex 95.24)
    const canonicalHeader = {
      subtotal: "952.38",
      discount: "95.24",
      tax: "42.86",
      total: "900.00",
    };
    const isNet = isNetTaxableSubtotalInvoice(canonicalHeader);
    assert.equal(isNet, false);

    const display = resolveInvoiceLineDisplay(
      {
        quantity: 1,
        unitPrice: "952.38",
        subtotal: "952.38",
        discountAmount: "95.24",
        cgstAmount: "21.43",
        sgstAmount: "21.43",
        igstAmount: "0.00",
      },
      isNet
    );
    assert.equal(display.taxable, 857.14);
    assert.equal(display.gst, 42.86);
    assert.equal(display.amount, 900.0);
  });

  it("resolves internal store nickname when set while keeping legal store name untouched", () => {
    const shopWithNickname = {
      name: "PRECISION OPTICS",
      settings: { nickname: "Gaur City Store" },
    };
    assert.equal(getShopNickname(shopWithNickname.settings), "Gaur City Store");
    assert.equal(getInternalShopDisplayName(shopWithNickname), "Gaur City Store");
    assert.equal(shopWithNickname.name, "PRECISION OPTICS");

    const shopWithBlankNickname = {
      name: "PRECISION OPTICS",
      settings: JSON.stringify({ nickname: "   " }),
    };
    assert.equal(getShopNickname(shopWithBlankNickname.settings), "");
    assert.equal(getInternalShopDisplayName(shopWithBlankNickname), "PRECISION OPTICS");

    assert.equal(
      getInternalShopDisplayName({ name: "Spectrum", nickname: "Spectrum Metro" }),
      "Spectrum Metro"
    );
  });
});
