import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "../../lib/drizzle";
import {
  evaAuditLogs,
  evaPendingActions,
  profiles,
  shops,
} from "../../db/schema";
import {
  EvaAuthError,
  type TrustedContext,
} from "../security/contextGuard";
import {
  executeApprovedAction,
  executeTier1AutoAction,
  mergeWhitelistedOverrides,
  revertTier1Action,
} from "../executor/commitEngine";
import {
  OptimisticConflictError,
  verifyOptimisticConcurrency,
} from "../executor/domainExecutors";
import {
  handleEvaActionConfirmPost,
  handleEvaActionRejectPost,
  handleEvaActionRevertPost,
  handleEvaActionsListGet,
} from "../api/actionsHandler";
import {
  createEvaConversation,
  createPendingAction,
  deleteEvaConversation,
} from "../repositories/evaStorage";
import { computeSnapshotHash } from "../tools/writes/types";

let ctx: TrustedContext;
let testConversationId: string;

const DEMO_VISION_CARE_ORG_ID = "737709a3-6a37-48a0-84de-3dc1c043dc7a";

before(async () => {
  const [ownerWithShop] = await db
    .select({
      id: profiles.id,
      organizationId: profiles.organizationId,
      shopId: shops.id,
    })
    .from(profiles)
    .innerJoin(shops, eq(shops.organizationId, profiles.organizationId))
    .where(
      and(
        eq(profiles.role, "OWNER"),
        eq(profiles.organizationId, DEMO_VISION_CARE_ORG_ID)
      )
    )
    .limit(1);

  assert.ok(
    ownerWithShop && ownerWithShop.organizationId,
    "An OWNER profile with at least one shop is required in DB for integration tests."
  );

  const orgShops = await db
    .select({ id: shops.id })
    .from(shops)
    .where(eq(shops.organizationId, ownerWithShop.organizationId));

  ctx = {
    organizationId: ownerWithShop.organizationId,
    ownerUserId: ownerWithShop.id,
    timezone: "Asia/Kolkata",
    allowedShopIds: orgShops.map((s) => s.id),
  };

  const conv = await createEvaConversation({
    organizationId: ctx.organizationId,
    ownerUserId: ctx.ownerUserId,
    title: "CommitEngine Integration Test Thread",
  });
  testConversationId = conv.id;
});

after(async () => {
  if (testConversationId && ctx) {
    await deleteEvaConversation({
      organizationId: ctx.organizationId,
      ownerUserId: ctx.ownerUserId,
      conversationId: testConversationId,
    });
  }
});

test("1. Non-whitelisted inline override (e.g. organizationId or shopId) is rejected with 422", () => {
  const badOrg = mergeWhitelistedOverrides(
    { shopId: ctx.allowedShopIds[0], fullName: "Test" },
    { organizationId: "99999999-9999-4999-8999-999999999999" },
    ["fullName", "phone"]
  );
  assert.equal(badOrg.ok, false);
  if (!badOrg.ok) {
    assert.equal(badOrg.code, "NON_WHITELISTED_OVERRIDE");
  }

  const badShop = mergeWhitelistedOverrides(
    { shopId: ctx.allowedShopIds[0], fullName: "Test" },
    { shopId: "99999999-9999-4999-8999-999999999999" },
    ["fullName", "phone"]
  );
  assert.equal(badShop.ok, false);

  const okMerge = mergeWhitelistedOverrides(
    { shopId: ctx.allowedShopIds[0], fullName: "Old Name" },
    { fullName: "New Name" },
    ["fullName", "phone"]
  );
  assert.equal(okMerge.ok, true);
  if (okMerge.ok) {
    assert.equal(okMerge.edited, true);
    assert.equal(okMerge.merged.fullName, "New Name");
  }
});

test("2. Tier 2 lifecycle: draft -> confirm (with whitelisted override) -> committed + audit log + idempotent replay", async () => {
  const action = await createPendingAction({
    organizationId: ctx.organizationId,
    ownerUserId: ctx.ownerUserId,
    conversationId: testConversationId,
    idempotencyKey: `test-t2-${crypto.randomUUID()}`,
    toolName: "create_customer",
    domain: "customers",
    riskTier: "tier_2_high",
    targetEntityType: "customer",
    targetShopIds: [ctx.allowedShopIds[0]],
    proposedPayload: {
      shopId: ctx.allowedShopIds[0],
      fullName: "Original Draft Name",
      city: "Noida",
    },
    diffPreview: [
      { field: "fullName", label: "Full Name", before: null, after: "Original Draft Name" },
    ],
  });

  let executionCount = 0;
  const mockDeps = {
    executeMutation: async ({ payload }: { payload: Record<string, unknown> }) => {
      executionCount += 1;
      return {
        targetEntityId: "77777777-7777-4777-8777-777777777777",
        beforeSnapshot: null,
        afterSnapshot: { fullName: payload.fullName, city: payload.city },
        summaryMessage: `Created ${String(payload.fullName)}`,
      };
    },
  };

  // First confirm with whitelisted override
  const firstRes = await executeApprovedAction(
    action.id,
    ctx,
    { fullName: "Edited Owner Name" },
    mockDeps
  );
  assert.equal(firstRes.ok, true);
  assert.equal(firstRes.statusCode, 200);
  assert.equal(firstRes.code, "COMMITTED");
  assert.equal(executionCount, 1);
  assert.equal(firstRes.receipt?.ownerEditedBeforeConfirm, true);

  // Verify DB state and audit log
  const [audit] = await db
    .select()
    .from(evaAuditLogs)
    .where(eq(evaAuditLogs.pendingActionId, action.id))
    .limit(1);
  assert.ok(audit);
  assert.equal(audit.actionType, "write_confirmed");
  assert.equal(audit.ownerEditedBeforeConfirm, true);
  assert.deepEqual(audit.afterSnapshot, { fullName: "Edited Owner Name", city: "Noida" });

  // Double-click / second confirm call must replay idempotently WITHOUT re-executing
  const secondRes = await executeApprovedAction(action.id, ctx, undefined, mockDeps);
  assert.equal(secondRes.ok, true);
  assert.equal(secondRes.statusCode, 200);
  assert.equal(secondRes.idempotentReplay, true);
  assert.equal(executionCount, 1);
});

test("3. Optimistic concurrency conflict returns 409 Conflict and leaves pending action uncommitted", async () => {
  const beforeFields = { notes: "Initial note" };
  const snapHash = computeSnapshotHash(beforeFields);

  assert.throws(
    () =>
      verifyOptimisticConcurrency({
        snapshot: {
          updatedAt: "2026-12-18T10:00:00.000Z",
          fieldHash: snapHash,
        },
        currentUpdatedAt: new Date("2026-12-18T10:05:00.000Z"),
        currentFields: { notes: "Edited by shop staff" },
      }),
    OptimisticConflictError
  );

  const action = await createPendingAction({
    organizationId: ctx.organizationId,
    ownerUserId: ctx.ownerUserId,
    conversationId: testConversationId,
    idempotencyKey: `test-conflict-${crypto.randomUUID()}`,
    toolName: "create_customer",
    domain: "customers",
    riskTier: "tier_2_high",
    targetEntityType: "customer",
    targetShopIds: [ctx.allowedShopIds[0]],
    proposedPayload: {
      shopId: ctx.allowedShopIds[0],
      fullName: "Conflict Test",
    },
  });

  const res = await executeApprovedAction(action.id, ctx, undefined, {
    executeMutation: async () => {
      throw new OptimisticConflictError("Modified by shop staff", {
        fullName: "Staff Edited",
      });
    },
  });

  assert.equal(res.ok, false);
  assert.equal(res.statusCode, 409);
  assert.equal(res.code, "OPTIMISTIC_CONCURRENCY_CONFLICT");

  const [stillPending] = await db
    .select({ status: evaPendingActions.status })
    .from(evaPendingActions)
    .where(eq(evaPendingActions.id, action.id))
    .limit(1);
  assert.equal(stillPending.status, "pending_approval");
});

test("4. Expired action returns 410 Gone and transitions status to expired", async () => {
  const expiredAction = await createPendingAction({
    organizationId: ctx.organizationId,
    ownerUserId: ctx.ownerUserId,
    conversationId: testConversationId,
    idempotencyKey: `test-expired-${crypto.randomUUID()}`,
    toolName: "create_customer",
    domain: "customers",
    riskTier: "tier_2_high",
    targetEntityType: "customer",
    targetShopIds: [ctx.allowedShopIds[0]],
    proposedPayload: {
      shopId: ctx.allowedShopIds[0],
      fullName: "Expired Draft",
    },
    expiresAt: new Date(Date.now() - 60_000),
  });

  const res = await executeApprovedAction(expiredAction.id, ctx);
  assert.equal(res.ok, false);
  assert.equal(res.statusCode, 410);
  assert.equal(res.code, "ACTION_EXPIRED");

  const [row] = await db
    .select({ status: evaPendingActions.status })
    .from(evaPendingActions)
    .where(eq(evaPendingActions.id, expiredAction.id))
    .limit(1);
  assert.equal(row.status, "expired");
});

test("5. Tier 1 auto-execute + 1-click revert lifecycle writes audit logs cleanly", async () => {
  const fakeTool = {
    name: "update_customer_contact_or_notes",
    domain: "customers" as const,
    description: "Tier 1",
    riskTier: "tier_1_low" as const,
    operationType: "update" as const,
    targetEntityType: "customer",
    inputSchema: (await import("zod")).z
      .object({ customerId: (await import("zod")).z.string().uuid(), notes: (await import("zod")).z.string() })
      .strict(),
    editableFields: ["notes"],
    dryRunValidateAndPreview: async () => ({
      ok: true as const,
      preview: {
        targetEntityType: "customer",
        targetEntityId: "66666666-6666-4666-8666-666666666666",
        targetShopIds: [ctx.allowedShopIds[0]],
        diffPreview: [{ field: "notes", label: "Notes", before: "Old", after: "New" }],
        concurrencySnapshot: { updatedAt: "2026-12-18T10:00:00.000Z" },
      },
    }),
  };

  const { WriteToolRegistry } = await import("../tools/writes");
  const mockRegistry = new WriteToolRegistry([fakeTool]);

  const autoRes = await executeTier1AutoAction(
    {
      conversationId: testConversationId,
      toolName: "update_customer_contact_or_notes",
      rawArgs: {
        customerId: "66666666-6666-4666-8666-666666666666",
        notes: "VIP frame buyer",
      },
      trustedContext: ctx,
    },
    {
      registry: mockRegistry,
      executeMutation: async () => ({
        targetEntityId: "66666666-6666-4666-8666-666666666666",
        beforeSnapshot: { notes: "Old", updatedAt: "2026-12-18T10:00:00.000Z" },
        afterSnapshot: { notes: "VIP frame buyer", updatedAt: "2026-12-18T10:01:00.000Z" },
        summaryMessage: "Updated notes for customer.",
      }),
    }
  );

  assert.equal(autoRes.ok, true);
  assert.equal(autoRes.receipt?.reversible, true);
  const actionId = autoRes.actionId!;

  const revertRes = await revertTier1Action(actionId, ctx, {
    revertMutation: async () => "Reverted notes back to Old.",
  });
  assert.equal(revertRes.ok, true);
  assert.equal(revertRes.code, "REVERTED");

  const [row] = await db
    .select({ status: evaPendingActions.status })
    .from(evaPendingActions)
    .where(eq(evaPendingActions.id, actionId))
    .limit(1);
  assert.equal(row.status, "reverted");
});

test("6. All /api/eva/actions/* handlers return 403 Forbidden for Shop-role callers", async () => {
  const rejectShop = async () => {
    throw new EvaAuthError("Forbidden: Owner access required.", 403, "OWNER_ROLE_REQUIRED");
  };

  const listRes = await handleEvaActionsListGet(
    new Request(`http://localhost/api/eva/actions?conversationId=${testConversationId}`),
    { resolveContext: rejectShop }
  );
  assert.equal(listRes.status, 403);

  const confirmRes = await handleEvaActionConfirmPost(
    new Request("http://localhost/api/eva/actions/x/confirm", { method: "POST" }),
    "55555555-5555-4555-8555-555555555555",
    { resolveContext: rejectShop }
  );
  assert.equal(confirmRes.status, 403);

  const rejectRes = await handleEvaActionRejectPost(
    new Request("http://localhost/api/eva/actions/x/reject", { method: "POST" }),
    "55555555-5555-4555-8555-555555555555",
    { resolveContext: rejectShop }
  );
  assert.equal(rejectRes.status, 403);

  const revertRes = await handleEvaActionRevertPost(
    new Request("http://localhost/api/eva/actions/x/revert", { method: "POST" }),
    "55555555-5555-4555-8555-555555555555",
    { resolveContext: rejectShop }
  );
  assert.equal(revertRes.status, 403);
});
