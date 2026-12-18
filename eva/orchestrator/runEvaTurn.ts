import type {
  EvaMessage,
  EvaStructuredBlock,
  EvaTokenUsage,
  EvaToolCallMeta,
} from "@/db/schema";
import { listEvaMessages } from "@/eva/repositories/evaStorage";
import type { TrustedContext } from "@/eva/security/contextGuard";
import {
  EVA_TOOLS,
  executeToolWithAudit,
  type EvaAuditWriter,
} from "@/eva/tools";
import type { EvaAnyToolDefinition, EvaToolDomain, EvaToolResult } from "@/eva/tools/types";
import {
  createDefaultEvaLlmProvider,
  type EvaLlmMessage,
  type EvaLlmProvider,
} from "@/eva/llm/provider";
import {
  buildEvaSystemPrompt,
  type OrgDirectoryLoader,
} from "@/eva/orchestrator/systemPrompt";

export const EVA_MAX_TOOL_ITERATIONS = 5;
export const EVA_TOOL_TIMEOUT_MS = 8000;
export const EVA_HISTORY_WINDOW = 12;

const DOMAIN_KEYWORDS: Record<EvaToolDomain, string[]> = {
  overview: ["shop", "branch", "store", "compare", "performance", "overview", "summary", "all"],
  sales: ["sale", "sales", "revenue", "invoice", "gst", "tax", "payment", "upi", "cash", "card", "due", "dues", "collection"],
  inventory: ["stock", "inventory", "frame", "lens", "sunglass", "sku", "low stock", "out of stock", "brand", "mrp"],
  orders: ["order", "lab", "fitting", "job", "delivery", "overdue", "pending", "ready"],
  customers: ["customer", "patient", "rx", "prescription", "repeat", "credit", "phone"],
};

const TOOL_STATUS_LABELS: Record<string, string> = {
  list_organization_shops: "Loading organization branches...",
  get_sales_summary: "Checking sales & payment collections...",
  get_inventory_overview: "Inspecting inventory stock levels...",
  search_orders: "Searching optical & lab orders...",
  get_customer_insights: "Analyzing customer & Rx insights...",
  compare_shops_performance: "Comparing branch performance...",
};

/**
 * Selects domain-relevant tools for the user prompt.
 * When the active registry has <= 8 tools (Phase 1), returns the full compact registry
 * so multi-domain queries work seamlessly, while scaling via keyword routing as tools grow.
 */
export function selectToolsForIntent(
  userMessage: string,
  registry: EvaAnyToolDefinition[] = EVA_TOOLS
): EvaAnyToolDefinition[] {
  if (registry.length <= 8) {
    return registry;
  }

  const lower = userMessage.toLowerCase();
  const matchedDomains = new Set<EvaToolDomain>(["overview"]);
  for (const [domain, keywords] of Object.entries(DOMAIN_KEYWORDS) as Array<
    [EvaToolDomain, string[]]
  >) {
    if (keywords.some((kw) => lower.includes(kw))) {
      matchedDomains.add(domain);
    }
  }

  const filtered = registry.filter((t) => matchedDomains.has(t.domain));
  return filtered.length > 0 ? filtered : registry;
}

function buildStructuredBlocksFromToolResult(
  toolName: string,
  result: EvaToolResult
): EvaStructuredBlock[] {
  const blocks: EvaStructuredBlock[] = [];
  const label = toolName.replace(/_/g, " ");

  if (result.metrics && result.metrics.length > 0) {
    blocks.push({
      type: "kpi_grid",
      title: label,
      data: {
        metrics: result.metrics,
        summaryTotals: result.summaryTotals ?? {},
      },
    });
  }

  if (result.table && result.table.rows.length > 0) {
    blocks.push({
      type: "table",
      title: label,
      data: {
        columns: result.table.columns,
        rows: result.table.rows,
        totalCount: result.totalCount,
        truncated: result.truncated,
      },
    });
  }

  return blocks;
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface RunEvaTurnCallbacks {
  onStatus?: (message: string) => void;
  onStructuredBlock?: (block: EvaStructuredBlock) => void;
  onDelta?: (delta: string) => void;
}

export interface RunEvaTurnInput {
  trustedContext: TrustedContext;
  conversationId: string;
  userMessage: string;
  shopScopeId?: string | null;
  callbacks?: RunEvaTurnCallbacks;
  // Dependency injection hooks for deterministic integration tests
  provider?: EvaLlmProvider;
  loadHistory?: () => Promise<EvaMessage[]>;
  loadDirectory?: OrgDirectoryLoader;
  toolRegistryOverride?: Map<string, EvaAnyToolDefinition>;
  auditWriter?: EvaAuditWriter;
  toolTimeoutMs?: number;
  maxIterations?: number;
}

export interface RunEvaTurnOutput {
  content: string;
  structuredBlocks: EvaStructuredBlock[];
  toolCallsMeta: EvaToolCallMeta[];
  tokenUsage: EvaTokenUsage | null;
  model: string;
}

export async function runEvaTurn(
  input: RunEvaTurnInput
): Promise<RunEvaTurnOutput> {
  const provider = input.provider ?? createDefaultEvaLlmProvider();
  const maxIterations = Math.min(
    Math.max(input.maxIterations ?? EVA_MAX_TOOL_ITERATIONS, 1),
    EVA_MAX_TOOL_ITERATIONS
  );
  const timeoutMs = input.toolTimeoutMs ?? EVA_TOOL_TIMEOUT_MS;

  const [systemInstruction, rawHistory] = await Promise.all([
    buildEvaSystemPrompt(input.trustedContext, {
      shopScopeId: input.shopScopeId,
      loadDirectory: input.loadDirectory,
    }),
    input.loadHistory
      ? input.loadHistory()
      : listEvaMessages({
          organizationId: input.trustedContext.organizationId,
          ownerUserId: input.trustedContext.ownerUserId,
          conversationId: input.conversationId,
          limit: 100,
        }),
  ]);

  // Keep the most recent 12 non-tool conversational turns
  const recentHistory = rawHistory
    .filter((m) => m.role === "user" || m.role === "assistant")
    .slice(-EVA_HISTORY_WINDOW);

  const llmMessages: EvaLlmMessage[] = recentHistory.map((m) => ({
    role: m.role === "assistant" ? "assistant" : "user",
    content: m.content,
  }));

  // Append current user turn if not already the tail message in persisted history
  const lastHist = recentHistory[recentHistory.length - 1];
  if (!lastHist || lastHist.role !== "user" || lastHist.content !== input.userMessage) {
    llmMessages.push({ role: "user", content: input.userMessage });
  }

  const registryList = input.toolRegistryOverride
    ? Array.from(input.toolRegistryOverride.values())
    : EVA_TOOLS;
  const selectedTools = selectToolsForIntent(input.userMessage, registryList);

  const structuredBlocks: EvaStructuredBlock[] = [];
  const toolCallsMeta: EvaToolCallMeta[] = [];
  let latestTokenUsage: EvaTokenUsage | null = null;
  let latestModel = "eva-unknown";
  let finalAnswerText = "";

  for (let iteration = 0; iteration < maxIterations; iteration++) {
    let streamedDuringTurn = false;

    const llmTurn = await provider.generateTurn({
      organizationId: input.trustedContext.organizationId,
      systemInstruction,
      messages: llmMessages,
      tools: selectedTools,
      modelTier: iteration === 0 ? "fast" : "main",
      onTextDelta: (delta) => {
        streamedDuringTurn = true;
        input.callbacks?.onDelta?.(delta);
      },
    });

    latestModel = llmTurn.model;
    if (llmTurn.tokenUsage) {
      latestTokenUsage = llmTurn.tokenUsage;
    }

    // No tool calls -> final answer produced
    if (!llmTurn.toolCalls || llmTurn.toolCalls.length === 0) {
      finalAnswerText = llmTurn.text.trim();
      if (!streamedDuringTurn && finalAnswerText) {
        input.callbacks?.onDelta?.(finalAnswerText);
      }
      break;
    }

    llmMessages.push({
      role: "assistant",
      content: llmTurn.text || undefined,
      toolCalls: llmTurn.toolCalls,
    });

    for (const call of llmTurn.toolCalls) {
      input.callbacks?.onStatus?.(
        TOOL_STATUS_LABELS[call.name] || `Running ${call.name}...`
      );

      let execResult;
      try {
        execResult = await withTimeout(
          executeToolWithAudit(call.name, call.args, input.trustedContext, {
            conversationId: input.conversationId,
            toolRegistryOverride: input.toolRegistryOverride,
            auditWriter: input.auditWriter,
          }),
          timeoutMs,
          `Tool ${call.name} timed out after ${timeoutMs}ms`
        );
      } catch (timeoutErr: unknown) {
        const msg =
          timeoutErr instanceof Error ? timeoutErr.message : "Tool execution timed out.";
        execResult = {
          ok: false as const,
          toolName: call.name,
          executionMs: timeoutMs,
          errorCode: "TOOL_TIMEOUT",
          errorMessage: msg,
          statusCode: 504,
        };
      }

      if (execResult.ok) {
        const newBlocks = buildStructuredBlocksFromToolResult(
          call.name,
          execResult.result
        );
        for (const block of newBlocks) {
          structuredBlocks.push(block);
          input.callbacks?.onStructuredBlock?.(block);
        }

        toolCallsMeta.push({
          toolName: call.name,
          sanitizedArgs: call.args,
          executionMs: execResult.executionMs,
          rowCountReturned: execResult.result.table?.rows.length ?? execResult.result.totalCount,
          status: "success",
        });

        llmMessages.push({
          role: "tool",
          toolResponse: {
            name: call.name,
            response: execResult.result,
          },
        });
      } else {
        toolCallsMeta.push({
          toolName: call.name,
          sanitizedArgs: call.args,
          executionMs: execResult.executionMs,
          rowCountReturned: 0,
          status: execResult.statusCode === 403 ? "denied" : "error",
        });

        llmMessages.push({
          role: "tool",
          toolResponse: {
            name: call.name,
            response: {
              error: execResult.errorCode,
              message: execResult.errorMessage,
            },
          },
        });
      }
    }

    // If we hit maxIterations on the final loop pass, run 1 synthesis turn with no tools
    if (iteration === maxIterations - 1 && !finalAnswerText) {
      input.callbacks?.onStatus?.("Synthesizing final summary...");
      let streamedFinal = false;
      const synthesisTurn = await provider.generateTurn({
        organizationId: input.trustedContext.organizationId,
        systemInstruction,
        messages: llmMessages,
        tools: [],
        modelTier: "main",
        onTextDelta: (delta) => {
          streamedFinal = true;
          input.callbacks?.onDelta?.(delta);
        },
      });
      latestModel = synthesisTurn.model;
      if (synthesisTurn.tokenUsage) {
        latestTokenUsage = synthesisTurn.tokenUsage;
      }
      finalAnswerText = synthesisTurn.text.trim();
      if (!streamedFinal && finalAnswerText) {
        input.callbacks?.onDelta?.(finalAnswerText);
      }
    }
  }

  if (!finalAnswerText) {
    finalAnswerText =
      "I checked your live CRM data but could not generate a complete summary. Please try narrowing your date range or branch filter.";
    input.callbacks?.onDelta?.(finalAnswerText);
  }

  return {
    content: finalAnswerText,
    structuredBlocks,
    toolCallsMeta,
    tokenUsage: latestTokenUsage,
    model: latestModel,
  };
}
