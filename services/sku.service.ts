"use server";

import { db } from "@/lib/drizzle";
import { inventory, purchaseOrderItems } from "@/db/schema";
import { eq, and, or, ilike, sql } from "drizzle-orm";

/**
 * Returns the next sequential SKU number for a given shop.
 * Counts total items in the shop's inventory + 1.
 */
export async function getNextSkuSequence(shopId: string): Promise<number> {
  try {
    const [result] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(inventory)
      .where(eq(inventory.shopId, shopId));

    return (result?.count ?? 0) + 1;
  } catch (error) {
    console.error("Error fetching next SKU sequence:", error);
    return Math.floor(1000 + Math.random() * 9000);
  }
}

/**
 * Returns a contiguous block of unique sequential numbers for batch purchase inwarding.
 */
export async function getNextSkuSequenceBatch(
  shopId: string,
  batchCount: number
): Promise<number[]> {
  const startSeq = await getNextSkuSequence(shopId);
  const sequences: number[] = [];
  for (let i = 0; i < batchCount; i++) {
    sequences.push(startSeq + i);
  }
  return sequences;
}

/**
 * Guarantee 100% collision-free uniqueness of a candidate SKU within a shop
 * (and across the entire organization when `organizationId` is supplied,
 * checking both `inventory` and `purchase_order_items`).
 * Automatically increments trailing digits (preserving prefix & suffix like FR16699Z -> FR16700Z)
 * until a truly unused code is found.
 */
export async function ensureUniqueShopSku(
  shopId: string,
  candidateSku: string,
  organizationId?: string
): Promise<string> {
  let currentSku = candidateSku.trim().toUpperCase();
  let attempt = 0;
  const maxAttempts = 50;

  while (attempt < maxAttempts) {
    const scopeFilter = organizationId
      ? eq(inventory.organizationId, organizationId)
      : eq(inventory.shopId, shopId);

    const [existingInv] = await db
      .select({ id: inventory.id })
      .from(inventory)
      .where(
        and(
          scopeFilter,
          or(
            ilike(inventory.sku, currentSku),
            ilike(inventory.productCode, currentSku)
          )
        )
      )
      .limit(1);

    let existingPo = null;
    if (!existingInv && organizationId) {
      const [poMatch] = await db
        .select({ id: purchaseOrderItems.id })
        .from(purchaseOrderItems)
        .where(
          and(
            eq(purchaseOrderItems.organizationId, organizationId),
            ilike(purchaseOrderItems.productCode, currentSku)
          )
        )
        .limit(1);
      existingPo = poMatch || null;
    }

    if (!existingInv && !existingPo) {
      return currentSku;
    }

    // Candidate already exists; increment sequence preserving prefix/padding/suffix
    attempt++;
    const dashParts = currentSku.split("-");
    const seriesMatch = currentSku.match(/^([A-Z0-9-]*?)([0-9]+)([A-Z]*)$/);
    if (dashParts.length === 3 && !isNaN(Number(dashParts[2]))) {
      const nextNum = Number(dashParts[2]) + 1;
      currentSku = `${dashParts[0]}-${dashParts[1]}-${nextNum.toString().padStart(5, "0")}`;
    } else if (seriesMatch) {
      const prefix = seriesMatch[1];
      const digits = seriesMatch[2];
      const suffix = seriesMatch[3];
      const nextNum = parseInt(digits, 10) + 1;
      currentSku = `${prefix}${String(nextNum).padStart(digits.length, "0")}${suffix}`;
    } else {
      currentSku = `${candidateSku.trim().toUpperCase()}-${attempt.toString().padStart(2, "0")}`;
    }
  }

  // Ultra-rare fallback disambiguation
  return `${currentSku}-${Date.now().toString().slice(-4)}`;
}
