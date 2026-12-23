import test from "node:test";
import assert from "node:assert/strict";
import { assertEntityAccess, type TenantUser } from "../lib/tenant-guard";

test("assertEntityAccess allows SHOP_MANAGER with switch_branches to access sister branch in same org", () => {
  const managerWithSwitch: TenantUser = {
    id: "user-1",
    role: "SHOP_MANAGER",
    organizationId: "org-1",
    shopId: "shop-home",
    permissions: { switch_branches: true },
    isActive: true,
  };

  assert.doesNotThrow(() =>
    assertEntityAccess(managerWithSwitch, "org-1", "shop-sister")
  );
});

test("assertEntityAccess still blocks SHOP_MANAGER with switch_branches from foreign organization", () => {
  const managerWithSwitch: TenantUser = {
    id: "user-1",
    role: "SHOP_MANAGER",
    organizationId: "org-1",
    shopId: "shop-home",
    permissions: { switch_branches: true },
    isActive: true,
  };

  assert.throws(
    () => assertEntityAccess(managerWithSwitch, "org-foreign", "shop-foreign"),
    /foreign organization/i
  );
});

test("assertEntityAccess blocks SHOP_MANAGER without switch_branches from sister branch", () => {
  const standardManager: TenantUser = {
    id: "user-2",
    role: "SHOP_MANAGER",
    organizationId: "org-1",
    shopId: "shop-home",
    permissions: { switch_branches: false },
    isActive: true,
  };

  assert.doesNotThrow(() =>
    assertEntityAccess(standardManager, "org-1", "shop-home")
  );
  assert.throws(
    () => assertEntityAccess(standardManager, "org-1", "shop-sister"),
    /foreign shop outlet/i
  );
});
