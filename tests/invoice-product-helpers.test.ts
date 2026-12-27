import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  ensureTrailingBlankRow,
  formatInvoiceProductDescription,
  hasInventoryLensIdentifier,
  isLineItemFilled,
  isPairPricedOpticalCategory,
  rankProductSuggestions,
  resolveOpticalSelectionPricing,
  resolveSmartOpticalPricing,
  roundUpToNearestRupee,
  shouldDefaultToPairQuantity,
} from "../lib/invoice-product-helpers";

test("1. isPairPricedOpticalCategory matches Lens & Contact Lens variants while excluding non-pair accessories/solutions", () => {
  // Positive optical lens / contact lens categories
  assert.equal(isPairPricedOpticalCategory("Lenses"), true);
  assert.equal(isPairPricedOpticalCategory("LENS"), true);
  assert.equal(isPairPricedOpticalCategory("Lens"), true);
  assert.equal(isPairPricedOpticalCategory("Contact Lenses"), true);
  assert.equal(isPairPricedOpticalCategory("CONTACT_LENS"), true);
  assert.equal(isPairPricedOpticalCategory("Contact Lens"), true);
  assert.equal(isPairPricedOpticalCategory("Rx Lenses", "LENS"), true);
  assert.equal(isPairPricedOpticalCategory("Single Vision Lens"), true);
  assert.equal(isPairPricedOpticalCategory("Progressive Lenses"), true);

  // Explicit exclusions — never treat solutions, cleaners, cases, frames, sunglasses, or accessories as 2-pc pairs
  assert.equal(isPairPricedOpticalCategory("Frames"), false);
  assert.equal(isPairPricedOpticalCategory("FRAME"), false);
  assert.equal(isPairPricedOpticalCategory("Sunglasses"), false);
  assert.equal(isPairPricedOpticalCategory("SUNGLASSES"), false);
  assert.equal(isPairPricedOpticalCategory("Reading Glasses"), false);
  assert.equal(isPairPricedOpticalCategory("Solutions"), false);
  assert.equal(isPairPricedOpticalCategory("Contact Lens Solution"), false);
  assert.equal(isPairPricedOpticalCategory("Lenses", "Contact Lens Solution"), false);
  assert.equal(isPairPricedOpticalCategory("Lens Cleaner"), false);
  assert.equal(isPairPricedOpticalCategory("Contact Lens Case"), false);
  assert.equal(isPairPricedOpticalCategory("Accessories"), false);
  assert.equal(isPairPricedOpticalCategory("General"), false);
  assert.equal(isPairPricedOpticalCategory("", null, undefined), false);
});

test("2. resolveOpticalSelectionPricing defaults Lenses & Contact Lenses to Qty 2 with real catalog unitPrice (no halving)", () => {
  // Catalog unit price = ₹200 -> Qty 2 = ₹400, Qty 1 = ₹200, Qty 3 = ₹600, Qty 4 = ₹800
  const lens = resolveOpticalSelectionPricing(200, "Lenses", "LENS");
  assert.equal(lens.isPairDefaultQty, true);
  assert.equal(lens.defaultQuantity, 2);
  assert.equal(lens.unitPrice, 200);
  assert.equal(1 * lens.unitPrice, 200);
  assert.equal(lens.defaultQuantity * lens.unitPrice, 400);
  assert.equal(3 * lens.unitPrice, 600);
  assert.equal(4 * lens.unitPrice, 800);

  const contactLens = resolveOpticalSelectionPricing(499.5, "Contact Lenses", "CONTACT_LENS");
  assert.equal(contactLens.isPairDefaultQty, true);
  assert.equal(contactLens.defaultQuantity, 2);
  assert.equal(contactLens.unitPrice, 499.5);
  assert.equal(1 * contactLens.unitPrice, 499.5);
  assert.equal(contactLens.defaultQuantity * contactLens.unitPrice, 999);
  assert.equal(3 * contactLens.unitPrice, 1498.5);
  assert.equal(4 * contactLens.unitPrice, 1998);

  // Non-pair categories retain Qty 1 and full catalog unitPrice
  const frame = resolveOpticalSelectionPricing(2500, "Frames", "FRAME");
  assert.equal(frame.isPairDefaultQty, false);
  assert.equal(frame.defaultQuantity, 1);
  assert.equal(frame.unitPrice, 2500);

  const solution = resolveOpticalSelectionPricing(350, "Contact Lens Solution", "SOLUTION");
  assert.equal(solution.isPairDefaultQty, false);
  assert.equal(solution.defaultQuantity, 1);
  assert.equal(solution.unitPrice, 350);

  // Zero / invalid price guard
  const zeroLens = resolveOpticalSelectionPricing(0, "Lenses");
  assert.equal(zeroLens.isPairDefaultQty, true);
  assert.equal(zeroLens.defaultQuantity, 2);
  assert.equal(zeroLens.unitPrice, 0);
});

test("3. ranking, description formatting, and trailing blank row invariants stay intact", () => {
  const ranked = rankProductSuggestions(
    [
      { id: "1", name: "Lens Case", sku: "CASE-10" },
      { id: "2", productName: "Crizal Rock Blue Cut", productCode: "CRZ-100", brand: "Essilor" },
    ],
    "CRZ-100"
  );
  assert.equal(ranked[0].id, "2");
  assert.equal(
    formatInvoiceProductDescription({ brand: "Essilor", productName: "Crizal Rock", model: "1.56" }),
    "Crizal Rock • Essilor • 1.56"
  );

  const blankFactory = (): { inventoryId: string | null; searchQuery: string; description: string } => ({
    inventoryId: null,
    searchQuery: "",
    description: "",
  });
  const rows = ensureTrailingBlankRow([{ inventoryId: "x", searchQuery: "A", description: "B" }], blankFactory);
  assert.equal(rows.length, 2);
  assert.equal(rows[1].inventoryId, null);
});

test("4. isLineItemFilled recognizes sellingPrice/rowTotal and NewInvoiceForm guards last-column Enter", () => {
  assert.equal(isLineItemFilled({ sellingPrice: 500 }), true);
  assert.equal(isLineItemFilled({ rowTotal: 1120 }), true);
  assert.equal(isLineItemFilled({ description: "", searchQuery: "", unitPrice: 0, sellingPrice: 0, rowTotal: 0 }), false);

  const formSrc = fs.readFileSync(
    path.join(process.cwd(), "components/shop/NewInvoiceForm.tsx"),
    "utf8"
  );
  assert.match(formSrc, /const handleRowTotalKeyDown =/);
  assert.match(formSrc, /onKeyDown=\{\(e\) => handleRowTotalKeyDown\(e, index, item\)\}/);
  assert.match(formSrc, /tabIndex=\{-1\}[\s\S]*?data-ignore-enter-nav="true"[\s\S]*?onClick=\{\(\) => handleRemoveRow\(index\)\}/);
  assert.match(formSrc, /if \(row\.inventoryId && !isOpen\)/);
  assert.match(formSrc, /const updateLineItem = \(index: number, fields: Partial<LineItem>\) => \{\s*setLineItems\(\(prev\) =>/);
});

test("5. roundUpToNearestRupee rounds up smartly without floating-point phantom rupees", () => {
  assert.deepEqual(roundUpToNearestRupee(2689), { exactTotal: 2689, roundedTotal: 2689, roundOff: 0 });
  assert.deepEqual(roundUpToNearestRupee(2689.0000000005), { exactTotal: 2689, roundedTotal: 2689, roundOff: 0 });
  assert.deepEqual(roundUpToNearestRupee(2689.2), { exactTotal: 2689.2, roundedTotal: 2690, roundOff: 0.8 });
  assert.deepEqual(roundUpToNearestRupee(2689.01), { exactTotal: 2689.01, roundedTotal: 2690, roundOff: 0.99 });
  assert.deepEqual(roundUpToNearestRupee(0), { exactTotal: 0, roundedTotal: 0, roundOff: 0 });
  assert.deepEqual(roundUpToNearestRupee(-10), { exactTotal: 0, roundedTotal: 0, roundOff: 0 });

  const formSrc = fs.readFileSync(
    path.join(process.cwd(), "components/shop/NewInvoiceForm.tsx"),
    "utf8"
  );
  // Ensure user-entered sellingPrice / unitPrice is preserved on rowTotal edit instead of back-calculating to 2987.78
  assert.match(formSrc, /if \(taxRule === "INCLUDE" && existingSelling > 0 && targetTotal <= enteredGrossInc\)/);
  assert.match(formSrc, /merged\.sellingPrice = existingSelling;/);
  assert.match(formSrc, /roundUpToNearestRupee\(rawGrandTotal\)/);
});

test("6. barcoded/coded inventory lenses default to Qty 1 while custom/uncoded lenses default to Qty 2 across NewInvoiceForm & BillToBillForm", () => {
  // Real inventory lens WITH barcode / productCode -> Qty 1
  assert.equal(
    hasInventoryLensIdentifier({ inventoryId: "uuid-1", barcode: "8901234567890" }),
    true
  );
  assert.equal(
    shouldDefaultToPairQuantity(["Lenses"], { inventoryId: "uuid-1", productCode: "LEN-100" }),
    false
  );
  const codedLens = resolveSmartOpticalPricing({
    price: 500,
    categories: ["Lenses", "LENS"],
    inventoryId: "uuid-1",
    productCode: "LEN-100",
    sku: "LEN-100",
  });
  assert.equal(codedLens.isPairDefaultQty, false);
  assert.equal(codedLens.defaultQuantity, 1);
  assert.equal(codedLens.unitPrice, 500);

  // Inventory lens WITHOUT barcode/productCode/sku -> Qty 2
  const uncodedInvLens = resolveSmartOpticalPricing({
    price: 500,
    categories: ["Lenses"],
    inventoryId: "uuid-2",
    barcode: "",
    productCode: "N/A",
    sku: "",
  });
  assert.equal(uncodedInvLens.isPairDefaultQty, true);
  assert.equal(uncodedInvLens.defaultQuantity, 2);

  // Synthetic auto-ingested CUST-... lens -> treated as custom -> Qty 2
  const syntheticCustomLens = resolveSmartOpticalPricing({
    price: 750,
    categories: ["Lenses"],
    inventoryId: "uuid-3",
    productCode: "CUST-MY4HA3LR-345",
    sku: "CUST-MY4HA3LR-345",
  });
  assert.equal(syntheticCustomLens.isPairDefaultQty, true);
  assert.equal(syntheticCustomLens.defaultQuantity, 2);

  // Manual custom lens row (no inventoryId) -> Qty 2
  const customLens = resolveSmartOpticalPricing({
    price: 800,
    categories: ["Lenses"],
    inventoryId: null,
  });
  assert.equal(customLens.isPairDefaultQty, true);
  assert.equal(customLens.defaultQuantity, 2);

  // Non-lens custom item -> Qty 1
  const customFrame = resolveSmartOpticalPricing({
    price: 1200,
    categories: ["Frames"],
    inventoryId: null,
  });
  assert.equal(customFrame.isPairDefaultQty, false);
  assert.equal(customFrame.defaultQuantity, 1);

  // Verify both forms consume the shared centralized helper
  const newInvoiceSrc = fs.readFileSync(
    path.join(process.cwd(), "components/shop/NewInvoiceForm.tsx"),
    "utf8"
  );
  assert.match(newInvoiceSrc, /resolveSmartOpticalPricing/);
  assert.match(newInvoiceSrc, /shouldDefaultToPairQuantity/);

  const billToBillSrc = fs.readFileSync(
    path.join(process.cwd(), "components/shop/BillToBillForm.tsx"),
    "utf8"
  );
  assert.match(billToBillSrc, /resolveSmartOpticalPricing/);
  assert.match(billToBillSrc, /shouldDefaultToPairQuantity/);
});
