/**
 * Lightweight, shop/org-scoped UI preference persistence backed by a single compact cookie
 * (`om_ui_prefs`) so both Server Components (SSR) and Client Components read the user's
 * last selected period/GST mode with zero flicker and zero extra round-trips.
 */

export const UI_PREFS_COOKIE_NAME = "om_ui_prefs";
const MAX_STORED_SCOPES = 12;

export const VALID_SAVED_TIMEFRAMES = [
  "24h",
  "yesterday",
  "7d",
  "30d",
  "90d",
  "12m",
  "ytd",
  "all",
] as const;

export type SavedTimeframe = (typeof VALID_SAVED_TIMEFRAMES)[number];
export type SavedTaxRule = "EXCLUDE" | "INCLUDE";
export type SavedInvoicePaperFormat = "A4" | "A5";

export interface ScopedUiPreferences {
  ordersTimeframe?: SavedTimeframe;
  dashboardTimeframe?: SavedTimeframe;
  analyticsTimeframe?: SavedTimeframe;
  ownerDashboardTimeframe?: SavedTimeframe;
  ownerAnalyticsTimeframe?: SavedTimeframe;
  invoiceTaxRule?: SavedTaxRule;
  billToBillTaxRule?: SavedTaxRule;
  invoicePaperFormat?: SavedInvoicePaperFormat;
}

export type UiPreferencesStore = Record<string, ScopedUiPreferences>;

export function shopScopeKey(shopId?: string | null): string {
  const clean = (shopId || "").trim();
  return clean ? `shop:${clean}` : "global";
}

export function orgScopeKey(orgId?: string | null): string {
  const clean = (orgId || "").trim();
  return clean ? `org:${clean}` : "global";
}

export function sanitizeTimeframe(value?: string | null): SavedTimeframe | undefined {
  if (!value || typeof value !== "string") return undefined;
  const clean = value.trim().toLowerCase();
  return (VALID_SAVED_TIMEFRAMES as readonly string[]).includes(clean)
    ? (clean as SavedTimeframe)
    : undefined;
}

export function sanitizeTaxRule(value?: string | null): SavedTaxRule | undefined {
  if (!value || typeof value !== "string") return undefined;
  const upper = value.trim().toUpperCase();
  if (upper === "INCLUDE" || upper === "EXCLUDE") return upper;
  return undefined;
}

export function sanitizeInvoicePaperFormat(value?: string | null): SavedInvoicePaperFormat | undefined {
  if (!value || typeof value !== "string") return undefined;
  const upper = value.trim().toUpperCase();
  if (upper === "A4" || upper === "A5") return upper;
  return undefined;
}

export function parseUiPreferencesCookie(rawValue?: string | null): UiPreferencesStore {
  if (!rawValue || typeof rawValue !== "string") return {};
  try {
    const decoded = decodeURIComponent(rawValue.trim());
    const parsed = JSON.parse(decoded);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};

    const cleanStore: UiPreferencesStore = {};
    for (const [scope, prefs] of Object.entries(parsed)) {
      if (!prefs || typeof prefs !== "object" || Array.isArray(prefs)) continue;
      const p = prefs as Record<string, unknown>;
      const entry: ScopedUiPreferences = {};

      const otf = sanitizeTimeframe(p.ordersTimeframe as string);
      if (otf) entry.ordersTimeframe = otf;

      const dtf = sanitizeTimeframe(p.dashboardTimeframe as string);
      if (dtf) entry.dashboardTimeframe = dtf;

      const atf = sanitizeTimeframe(p.analyticsTimeframe as string);
      if (atf) entry.analyticsTimeframe = atf;

      const odtf = sanitizeTimeframe(p.ownerDashboardTimeframe as string);
      if (odtf) entry.ownerDashboardTimeframe = odtf;

      const oatf = sanitizeTimeframe(p.ownerAnalyticsTimeframe as string);
      if (oatf) entry.ownerAnalyticsTimeframe = oatf;

      const taxRule = sanitizeTaxRule(p.invoiceTaxRule as string);
      if (taxRule) entry.invoiceTaxRule = taxRule;

      const b2bTaxRule = sanitizeTaxRule(p.billToBillTaxRule as string);
      if (b2bTaxRule) entry.billToBillTaxRule = b2bTaxRule;

      const paperFormat = sanitizeInvoicePaperFormat(p.invoicePaperFormat as string);
      if (paperFormat) entry.invoicePaperFormat = paperFormat;

      if (Object.keys(entry).length > 0) {
        cleanStore[scope] = entry;
      }
    }
    return cleanStore;
  } catch {
    return {};
  }
}

export function serializeUiPreferencesCookie(store: UiPreferencesStore): string {
  const keys = Object.keys(store);
  const trimmed: UiPreferencesStore = {};
  const keptKeys = keys.slice(-MAX_STORED_SCOPES);
  for (const k of keptKeys) {
    trimmed[k] = store[k];
  }
  return encodeURIComponent(JSON.stringify(trimmed));
}

export function getScopedUiPreference<K extends keyof ScopedUiPreferences>(
  store: UiPreferencesStore,
  scopeKey: string,
  key: K
): ScopedUiPreferences[K] {
  return store[scopeKey]?.[key];
}

export function resolveEffectivePreference<T>(
  explicitUrlValue: T | undefined | null,
  savedPreference: T | undefined | null,
  fallbackDefault: T
): T {
  if (explicitUrlValue !== undefined && explicitUrlValue !== null && explicitUrlValue !== "") {
    return explicitUrlValue;
  }
  if (savedPreference !== undefined && savedPreference !== null && savedPreference !== "") {
    return savedPreference;
  }
  return fallbackDefault;
}

function readRawCookieClient(name: string): string | null {
  if (typeof document === "undefined") return null;
  const parts = document.cookie ? document.cookie.split("; ") : [];
  for (const part of parts) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const k = part.slice(0, eqIdx);
    if (k === name) {
      return part.slice(eqIdx + 1);
    }
  }
  return null;
}

export function readClientUiPreference<K extends keyof ScopedUiPreferences>(
  scopeKey: string,
  key: K
): ScopedUiPreferences[K] {
  const store = parseUiPreferencesCookie(readRawCookieClient(UI_PREFS_COOKIE_NAME));
  return getScopedUiPreference(store, scopeKey, key);
}

export function saveClientUiPreference<K extends keyof ScopedUiPreferences>(
  scopeKey: string,
  key: K,
  value: ScopedUiPreferences[K]
): void {
  if (typeof document === "undefined" || !scopeKey || value === undefined) return;
  try {
    const store = parseUiPreferencesCookie(readRawCookieClient(UI_PREFS_COOKIE_NAME));
    const nextScope: ScopedUiPreferences = {
      ...(store[scopeKey] || {}),
      [key]: value,
    };
    // Move updated scope to the end so LRU eviction keeps recently used shops
    delete store[scopeKey];
    store[scopeKey] = nextScope;

    const encoded = serializeUiPreferencesCookie(store);
    const maxAgeSeconds = 60 * 60 * 24 * 365; // 1 year
    const secureFlag =
      typeof window !== "undefined" && window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${UI_PREFS_COOKIE_NAME}=${encoded}; Path=/; Max-Age=${maxAgeSeconds}; SameSite=Lax${secureFlag}`;
  } catch {
    // Non-fatal if cookies are restricted
  }
}
