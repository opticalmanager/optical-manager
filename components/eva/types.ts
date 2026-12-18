export interface EvaShopOption {
  id: string;
  name: string;
  nickname?: string | null;
  city?: string | null;
}

export interface EvaConversationItem {
  id: string;
  title: string;
  shopScopeId: string | null;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EvaStructuredBlockItem {
  type:
    | "kpi_grid"
    | "table"
    | "chart"
    | "callout"
    | "confirmation_card"
    | "audit_receipt";
  title?: string;
  data: Record<string, unknown>;
}

export interface EvaToolCallMetaItem {
  toolName: string;
  sanitizedArgs: Record<string, unknown>;
  executionMs: number;
  rowCountReturned: number;
  status: "success" | "error" | "denied";
}

export interface EvaMessageItem {
  id: string;
  role: "user" | "assistant" | "tool";
  content: string;
  structuredBlocks?: EvaStructuredBlockItem[] | null;
  toolCallsMeta?: EvaToolCallMetaItem[] | null;
  createdAt: string;
}
