import test from "node:test";
import assert from "node:assert/strict";
import {
  computeLineDisplayPrice,
  resolveUnitPriceFromLinePrice,
} from "../lib/invoice-product-helpers";

test("computeLineDisplayPrice scales price proportionally with quantity", () => {
  assert.equal(computeLineDisplayPrice(1, 1000), 1000);
  assert.equal(computeLineDisplayPrice(2, 1000), 2000);
  assert.equal(computeLineDisplayPrice(3, 499.5), 1498.5);
  assert.equal(computeLineDisplayPrice("", 1000), 0);
  assert.equal(computeLineDisplayPrice(2, 0), 0);
});

test("resolveUnitPriceFromLinePrice converts entered line price back to unit price", () => {
  const perUnit = resolveUnitPriceFromLinePrice(2400, 2);
  assert.equal(perUnit, 1200);
  // Subsequent quantity change to 3 scales cleanly to 3600
  assert.equal(computeLineDisplayPrice(3, perUnit), 3600);

  // Handles non-divisible totals without losing line total precision
  const thirdUnit = resolveUnitPriceFromLinePrice(100, 3);
  assert.equal(computeLineDisplayPrice(3, thirdUnit), 100);
});
