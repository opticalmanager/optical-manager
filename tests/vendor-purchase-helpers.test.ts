import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeVendorPhone,
  canonicalizeVendorMatchKey,
  resolveVendorCategoryFromItems,
  parseDrishtiVendorRow,
  calculatePurchaseOrderTotals,
  reconstructDrishtiPurchaseLine,
} from "../lib/vendor-purchase-helpers";

test("1. parseDrishtiVendorRow recovers shifted email, GSTIN, PAN, state, and tax preference", () => {
  const cleaned = parseDrishtiVendorRow({
    V_ID: "21",
    V_NAME: "OPTI PLAZA",
    ADDRESS: "208, 2ND FLOOR, KATRA BARYAN",
    AREA: "NEW DELHI",
    CITY: "Delhi",
    PINCODE: "110006",
    PHONE: "7838828281",
    MOBILE: "7838828281",
    C_PERSON: "ordersoc@yahoo.co.in",
    EMAIL: "07AAAFO9529N1ZP",
    ITEMS: "CGST",
  });

  assert.ok(cleaned);
  assert.equal(cleaned.name, "OPTI PLAZA");
  assert.equal(cleaned.email, "ordersoc@yahoo.co.in");
  assert.equal(cleaned.contactPerson, null);
  assert.equal(cleaned.gstin, "07AAAFO9529N1ZP");
  assert.equal(cleaned.panNumber, "AAAFO9529N");
  assert.equal(cleaned.state, "Delhi");
  assert.equal(cleaned.taxPreference, "CGST_SGST");
  assert.equal(cleaned.phone, "7838828281");
  assert.equal(cleaned.pincode, "110006");
});

test("2. normalizeVendorPhone supports Indian 10-digit mobiles and STD landlines", () => {
  const mobile = normalizeVendorPhone("+91 98104-57631");
  assert.equal(mobile.isValid, true);
  assert.equal(mobile.primary, "9810457631");

  const noidaLandline = normalizeVendorPhone("0120-2533669/70");
  assert.equal(noidaLandline.isValid, true);
  assert.equal(noidaLandline.primary, "01202533669");
  assert.equal(noidaLandline.secondaryNote, "0120-2533669/70");

  const delhiLandline = normalizeVendorPhone("01143065185");
  assert.equal(delhiLandline.isValid, true);
  assert.equal(delhiLandline.primary, "01143065185");

  const emptyDash = normalizeVendorPhone("-");
  assert.equal(emptyDash.isValid, true);
  assert.equal(emptyDash.primary, null);
});

test("3. canonicalizeVendorMatchKey unifies Drishti & inventory vendor spelling variants", () => {
  assert.equal(
    canonicalizeVendorMatchKey("STERLING META-PLAST INDIA PVT.LTD."),
    canonicalizeVendorMatchKey("STERLING METAPLAST INDIA PRIVATE LIMITED")
  );
  assert.equal(
    canonicalizeVendorMatchKey("SANDEEP OPTICAL CO.PVT.LTD."),
    canonicalizeVendorMatchKey("SANDEEP OPTICAL CO. PVT. LTD")
  );
  assert.equal(
    resolveVendorCategoryFromItems(["LENSES", "L"]),
    "LENSES"
  );
  assert.equal(
    resolveVendorCategoryFromItems(["FRAMES", "SUNGLASS"]),
    "FRAMES"
  );
  assert.equal(
    resolveVendorCategoryFromItems(["CONTACT-LENSES", "SOLUTIONS"]),
    "CONTACT_LENSES"
  );
});

test("4. calculatePurchaseOrderTotals multiplies unit/base prices by qty and never double-counts IGST+CGST", () => {
  const summary = calculatePurchaseOrderTotals(
    [
      {
        quantity: 2,
        unitPrice: 1120,
        basePrice: 1000,
        cgstAmount: 120,
        sgstAmount: 120,
        igstAmount: 240, // even if populated, only CGST+SGST must count for SGST_CGST!
        totalPurchasePrice: 2240,
      },
      {
        quantity: 1,
        unitPrice: 590,
        basePrice: 500,
        cgstAmount: 45,
        sgstAmount: 45,
        igstAmount: 90,
        totalPurchasePrice: 590,
      },
    ],
    "SGST_CGST",
    0,
    0
  );

  assert.equal(summary.totalQuantity, 3);
  assert.equal(summary.totalBasePrice, 2500);
  assert.equal(summary.totalGstAmount, 330);
  assert.equal(summary.totalPurchase, 2830);
  assert.equal(summary.totalNetPurchase, 2830);
});

test("5. reconstructDrishtiPurchaseLine handles Inclusive (TAXIE=I) and Exclusive (TAXIE=E) accurately", () => {
  const inclusive = reconstructDrishtiPurchaseLine({
    rate: 460,
    qty: 2,
    discount: 0,
    pGst: 12,
    gstAmountRaw: 98.57,
    netTotalRaw: 920,
    taxRule: "INCLUDE",
    taxType: "SGST_CGST",
  });
  assert.equal(inclusive.totalPurchasePrice, 920);
  assert.equal(inclusive.basePrice, 410.72); // (920 - 98.57) / 2 = 410.715 -> 410.72
  assert.equal(inclusive.cgstAmount + inclusive.sgstAmount, 98.57);
  assert.equal(inclusive.igstAmount, 0);

  const exclusive = reconstructDrishtiPurchaseLine({
    rate: 1695,
    qty: 1,
    discount: 0,
    pGst: 12,
    gstAmountRaw: 203.4,
    netTotalRaw: 1695,
    taxRule: "EXCLUDE",
    taxType: "IGST",
  });
  assert.equal(exclusive.basePrice, 1695);
  assert.equal(exclusive.igstAmount, 203.4);
  assert.equal(exclusive.cgstAmount, 0);
  assert.equal(exclusive.totalPurchasePrice, 1898.4);
});
