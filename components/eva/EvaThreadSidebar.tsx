"use client";

import React, { useMemo, useState } from "react";
import {
  Archive,
  Check,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { EvaAvatar, type EvaAvatarState } from "@/components/eva/EvaAvatar";
import type { EvaConversationItem } from "@/components/eva/types";

interface EvaThreadSidebarProps {
  conversations: EvaConversationItem[];
  activeConversationId: string | null;
  evaState?: EvaAvatarState;
  onSelectConversation: (id: string) => void;
  onNewChat: () => void;
  onRenameConversation: (id: string, newTitle: string) => Promise<void>;
  onArchiveConversation: (id: string) => Promise<void>;
  onCloseMobile?: () => void;
}

type DateGroupKey = "Today" | "Yesterday" | "Previous 7 Days" | "Older";

function getDateGroup(isoDate: string): DateGroupKey {
  const date = new Date(isoDate);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfYesterday = new Date(startOfToday.getTime() - 24 * 60 * 60 * 1000);
  const startOf7Days = new Date(startOfToday.getTime() - 7 * 24 * 60 * 60 * 1000);

  if (date >= startOfToday) return "Today";
  if (date >= startOfYesterday) return "Yesterday";
  if (date >= startOf7Days) return "Previous 7 Days";
  return "Older";
}

export function EvaThreadSidebar({
  conversations,
  activeConversationId,
  evaState = "idle",
  onSelectConversation,
  onNewChat,
  onRenameConversation,
  onArchiveConversation,
  onCloseMobile,
}: EvaThreadSidebarProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [confirmArchiveId, setConfirmArchiveId] = useState<string | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [archivingId, setArchivingId] = useState<string | null>(null);

  const grouped = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? conversations.filter((c) => c.title.toLowerCase().includes(q))
      : conversations;

    const groups: Record<DateGroupKey, EvaConversationItem[]> = {
      Today: [],
      Yesterday: [],
      "Previous 7 Days": [],
      Older: [],
    };

    for (const item of filtered) {
      groups[getDateGroup(item.updatedAt)].push(item);
    }
    return groups;
  }, [conversations, searchQuery]);

  const handleStartRename = (conv: EvaConversationItem, e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirmArchiveId(null);
    setMenuOpenId(null);
    setEditingId(conv.id);
    setEditTitle(conv.title);
  };

  const handleSaveRename = async (id: string, e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = editTitle.trim();
    if (!trimmed) {
      setEditingId(null);
      return;
    }
    await onRenameConversation(id, trimmed);
    setEditingId(null);
  };

  const handleConfirmArchive = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setArchivingId(id);
    try {
      await onArchiveConversation(id);
    } finally {
      setArchivingId(null);
      setConfirmArchiveId(null);
      setMenuOpenId(null);
    }
  };

  return (
    <div className="w-[272px] h-full flex flex-col bg-[#F8FAFC] border-r border-slate-200/80 select-none">
      {/* Compact Single-Row Header */}
      <div className="px-3 pt-3 pb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <EvaAvatar size="sm" state={evaState} />
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-sm font-bold tracking-tight text-slate-900 truncate">
              Eva AI
            </span>
            <span
              className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
              title="Eva AI Active"
            />
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              onNewChat();
              onCloseMobile?.();
            }}
            title="New chat"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New</span>
          </button>

          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 cursor-pointer"
              aria-label="Close thread sidebar"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Slim Pill Search */}
      <div className="px-3 pb-2.5">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search chats..."
            className="w-full h-9 pl-8 pr-7 text-xs bg-white border border-slate-200/90 rounded-full text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400 transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Grouped Thread List */}
      <div className="flex-1 overflow-y-auto eva-scrollbar px-2 pb-3 space-y-3">
        {(["Today", "Yesterday", "Previous 7 Days", "Older"] as DateGroupKey[]).map(
          (groupKey) => {
            const items = grouped[groupKey];
            if (items.length === 0) return null;

            return (
              <div key={groupKey} className="space-y-0.5">
                <p className="sticky top-0 z-10 bg-[#F8FAFC]/95 backdrop-blur-xs px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {groupKey}
                </p>
                {items.map((conv) => {
                  const isActive = conv.id === activeConversationId;
                  const isEditing = editingId === conv.id;
                  const isConfirmingArchive = confirmArchiveId === conv.id;
                  const isMenuOpen = menuOpenId === conv.id;

                  return (
                    <div
                      key={conv.id}
                      onClick={() => {
                        if (!isEditing && !isConfirmingArchive) {
                          setMenuOpenId(null);
                          onSelectConversation(conv.id);
                          onCloseMobile?.();
                        }
                      }}
                      className={`group relative flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl text-[13px] transition-colors cursor-pointer ${
                        isActive
                          ? "bg-indigo-50/90 text-indigo-950 font-semibold"
                          : "text-slate-700 hover:bg-white/90 hover:text-slate-900"
                      }`}
                    >
                      {/* 3px Left Active Indicator */}
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="absolute left-0.5 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-full bg-indigo-600"
                        />
                      )}

                      {isEditing ? (
                        <form
                          onSubmit={(e) => handleSaveRename(conv.id, e)}
                          className="flex items-center gap-1 flex-1 min-w-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="text"
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Escape") {
                                e.preventDefault();
                                setEditingId(null);
                              }
                            }}
                            autoFocus
                            maxLength={200}
                            className="flex-1 min-w-0 px-2 py-0.5 text-xs bg-white border border-indigo-400 rounded-md text-slate-900 focus:outline-none"
                          />
                          <button
                            type="submit"
                            className="p-1 text-emerald-600 hover:bg-emerald-50 rounded cursor-pointer"
                            title="Save title"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="p-1 text-slate-400 hover:bg-slate-100 rounded cursor-pointer"
                            title="Cancel"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </form>
                      ) : isConfirmingArchive ? (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="flex items-center justify-between gap-1.5 flex-1 min-w-0"
                        >
                          <span className="text-[11px] font-medium text-rose-700 truncate">
                            Archive chat?
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={archivingId === conv.id}
                              onClick={(e) => void handleConfirmArchive(conv.id, e)}
                              className="px-2 py-0.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                            >
                              {archivingId === conv.id ? "..." : "Yes"}
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmArchiveId(null);
                              }}
                              className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 text-[11px] font-medium cursor-pointer"
                            >
                              No
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center gap-2 min-w-0 flex-1 pl-1">
                            <MessageSquare
                              className={`w-3.5 h-3.5 shrink-0 ${
                                isActive ? "text-indigo-600" : "text-slate-400"
                              }`}
                            />
                            <span className="truncate leading-snug">{conv.title}</span>
                          </div>

                          {/* Desktop hover/focus actions */}
                          <div
                            className={`hidden sm:flex items-center gap-0.5 shrink-0 transition-opacity ${
                              isActive
                                ? "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                                : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={(e) => handleStartRename(conv, e)}
                              className="p-1 rounded-md text-slate-400 hover:text-indigo-600 hover:bg-white cursor-pointer"
                              title="Rename chat"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmArchiveId(conv.id);
                              }}
                              className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-white cursor-pointer"
                              title="Archive chat"
                            >
                              <Archive className="w-3 h-3" />
                            </button>
                          </div>

                          {/* Mobile touch overflow button */}
                          <div className="sm:hidden relative shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setMenuOpenId((prev) =>
                                  prev === conv.id ? null : conv.id
                                );
                              }}
                              aria-label="Conversation options"
                              className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-white cursor-pointer"
                            >
                              <MoreHorizontal className="w-3.5 h-3.5" />
                            </button>
                            {isMenuOpen && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="absolute right-0 top-full mt-1 z-30 w-28 rounded-xl bg-white border border-slate-200 shadow-lg py-1"
                              >
                                <button
                                  type="button"
                                  onClick={(e) => handleStartRename(conv, e)}
                                  className="w-full flex items-center gap-2 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                                >
                                  <Pencil className="w-3 h-3" />
                                  <span>Rename</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setMenuOpenId(null);
                                    setConfirmArchiveId(conv.id);
                                  }}
                                  className="w-full flex items-center gap-2 px-2.5 py-1.5 text-xs text-rose-600 hover:bg-rose-50 cursor-pointer"
                                >
                                  <Archive className="w-3 h-3" />
                                  <span>Archive</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          }
        )}

        {conversations.length === 0 && (
          <div className="px-3 py-10 text-center">
            <p className="text-xs font-medium text-slate-500">No conversations yet</p>
            <p className="text-[11px] text-slate-400 mt-1">
              Ask Eva a question to start.
            </p>
          </div>
        )}

        {conversations.length > 0 &&
          Object.values(grouped).every((arr) => arr.length === 0) && (
            <div className="px-3 py-8 text-center">
              <p className="text-xs text-slate-400">
                No chats match &ldquo;{searchQuery}&rdquo;
              </p>
            </div>
          )}
      </div>

      {/* Subtle Bottom Utility Footer */}
      <div className="px-3.5 py-2.5 border-t border-slate-200/70 bg-white/60 flex items-center justify-between text-[11px] text-slate-500">
        <span className="font-medium truncate">Owner Copilot</span>
        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium shrink-0">
          <ShieldCheck className="w-3 h-3" />
          <span>Guarded</span>
        </span>
      </div>
    </div>
  );
}
