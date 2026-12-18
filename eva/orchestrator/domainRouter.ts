import type { EvaAnyToolDefinition } from "@/eva/tools/types";
import type { EvaAnyWriteToolDefinition, EvaWriteDomain } from "@/eva/tools/writes/types";
import { EVA_TOOLS } from "@/eva/tools";
import { resolveCrmEntityTool } from "@/eva/tools/resolvers/resolveTools";
import { inspectAttachmentRowsTool } from "@/eva/tools/reads/inspectAttachmentRows";
import { scanPurchaseBillAttachmentTool } from "@/eva/tools/reads/scanPurchaseBillAttachment";
import { EVA_WRITE_TOOLS } from "@/eva/tools/writes";

export type EvaDomainKey =
  | "overview"
  | "sales"
  | "billing"
  | "inventory"
  | "orders"
  | "customers"
  | "shops";

const DOMAIN_KEYWORDS: Record<EvaDomainKey, string[]> = {
  overview: ["overview", "summary", "compare", "performance", "all shops", "branches"],
  sales: ["sale", "sales", "revenue", "gst", "hsn", "tax", "margin", "profit", "cogs", "daily", "collection"],
  billing: ["payment", "pay", "paid", "due", "dues", "receipt", "upi", "cash", "card", "invoice", "note", "notes"],
  inventory: ["stock", "inventory", "frame", "lens", "sunglass", "sku", "mrp", "price", "cost", "rack", "transfer", "vendor", "supplier", "min qty", "dead stock", "aging", "slow moving", "bulk", "rebalance"],
  orders: ["order", "lab", "fitting", "job", "delivery", "overdue", "ready", "processing", "fulfillment", "stage"],
  customers: ["customer", "patient", "rx", "prescription", "sphere", "cylinder", "axis", "pd", "appointment", "phone", "mobile", "contact", "address", "email", "note", "notes"],
  shops: ["shop", "branch", "store", "outlet", "staff", "manager", "activate", "deactivate", "nickname"],
};

export const ALL_READ_TOOLS: EvaAnyToolDefinition[] = [
  ...EVA_TOOLS,
  resolveCrmEntityTool,
  inspectAttachmentRowsTool,
  scanPurchaseBillAttachmentTool,
];

export type EvaRoutedTool = EvaAnyToolDefinition | EvaAnyWriteToolDefinition;

/**
 * Scores a text snippet against CRM domain keywords and returns matched domains (empty if none).
 */
export function scoreDomains(text: string): EvaDomainKey[] {
  const lower = text.toLowerCase();
  const scores: Array<{ domain: EvaDomainKey; score: number }> = [];

  for (const [domain, keywords] of Object.entries(DOMAIN_KEYWORDS) as Array<
    [EvaDomainKey, string[]]
  >) {
    let score = 0;
    for (const kw of keywords) {
      if (lower.includes(kw)) {
        score += kw.includes(" ") ? 2 : 1;
      }
    }
    if (score > 0) {
      scores.push({ domain, score });
    }
  }

  scores.sort((a, b) => b.score - a.score);
  return scores.slice(0, 2).map((s) => s.domain);
}

/**
 * Classifies the user's message into top 1-2 CRM domains.
 */
export function classifyDomains(userMessage: string): EvaDomainKey[] {
  const matched = scoreDomains(userMessage);
  if (matched.length === 0) {
    return ["overview", "sales"];
  }
  return matched;
}

/**
 * Selects a lean domain-scoped tool subset (always retaining list_organization_shops
 * and resolve_crm_entity) so tool count stays compact (~5-12 tools per turn).
 */
export function routeToolsForTurn(params: {
  userMessage: string;
  recentHistoryText?: string;
  hasSpreadsheetAttachments?: boolean;
  hasImageOrPdfAttachments?: boolean;
  readTools?: EvaAnyToolDefinition[];
  writeTools?: EvaAnyWriteToolDefinition[];
}): {
  domains: EvaDomainKey[];
  tools: EvaRoutedTool[];
} {
  const directDomains = scoreDomains(params.userMessage);
  const historyDomains = params.recentHistoryText
    ? scoreDomains(params.recentHistoryText)
    : [];

  let domains: EvaDomainKey[];
  if (directDomains.length === 0) {
    domains = historyDomains.length > 0 ? historyDomains : ["overview", "sales"];
  } else if (params.userMessage.trim().length < 50 && historyDomains.length > 0) {
    // Short follow-ups (e.g. "Store 1", "first one", "cash") preserve the active thread domain
    domains = Array.from(new Set([...directDomains, ...historyDomains])).slice(0, 3);
  } else {
    domains = directDomains;
  }

  const domainSet = new Set<string>(domains);
  if (domainSet.has("sales")) domainSet.add("billing");
  if (domainSet.has("billing")) domainSet.add("sales");

  const combinedText = `${params.recentHistoryText || ""} ${params.userMessage}`;
  const hasPurchaseIntent =
    /\b(purchase|bill|invoice|inward|inwarding|ocr|scan|vendor|supplier|po)\b/i.test(
      params.userMessage.trim().length < 50 ? combinedText : params.userMessage
    );

  const readTools = params.readTools ?? ALL_READ_TOOLS;
  const writeTools = params.writeTools ?? EVA_WRITE_TOOLS;

  const alwaysIncluded = new Set(["list_organization_shops", "resolve_crm_entity"]);
  if (params.hasSpreadsheetAttachments) {
    alwaysIncluded.add("inspect_attachment_rows");
  }
  if (
    params.hasImageOrPdfAttachments ||
    params.hasSpreadsheetAttachments ||
    hasPurchaseIntent
  ) {
    alwaysIncluded.add("scan_purchase_bill_attachment");
    alwaysIncluded.add("draft_create_purchase_order");
  }

  const selectedReads = readTools.filter(
    (t) => alwaysIncluded.has(t.name) || domainSet.has(t.domain)
  );

  const selectedWrites = writeTools.filter(
    (t) => alwaysIncluded.has(t.name) || domainSet.has(t.domain as EvaWriteDomain)
  );

  const combined: EvaRoutedTool[] = [...selectedReads, ...selectedWrites];

  // Fallback: if nothing matched beyond core tools, include overview + sales reads
  if (combined.length <= 2) {
    for (const t of readTools) {
      if (!alwaysIncluded.has(t.name) && (t.domain === "overview" || t.domain === "sales")) {
        combined.push(t);
      }
    }
  }

  return {
    domains,
    tools: combined,
  };
}

/**
 * Short-circuit fast path: keeps simple single-domain lookups on EVA_MODEL_FAST,
 * reserving EVA_MODEL_MAIN for multi-domain analytics, multimodal vision, or write planning.
 */
export function shouldUseMainModel(params: {
  domains: EvaDomainKey[];
  hasAttachments: boolean;
  hasWriteIntent: boolean;
  iteration: number;
}): boolean {
  if (params.hasAttachments || params.hasWriteIntent || params.domains.length > 1) {
    return params.iteration > 0 || params.hasAttachments || params.hasWriteIntent;
  }
  return false;
}
