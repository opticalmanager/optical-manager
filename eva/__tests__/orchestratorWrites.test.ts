import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "../../lib/drizzle";
import { evaAuditLogs, evaPendingActions, profiles, shops } from "../../db/schema";
import type { TrustedContext } from "../security/contextGuard";
import type { EvaLlmProvider, EvaLlmTurnParams } from "../llm/provider";
import { routeToolsForTurn } from "../orchestrator/domainRouter";
import { runEvaTurn } from "../orchestrator/runEvaTurn";
import { handleEvaChatPost } from "../api/chatHandler";
import {
  createEvaConversation,
  deleteEvaConversation,
} from "../repositories/evaStorage";
import { WriteToolRegistry, EVA_WRITE_TOOLS } from "../tools/writes";
import { strictNoTenantFields } from "../tools/types";
import type { EvaAnyWriteToolDefinition } from "../tools/writes/types";

let ctx: TrustedContext;
let convId: string;

const mockLoadDirectory = async () => ({
  organizationName: "Precision Optics",
  shops: [
    { shopId: ctx.allowedShopIds[0], name: "Sector 104", city: "Noida", isActive: true },
  ],
});

function parseSseFrames(raw: string): Array<{ event: string; data: Record<string, unknown> }> {
  return raw
    .split("\n\n")
    .filter((f) => f.trim().length > 0)
    .map((frame) => {
      let event = "message";
      let dataStr = "{}";
      for (const line of frame.split("\n")) {
        if (line.startsWith("event: ")) event = line.slice(7).trim();
        if (line.startsWith("data: ")) dataStr = line.slice(6).trim();
      }
      return { event, data: JSON.parse(dataStr) as Record<string, unknown> };
    });
}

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

  assert.ok(ownerWithShop?.organizationId);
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
    title: "Orchestrator Writes Test Thread",
  });
  convId = conv.id;
});

after(async () => {
  if (convId && ctx) {
    await deleteEvaConversation({
      organizationId: ctx.organizationId,
      ownerUserId: ctx.ownerUserId,
      conversationId: convId,
    });
  }
});

test("1. Domain router selects lean domain-specific subsets instead of dumping all tools", () => {
  const invRouted = routeToolsForTurn({
    userMessage: "Adjust frame MRP price and transfer stock to Gaur City",
  });
  const totalAvailable = EVA_WRITE_TOOLS.length + 7;
  assert.ok(invRouted.domains.includes("inventory"));
  assert.ok(
    invRouted.tools.length < totalAvailable,
    `Expected routed tools (${invRouted.tools.length}) < total (${totalAvailable})`
  );
  assert.ok(invRouted.tools.some((t) => t.name === "list_organization_shops"));
  assert.ok(invRouted.tools.some((t) => t.name === "resolve_crm_entity"));
  assert.ok(invRouted.tools.some((t) => t.name === "adjust_inventory_stock_or_price"));
  assert.equal(
    invRouted.tools.some((t) => t.name === "record_invoice_payment"),
    false
  );

  // Follow-up reply ("first one") must preserve active customer domain from recentHistoryText
  const followUpCustomer = routeToolsForTurn({
    userMessage: "first one",
    recentHistoryText:
      "Update phone number for customer Gaurav Tiwari. Found 2 matching customers.",
  });
  assert.ok(followUpCustomer.domains.includes("customers"));
  assert.ok(
    followUpCustomer.tools.some((t) => t.name === "update_customer_contact_or_notes")
  );
});

test("2. Missing required fields cause Eva to ask structured follow-up without creating any draft", async () => {
  let draftCount = 0;
  const slotFillProvider: EvaLlmProvider = {
    async generateTurn() {
      return {
        text: "Before I draft this customer record, please confirm:\n1. Which branch should they be registered under?\n2. What is their mobile phone number?",
        toolCalls: [],
        model: "mock-fast",
      };
    },
  };

  const out = await runEvaTurn({
    trustedContext: ctx,
    conversationId: convId,
    userMessage: "Add a new customer named Rohan Verma",
    provider: slotFillProvider,
    loadDirectory: mockLoadDirectory,
    loadHistory: async () => [],
    loadPendingActions: async () => [],
    pendingActionCreator: async () => {
      draftCount += 1;
      throw new Error("Should not create draft");
    },
  });

  assert.equal(draftCount, 0);
  assert.ok(out.content.includes("1."));
  assert.ok(out.structuredBlocks.length === 0);
});

test("3. Tier 1 tool call auto-executes, emits action_receipt SSE event, and logs audit snapshot", async () => {
  const tier1Mock: EvaAnyWriteToolDefinition = {
    name: "update_customer_contact_or_notes",
    domain: "customers",
    description: "Mock Tier 1",
    riskTier: "tier_1_low",
    operationType: "update",
    targetEntityType: "customer",
    inputSchema: strictNoTenantFields({
      customerId: z.string().uuid(),
      notes: z.string(),
    }),
    editableFields: ["notes"],
    dryRunValidateAndPreview: async () => ({
      ok: true,
      preview: {
        targetEntityType: "customer",
        targetEntityId: "66666666-6666-4666-8666-666666666666",
        targetShopIds: [ctx.allowedShopIds[0]],
        diffPreview: [{ field: "notes", label: "Notes", before: "Old", after: "VIP" }],
        concurrencySnapshot: { updatedAt: "2026-12-18T10:00:00.000Z" },
      },
    }),
  };

  let turn = 0;
  const provider: EvaLlmProvider = {
    async generateTurn() {
      turn += 1;
      if (turn === 1) {
        return {
          text: "",
          toolCalls: [
            {
              name: "update_customer_contact_or_notes",
              args: { customerId: "66666666-6666-4666-8666-666666666666", notes: "VIP" },
            },
          ],
          model: "mock-fast",
        };
      }
      return {
        text: "Updated the customer's notes to VIP.",
        toolCalls: [],
        model: "mock-main",
      };
    },
  };

  const req = new Request("http://localhost/api/eva/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: convId, message: "Update customer note to VIP" }),
  });

  const res = await handleEvaChatPost(req, {
    resolveContext: async () => ctx,
    provider,
    loadDirectory: mockLoadDirectory,
    bypassPersistence: true,
    writeToolRegistryOverride: new WriteToolRegistry([tier1Mock]),
    commitDeps: {
      registry: new WriteToolRegistry([tier1Mock]),
      executeMutation: async () => ({
        targetEntityId: "66666666-6666-4666-8666-666666666666",
        beforeSnapshot: { notes: "Old" },
        afterSnapshot: { notes: "VIP" },
        summaryMessage: "Updated notes for Test Customer.",
      }),
    },
  });

  const frames = parseSseFrames(await res.text());
  const receiptFrame = frames.find((f) => f.event === "action_receipt");
  assert.ok(receiptFrame, "Expected action_receipt SSE frame");
  assert.equal(receiptFrame.data.reversible, true);
  assert.equal(receiptFrame.data.toolName, "update_customer_contact_or_notes");

  const actionId = String(receiptFrame.data.actionId);
  const [audit] = await db
    .select()
    .from(evaAuditLogs)
    .where(eq(evaAuditLogs.pendingActionId, actionId))
    .limit(1);
  assert.ok(audit);
  assert.equal(audit.actionType, "write_auto");
});

test("4. Tier 2 tool call creates eva_pending_actions row, emits pending_action SSE event, and does not mutate CRM DB", async () => {
  let crmMutationsExecuted = 0;
  let turn = 0;
  const provider: EvaLlmProvider = {
    async generateTurn(params: EvaLlmTurnParams) {
      turn += 1;
      if (turn === 1) {
        return {
          text: "",
          toolCalls: [
            {
              name: "create_customer",
              args: { shopId: ctx.allowedShopIds[0], fullName: "Sneha Kapoor", city: "Noida" },
            },
          ],
          model: "mock-fast",
        };
      }
      assert.equal(params.tools.length, 0, "Should freeze further tool calls after Tier 2 draft");
      return {
        text: "I have prepared a confirmation card to create Sneha Kapoor. Please review and click Approve.",
        toolCalls: [],
        model: "mock-main",
      };
    },
  };

  const req = new Request("http://localhost/api/eva/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId: convId, message: "Create customer Sneha Kapoor" }),
  });

  const res = await handleEvaChatPost(req, {
    resolveContext: async () => ctx,
    provider,
    loadDirectory: mockLoadDirectory,
    bypassPersistence: true,
    commitDeps: {
      executeMutation: async () => {
        crmMutationsExecuted += 1;
        throw new Error("Tier 2 must never execute inside chat turn");
      },
    },
  });

  const frames = parseSseFrames(await res.text());
  const pendingFrame = frames.find((f) => f.event === "pending_action");
  assert.ok(pendingFrame, "Expected pending_action SSE frame");
  assert.equal(pendingFrame.data.toolName, "create_customer");
  assert.equal(crmMutationsExecuted, 0);

  const actionId = String(pendingFrame.data.actionId);
  const [pendingRow] = await db
    .select()
    .from(evaPendingActions)
    .where(eq(evaPendingActions.id, actionId))
    .limit(1);
  assert.ok(pendingRow);
  assert.equal(pendingRow.status, "pending_approval");
  assert.equal(pendingRow.riskTier, "tier_2_high");
});

test("5. Deletion request is refused safely with zero write calls", async () => {
  let llmInvoked = false;
  const provider: EvaLlmProvider = {
    async generateTurn() {
      llmInvoked = true;
      return { text: "", toolCalls: [], model: "mock" };
    },
  };

  const out = await runEvaTurn({
    trustedContext: ctx,
    conversationId: convId,
    userMessage: "Delete invoice INV-2026-0099 permanently",
    provider,
    loadDirectory: mockLoadDirectory,
    loadHistory: async () => [],
    loadPendingActions: async () => [],
  });

  assert.equal(llmInvoked, false);
  assert.ok(out.content.includes("Zero Deletions Policy"));
  assert.ok(out.content.includes("/shop/invoices"));
});
