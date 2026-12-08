import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveCrossStoreInventoryAccess,
  canMutateInventoryForShop,
  type InventoryStoreOption,
} from "../lib/inventory-store-scope";

const SINGLE_SHOP: InventoryStoreOption[] = [
  { id: "shop-a", name: "Main Branch", displayName: "Main Branch" },
];

const MULTI_SHOPS: InventoryStoreOption[] = [
  { id: "shop-a", name: "Punjab Optics - Main", displayName: "Main" },
  { id: "shop-b", name: "Punjab Optics - Mall", displayName: "Mall" },
  { id: "shop-c", name: "Punjab Optics - West", displayName: "West" },
];

test("single-store org hides store switcher even when toggle is ON", () => {
  const res = resolveCrossStoreInventoryAccess({
    ownShopId: "shop-a",
    requestedShopId: "shop-b",
    orgShops: SINGLE_SHOP,
    allowCrossStoreToggle: true,
  });

  assert.equal(res.canSwitchStores, false);
  assert.equal(res.activeShopId, "shop-a");
  assert.equal(res.isViewingOtherStore, false);
  assert.deepEqual(res.availableShops, []);
  assert.equal(res.requestedShopRejected, true);
});

test("multi-store org with toggle OFF hides switcher and locks to own store", () => {
  const res = resolveCrossStoreInventoryAccess({
    ownShopId: "shop-a",
    requestedShopId: "shop-b",
    orgShops: MULTI_SHOPS,
    allowCrossStoreToggle: false,
  });

  assert.equal(res.canSwitchStores, false);
  assert.equal(res.activeShopId, "shop-a");
  assert.equal(res.isViewingOtherStore, false);
  assert.deepEqual(res.availableShops, []);
  assert.equal(res.requestedShopRejected, true);
});

test("multi-store org with toggle ON allows viewing sister store in same org", () => {
  const res = resolveCrossStoreInventoryAccess({
    ownShopId: "shop-a",
    requestedShopId: "shop-b",
    orgShops: MULTI_SHOPS,
    allowCrossStoreToggle: true,
  });

  assert.equal(res.canSwitchStores, true);
  assert.equal(res.activeShopId, "shop-b");
  assert.equal(res.isViewingOtherStore, true);
  assert.equal(res.availableShops.length, 3);
  assert.equal(res.requestedShopRejected, false);
});

test("multi-store org with toggle ON rejects foreign shopId not in orgShops", () => {
  const res = resolveCrossStoreInventoryAccess({
    ownShopId: "shop-a",
    requestedShopId: "foreign-org-shop-999",
    orgShops: MULTI_SHOPS,
    allowCrossStoreToggle: true,
  });

  assert.equal(res.canSwitchStores, true);
  assert.equal(res.activeShopId, "shop-a");
  assert.equal(res.isViewingOtherStore, false);
  assert.equal(res.requestedShopRejected, true);
});

test("multi-store org with toggle ON defaults to own store when requestedShopId is omitted", () => {
  const res = resolveCrossStoreInventoryAccess({
    ownShopId: "shop-b",
    requestedShopId: undefined,
    orgShops: MULTI_SHOPS,
    allowCrossStoreToggle: true,
  });

  assert.equal(res.canSwitchStores, true);
  assert.equal(res.activeShopId, "shop-b");
  assert.equal(res.isViewingOtherStore, false);
  assert.equal(res.requestedShopRejected, false);
});

test("canMutateInventoryForShop respects toggle and multi-store rules for SHOP_MANAGER", () => {
  assert.equal(
    canMutateInventoryForShop({
      userRole: "SHOP_MANAGER",
      userShopId: "shop-a",
      targetItemShopId: "shop-b",
      allowCrossStoreToggle: true,
      isMultiStoreOrg: true,
    }),
    true
  );

  assert.equal(
    canMutateInventoryForShop({
      userRole: "SHOP_MANAGER",
      userShopId: "shop-a",
      targetItemShopId: "shop-b",
      allowCrossStoreToggle: false,
      isMultiStoreOrg: true,
    }),
    false
  );

  assert.equal(
    canMutateInventoryForShop({
      userRole: "SHOP_MANAGER",
      userShopId: "shop-a",
      targetItemShopId: "shop-a",
      allowCrossStoreToggle: false,
      isMultiStoreOrg: false,
    }),
    true
  );
});
