import test from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import {
  EvaAuthError,
  type TrustedContext,
} from "../security/contextGuard";
import type { EvaLlmProvider, EvaLlmTurnParams } from "../llm/provider";
import { buildEvaSystemPrompt } from "../orchestrator/systemPrompt";
import {
  EVA_MAX_TOOL_ITERATIONS,
  runEvaTurn,
} from "../orchestrator/runEvaTurn";
import { handleEvaChatPost } from "../api/chatHandler";
import { checkEvaRateLimit } from "../rateLimit";
import { strictNoTenantFields, type EvaAnyToolDefinition } from "../tools/types";

const ORG_A = "11111111-1111-4111-8111-111111111111";
const OWNER_A = "22222222-2222-4222-8222-222222222222";
const SHOP_A1 = "33333333-3333-4333-8333-333333333331";

const TRUSTED_CTX: TrustedContext = {
  organizationId: ORG_A,
  ownerUserId: OWNER_A,
  timezone: "Asia/Kolkata",
  allowedShopIds: [SHOP_A1],
};

const mockLoadDirectory = async () => ({
  organizationName: "Precision Optics Test",
  shops: [
    { shopId: SHOP_A1, name: "Sector 104", city: "Noida", isActive: true },
  ],
});

function parseSseChunks(raw: string): Array<{ event: string; data: unknown }> {
  const frames = raw.split("\n\n").filter((f) => f.trim().length > 0);
  return frames.map((frame) => {
    let event = "message";
    let dataStr = "{}";
    for (const line of frame.split("\n")) {
      if (line.startsWith("event: ")) event = line.slice(7).trim();
      if (line.startsWith("data: ")) dataStr = line.slice(6).trim();
    }
    return { event, data: JSON.parse(dataStr) };
  });
}

test("1. System prompt hydrates org name, branch directory, timezone, and read-only rules", async () => {
  const prompt = await buildEvaSystemPrompt(TRUSTED_CTX, {
    loadDirectory: mockLoadDirectory,
  });
  assert.ok(prompt.includes("Precision Optics Test"));
  assert.ok(prompt.includes("Sector 104"));
  assert.ok(prompt.includes(SHOP_A1));
  assert.ok(prompt.includes("Zero Deletions Policy"));
  assert.ok(prompt.includes("NEVER fabricate"));
});

test("2. handleEvaChatPost rejects non-Owner / Shop-role sessions with 403", async () => {
  const req = new Request("http://localhost/api/eva/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "Show today's sales" }),
  });

  const res = await handleEvaChatPost(req, {
    resolveContext: async () => {
      throw new EvaAuthError(
        "Forbidden: Eva AI Copilot is restricted exclusively to Organization Owners.",
        403,
        "OWNER_ROLE_REQUIRED"
      );
    },
  });

  assert.equal(res.status, 403);
  const body = (await res.json()) as { code: string };
  assert.equal(body.code, "OWNER_ROLE_REQUIRED");
});

test("3. SSE stream emits meta, status, structured_block, delta, and done across tool-call loop", async () => {
  const mockSalesSchema = strictNoTenantFields({
    shopIds: z.array(z.string().uuid()).optional(),
  });
  const mockSalesTool: EvaAnyToolDefinition = {
    name: "get_sales_summary",
    domain: "sales",
    description: "Mock sales summary",
    inputSchema: mockSalesSchema,
    execute: async () => ({
      summaryText: "Total revenue ₹1,25,000 across 12 invoices.",
      metrics: [{ label: "Total Revenue", value: "₹1,25,000.00" }],
      table: {
        columns: ["group", "revenue"],
        rows: [{ group: "Sector 104", revenue: 125000 }],
      },
      summaryTotals: { totalRevenue: 125000 },
      totalCount: 1,
      truncated: false,
    }),
  };

  let callCount = 0;
  const mockProvider: EvaLlmProvider = {
    async generateTurn(params: EvaLlmTurnParams) {
      callCount += 1;
      if (callCount === 1) {
        return {
          text: "",
          toolCalls: [{ name: "get_sales_summary", args: { shopIds: [SHOP_A1] } }],
          model: "mock-fast",
        };
      }
      params.onTextDelta?.("Sales at **Sector 104** ");
      params.onTextDelta?.("totaled **₹1,25,000**.");
      return {
        text: "Sales at **Sector 104** totaled **₹1,25,000**.",
        toolCalls: [],
        model: "mock-main",
        tokenUsage: { totalTokens: 210, model: "mock-main" },
      };
    },
  };

  const audits: unknown[] = [];
  const req = new Request("http://localhost/api/eva/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "What are sales for Sector 104?" }),
  });

  const res = await handleEvaChatPost(req, {
    resolveContext: async () => TRUSTED_CTX,
    provider: mockProvider,
    loadDirectory: mockLoadDirectory,
    toolRegistryOverride: new Map([[mockSalesTool.name, mockSalesTool]]),
    auditWriter: async (entry) => {
      audits.push(entry);
      return entry;
    },
    bypassPersistence: true,
    loadPendingActions: async () => [],
  });

  assert.equal(res.status, 200);
  assert.ok(res.headers.get("Content-Type")?.includes("text/event-stream"));

  const rawText = await res.text();
  const events = parseSseChunks(rawText);
  const eventNames = events.map((e) => e.event);

  assert.equal(eventNames[0], "meta");
  assert.ok(eventNames.includes("status"));
  assert.ok(eventNames.includes("structured_block"));
  assert.ok(eventNames.includes("delta"));
  assert.equal(eventNames[eventNames.length - 1], "done");
  assert.equal(audits.length, 1);

  const deltas = events
    .filter((e) => e.event === "delta")
    .map((e) => (e.data as { text: string }).text)
    .join("");
  assert.equal(deltas, "Sales at **Sector 104** totaled **₹1,25,000**.");
});

test("4. Max-iteration guard caps tool loop at 5 iterations and synthesizes final response", async () => {
  const pingSchema = strictNoTenantFields({});
  let toolExecutions = 0;
  const pingTool: EvaAnyToolDefinition = {
    name: "list_organization_shops",
    domain: "overview",
    description: "Mock shop list",
    inputSchema: pingSchema,
    execute: async () => {
      toolExecutions += 1;
      return {
        summaryText: "1 shop active",
        metrics: [{ label: "Total Branches", value: 1 }],
        totalCount: 1,
        truncated: false,
      };
    },
  };

  let llmCalls = 0;
  const loopingProvider: EvaLlmProvider = {
    async generateTurn(params: EvaLlmTurnParams) {
      llmCalls += 1;
      // When tools array is empty (final forced synthesis), return plain text
      if (params.tools.length === 0) {
        return {
          text: "Synthesized after reaching iteration limit.",
          toolCalls: [],
          model: "mock-main",
        };
      }
      return {
        text: "",
        toolCalls: [{ name: "list_organization_shops", args: {} }],
        model: "mock-fast",
      };
    },
  };

  const out = await runEvaTurn({
    trustedContext: TRUSTED_CTX,
    conversationId: "00000000-0000-4000-8000-000000000002",
    userMessage: "Keep checking shops",
    provider: loopingProvider,
    loadDirectory: mockLoadDirectory,
    loadHistory: async () => [],
    loadPendingActions: async () => [],
    toolRegistryOverride: new Map([[pingTool.name, pingTool]]),
    auditWriter: async (e) => e,
  });

  assert.equal(toolExecutions, EVA_MAX_TOOL_ITERATIONS);
  assert.equal(llmCalls, EVA_MAX_TOOL_ITERATIONS + 1);
  assert.equal(out.content, "Synthesized after reaching iteration limit.");
});

test("5. Read-only refusal executes zero tools when LLM refuses CRM mutation", async () => {
  let toolCallsMade = 0;
  const mockProvider: EvaLlmProvider = {
    async generateTurn() {
      return {
        text: "Eva is currently in Read-Only Intelligence mode and cannot delete invoices. I can look up pending or cancelled invoices instead.",
        toolCalls: [],
        model: "mock-fast",
      };
    },
  };

  const out = await runEvaTurn({
    trustedContext: TRUSTED_CTX,
    conversationId: "00000000-0000-4000-8000-000000000003",
    userMessage: "Show me cancelled invoices instead of deleting",
    provider: mockProvider,
    loadDirectory: mockLoadDirectory,
    loadHistory: async () => [],
    loadPendingActions: async () => [],
    auditWriter: async (e) => {
      toolCallsMade += 1;
      return e;
    },
  });

  assert.equal(toolCallsMade, 0);
  assert.ok(out.content.includes("Read-Only Intelligence mode"));
});

test("6. Per-owner rate limiter enforces 20 messages per minute cap", () => {
  const rateOwnerId = "88888888-8888-4888-8888-888888888888";
  const now = 1_700_000_000_000;
  for (let i = 0; i < 20; i++) {
    const res = checkEvaRateLimit(rateOwnerId, 20, now + i * 100);
    assert.equal(res.allowed, true);
  }
  const blocked = checkEvaRateLimit(rateOwnerId, 20, now + 5000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 1);
});
