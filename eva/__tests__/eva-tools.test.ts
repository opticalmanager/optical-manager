import test from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import {
  resolveOwnerEvaContextFromUser,
  assertShopsBelongToOrg,
  resolveScopedShopIds,
  EvaAuthError,
  TenantAccessError,
  type TrustedContext,
} from "../security/contextGuard";
import {
  EVA_MAX_DETAIL_ROWS,
  capDetailRows,
  maskPersonName,
  maskPhoneNumber,
  strictNoTenantFields,
  type EvaAnyToolDefinition,
  type EvaToolDefinition,
} from "../tools/types";
import {
  EVA_TOOLS,
  executeToolWithAudit,
} from "../tools/index";
import type { CreateEvaAuditLogInput } from "../repositories/evaStorage";
import type { SessionUser } from "../../types";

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

test("1. Non-Owner, Shop Manager, Super Admin, and unauthenticated users are blocked with 403", async () => {
  await assert.rejects(
    () => resolveOwnerEvaContextFromUser(null),
    (err: unknown) => err instanceof EvaAuthError && err.statusCode === 403
  );

  const shopUser: SessionUser = {
    id: OWNER_A,
    email: "shop@test.com",
    fullName: "Shop Manager",
    role: "SHOP_MANAGER",
    organizationId: ORG_A,
    shopId: SHOP_A1,
    avatarUrl: null,
    isActive: true,
  };
  await assert.rejects(
    () => resolveOwnerEvaContextFromUser(shopUser),
    (err: unknown) =>
      err instanceof EvaAuthError &&
      err.statusCode === 403 &&
      err.code === "OWNER_ROLE_REQUIRED"
  );

  const superAdmin: SessionUser = {
    ...shopUser,
    role: "SUPER_ADMIN",
    shopId: null,
  };
  await assert.rejects(
    () => resolveOwnerEvaContextFromUser(superAdmin),
    (err: unknown) => err instanceof EvaAuthError && err.statusCode === 403
  );

  const inactiveOwner: SessionUser = {
    ...shopUser,
    role: "OWNER",
    isActive: false,
  };
  await assert.rejects(
    () => resolveOwnerEvaContextFromUser(inactiveOwner),
    (err: unknown) => err instanceof EvaAuthError && err.statusCode === 403
  );

  const validOwner: SessionUser = {
    ...shopUser,
    role: "OWNER",
    isActive: true,
  };
  const ctx = await resolveOwnerEvaContextFromUser(validOwner, {
    lookupOrgShopIds: async () => [SHOP_A1, SHOP_A2],
  });
  assert.equal(ctx.organizationId, ORG_A);
  assert.equal(ctx.ownerUserId, OWNER_A);
  assert.deepEqual(ctx.allowedShopIds, [SHOP_A1, SHOP_A2]);
});

test("2. Cross-organization shop_id injection is blocked (Anti-IDOR)", async () => {
  const valid = await assertShopsBelongToOrg(ORG_A, [SHOP_A1], {
    preloadedAllowedShopIds: [SHOP_A1, SHOP_A2],
  });
  assert.deepEqual(valid, [SHOP_A1]);

  await assert.rejects(
    () =>
      assertShopsBelongToOrg(ORG_A, [SHOP_A1, FOREIGN_SHOP_B], {
        preloadedAllowedShopIds: [SHOP_A1, SHOP_A2],
      }),
    (err: unknown) => err instanceof TenantAccessError && err.statusCode === 403
  );

  await assert.rejects(
    () => resolveScopedShopIds(TRUSTED_CTX, [FOREIGN_SHOP_B]),
    (err: unknown) => err instanceof TenantAccessError && err.statusCode === 403
  );
});

test("3. LLM tool schemas reject tenant/owner fields and invalid arguments cleanly", () => {
  assert.equal(EVA_TOOLS.length, 9);

  for (const tool of EVA_TOOLS) {
    const injectedOrg = tool.inputSchema.safeParse({
      organizationId: ORG_A,
    });
    assert.equal(
      injectedOrg.success,
      false,
      `${tool.name} must reject organizationId in input`
    );

    const injectedSnake = tool.inputSchema.safeParse({
      owner_user_id: OWNER_A,
    });
    assert.equal(
      injectedSnake.success,
      false,
      `${tool.name} must reject owner_user_id in input`
    );
  }

  const salesTool = EVA_TOOLS.find((t) => t.name === "get_sales_summary")!;
  const badDate = salesTool.inputSchema.safeParse({ dateFrom: "18-12-2026" });
  assert.equal(badDate.success, false, "get_sales_summary must reject non-ISO dates");
});

test("4. Large result sets are capped at 25 rows with accurate truncated metadata", () => {
  const rows30 = Array.from({ length: 30 }, (_, i) => ({ idx: i + 1 }));
  const capped = capDetailRows(rows30);
  assert.equal(EVA_MAX_DETAIL_ROWS, 25);
  assert.equal(capped.rows.length, 25);
  assert.equal(capped.totalCount, 30);
  assert.equal(capped.truncated, true);

  const rows10 = Array.from({ length: 10 }, (_, i) => ({ idx: i + 1 }));
  const uncapped = capDetailRows(rows10);
  assert.equal(uncapped.rows.length, 10);
  assert.equal(uncapped.totalCount, 10);
  assert.equal(uncapped.truncated, false);
});

test("5. Audit logs are written on success, tenant denial, validation error, and runtime failure without leaking internals", async () => {
  const recordedAudits: CreateEvaAuditLogInput[] = [];
  const auditWriter = async (entry: CreateEvaAuditLogInput) => {
    recordedAudits.push(entry);
    return entry;
  };

  const mockSchema = strictNoTenantFields({
    shopIds: z.array(z.string().uuid()).optional(),
    failMode: z.enum(["ok", "tenant_deny", "db_crash"]).optional(),
  });

  const mockTool: EvaToolDefinition<typeof mockSchema> = {
    name: "mock_audit_tool",
    domain: "overview",
    description: "Mock tool for audit and error boundary testing",
    inputSchema: mockSchema,
    async execute(input, ctx) {
      await resolveScopedShopIds(ctx, input.shopIds);
      if (input.failMode === "tenant_deny") {
        throw new TenantAccessError();
      }
      if (input.failMode === "db_crash") {
        throw new Error("FATAL: relation \"secret_internal_table\" password leak");
      }
      const capped = capDetailRows(
        Array.from({ length: 28 }, (_, i) => ({ row: i + 1 }))
      );
      return {
        summaryText: "Ok",
        table: { columns: ["row"], rows: capped.rows },
        totalCount: capped.totalCount,
        truncated: capped.truncated,
      };
    },
  };

  const registry = new Map<string, EvaAnyToolDefinition>([[mockTool.name, mockTool]]);

  // a. Success (25 capped rows logged)
  const okRes = await executeToolWithAudit(
    "mock_audit_tool",
    { failMode: "ok" },
    TRUSTED_CTX,
    { toolRegistryOverride: registry, auditWriter }
  );
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.result.truncated, true);
    assert.equal(okRes.result.totalCount, 28);
    assert.equal(okRes.result.table?.rows.length, 25);
  }
  assert.equal(recordedAudits.at(-1)?.status, "success");
  assert.equal(recordedAudits.at(-1)?.rowCountReturned, 25);

  // b. Cross-org shop ID denial
  const denyRes = await executeToolWithAudit(
    "mock_audit_tool",
    { shopIds: [FOREIGN_SHOP_B] },
    TRUSTED_CTX,
    { toolRegistryOverride: registry, auditWriter }
  );
  assert.equal(denyRes.ok, false);
  if (!denyRes.ok) {
    assert.equal(denyRes.statusCode, 403);
    assert.equal(denyRes.errorCode, "TENANT_ACCESS_DENIED");
  }
  assert.equal(recordedAudits.at(-1)?.status, "denied");
  assert.equal(recordedAudits.at(-1)?.errorCode, "TENANT_ACCESS_DENIED");

  // c. Invalid arguments
  const invalidRes = await executeToolWithAudit(
    "mock_audit_tool",
    { organizationId: ORG_A },
    TRUSTED_CTX,
    { toolRegistryOverride: registry, auditWriter }
  );
  assert.equal(invalidRes.ok, false);
  if (!invalidRes.ok) {
    assert.equal(invalidRes.statusCode, 400);
    assert.equal(invalidRes.errorCode, "INVALID_ARGUMENTS");
  }
  assert.equal(recordedAudits.at(-1)?.status, "error");
  assert.equal(recordedAudits.at(-1)?.errorCode, "INVALID_ARGUMENTS");

  // d. Runtime DB crash must NOT leak internal error string
  const crashRes = await executeToolWithAudit(
    "mock_audit_tool",
    { failMode: "db_crash" },
    TRUSTED_CTX,
    { toolRegistryOverride: registry, auditWriter }
  );
  assert.equal(crashRes.ok, false);
  if (!crashRes.ok) {
    assert.equal(crashRes.statusCode, 500);
    assert.equal(crashRes.errorMessage.includes("secret_internal_table"), false);
  }
  assert.equal(recordedAudits.at(-1)?.status, "error");
  assert.equal(recordedAudits.at(-1)?.errorCode, "TOOL_EXECUTION_FAILED");
});

test("6. PII masking helpers redact phone numbers and surnames", () => {
  assert.equal(maskPhoneNumber("+91 98765 43210"), "********3210");
  assert.equal(maskPersonName("Gaurav Sharma"), "Gaurav S.");
  assert.equal(maskPersonName(null), "Customer");
});
