"use server";

import { db } from "@/lib/drizzle";
import { organizations } from "@/db/schema";
import { eq } from "drizzle-orm";
import type { Organization, NewOrganization } from "@/types";
import type { OrganizationSettings, OrganizationAISettings } from "@/types/bill-scan";
import { sanitizeGeminiApiKey, resolveGeminiModel, parseOrgSettings } from "@/utils/ai.utils";

/**
 * Schema migration 0017_add_organization_settings.sql owns the `organizations.settings` column.
 * Runtime DDL (`ALTER TABLE`) must never run on hot request paths because it requests an
 * ACCESS EXCLUSIVE lock on `organizations` across serverless cold starts.
 * Retained as a no-op for backwards-compatible callers.
 */
export async function ensureOrganizationSettingsColumn(): Promise<void> {
  return;
}

/**
 * Get an organization by ID.
 */
export async function getOrganizationById(
  id: string
): Promise<Organization | null> {
  const [org] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.id, id))
    .limit(1);

  return org ?? null;
}

/**
 * Update an organization.
 */
export async function updateOrganization(
  id: string,
  data: Partial<NewOrganization>
): Promise<Organization> {
  const [org] = await db
    .update(organizations)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(organizations.id, id))
    .returning();

  return org;
}



/**
 * Get the AI configuration for an organization.
 * Falls back to process.env.GEMINI_API_KEY if not configured in DB.
 */
export async function getOrganizationAiConfig(
  organizationId: string
): Promise<{
  apiKey: string | null;
  model: string;
  isConfigured: boolean;
}> {
  const org = await getOrganizationById(organizationId);
  const settings = parseOrgSettings(org?.settings);
  const aiSettings = settings.ai || {};

  const apiKey =
    sanitizeGeminiApiKey(aiSettings.geminiApiKey) ||
    sanitizeGeminiApiKey(process.env.GEMINI_API_KEY) ||
    null;

  const model = resolveGeminiModel(aiSettings.geminiModel);

  return {
    apiKey,
    model,
    isConfigured: !!apiKey,
  };
}

/**
 * Update the AI settings for an organization.
 */
export async function updateOrganizationAiSettings(
  organizationId: string,
  aiSettingsUpdate: Partial<OrganizationAISettings>
): Promise<Organization> {
  const currentOrg = await getOrganizationById(organizationId);
  const currentSettings = parseOrgSettings(currentOrg?.settings);

  const updatedSettings: OrganizationSettings = {
    ...currentSettings,
    ai: {
      ...(currentSettings.ai || {}),
      ...aiSettingsUpdate,
      geminiApiKey:
        aiSettingsUpdate.geminiApiKey !== undefined
          ? sanitizeGeminiApiKey(aiSettingsUpdate.geminiApiKey) || undefined
          : currentSettings.ai?.geminiApiKey,
      geminiModel:
        aiSettingsUpdate.geminiModel !== undefined
          ? resolveGeminiModel(aiSettingsUpdate.geminiModel)
          : currentSettings.ai?.geminiModel,
    },
  };

  const [updated] = await db
    .update(organizations)
    .set({
      settings: updatedSettings,
      updatedAt: new Date(),
    })
    .where(eq(organizations.id, organizationId))
    .returning();

  return updated;
}
