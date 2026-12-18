import test from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import type { EvaMessage } from "../../db/schema";
import type { TrustedContext } from "../security/contextGuard";
import type { EvaLlmProvider, EvaLlmTurnParams } from "../llm/provider";
import {
  EVA_COMPACT_MAX_OUTPUT_TOKENS,
  EVA_COMPACT_TEMPERATURE,
  compactConversationIfNeeded,
} from "../orchestrator/contextCompactor";
import { buildEvaSystemPrompt } from "../orchestrator/systemPrompt";
import { runEvaTurn } from "../orchestrator/runEvaTurn";
import { shouldUseMainModel } from "../orchestrator/domainRouter";
import { strictNoTenantFields, type EvaAnyToolDefinition } from "../tools/types";

const ORG_A = "11111111-1111-4111-8111-111111111111";
const OWNER_A = "22222222-2222-4222-8222-222222222222";
const SHOP_A1 = "33333333-3333-4333-8333-333333333331";

const CTX: TrustedContext = {
  organizationId: ORG_A,
  ownerUserId: OWNER_A,
  timezone: "Asia/Kolkata",
  allowedShopIds: [SHOP_A1],
};

function makeFakeHistory(count: number): EvaMessage[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `msg-${i}`,
    conversationId: "conv-1",
    organizationId: ORG_A,
    role: i % 2 === 0 ? ("user" as const) : ("assistant" as const),
    content: `Turn ${i + 1} content about Sector 104 frames`,
    structuredBlocks: null,
    toolCallsMeta: null,
    tokenUsage: null,
    attachmentIds: null,
    createdAt: new Date(Date.now() + i * 1000),
  }));
}

test("1. Compaction triggers only when >= 6 uncompacted messages exceed window and uses fast 350-token config", async () => {
  let calls = 0;
  const captured: { params: EvaLlmTurnParams | null } = { params: null };
  let persisted = "";

  const mockProvider: EvaLlmProvider = {
    async generateTurn(params) {
      calls += 1;
      captured.params = params;
      return {
        text: "Owner selected Sector 104 (shop_id: 3333) and is reviewing Ray-Ban frames.",
        toolCalls: [],
        model: "gemini-3.5-flash-lite",
      };
    },
  };

  // Below threshold (12 window + 5 older = 17)
  const skipped = await compactConversationIfNeeded({
    organizationId: ORG_A,
    ownerUserId: OWNER_A,
    conversationId: "conv-1",
    rawHistory: makeFakeHistory(17),
    historyWindow: 12,
    provider: mockProvider,
    persistSummary: async (s) => {
      persisted = s;
    },
  });
  assert.equal(skipped, null);
  assert.equal(calls, 0);

  // At threshold (12 window + 6 older = 18)
  const compacted = await compactConversationIfNeeded({
    organizationId: ORG_A,
    ownerUserId: OWNER_A,
    conversationId: "conv-1",
    rawHistory: makeFakeHistory(18),
    historyWindow: 12,
    provider: mockProvider,
    persistSummary: async (s) => {
      persisted = s;
    },
  });
  assert.equal(calls, 1);
  assert.ok(compacted?.includes("Sector 104"));
  assert.equal(persisted, compacted);
  assert.equal(captured.params?.modelTier, "fast");
  assert.equal(captured.params?.maxOutputTokens, EVA_COMPACT_MAX_OUTPUT_TOKENS);
  assert.equal(captured.params?.temperature, EVA_COMPACT_TEMPERATURE);
});

test("2. System prompt injects <conversation_summary> and compaction error falls back gracefully", async () => {
  const prompt = await buildEvaSystemPrompt(CTX, {
    loadDirectory: async () => ({
      organizationName: "Demo Optics",
      shops: [{ shopId: SHOP_A1, name: "Sector 104", city: "Noida", isActive: true }],
    }),
    rollingSummary: "Owner chose Sector 104; rejected Oakley price hike.",
  });
  assert.ok(prompt.includes("<conversation_summary>"));
  assert.ok(prompt.includes("Owner chose Sector 104; rejected Oakley price hike."));
  assert.ok(prompt.includes("</conversation_summary>"));

  const failingProvider: EvaLlmProvider = {
    async generateTurn() {
      throw new Error("Simulated Gemini outage");
    },
  };
  const fallback = await compactConversationIfNeeded({
    organizationId: ORG_A,
    ownerUserId: OWNER_A,
    conversationId: "conv-1",
    rawHistory: makeFakeHistory(20),
    historyWindow: 12,
    existingSummary: "Previous preserved summary",
    provider: failingProvider,
  });
  assert.equal(fallback, "Previous preserved summary");
});

test("3. runEvaTurn accumulates tokenUsage across all tool-loop iterations and honors turnDeadlineMs", async () => {
  const dummySchema = strictNoTenantFields({
    q: z.string().optional(),
  });
  const dummyTool: EvaAnyToolDefinition = {
    name: "list_organization_shops",
    domain: "overview",
    description: "Dummy",
    inputSchema: dummySchema,
    execute: async () => {
      await new Promise((r) => setTimeout(r, 25));
      return { summaryText: "1 shop", totalCount: 1, truncated: false };
    },
  };

  let iter = 0;
  const multiIterProvider: EvaLlmProvider = {
    async generateTurn() {
      iter += 1;
      if (iter === 1) {
        return {
          text: "",
          toolCalls: [{ name: "list_organization_shops", args: {} }],
          model: "gemini-3.5-flash-lite",
          tokenUsage: {
            promptTokens: 100,
            completionTokens: 20,
            totalTokens: 120,
            estimatedCostUsd: 0.000014,
          },
        };
      }
      return {
        text: "You have 1 active shop.",
        toolCalls: [],
        model: "gemini-3.5-flash-lite",
        tokenUsage: {
          promptTokens: 150,
          completionTokens: 30,
          totalTokens: 180,
          estimatedCostUsd: 0.00002,
        },
      };
    },
  };

  const res = await runEvaTurn({
    trustedContext: CTX,
    conversationId: "conv-1",
    userMessage: "list my shops",
    provider: multiIterProvider,
    loadHistory: async () => [],
    loadPendingActions: async () => [],
    loadDirectory: async () => ({
      organizationName: "Demo Optics",
      shops: [{ shopId: SHOP_A1, name: "Sector 104", city: "Noida", isActive: true }],
    }),
    toolRegistryOverride: new Map([["list_organization_shops", dummyTool]]),
    auditWriter: async () => {},
  });

  assert.equal(res.tokenUsage?.promptTokens, 250);
  assert.equal(res.tokenUsage?.completionTokens, 50);
  assert.equal(res.tokenUsage?.totalTokens, 300);
  assert.equal(res.tokenUsage?.modelUsed, "gemini-3.5-flash-lite");
  assert.ok((res.tokenUsage?.estimatedCostUsd ?? 0) > 0);

  // Turn deadline graceful exit test
  const endlessToolProvider: EvaLlmProvider = {
    async generateTurn() {
      return {
        text: "",
        toolCalls: [{ name: "list_organization_shops", args: {} }],
        model: "gemini-3.5-flash-lite",
      };
    },
  };
  const deadlineRes = await runEvaTurn({
    trustedContext: CTX,
    conversationId: "conv-1",
    userMessage: "list my shops",
    provider: endlessToolProvider,
    turnDeadlineMs: 10,
    loadHistory: async () => [],
    loadPendingActions: async () => [],
    loadDirectory: async () => ({
      organizationName: "Demo Optics",
      shops: [{ shopId: SHOP_A1, name: "Sector 104", city: "Noida", isActive: true }],
    }),
    toolRegistryOverride: new Map([["list_organization_shops", dummyTool]]),
    auditWriter: async () => {},
  });
  assert.ok(deadlineRes.content.includes("time budget"));
});

test("4. shouldUseMainModel keeps simple single-domain lookups on fast tier", () => {
  assert.equal(
    shouldUseMainModel({
      domains: ["overview"],
      hasAttachments: false,
      hasWriteIntent: false,
      iteration: 0,
    }),
    false
  );
  assert.equal(
    shouldUseMainModel({
      domains: ["sales", "inventory"],
      hasAttachments: false,
      hasWriteIntent: false,
      iteration: 1,
    }),
    true
  );
  assert.equal(
    shouldUseMainModel({
      domains: ["inventory"],
      hasAttachments: true,
      hasWriteIntent: true,
      iteration: 0,
    }),
    true
  );
});
