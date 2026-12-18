import crypto from "node:crypto";
import { z } from "zod";
import type {
  EvaConcurrencySnapshot,
  EvaDiffPreviewField,
  EvaRiskTier,
} from "@/db/schema";
import type { TrustedContext } from "@/eva/security/contextGuard";

export type EvaWriteDomain =
  | "inventory"
  | "orders"
  | "customers"
  | "billing"
  | "shops";

export type EvaWriteOperationType = "create" | "update";

export interface EvaDryRunPreview {
  targetEntityType: string;
  targetEntityId: string | null;
  targetShopIds: string[];
  diffPreview: EvaDiffPreviewField[];
  warnings?: string[];
  concurrencySnapshot: EvaConcurrencySnapshot;
  beforeSnapshot?: Record<string, unknown> | null;
}

export type EvaDryRunResult =
  | {
      ok: true;
      preview: EvaDryRunPreview;
    }
  | {
      ok: false;
      errorCode: string;
      message: string;
    };

export interface EvaWriteToolDefinition<
  TInput extends z.ZodTypeAny = z.ZodTypeAny,
> {
  name: string;
  domain: EvaWriteDomain;
  description: string;
  riskTier: EvaRiskTier;
  operationType: EvaWriteOperationType;
  targetEntityType: string;
  inputSchema: TInput;
  editableFields: string[];
  dryRunValidateAndPreview: (
    validatedInput: z.infer<TInput>,
    trustedContext: TrustedContext
  ) => Promise<EvaDryRunResult>;
}

export interface EvaAnyWriteToolDefinition {
  name: string;
  domain: EvaWriteDomain;
  description: string;
  riskTier: EvaRiskTier;
  operationType: EvaWriteOperationType;
  targetEntityType: string;
  inputSchema: z.ZodTypeAny;
  editableFields: string[];
  dryRunValidateAndPreview: (
    validatedInput: never,
    trustedContext: TrustedContext
  ) => Promise<EvaDryRunResult>;
}

/**
 * Computes a deterministic SHA-256 hash of target record fields for optimistic concurrency.
 */
export function computeSnapshotHash(fields: Record<string, unknown>): string {
  const sortedKeys = Object.keys(fields).sort();
  const normalized: Record<string, unknown> = {};
  for (const key of sortedKeys) {
    const val = fields[key];
    normalized[key] = val instanceof Date ? val.toISOString() : (val ?? null);
  }
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(normalized))
    .digest("hex");
}

export function buildConcurrencySnapshot(params: {
  updatedAt?: Date | string | null;
  version?: number | null;
  fields: Record<string, unknown>;
}): EvaConcurrencySnapshot {
  const updatedAtIso =
    params.updatedAt instanceof Date
      ? params.updatedAt.toISOString()
      : params.updatedAt
        ? String(params.updatedAt)
        : null;
  return {
    updatedAt: updatedAtIso,
    version: params.version ?? null,
    fieldHash: computeSnapshotHash(params.fields),
  };
}
