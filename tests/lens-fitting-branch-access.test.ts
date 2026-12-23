import test from "node:test";
import assert from "node:assert/strict";
import { canAccessRoute, getModuleKeyForRoute } from "../utils/permissions";

test("lens-fitting route is exempt from module permission restrictions for all authenticated users", () => {
  assert.equal(getModuleKeyForRoute("/shop/orders/123e4567/lens-fitting"), null);

  const restrictedUser = {
    role: "SHOP_MANAGER",
    permissions: {
      sales: false,
      edit_orders: false,
      switch_branches: false,
      settings: false,
    },
  };

  assert.equal(canAccessRoute(restrictedUser, "/shop/orders/123e4567/lens-fitting"), true);
});
