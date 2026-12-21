import { NextResponse } from "next/server";
import { z } from "zod";
import {
  EvaAuthError,
  TenantAccessError,
  resolveOwnerEvaContext,
  type TrustedContext,
} from "@/eva/security/contextGuard";
import { checkEvaRateLimitPersistent } from "@/eva/rateLimit";
import {
  cancelBulkJob,
  getBulkJobProgress,
  processNextBulkJobChunk,
} from "@/eva/executor/bulkJobExecutor";

const uuidSchema = z.string().uuid();

export interface EvaJobsHandlerDeps {
  resolveContext?: (request: Request) => Promise<TrustedContext>;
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

export async function handleEvaJobGet(
  request: Request,
  jobId: string,
  deps?: EvaJobsHandlerDeps
): Promise<Response> {
  let ctx: TrustedContext;
  try {
    ctx = await (deps?.resolveContext ?? resolveOwnerEvaContext)(request);
  } catch (err) {
    return authErrorResponse(err);
  }

  if (!uuidSchema.safeParse(jobId).success) {
    return NextResponse.json({ error: "Invalid jobId." }, { status: 400 });
  }

  const progress = await getBulkJobProgress(jobId, ctx);
  if (!progress) {
    return NextResponse.json({ error: "Bulk job not found." }, { status: 404 });
  }
  return NextResponse.json(progress);
}

export async function handleEvaJobTickPost(
  request: Request,
  jobId: string,
  deps?: EvaJobsHandlerDeps
): Promise<Response> {
  let ctx: TrustedContext;
  try {
    ctx = await (deps?.resolveContext ?? resolveOwnerEvaContext)(request);
  } catch (err) {
    return authErrorResponse(err);
  }

  const rate = await checkEvaRateLimitPersistent({
    scope: "bulk_tick",
    ownerUserId: ctx.ownerUserId,
    organizationId: ctx.organizationId,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Too many bulk job ticks. Please wait ${rate.retryAfterSeconds}s.`,
        code: "RATE_LIMITED",
      },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  if (!uuidSchema.safeParse(jobId).success) {
    return NextResponse.json({ error: "Invalid jobId." }, { status: 400 });
  }

  const progress = await processNextBulkJobChunk(jobId, ctx);
  if (!progress) {
    return NextResponse.json({ error: "Bulk job not found." }, { status: 404 });
  }
  return NextResponse.json(progress);
}

export async function handleEvaJobCancelPost(
  request: Request,
  jobId: string,
  deps?: EvaJobsHandlerDeps
): Promise<Response> {
  let ctx: TrustedContext;
  try {
    ctx = await (deps?.resolveContext ?? resolveOwnerEvaContext)(request);
  } catch (err) {
    return authErrorResponse(err);
  }

  if (!uuidSchema.safeParse(jobId).success) {
    return NextResponse.json({ error: "Invalid jobId." }, { status: 400 });
  }

  const progress = await cancelBulkJob(jobId, ctx);
  if (!progress) {
    return NextResponse.json({ error: "Bulk job not found." }, { status: 404 });
  }
  return NextResponse.json(progress);
}
