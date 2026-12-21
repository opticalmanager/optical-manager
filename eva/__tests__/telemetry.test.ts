import test from "node:test";
import assert from "node:assert/strict";
import { handleEvaTelemetryGet } from "@/eva/api/telemetryHandler";
import {
  EvaAuthError,
  resolveOwnerEvaContextFromUser,
} from "@/eva/security/contextGuard";

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const OWNER_ID = "22222222-2222-4222-8222-222222222222";
const SHOP_ID = "33333333-3333-4333-8333-333333333333";

test("1. GET /api/eva/telemetry rejects Shop-role and unauthenticated callers with 403", async () => {
  const req = new Request("http://localhost:3000/api/eva/telemetry?days=30");

  const resShop = await handleEvaTelemetryGet(req, {
    resolveContext: async () =>
      resolveOwnerEvaContextFromUser({
        id: OWNER_ID,
        email: "shop@demo.in",
        fullName: "Shop Manager",
        role: "SHOP_MANAGER",
        organizationId: ORG_ID,
        shopId: SHOP_ID,
        avatarUrl: null,
        isActive: true,
      }),
  });
  assert.equal(resShop.status, 403);

  const resUnauth = await handleEvaTelemetryGet(req, {
    resolveContext: async () => {
      throw new EvaAuthError("Forbidden", 403, "UNAUTHENTICATED");
    },
  });
  assert.equal(resUnauth.status, 403);
});

test("2. GET /api/eva/telemetry returns Owner-scoped usageSummary and auditFeed shape", async () => {
  const req = new Request(
    "http://localhost:3000/api/eva/telemetry?days=30&filter=all&limit=10"
  );
  const res = await handleEvaTelemetryGet(req, {
    resolveContext: async () => ({
      organizationId: ORG_ID,
      ownerUserId: OWNER_ID,
      timezone: "Asia/Kolkata",
      allowedShopIds: [SHOP_ID],
    }),
  });
  assert.equal(res.status, 200);
  const json = (await res.json()) as {
    days: number;
    usageSummary: Record<string, number>;
    auditFeed: unknown[];
    pagination: { limit: number; offset: number; returned: number };
  };
  assert.equal(json.days, 30);
  assert.equal(typeof json.usageSummary.totalConversations, "number");
  assert.equal(typeof json.usageSummary.totalTokens, "number");
  assert.equal(typeof json.usageSummary.estimatedCostUsd, "number");
  assert.equal(typeof json.usageSummary.avgToolLatencyMs, "number");
  assert.equal(typeof json.usageSummary.blockedActionsCount, "number");
  assert.ok(Array.isArray(json.auditFeed));
  assert.equal(json.pagination.limit, 10);
});
