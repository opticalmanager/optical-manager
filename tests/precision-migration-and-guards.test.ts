import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  normalizePhone10,
  normalizeFullName,
  isSameCustomerIdentity,
  isPlaceholderPhone,
} from "../lib/customer-identity";

test("1. normalizePhone10 strips country codes, spaces, dashes and preserves 10-digit mobile", () => {
  assert.equal(normalizePhone10("+91 98765-43210"), "9876543210");
  assert.equal(normalizePhone10("09876543210"), "9876543210");
  assert.equal(normalizePhone10("98765 43210"), "9876543210");
  assert.equal(normalizePhone10(""), "");
  assert.equal(normalizePhone10(null), "");
});

test("2. normalizeFullName normalizes whitespace and case without fuzzy spelling merges", () => {
  assert.equal(normalizeFullName("  Rahul   Sharma "), "rahul sharma");
  assert.equal(normalizeFullName("RAHUL SHARMA"), "rahul sharma");
  assert.notEqual(normalizeFullName("Rahul Sharma"), normalizeFullName("Rahul Verma"));
  assert.notEqual(normalizeFullName("Mohd Arif"), normalizeFullName("Mohammad Arif"));
});

test("3. isSameCustomerIdentity merges exact (phone + name), keeps family members separate, and blocks CASH", () => {
  // Exact match across stores with formatting variations
  assert.equal(
    isSameCustomerIdentity(
      { phone: "+91 98111-22233", fullName: "  PRIYA   SINGH " },
      "9811122233",
      "Priya Singh"
    ),
    true
  );

  // Family members sharing same phone must stay separate
  assert.equal(
    isSameCustomerIdentity(
      { phone: "9811122233", fullName: "Priya Singh" },
      "9811122233",
      "Rohan Singh"
    ),
    false
  );

  // Fuzzy spelling variant must NOT merge
  assert.equal(
    isSameCustomerIdentity(
      { phone: "9811122233", fullName: "Priya Singh" },
      "9811122233",
      "Priya Sinha"
    ),
    false
  );

  // Walk-in CASH and placeholder phones must never match
  assert.equal(
    isSameCustomerIdentity(
      { phone: "9811122233", fullName: "CASH" },
      "9811122233",
      "CASH"
    ),
    false
  );

  assert.equal(isPlaceholderPhone("0000000000"), true);
  assert.equal(isPlaceholderPhone("+91 0000000000"), true);
  assert.equal(
    isSameCustomerIdentity(
      { phone: "0000000000", fullName: "Rahul" },
      "0000000000",
      "Rahul"
    ),
    false
  );
  assert.equal(
    isSameCustomerIdentity(
      { phone: "9811122233", fullName: "Legacy Walk-In" },
      "9811122233",
      "Legacy Walk-In"
    ),
    false
  );
});

test("4. All 8 inventory/dashboard/offline/layout queries enforce inventory.isActive guards", () => {
  const root = process.cwd();

  const dashboardSvc = fs.readFileSync(path.join(root, "services/dashboard.service.ts"), "utf8");
  assert.match(dashboardSvc, /6\. Low Stock Count[\s\S]*?eq\(inventory\.isActive,\s*true\)/);
  assert.match(dashboardSvc, /14\. Low Stock Inventory List[\s\S]*?eq\(inventory\.isActive,\s*true\)/);

  const inventorySvc = fs.readFileSync(path.join(root, "services/inventory.service.ts"), "utf8");
  assert.match(inventorySvc, /export async function getInventoryByShop[\s\S]*?eq\(inventory\.isActive,\s*true\)/);
  assert.match(inventorySvc, /export async function getLowStockItems[\s\S]*?eq\(inventory\.isActive,\s*true\)/);
  assert.match(inventorySvc, /export async function searchInventoryItems[\s\S]*?eq\(inventory\.isActive,\s*true\)/);
  assert.match(inventorySvc, /export async function ingestCustomProductToInventory[\s\S]*?eq\(inventory\.isActive,\s*true\)/);

  const syncAll = fs.readFileSync(path.join(root, "app/api/offline/sync-all/route.ts"), "utf8");
  assert.match(syncAll, /eq\(inventory\.isActive,\s*true\)/);
  assert.doesNotMatch(syncAll, /\.limit\(isOwner \? 5000 : 1000\)/);
  assert.doesNotMatch(syncAll, /\.limit\(isOwner \? 5000 : 2000\)/);

  const ownerLayout = fs.readFileSync(path.join(root, "app/(dashboard)/owner/layout.tsx"), "utf8");
  assert.match(ownerLayout, /eq\(inventory\.isActive,\s*true\)/);
});

test("5. API routes use resolveAuthorizedShop instead of raw profiles.shopId lookups", () => {
  const root = process.cwd();
  for (const rel of [
    "app/api/inventory/search/route.ts",
    "app/api/orders/export/route.ts",
    "app/api/returns/search-invoices/route.ts",
  ]) {
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    assert.match(src, /resolveAuthorizedShop\(/, `${rel} must call resolveAuthorizedShop`);
    assert.doesNotMatch(src, /from\(profiles\)/, `${rel} must not query profiles.shopId directly`);
  }
});

test("6. Sequence generators use length-first sorting instead of lexicographical DESC", () => {
  const root = process.cwd();
  const custSvc = fs.readFileSync(path.join(root, "services/customer.service.ts"), "utf8");
  assert.doesNotMatch(custSvc, /sql`registration_id DESC`/);
  assert.match(custSvc, /length\(\$\{customers\.registrationId\}\) DESC/);

  const retSvc = fs.readFileSync(path.join(root, "services/return.service.ts"), "utf8");
  assert.doesNotMatch(retSvc, /sql`return_number DESC`/);
  assert.match(retSvc, /length\(\$\{salesReturns\.returnNumber\}\) DESC/);
});

test("7. Sister-store orders enforce SHOP_MANAGER read-only checks on server and UI", () => {
  const root = process.cwd();
  const orderActions = fs.readFileSync(path.join(root, "actions/order.actions.ts"), "utf8");
  const matches = orderActions.match(/Sister-branch orders are read-only/g) || [];
  assert.ok(matches.length >= 3, "updateFullOrderAction, deleteOrderAction, restoreOrderAction must block sister-store SHOP_MANAGER writes");

  const editPage = fs.readFileSync(path.join(root, "app/(dashboard)/shop/orders/[id]/edit/page.tsx"), "utf8");
  assert.match(editPage, /sister_branch_read_only/);

  const rxDocPage = fs.readFileSync(path.join(root, "app/(dashboard)/shop/prescriptions/[id]/page.tsx"), "utf8");
  assert.doesNotMatch(rxDocPage, /data\.invoice\.shopId !== user\.shopId/);
});

test("8. New paginated & export API routes enforce hasModulePermission RBAC guards", () => {
  const root = process.cwd();
  for (const [rel, perm] of [
    ["app/api/customers/list/route.ts", "customers"],
    ["app/api/customers/export/route.ts", "customers"],
    ["app/api/inventory/list/route.ts", "inventory"],
    ["app/api/inventory/export/route.ts", "inventory"],
    ["app/api/prescriptions/list/route.ts", "customers"],
  ]) {
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    assert.match(src, new RegExp(`hasModulePermission\\(user,\\s*"${perm}"\\)`), `${rel} must check hasModulePermission("${perm}")`);
  }
});

test("9. Offline search does not bleed cross-branch inventory and CustomerRecordsClient syncs server props", () => {
  const root = process.cwd();
  const offlineSearch = fs.readFileSync(path.join(root, "lib/offline/search.ts"), "utf8");
  assert.doesNotMatch(offlineSearch, /If no results found scoped to targetShopId, search entire cached_inventory/);

  const custClient = fs.readFileSync(path.join(root, "components/shop/CustomerRecordsClient.tsx"), "utf8");
  assert.match(custClient, /setCustomers\(initialCustomers \|\| \[\]\)/);
});
