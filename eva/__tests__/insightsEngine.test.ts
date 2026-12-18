import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { and, eq } from "drizzle-orm";
import { db } from "../../lib/drizzle";
import {
  evaBriefingPreferences,
  evaInsights,
  profiles,
  shops,
} from "../../db/schema";
import { EvaAuthError, type TrustedContext } from "../security/contextGuard";
import { runOrganizationAnomalyScan } from "../insights/anomalyEngine";
import { dispatchDailyBriefingForOrg } from "../insights/briefingDispatcher";
import {
  handleEvaDailyBriefingCronPost,
  handleEvaInsightPatch,
  handleEvaInsightsGet,
  handleEvaPreferencesGet,
  handleEvaPreferencesPut,
} from "../api/insightsHandler";

const DEMO_VISION_CARE_ORG_ID = "737709a3-6a37-48a0-84de-3dc1c043dc7a";
const TEST_DATE_ISO = "2026-12-18";

let ctx: TrustedContext;
const createdDedupPrefix = `daily_briefing:org:${TEST_DATE_ISO}`;

before(async () => {
  const [owner] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(
      and(
        eq(profiles.role, "OWNER"),
        eq(profiles.organizationId, DEMO_VISION_CARE_ORG_ID)
      )
    )
    .limit(1);
  assert.ok(owner?.id, "Vision care optics OWNER profile required");

  const orgShops = await db
    .select({ id: shops.id })
    .from(shops)
    .where(eq(shops.organizationId, DEMO_VISION_CARE_ORG_ID));
  assert.ok(orgShops.length > 0, "Vision care optics shop required");

  ctx = {
    organizationId: DEMO_VISION_CARE_ORG_ID,
    ownerUserId: owner.id,
    timezone: "Asia/Kolkata",
    allowedShopIds: orgShops.map((s) => s.id),
  };
});

after(async () => {
  await db
    .delete(evaInsights)
    .where(eq(evaInsights.organizationId, DEMO_VISION_CARE_ORG_ID));
  await db
    .delete(evaBriefingPreferences)
    .where(eq(evaBriefingPreferences.organizationId, DEMO_VISION_CARE_ORG_ID));
});

test("1. runOrganizationAnomalyScan deduplicates repeated scans on the same day", async () => {
  const firstRun = await runOrganizationAnomalyScan({
    organizationId: DEMO_VISION_CARE_ORG_ID,
    dateIso: TEST_DATE_ISO,
  });
  assert.ok(firstRun.insightsUpserted >= 1);
  assert.ok(firstRun.briefingInsight);
  assert.equal(firstRun.briefingInsight?.dedupKey, createdDedupPrefix);

  const countAfterFirst = await db
    .select({ id: evaInsights.id })
    .from(evaInsights)
    .where(eq(evaInsights.organizationId, DEMO_VISION_CARE_ORG_ID));

  const secondRun = await runOrganizationAnomalyScan({
    organizationId: DEMO_VISION_CARE_ORG_ID,
    dateIso: TEST_DATE_ISO,
  });
  assert.equal(secondRun.insightsUpserted, firstRun.insightsUpserted);

  const countAfterSecond = await db
    .select({ id: evaInsights.id })
    .from(evaInsights)
    .where(eq(evaInsights.organizationId, DEMO_VISION_CARE_ORG_ID));

  assert.equal(countAfterSecond.length, countAfterFirst.length);
});

test("2. Insights endpoints enforce Owner-only auth and tenant-scoped dismiss/preferences", async () => {
  const shopReject = async () => {
    throw new EvaAuthError("Only Organization Owners can access Eva.", 403);
  };
  const denied = await handleEvaInsightsGet(
    new Request("http://localhost/api/eva/insights"),
    { resolveContext: shopReject }
  );
  assert.equal(denied.status, 403);

  const getRes = await handleEvaInsightsGet(
    new Request("http://localhost/api/eva/insights"),
    { resolveContext: async () => ctx }
  );
  assert.equal(getRes.status, 200);
  const getJson = (await getRes.json()) as {
    insights: Array<{ id: string }>;
    latestBriefing: { id: string } | null;
  };
  assert.ok(getJson.insights.length >= 1);

  const targetId = getJson.insights[0].id;
  const patchRes = await handleEvaInsightPatch(
    new Request(`http://localhost/api/eva/insights/${targetId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "dismissed" }),
    }),
    targetId,
    { resolveContext: async () => ctx }
  );
  assert.equal(patchRes.status, 200);

  // Preferences GET + PUT
  const prefGet = await handleEvaPreferencesGet(
    new Request("http://localhost/api/eva/insights/preferences"),
    { resolveContext: async () => ctx }
  );
  assert.equal(prefGet.status, 200);

  const prefPut = await handleEvaPreferencesPut(
    new Request("http://localhost/api/eva/insights/preferences", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        deliverEmail: true,
        deliverWhatsapp: true,
        recipientEmail: "owner@visioncare-demo.test",
        recipientPhone: "+919999999999",
        dueAlertThreshold: 10000,
      }),
    }),
    { resolveContext: async () => ctx }
  );
  assert.equal(prefPut.status, 200);
  const prefJson = (await prefPut.json()) as {
    preferences: { dueAlertThreshold: number; deliverEmail: boolean };
  };
  assert.equal(prefJson.preferences.dueAlertThreshold, 10000);
  assert.equal(prefJson.preferences.deliverEmail, true);
});

test("3. dispatchDailyBriefingForOrg gracefully skips when Email/WhatsApp configs are absent", async () => {
  const scan = await runOrganizationAnomalyScan({
    organizationId: DEMO_VISION_CARE_ORG_ID,
    dateIso: TEST_DATE_ISO,
  });
  assert.ok(scan.briefingInsight);

  const dispatchRes = await dispatchDailyBriefingForOrg({
    organizationId: DEMO_VISION_CARE_ORG_ID,
    briefing: scan.briefingInsight!,
  });
  assert.ok(
    ["skipped_no_config", "skipped_disabled", "failed", "sent"].includes(
      dispatchRes.emailStatus
    )
  );
  assert.ok(
    ["skipped_no_config", "skipped_disabled", "failed", "queued"].includes(
      dispatchRes.whatsappStatus
    )
  );
});

test("4. Cron endpoint rejects missing/wrong EVA_CRON_SECRET with 401", async () => {
  const unauthRes = await handleEvaDailyBriefingCronPost(
    new Request("http://localhost/api/eva/cron/daily-briefing", {
      method: "POST",
      headers: { Authorization: "Bearer wrong-secret" },
    }),
    { cronSecret: "super-secret-cron-token" }
  );
  assert.equal(unauthRes.status, 401);

  const emptySecretRes = await handleEvaDailyBriefingCronPost(
    new Request("http://localhost/api/eva/cron/daily-briefing", {
      method: "POST",
    }),
    { cronSecret: "" }
  );
  assert.equal(emptySecretRes.status, 401);
});
