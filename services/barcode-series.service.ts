"use server";

import { db } from "@/lib/drizzle";
import { inventory, organizations, purchaseOrderItems, purchaseOrders, shops } from "@/db/schema";
import { and, asc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { getUniqueBarcodePerStockUnit } from "./customization.service";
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
  /** Live ongoing highest sequence number used across the org keyed by `prefix|suffix|separator` */
  orgDbMaxByBucket: Record<string, number>;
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

  // Collect every unique (prefix, suffix, separator) bucket across org + all shops
  const uniqueBuckets = new Map<string, { prefix: string; suffix: string; separator: string }>();
  const registerBuckets = (cfg: BarcodeSeriesConfig) => {
    const gk = `${cfg.defaultPrefix}|${cfg.defaultSuffix}|${cfg.separator}`;
    if (!uniqueBuckets.has(gk)) {
      uniqueBuckets.set(gk, {
        prefix: cfg.defaultPrefix,
        suffix: cfg.defaultSuffix,
        separator: cfg.separator,
      });
    }
    for (const meta of BARCODE_CATEGORIES) {
      const r = cfg.categories[meta.key];
      const bk = `${r.prefix}|${r.suffix}|${r.separator}`;
      if (!uniqueBuckets.has(bk)) {
        uniqueBuckets.set(bk, {
          prefix: r.prefix,
          suffix: r.suffix,
          separator: r.separator,
        });
      }
    }
  };
  registerBuckets(orgConfig);
  mappedShops.forEach((s) => registerBuckets(s.config));

  const orgDbMaxByBucket: Record<string, number> = {};
  await Promise.all(
    Array.from(uniqueBuckets.entries()).map(async ([bucketKey, b]) => {
      orgDbMaxByBucket[bucketKey] = await getMaxExistingSequenceNumber(
        organizationId,
        b.prefix,
        b.suffix,
        b.separator
      );
    })
  );

  return {
    orgConfig,
    shops: mappedShops,
    orgDbMaxByBucket,
  };
}

export async function saveBarcodeSeriesSettings(params: {
  organizationId: string;
  shopId?: string | null; // null or "org" = organization default
  config: Partial<BarcodeSeriesConfig>;
}): Promise<BarcodeSeriesConfig> {
  const normalized = mergeBarcodeSeriesConfig(params.config);

  const collectBuckets = (cfg: BarcodeSeriesConfig) => {
    const map = new Map<string, number>();
    const setMax = (k: string, v: number) => {
      const prev = map.get(k) || 0;
      if (v > prev) map.set(k, v);
    };
    setMax(`${cfg.defaultPrefix}|${cfg.defaultSuffix}|${cfg.separator}`, cfg.nextNumber);
    for (const meta of BARCODE_CATEGORIES) {
      const r = cfg.categories[meta.key];
      setMax(`${r.prefix}|${r.suffix}|${r.separator}`, r.nextNumber);
    }
    return map;
  };
  const savedBuckets = collectBuckets(normalized);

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

    await syncSiblingBarcodeBuckets(params.organizationId, existing.id, savedBuckets, "sync_exact");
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

  await syncSiblingBarcodeBuckets(params.organizationId, "org", savedBuckets, "sync_exact");
  return normalized;
}

/**
 * Keeps all org/store Barcode Series overrides sharing an identical `(prefix, suffix, separator)`
 * series synchronized so two stores sharing a series never generate overlapping sequences.
 */
async function syncSiblingBarcodeBuckets(
  organizationId: string,
  sourceScope: string,
  bucketNextNumbers: Map<string, number>,
  mode: "raise_only" | "sync_exact"
): Promise<void> {
  if (bucketNextNumbers.size === 0) return;

  const applyToConfig = (cfg: BarcodeSeriesConfig): { next: BarcodeSeriesConfig; changed: boolean } => {
    const next = mergeBarcodeSeriesConfig(cfg);
    let changed = false;

    const gk = `${next.defaultPrefix}|${next.defaultSuffix}|${next.separator}`;
    const targetGlobal = bucketNextNumbers.get(gk);
    if (targetGlobal !== undefined) {
      const shouldSet = mode === "sync_exact" ? next.nextNumber !== targetGlobal : targetGlobal > next.nextNumber;
      if (shouldSet) {
        next.nextNumber = targetGlobal;
        changed = true;
      }
    }

    for (const meta of BARCODE_CATEGORIES) {
      const r = next.categories[meta.key];
      const bk = `${r.prefix}|${r.suffix}|${r.separator}`;
      const targetNum = bucketNextNumbers.get(bk);
      if (targetNum !== undefined) {
        const shouldSet = mode === "sync_exact" ? r.nextNumber !== targetNum : targetNum > r.nextNumber;
        if (shouldSet) {
          next.categories[meta.key] = { ...r, nextNumber: targetNum };
          changed = true;
        }
      }
    }

    return { next, changed };
  };

  const [orgRows, allShops] = await Promise.all([
    sourceScope !== "org"
      ? db
          .select({ id: organizations.id, settings: organizations.settings })
          .from(organizations)
          .where(eq(organizations.id, organizationId))
          .limit(1)
      : Promise.resolve([]),
    db
      .select({ id: shops.id, settings: shops.settings })
      .from(shops)
      .where(eq(shops.organizationId, organizationId)),
  ]);

  if (orgRows[0]) {
    const orgSettings = (orgRows[0].settings as Record<string, any>) || {};
    if (orgSettings.barcodeSeries && typeof orgSettings.barcodeSeries === "object") {
      const { next, changed } = applyToConfig(orgSettings.barcodeSeries);
      if (changed) {
        await db
          .update(organizations)
          .set({
            settings: sql`COALESCE(${organizations.settings}, '{}'::jsonb) || ${JSON.stringify({ barcodeSeries: next })}::jsonb`,
            updatedAt: new Date(),
          })
          .where(eq(organizations.id, orgRows[0].id));
      }
    }
  }

  for (const s of allShops) {
    if (s.id === sourceScope) continue;
    const sSettings = (s.settings as Record<string, any>) || {};
    if (!sSettings.barcodeSeries || typeof sSettings.barcodeSeries !== "object") continue;
    const { next, changed } = applyToConfig(sSettings.barcodeSeries);
    if (changed) {
      await db
        .update(shops)
        .set({
          settings: sql`COALESCE(${shops.settings}, '{}'::jsonb) || ${JSON.stringify({ barcodeSeries: next })}::jsonb`,
          updatedAt: new Date(),
        })
        .where(eq(shops.id, s.id));
    }
  }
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

  const [invRes, poRes] = await Promise.all([
    db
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
      ),
    db
      .select({
        maxNum: sql<number>`COALESCE(MAX((regexp_match(upper(${purchaseOrderItems.productCode}), ${pattern}))[1]::bigint), 0)::int`,
      })
      .from(purchaseOrderItems)
      .innerJoin(purchaseOrders, eq(purchaseOrderItems.purchaseOrderId, purchaseOrders.id))
      .where(
        and(
          eq(purchaseOrderItems.organizationId, organizationId),
          eq(purchaseOrders.status, "DRAFT"),
          sql`${purchaseOrderItems.productCode} IS NOT NULL`,
          sql`upper(${purchaseOrderItems.productCode}) ~ ${pattern}`
        )
      ),
  ]);

  return Math.max(Number(invRes[0]?.maxNum || 0), Number(poRes[0]?.maxNum || 0));
}

/**
 * Checks whether a candidate code is already in use by ANY store within the organization
 * (across both `inventory` and `purchase_order_items`).
 */
export async function isCodeUsedInOrganization(
  organizationId: string,
  code: string
): Promise<boolean> {
  const clean = (code || "").trim();
  if (!organizationId || !clean) return false;

  const [[invMatch], [poMatch]] = await Promise.all([
    db
      .select({ id: inventory.id })
      .from(inventory)
      .where(
        and(
          eq(inventory.organizationId, organizationId),
          or(ilike(inventory.sku, clean), ilike(inventory.productCode, clean))
        )
      )
      .limit(1),
    db
      .select({ id: purchaseOrderItems.id })
      .from(purchaseOrderItems)
      .where(
        and(
          eq(purchaseOrderItems.organizationId, organizationId),
          ilike(purchaseOrderItems.productCode, clean)
        )
      )
      .limit(1),
  ]);

  return Boolean(invMatch || poMatch);
}

/**
 * Finds the highest configured `nextNumber` across the organization and all sibling stores
 * for any rule sharing the exact `(prefix, suffix, separator)` bucket, ensuring two stores
 * sharing a series cannot drift out of sync.
 */
async function getOrgBucketCounterFloor(
  organizationId: string,
  prefix: string,
  suffix: string,
  separator: string
): Promise<number> {
  const [orgRows, shopList] = await Promise.all([
    db
      .select({ settings: organizations.settings })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1),
    db
      .select({ settings: shops.settings })
      .from(shops)
      .where(eq(shops.organizationId, organizationId)),
  ]);

  const targetKey = `${sanitizeCodeAffix(prefix, 8)}|${sanitizeCodeAffix(suffix, 6)}|${separator || ""}`;
  let floor = 1;

  const scanConfig = (rawCfg: any) => {
    if (!rawCfg || typeof rawCfg !== "object") return;
    const cfg = mergeBarcodeSeriesConfig(rawCfg);
    const gk = `${cfg.defaultPrefix}|${cfg.defaultSuffix}|${cfg.separator}`;
    if (gk === targetKey && cfg.nextNumber > floor) {
      floor = cfg.nextNumber;
    }
    for (const meta of BARCODE_CATEGORIES) {
      const r = cfg.categories[meta.key];
      const bk = `${r.prefix}|${r.suffix}|${r.separator}`;
      if (bk === targetKey && r.nextNumber > floor) {
        floor = r.nextNumber;
      }
    }
  };

  scanConfig((orgRows[0]?.settings as Record<string, any>)?.barcodeSeries);
  for (const s of shopList) {
    scanConfig((s.settings as Record<string, any>)?.barcodeSeries);
  }
  return floor;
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
  forceSeries?: boolean;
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
    if (!params.forceSeries && (!workingConfig.enabled || !rule.enabled)) {
      generated.push("");
      continue;
    }
    const bucketKey = `${key}|${rule.prefix}|${rule.suffix}|${rule.separator}`;

    let nextNum = nextByBucket.get(bucketKey);
    if (nextNum === undefined) {
      const [dbMax, orgFloor] = await Promise.all([
        getMaxExistingSequenceNumber(
          params.organizationId,
          rule.prefix,
          rule.suffix,
          rule.separator
        ),
        getOrgBucketCounterFloor(
          params.organizationId,
          rule.prefix,
          rule.suffix,
          rule.separator
        ),
      ]);
      nextNum = Math.max(rule.nextNumber, orgFloor, dbMax + 1);
    }

    let code = formatBarcodeCode(rule, nextNum);
    for (let guard = 0; guard < 100; guard++) {
      const existsOrg = await isCodeUsedInOrganization(params.organizationId, code);
      if (!existsOrg) break;
      nextNum += 1;
      code = formatBarcodeCode(rule, nextNum);
    }
    generated.push(code);
    nextNum += 1;
    nextByBucket.set(bucketKey, nextNum);

    if (key === "GLOBAL") {
      workingConfig.nextNumber = nextNum;
    } else {
      workingConfig.categories[key as BarcodeCategoryKey].nextNumber = nextNum;
    }
  }

  // Persist updated counters back to the owning scope AND sibling stores sharing the same bucket
  const ownerScope = source === "shop" && ownerShopId ? ownerShopId : "org";
  await saveBarcodeSeriesSettings({
    organizationId: params.organizationId,
    shopId: ownerScope,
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
      const [dbMax, orgFloor] = await Promise.all([
        getMaxExistingSequenceNumber(
          params.organizationId,
          rule.prefix,
          rule.suffix,
          rule.separator
        ),
        getOrgBucketCounterFloor(
          params.organizationId,
          rule.prefix,
          rule.suffix,
          rule.separator
        ),
      ]);
      nextNum = Math.max(rule.nextNumber, orgFloor, dbMax + 1);
    }
    let code = formatBarcodeCode(rule, nextNum);
    for (let guard = 0; guard < 50; guard++) {
      const existsOrg = await isCodeUsedInOrganization(params.organizationId, code);
      if (!existsOrg) break;
      nextNum += 1;
      code = formatBarcodeCode(rule, nextNum);
    }
    results.push(code);
    nextByBucket.set(bucketKey, nextNum + 1);
  }

  return results;
}

export async function getStoreBarcodeSeriesSeeds(
  organizationId: string,
  shopId?: string | null
): Promise<StoreBarcodeSeriesSeeds> {
  const [{ config }, uniqueBarcodePerUnit] = await Promise.all([
    getEffectiveBarcodeSeries(organizationId, shopId),
    getUniqueBarcodePerStockUnit(organizationId, shopId),
  ]);

  const [globalMax, globalOrgFloor] = await Promise.all([
    getMaxExistingSequenceNumber(
      organizationId,
      config.defaultPrefix,
      config.defaultSuffix,
      config.separator
    ),
    getOrgBucketCounterFloor(
      organizationId,
      config.defaultPrefix,
      config.defaultSuffix,
      config.separator
    ),
  ]);
  let globalNext = Math.max(config.nextNumber, globalOrgFloor, globalMax + 1);
  let globalCode = formatBarcodeCode(
    {
      prefix: config.defaultPrefix,
      suffix: config.defaultSuffix,
      separator: config.separator,
      paddingDigits: config.paddingDigits,
    },
    globalNext
  );
  for (let guard = 0; guard < 25; guard++) {
    const existsOrg = await isCodeUsedInOrganization(organizationId, globalCode);
    if (!existsOrg) break;
    globalNext += 1;
    globalCode = formatBarcodeCode(
      {
        prefix: config.defaultPrefix,
        suffix: config.defaultSuffix,
        separator: config.separator,
        paddingDigits: config.paddingDigits,
      },
      globalNext
    );
  }

  const categoryEntries = await Promise.all(
    BARCODE_CATEGORIES.map(async (meta) => {
      const rule = config.categories[meta.key];
      const [dbMax, orgFloor] = await Promise.all([
        getMaxExistingSequenceNumber(
          organizationId,
          rule.prefix,
          rule.suffix,
          rule.separator
        ),
        getOrgBucketCounterFloor(
          organizationId,
          rule.prefix,
          rule.suffix,
          rule.separator
        ),
      ]);
      let nextNumber = Math.max(rule.nextNumber, orgFloor, dbMax + 1);
      let code = formatBarcodeCode(rule, nextNumber);
      for (let guard = 0; guard < 25; guard++) {
        const existsOrg = await isCodeUsedInOrganization(organizationId, code);
        if (!existsOrg) break;
        nextNumber += 1;
        code = formatBarcodeCode(rule, nextNumber);
      }
      const seed: BarcodeCategorySeed = {
        enabled: rule.enabled,
        code,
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
    uniqueBarcodePerUnit,
    mode: config.mode,
    global: {
      enabled: config.enabled,
      code: globalCode,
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

/**
 * Batch-checks which candidate codes from `candidates` already exist anywhere in the organization
 * (`inventory.sku`, `inventory.productCode`, or `purchase_order_items.productCode`).
 */
export async function findUsedCodesInOrganization(
  organizationId: string,
  candidates: string[]
): Promise<Set<string>> {
  const cleanList = Array.from(
    new Set(candidates.map((c) => (c || "").trim().toUpperCase()).filter(Boolean))
  );
  const used = new Set<string>();
  if (!organizationId || cleanList.length === 0) return used;

  const [invMatches, poMatches] = await Promise.all([
    db
      .select({ sku: inventory.sku, productCode: inventory.productCode })
      .from(inventory)
      .where(
        and(
          eq(inventory.organizationId, organizationId),
          or(
            inArray(sql`upper(${inventory.sku})`, cleanList),
            inArray(sql`upper(${inventory.productCode})`, cleanList)
          )
        )
      ),
    db
      .select({ productCode: purchaseOrderItems.productCode })
      .from(purchaseOrderItems)
      .where(
        and(
          eq(purchaseOrderItems.organizationId, organizationId),
          inArray(sql`upper(${purchaseOrderItems.productCode})`, cleanList)
        )
      ),
  ]);

  for (const r of invMatches) {
    if (r.sku) used.add(r.sku.trim().toUpperCase());
    if (r.productCode) used.add(r.productCode.trim().toUpperCase());
  }
  for (const r of poMatches) {
    if (r.productCode) used.add(r.productCode.trim().toUpperCase());
  }
  return used;
}

/**
 * Allocates `count` strictly unique org-wide sequential barcodes for per-unit stock-in.
 * - Preserves non-colliding auto-suggested ranges or expands custom starting codes (`FR16699Z` -> `FR16708Z`).
 * - Falls back seamlessly to `allocateNextBarcodeCodes(..., forceSeries: true)` when collisions occur.
 * - Advances series counters atomically in Settings once allocated.
 */
export async function expandCodeRangeForUnits(params: {
  organizationId: string;
  shopId?: string | null;
  category: string;
  startCode?: string | null;
  isAutoGeneratedCode?: boolean;
  count: number;
  reservedCodes?: Set<string>;
}): Promise<string[]> {
  const safeCount = Math.max(1, Math.min(500, Math.round(params.count || 1)));
  const cleanStart = (params.startCode || "").trim().toUpperCase();
  const reserved = params.reservedCodes || new Set<string>();

  if (cleanStart) {
    const parsed = cleanStart.match(/^([A-Z0-9-]*?)([0-9]+)([A-Z]*)$/);
    const probeCandidates: string[] = [];
    if (parsed) {
      const prefix = parsed[1];
      const digits = parsed[2];
      const suffix = parsed[3];
      const startSeq = parseInt(digits, 10);
      for (let i = 0; i < safeCount + 40; i++) {
        probeCandidates.push(`${prefix}${String(startSeq + i).padStart(digits.length, "0")}${suffix}`);
      }
    } else {
      for (let i = 0; i < safeCount + 20; i++) {
        probeCandidates.push(i === 0 ? cleanStart : `${cleanStart}-${String(i + 1).padStart(2, "0")}`);
      }
    }

    const dbUsed = await findUsedCodesInOrganization(params.organizationId, probeCandidates);

    // If custom user code collided on unit #0, let callers catch or skip; if auto-generated collided anywhere, re-allocate cleanly
    const unitZeroTaken = dbUsed.has(cleanStart) || reserved.has(cleanStart);
    if (!unitZeroTaken || !params.isAutoGeneratedCode) {
      const result: string[] = [];
      for (const cand of probeCandidates) {
        if (result.length >= safeCount) break;
        if (!dbUsed.has(cand) && !reserved.has(cand)) {
          result.push(cand);
          reserved.add(cand);
        } else if (result.length === 0 && !params.isAutoGeneratedCode && cleanStart === cand) {
          // Caller's custom code already exists org-wide; allow standard allocation fallback if caller handles or fail
          break;
        }
      }
      if (result.length === safeCount) {
        await syncBarcodeSeriesCountersFromCodes({
          organizationId: params.organizationId,
          shopId: params.shopId,
          entries: result.map((code) => ({ code, category: params.category })),
        });
        return result;
      }
    }
  }

  // Allocate clean batch directly from org/store Barcode Series
  const generated: string[] = [];
  let safetyBatches = 0;
  while (generated.length < safeCount && safetyBatches < 10) {
    safetyBatches += 1;
    const needed = safeCount - generated.length;
    const batch = await allocateNextBarcodeCodes({
      organizationId: params.organizationId,
      shopId: params.shopId,
      categories: Array(needed).fill(params.category),
      forceSeries: true,
    });
    const dbUsed = await findUsedCodesInOrganization(params.organizationId, batch);
    for (const c of batch) {
      const up = (c || "").trim().toUpperCase();
      if (up && !dbUsed.has(up) && !reserved.has(up)) {
        generated.push(up);
        reserved.add(up);
        if (generated.length >= safeCount) break;
      }
    }
  }

  return generated;
}
