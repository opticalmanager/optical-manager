"use client";

import React, { useEffect, useRef, useSyncExternalStore } from "react";
import {
  AlertCircle,
  ArrowUp,
  Building2,
  FileSpreadsheet,
  FileText,
  Mic,
  Paperclip,
  Square,
  X,
} from "lucide-react";
import { EvaAvatar } from "@/components/eva/EvaAvatar";
import { EvaVoiceWaveform } from "@/components/eva/EvaVoiceWaveform";
import {
  useEvaVoiceDictation,
  type EvaVoiceState,
} from "@/components/eva/useEvaVoiceDictation";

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
  onSend: (overrideText?: string) => void;
  onStopGenerating: () => void;
  shopScopeLabel?: string;
  onVoiceStateChange?: (state: EvaVoiceState, audioLevel: number) => void;
}

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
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
  onVoiceStateChange,
}: EvaComposerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const autoSendVoice = useSyncExternalStore(
    (cb) => {
      window.addEventListener("storage", cb);
      window.addEventListener("eva:voice-autosend-change", cb);
      return () => {
        window.removeEventListener("storage", cb);
        window.removeEventListener("eva:voice-autosend-change", cb);
      };
    },
    () => {
      try {
        return localStorage.getItem("eva:voice-autosend") !== "false";
      } catch {
        return true;
      }
    },
    () => true
  );

  const toggleAutoSendVoice = () => {
    try {
      localStorage.setItem("eva:voice-autosend", String(!autoSendVoice));
      window.dispatchEvent(new Event("eva:voice-autosend-change"));
    } catch {
      // Ignore storage errors
    }
  };

  const {
    isSupported: isVoiceSupported,
    voiceState,
    elapsedSeconds,
    audioLevel,
    frequencyDataRef,
    voiceNotice,
    clearNotice,
    startRecording,
    stopAndTranscribe,
    cancelRecording,
  } = useEvaVoiceDictation({
    onTranscript: (transcript, forceSend) => {
      const trimmed = transcript.trim();
      if (!trimmed) return;
      const combined = inputText.trim()
        ? `${inputText.trimEnd()} ${trimmed}`
        : trimmed;

      if (forceSend || autoSendVoice) {
        onInputChange("");
        onSend(combined);
      } else {
        onInputChange(combined);
        window.setTimeout(() => {
          textareaRef.current?.focus();
        }, 20);
      }
    },
  });

  const onVoiceStateChangeRef = useRef(onVoiceStateChange);
  useEffect(() => {
    onVoiceStateChangeRef.current = onVoiceStateChange;
  });

  useEffect(() => {
    onVoiceStateChangeRef.current?.(voiceState, audioLevel);
  }, [voiceState, audioLevel]);

  useEffect(() => {
    if (voiceState !== "recording") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        cancelRecording();
      } else if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        stopAndTranscribe(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [voiceState, cancelRecording, stopAndTranscribe]);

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

  const isRecording = voiceState === "recording";
  const isTranscribing = voiceState === "transcribing";
  const isRequestingMic = voiceState === "requesting_permission";

  const canSend =
    !isStreaming &&
    !isRecording &&
    !isTranscribing &&
    (inputText.trim().length > 0 || stagedFiles.length > 0);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (canSend) onSend();
      }}
      className="px-3 sm:px-6 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-linear-to-t from-white via-white/95 to-transparent shrink-0"
    >
      <div className="max-w-3xl mx-auto space-y-1.5">
        <div
          className={`rounded-2xl sm:rounded-3xl bg-white border transition-all px-3 pt-2.5 pb-2 space-y-2 ${
            isRecording
              ? "border-sky-400/90 ring-2 ring-indigo-500/20 shadow-[0_8px_32px_rgba(56,189,248,0.18)]"
              : "border-slate-200/90 shadow-[0_6px_28px_rgba(15,23,42,0.06)] focus-within:border-indigo-400 focus-within:ring-2 focus-within:ring-indigo-500/15 focus-within:shadow-[0_8px_30px_rgba(99,102,241,0.12)]"
          }`}
        >
          {/* Requesting Microphone Permission Guidance */}
          {isRequestingMic && (
            <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-sky-50 border border-sky-200/90 text-[11px] font-medium text-sky-900">
              <div className="flex items-center gap-2 min-w-0">
                <Mic className="w-3.5 h-3.5 shrink-0 text-sky-600 animate-pulse" />
                <span className="truncate">
                  Waiting for microphone permission — click <strong>Allow</strong> in your browser popup...
                </span>
              </div>
              <button
                type="button"
                onClick={cancelRecording}
                className="text-sky-600 hover:text-sky-800 cursor-pointer shrink-0"
                aria-label="Cancel microphone request"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Voice Notice / Error */}
          {voiceNotice && (
            <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200/90 text-[11px] font-medium text-amber-800">
              <div className="flex items-center gap-1.5 min-w-0">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                <span className="leading-snug">{voiceNotice}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {voiceState === "error" && (
                  <button
                    type="button"
                    onClick={() => void startRecording()}
                    className="px-2 py-0.5 rounded-md bg-white border border-amber-300 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
                  >
                    Retry
                  </button>
                )}
                <button
                  type="button"
                  onClick={clearNotice}
                  className="text-amber-600 hover:text-amber-800 cursor-pointer"
                  aria-label="Dismiss voice notice"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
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

          {/* Recording / Transcribing / Textarea Surface */}
          {isRecording ? (
            <div className="flex items-center gap-2.5 sm:gap-3 py-1 px-1">
              <div className="flex items-center gap-2 shrink-0">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
                <span className="font-mono text-xs font-semibold tabular-nums text-slate-700">
                  {formatTimer(elapsedSeconds)}
                </span>
              </div>

              <div className="flex-1 min-w-0">
                <EvaVoiceWaveform
                  frequencyDataRef={frequencyDataRef}
                  isActive={isRecording}
                />
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={toggleAutoSendVoice}
                  title="Automatically send message right after transcription"
                  className={`hidden sm:inline-flex items-center h-7 px-2.5 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                    autoSendVoice
                      ? "bg-indigo-50 border-indigo-200 text-indigo-700"
                      : "bg-slate-50 border-slate-200 text-slate-500 hover:text-slate-700"
                  }`}
                >
                  Auto-send {autoSendVoice ? "On" : "Off"}
                </button>

                <button
                  type="button"
                  onClick={cancelRecording}
                  title="Cancel recording (Esc)"
                  aria-label="Cancel voice recording"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => stopAndTranscribe(true)}
                  title="Send to Eva (Enter)"
                  aria-label="Transcribe and send to Eva"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white shadow-2xs transition-colors cursor-pointer"
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
              </div>
            </div>
          ) : isTranscribing ? (
            <div className="flex items-center justify-between gap-3 py-2 px-2 rounded-xl bg-linear-to-r from-sky-50/70 via-indigo-50/70 to-violet-50/70 border border-indigo-100">
              <div className="flex items-center gap-2.5 min-w-0">
                <EvaAvatar size="xs" state="thinking" showAura />
                <span className="text-xs font-semibold text-indigo-800 truncate">
                  Transcribing your voice...
                </span>
              </div>
              <button
                type="button"
                onClick={cancelRecording}
                title="Abort transcription"
                aria-label="Abort transcription"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-medium text-slate-600 hover:text-rose-600 hover:bg-white cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>
            </div>
          ) : (
            <>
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
                placeholder={
                  isRequestingMic
                    ? "Allow microphone access..."
                    : "Ask Eva anything, or attach a bill photo, Rx, PDF, or Excel sheet..."
                }
                disabled={isStreaming || isRequestingMic}
                className="w-full max-h-40 overflow-y-auto eva-scrollbar resize-none bg-transparent px-1 py-1 text-[16px] sm:text-[14.5px] leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:opacity-60"
              />

              {/* Row 2: Compact Toolbar */}
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isStreaming || isRequestingMic}
                    title="Attach bill photo, Rx, PDF, or Excel/CSV (max 5 files)"
                    className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full border border-slate-200/80 bg-slate-50/80 hover:bg-indigo-50 hover:border-indigo-300 text-slate-600 hover:text-indigo-700 text-xs font-medium disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                    aria-label="Attach documents or photos"
                  >
                    <Paperclip className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Attach</span>
                  </button>

                  {isVoiceSupported && (
                    <button
                      type="button"
                      onClick={() => void startRecording()}
                      disabled={isStreaming || isRequestingMic}
                      title="Voice dictation (Hindi, Hinglish & English)"
                      aria-label="Start voice dictation"
                      className="inline-flex items-center justify-center w-8 h-8 rounded-full border border-slate-200/80 bg-slate-50/80 hover:bg-sky-50 hover:border-sky-300 text-slate-600 hover:text-indigo-700 disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                    >
                      <Mic className="w-3.5 h-3.5" />
                    </button>
                  )}

                  <span
                    title="Active branch scope"
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-slate-100/80 text-[11px] font-medium text-slate-600 truncate max-w-[145px] sm:max-w-[170px]"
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
            </>
          )}
        </div>

        <p className="text-center text-[11px] text-slate-400 leading-tight px-2">
          Eva checks live CRM data and asks before applying high-impact changes.
        </p>
      </div>
    </form>
  );
}
