import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  isExemptCustomLensCategory,
  validateOrderItemAgainstInventoryPolicy,
  validateFirstColumnProductIdentifier,
} from "../lib/order-inventory-policy";

describe("Order Booking Custom Product Inventory Policy", () => {
  it("recognizes spectacle/ophthalmic Lenses category as exempt while excluding Contact Lenses and non-lens categories", () => {
    assert.equal(isExemptCustomLensCategory("Lenses"), true);
    assert.equal(isExemptCustomLensCategory("LENS"), true);
    assert.equal(isExemptCustomLensCategory("Optical Lenses"), true);
    assert.equal(isExemptCustomLensCategory("Spectacle Lens"), true);
    assert.equal(isExemptCustomLensCategory("Rx Lenses"), true);

    assert.equal(isExemptCustomLensCategory("Contact Lenses"), false);
    assert.equal(isExemptCustomLensCategory("CONTACT_LENS"), false);
    assert.equal(isExemptCustomLensCategory("Frames"), false);
    assert.equal(isExemptCustomLensCategory("Sunglasses"), false);
    assert.equal(isExemptCustomLensCategory("Solution"), false);
    assert.equal(isExemptCustomLensCategory("Accessories"), false);
    assert.equal(isExemptCustomLensCategory(""), false);
  });

  it("allows all custom non-inventory items when toggle is ON (default)", () => {
    const res = validateOrderItemAgainstInventoryPolicy(
      {
        description: "Custom Unlisted Frame",
        category: "Frames",
        inventoryId: null,
        quantity: 1,
      },
      true
    );
    assert.equal(res.allowed, true);
  });

  it("blocks custom non-inventory non-lens items when toggle is OFF", () => {
    const frameRes = validateOrderItemAgainstInventoryPolicy(
      {
        description: "Custom Frame ABC",
        category: "Frames",
        inventoryId: null,
        quantity: 1,
      },
      false
    );
    assert.equal(frameRes.allowed, false);
    assert.equal(frameRes.code, "NOT_IN_INVENTORY");

    const clRes = validateOrderItemAgainstInventoryPolicy(
      {
        description: "Custom Contact Lens",
        category: "Contact Lenses",
        inventoryId: null,
        quantity: 2,
      },
      false
    );
    assert.equal(clRes.allowed, false);
    assert.equal(clRes.code, "NOT_IN_INVENTORY");
  });

  it("blocks out-of-stock or insufficient-stock non-lens inventory items when toggle is OFF", () => {
    const zeroStock = validateOrderItemAgainstInventoryPolicy(
      {
        description: "Ray-Ban RB5154",
        category: "Frames",
        inventoryId: "11111111-1111-1111-1111-111111111111",
        quantity: 1,
        availableStock: 0,
      },
      false
    );
    assert.equal(zeroStock.allowed, false);
    assert.equal(zeroStock.code, "INSUFFICIENT_STOCK");

    const exceedStock = validateOrderItemAgainstInventoryPolicy(
      {
        description: "Ray-Ban RB5154",
        category: "Frames",
        inventoryId: "11111111-1111-1111-1111-111111111111",
        quantity: 3,
        availableStock: 2,
      },
      false
    );
    assert.equal(exceedStock.allowed, false);
    assert.equal(exceedStock.code, "INSUFFICIENT_STOCK");

    const inStock = validateOrderItemAgainstInventoryPolicy(
      {
        description: "Ray-Ban RB5154",
        category: "Frames",
        inventoryId: "11111111-1111-1111-1111-111111111111",
        quantity: 2,
        availableStock: 2,
      },
      false
    );
    assert.equal(inStock.allowed, true);
  });

  it("always allows custom Lenses category items even when toggle is OFF", () => {
    const customLens = validateOrderItemAgainstInventoryPolicy(
      {
        description: "ESSILOR 1.67 CRIZAL ROCK CUSTOM RX",
        category: "Lenses",
        inventoryId: null,
        quantity: 2,
      },
      false
    );
    assert.equal(customLens.allowed, true);

    const zeroStockLens = validateOrderItemAgainstInventoryPolicy(
      {
        description: "ZEISS 1.60 Clearview",
        category: "Lenses",
        inventoryId: "22222222-2222-2222-2222-222222222222",
        quantity: 2,
        availableStock: 0,
      },
      false
    );
    assert.equal(zeroStockLens.allowed, true);
  });

  it("allows blank first-column barcode/code ONLY for Lenses category and requires it for all other categories", () => {
    const lensBlank = validateFirstColumnProductIdentifier({
      description: "ESSILOR 1.59 D HMC",
      category: "Lenses",
      inventoryId: null,
      searchQuery: "",
      barcode: "",
      productCode: "",
      sku: "",
    });
    assert.equal(lensBlank.allowed, true);

    const frameBlank = validateFirstColumnProductIdentifier({
      description: "Ray-Ban Frame",
      category: "Frames",
      inventoryId: null,
      searchQuery: "",
      barcode: "",
      productCode: "",
      sku: "",
    });
    assert.equal(frameBlank.allowed, false);

    const clBlank = validateFirstColumnProductIdentifier({
      description: "Acuvue Oasys",
      category: "Contact Lenses",
      inventoryId: null,
      searchQuery: "",
      barcode: "",
      productCode: "",
      sku: "",
    });
    assert.equal(clBlank.allowed, false);

    const frameWithCode = validateFirstColumnProductIdentifier({
      description: "Ray-Ban Frame",
      category: "Frames",
      inventoryId: null,
      searchQuery: "RB5154",
    });
    assert.equal(frameWithCode.allowed, true);
  });
});
