import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

test("1. organization.service does not run runtime ALTER TABLE DDL", () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), "services/organization.service.ts"),
    "utf8"
  );
  assert.doesNotMatch(src, /db\.execute\(/i);
  assert.doesNotMatch(src, /sql`ALTER TABLE/i);
  assert.match(src, /export async function ensureOrganizationSettingsColumn/);
});

test("2. order.service uses 5-branch shop-scoped UNION search and O(1) CSV Map lookup", () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), "services/order.service.ts"),
    "utf8"
  );
  assert.doesNotMatch(
    src,
    /LEFT JOIN \$\{inventory\} ON \$\{invoiceItems\.inventoryId\} = \$\{inventory\.id\}[\s\S]*?WHERE \$\{invoiceItems\.description\} ILIKE/
  );
  assert.match(src, /UNION/);
  assert.match(src, /inv\.shop_id = \$\{shopId\}/);
  assert.match(src, /export async function getDeletedOrdersCount/);
  assert.match(src, /itemsByInvoiceId = new Map/);
});

test("3. Orders SSR page uses getDeletedOrdersCount and lazy /api/orders/deleted enforces RBAC", () => {
  const ordersPage = fs.readFileSync(
    path.join(process.cwd(), "app/(dashboard)/shop/orders/page.tsx"),
    "utf8"
  );
  assert.match(ordersPage, /getDeletedOrdersCount\(/);
  assert.doesNotMatch(ordersPage, /getDeletedOrders\(/);

  const deletedApi = fs.readFileSync(
    path.join(process.cwd(), "app/api/orders/deleted/route.ts"),
    "utf8"
  );
  assert.match(deletedApi, /canUserDeleteOrders\(user\)/);
  assert.match(deletedApi, /resolveAuthorizedShop\(user/);
});

test("4. Offline sync uses keyset pagination, micro-chunked IndexedDB puts, and lightweight precaching", () => {
  const syncAll = fs.readFileSync(
    path.join(process.cwd(), "app/api/offline/sync-all/route.ts"),
    "utf8"
  );
  assert.match(syncAll, /mode === "customers"/);
  assert.match(syncAll, /mode === "inventory"/);
  assert.match(syncAll, /nextCursor/);

  const offlineDb = fs.readFileSync(
    path.join(process.cwd(), "lib/offline/db.ts"),
    "utf8"
  );
  assert.match(offlineDb, /chunkedBulkPut/);

  const warmer = fs.readFileSync(
    path.join(process.cwd(), "lib/offline/cache-warmer.ts"),
    "utf8"
  );
  assert.match(warmer, /withSingleFlightLock/);
  assert.match(warmer, /mode=meta/);
  assert.match(warmer, /mode: "customers"/);
  assert.match(warmer, /mode: "inventory"/);
  assert.match(warmer, /optical-manager-html-v20/);
  assert.match(warmer, /\/shop\/orders/);
  assert.doesNotMatch(warmer, /\/owner\/analytics/);
  assert.doesNotMatch(warmer, /\/owner\/reports/);
});

test("5. customer.service limits autocomplete suggestion queries", () => {
  const custSvc = fs.readFileSync(
    path.join(process.cwd(), "services/customer.service.ts"),
    "utf8"
  );
  assert.match(custSvc, /getClinicalSuggestions[\s\S]*?\.limit\(200\)[\s\S]*?\.limit\(200\)/);
});

test("6. admin.service avoids N+1 loops and runs parallel single-pass aggregations", () => {
  const adminSvc = fs.readFileSync(
    path.join(process.cwd(), "services/admin.service.ts"),
    "utf8"
  );
  assert.match(adminSvc, /async function fetchOwnerProfilesMap/);
  assert.match(adminSvc, /COUNT\(\*\) FILTER \(WHERE/);
  assert.match(adminSvc, /groupBy\(shops\.organizationId\)/);
  assert.match(adminSvc, /groupBy\(addonUsageLogs\.organizationId\)/);
  assert.doesNotMatch(adminSvc, /orgsList\.map\(async\s*\(/);
  assert.doesNotMatch(adminSvc, /subs\.map\(async\s*\(/);
  assert.doesNotMatch(adminSvc, /allOrgs\.map\(async\s*\(/);
});
