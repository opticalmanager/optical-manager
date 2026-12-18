"use client";

import React, { useMemo, useState } from "react";
import {
  Archive,
  Check,
  MessageSquare,
  Pencil,
  Plus,
  Search,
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

  return (
    <div className="w-[270px] h-full flex flex-col bg-slate-50/70 border-r border-[#E4E9F0] select-none">
      {/* Header & New Chat */}
      <div className="p-3.5 border-b border-[#E4E9F0] space-y-2.5 bg-white">
        <div className="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-linear-to-br from-sky-50/80 via-white to-indigo-50/80 border border-indigo-100/90 shadow-2xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <EvaAvatar size="md" state={evaState} showAura />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="text-sm font-bold text-slate-900 leading-none">Eva AI</p>
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/80 text-[9px] font-bold text-emerald-700">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Live
                </span>
              </div>
              <p className="text-[10px] font-medium text-slate-500 mt-1">
                Owner Copilot
              </p>
            </div>
          </div>

          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              aria-label="Close thread sidebar"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            onNewChat();
            onCloseMobile?.();
          }}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-linear-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white text-xs font-semibold shadow-sm hover:shadow-md transition-all cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Chat</span>
        </button>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search conversations..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
          />
        </div>
      </div>

      {/* Grouped Thread List */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
        {(["Today", "Yesterday", "Previous 7 Days", "Older"] as DateGroupKey[]).map((groupKey) => {
          const items = grouped[groupKey];
          if (items.length === 0) return null;

          return (
            <div key={groupKey} className="space-y-1">
              <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {groupKey}
              </p>
              {items.map((conv) => {
                const isActive = conv.id === activeConversationId;
                const isEditing = editingId === conv.id;

                return (
                  <div
                    key={conv.id}
                    onClick={() => {
                      if (!isEditing) {
                        onSelectConversation(conv.id);
                        onCloseMobile?.();
                      }
                    }}
                    className={`group flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer border ${
                      isActive
                        ? "bg-indigo-50/90 text-indigo-900 border-indigo-200/80 font-semibold"
                        : "text-slate-700 hover:bg-white hover:border-slate-200 border-transparent"
                    }`}
                  >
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
                          autoFocus
                          maxLength={200}
                          className="flex-1 min-w-0 px-1.5 py-0.5 text-xs bg-white border border-indigo-400 rounded text-slate-900 focus:outline-none"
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
                    ) : (
                      <>
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <MessageSquare
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isActive ? "text-indigo-600" : "text-slate-400"
                            }`}
                          />
                          <span className="truncate">{conv.title}</span>
                        </div>

                        <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                          <button
                            type="button"
                            onClick={(e) => handleStartRename(conv, e)}
                            className="p-1 rounded text-slate-400 hover:text-indigo-600 hover:bg-white cursor-pointer"
                            title="Rename chat"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void onArchiveConversation(conv.id);
                            }}
                            className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-white cursor-pointer"
                            title="Archive chat"
                          >
                            <Archive className="w-3 h-3" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}

        {conversations.length === 0 && (
          <div className="px-3 py-8 text-center">
            <p className="text-xs font-medium text-slate-400">
              No saved conversations yet.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
