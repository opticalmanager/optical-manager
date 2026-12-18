import {
  EvaAuthError,
  TenantAccessError,
  type TrustedContext,
} from "@/eva/security/contextGuard";
import {
  recordEvaAuditLog,
  type CreateEvaAuditLogInput,
} from "@/eva/repositories/evaStorage";
import type { EvaAnyToolDefinition, EvaToolResult } from "@/eva/tools/types";
import { listOrganizationShopsTool } from "@/eva/tools/listOrganizationShops";
import { getSalesSummaryTool } from "@/eva/tools/getSalesSummary";
import { getInventoryOverviewTool } from "@/eva/tools/getInventoryOverview";
import { searchOrdersTool } from "@/eva/tools/searchOrders";
import { getCustomerInsightsTool } from "@/eva/tools/getCustomerInsights";
import { compareShopsPerformanceTool } from "@/eva/tools/compareShopsPerformance";
import { getGstHsnReportTool } from "@/eva/tools/reads/getGstHsnReport";
import { getProfitMarginReportTool } from "@/eva/tools/reads/getProfitMarginReport";
import { getDeadStockAndAgingReportTool } from "@/eva/tools/reads/getDeadStockAndAgingReport";

export const EVA_TOOLS: EvaAnyToolDefinition[] = [
  listOrganizationShopsTool,
  getSalesSummaryTool,
  getInventoryOverviewTool,
  searchOrdersTool,
  getCustomerInsightsTool,
  compareShopsPerformanceTool,
  getGstHsnReportTool,
  getProfitMarginReportTool,
  getDeadStockAndAgingReportTool,
];

const TOOL_MAP = new Map<string, EvaAnyToolDefinition>(
  EVA_TOOLS.map((t) => [t.name, t])
);

export function getEvaTool(name: string): EvaAnyToolDefinition | undefined {
  return TOOL_MAP.get(name);
}

export function getEvaToolMetadataList() {
  return EVA_TOOLS.map((t) => ({
    name: t.name,
    domain: t.domain,
    description: t.description,
  }));
}

export type EvaAuditWriter = (input: CreateEvaAuditLogInput) => Promise<unknown>;

export type ExecuteToolWithAuditResult =
  | {
      ok: true;
      toolName: string;
      executionMs: number;
      result: EvaToolResult;
    }
  | {
      ok: false;
      toolName: string;
      executionMs: number;
      errorCode: string;
      errorMessage: string;
      statusCode: number;
    };

function sanitizeArgsForAudit(rawArgs: unknown): Record<string, unknown> {
  if (!rawArgs || typeof rawArgs !== "object" || Array.isArray(rawArgs)) {
    return {};
  }
  const copy: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(rawArgs as Record<string, unknown>)) {
    if (
      key.toLowerCase().includes("token") ||
      key.toLowerCase().includes("secret") ||
      key.toLowerCase().includes("password") ||
      key.toLowerCase().includes("apikey")
    ) {
      copy[key] = "[REDACTED]";
    } else {
      copy[key] = val;
    }
  }
  return copy;
}

/**
 * Validates tool input, injects server-side TrustedContext, executes the read-only tool,
 * and guarantees an entry is written to eva_audit_logs on success, denial, or failure.
 */
export async function executeToolWithAudit(
  toolName: string,
  rawArgs: unknown,
  trustedContext: TrustedContext,
  options?: {
    conversationId?: string | null;
    toolRegistryOverride?: Map<string, EvaAnyToolDefinition>;
    auditWriter?: EvaAuditWriter;
  }
): Promise<ExecuteToolWithAuditResult> {
  const startedAt = Date.now();
  const auditWriter = options?.auditWriter ?? recordEvaAuditLog;
  const registry = options?.toolRegistryOverride ?? TOOL_MAP;
  const sanitizedArgs = sanitizeArgsForAudit(rawArgs);

  const safeWriteAudit = async (
    status: "success" | "error" | "denied",
    rowCountReturned: number,
    executionMs: number,
    errorCode?: string | null
  ) => {
    try {
      await auditWriter({
        organizationId: trustedContext.organizationId,
        ownerUserId: trustedContext.ownerUserId,
        conversationId: options?.conversationId ?? null,
        toolName,
        sanitizedArgs,
        rowCountReturned,
        executionMs,
        status,
        errorCode: errorCode ?? null,
      });
    } catch {
      // Audit log failures must never crash tool response or leak internals
    }
  };

  const tool = registry.get(toolName);
  if (!tool) {
    const executionMs = Date.now() - startedAt;
    await safeWriteAudit("error", 0, executionMs, "UNKNOWN_TOOL");
    return {
      ok: false,
      toolName,
      executionMs,
      errorCode: "UNKNOWN_TOOL",
      errorMessage: `Unknown read-only tool: ${toolName}`,
      statusCode: 400,
    };
  }

  const parsed = tool.inputSchema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    const executionMs = Date.now() - startedAt;
    await safeWriteAudit("error", 0, executionMs, "INVALID_ARGUMENTS");
    const firstIssue = parsed.error.issues[0];
    return {
      ok: false,
      toolName,
      executionMs,
      errorCode: "INVALID_ARGUMENTS",
      errorMessage: firstIssue
        ? `Invalid tool arguments (${firstIssue.path.join(".") || "input"}): ${firstIssue.message}`
        : "Invalid tool arguments.",
      statusCode: 400,
    };
  }

  try {
    const result = await tool.execute(parsed.data as never, trustedContext);
    const executionMs = Date.now() - startedAt;
    const rowCountReturned = result.table?.rows.length ?? result.totalCount ?? 0;
    await safeWriteAudit("success", rowCountReturned, executionMs, null);
    return {
      ok: true,
      toolName,
      executionMs,
      result,
    };
  } catch (err: unknown) {
    const executionMs = Date.now() - startedAt;
    if (err instanceof TenantAccessError || err instanceof EvaAuthError) {
      await safeWriteAudit("denied", 0, executionMs, err.code);
      return {
        ok: false,
        toolName,
        executionMs,
        errorCode: err.code,
        errorMessage: err.message,
        statusCode: err.statusCode,
      };
    }

    await safeWriteAudit("error", 0, executionMs, "TOOL_EXECUTION_FAILED");
    return {
      ok: false,
      toolName,
      executionMs,
      errorCode: "TOOL_EXECUTION_FAILED",
      errorMessage: "Unable to query CRM data for this request.",
      statusCode: 500,
    };
  }
}
