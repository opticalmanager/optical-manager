import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  isExemptCustomLensCategory,
  resolveAutoAddCustomItemsToInventory,
} from "../lib/order-inventory-policy";

test("1. resolveAutoAddCustomItemsToInventory requires BOTH allow_custom_product_order and auto_add_custom_items_to_inventory", () => {
  // Default state for all orgs: allow=true, autoAdd=false -> false
  assert.equal(resolveAutoAddCustomItemsToInventory(true, false), false);
  // Org with custom orders OFF (e.g. Precision Optics): always false even if flag were true
  assert.equal(resolveAutoAddCustomItemsToInventory(false, false), false);
  assert.equal(resolveAutoAddCustomItemsToInventory(false, true), false);
  // Explicitly enabled (e.g. Punjab Opticals): both ON -> true
  assert.equal(resolveAutoAddCustomItemsToInventory(true, true), true);
});

test("2. Lenses remain exempt from column-1 code requirement regardless of auto-add setting", () => {
  assert.equal(isExemptCustomLensCategory("Lenses"), true);
  assert.equal(isExemptCustomLensCategory("LENS"), true);
  assert.equal(isExemptCustomLensCategory("Contact Lenses"), false);
  assert.equal(isExemptCustomLensCategory("Frames"), false);
});

test("3. customization service, UI, online billing, and offline sync enforce auto_add_custom_items_to_inventory", () => {
  const customSvc = fs.readFileSync(
    path.join(process.cwd(), "services/customization.service.ts"),
    "utf8"
  );
  assert.match(customSvc, /id:\s*"auto_add_custom_items_to_inventory"/);
  assert.match(customSvc, /export async function getAutoAddCustomItemsToInventory/);
  assert.match(customSvc, /resolveAutoAddCustomItemsToInventory/);

  const customUi = fs.readFileSync(
    path.join(process.cwd(), "components/owner/CustomizationSettingsClient.tsx"),
    "utf8"
  );
  assert.match(customUi, /auto_add_custom_items_to_inventory/);
  assert.match(customUi, /allowCustomProductOrderEnabled/);

  const patientActions = fs.readFileSync(
    path.join(process.cwd(), "actions/patient.actions.ts"),
    "utf8"
  );
  assert.match(patientActions, /if \(autoAddCustomToInventory\)/);

  const offlineSync = fs.readFileSync(
    path.join(process.cwd(), "app/api/sync/offline-invoices/route.ts"),
    "utf8"
  );
  assert.match(offlineSync, /if \(autoAddCustomToInventory\)/);
});
