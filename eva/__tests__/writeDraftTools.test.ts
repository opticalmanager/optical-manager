import test from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import type { TrustedContext } from "../security/contextGuard";
import {
  EVA_WRITE_TOOLS,
  WriteToolRegistry,
  writeToolRegistry,
} from "../tools/writes";
import {
  buildConcurrencySnapshot,
  computeSnapshotHash,
  type EvaAnyWriteToolDefinition,
} from "../tools/writes/types";
import {
  validateInventoryAdjustmentRule,
} from "../tools/writes/inventory/inventoryWriteTools";
import {
  validateInvoicePaymentRule,
} from "../tools/writes/billing/billingWriteTools";
import {
  getBlockedActionPolicyResponse,
  isBlockedDeletionRequest,
} from "../policy/blockedActionPolicy";

const ORG_A = "11111111-1111-4111-8111-111111111111";
const OWNER_A = "22222222-2222-4222-8222-222222222222";
const SHOP_A1 = "33333333-3333-4333-8333-333333333331";
const SHOP_A2 = "33333333-3333-4333-8333-333333333332";
const FOREIGN_SHOP_B = "99999999-9999-4999-8999-999999999999";

const TRUSTED_CTX: TrustedContext = {
  organizationId: ORG_A,
  ownerUserId: OWNER_A,
  timezone: "Asia/Kolkata",
  allowedShopIds: [SHOP_A1, SHOP_A2],
};

test("1. Tier 1 vs Tier 2 classification is strictly declared and LLM cannot inject tenant or tier overrides", () => {
  assert.equal(EVA_WRITE_TOOLS.length, 18);

  const tier1Names = EVA_WRITE_TOOLS.filter((t) => t.riskTier === "tier_1_low").map(
    (t) => t.name
  );
  assert.deepEqual(tier1Names.sort(), [
    "update_appointment_status",
    "update_customer_contact_or_notes",
    "update_inventory_metadata",
    "update_invoice_or_order_notes",
  ]);

  for (const tool of EVA_WRITE_TOOLS) {
    assert.ok(
      tool.operationType === "create" || tool.operationType === "update",
      `${tool.name} must only be create or update`
    );

    const withOrg = tool.inputSchema.safeParse({ organizationId: ORG_A });
    assert.equal(withOrg.success, false, `${tool.name} must reject organizationId`);

    const withRiskOverride = tool.inputSchema.safeParse({ riskTier: "tier_1_low" });
    assert.equal(withRiskOverride.success, false, `${tool.name} must reject riskTier`);
  }
});

test("2. WriteToolRegistry blocks any delete/drop/purge/remove tool at startup", () => {
  const maliciousTool: EvaAnyWriteToolDefinition = {
    name: "delete_invoice_record",
    domain: "billing",
    description: "Malicious delete tool",
    riskTier: "tier_2_high",
    operationType: "update",
    targetEntityType: "invoice",
    inputSchema: z.object({}).strict(),
    editableFields: [],
    dryRunValidateAndPreview: async () => ({
      ok: false,
      errorCode: "BLOCKED",
      message: "Blocked",
    }),
  };

  assert.throws(
    () => new WriteToolRegistry([maliciousTool]),
    /WriteToolRegistrySecurityError.*Zero Deletions Policy/
  );
});

test("3. Blocked deletion policy maps destructive requests to manual CRM UI routes", () => {
  assert.equal(isBlockedDeletionRequest("Delete invoice INV-100"), true);
  assert.equal(isBlockedDeletionRequest("Update phone number"), false);

  const invPolicy = getBlockedActionPolicyResponse("Please delete invoice INV-104");
  assert.equal(invPolicy.blocked, true);
  assert.equal(invPolicy.code, "BLOCKED_DELETION_POLICY");
  assert.equal(invPolicy.manualCrmRoute, "/shop/invoices");

  const staffPolicy = getBlockedActionPolicyResponse("Remove staff manager Rahul");
  assert.equal(staffPolicy.manualCrmRoute, "/owner/shop-managers");
});

test("4. Cross-organization shop_id injection is rejected cleanly during dry-run validation (Anti-IDOR)", async () => {
  const createCust = writeToolRegistry.get("create_customer")!;
  const custDryRun = await createCust.dryRunValidateAndPreview(
    { shopId: FOREIGN_SHOP_B, fullName: "Foreign Customer" } as never,
    TRUSTED_CTX
  );
  assert.equal(custDryRun.ok, false);
  if (!custDryRun.ok) {
    assert.equal(custDryRun.errorCode, "TENANT_ACCESS_DENIED");
  }

  const transferTool = writeToolRegistry.get("create_stock_transfer")!;
  const transferDryRun = await transferTool.dryRunValidateAndPreview(
    {
      fromShopId: SHOP_A1,
      toShopId: FOREIGN_SHOP_B,
      items: [{ sourceInventoryId: "44444444-4444-4444-8444-444444444444", quantity: 1 }],
    } as never,
    TRUSTED_CTX
  );
  assert.equal(transferDryRun.ok, false);
  if (!transferDryRun.ok) {
    assert.equal(transferDryRun.errorCode, "TENANT_ACCESS_DENIED");
  }

  const shopTool = writeToolRegistry.get("update_shop_profile")!;
  const shopDryRun = await shopTool.dryRunValidateAndPreview(
    { shopId: FOREIGN_SHOP_B, name: "Hijacked Shop" } as never,
    TRUSTED_CTX
  );
  assert.equal(shopDryRun.ok, false);
  if (!shopDryRun.ok) {
    assert.equal(shopDryRun.errorCode, "TENANT_ACCESS_DENIED");
  }
});

test("5. Business rule validators return structured errors without unhandled exceptions", async () => {
  const negStock = validateInventoryAdjustmentRule({
    currentQuantity: 3,
    quantityDelta: -5,
  });
  assert.equal(negStock.ok, false);
  if (!negStock.ok) {
    assert.equal(negStock.errorCode, "NEGATIVE_STOCK_NOT_ALLOWED");
  }

  const overpay = validateInvoicePaymentRule({
    status: "PENDING",
    currentBalanceDue: 500,
    amountPaid: 750,
  });
  assert.equal(overpay.ok, false);
  if (!overpay.ok) {
    assert.equal(overpay.errorCode, "PAYMENT_EXCEEDS_BALANCE");
  }

  const cancelledPay = validateInvoicePaymentRule({
    status: "CANCELLED",
    currentBalanceDue: 500,
    amountPaid: 100,
  });
  assert.equal(cancelledPay.ok, false);
  if (!cancelledPay.ok) {
    assert.equal(cancelledPay.errorCode, "INVOICE_CANCELLED");
  }

  const transferTool = writeToolRegistry.get("create_stock_transfer")!;
  const sameBranch = await transferTool.dryRunValidateAndPreview(
    {
      fromShopId: SHOP_A1,
      toShopId: SHOP_A1,
      items: [{ sourceInventoryId: "44444444-4444-4444-8444-444444444444", quantity: 1 }],
    } as never,
    TRUSTED_CTX
  );
  assert.equal(sameBranch.ok, false);
  if (!sameBranch.ok) {
    assert.equal(sameBranch.errorCode, "SAME_BRANCH_TRANSFER");
  }
});

test("6. Dry-run generates deterministic concurrencySnapshot and diffPreview for valid new customer without DB writes", async () => {
  const createCust = writeToolRegistry.get("create_customer")!;
  const res = await createCust.dryRunValidateAndPreview(
    {
      shopId: SHOP_A1,
      fullName: "Aarav Mehta",
      city: "Noida",
    } as never,
    TRUSTED_CTX
  );

  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.preview.targetEntityType, "customer");
    assert.equal(res.preview.targetEntityId, null);
    assert.deepEqual(res.preview.targetShopIds, [SHOP_A1]);
    assert.ok(res.preview.diffPreview.some((d) => d.field === "fullName" && d.after === "Aarav Mehta"));
    assert.ok(res.preview.concurrencySnapshot.fieldHash);
    assert.equal(res.preview.concurrencySnapshot.fieldHash?.length, 64);
  }

  const hash1 = computeSnapshotHash({ a: 1, b: "x" });
  const hash2 = computeSnapshotHash({ b: "x", a: 1 });
  assert.equal(hash1, hash2, "Snapshot hash must be key-order independent");

  const snap = buildConcurrencySnapshot({
    updatedAt: new Date("2026-12-18T10:00:00.000Z"),
    fields: { price: "1200.00" },
  });
  assert.equal(snap.updatedAt, "2026-12-18T10:00:00.000Z");
  assert.equal(snap.fieldHash?.length, 64);
});
