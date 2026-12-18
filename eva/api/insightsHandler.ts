import { NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import {
  evaBriefingPreferences,
  evaInsights,
  organizations,
  type EvaInsightSeverity,
} from "@/db/schema";
import {
  EvaAuthError,
  TenantAccessError,
  resolveOwnerEvaContext,
  type TrustedContext,
} from "@/eva/security/contextGuard";
import { runOrganizationAnomalyScan } from "@/eva/insights/anomalyEngine";
import {
  dispatchDailyBriefingForOrg,
  getOrCreateBriefingPreferences,
  updateBriefingPreferences,
} from "@/eva/insights/briefingDispatcher";

const uuidSchema = z.string().uuid();
const REFRESH_COOLDOWN_MS = 5 * 60 * 1000;
const refreshTimestamps = new Map<string, number>();

export interface EvaInsightsHandlerDeps {
  resolveContext?: (request: Request) => Promise<TrustedContext>;
  cronSecret?: string;
}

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

export async function handleEvaInsightsGet(
  request: Request,
  deps?: EvaInsightsHandlerDeps
): Promise<Response> {
  let ctx: TrustedContext;
  try {
    ctx = await (deps?.resolveContext ?? resolveOwnerEvaContext)(request);
  } catch (err) {
    return authErrorResponse(err);
  }

  const { searchParams } = new URL(request.url);
  const shopId = searchParams.get("shopId");
  const severity = searchParams.get("severity") as EvaInsightSeverity | null;

  const conditions = [
    eq(evaInsights.organizationId, ctx.organizationId),
    eq(evaInsights.status, "active"),
  ];
  if (shopId && uuidSchema.safeParse(shopId).success) {
    conditions.push(eq(evaInsights.shopId, shopId));
  }
  if (severity && ["info", "warning", "critical"].includes(severity)) {
    conditions.push(eq(evaInsights.severity, severity));
  }

  const rows = await db
    .select()
    .from(evaInsights)
    .where(and(...conditions))
    .orderBy(desc(evaInsights.createdAt))
    .limit(50);

  const latestBriefing =
    rows.find((r) => r.insightType === "daily_briefing") ?? null;

  return NextResponse.json({
    insights: rows,
    latestBriefing,
  });
}

export async function handleEvaInsightsRefreshPost(
  request: Request,
  deps?: EvaInsightsHandlerDeps
): Promise<Response> {
  let ctx: TrustedContext;
  try {
    ctx = await (deps?.resolveContext ?? resolveOwnerEvaContext)(request);
  } catch (err) {
    return authErrorResponse(err);
  }

  const nowMs = Date.now();
  const lastRun = refreshTimestamps.get(ctx.organizationId) ?? 0;
  if (nowMs - lastRun < REFRESH_COOLDOWN_MS) {
    const retryAfterSeconds = Math.ceil(
      (REFRESH_COOLDOWN_MS - (nowMs - lastRun)) / 1000
    );
    return NextResponse.json(
      {
        error: `Insights refresh is rate-limited. Please wait ${retryAfterSeconds}s.`,
        code: "REFRESH_RATE_LIMITED",
        retryAfterSeconds,
      },
      { status: 429 }
    );
  }

  refreshTimestamps.set(ctx.organizationId, nowMs);
  const scanRes = await runOrganizationAnomalyScan({
    organizationId: ctx.organizationId,
  });

  return NextResponse.json({
    ok: true,
    dateIso: scanRes.dateIso,
    insightsUpserted: scanRes.insightsUpserted,
    insights: scanRes.insights,
    briefingInsight: scanRes.briefingInsight,
  });
}

const patchInsightSchema = z
  .object({
    status: z.enum(["dismissed", "resolved"]),
  })
  .strict();

export async function handleEvaInsightPatch(
  request: Request,
  insightId: string,
  deps?: EvaInsightsHandlerDeps
): Promise<Response> {
  let ctx: TrustedContext;
  try {
    ctx = await (deps?.resolveContext ?? resolveOwnerEvaContext)(request);
  } catch (err) {
    return authErrorResponse(err);
  }

  if (!uuidSchema.safeParse(insightId).success) {
    return NextResponse.json({ error: "Invalid insight id." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = patchInsightSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid status." },
      { status: 400 }
    );
  }

  const [updated] = await db
    .update(evaInsights)
    .set({
      status: parsed.data.status,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(evaInsights.id, insightId),
        eq(evaInsights.organizationId, ctx.organizationId)
      )
    )
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Insight not found." }, { status: 404 });
  }

  return NextResponse.json({ insight: updated });
}

export async function handleEvaPreferencesGet(
  request: Request,
  deps?: EvaInsightsHandlerDeps
): Promise<Response> {
  let ctx: TrustedContext;
  try {
    ctx = await (deps?.resolveContext ?? resolveOwnerEvaContext)(request);
  } catch (err) {
    return authErrorResponse(err);
  }

  const preferences = await getOrCreateBriefingPreferences(
    ctx.organizationId,
    ctx.ownerUserId
  );
  return NextResponse.json({ preferences });
}

const putPreferencesSchema = z
  .object({
    enabled: z.boolean().optional(),
    deliverEmail: z.boolean().optional(),
    deliverWhatsapp: z.boolean().optional(),
    recipientEmail: z.string().trim().email().max(255).nullable().optional(),
    recipientPhone: z
      .string()
      .trim()
      .regex(/^[0-9+\-\s()]{7,20}$/)
      .nullable()
      .optional(),
    staleStockDays: z.number().int().min(7).max(365).optional(),
    dueAlertThreshold: z.number().int().min(0).max(10_000_000).optional(),
  })
  .strict();

export async function handleEvaPreferencesPut(
  request: Request,
  deps?: EvaInsightsHandlerDeps
): Promise<Response> {
  let ctx: TrustedContext;
  try {
    ctx = await (deps?.resolveContext ?? resolveOwnerEvaContext)(request);
  } catch (err) {
    return authErrorResponse(err);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = putPreferencesSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid preferences payload." },
      { status: 400 }
    );
  }

  const preferences = await updateBriefingPreferences({
    organizationId: ctx.organizationId,
    ownerUserId: ctx.ownerUserId,
    ...parsed.data,
  });

  return NextResponse.json({ preferences });
}

export async function handleEvaDailyBriefingCronPost(
  request: Request,
  deps?: EvaInsightsHandlerDeps
): Promise<Response> {
  const expectedSecret = (deps?.cronSecret ?? process.env.EVA_CRON_SECRET ?? "").trim();
  const authHeader = (request.headers.get("authorization") || "").trim();

  if (!expectedSecret || authHeader !== `Bearer ${expectedSecret}`) {
    return NextResponse.json(
      { error: "Unauthorized cron trigger.", code: "CRON_UNAUTHORIZED" },
      { status: 401 }
    );
  }

  const activeOrgs = await db
    .select({ id: organizations.id })
    .from(organizations)
    .limit(50);

  const results: Array<{
    organizationId: string;
    insightsUpserted: number;
    emailStatus?: string;
    whatsappStatus?: string;
  }> = [];

  for (const org of activeOrgs) {
    const [prefs] = await db
      .select({ enabled: evaBriefingPreferences.enabled })
      .from(evaBriefingPreferences)
      .where(eq(evaBriefingPreferences.organizationId, org.id))
      .limit(1);

    if (prefs && !prefs.enabled) {
      continue;
    }

    const scanRes = await runOrganizationAnomalyScan({
      organizationId: org.id,
    });

    let dispatchRes: { emailStatus?: string; whatsappStatus?: string } = {};
    if (scanRes.briefingInsight) {
      dispatchRes = await dispatchDailyBriefingForOrg({
        organizationId: org.id,
        briefing: scanRes.briefingInsight,
      });
    }

    results.push({
      organizationId: org.id,
      insightsUpserted: scanRes.insightsUpserted,
      ...dispatchRes,
    });
  }

  return NextResponse.json({
    ok: true,
    processedOrgs: results.length,
    results,
  });
}
