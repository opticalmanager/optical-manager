import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  isLensLineItem,
  hasLensProductInOrder,
  deriveLensFittingStageMeta,
  extractLensBrandAndDesc,
  computeLensFittingTotals,
} from "../lib/lens-fitting-utils";

describe("Lens Fitting Utilities", () => {
  it("detects ophthalmic lens items and excludes non-lens optical items", () => {
    assert.equal(isLensLineItem({ category: "LENS", description: "1.59 D HMC" }), true);
    assert.equal(isLensLineItem({ category: "Optical Lenses", description: "ESSILOR CRIZAL" }), true);
    assert.equal(isLensLineItem({ category: null, description: "ZEISS 1.67 BlueGuard" }), true);
    assert.equal(isLensLineItem({ category: null, description: "Single Vision CR-39" }), true);
    assert.equal(isLensLineItem({ category: null, description: "Polycarbonate Anti-Glare" }), true);

    assert.equal(isLensLineItem({ category: "FRAME", description: "Ray-Ban Frame" }), false);
    assert.equal(isLensLineItem({ category: "SUNGLASSES", description: "Polarized Sunglasses" }), false);
    assert.equal(isLensLineItem({ category: "SOLUTION", description: "Opti-Free Solution" }), false);
    assert.equal(isLensLineItem({ category: "ACCESSORY", description: "Microfiber Cloth" }), false);
  });

  it("evaluates whether an order contains any lens item", () => {
    assert.equal(
      hasLensProductInOrder(
        [
          { category: "FRAME", description: "TITAN EYE FRAME" },
          { category: "LENS", description: "ESSILOR 1.59 D HMC" },
        ],
        "Frame • Lenses"
      ),
      true
    );

    assert.equal(
      hasLensProductInOrder([{ category: "FRAME", description: "TITAN EYE FRAME" }], "Frame"),
      false
    );
    assert.equal(
      hasLensProductInOrder([{ category: "CONTACT_LENS", description: "Acuvue Oasys" }], "Contact Lens"),
      false
    );
    assert.equal(hasLensProductInOrder([], "Optical Lenses"), true);
  });

  it("derives stage badge metadata in strict workflow precedence", () => {
    assert.deepEqual(deriveLensFittingStageMeta(null), { label: "Not Started", tone: "slate" });
    assert.deepEqual(deriveLensFittingStageMeta({}), { label: "Draft Saved", tone: "slate" });
    assert.deepEqual(deriveLensFittingStageMeta({ isOrdered: true }), { label: "Ordered to Lab", tone: "amber" });
    assert.deepEqual(deriveLensFittingStageMeta({ isOrdered: true, isReceived: true }), {
      label: "Lab Received",
      tone: "blue",
    });
    assert.deepEqual(deriveLensFittingStageMeta({ isOrdered: true, isReceived: true, isQcDone: true }), {
      label: "QC Passed",
      tone: "indigo",
    });
    assert.deepEqual(
      deriveLensFittingStageMeta({ isOrdered: true, isReceived: true, isQcDone: true, isReady: true }),
      { label: "Fitting Ready", tone: "emerald" }
    );
    assert.deepEqual(
      deriveLensFittingStageMeta({ isReady: true, isDelivered: true }),
      { label: "Delivered", tone: "emerald" }
    );
    assert.deepEqual(
      deriveLensFittingStageMeta({ isDelivered: true, isCancelled: true }),
      { label: "Cancelled", tone: "rose" }
    );
    assert.deepEqual(
      deriveLensFittingStageMeta({ isDelivered: true, isDamaged: true }),
      { label: "Damaged", tone: "rose" }
    );
  });

  it("extracts brand and description cleanly from invoice descriptions", () => {
    assert.deepEqual(extractLensBrandAndDesc("ESSILOR - 1.59 D HMC", "ESSILOR"), {
      brand: "ESSILOR",
      description: "1.59 D HMC",
    });
    assert.deepEqual(extractLensBrandAndDesc("ZEISS - 1.60 Clearview"), {
      brand: "ZEISS",
      description: "1.60 Clearview",
    });
    assert.deepEqual(extractLensBrandAndDesc("1.56 Blue Cut HMC"), {
      brand: "",
      description: "1.56 Blue Cut HMC",
    });
  });

  it("computes total quantity and excludes returned items from totalAmount", () => {
    const totals = computeLensFittingTotals([
      { rate: 450, quantity: 2, isReturned: false },
      { rate: 300, quantity: 1, isReturned: true },
      { rate: 150.5, quantity: 1, isReturned: false },
    ]);
    assert.deepEqual(totals, { totalQuantity: 4, totalAmount: 1050.5 });
  });
});
