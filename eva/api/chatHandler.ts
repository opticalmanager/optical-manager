import { NextResponse } from "next/server";
import { z } from "zod";
import {
  EvaAuthError,
  TenantAccessError,
  resolveOwnerEvaContext,
  type TrustedContext,
} from "@/eva/security/contextGuard";
import {
  appendEvaMessage,
  createEvaConversation,
  getEvaConversationById,
  listEvaMessages,
} from "@/eva/repositories/evaStorage";
import { runEvaTurn } from "@/eva/orchestrator/runEvaTurn";
import { checkEvaRateLimit } from "@/eva/rateLimit";
import type { EvaLlmProvider } from "@/eva/llm/provider";
import type { OrgDirectoryLoader } from "@/eva/orchestrator/systemPrompt";
import type { EvaAnyToolDefinition } from "@/eva/tools/types";
import type { EvaAuditWriter } from "@/eva/tools";
import type { WriteToolRegistry } from "@/eva/tools/writes";
import type { CommitEngineDeps } from "@/eva/executor/commitEngine";
import type { EvaMessage, EvaPendingAction } from "@/db/schema";

const chatBodySchema = z
  .object({
    conversationId: z.string().uuid().optional(),
    message: z.string().trim().min(1, "Message is required.").max(4000),
    shopScopeId: z.string().uuid().nullable().optional(),
  })
  .strict();

function deriveConversationTitle(firstMessage: string): string {
  const clean = firstMessage.replace(/\s+/g, " ").trim();
  if (clean.length <= 60) return clean || "New Eva Chat";
  return `${clean.slice(0, 57).trim()}...`;
}

function encodeSseEvent(event: string, payload: unknown): Uint8Array {
  const encoder = new TextEncoder();
  return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
}

export interface EvaChatHandlerDeps {
  resolveContext?: (request: Request) => Promise<TrustedContext>;
  provider?: EvaLlmProvider;
  loadDirectory?: OrgDirectoryLoader;
  toolRegistryOverride?: Map<string, EvaAnyToolDefinition>;
  writeToolRegistryOverride?: WriteToolRegistry;
  commitDeps?: CommitEngineDeps;
  auditWriter?: EvaAuditWriter;
  bypassPersistence?: boolean;
  loadHistory?: () => Promise<EvaMessage[]>;
  loadPendingActions?: () => Promise<EvaPendingAction[]>;
}

export async function handleEvaChatPost(
  request: Request,
  deps?: EvaChatHandlerDeps
): Promise<Response> {
  let trustedContext: TrustedContext;
  try {
    trustedContext = await (deps?.resolveContext ?? resolveOwnerEvaContext)(
      request
    );
  } catch (err: unknown) {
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

  const rate = checkEvaRateLimit(trustedContext.ownerUserId);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Rate limit exceeded. Please wait ${rate.retryAfterSeconds}s before sending another message.`,
        code: "RATE_LIMITED",
      },
      {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfterSeconds) },
      }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body.", code: "INVALID_JSON" },
      { status: 400 }
    );
  }

  const parsedBody = chatBodySchema.safeParse(rawBody);
  if (!parsedBody.success) {
    const issue = parsedBody.error.issues[0];
    return NextResponse.json(
      {
        error: issue?.message || "Invalid chat request payload.",
        code: "INVALID_REQUEST",
      },
      { status: 400 }
    );
  }

  const { conversationId: reqConversationId, message, shopScopeId } = parsedBody.data;
  const scope = {
    organizationId: trustedContext.organizationId,
    ownerUserId: trustedContext.ownerUserId,
  };

  let activeConversationId = reqConversationId || "";
  let conversationTitle = deriveConversationTitle(message);
  let activeShopScopeId: string | null = shopScopeId ?? null;
  let isNewConversation = false;

  if (!deps?.bypassPersistence) {
    try {
      if (reqConversationId) {
        const existing = await getEvaConversationById({
          ...scope,
          conversationId: reqConversationId,
        });
        if (!existing) {
          return NextResponse.json(
            { error: "Conversation not found.", code: "NOT_FOUND" },
            { status: 404 }
          );
        }
        activeConversationId = existing.id;
        conversationTitle = existing.title;
        activeShopScopeId =
          shopScopeId !== undefined ? shopScopeId : existing.shopScopeId;
      } else {
        const created = await createEvaConversation({
          ...scope,
          title: conversationTitle,
          shopScopeId: shopScopeId ?? null,
        });
        activeConversationId = created.id;
        conversationTitle = created.title;
        activeShopScopeId = created.shopScopeId;
        isNewConversation = true;
      }

      await appendEvaMessage({
        ...scope,
        conversationId: activeConversationId,
        role: "user",
        content: message,
      });
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message.includes("shopScopeId")
          ? err.message
          : "Unable to initialize Eva conversation.";
      return NextResponse.json(
        { error: msg, code: "CONVERSATION_ERROR" },
        { status: 400 }
      );
    }
  } else {
    activeConversationId = reqConversationId || "00000000-0000-4000-8000-000000000001";
    isNewConversation = !reqConversationId;
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, payload: unknown) => {
        controller.enqueue(encodeSseEvent(event, payload));
      };

      try {
        send("meta", {
          conversationId: activeConversationId,
          title: conversationTitle,
          isNewConversation,
        });

        const turnOutput = await runEvaTurn({
          trustedContext,
          conversationId: activeConversationId,
          userMessage: message,
          shopScopeId: activeShopScopeId,
          provider: deps?.provider,
          loadDirectory: deps?.loadDirectory,
          toolRegistryOverride: deps?.toolRegistryOverride,
          writeToolRegistryOverride: deps?.writeToolRegistryOverride,
          commitDeps: deps?.commitDeps,
          auditWriter: deps?.auditWriter,
          loadHistory:
            deps?.loadHistory ??
            (deps?.bypassPersistence
              ? async () => []
              : () =>
                  listEvaMessages({
                    ...scope,
                    conversationId: activeConversationId,
                    limit: 100,
                  })),
          loadPendingActions:
            deps?.loadPendingActions ??
            (deps?.bypassPersistence ? async () => [] : undefined),
          callbacks: {
            onStatus: (statusMsg) => send("status", { message: statusMsg }),
            onStructuredBlock: (block) => send("structured_block", block),
            onPendingAction: (pending) => send("pending_action", pending),
            onActionReceipt: (receipt) => send("action_receipt", receipt),
            onDelta: (deltaText) => send("delta", { text: deltaText }),
          },
        });

        let savedMessageId = "mock-msg-id";
        if (!deps?.bypassPersistence) {
          const savedMsg = await appendEvaMessage({
            ...scope,
            conversationId: activeConversationId,
            role: "assistant",
            content: turnOutput.content,
            structuredBlocks:
              turnOutput.structuredBlocks.length > 0
                ? turnOutput.structuredBlocks
                : null,
            toolCallsMeta:
              turnOutput.toolCallsMeta.length > 0
                ? turnOutput.toolCallsMeta
                : null,
            tokenUsage: turnOutput.tokenUsage,
          });
          savedMessageId = savedMsg.id;
        }

        send("done", {
          messageId: savedMessageId,
          tokenUsage: turnOutput.tokenUsage,
        });
      } catch (err: unknown) {
        const isMissingKey =
          err instanceof Error && err.message === "EVA_LLM_NOT_CONFIGURED";
        send("error", {
          message: isMissingKey
            ? "Eva AI is not configured yet. Please add a Gemini API key in Owner Settings -> AI Settings or EVA_LLM_API_KEY."
            : "Eva encountered an error while analyzing your CRM data. Please try again.",
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
