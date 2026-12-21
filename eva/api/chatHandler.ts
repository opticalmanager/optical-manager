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
import {
  attachToConversationMessage,
  createAttachment,
  purgeExpiredAttachmentBlobs,
  type CreateAttachmentInput,
} from "@/eva/repositories/evaAttachments";
import {
  AttachmentValidationError,
  validateAttachmentBatch,
} from "@/eva/attachments/validator";
import { parseSpreadsheetBuffer } from "@/eva/attachments/spreadsheetParser";
import { runEvaTurn } from "@/eva/orchestrator/runEvaTurn";
import { checkEvaRateLimitPersistent } from "@/eva/rateLimit";
import type { EvaLlmProvider } from "@/eva/llm/provider";
import type { OrgDirectoryLoader } from "@/eva/orchestrator/systemPrompt";
import type { EvaAnyToolDefinition } from "@/eva/tools/types";
import type { EvaAuditWriter } from "@/eva/tools";
import type { WriteToolRegistry } from "@/eva/tools/writes";
import type { CommitEngineDeps } from "@/eva/executor/commitEngine";
import type {
  EvaAttachment,
  EvaMessage,
  EvaPendingAction,
  EvaStructuredBlock,
} from "@/db/schema";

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
  attachmentCreator?: (input: CreateAttachmentInput) => Promise<EvaAttachment>;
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

  const rate = await checkEvaRateLimitPersistent({
    scope: "chat",
    ownerUserId: trustedContext.ownerUserId,
    organizationId: trustedContext.organizationId,
  });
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

  const contentType = (request.headers.get("content-type") || "").toLowerCase();
  let reqConversationId: string | undefined;
  let message = "";
  let shopScopeId: string | null | undefined;
  const rawUploadedFiles: Array<{
    fileName: string;
    mimeType?: string | null;
    buffer: Buffer;
  }> = [];

  if (contentType.includes("multipart/form-data")) {
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json(
        { error: "Invalid multipart/form-data payload.", code: "INVALID_FORM_DATA" },
        { status: 400 }
      );
    }

    const rawConvId = formData.get("conversationId");
    const rawMsg = formData.get("message");
    const rawScope = formData.get("shopScopeId");

    reqConversationId =
      typeof rawConvId === "string" && rawConvId.trim()
        ? rawConvId.trim()
        : undefined;
    shopScopeId =
      typeof rawScope === "string" && rawScope.trim()
        ? rawScope.trim()
        : undefined;

    const fileEntries = [
      ...formData.getAll("files"),
      ...formData.getAll("files[]"),
      ...formData.getAll("file"),
    ].filter((v): v is File => typeof File !== "undefined" && v instanceof File);

    for (const file of fileEntries) {
      const ab = await file.arrayBuffer();
      rawUploadedFiles.push({
        fileName: file.name || "attachment",
        mimeType: file.type || null,
        buffer: Buffer.from(ab),
      });
    }

    const textMsg = typeof rawMsg === "string" ? rawMsg.trim() : "";
    message =
      textMsg ||
      (rawUploadedFiles.length > 0
        ? `Please inspect the attached file${rawUploadedFiles.length > 1 ? "s" : ""}.`
        : "");

    const parsedMeta = chatBodySchema.safeParse({
      ...(reqConversationId ? { conversationId: reqConversationId } : {}),
      message,
      ...(shopScopeId !== undefined ? { shopScopeId } : {}),
    });
    if (!parsedMeta.success) {
      return NextResponse.json(
        {
          error: parsedMeta.error.issues[0]?.message || "Invalid chat request.",
          code: "INVALID_REQUEST",
        },
        { status: 400 }
      );
    }
  } else {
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

    reqConversationId = parsedBody.data.conversationId;
    message = parsedBody.data.message;
    shopScopeId = parsedBody.data.shopScopeId;
  }

  const scope = {
    organizationId: trustedContext.organizationId,
    ownerUserId: trustedContext.ownerUserId,
  };

  // Validate & parse uploaded attachments before starting SSE stream
  const preparedAttachments: EvaAttachment[] = [];
  if (rawUploadedFiles.length > 0) {
    try {
      const validated = validateAttachmentBatch(rawUploadedFiles);
      for (const item of validated) {
        const parsedSheet =
          item.fileCategory === "spreadsheet"
            ? parseSpreadsheetBuffer(item.buffer, item.fileName)
            : null;
        const base64Str =
          item.fileCategory === "image" || item.fileCategory === "pdf"
            ? item.buffer.toString("base64")
            : null;

        if (!deps?.bypassPersistence || deps?.attachmentCreator) {
          const createFn = deps?.attachmentCreator ?? createAttachment;
          const savedAtt = await createFn({
            ...scope,
            conversationId: reqConversationId ?? null,
            fileName: item.fileName,
            mimeType: item.mimeType,
            fileCategory: item.fileCategory,
            sizeBytes: item.sizeBytes,
            ephemeralBase64: base64Str,
            parsedSpreadsheet: parsedSheet,
          });
          preparedAttachments.push(savedAtt);
        } else {
          preparedAttachments.push({
            id: crypto.randomUUID(),
            organizationId: scope.organizationId,
            ownerUserId: scope.ownerUserId,
            conversationId: reqConversationId ?? null,
            messageId: null,
            fileName: item.fileName,
            mimeType: item.mimeType,
            fileCategory: item.fileCategory,
            sizeBytes: item.sizeBytes,
            ephemeralBase64: base64Str,
            parsedSpreadsheet: parsedSheet,
            extractedBillCache: null,
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
            createdAt: new Date(),
          });
        }
      }
    } catch (err: unknown) {
      if (err instanceof AttachmentValidationError) {
        return NextResponse.json(
          { error: err.message, code: err.code },
          { status: err.statusCode }
        );
      }
      return NextResponse.json(
        { error: "Failed to process uploaded attachments.", code: "ATTACHMENT_ERROR" },
        { status: 400 }
      );
    }
  }

  let activeConversationId = reqConversationId || "";
  let conversationTitle = deriveConversationTitle(
    rawUploadedFiles.length > 0 && message.startsWith("Please inspect the attached")
      ? rawUploadedFiles[0].fileName
      : message
  );
  let activeShopScopeId: string | null = shopScopeId ?? null;
  let isNewConversation = false;

  const attachmentBlocks: EvaStructuredBlock[] =
    preparedAttachments.length > 0
      ? [
          {
            type: "callout",
            title: "Attached Files",
            data: {
              attachments: preparedAttachments.map((a) => ({
                id: a.id,
                fileName: a.fileName,
                mimeType: a.mimeType,
                fileCategory: a.fileCategory,
                sizeBytes: a.sizeBytes,
                sheetSummary: a.parsedSpreadsheet
                  ? `${a.parsedSpreadsheet.sheets[0]?.totalRows ?? 0} rows`
                  : undefined,
              })),
            },
          },
        ]
      : [];

  if (!deps?.bypassPersistence) {
    // Non-blocking cleanup of expired attachment blobs
    void purgeExpiredAttachmentBlobs(scope).catch(() => {});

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

      const savedUserMsg = await appendEvaMessage({
        ...scope,
        conversationId: activeConversationId,
        role: "user",
        content: message,
        structuredBlocks: attachmentBlocks.length > 0 ? attachmentBlocks : null,
        attachmentIds:
          preparedAttachments.length > 0
            ? preparedAttachments.map((a) => a.id)
            : null,
      });

      if (preparedAttachments.length > 0) {
        await attachToConversationMessage({
          ...scope,
          attachmentIds: preparedAttachments.map((a) => a.id),
          conversationId: activeConversationId,
          messageId: savedUserMsg.id,
        });
      }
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
    activeConversationId =
      reqConversationId || "00000000-0000-4000-8000-000000000001";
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
          attachments: preparedAttachments.map((a) => ({
            id: a.id,
            fileName: a.fileName,
            fileCategory: a.fileCategory,
            sizeBytes: a.sizeBytes,
          })),
        });

        const turnOutput = await runEvaTurn({
          trustedContext,
          conversationId: activeConversationId,
          userMessage: message,
          shopScopeId: activeShopScopeId,
          currentAttachments: preparedAttachments,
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
