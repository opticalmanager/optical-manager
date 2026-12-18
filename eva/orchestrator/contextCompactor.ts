import type { EvaMessage } from "@/db/schema";
import type { EvaLlmProvider } from "@/eva/llm/provider";
import { updateEvaConversation } from "@/eva/repositories/evaStorage";

export const EVA_MIN_UNCOMPACTED_FOR_SUMMARY = 6;
export const EVA_COMPACT_MAX_OUTPUT_TOKENS = 350;
export const EVA_COMPACT_TEMPERATURE = 0.1;

export interface CompactConversationParams {
  organizationId: string;
  ownerUserId: string;
  conversationId: string;
  rawHistory: EvaMessage[];
  historyWindow: number;
  existingSummary?: string | null;
  provider: EvaLlmProvider;
  persistSummary?: (summary: string) => Promise<void>;
}

/**
 * Summarizes older messages beyond `historyWindow` into `rolling_summary`
 * whenever >= 6 uncompacted older messages exist. Never throws to callers.
 */
export async function compactConversationIfNeeded(
  params: CompactConversationParams
): Promise<string | null> {
  try {
    const filtered = params.rawHistory.filter(
      (m) => m.role === "user" || m.role === "assistant"
    );
    if (filtered.length <= params.historyWindow) {
      return params.existingSummary ?? null;
    }

    const olderMessages = filtered.slice(0, filtered.length - params.historyWindow);
    if (olderMessages.length < EVA_MIN_UNCOMPACTED_FOR_SUMMARY) {
      return params.existingSummary ?? null;
    }

    const transcript = olderMessages
      .slice(-24)
      .map((m) => `${m.role === "user" ? "Owner" : "Eva"}: ${m.content.slice(0, 400)}`)
      .join("\n");

    const promptLines = [
      params.existingSummary
        ? `Previous summary:\n${params.existingSummary}\n`
        : "",
      "Summarize the older conversation turns below into <= 180 words.",
      "Preserve ONLY concrete facts: chosen shop/branch name & ID, resolved customer/SKU/order IDs & names, pending goals, and rejected preferences.",
      "Do NOT invent any numbers or IDs.",
      "",
      transcript,
    ]
      .filter(Boolean)
      .join("\n");

    const llmRes = await params.provider.generateTurn({
      organizationId: params.organizationId,
      systemInstruction:
        "You are a factual conversation state compactor for an Optical CRM assistant.",
      messages: [{ role: "user", content: promptLines }],
      tools: [],
      modelTier: "fast",
      temperature: EVA_COMPACT_TEMPERATURE,
      maxOutputTokens: EVA_COMPACT_MAX_OUTPUT_TOKENS,
    });

    const summary = llmRes.text.trim().slice(0, 2000);
    if (!summary) return params.existingSummary ?? null;

    if (params.persistSummary) {
      await params.persistSummary(summary);
    } else {
      await updateEvaConversation({
        organizationId: params.organizationId,
        ownerUserId: params.ownerUserId,
        conversationId: params.conversationId,
        rollingSummary: summary,
      });
    }

    return summary;
  } catch {
    return params.existingSummary ?? null;
  }
}
