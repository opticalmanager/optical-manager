import { z } from "zod";
import type { TrustedContext } from "@/eva/security/contextGuard";

export const EVA_MAX_DETAIL_ROWS = 25;

export type EvaToolDomain =
  | "overview"
  | "sales"
  | "inventory"
  | "orders"
  | "customers";

export interface EvaMetricItem {
  label: string;
  value: string | number;
  sublabel?: string;
}

export interface EvaTableData {
  columns: string[];
  rows: Array<Record<string, string | number | boolean | null>>;
}

export interface EvaToolResult {
  summaryText: string;
  metrics?: EvaMetricItem[];
  table?: EvaTableData;
  summaryTotals?: Record<string, string | number>;
  totalCount: number;
  truncated: boolean;
}

export interface EvaToolDefinition<TInput extends z.ZodTypeAny = z.ZodTypeAny> {
  name: string;
  domain: EvaToolDomain;
  description: string;
  inputSchema: TInput;
  execute: (
    validatedInput: z.infer<TInput>,
    trustedContext: TrustedContext
  ) => Promise<EvaToolResult>;
}

export interface EvaAnyToolDefinition {
  name: string;
  domain: EvaToolDomain;
  description: string;
  inputSchema: z.ZodTypeAny;
  execute: (
    validatedInput: never,
    trustedContext: TrustedContext
  ) => Promise<EvaToolResult>;
}

/**
 * Rejects any attempt by an LLM or client payload to pass tenant/identity fields.
 */
export const strictNoTenantFields = <T extends z.ZodRawShape>(shape: T) =>
  z
    .object(shape)
    .strict()
    .refine(
      (obj) =>
        !("organizationId" in obj) &&
        !("organization_id" in obj) &&
        !("ownerId" in obj) &&
        !("owner_id" in obj) &&
        !("ownerUserId" in obj) &&
        !("owner_user_id" in obj),
      { message: "Tenant and owner identifiers are server-injected and prohibited in tool arguments." }
    );

export function capDetailRows<T>(rows: T[], maxRows = EVA_MAX_DETAIL_ROWS): {
  rows: T[];
  totalCount: number;
  truncated: boolean;
} {
  const totalCount = rows.length;
  if (totalCount <= maxRows) {
    return { rows, totalCount, truncated: false };
  }
  return {
    rows: rows.slice(0, maxRows),
    totalCount,
    truncated: true,
  };
}

export function maskPhoneNumber(phone?: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return "****";
  return `${"*".repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

export function maskPersonName(fullName?: string | null): string {
  const clean = (fullName || "").trim();
  if (!clean) return "Customer";
  const parts = clean.split(/\s+/);
  if (parts.length === 1) {
    return parts[0].length <= 2 ? parts[0] : `${parts[0].slice(0, 2)}***`;
  }
  return `${parts[0]} ${parts[parts.length - 1][0]?.toUpperCase() || ""}.`;
}

export function formatInr(value: number): string {
  const rounded = Number.isFinite(value) ? Number(value.toFixed(2)) : 0;
  return `₹${rounded.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
