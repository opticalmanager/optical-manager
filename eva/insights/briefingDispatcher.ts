import { db } from "@/lib/drizzle";
import {
  evaBriefingPreferences,
  shops,
  whatsappConfigs,
  whatsappDispatchQueue,
  type EvaBriefingPreference,
  type EvaInsight,
} from "@/db/schema";
import { and, eq } from "drizzle-orm";
import {
  getEmailConfig,
  getEmailSystemConfig,
  sendShopEmail,
  sendSystemNotificationEmail,
} from "@/services/email.service";

export async function getOrCreateBriefingPreferences(
  organizationId: string,
  ownerUserId: string
): Promise<EvaBriefingPreference> {
  const [existing] = await db
    .select()
    .from(evaBriefingPreferences)
    .where(eq(evaBriefingPreferences.organizationId, organizationId))
    .limit(1);

  if (existing) return existing;

  const [created] = await db
    .insert(evaBriefingPreferences)
    .values({
      organizationId,
      ownerUserId,
      enabled: true,
      deliverEmail: false,
      deliverWhatsapp: false,
      staleStockDays: 90,
      dueAlertThreshold: 5000,
    })
    .onConflictDoNothing({ target: evaBriefingPreferences.organizationId })
    .returning();

  if (created) return created;

  const [refetched] = await db
    .select()
    .from(evaBriefingPreferences)
    .where(eq(evaBriefingPreferences.organizationId, organizationId))
    .limit(1);
  return refetched;
}

export async function updateBriefingPreferences(params: {
  organizationId: string;
  ownerUserId: string;
  enabled?: boolean;
  deliverEmail?: boolean;
  deliverWhatsapp?: boolean;
  recipientEmail?: string | null;
  recipientPhone?: string | null;
  staleStockDays?: number;
  dueAlertThreshold?: number;
}): Promise<EvaBriefingPreference> {
  await getOrCreateBriefingPreferences(
    params.organizationId,
    params.ownerUserId
  );

  const updateSet: Partial<typeof evaBriefingPreferences.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (params.enabled !== undefined) updateSet.enabled = params.enabled;
  if (params.deliverEmail !== undefined)
    updateSet.deliverEmail = params.deliverEmail;
  if (params.deliverWhatsapp !== undefined)
    updateSet.deliverWhatsapp = params.deliverWhatsapp;
  if (params.recipientEmail !== undefined)
    updateSet.recipientEmail = params.recipientEmail;
  if (params.recipientPhone !== undefined)
    updateSet.recipientPhone = params.recipientPhone;
  if (params.staleStockDays !== undefined)
    updateSet.staleStockDays = params.staleStockDays;
  if (params.dueAlertThreshold !== undefined)
    updateSet.dueAlertThreshold = params.dueAlertThreshold;

  const [updated] = await db
    .update(evaBriefingPreferences)
    .set(updateSet)
    .where(eq(evaBriefingPreferences.organizationId, params.organizationId))
    .returning();

  return updated;
}

export interface BriefingDispatchResult {
  emailStatus: "sent" | "skipped_disabled" | "skipped_no_config" | "failed";
  whatsappStatus: "queued" | "skipped_disabled" | "skipped_no_config" | "failed";
  error?: string;
}

export async function dispatchDailyBriefingForOrg(params: {
  organizationId: string;
  briefing: EvaInsight;
}): Promise<BriefingDispatchResult> {
  const [prefs] = await db
    .select()
    .from(evaBriefingPreferences)
    .where(eq(evaBriefingPreferences.organizationId, params.organizationId))
    .limit(1);

  if (!prefs || !prefs.enabled) {
    return {
      emailStatus: "skipped_disabled",
      whatsappStatus: "skipped_disabled",
    };
  }

  let emailStatus: BriefingDispatchResult["emailStatus"] = "skipped_disabled";
  let whatsappStatus: BriefingDispatchResult["whatsappStatus"] =
    "skipped_disabled";

  if (prefs.deliverEmail && prefs.recipientEmail) {
    try {
      const [shopEmailCfg, sysEmailCfg, firstShop] = await Promise.all([
        getEmailConfig(params.organizationId).catch(() => null),
        getEmailSystemConfig(params.organizationId).catch(() => null),
        db
          .select({ id: shops.id })
          .from(shops)
          .where(eq(shops.organizationId, params.organizationId))
          .limit(1),
      ]);

      const htmlBody = `
        <div style="font-family: sans-serif; color: #0f172a;">
          <h2 style="margin-bottom: 8px;">${params.briefing.title}</h2>
          <p style="line-height: 1.5;">${params.briefing.summary}</p>
        </div>
      `;

      if (shopEmailCfg && firstShop[0]?.id) {
        const res = await sendShopEmail({
          shopId: firstShop[0].id,
          organizationId: params.organizationId,
          recipientEmail: prefs.recipientEmail,
          subject: params.briefing.title,
          htmlContent: htmlBody,
          textContent: params.briefing.summary,
          priority: "STANDARD",
        });
        emailStatus = res.success ? "sent" : "failed";
      } else if (sysEmailCfg) {
        const res = await sendSystemNotificationEmail({
          organizationId: params.organizationId,
          recipientEmail: prefs.recipientEmail,
          subject: params.briefing.title,
          htmlContent: htmlBody,
          textContent: params.briefing.summary,
        });
        emailStatus = res.success ? "sent" : "failed";
      } else {
        emailStatus = "skipped_no_config";
      }
    } catch {
      emailStatus = "failed";
    }
  }

  if (prefs.deliverWhatsapp && prefs.recipientPhone) {
    try {
      const [waCfg] = await db
        .select({ id: whatsappConfigs.id })
        .from(whatsappConfigs)
        .where(
          and(
            eq(whatsappConfigs.organizationId, params.organizationId),
            eq(whatsappConfigs.status, "CONNECTED")
          )
        )
        .limit(1);

      if (!waCfg) {
        whatsappStatus = "skipped_no_config";
      } else {
        await db.insert(whatsappDispatchQueue).values({
          organizationId: params.organizationId,
          recipientPhone: prefs.recipientPhone,
          messageText: `${params.briefing.title}\n\n${params.briefing.summary}`,
          mediaType: "TEXT",
          templateKey: "eva_daily_briefing",
          metadata: { insightId: params.briefing.id },
          status: "PENDING",
        });
        whatsappStatus = "queued";
      }
    } catch {
      whatsappStatus = "failed";
    }
  }

  if (emailStatus === "sent" || whatsappStatus === "queued") {
    await db
      .update(evaBriefingPreferences)
      .set({ lastBriefingSentAt: new Date(), updatedAt: new Date() })
      .where(eq(evaBriefingPreferences.id, prefs.id));
  }

  return { emailStatus, whatsappStatus };
}
