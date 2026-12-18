"use client";

import React, { useEffect, useRef } from "react";
import {
  AlertCircle,
  ArrowUp,
  Building2,
  FileSpreadsheet,
  FileText,
  Paperclip,
  Square,
  X,
} from "lucide-react";

export interface StagedEvaFile {
  id: string;
  file: File;
  category: "image" | "pdf" | "spreadsheet";
  previewUrl?: string;
}

export const MAX_EVA_FILES_PER_MESSAGE = 5;
const MAX_IMAGE_PDF_BYTES = 10 * 1024 * 1024;
const MAX_SPREADSHEET_BYTES = 5 * 1024 * 1024;

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function classifyClientFile(
  file: File
): "image" | "pdf" | "spreadsheet" | null {
  const mime = (file.type || "").toLowerCase();
  const ext = file.name.split(".").pop()?.toLowerCase() || "";

  if (
    ["image/jpeg", "image/jpg", "image/png", "image/webp", "image/heic", "image/heif"].includes(
      mime
    ) ||
    ["jpg", "jpeg", "png", "webp", "heic", "heif"].includes(ext)
  ) {
    return "image";
  }
  if (mime === "application/pdf" || ext === "pdf") {
    return "pdf";
  }
  if (
    [
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.ms-excel",
      "text/csv",
      "application/csv",
    ].includes(mime) ||
    ["xlsx", "xls", "csv"].includes(ext)
  ) {
    return "spreadsheet";
  }
  return null;
}

export function validateAndStageFiles(
  incoming: File[],
  existing: StagedEvaFile[]
): { accepted: StagedEvaFile[]; error: string | null } {
  if (incoming.length === 0) return { accepted: existing, error: null };

  const next = [...existing];
  for (const file of incoming) {
    if (next.length >= MAX_EVA_FILES_PER_MESSAGE) {
      return {
        accepted: next,
        error: `Maximum ${MAX_EVA_FILES_PER_MESSAGE} files allowed per message.`,
      };
    }

    const category = classifyClientFile(file);
    if (!category) {
      return {
        accepted: next,
        error: `"${file.name}" is not supported. Allowed: JPG, PNG, WEBP, HEIC, PDF, XLSX, XLS, CSV.`,
      };
    }

    const limit =
      category === "spreadsheet" ? MAX_SPREADSHEET_BYTES : MAX_IMAGE_PDF_BYTES;
    if (file.size > limit) {
      return {
        accepted: next,
        error: `"${file.name}" exceeds the ${category === "spreadsheet" ? "5 MB" : "10 MB"} size limit.`,
      };
    }

    const previewUrl =
      category === "image" ? URL.createObjectURL(file) : undefined;
    next.push({
      id: `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      file,
      category,
      previewUrl,
    });
  }

  return { accepted: next, error: null };
}

interface EvaComposerProps {
  inputText: string;
  onInputChange: (val: string) => void;
  stagedFiles: StagedEvaFile[];
  onAddFiles: (files: File[]) => void;
  onRemoveFile: (id: string) => void;
  fileError: string | null;
  onClearFileError: () => void;
  isStreaming: boolean;
  onSend: () => void;
  onStopGenerating: () => void;
  shopScopeLabel?: string;
}

export function EvaComposer({
  inputText,
  onInputChange,
  stagedFiles,
  onAddFiles,
  onRemoveFile,
  fileError,
  onClearFileError,
  isStreaming,
  onSend,
  onStopGenerating,
  shopScopeLabel = "All Shops",
}: EvaComposerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    return () => {
      for (const f of stagedFiles) {
        if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
      }
    };
    // Cleanup only on unmount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-grow textarea cleanly up to 160px (max-h-40)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [inputText]);

  const canSend =
    !isStreaming && (inputText.trim().length > 0 || stagedFiles.length > 0);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (canSend) onSend();
      }}
      className="px-3 sm:px-6 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-linear-to-t from-white via-white/95 to-transparent shrink-0"
    >
      <div className="max-w-3xl mx-auto space-y-1.5">
        <div className="rounded-2xl sm:rounded-3xl bg-white border border-slate-200/90 shadow-[0_6px_28px_rgba(15,23,42,0.06)] focus-within:border-indigo-400 focus-within:ring-2 focus-within:ring-indigo-500/15 focus-within:shadow-[0_8px_30px_rgba(99,102,241,0.12)] transition-all px-3 pt-2.5 pb-2 space-y-2">
          {/* Client-side File Validation Error */}
          {fileError && (
            <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-[11px] font-medium text-rose-700">
              <div className="flex items-center gap-1.5 min-w-0">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{fileError}</span>
              </div>
              <button
                type="button"
                onClick={onClearFileError}
                className="text-rose-500 hover:text-rose-700 cursor-pointer shrink-0"
                aria-label="Dismiss attachment error"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Pre-Send Staged Attachment Tray */}
          {stagedFiles.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {stagedFiles.map((item) => (
                <div
                  key={item.id}
                  className="group relative flex items-center gap-2 pl-1.5 pr-2 py-1 rounded-xl border border-slate-200 bg-slate-50 max-w-[230px]"
                >
                  {item.category === "image" && item.previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.previewUrl}
                      alt={item.file.name}
                      className="w-8 h-8 rounded-lg object-cover border border-slate-200 shrink-0"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
                      {item.category === "spreadsheet" ? (
                        <FileSpreadsheet className="w-4 h-4" />
                      ) : (
                        <FileText className="w-4 h-4" />
                      )}
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold text-slate-800 truncate">
                      {item.file.name}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      {formatFileSize(item.file.size)}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onRemoveFile(item.id)}
                    className="p-0.5 rounded-full text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0"
                    aria-label={`Remove ${item.file.name}`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Hidden File Input */}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".jpg,.jpeg,.png,.webp,.heic,.heif,.pdf,.xlsx,.xls,.csv,image/jpeg,image/png,image/webp,image/heic,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
            onChange={(e) => {
              const list = e.target.files ? Array.from(e.target.files) : [];
              if (list.length > 0) onAddFiles(list);
              e.target.value = "";
            }}
            className="hidden"
          />

          {/* Row 1: Auto-Growing Input */}
          <textarea
            ref={textareaRef}
            rows={1}
            value={inputText}
            onChange={(e) => onInputChange(e.target.value)}
            onPaste={(e) => {
              const pastedFiles: File[] = [];
              const items = e.clipboardData?.items;
              if (items) {
                for (let i = 0; i < items.length; i++) {
                  if (items[i].kind === "file") {
                    const f = items[i].getAsFile();
                    if (f) pastedFiles.push(f);
                  }
                }
              }
              if (pastedFiles.length > 0) {
                e.preventDefault();
                onAddFiles(pastedFiles);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if (canSend) onSend();
              }
            }}
            placeholder="Ask Eva anything, or attach a bill photo, Rx, PDF, or Excel sheet..."
            disabled={isStreaming}
            className="w-full max-h-40 overflow-y-auto eva-scrollbar resize-none bg-transparent px-1 py-1 text-[16px] sm:text-[14.5px] leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:opacity-60"
          />

          {/* Row 2: Compact Toolbar */}
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isStreaming}
                title="Attach bill photo, Rx, PDF, or Excel/CSV (max 5 files)"
                className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full border border-slate-200/80 bg-slate-50/80 hover:bg-indigo-50 hover:border-indigo-300 text-slate-600 hover:text-indigo-700 text-xs font-medium disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                aria-label="Attach documents or photos"
              >
                <Paperclip className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Attach</span>
              </button>

              <span
                title="Active branch scope"
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-slate-100/80 text-[11px] font-medium text-slate-600 truncate max-w-[160px]"
              >
                <Building2 className="w-3 h-3 text-slate-400 shrink-0" />
                <span className="truncate">{shopScopeLabel}</span>
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="hidden md:inline text-[11px] text-slate-400 select-none">
                Shift + Enter for new line
              </span>

              {isStreaming ? (
                <button
                  type="button"
                  onClick={onStopGenerating}
                  title="Stop generating"
                  aria-label="Stop generating"
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!canSend}
                  title="Send message"
                  aria-label="Send message"
                  className={`inline-flex items-center justify-center w-8 h-8 rounded-full transition-all ${
                    canSend
                      ? "bg-indigo-600 hover:bg-indigo-700 text-white shadow-2xs cursor-pointer"
                      : "bg-slate-100 text-slate-400 cursor-not-allowed"
                  }`}
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>

        <p className="text-center text-[11px] text-slate-400 leading-tight px-2">
          Eva checks live CRM data and asks before applying high-impact changes.
        </p>
      </div>
    </form>
  );
}
