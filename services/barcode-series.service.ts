"use server";

import { db } from "@/lib/drizzle";
import { inventory, organizations, shops } from "@/db/schema";
import { and, asc, eq, or, sql } from "drizzle-orm";
import {
  BARCODE_CATEGORIES,
  mergeBarcodeSeriesConfig,
  resolveRuleForCategory,
  formatBarcodeCode,
  sanitizeCodeAffix,
  type BarcodeSeriesConfig,
  type BarcodeCategoryKey,
  type BarcodeCategorySeed,
  type StoreBarcodeSeriesSeeds,
} from "@/utils/barcode-series";

export interface BarcodeSeriesShopSummary {
  id: string;
  name: string;
  address: string | null;
  hasOverride: boolean;
  config: BarcodeSeriesConfig;
}

export interface BarcodeSeriesOverview {
  orgConfig: BarcodeSeriesConfig;
  shops: BarcodeSeriesShopSummary[];
}

export async function getEffectiveBarcodeSeries(
  organizationId: string,
  shopId?: string | null
): Promise<{
  config: BarcodeSeriesConfig;
  source: "shop" | "org";
  ownerShopId: string | null;
}> {
  const [orgRows, shopRows] = await Promise.all([
    db
      .select({ settings: organizations.settings })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1),
    shopId
      ? db
          .select({ id: shops.id, settings: shops.settings })
          .from(shops)
          .where(and(eq(shops.id, shopId), eq(shops.organizationId, organizationId)))
          .limit(1)
      : Promise.resolve([]),
  ]);

  const orgSettings = (orgRows[0]?.settings as Record<string, any>) || {};
  const shopSettings = (shopRows[0]?.settings as Record<string, any>) || {};

  if (shopRows[0] && shopSettings.barcodeSeries && typeof shopSettings.barcodeSeries === "object") {
    return {
      config: mergeBarcodeSeriesConfig(shopSettings.barcodeSeries),
      source: "shop",
      ownerShopId: shopRows[0].id,
    };
  }

  return {
    config: mergeBarcodeSeriesConfig(orgSettings.barcodeSeries),
    source: "org",
    ownerShopId: null,
  };
}

export async function getBarcodeSeriesOverview(
  organizationId: string
): Promise<BarcodeSeriesOverview> {
  const [orgRows, shopList] = await Promise.all([
    db
      .select({ settings: organizations.settings })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1),
    db
      .select({
        id: shops.id,
        name: shops.name,
        address: shops.address,
        settings: shops.settings,
      })
      .from(shops)
      .where(eq(shops.organizationId, organizationId))
      .orderBy(asc(shops.name), asc(shops.createdAt)),
  ]);

  const orgSettings = (orgRows[0]?.settings as Record<string, any>) || {};
  const orgConfig = mergeBarcodeSeriesConfig(orgSettings.barcodeSeries);

  const mappedShops: BarcodeSeriesShopSummary[] = shopList.map((s) => {
    const sSettings = (s.settings as Record<string, any>) || {};
    const hasOverride = Boolean(sSettings.barcodeSeries && typeof sSettings.barcodeSeries === "object");
    return {
      id: s.id,
      name: s.name,
      address: s.address,
      hasOverride,
      config: hasOverride ? mergeBarcodeSeriesConfig(sSettings.barcodeSeries) : orgConfig,
    };
  });

  return {
    orgConfig,
    shops: mappedShops,
  };
}

export async function saveBarcodeSeriesSettings(params: {
  organizationId: string;
  shopId?: string | null; // null or "org" = organization default
  config: Partial<BarcodeSeriesConfig>;
}): Promise<BarcodeSeriesConfig> {
  const normalized = mergeBarcodeSeriesConfig(params.config);

  if (params.shopId && params.shopId !== "org") {
    const [existing] = await db
      .select({ id: shops.id, settings: shops.settings })
      .from(shops)
      .where(
        and(
          eq(shops.id, params.shopId),
          eq(shops.organizationId, params.organizationId)
        )
      )
      .limit(1);

    if (!existing) {
      throw new Error("Store not found for this organization.");
    }

    await db
      .update(shops)
      .set({
        settings: sql`COALESCE(${shops.settings}, '{}'::jsonb) || ${JSON.stringify({ barcodeSeries: normalized })}::jsonb`,
        updatedAt: new Date(),
      })
      .where(eq(shops.id, existing.id));

    return normalized;
  }

  const [existingOrg] = await db
    .select({ id: organizations.id, settings: organizations.settings })
    .from(organizations)
    .where(eq(organizations.id, params.organizationId))
    .limit(1);

  if (!existingOrg) {
    throw new Error("Organization not found.");
  }

  await db
    .update(organizations)
    .set({
      settings: sql`COALESCE(${organizations.settings}, '{}'::jsonb) || ${JSON.stringify({ barcodeSeries: normalized })}::jsonb`,
      updatedAt: new Date(),
    })
    .where(eq(organizations.id, existingOrg.id));

  return normalized;
}

export async function resetShopBarcodeSeriesOverride(
  organizationId: string,
  shopId: string
): Promise<void> {
  const [existing] = await db
    .select({ id: shops.id, settings: shops.settings })
    .from(shops)
    .where(and(eq(shops.id, shopId), eq(shops.organizationId, organizationId)))
    .limit(1);

  if (!existing) return;
  const prevSettings = { ...((existing.settings as Record<string, any>) || {}) };
  delete prevSettings.barcodeSeries;

  await db
    .update(shops)
    .set({
      settings: prevSettings,
      updatedAt: new Date(),
    })
    .where(eq(shops.id, existing.id));
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function getMaxExistingSequenceNumber(
  organizationId: string,
  prefix: string,
  suffix: string,
  separator: string
): Promise<number> {
  const cleanPrefix = sanitizeCodeAffix(prefix, 8);
  const cleanSuffix = sanitizeCodeAffix(suffix, 6);
  const sep = escapeRegex(separator || "");
  const pattern = `^${escapeRegex(cleanPrefix)}${sep}([0-9]+)${cleanSuffix ? `${sep}${escapeRegex(cleanSuffix)}` : ""}$`;

  const result = await db
    .select({
      maxNum: sql<number>`GREATEST(
        COALESCE(MAX((regexp_match(upper(${inventory.sku}), ${pattern}))[1]::bigint), 0),
        COALESCE(MAX((regexp_match(upper(${inventory.productCode}), ${pattern}))[1]::bigint), 0)
      )::int`,
    })
    .from(inventory)
    .where(
      and(
        eq(inventory.organizationId, organizationId),
        or(
          and(sql`${inventory.sku} IS NOT NULL`, sql`upper(${inventory.sku}) ~ ${pattern}`),
          and(sql`${inventory.productCode} IS NOT NULL`, sql`upper(${inventory.productCode}) ~ ${pattern}`)
        )
      )
    );

  return Number(result[0]?.maxNum || 0);
}

/**
 * Collision-safe allocator for blank Product Codes / SKUs.
 * Checks both configured `nextNumber` and live MAX numeric sequence in `inventory`
 * for the same prefix/suffix, then persists the incremented `nextNumber`.
 */
export async function allocateNextBarcodeCodes(params: {
  organizationId: string;
  shopId?: string | null;
  categories: string[];
}): Promise<string[]> {
  if (!params.categories.length) return [];

  const { config, source, ownerShopId } = await getEffectiveBarcodeSeries(
    params.organizationId,
    params.shopId
  );

  const workingConfig = mergeBarcodeSeriesConfig(config);
  const nextByBucket = new Map<string, number>();
  const generated: string[] = [];

  for (const rawCat of params.categories) {
    const { key, rule } = resolveRuleForCategory(workingConfig, rawCat);
    if (!workingConfig.enabled || !rule.enabled) {
      generated.push("");
      continue;
    }
    const bucketKey = `${key}|${rule.prefix}|${rule.suffix}|${rule.separator}`;

    let nextNum = nextByBucket.get(bucketKey);
    if (nextNum === undefined) {
      const dbMax = await getMaxExistingSequenceNumber(
        params.organizationId,
        rule.prefix,
        rule.suffix,
        rule.separator
      );
      nextNum = Math.max(rule.nextNumber, dbMax + 1);
    }

    const code = formatBarcodeCode(rule, nextNum);
    generated.push(code);
    nextNum += 1;
    nextByBucket.set(bucketKey, nextNum);

    if (key === "GLOBAL") {
      workingConfig.nextNumber = nextNum;
    } else {
      workingConfig.categories[key as BarcodeCategoryKey].nextNumber = nextNum;
    }
  }

  // Persist updated counters back to the owning scope (store override or org default)
  await saveBarcodeSeriesSettings({
    organizationId: params.organizationId,
    shopId: source === "shop" && ownerShopId ? ownerShopId : "org",
    config: workingConfig,
  });

  return generated;
}

export async function previewNextBarcodeCodes(params: {
  organizationId: string;
  shopId?: string | null;
  categories: string[];
}): Promise<string[]> {
  if (!params.categories.length) return [];

  const { config } = await getEffectiveBarcodeSeries(params.organizationId, params.shopId);
  const nextByBucket = new Map<string, number>();
  const results: string[] = [];

  for (const rawCat of params.categories) {
    const { key, rule } = resolveRuleForCategory(config, rawCat);
    if (!config.enabled || !rule.enabled) {
      results.push("");
      continue;
    }
    const bucketKey = `${key}|${rule.prefix}|${rule.suffix}|${rule.separator}`;
    let nextNum = nextByBucket.get(bucketKey);
    if (nextNum === undefined) {
      const dbMax = await getMaxExistingSequenceNumber(
        params.organizationId,
        rule.prefix,
        rule.suffix,
        rule.separator
      );
      nextNum = Math.max(rule.nextNumber, dbMax + 1);
    }
    results.push(formatBarcodeCode(rule, nextNum));
    nextByBucket.set(bucketKey, nextNum + 1);
  }

  return results;
}

export async function getStoreBarcodeSeriesSeeds(
  organizationId: string,
  shopId?: string | null
): Promise<StoreBarcodeSeriesSeeds> {
  const { config } = await getEffectiveBarcodeSeries(organizationId, shopId);

  const globalMax = await getMaxExistingSequenceNumber(
    organizationId,
    config.defaultPrefix,
    config.defaultSuffix,
    config.separator
  );
  const globalNext = Math.max(config.nextNumber, globalMax + 1);

  const categoryEntries = await Promise.all(
    BARCODE_CATEGORIES.map(async (meta) => {
      const rule = config.categories[meta.key];
      const dbMax = await getMaxExistingSequenceNumber(
        organizationId,
        rule.prefix,
        rule.suffix,
        rule.separator
      );
      const nextNumber = Math.max(rule.nextNumber, dbMax + 1);
      const seed: BarcodeCategorySeed = {
        enabled: rule.enabled,
        code: formatBarcodeCode(rule, nextNumber),
        prefix: rule.prefix,
        suffix: rule.suffix,
        separator: rule.separator,
        paddingDigits: rule.paddingDigits,
        nextNumber,
      };
      return [meta.key, seed] as const;
    })
  );

  const byCategory = {} as Record<BarcodeCategoryKey, BarcodeCategorySeed>;
  for (const [k, seed] of categoryEntries) {
    byCategory[k] = seed;
  }

  return {
    enabled: config.enabled,
    autoFillOnBlank: config.autoFillOnBlank,
    mode: config.mode,
    global: {
      enabled: config.enabled,
      code: formatBarcodeCode(
        {
          prefix: config.defaultPrefix,
          suffix: config.defaultSuffix,
          separator: config.separator,
          paddingDigits: config.paddingDigits,
        },
        globalNext
      ),
      prefix: config.defaultPrefix,
      suffix: config.defaultSuffix,
      separator: config.separator,
      paddingDigits: config.paddingDigits,
      nextNumber: globalNext,
    },
    byCategory,
  };
}

/**
 * Advances configured `nextNumber` counters when pre-suggested client barcodes
 * matching the store/org series are committed cleanly.
 */
export async function syncBarcodeSeriesCountersFromCodes(params: {
  organizationId: string;
  shopId?: string | null;
  entries: Array<{ code: string; category?: string | null }>;
}): Promise<void> {
  if (!params.entries.length) return;
  const { config, source, ownerShopId } = await getEffectiveBarcodeSeries(
    params.organizationId,
    params.shopId
  );
  if (!config.enabled) return;

  const workingConfig = mergeBarcodeSeriesConfig(config);
  let mutated = false;

  for (const entry of params.entries) {
    const clean = (entry.code || "").trim().toUpperCase();
    if (!clean) continue;
    const { key, rule } = resolveRuleForCategory(workingConfig, entry.category);
    if (!rule.enabled) continue;
    const cleanPrefix = sanitizeCodeAffix(rule.prefix, 8);
    const cleanSuffix = sanitizeCodeAffix(rule.suffix, 6);
    const sep = escapeRegex(rule.separator || "");
    const regex = new RegExp(
      `^${escapeRegex(cleanPrefix)}${sep}([0-9]+)${cleanSuffix ? `${sep}${escapeRegex(cleanSuffix)}` : ""}$`
    );
    const match = clean.match(regex);
    if (!match?.[1]) continue;
    const seqNum = parseInt(match[1], 10);
    if (isNaN(seqNum) || seqNum < 1) continue;

    if (key === "GLOBAL") {
      if (seqNum + 1 > workingConfig.nextNumber) {
        workingConfig.nextNumber = seqNum + 1;
        mutated = true;
      }
    } else {
      const catRule = workingConfig.categories[key as BarcodeCategoryKey];
      if (catRule && seqNum + 1 > catRule.nextNumber) {
        catRule.nextNumber = seqNum + 1;
        mutated = true;
      }
    }
  }

  if (mutated) {
    await saveBarcodeSeriesSettings({
      organizationId: params.organizationId,
      shopId: source === "shop" && ownerShopId ? ownerShopId : "org",
      config: workingConfig,
    });
  }
}
