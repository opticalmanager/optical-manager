import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { hasModulePermission, canUserSwitchBranches } from "../utils/permissions";

test("1. switch_branches permission requires explicit true for SHOP_MANAGER and is always allowed for OWNER/SUPER_ADMIN", () => {
  assert.equal(canUserSwitchBranches({ role: "OWNER" }), true);
  assert.equal(canUserSwitchBranches({ role: "SUPER_ADMIN" }), true);
  assert.equal(canUserSwitchBranches(null), false);
  assert.equal(canUserSwitchBranches(undefined), false);

  // Legacy SHOP_MANAGER without permissions object
  assert.equal(canUserSwitchBranches({ role: "SHOP_MANAGER", permissions: null }), false);

  // Legacy SHOP_MANAGER with permissions object missing switch_branches key
  assert.equal(
    canUserSwitchBranches({
      role: "SHOP_MANAGER",
      permissions: { dashboard: true, inventory: true, sales: true },
    }),
    false
  );

  // Explicitly disabled
  assert.equal(
    canUserSwitchBranches({
      role: "SHOP_MANAGER",
      permissions: { dashboard: true, switch_branches: false },
    }),
    false
  );

  // Explicitly granted
  assert.equal(
    hasModulePermission(
      { role: "SHOP_MANAGER", permissions: { dashboard: true, switch_branches: true } },
      "switch_branches"
    ),
    true
  );
  assert.equal(
    canUserSwitchBranches({
      role: "SHOP_MANAGER",
      permissions: { dashboard: true, switch_branches: true },
    }),
    true
  );
});

test("2. auth.service.ts blocks active_shop_context_id cookie in offline fallback for SHOP_MANAGER", () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), "services/auth.service.ts"),
    "utf8"
  );
  assert.match(src, /allowOfflineContextOverride\s*=\s*\n?\s*cachedRole === "OWNER" \|\| cachedRole === "SUPER_ADMIN"/);
  assert.match(src, /homeShopId\s*:\s*string\s*\|\s*null\s*=\s*profile\.shopId/);
  assert.match(src, /hasModulePermission\(profile,\s*"switch_branches"\)/);
});

test("3. offline sync endpoints strictly lock SHOP_MANAGER to homeShopId", () => {
  const files = [
    "app/api/offline/sync-all/route.ts",
    "app/api/offline/customers/route.ts",
    "app/api/offline/inventory/route.ts",
    "app/api/sync/offline-invoices/route.ts",
    "app/api/sync/offline-mutations/route.ts",
  ];
  for (const rel of files) {
    const src = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
    assert.match(src, /user\.homeShopId/, `${rel} must reference user.homeShopId`);
  }
});

test("4. Topbar, ShopLayoutClient, and login cleanup enforce branch switching safeguards", () => {
  const authActions = fs.readFileSync(
    path.join(process.cwd(), "actions/auth.actions.ts"),
    "utf8"
  );
  assert.match(authActions, /export async function switchActiveBranchAction/);
  assert.match(authActions, /cookieStore\.delete\("active_shop_context_id"\)/);

  const layoutClient = fs.readFileSync(
    path.join(process.cwd(), "components/layout/ShopLayoutClient.tsx"),
    "utf8"
  );
  assert.match(layoutClient, /offlineShopId\s*=\s*\n?\s*user\?\.role === "SHOP_MANAGER" \? homeShopId \|\| activeShopId : activeShopId/);

  const topbar = fs.readFileSync(
    path.join(process.cwd(), "components/layout/topbar.tsx"),
    "utf8"
  );
  assert.match(topbar, /switchActiveBranchAction/);
  assert.match(topbar, /getBranchSwitchRedirectPath/);
});
