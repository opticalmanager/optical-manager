import { db } from "@/lib/drizzle";
import { customers } from "@/db/schema";
import { and, eq, or, sql } from "drizzle-orm";

/**
 * Normalize an Indian/international phone string to its canonical 10-digit mobile number
 * when 10+ digits are present (stripping spaces, dashes, +91 / leading 0),
 * otherwise returning trimmed digits/string for short landlines.
 */
export function normalizePhone10(phone: string | null | undefined): string {
  if (!phone) return "";
  const digits = phone.replace(/\D/g, "");
  if (digits.length >= 10) {
    return digits.slice(-10);
  }
  return digits || phone.trim();
}

/**
 * Canonical person name normalization for exact cross-store identity matching:
 * trims leading/trailing spaces, collapses internal whitespace, and lowercases.
 * Deliberately does NOT fuzzy-match spelling variants.
 */
export function normalizeFullName(name: string | null | undefined): string {
  if (!name) return "";
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Shared org store/owner phones, dummy placeholder numbers, and generic walk-in names
 * that must NEVER be auto-merged into one identity across different patients.
 */
const EXCLUDED_AUTO_MERGE_PHONES = new Set(["9910064798", "9971721143"]);
const EXCLUDED_PLACEHOLDER_PHONES = new Set(["0000000000", "9999999999", "1234567890"]);
const EXCLUDED_GENERIC_NAMES = new Set(["cash", "legacy walk-in", "walk-in", "walk in"]);

export function isPlaceholderPhone(phone: string | null | undefined): boolean {
  const norm = normalizePhone10(phone);
  if (!norm) return true;
  if (/^0+$/.test(norm)) return true;
  return EXCLUDED_PLACEHOLDER_PHONES.has(norm);
}

export function isSameCustomerIdentity(
  candidate: { phone?: string | null; fullName?: string | null },
  targetPhone: string | null | undefined,
  targetName: string | null | undefined
): boolean {
  const normCandidatePhone = normalizePhone10(candidate.phone);
  const normTargetPhone = normalizePhone10(targetPhone);
  const normCandidateName = normalizeFullName(candidate.fullName);
  const normTargetName = normalizeFullName(targetName);

  if (!normCandidatePhone || !normTargetPhone || !normCandidateName || !normTargetName) {
    return false;
  }

  if (isPlaceholderPhone(normCandidatePhone) || isPlaceholderPhone(normTargetPhone)) {
    return false;
  }

  if (EXCLUDED_GENERIC_NAMES.has(normTargetName) || EXCLUDED_GENERIC_NAMES.has(normCandidateName)) {
    return false;
  }

  if (normCandidatePhone !== normTargetPhone) {
    return false;
  }

  // Even for shared store phones, never fuzzy match; only exact name+phone if intentionally same,
  // unless excluded during bulk merge. Wait: for POS/registration, if phone is a shared store phone,
  // we must still require exact normalized name match, or avoid false merges on walk-ins.
  if (EXCLUDED_AUTO_MERGE_PHONES.has(normTargetPhone)) {
    return normCandidateName === normTargetName;
  }

  return normCandidateName === normTargetName;
}

/**
 * Find an existing customer across the entire organization matching exact
 * (normalized 10-digit phone + normalized fullName), preserving family members
 * who share the same phone number as separate records.
 */
export async function findOrgCustomerByPhoneAndName(
  txOrDb: any,
  organizationId: string,
  phone: string | null | undefined,
  fullName: string | null | undefined
): Promise<{ id: string; shopId: string; registrationId: string; fullName: string; phone: string } | null> {
  const normPhone = normalizePhone10(phone);
  const normName = normalizeFullName(fullName);

  if (!normPhone || !normName || isPlaceholderPhone(normPhone) || EXCLUDED_GENERIC_NAMES.has(normName)) {
    return null;
  }

  const rawPhone = (phone || "").trim();
  const candidates = await (txOrDb || db)
    .select({
      id: customers.id,
      shopId: customers.shopId,
      registrationId: customers.registrationId,
      fullName: customers.fullName,
      phone: customers.phone,
    })
    .from(customers)
    .where(
      and(
        eq(customers.organizationId, organizationId),
        or(
          eq(customers.phone, rawPhone),
          eq(customers.phone, normPhone),
          sql`RIGHT(regexp_replace(COALESCE(${customers.phone}, ''), '[^0-9]', '', 'g'), 10) = ${normPhone}`
        )
      )
    );

  const exactMatch = candidates.find(
    (c: any) =>
      normalizePhone10(c.phone) === normPhone &&
      normalizeFullName(c.fullName) === normName
  );

  return exactMatch || null;
}
