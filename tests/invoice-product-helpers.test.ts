import test from "node:test";
import assert from "node:assert/strict";
import {
  ensureTrailingBlankRow,
  formatCompactCurrencyAmount,
  formatInvoiceProductDescription,
  isPairPricedOpticalCategory,
  rankProductSuggestions,
  resolveOpticalSelectionPricing,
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

test("2. resolveOpticalSelectionPricing defaults Lenses & Contact Lenses to Qty 2 at pair price and halves cleanly on Qty 1", () => {
  // Even rupee pair price: ₹1,000 -> Qty 2 @ ₹500/lens = ₹1,000; Qty 1 = ₹500 (exact half)
  const lens = resolveOpticalSelectionPricing(1000, "Lenses", "LENS");
  assert.equal(lens.isPairPriced, true);
  assert.equal(lens.defaultQuantity, 2);
  assert.equal(lens.unitPrice, 500);
  assert.equal(lens.pairCatalogPrice, 1000);
  assert.equal(lens.defaultQuantity * lens.unitPrice, 1000);
  assert.equal(1 * lens.unitPrice, 500);

  // Odd rupee pair price: ₹999 -> Qty 2 @ ₹499.50/lens = ₹999; Qty 1 = ₹499.50 (exact half)
  const contactLens = resolveOpticalSelectionPricing(999, "Contact Lenses", "CONTACT_LENS");
  assert.equal(contactLens.isPairPriced, true);
  assert.equal(contactLens.defaultQuantity, 2);
  assert.equal(contactLens.unitPrice, 499.5);
  assert.equal(contactLens.pairCatalogPrice, 999);
  assert.equal(Number((contactLens.defaultQuantity * contactLens.unitPrice).toFixed(2)), 999);
  assert.equal(1 * contactLens.unitPrice, 499.5);

  // Non-pair categories retain Qty 1 and full catalog unitPrice
  const frame = resolveOpticalSelectionPricing(2500, "Frames", "FRAME");
  assert.equal(frame.isPairPriced, false);
  assert.equal(frame.defaultQuantity, 1);
  assert.equal(frame.unitPrice, 2500);
  assert.equal(frame.pairCatalogPrice, undefined);

  const solution = resolveOpticalSelectionPricing(350, "Contact Lens Solution", "SOLUTION");
  assert.equal(solution.isPairPriced, false);
  assert.equal(solution.defaultQuantity, 1);
  assert.equal(solution.unitPrice, 350);

  // Zero / invalid price guard
  const zeroLens = resolveOpticalSelectionPricing(0, "Lenses");
  assert.equal(zeroLens.isPairPriced, true);
  assert.equal(zeroLens.defaultQuantity, 2);
  assert.equal(zeroLens.unitPrice, 0);
  assert.equal(zeroLens.pairCatalogPrice, undefined);
});

test("3. formatCompactCurrencyAmount formats integer and fractional Indian currency values cleanly", () => {
  assert.equal(formatCompactCurrencyAmount(1000), "1,000");
  assert.equal(formatCompactCurrencyAmount(499.5), "499.50");
  assert.equal(formatCompactCurrencyAmount(NaN), "0");
});

test("4. ranking, description formatting, and trailing blank row invariants stay intact", () => {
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
