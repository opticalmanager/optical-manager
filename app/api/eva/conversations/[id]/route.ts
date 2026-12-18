import { NextResponse } from "next/server";
import { z } from "zod";
import {
  EvaAuthError,
  TenantAccessError,
  resolveOwnerEvaContext,
} from "@/eva/security/contextGuard";
import {
  getEvaConversationById,
  listEvaMessages,
  updateEvaConversation,
} from "@/eva/repositories/evaStorage";

export const dynamic = "force-dynamic";

const uuidSchema = z.string().uuid();

const patchSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    isArchived: z.boolean().optional(),
    shopScopeId: z.string().uuid().nullable().optional(),
  })
  .strict();

function handleAuthError(err: unknown) {
  if (err instanceof EvaAuthError || err instanceof TenantAccessError) {
    return NextResponse.json(
      { error: err.message, code: err.code },
      { status: err.statusCode }
    );
  }
  return null;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await resolveOwnerEvaContext(request);
    const { id } = await context.params;
    if (!uuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: "Invalid conversation ID." }, { status: 400 });
    }

    const scope = {
      organizationId: ctx.organizationId,
      ownerUserId: ctx.ownerUserId,
    };

    const conversation = await getEvaConversationById({
      ...scope,
      conversationId: id,
    });
    if (!conversation) {
      return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
    }

    const messages = await listEvaMessages({
      ...scope,
      conversationId: id,
      limit: 200,
    });

    return NextResponse.json({ conversation, messages });
  } catch (err: unknown) {
    const authRes = handleAuthError(err);
    if (authRes) return authRes;
    return NextResponse.json(
      { error: "Unable to load conversation." },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await resolveOwnerEvaContext(request);
    const { id } = await context.params;
    if (!uuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: "Invalid conversation ID." }, { status: 400 });
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = patchSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid update payload." },
        { status: 400 }
      );
    }

    const updated = await updateEvaConversation({
      organizationId: ctx.organizationId,
      ownerUserId: ctx.ownerUserId,
      conversationId: id,
      ...parsed.data,
    });

    return NextResponse.json({ conversation: updated });
  } catch (err: unknown) {
    const authRes = handleAuthError(err);
    if (authRes) return authRes;
    if (err instanceof Error && err.message.includes("not found")) {
      return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
    }
    return NextResponse.json(
      { error: "Unable to update conversation." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await resolveOwnerEvaContext(request);
    const { id } = await context.params;
    if (!uuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: "Invalid conversation ID." }, { status: 400 });
    }

    const archived = await updateEvaConversation({
      organizationId: ctx.organizationId,
      ownerUserId: ctx.ownerUserId,
      conversationId: id,
      isArchived: true,
    });

    return NextResponse.json({ conversation: archived });
  } catch (err: unknown) {
    const authRes = handleAuthError(err);
    if (authRes) return authRes;
    if (err instanceof Error && err.message.includes("not found")) {
      return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
    }
    return NextResponse.json(
      { error: "Unable to archive conversation." },
      { status: 500 }
    );
  }
}
