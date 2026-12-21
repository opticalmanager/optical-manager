"use client";

import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  AlertCircle,
  ArrowDown,
  BarChart3,
  Boxes,
  Clock,
  FileScan,
  Loader2,
  PanelLeft,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Store,
  UploadCloud,
} from "lucide-react";
import { toast } from "sonner";
import type { EvaPendingActionStatus } from "@/db/schema";
import { EvaAvatar, type EvaAvatarState } from "@/components/eva/EvaAvatar";
import type { EvaVoiceState } from "@/components/eva/useEvaVoiceDictation";
import { EvaThreadSidebar } from "@/components/eva/EvaThreadSidebar";
import { EvaMessageBubble } from "@/components/eva/EvaMessageBubble";
import {
  EvaComposer,
  classifyClientFile,
  validateAndStageFiles,
  type StagedEvaFile,
} from "@/components/eva/EvaComposer";
import {
  EvaInsightsDrawer,
  EvaInsightsHeaderButton,
  EvaPriorityAlertsStrip,
  type EvaInsightItem,
} from "@/components/eva/EvaInsightsPanel";
import {
  EvaAuditDrawer,
  EvaAuditHeaderButton,
} from "@/components/eva/EvaAuditDrawer";
import type {
  EvaConversationItem,
  EvaMessageItem,
  EvaShopOption,
  EvaStructuredBlockItem,
} from "@/components/eva/types";

interface EvaWorkspaceProps {
  ownerName: string;
  organizationName: string;
  shops: EvaShopOption[];
  initialConversations: EvaConversationItem[];
}

const STARTER_PROMPTS = [
  {
    title: "Cross-Branch Revenue",
    prompt: "Compare revenue, invoices, and pending dues across all shops this month.",
    icon: BarChart3,
    tint: "bg-sky-50 text-sky-600 border-sky-200/70",
  },
  {
    title: "Low-Stock Frames",
    prompt: "Show low-stock and out-of-stock frames across branches.",
    icon: Boxes,
    tint: "bg-indigo-50 text-indigo-600 border-indigo-200/70",
  },
  {
    title: "Scan Purchase Bill",
    prompt: "How do I scan a supplier bill PDF or photo and inward stock with branch barcodes?",
    icon: FileScan,
    tint: "bg-violet-50 text-violet-600 border-violet-200/70",
  },
  {
    title: "Overdue Lab Orders",
    prompt: "Which optical orders or lens fitting jobs are overdue across our branches?",
    icon: Clock,
    tint: "bg-amber-50 text-amber-600 border-amber-200/70",
  },
];

export function EvaWorkspace({
  ownerName,
  organizationName,
  shops,
  initialConversations,
}: EvaWorkspaceProps) {
  const [conversations, setConversations] = useState<EvaConversationItem[]>(
    initialConversations
  );
  const [activeConversationId, setActiveConversationId] = useState<string | null>(
    null
  );
  const [messages, setMessages] = useState<EvaMessageItem[]>([]);
  const [selectedShopScopeId, setSelectedShopScopeId] = useState<string | null>(
    null
  );
  const [inputText, setInputText] = useState("");
  const [stagedFiles, setStagedFiles] = useState<StagedEvaFile[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [isLoadingThread, setIsLoadingThread] = useState(false);
  const [liveStatus, setLiveStatus] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<{
    message: string;
    lastPrompt: string;
    lastFiles?: File[];
  } | null>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const desktopSidebarOpen = useSyncExternalStore(
    (callback) => {
      window.addEventListener("storage", callback);
      window.addEventListener("eva:sidebar-change", callback);
      return () => {
        window.removeEventListener("storage", callback);
        window.removeEventListener("eva:sidebar-change", callback);
      };
    },
    () => {
      try {
        return localStorage.getItem("eva:sidebar-open") !== "false";
      } catch {
        return true;
      }
    },
    () => true
  );
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [insightsDrawerOpen, setInsightsDrawerOpen] = useState(false);
  const [auditDrawerOpen, setAuditDrawerOpen] = useState(false);
  const [insights, setInsights] = useState<EvaInsightItem[]>([]);
  const [isRefreshingInsights, setIsRefreshingInsights] = useState(false);
  const [actionStatusMap, setActionStatusMap] = useState<
    Record<string, EvaPendingActionStatus>
  >({});
  const [voiceUiState, setVoiceUiState] = useState<{
    state: EvaVoiceState;
    audioLevel: number;
  }>({ state: "idle", audioLevel: 0 });

  useEffect(() => {
    void fetch("/api/eva/insights")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.insights) setInsights(d.insights);
      })
      .catch(() => {});
  }, []);

  const handleVoiceStateChange = useCallback(
    (state: EvaVoiceState, audioLevel: number) => {
      setVoiceUiState((prev) =>
        prev.state === state && prev.audioLevel === audioLevel
          ? prev
          : { state, audioLevel }
      );
    },
    []
  );

  const toggleDesktopSidebar = () => {
    try {
      localStorage.setItem("eva:sidebar-open", String(!desktopSidebarOpen));
      window.dispatchEvent(new Event("eva:sidebar-change"));
    } catch {
      // Ignore storage errors
    }
  };

  const handleRefreshInsights = async () => {
    setIsRefreshingInsights(true);
    try {
      const res = await fetch("/api/eva/insights/refresh", { method: "POST" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error || "Unable to refresh insights.");
        return;
      }
      setInsights(json.insights || []);
      toast.success("Daily briefing & alerts refreshed.");
    } finally {
      setIsRefreshingInsights(false);
    }
  };

  const handleDismissInsight = async (id: string) => {
    const res = await fetch(`/api/eva/insights/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "dismissed" }),
    });
    if (res.ok) {
      setInsights((prev) => prev.filter((i) => i.id !== id));
    }
  };

  const abortControllerRef = useRef<AbortController | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const tempSeqRef = useRef<number>(0);

  const activeConversation = conversations.find(
    (c) => c.id === activeConversationId
  );
  const activeShop = shops.find((s) => s.id === selectedShopScopeId);
  const shopScopeLabel = activeShop
    ? activeShop.nickname || activeShop.name
    : `All Shops (${shops.length})`;
  const activeEvaState: EvaAvatarState =
    voiceUiState.state === "recording"
      ? "listening"
      : voiceUiState.state === "transcribing"
        ? "thinking"
        : liveStatus
          ? "thinking"
          : isStreaming
            ? "streaming"
            : "idle";

  const scrollToBottom = (behavior: ScrollBehavior = "smooth") => {
    messagesEndRef.current?.scrollIntoView({ behavior });
  };

  const handleViewportScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(distanceFromBottom > 140);
  };

  useEffect(() => {
    if (!showScrollBottom) {
      scrollToBottom("smooth");
    }
  }, [messages, liveStatus, showScrollBottom]);

  const loadConversation = async (id: string) => {
    if (isStreaming) {
      abortControllerRef.current?.abort();
    }
    setIsLoadingThread(true);
    setErrorBanner(null);
    setActiveConversationId(id);

    try {
      const [res, actionsRes] = await Promise.all([
        fetch(`/api/eva/conversations/${id}`),
        fetch(`/api/eva/actions?conversationId=${id}`),
      ]);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to load conversation.");
      }
      setMessages(data.messages || []);
      if (data.conversation?.shopScopeId !== undefined) {
        setSelectedShopScopeId(data.conversation.shopScopeId);
      }

      if (actionsRes.ok) {
        const actionsJson = await actionsRes.json().catch(() => ({}));
        const nextMap: Record<string, EvaPendingActionStatus> = {};
        for (const a of actionsJson.actions || []) {
          if (a?.id && a?.status) {
            nextMap[a.id] = a.status;
          }
        }
        setActionStatusMap(nextMap);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Unable to load chat.";
      toast.error(msg);
    } finally {
      setIsLoadingThread(false);
    }
  };

  const handleNewChat = () => {
    if (isStreaming) {
      abortControllerRef.current?.abort();
    }
    setActiveConversationId(null);
    setMessages([]);
    setActionStatusMap({});
    setErrorBanner(null);
    setLiveStatus(null);
  };

  const handleRenameConversation = async (id: string, newTitle: string) => {
    const res = await fetch(`/api/eva/conversations/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: newTitle }),
    });
    if (!res.ok) {
      toast.error("Failed to rename conversation.");
      return;
    }
    setConversations((prev) =>
      prev.map((c) => (c.id === id ? { ...c, title: newTitle } : c))
    );
  };

  const handleArchiveConversation = async (id: string) => {
    const res = await fetch(`/api/eva/conversations/${id}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      toast.error("Failed to archive conversation.");
      return;
    }
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (activeConversationId === id) {
      handleNewChat();
    }
    toast.success("Conversation archived.");
  };

  const handleStopGenerating = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsStreaming(false);
    setLiveStatus(null);
  };

  const handleAddFiles = (incoming: File[]) => {
    const { accepted, error } = validateAndStageFiles(incoming, stagedFiles);
    setStagedFiles(accepted);
    setFileError(error);
  };

  const handleRemoveFile = (id: string) => {
    setStagedFiles((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((f) => f.id !== id);
    });
    setFileError(null);
  };

  const sendMessage = async (promptText: string, explicitFiles?: File[]) => {
    const filesToSend = explicitFiles ?? stagedFiles.map((s) => s.file);
    const cleanPrompt = promptText.trim();
    if ((!cleanPrompt && filesToSend.length === 0) || isStreaming) return;

    const displayPrompt =
      cleanPrompt ||
      `Please inspect the attached file${filesToSend.length > 1 ? "s" : ""}.`;

    setErrorBanner(null);
    setFileError(null);
    setInputText("");
    if (!explicitFiles) {
      for (const s of stagedFiles) {
        if (s.previewUrl) URL.revokeObjectURL(s.previewUrl);
      }
      setStagedFiles([]);
    }
    setIsStreaming(true);
    setLiveStatus(
      filesToSend.length > 0 ? "Uploading & analyzing files..." : "Connecting to Eva..."
    );

    tempSeqRef.current += 1;
    const seq = tempSeqRef.current;
    const tempUserId = `user-${seq}`;
    const tempAssistantId = `assistant-${seq}`;

    const optimisticAttachmentBlocks: EvaStructuredBlockItem[] =
      filesToSend.length > 0
        ? [
            {
              type: "callout",
              title: "Attached Files",
              data: {
                attachments: filesToSend.map((f, idx) => ({
                  id: `temp-att-${seq}-${idx}`,
                  fileName: f.name,
                  mimeType: f.type,
                  fileCategory: classifyClientFile(f) ?? "pdf",
                  sizeBytes: f.size,
                })),
              },
            },
          ]
        : [];

    setMessages((prev) => [
      ...prev,
      {
        id: tempUserId,
        role: "user",
        content: displayPrompt,
        structuredBlocks: optimisticAttachmentBlocks,
        createdAt: new Date().toISOString(),
      },
      {
        id: tempAssistantId,
        role: "assistant",
        content: "",
        structuredBlocks: [],
        createdAt: new Date().toISOString(),
      },
    ]);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      let response: Response;
      if (filesToSend.length > 0) {
        const formData = new FormData();
        formData.append("message", cleanPrompt);
        if (activeConversationId) {
          formData.append("conversationId", activeConversationId);
        }
        if (selectedShopScopeId) {
          formData.append("shopScopeId", selectedShopScopeId);
        }
        for (const file of filesToSend) {
          formData.append("files", file);
        }
        response = await fetch("/api/eva/chat", {
          method: "POST",
          signal: controller.signal,
          body: formData,
        });
      } else {
        response = await fetch("/api/eva/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            ...(activeConversationId ? { conversationId: activeConversationId } : {}),
            message: cleanPrompt,
            shopScopeId: selectedShopScopeId,
          }),
        });
      }

      if (!response.ok) {
        const errJson = await response.json().catch(() => ({}));
        throw new Error(
          errJson.error || `Request failed with status ${response.status}.`
        );
      }

      if (!response.body) {
        throw new Error("Streaming response body unavailable.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split("\n\n");
        buffer = frames.pop() || "";

        for (const frame of frames) {
          if (!frame.trim()) continue;
          let eventName = "message";
          let dataLine = "";

          for (const line of frame.split("\n")) {
            if (line.startsWith("event: ")) {
              eventName = line.slice(7).trim();
            } else if (line.startsWith("data: ")) {
              dataLine = line.slice(6).trim();
            }
          }

          if (!dataLine) continue;
          let payload: Record<string, unknown>;
          try {
            payload = JSON.parse(dataLine);
          } catch {
            continue;
          }

          if (eventName === "meta") {
            const convId = String(payload.conversationId || "");
            const title = String(payload.title || "New Eva Chat");
            if (convId) {
              setActiveConversationId(convId);
              setConversations((prev) => {
                const exists = prev.some((c) => c.id === convId);
                const nowIso = new Date().toISOString();
                if (exists) {
                  return prev.map((c) =>
                    c.id === convId ? { ...c, updatedAt: nowIso } : c
                  );
                }
                return [
                  {
                    id: convId,
                    title,
                    shopScopeId: selectedShopScopeId,
                    isArchived: false,
                    createdAt: nowIso,
                    updatedAt: nowIso,
                  },
                  ...prev,
                ];
              });
            }
            if (Array.isArray(payload.attachments) && payload.attachments.length > 0) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === tempUserId
                    ? {
                        ...m,
                        structuredBlocks: [
                          {
                            type: "callout",
                            title: "Attached Files",
                            data: { attachments: payload.attachments },
                          },
                        ],
                      }
                    : m
                )
              );
            }
          } else if (eventName === "status") {
            setLiveStatus(String(payload.message || "Analyzing CRM data..."));
          } else if (eventName === "structured_block") {
            const block = payload as unknown as EvaStructuredBlockItem;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId
                  ? {
                      ...m,
                      structuredBlocks: [...(m.structuredBlocks || []), block],
                    }
                  : m
              )
            );
          } else if (eventName === "pending_action") {
            const actionId = String(payload.actionId || "");
            if (actionId) {
              setActionStatusMap((prev) => ({
                ...prev,
                [actionId]: "pending_approval",
              }));
              setMessages((prev) =>
                prev.map((m) => {
                  if (m.id !== tempAssistantId) return m;
                  const alreadyExists = (m.structuredBlocks || []).some(
                    (b) =>
                      b.type === "confirmation_card" &&
                      String(b.data?.actionId || "") === actionId
                  );
                  if (alreadyExists) return m;
                  return {
                    ...m,
                    structuredBlocks: [
                      ...(m.structuredBlocks || []),
                      {
                        type: "confirmation_card",
                        title: `Approval Required: ${String(payload.toolName || "action").replace(/_/g, " ")}`,
                        data: payload,
                      },
                    ],
                  };
                })
              );
            }
          } else if (eventName === "action_receipt") {
            const actionId = String(payload.actionId || "");
            if (actionId) {
              setActionStatusMap((prev) => ({
                ...prev,
                [actionId]: "committed",
              }));
              setMessages((prev) =>
                prev.map((m) => {
                  if (m.id !== tempAssistantId) return m;
                  const alreadyExists = (m.structuredBlocks || []).some(
                    (b) =>
                      b.type === "audit_receipt" &&
                      String(b.data?.actionId || "") === actionId
                  );
                  if (alreadyExists) return m;
                  return {
                    ...m,
                    structuredBlocks: [
                      ...(m.structuredBlocks || []),
                      {
                        type: "audit_receipt",
                        title: "Auto-Applied Update",
                        data: payload,
                      },
                    ],
                  };
                })
              );
            }
          } else if (eventName === "delta") {
            const deltaText = String(payload.text || "");
            setLiveStatus(null);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId
                  ? { ...m, content: m.content + deltaText }
                  : m
              )
            );
          } else if (eventName === "error") {
            throw new Error(
              String(payload.message || "Eva encountered an error.")
            );
          } else if (eventName === "done") {
            const finalId = String(payload.messageId || tempAssistantId);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId ? { ...m, id: finalId } : m
              )
            );
            setLiveStatus(null);
          }
        }
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setLiveStatus(null);
        return;
      }
      const errMsg =
        err instanceof Error
          ? err.message
          : "Unable to complete Eva response.";
      setErrorBanner({
        message: errMsg,
        lastPrompt: cleanPrompt,
        lastFiles: filesToSend.length > 0 ? filesToSend : undefined,
      });
      // Remove empty assistant placeholder on hard failure
      setMessages((prev) =>
        prev.filter(
          (m) => !(m.id === tempAssistantId && !m.content && (!m.structuredBlocks || m.structuredBlocks.length === 0))
        )
      );
    } finally {
      abortControllerRef.current = null;
      setIsStreaming(false);
      setLiveStatus(null);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes("Files")) {
          e.preventDefault();
          setIsDraggingFiles(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsDraggingFiles(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFiles(false);
        const dropped = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
        if (dropped.length > 0) handleAddFiles(dropped);
      }}
      className="h-full w-full flex bg-white overflow-hidden relative"
    >
      {isDraggingFiles && (
        <div className="absolute inset-2 z-40 bg-indigo-600/10 backdrop-blur-[2px] border-2 border-dashed border-indigo-500 rounded-2xl flex flex-col items-center justify-center pointer-events-none">
          <div className="px-5 py-4 rounded-2xl bg-white shadow-lg border border-indigo-200 flex flex-col items-center gap-2">
            <UploadCloud className="w-8 h-8 text-indigo-600" />
            <p className="text-sm font-bold text-slate-900">
              Drop files to attach to Eva
            </p>
            <p className="text-[11px] text-slate-500">
              Bill photos, Rx cards, PDFs, or Excel/CSV sheets (max 5 files)
            </p>
          </div>
        </div>
      )}
      {/* Desktop Collapsible Thread Sidebar */}
      <div
        className={`hidden lg:block h-full shrink-0 overflow-hidden transition-[width] duration-200 ease-out ${
          desktopSidebarOpen ? "w-[272px]" : "w-0"
        }`}
      >
        <EvaThreadSidebar
          conversations={conversations}
          activeConversationId={activeConversationId}
          evaState={activeEvaState}
          onSelectConversation={(id) => void loadConversation(id)}
          onNewChat={handleNewChat}
          onRenameConversation={handleRenameConversation}
          onArchiveConversation={handleArchiveConversation}
        />
      </div>

      {/* Mobile & Tablet Thread Drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/20 backdrop-blur-[2px]"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <div className="relative z-10 h-full bg-white shadow-2xl">
            <EvaThreadSidebar
              conversations={conversations}
              activeConversationId={activeConversationId}
              evaState={activeEvaState}
              onSelectConversation={(id) => void loadConversation(id)}
              onNewChat={handleNewChat}
              onRenameConversation={handleRenameConversation}
              onArchiveConversation={handleArchiveConversation}
              onCloseMobile={() => setMobileDrawerOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Main Chat Canvas */}
      <div className="flex-1 flex flex-col min-w-0 bg-white relative">
        {/* Minimal Sticky Translucent Header */}
        <header className="h-[52px] px-3 sm:px-5 bg-white/85 backdrop-blur-md border-b border-slate-200/70 flex items-center justify-between gap-2 shrink-0 z-10">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
              aria-label="Open conversations"
              title="Conversations"
            >
              <PanelLeft className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={toggleDesktopSidebar}
              className="hidden lg:inline-flex p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
              aria-label={desktopSidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
              title={desktopSidebarOpen ? "Hide sidebar" : "Show sidebar"}
            >
              <PanelLeft className="w-4 h-4" />
            </button>

            <h1 className="text-sm font-semibold text-slate-900 truncate">
              {activeConversation?.title || "Eva AI Copilot"}
            </h1>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Compact Shop Scope Selector */}
            <div className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full bg-slate-50 border border-slate-200/90 text-xs hover:border-slate-300 transition-colors">
              <Store className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
              <select
                value={selectedShopScopeId || ""}
                onChange={(e) => setSelectedShopScopeId(e.target.value || null)}
                disabled={isStreaming}
                aria-label="Filter Eva by branch"
                className="bg-transparent text-xs font-medium text-slate-700 focus:outline-none cursor-pointer pr-1 max-w-[115px] sm:max-w-[160px] truncate"
              >
                <option value="">All Shops ({shops.length})</option>
                {shops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nickname || s.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Activity & Audit Drawer Button */}
            <EvaAuditHeaderButton onClick={() => setAuditDrawerOpen(true)} />

            {/* Daily Brief & Alerts Button */}
            <EvaInsightsHeaderButton
              alertCount={
                insights.filter(
                  (i) => i.severity === "critical" || i.severity === "warning"
                ).length
              }
              onClick={() => setInsightsDrawerOpen(true)}
            />

            {/* Minimal Approval Guard Indicator */}
            <span
              title="Approval Guard Active: Tier 2 changes require Owner confirmation"
              className="inline-flex items-center gap-1 h-8 px-2 sm:px-2.5 rounded-full bg-emerald-50/90 border border-emerald-200/80 text-[11px] font-semibold text-emerald-700 select-none"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="hidden xl:inline">Guarded</span>
            </span>
          </div>
        </header>

        {/* Scrollable Message Viewport */}
        <div
          ref={scrollContainerRef}
          onScroll={handleViewportScroll}
          className="flex-1 overflow-y-auto eva-scrollbar px-3 sm:px-6 py-4 sm:py-6 space-y-5"
        >
          {isLoadingThread ? (
            <div className="h-full flex items-center justify-center">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                <span>Loading conversation...</span>
              </div>
            </div>
          ) : messages.length === 0 ? (
            <div className="min-h-full flex flex-col items-center justify-center max-w-2xl mx-auto text-center py-3 sm:py-5">
              {/* Proportioned Luminous Mascot Orb */}
              <div className="relative flex items-center justify-center mb-2.5">
                <div
                  aria-hidden="true"
                  className="absolute w-32 h-32 sm:w-36 sm:h-36 rounded-full border border-sky-200/45 bg-linear-to-b from-sky-50/35 via-indigo-50/25 to-violet-50/35"
                />
                <div
                  aria-hidden="true"
                  className="absolute w-28 h-28 sm:w-32 sm:h-32 rounded-full border border-indigo-200/40"
                />
                <EvaAvatar
                  size="hero"
                  state={activeEvaState}
                  audioLevel={voiceUiState.audioLevel}
                  showAura
                  interactive
                />
              </div>

              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white border border-indigo-100 shadow-2xs text-[11px] font-semibold text-indigo-700 mb-2">
                <Sparkles className="w-3 h-3 text-sky-500" />
                <span>Eva AI • Active &amp; Ready</span>
              </span>

              <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
                Hello {ownerName.split(" ")[0]}, I&apos;m Eva
              </h2>
              <p className="mt-1 text-xs sm:text-[13px] text-slate-500 max-w-md leading-relaxed">
                Your AI Copilot for{" "}
                <span className="font-semibold text-slate-700">
                  {organizationName}
                </span>
                . Compare branch sales, scan supplier bills, update stock, or check lab orders with approval guardrails.
              </p>

              <div className="mt-3 w-full">
                <EvaPriorityAlertsStrip
                  insights={insights}
                  onAskEva={(prompt) => void sendMessage(prompt)}
                  onDismiss={(id) => void handleDismissInsight(id)}
                  onOpenDrawer={() => setInsightsDrawerOpen(true)}
                />
              </div>

              <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full text-left">
                {STARTER_PROMPTS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.title}
                      type="button"
                      onClick={() => void sendMessage(item.prompt)}
                      className="p-3 rounded-2xl bg-slate-50/60 hover:bg-white border border-slate-200/80 hover:border-indigo-300 hover:shadow-[0_6px_20px_rgba(79,70,229,0.08)] transition-all cursor-pointer group flex items-start gap-2.5"
                    >
                      <div
                        className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${item.tint}`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 group-hover:text-indigo-700">
                          {item.title}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500 line-clamp-2">
                          {item.prompt}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <>
              {messages.map((msg, idx) => (
                <EvaMessageBubble
                  key={msg.id}
                  message={msg}
                  actionStatusMap={actionStatusMap}
                  onFollowUpPrompt={(prompt) => setInputText(prompt)}
                  onActionStatusUpdated={(actionId, nextStatus) =>
                    setActionStatusMap((prev) => ({ ...prev, [actionId]: nextStatus }))
                  }
                  isStreaming={
                    isStreaming &&
                    idx === messages.length - 1 &&
                    msg.role === "assistant"
                  }
                />
              ))}

              {liveStatus && (
                <div className="max-w-4xl mx-auto w-full flex items-center gap-2.5 pl-1 eva-anim-fade-up">
                  <div className="inline-flex items-center gap-2.5 pl-1.5 pr-3.5 py-1.5 rounded-full bg-white/95 border border-indigo-200/80 shadow-sm backdrop-blur-xs text-xs font-semibold text-indigo-800">
                    <EvaAvatar size="sm" state="thinking" showAura />
                    <span>{liveStatus}</span>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </>
          )}
        </div>

        {/* Floating Scroll-to-Bottom Button */}
        {showScrollBottom && messages.length > 0 && (
          <div className="pointer-events-none absolute bottom-32 left-0 right-0 flex justify-center z-20">
            <button
              type="button"
              onClick={() => scrollToBottom("smooth")}
              aria-label="Scroll to bottom"
              className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/95 border border-slate-200 shadow-md text-xs font-medium text-slate-700 hover:text-indigo-700 hover:border-indigo-300 backdrop-blur-xs transition-all cursor-pointer"
            >
              <ArrowDown className="w-3.5 h-3.5" />
              <span>Scroll to bottom</span>
            </button>
          </div>
        )}

        {/* Error Banner */}
        {errorBanner && (
          <div className="max-w-3xl mx-auto w-full px-3 sm:px-6 mb-2">
            <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-rose-800 min-w-0">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                <span className="truncate">{errorBanner.message}</span>
              </div>
              <button
                type="button"
                onClick={() => void sendMessage(errorBanner.lastPrompt, errorBanner.lastFiles)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-rose-200 text-[11px] font-bold text-rose-700 hover:bg-rose-100 cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Retry</span>
              </button>
            </div>
          </div>
        )}

        <EvaComposer
          inputText={inputText}
          onInputChange={setInputText}
          stagedFiles={stagedFiles}
          onAddFiles={handleAddFiles}
          onRemoveFile={handleRemoveFile}
          fileError={fileError}
          onClearFileError={() => setFileError(null)}
          isStreaming={isStreaming}
          onSend={(overrideText) => void sendMessage(overrideText ?? inputText)}
          onStopGenerating={handleStopGenerating}
          shopScopeLabel={shopScopeLabel}
          onVoiceStateChange={handleVoiceStateChange}
        />
      </div>

      <EvaInsightsDrawer
        open={insightsDrawerOpen}
        onClose={() => setInsightsDrawerOpen(false)}
        insights={insights}
        isRefreshing={isRefreshingInsights}
        onRefresh={() => void handleRefreshInsights()}
        onDismiss={(id) => void handleDismissInsight(id)}
        onAskEva={(prompt) => {
          setInsightsDrawerOpen(false);
          void sendMessage(prompt);
        }}
      />

      <EvaAuditDrawer
        open={auditDrawerOpen}
        onClose={() => setAuditDrawerOpen(false)}
      />
    </div>
  );
}
