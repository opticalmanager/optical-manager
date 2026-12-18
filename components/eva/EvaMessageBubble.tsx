"use client";

import React, { useState } from "react";
import {
  Check,
  Copy,
  Database,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  User,
} from "lucide-react";
import type { EvaPendingActionStatus } from "@/db/schema";
import { EvaAvatar } from "@/components/eva/EvaAvatar";
import { EvaMarkdown } from "@/components/eva/EvaMarkdown";
import { EvaStructuredBlocks } from "@/components/eva/EvaStructuredBlocks";
import { formatFileSize } from "@/components/eva/EvaComposer";
import type { EvaMessageItem } from "@/components/eva/types";

interface EvaMessageBubbleProps {
  message: EvaMessageItem;
  isStreaming?: boolean;
  actionStatusMap?: Record<string, EvaPendingActionStatus>;
  onFollowUpPrompt?: (prompt: string) => void;
  onActionStatusUpdated?: (actionId: string, nextStatus: EvaPendingActionStatus) => void;
}

export function EvaMessageBubble({
  message,
  isStreaming,
  actionStatusMap,
  onFollowUpPrompt,
  onActionStatusUpdated,
}: EvaMessageBubbleProps) {
  const isUser = message.role === "user";
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!message.content) return;
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  if (isUser) {
    const attachmentBlock = (message.structuredBlocks || []).find(
      (b) =>
        b.type === "callout" &&
        Array.isArray((b.data as { attachments?: unknown })?.attachments)
    );
    const attachments = (
      (attachmentBlock?.data as {
        attachments?: Array<{
          id?: string;
          fileName: string;
          mimeType?: string;
          fileCategory: "image" | "pdf" | "spreadsheet";
          sizeBytes?: number;
          sheetSummary?: string;
        }>;
      })?.attachments ?? []
    );

    return (
      <div className="max-w-3xl mx-auto w-full flex justify-end gap-2.5 eva-anim-fade-up">
        <div className="max-w-[85%] sm:max-w-[75%] flex flex-col items-end gap-1.5">
          {attachments.length > 0 && (
            <div className="flex flex-wrap justify-end gap-1.5">
              {attachments.map((att, idx) => (
                <span
                  key={att.id || `${att.fileName}-${idx}`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-medium text-slate-700"
                >
                  {att.fileCategory === "image" ? (
                    <ImageIcon className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                  ) : att.fileCategory === "spreadsheet" ? (
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  ) : (
                    <FileText className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                  )}
                  <span className="max-w-[160px] truncate font-semibold text-slate-800">
                    {att.fileName}
                  </span>
                  <span className="text-[10px] text-slate-400">
                    {att.sheetSummary
                      ? `${att.sheetSummary} · `
                      : ""}
                    {typeof att.sizeBytes === "number"
                      ? formatFileSize(att.sizeBytes)
                      : att.fileCategory.toUpperCase()}
                  </span>
                </span>
              ))}
            </div>
          )}
          <div className="rounded-2xl rounded-tr-sm bg-indigo-600 text-white px-4 py-2.5 shadow-xs">
            <p className="text-[14px] leading-relaxed whitespace-pre-wrap">
              {message.content}
            </p>
          </div>
        </div>
        <div className="w-7 h-7 rounded-full bg-slate-200/80 text-slate-700 flex items-center justify-center shrink-0 mt-0.5">
          <User className="w-3.5 h-3.5" />
        </div>
      </div>
    );
  }

  return (
    <div className="group max-w-4xl mx-auto w-full flex items-start gap-3 eva-anim-fade-up">
      <EvaAvatar
        size="sm"
        state={isStreaming ? "streaming" : "idle"}
        showAura={Boolean(isStreaming)}
        className="mt-0.5"
      />
      <div className="flex-1 min-w-0 space-y-2.5 pt-0.5">
        {message.toolCallsMeta && message.toolCallsMeta.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 max-w-3xl">
            {message.toolCallsMeta.map((tc, idx) => (
              <span
                key={idx}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100/90 text-slate-600 border border-slate-200/70"
              >
                <Database className="w-2.5 h-2.5 text-indigo-500" />
                <span>{tc.toolName}</span>
                <span className="text-slate-400">· {tc.executionMs}ms</span>
              </span>
            ))}
          </div>
        )}

        <div className="max-w-3xl">
          {message.content ? (
            <EvaMarkdown content={message.content} />
          ) : isStreaming ? (
            <span className="inline-block w-2 h-4 bg-indigo-500 animate-pulse rounded-xs" />
          ) : null}
        </div>

        <EvaStructuredBlocks
          blocks={message.structuredBlocks}
          actionStatusMap={actionStatusMap}
          onFollowUpPrompt={onFollowUpPrompt}
          onActionStatusUpdated={onActionStatusUpdated}
        />

        {message.content && !isStreaming && (
          <div className="flex items-center gap-2 pt-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity">
            <button
              type="button"
              onClick={() => void handleCopy()}
              title="Copy response"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3 h-3 text-emerald-600" />
                  <span className="text-emerald-700">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
