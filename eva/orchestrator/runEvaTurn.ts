import crypto from "node:crypto";
import type {
  EvaAttachment,
  EvaMessage,
  EvaPendingAction,
  EvaStructuredBlock,
  EvaTokenUsage,
  EvaToolCallMeta,
} from "@/db/schema";
import {
  createPendingAction,
  listEvaMessages,
  listPendingActionsForConversation,
  type CreatePendingActionInput,
} from "@/eva/repositories/evaStorage";
import type { TrustedContext } from "@/eva/security/contextGuard";
import { executeToolWithAudit, type EvaAuditWriter } from "@/eva/tools";
import type { EvaAnyToolDefinition, EvaToolResult } from "@/eva/tools/types";
import {
  writeToolRegistry,
  type WriteToolRegistry,
} from "@/eva/tools/writes";
import type { EvaAnyWriteToolDefinition } from "@/eva/tools/writes/types";
import {
  executeTier1AutoAction,
  type CommitEngineDeps,
} from "@/eva/executor/commitEngine";
import {
  getBlockedActionPolicyResponse,
  isBlockedDeletionRequest,
} from "@/eva/policy/blockedActionPolicy";
import {
  ALL_READ_TOOLS,
  routeToolsForTurn,
  shouldUseMainModel,
  type EvaDomainKey,
  type EvaRoutedTool,
} from "@/eva/orchestrator/domainRouter";
import { compactConversationIfNeeded } from "@/eva/orchestrator/contextCompactor";
import { wrapUntrustedData } from "@/eva/security/promptSanitizer";
import { estimateTurnCostUsd } from "@/eva/llm/pricing";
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
export const EVA_OCR_TOOL_TIMEOUT_MS = 45000;
export const EVA_WRITE_DRY_RUN_TIMEOUT_MS = 15000;
export const EVA_TURN_DEADLINE_MS = 50000;
export const EVA_HISTORY_WINDOW = 12;

function resolveToolTimeoutMs(toolName: string, defaultMs: number): number {
  if (toolName === "scan_purchase_bill_attachment") {
    return Math.max(defaultMs, EVA_OCR_TOOL_TIMEOUT_MS);
  }
  if (toolName === "draft_create_purchase_order") {
    return Math.max(defaultMs, EVA_WRITE_DRY_RUN_TIMEOUT_MS);
  }
  return defaultMs;
}

const TOOL_STATUS_LABELS: Record<string, string> = {
  list_organization_shops: "Loading organization branches...",
  resolve_crm_entity: "Resolving matching CRM records...",
  get_sales_summary: "Checking sales & payment collections...",
  get_inventory_overview: "Inspecting inventory stock levels...",
  search_orders: "Searching optical & lab orders...",
  get_customer_insights: "Analyzing customer & Rx insights...",
  compare_shops_performance: "Comparing branch performance...",
  scan_purchase_bill_attachment: "Scanning purchase bill with AI...",
  inspect_attachment_rows: "Reading spreadsheet rows...",
  get_gst_hsn_report: "Computing GST & HSN reconciliation...",
  get_profit_margin_report: "Calculating revenue, COGS & margins...",
  get_dead_stock_and_aging_report: "Scanning slow-moving & dead stock...",
};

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

export interface EvaPendingActionEventPayload {
  actionId: string;
  toolName: string;
  domain: string;
  targetEntityType: string;
  targetEntityId: string | null;
  diffPreview: NonNullable<EvaPendingAction["diffPreview"]>;
  editableFields: string[];
  proposedPayload: Record<string, unknown>;
  warnings?: string[];
  expiresAt: string;
}

export interface EvaActionReceiptEventPayload {
  actionId: string;
  toolName: string;
  targetEntityType: string;
  targetEntityId: string | null;
  summaryMessage: string;
  reversible: boolean;
  ownerEditedBeforeConfirm: boolean;
}

export interface RunEvaTurnCallbacks {
  onStatus?: (message: string) => void;
  onStructuredBlock?: (block: EvaStructuredBlock) => void;
  onPendingAction?: (payload: EvaPendingActionEventPayload) => void;
  onActionReceipt?: (payload: EvaActionReceiptEventPayload) => void;
  onDelta?: (delta: string) => void;
}

export interface RunEvaTurnInput {
  trustedContext: TrustedContext;
  conversationId: string;
  userMessage: string;
  shopScopeId?: string | null;
  currentAttachments?: EvaAttachment[];
  callbacks?: RunEvaTurnCallbacks;
  provider?: EvaLlmProvider;
  loadHistory?: () => Promise<EvaMessage[]>;
  loadPendingActions?: () => Promise<EvaPendingAction[]>;
  loadDirectory?: OrgDirectoryLoader;
  toolRegistryOverride?: Map<string, EvaAnyToolDefinition>;
  writeToolRegistryOverride?: WriteToolRegistry;
  pendingActionCreator?: (input: CreatePendingActionInput) => Promise<EvaPendingAction>;
  commitDeps?: CommitEngineDeps;
  auditWriter?: EvaAuditWriter;
  toolTimeoutMs?: number;
  turnDeadlineMs?: number;
  maxIterations?: number;
  rollingSummary?: string | null;
  persistSummary?: (summary: string) => Promise<void>;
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
  // Hard-block destructive deletion intents before touching LLM or write tools
  if (isBlockedDeletionRequest(input.userMessage)) {
    const blocked = getBlockedActionPolicyResponse(input.userMessage);
    input.callbacks?.onDelta?.(blocked.message);
    return {
      content: blocked.message,
      structuredBlocks: [],
      toolCallsMeta: [],
      tokenUsage: null,
      model: "policy-guard",
    };
  }

  const turnStartedAt = Date.now();
  const provider = input.provider ?? createDefaultEvaLlmProvider();
  const maxIterations = Math.min(
    Math.max(input.maxIterations ?? EVA_MAX_TOOL_ITERATIONS, 1),
    EVA_MAX_TOOL_ITERATIONS
  );
  const timeoutMs = input.toolTimeoutMs ?? EVA_TOOL_TIMEOUT_MS;
  const turnDeadlineMs = input.turnDeadlineMs ?? EVA_TURN_DEADLINE_MS;

  const [rawHistory, recentActions] = await Promise.all([
    input.loadHistory
      ? input.loadHistory()
      : listEvaMessages({
          organizationId: input.trustedContext.organizationId,
          ownerUserId: input.trustedContext.ownerUserId,
          conversationId: input.conversationId,
          limit: 100,
        }),
    input.loadPendingActions
      ? input.loadPendingActions()
      : listPendingActionsForConversation({
          organizationId: input.trustedContext.organizationId,
          ownerUserId: input.trustedContext.ownerUserId,
          conversationId: input.conversationId,
          limit: 10,
        }).catch(() => []),
  ]);

  const rollingSummary = await compactConversationIfNeeded({
    organizationId: input.trustedContext.organizationId,
    ownerUserId: input.trustedContext.ownerUserId,
    conversationId: input.conversationId,
    rawHistory,
    historyWindow: EVA_HISTORY_WINDOW,
    existingSummary: input.rollingSummary,
    provider,
    persistSummary: input.persistSummary,
  });

  const systemInstruction = await buildEvaSystemPrompt(input.trustedContext, {
    shopScopeId: input.shopScopeId,
    loadDirectory: input.loadDirectory,
    recentActions,
    rollingSummary,
  });

  const recentHistory = rawHistory
    .filter((m) => m.role === "user" || m.role === "assistant")
    .slice(-EVA_HISTORY_WINDOW);

  const llmMessages: EvaLlmMessage[] = recentHistory.map((m, idx) => {
    const isTail = idx === recentHistory.length - 1;
    let contentText = m.content;
    if (
      !isTail &&
      m.role === "user" &&
      Array.isArray(m.attachmentIds) &&
      m.attachmentIds.length > 0
    ) {
      contentText = `${contentText}\n[Attached files from earlier turn — attachmentIds: ${m.attachmentIds.join(", ")}]`;
    }
    return {
      role: m.role === "assistant" ? "assistant" : "user",
      content: contentText,
    };
  });

  const lastHist = recentHistory[recentHistory.length - 1];
  if (!lastHist || lastHist.role !== "user" || lastHist.content !== input.userMessage) {
    llmMessages.push({ role: "user", content: input.userMessage });
  }

  const currentAttachments = input.currentAttachments ?? [];
  const hasSpreadsheetAttachments =
    currentAttachments.some((a) => a.fileCategory === "spreadsheet") ||
    recentHistory.some((m) => Array.isArray(m.attachmentIds) && m.attachmentIds.length > 0);

  if (currentAttachments.length > 0 && llmMessages.length > 0) {
    const tailMsg = llmMessages[llmMessages.length - 1];
    if (tailMsg.role === "user") {
      const inlineAtts = currentAttachments
        .filter((a) => (a.fileCategory === "image" || a.fileCategory === "pdf") && Boolean(a.ephemeralBase64))
        .map((a) => ({
          mimeType: a.mimeType,
          base64Data: a.ephemeralBase64!,
          fileName: a.fileName,
        }));
      if (inlineAtts.length > 0) {
        tailMsg.inlineAttachments = inlineAtts;
      }

      const manifestLines: string[] = [];
      for (const att of currentAttachments) {
        if (att.fileCategory === "spreadsheet" && att.parsedSpreadsheet) {
          const firstSheet = att.parsedSpreadsheet.sheets[0];
          const previewSlice = firstSheet ? firstSheet.rows.slice(0, 15) : [];
          manifestLines.push(
            `- Spreadsheet ${wrapUntrustedData(att.fileName, "spreadsheet_name")} (attachmentId: ${att.id}, sheets: ${att.parsedSpreadsheet.sheetNames.join(", ")}, firstSheet: "${firstSheet?.name || "Sheet1"}", totalRows: ${firstSheet?.totalRows ?? 0})\n  Preview: ${wrapUntrustedData({ headers: firstSheet?.headers || [], rows: previewSlice }, "spreadsheet_rows")}`
          );
        } else {
          manifestLines.push(
            `- ${att.fileCategory.toUpperCase()} ${wrapUntrustedData(att.fileName, "attachment_name")} (attachmentId: ${att.id}, mimeType: ${att.mimeType})`
          );
        }
      }

      if (manifestLines.length > 0) {
        tailMsg.content = `${tailMsg.content || ""}\n\n[Current Turn Attachments]\n${manifestLines.join("\n")}`;
      }
    }
  }

  const readRegistryMap =
    input.toolRegistryOverride ??
    new Map<string, EvaAnyToolDefinition>(ALL_READ_TOOLS.map((t) => [t.name, t]));
  const activeWriteRegistry = input.writeToolRegistryOverride ?? writeToolRegistry;

  let selectedTools: EvaRoutedTool[];
  let routedDomains: EvaDomainKey[] = ["overview"];
  if (input.toolRegistryOverride || input.writeToolRegistryOverride) {
    selectedTools = [
      ...Array.from(readRegistryMap.values()),
      ...(input.writeToolRegistryOverride ? input.writeToolRegistryOverride.list() : []),
    ];
  } else {
    const hasImageOrPdfAttachments = currentAttachments.some(
      (a) => a.fileCategory === "image" || a.fileCategory === "pdf"
    );
    const recentHistoryText = recentHistory
      .slice(-4)
      .map((m) => m.content)
      .filter(Boolean)
      .join(" ");
    const routed = routeToolsForTurn({
      userMessage: input.userMessage,
      recentHistoryText,
      hasSpreadsheetAttachments,
      hasImageOrPdfAttachments,
      readTools: ALL_READ_TOOLS,
      writeTools: activeWriteRegistry.list(),
    });
    routedDomains = routed.domains;
    selectedTools = routed.tools;
  }

  const hasAttachments = currentAttachments.length > 0;
  const hasWriteIntent = selectedTools.some((t) => "riskTier" in t);

  const structuredBlocks: EvaStructuredBlock[] = [];
  const toolCallsMeta: EvaToolCallMeta[] = [];
  let accPromptTokens = 0;
  let accCompletionTokens = 0;
  let accTotalTokens = 0;
  let accCostUsd = 0;
  let hasAnyUsage = false;
  let latestModel = "eva-unknown";
  let finalAnswerText = "";
  let stopAfterTier2Draft = false;

  const accumulateUsage = (usage: EvaTokenUsage | undefined, modelName: string) => {
    if (!usage) return;
    hasAnyUsage = true;
    const p = Number(usage.promptTokens || 0);
    const c = Number(usage.completionTokens || 0);
    const t = Number(usage.totalTokens || p + c);
    accPromptTokens += p;
    accCompletionTokens += c;
    accTotalTokens += t;
    accCostUsd +=
      usage.estimatedCostUsd !== undefined
        ? Number(usage.estimatedCostUsd)
        : estimateTurnCostUsd(modelName, p, c);
  };

  for (let iteration = 0; iteration < maxIterations; iteration++) {
    if (iteration > 0 && Date.now() - turnStartedAt >= turnDeadlineMs) {
      finalAnswerText =
        "I gathered partial CRM data above, but reached the response time budget before finishing all steps. Please ask a narrower follow-up if you need more detail.";
      input.callbacks?.onDelta?.(finalAnswerText);
      break;
    }

    let streamedDuringTurn = false;
    const useMain = shouldUseMainModel({
      domains: routedDomains,
      hasAttachments,
      hasWriteIntent,
      iteration,
    });

    const llmTurn = await provider.generateTurn({
      organizationId: input.trustedContext.organizationId,
      systemInstruction,
      messages: llmMessages,
      tools: stopAfterTier2Draft ? [] : selectedTools,
      modelTier: useMain ? "main" : "fast",
      onTextDelta: (delta) => {
        streamedDuringTurn = true;
        input.callbacks?.onDelta?.(delta);
      },
    });

    latestModel = llmTurn.model;
    accumulateUsage(llmTurn.tokenUsage, llmTurn.model);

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
      rawModelParts: llmTurn.rawModelParts,
    });

    for (const call of llmTurn.toolCalls) {
      const writeTool: EvaAnyWriteToolDefinition | undefined =
        activeWriteRegistry.get(call.name);

      if (writeTool) {
        const startedAt = Date.now();

        if (writeTool.riskTier === "tier_1_low") {
          input.callbacks?.onStatus?.(`Applying update (${writeTool.name})...`);
          const commitRes = await executeTier1AutoAction(
            {
              conversationId: input.conversationId,
              toolName: writeTool.name,
              rawArgs: call.args,
              trustedContext: input.trustedContext,
            },
            input.commitDeps
          );

          const executionMs = Date.now() - startedAt;
          toolCallsMeta.push({
            toolName: writeTool.name,
            sanitizedArgs: call.args,
            executionMs,
            rowCountReturned: commitRes.ok ? 1 : 0,
            status: commitRes.ok ? "success" : "error",
          });

          if (commitRes.ok && commitRes.receipt) {
            const receiptPayload: EvaActionReceiptEventPayload = {
              actionId: commitRes.receipt.actionId,
              toolName: commitRes.receipt.toolName,
              targetEntityType: commitRes.receipt.targetEntityType,
              targetEntityId: commitRes.receipt.targetEntityId,
              summaryMessage: commitRes.receipt.summaryMessage,
              reversible: true,
              ownerEditedBeforeConfirm: false,
            };
            const block: EvaStructuredBlock = {
              type: "audit_receipt",
              title: "Auto-Applied Update",
              data: receiptPayload as unknown as Record<string, unknown>,
            };
            structuredBlocks.push(block);
            input.callbacks?.onStructuredBlock?.(block);
            input.callbacks?.onActionReceipt?.(receiptPayload);

            llmMessages.push({
              role: "tool",
              toolResponse: {
                name: writeTool.name,
                response: { status: "committed", receipt: receiptPayload },
              },
            });
          } else {
            llmMessages.push({
              role: "tool",
              toolResponse: {
                name: writeTool.name,
                response: { error: commitRes.code, message: commitRes.message },
              },
            });
          }
          continue;
        }

        // Tier 2 high-risk write: dry-run validate + create pending confirmation card
        input.callbacks?.onStatus?.(`Preparing confirmation preview (${writeTool.name})...`);
        const parsed = writeTool.inputSchema.safeParse(call.args);
        if (!parsed.success) {
          const msg = parsed.error.issues[0]?.message || "Invalid parameters.";
          toolCallsMeta.push({
            toolName: writeTool.name,
            sanitizedArgs: call.args,
            executionMs: Date.now() - startedAt,
            rowCountReturned: 0,
            status: "error",
          });
          llmMessages.push({
            role: "tool",
            toolResponse: {
              name: writeTool.name,
              response: { error: "INVALID_ARGUMENTS", message: msg },
            },
          });
          continue;
        }

        const dryRun = await writeTool.dryRunValidateAndPreview(
          parsed.data as never,
          input.trustedContext
        );

        if (!dryRun.ok) {
          toolCallsMeta.push({
            toolName: writeTool.name,
            sanitizedArgs: call.args,
            executionMs: Date.now() - startedAt,
            rowCountReturned: 0,
            status: dryRun.errorCode === "TENANT_ACCESS_DENIED" ? "denied" : "error",
          });
          llmMessages.push({
            role: "tool",
            toolResponse: {
              name: writeTool.name,
              response: { error: dryRun.errorCode, message: dryRun.message },
            },
          });
          continue;
        }

        const createActionFn = input.pendingActionCreator ?? createPendingAction;
        const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
        const created = await createActionFn({
          organizationId: input.trustedContext.organizationId,
          ownerUserId: input.trustedContext.ownerUserId,
          conversationId: input.conversationId,
          idempotencyKey: `t2-${writeTool.name}-${crypto.randomUUID()}`,
          toolName: writeTool.name,
          domain: writeTool.domain,
          riskTier: "tier_2_high",
          targetEntityType: dryRun.preview.targetEntityType,
          targetEntityId: dryRun.preview.targetEntityId,
          targetShopIds: dryRun.preview.targetShopIds,
          proposedPayload: parsed.data as Record<string, unknown>,
          diffPreview: dryRun.preview.diffPreview,
          concurrencySnapshot: dryRun.preview.concurrencySnapshot,
          expiresAt,
        });

        const pendingPayload: EvaPendingActionEventPayload = {
          actionId: created.id,
          toolName: writeTool.name,
          domain: writeTool.domain,
          targetEntityType: dryRun.preview.targetEntityType,
          targetEntityId: dryRun.preview.targetEntityId,
          diffPreview: dryRun.preview.diffPreview,
          editableFields: writeTool.editableFields,
          proposedPayload: parsed.data as Record<string, unknown>,
          warnings: dryRun.preview.warnings,
          expiresAt: expiresAt.toISOString(),
        };

        const cardBlock: EvaStructuredBlock = {
          type: "confirmation_card",
          title: `Approval Required: ${writeTool.name.replace(/_/g, " ")}`,
          data: pendingPayload as unknown as Record<string, unknown>,
        };
        structuredBlocks.push(cardBlock);
        input.callbacks?.onStructuredBlock?.(cardBlock);
        input.callbacks?.onPendingAction?.(pendingPayload);

        toolCallsMeta.push({
          toolName: writeTool.name,
          sanitizedArgs: call.args,
          executionMs: Date.now() - startedAt,
          rowCountReturned: 1,
          status: "success",
        });

        stopAfterTier2Draft = true;
        llmMessages.push({
          role: "tool",
          toolResponse: {
            name: writeTool.name,
            response: {
              status: "awaiting_owner_confirmation",
              actionId: created.id,
              diffPreview: dryRun.preview.diffPreview,
              summary:
                "Confirmation card created. Direct the Owner to review, edit if needed, and click Approve.",
            },
          },
        });
        continue;
      }

      // Standard read-only tool execution
      input.callbacks?.onStatus?.(
        TOOL_STATUS_LABELS[call.name] || `Running ${call.name}...`
      );

      let execResult;
      const effectiveTimeoutMs = resolveToolTimeoutMs(call.name, timeoutMs);
      try {
        execResult = await withTimeout(
          executeToolWithAudit(call.name, call.args, input.trustedContext, {
            conversationId: input.conversationId,
            toolRegistryOverride: readRegistryMap,
            auditWriter: input.auditWriter,
          }),
          effectiveTimeoutMs,
          `Tool ${call.name} timed out after ${effectiveTimeoutMs}ms`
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
          rowCountReturned:
            execResult.result.table?.rows.length ?? execResult.result.totalCount,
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
      accumulateUsage(synthesisTurn.tokenUsage, synthesisTurn.model);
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

  const finalTokenUsage: EvaTokenUsage | null = hasAnyUsage
    ? {
        promptTokens: accPromptTokens,
        completionTokens: accCompletionTokens,
        totalTokens: accTotalTokens,
        model: latestModel,
        modelUsed: latestModel,
        estimatedCostUsd: Number(accCostUsd.toFixed(6)),
      }
    : null;

  return {
    content: finalAnswerText,
    structuredBlocks,
    toolCallsMeta,
    tokenUsage: finalTokenUsage,
    model: latestModel,
  };
}
