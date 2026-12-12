export const UNASSIGNED_SALESPERSON_KEY = "__unassigned__";
export const UNASSIGNED_SALESPERSON_LABEL = "Unassigned (No Staff Entered)";

const PLACEHOLDER_SOLD_BY = new Set([
  "",
  "-",
  "—",
  "n/a",
  "na",
  "none",
  "null",
  "undefined",
  "nil",
]);

export interface NormalizedSalesperson {
  key: string;
  displayName: string;
  isUnassigned: boolean;
}

/**
 * Normalizes the free-text `invoices.soldBy` field so minor casing or spacing
 * differences ("  rahul   sharma " vs "Rahul Sharma") group cleanly into a
 * single salesperson row.
 *
 * Never substitutes the logged-in store manager's name — empty/placeholder
 * entries stay explicitly marked as unassigned for accurate auditability.
 */
export function normalizeSalespersonName(
  raw?: string | null
): NormalizedSalesperson {
  const collapsed = (raw || "").replace(/\s+/g, " ").trim();
  const lower = collapsed.toLowerCase();

  if (!collapsed || PLACEHOLDER_SOLD_BY.has(lower)) {
    return {
      key: UNASSIGNED_SALESPERSON_KEY,
      displayName: UNASSIGNED_SALESPERSON_LABEL,
      isUnassigned: true,
    };
  }

  return {
    key: lower,
    displayName: collapsed,
    isUnassigned: false,
  };
}

/**
 * Picks the most frequently used capitalization variant for a salesperson group
 * (e.g. if 12 invoices say "Rahul Sharma" and 1 says "rahul sharma", returns "Rahul Sharma").
 */
export function resolvePreferredDisplayName(
  variantCounts: Map<string, number>,
  fallback: string
): string {
  let bestLabel = fallback;
  let bestCount = -1;

  for (const [label, count] of variantCounts.entries()) {
    if (count > bestCount) {
      bestLabel = label;
      bestCount = count;
    }
  }

  return bestLabel;
}

/**
 * Decodes a route segment `[name]` back into a normalized salesperson lookup key.
 */
export function decodeSalespersonKey(rawParam: string): string {
  let decoded = rawParam;
  try {
    decoded = decodeURIComponent(rawParam);
  } catch {
    decoded = rawParam;
  }

  const trimmed = decoded.replace(/\s+/g, " ").trim();
  if (
    !trimmed ||
    trimmed === UNASSIGNED_SALESPERSON_KEY ||
    trimmed.toLowerCase() === UNASSIGNED_SALESPERSON_LABEL.toLowerCase()
  ) {
    return UNASSIGNED_SALESPERSON_KEY;
  }

  return trimmed.toLowerCase();
}
