import { NextResponse } from "next/server";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import {
  evaAuditLogs,
  evaBulkJobs,
  evaConversations,
  evaMessages,
  type EvaAuditActionType,
} from "@/db/schema";
import {
  EvaAuthError,
  TenantAccessError,
  resolveOwnerEvaContext,
  type TrustedContext,
} from "@/eva/security/contextGuard";

export interface EvaTelemetryHandlerDeps {
  resolveContext?: (request: Request) => Promise<TrustedContext>;
}

const WRITE_ACTION_TYPES: EvaAuditActionType[] = [
  "write_auto",
  "write_confirmed",
  "write_rejected",
  "write_reverted",
  "blocked_delete",
];

function authErrorResponse(err: unknown) {
  if (err instanceof EvaAuthError || err instanceof TenantAccessError) {
    return NextResponse.json(
      { error: err.message, code: err.code },
      { status: err.statusCode }
    );
  }
  return NextResponse.json(
    { error: "Forbidden: Owner access required.", code: "EVA_FORBIDDEN" },
    { status: 403 }
  );
}

export async function handleEvaTelemetryGet(
  request: Request,
  deps?: EvaTelemetryHandlerDeps
): Promise<Response> {
  let ctx: TrustedContext;
  try {
    ctx = await (deps?.resolveContext ?? resolveOwnerEvaContext)(request);
  } catch (err) {
    return authErrorResponse(err);
  }

  const { searchParams } = new URL(request.url);
  const rawDays = Number(searchParams.get("days") || 30);
  const days = Number.isFinite(rawDays)
    ? Math.min(Math.max(Math.floor(rawDays), 1), 90)
    : 30;
  const rawLimit = Number(searchParams.get("limit") || 25);
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(Math.floor(rawLimit), 1), 50)
    : 25;
  const rawOffset = Number(searchParams.get("offset") || 0);
  const offset = Number.isFinite(rawOffset) ? Math.max(Math.floor(rawOffset), 0) : 0;
  const filter = (searchParams.get("filter") || "all").toLowerCase();

  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  const [
    convCountRows,
    msgAggRows,
    auditAggRows,
    blockedCountRows,
    writeAuditRows,
    bulkJobRows,
  ] = await Promise.all([
    db
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(evaConversations)
      .where(
        and(
          eq(evaConversations.organizationId, ctx.organizationId),
          gte(evaConversations.createdAt, since)
        )
      ),
    db
      .select({
        totalMessages: sql<number>`COUNT(*)::int`,
        promptTokens: sql<number>`COALESCE(SUM(COALESCE((${evaMessages.tokenUsage}->>'promptTokens')::numeric, 0)), 0)::bigint`,
        completionTokens: sql<number>`COALESCE(SUM(COALESCE((${evaMessages.tokenUsage}->>'completionTokens')::numeric, 0)), 0)::bigint`,
        totalTokens: sql<number>`COALESCE(SUM(COALESCE((${evaMessages.tokenUsage}->>'totalTokens')::numeric, 0)), 0)::bigint`,
        estimatedCostUsd: sql<number>`COALESCE(SUM(COALESCE((${evaMessages.tokenUsage}->>'estimatedCostUsd')::numeric, 0)), 0)::double precision`,
      })
      .from(evaMessages)
      .where(
        and(
          eq(evaMessages.organizationId, ctx.organizationId),
          gte(evaMessages.createdAt, since)
        )
      ),
    db
      .select({
        totalCalls: sql<number>`COUNT(*)::int`,
        successCalls: sql<number>`COUNT(*) FILTER (WHERE ${evaAuditLogs.status} = 'success')::int`,
        errorCalls: sql<number>`COUNT(*) FILTER (WHERE ${evaAuditLogs.status} = 'error')::int`,
        deniedCalls: sql<number>`COUNT(*) FILTER (WHERE ${evaAuditLogs.status} = 'denied')::int`,
        avgLatencyMs: sql<number>`COALESCE(AVG(${evaAuditLogs.executionMs}), 0)::int`,
        approvedCount: sql<number>`COUNT(*) FILTER (WHERE ${evaAuditLogs.actionType} = 'write_confirmed')::int`,
        rejectedCount: sql<number>`COUNT(*) FILTER (WHERE ${evaAuditLogs.actionType} = 'write_rejected')::int`,
      })
      .from(evaAuditLogs)
      .where(
        and(
          eq(evaAuditLogs.organizationId, ctx.organizationId),
          gte(evaAuditLogs.createdAt, since)
        )
      ),
    db
      .select({
        count: sql<number>`COUNT(*)::int`,
      })
      .from(evaAuditLogs)
      .where(
        and(
          eq(evaAuditLogs.organizationId, ctx.organizationId),
          gte(evaAuditLogs.createdAt, since),
          sql`(${evaAuditLogs.status} = 'denied' OR ${evaAuditLogs.actionType} = 'blocked_delete')`
        )
      ),
    filter === "bulk_jobs"
      ? Promise.resolve([])
      : db
          .select({
            id: evaAuditLogs.id,
            toolName: evaAuditLogs.toolName,
            actionType: evaAuditLogs.actionType,
            status: evaAuditLogs.status,
            sanitizedArgs: evaAuditLogs.sanitizedArgs,
            beforeSnapshot: evaAuditLogs.beforeSnapshot,
            afterSnapshot: evaAuditLogs.afterSnapshot,
            ownerEditedBeforeConfirm: evaAuditLogs.ownerEditedBeforeConfirm,
            executionMs: evaAuditLogs.executionMs,
            errorCode: evaAuditLogs.errorCode,
            createdAt: evaAuditLogs.createdAt,
          })
          .from(evaAuditLogs)
          .where(
            and(
              eq(evaAuditLogs.organizationId, ctx.organizationId),
              gte(evaAuditLogs.createdAt, since),
              filter === "write_auto"
                ? eq(evaAuditLogs.actionType, "write_auto")
                : filter === "write_confirmed"
                  ? eq(evaAuditLogs.actionType, "write_confirmed")
                  : filter === "write_rejected"
                    ? eq(evaAuditLogs.actionType, "write_rejected")
                    : filter === "write_reverted"
                      ? eq(evaAuditLogs.actionType, "write_reverted")
                      : inArray(evaAuditLogs.actionType, WRITE_ACTION_TYPES)
            )
          )
          .orderBy(desc(evaAuditLogs.createdAt))
          .limit(limit)
          .offset(offset),
    filter === "all" || filter === "bulk_jobs"
      ? db
          .select({
            id: evaBulkJobs.id,
            jobType: evaBulkJobs.jobType,
            status: evaBulkJobs.status,
            totalItems: evaBulkJobs.totalItems,
            processedItems: evaBulkJobs.processedItems,
            succeededItems: evaBulkJobs.succeededItems,
            failedItems: evaBulkJobs.failedItems,
            summaryMeta: evaBulkJobs.summaryMeta,
            createdAt: evaBulkJobs.createdAt,
            completedAt: evaBulkJobs.completedAt,
          })
          .from(evaBulkJobs)
          .where(
            and(
              eq(evaBulkJobs.organizationId, ctx.organizationId),
              gte(evaBulkJobs.createdAt, since)
            )
          )
          .orderBy(desc(evaBulkJobs.createdAt))
          .limit(filter === "bulk_jobs" ? limit : 10)
          .offset(filter === "bulk_jobs" ? offset : 0)
      : Promise.resolve([]),
  ]);

  const msgAgg = msgAggRows[0];
  const auditAgg = auditAggRows[0];
  const totalCalls = Number(auditAgg?.totalCalls ?? 0);
  const successCalls = Number(auditAgg?.successCalls ?? 0);
  const errorCalls = Number(auditAgg?.errorCalls ?? 0);
  const approvedCount = Number(auditAgg?.approvedCount ?? 0);
  const rejectedCount = Number(auditAgg?.rejectedCount ?? 0);
  const decisionTotal = approvedCount + rejectedCount;

  const auditItems = [
    ...writeAuditRows.map((r) => ({
      id: r.id,
      entryType: "audit" as const,
      toolName: r.toolName,
      actionType: r.actionType || "read",
      status: r.status,
      ownerEditedBeforeConfirm: r.ownerEditedBeforeConfirm,
      executionMs: r.executionMs,
      beforeSnapshot: r.beforeSnapshot,
      afterSnapshot: r.afterSnapshot,
      sanitizedArgs: r.sanitizedArgs,
      errorCode: r.errorCode,
      createdAt: r.createdAt.toISOString(),
    })),
    ...bulkJobRows.map((j) => ({
      id: j.id,
      entryType: "bulk_job" as const,
      toolName: j.jobType,
      actionType: "bulk_job",
      status: j.status,
      ownerEditedBeforeConfirm: false,
      executionMs: 0,
      beforeSnapshot: null,
      afterSnapshot: {
        totalItems: j.totalItems,
        processedItems: j.processedItems,
        succeededItems: j.succeededItems,
        failedItems: j.failedItems,
        ...(j.summaryMeta && typeof j.summaryMeta === "object"
          ? j.summaryMeta
          : {}),
      },
      sanitizedArgs: {},
      errorCode: null,
      createdAt: j.createdAt.toISOString(),
    })),
  ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  return NextResponse.json({
    days,
    usageSummary: {
      totalConversations: Number(convCountRows[0]?.count ?? 0),
      totalMessages: Number(msgAgg?.totalMessages ?? 0),
      promptTokens: Number(msgAgg?.promptTokens ?? 0),
      completionTokens: Number(msgAgg?.completionTokens ?? 0),
      totalTokens: Number(msgAgg?.totalTokens ?? 0),
      estimatedCostUsd: Number(Number(msgAgg?.estimatedCostUsd ?? 0).toFixed(4)),
      totalToolCalls: totalCalls,
      avgToolLatencyMs: Number(auditAgg?.avgLatencyMs ?? 0),
      successRatePct:
        totalCalls > 0 ? Number(((successCalls / totalCalls) * 100).toFixed(1)) : 100,
      errorRatePct:
        totalCalls > 0 ? Number(((errorCalls / totalCalls) * 100).toFixed(1)) : 0,
      approvalRatePct:
        decisionTotal > 0
          ? Number(((approvedCount / decisionTotal) * 100).toFixed(1))
          : 100,
      blockedActionsCount: Number(blockedCountRows[0]?.count ?? 0),
    },
    auditFeed: auditItems,
    pagination: {
      limit,
      offset,
      returned: auditItems.length,
    },
  });
}
