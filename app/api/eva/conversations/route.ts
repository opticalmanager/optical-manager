import { NextResponse } from "next/server";
import {
  EvaAuthError,
  TenantAccessError,
  resolveOwnerEvaContext,
} from "@/eva/security/contextGuard";
import { listEvaConversations } from "@/eva/repositories/evaStorage";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const ctx = await resolveOwnerEvaContext(request);
    const { searchParams } = new URL(request.url);
    const rawLimit = Number(searchParams.get("limit") || "30");
    const limit = Number.isFinite(rawLimit)
      ? Math.min(Math.max(Math.floor(rawLimit), 1), 100)
      : 30;
    const includeArchived = searchParams.get("includeArchived") === "true";

    const conversations = await listEvaConversations({
      organizationId: ctx.organizationId,
      ownerUserId: ctx.ownerUserId,
      includeArchived,
      limit,
    });

    return NextResponse.json({ conversations });
  } catch (err: unknown) {
    if (err instanceof EvaAuthError || err instanceof TenantAccessError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: "Unable to load Eva conversations." },
      { status: 500 }
    );
  }
}
