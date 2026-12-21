import { NextResponse } from "next/server";
import { z } from "zod";
import {
  EvaAuthError,
  TenantAccessError,
  resolveOwnerEvaContext,
  type TrustedContext,
} from "@/eva/security/contextGuard";
import {
  expireStaleActions,
  listPendingActionsForConversation,
} from "@/eva/repositories/evaStorage";
import { checkEvaRateLimitPersistent } from "@/eva/rateLimit";
import {
  executeApprovedAction,
  rejectPendingAction,
  revertTier1Action,
  type CommitEngineDeps,
} from "@/eva/executor/commitEngine";

const uuidSchema = z.string().uuid();

const confirmBodySchema = z
  .object({
    overrides: z.record(z.unknown()).optional(),
  })
  .strict();

const rejectBodySchema = z
  .object({
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export interface EvaActionsHandlerDeps extends CommitEngineDeps {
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

export async function handleEvaActionsListGet(
  request: Request,
  deps?: EvaActionsHandlerDeps
): Promise<Response> {
  let ctx: TrustedContext;
  try {
    ctx = await (deps?.resolveContext ?? resolveOwnerEvaContext)(request);
  } catch (err) {
    return authErrorResponse(err);
  }

  const { searchParams } = new URL(request.url);
  const conversationId = searchParams.get("conversationId") || "";
  if (!uuidSchema.safeParse(conversationId).success) {
    return NextResponse.json(
      { error: "Valid conversationId query parameter is required." },
      { status: 400 }
    );
  }

  try {
    await expireStaleActions({
      organizationId: ctx.organizationId,
      ownerUserId: ctx.ownerUserId,
    });
    const actions = await listPendingActionsForConversation({
      organizationId: ctx.organizationId,
      ownerUserId: ctx.ownerUserId,
      conversationId,
    });
    return NextResponse.json({ actions });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unable to load actions.";
    return NextResponse.json({ error: msg }, { status: 404 });
  }
}

export async function handleEvaActionConfirmPost(
  request: Request,
  actionId: string,
  deps?: EvaActionsHandlerDeps
): Promise<Response> {
  let ctx: TrustedContext;
  try {
    ctx = await (deps?.resolveContext ?? resolveOwnerEvaContext)(request);
  } catch (err) {
    return authErrorResponse(err);
  }

  const rate = await checkEvaRateLimitPersistent({
    scope: "actions_mutate",
    ownerUserId: ctx.ownerUserId,
    organizationId: ctx.organizationId,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Too many action requests. Please wait ${rate.retryAfterSeconds}s.`,
        code: "RATE_LIMITED",
      },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  if (!uuidSchema.safeParse(actionId).success) {
    return NextResponse.json({ error: "Invalid action ID." }, { status: 400 });
  }

  const rawBody = await request.json().catch(() => ({}));
  const parsed = confirmBodySchema.safeParse(rawBody ?? {});
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid confirmation payload." },
      { status: 422 }
    );
  }

  const result = await executeApprovedAction(
    actionId,
    ctx,
    parsed.data.overrides,
    deps
  );

  return NextResponse.json(result, { status: result.statusCode });
}

export async function handleEvaActionRejectPost(
  request: Request,
  actionId: string,
  deps?: EvaActionsHandlerDeps
): Promise<Response> {
  let ctx: TrustedContext;
  try {
    ctx = await (deps?.resolveContext ?? resolveOwnerEvaContext)(request);
  } catch (err) {
    return authErrorResponse(err);
  }

  const rate = await checkEvaRateLimitPersistent({
    scope: "actions_mutate",
    ownerUserId: ctx.ownerUserId,
    organizationId: ctx.organizationId,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Too many action requests. Please wait ${rate.retryAfterSeconds}s.`,
        code: "RATE_LIMITED",
      },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  if (!uuidSchema.safeParse(actionId).success) {
    return NextResponse.json({ error: "Invalid action ID." }, { status: 400 });
  }

  const rawBody = await request.json().catch(() => ({}));
  const parsed = rejectBodySchema.safeParse(rawBody ?? {});
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid rejection payload." },
      { status: 422 }
    );
  }

  const result = await rejectPendingAction(actionId, ctx, parsed.data.reason);
  return NextResponse.json(result, { status: result.statusCode });
}

export async function handleEvaActionRevertPost(
  request: Request,
  actionId: string,
  deps?: EvaActionsHandlerDeps
): Promise<Response> {
  let ctx: TrustedContext;
  try {
    ctx = await (deps?.resolveContext ?? resolveOwnerEvaContext)(request);
  } catch (err) {
    return authErrorResponse(err);
  }

  const rate = await checkEvaRateLimitPersistent({
    scope: "actions_mutate",
    ownerUserId: ctx.ownerUserId,
    organizationId: ctx.organizationId,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Too many action requests. Please wait ${rate.retryAfterSeconds}s.`,
        code: "RATE_LIMITED",
      },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  if (!uuidSchema.safeParse(actionId).success) {
    return NextResponse.json({ error: "Invalid action ID." }, { status: 400 });
  }

  const result = await revertTier1Action(actionId, ctx, deps);
  return NextResponse.json(result, { status: result.statusCode });
}
