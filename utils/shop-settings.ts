import type { shops } from "@/db/schema/shops";

export type ShopSettings = NonNullable<typeof shops.$inferSelect["settings"]> & {
  nickname?: string;
  state?: string;
  whatsappDispatchMode?: "whatsapp_web" | "desktop_assistant" | "official_api";
  [key: string]: any;
};

/**
 * Extracts the internal CRM store nickname (if set) from raw `shops.settings`.
 */
export function getShopNickname(rawSettings: unknown): string {
  const settings = parseShopSettings(rawSettings);
  return typeof settings.nickname === "string" ? settings.nickname.trim() : "";
}

/**
 * Resolves the store name for internal CRM views (store cards, sidebar, topbar, branch pickers).
 * Prefers `nickname` when set and falls back to the legal registered `shop.name`.
 * Customer-facing prints/emails/invoices/booking pages must continue to use `shop.name`.
 */
export function getInternalShopDisplayName(
  shop: { name?: string | null; nickname?: string | null; settings?: unknown } | null | undefined,
  fallback = "Corporate Outlet"
): string {
  if (!shop) return fallback;
  const explicitNickname = typeof shop.nickname === "string" ? shop.nickname.trim() : "";
  if (explicitNickname) return explicitNickname;
  const settingsNickname = getShopNickname(shop.settings);
  if (settingsNickname) return settingsNickname;
  return shop.name?.trim() || fallback;
}

/**
 * Safely unwraps PostgreSQL `shops.settings` whether stored as a JSONB object,
 * a single/double-encoded JSON string, or a character-indexed spread object.
 */
export function parseShopSettings(rawSettings: unknown): ShopSettings {
  let current: unknown = rawSettings;

  for (let depth = 0; depth < 3; depth++) {
    if (!current) return {};

    if (typeof current === "string") {
      try {
        current = JSON.parse(current);
        continue;
      } catch {
        return {};
      }
    }

    if (typeof current === "object" && !Array.isArray(current)) {
      const obj = current as Record<string, unknown>;
      const keys = Object.keys(obj);
      if (keys.length > 5 && keys[0] === "0" && keys[1] === "1") {
        try {
          current = JSON.parse(Object.values(obj).join(""));
          continue;
        } catch {
          return {};
        }
      }
      return obj as ShopSettings;
    }

    return {};
  }

  return typeof current === "object" && current !== null && !Array.isArray(current)
    ? (current as ShopSettings)
    : {};
}

/**
 * Resolves the store's default invoice GST pricing mode (`"INCLUDE"` vs `"EXCLUDE"`).
 * Only returns `"INCLUDE"` when explicitly configured as `"inclusive"` in store settings,
 * preserving `"EXCLUDE"` backwards-compatibility for unconfigured/exclusive stores.
 */
export function resolveShopTaxRule(rawSettings: unknown): "EXCLUDE" | "INCLUDE" {
  const settings = parseShopSettings(rawSettings);
  return settings.taxationLogic === "inclusive" ? "INCLUDE" : "EXCLUDE";
}

export interface InvoiceHeaderAmounts {
  subtotal: number | string | null | undefined;
  discount: number | string | null | undefined;
  tax: number | string | null | undefined;
  total: number | string | null | undefined;
}

export interface InvoiceLineRawAmounts {
  quantity: number | string | null | undefined;
  unitPrice: number | string | null | undefined;
  subtotal: number | string | null | undefined;
  discountAmount: number | string | null | undefined;
  cgstPercent?: number | string | null | undefined;
  cgstAmount: number | string | null | undefined;
  sgstPercent?: number | string | null | undefined;
  sgstAmount: number | string | null | undefined;
  igstPercent?: number | string | null | undefined;
  igstAmount: number | string | null | undefined;
}

/**
 * Detects whether an invoice's `subtotal` column already represents net taxable value
 * after discount (Drishti synced inclusive format: `inv.subtotal + inv.tax ~= inv.total`
 * while `inv.subtotal - inv.discount + inv.tax != inv.total`).
 */
export function isNetTaxableSubtotalInvoice(invoice: InvoiceHeaderAmounts): boolean {
  const sub = Number(invoice.subtotal) || 0;
  const disc = Number(invoice.discount) || 0;
  const tax = Number(invoice.tax) || 0;
  const total = Number(invoice.total) || 0;

  if (Math.abs(disc) < 0.01) return false;

  const netPlusTaxDiff = Math.abs(sub + tax - total);
  const preDiscDiff = Math.abs(sub - disc + tax - total);

  return netPlusTaxDiff <= 0.5 && preDiscDiff > 0.5;
}

/**
 * Resolves consistent display values for an invoice line item regardless of whether it was
 * created via NewInvoiceForm (`subtotal` = pre-discount taxable) or synced from Drishti POS
 * (`subtotal` = post-discount net taxable, `unitPrice` = inclusive MRP).
 */
export function resolveInvoiceLineDisplay(
  item: InvoiceLineRawAmounts,
  isNetSubtotalInvoice: boolean
): {
  subtotal: number;
  discount: number;
  taxable: number;
  gst: number;
  amount: number;
} {
  const subtotal = Number(item.subtotal) || 0;
  const discount = Number(item.discountAmount) || 0;
  const cgst = Number(item.cgstAmount) || 0;
  const sgst = Number(item.sgstAmount) || 0;
  const igst = Number(item.igstAmount) || 0;
  const gst = cgst + sgst + igst;

  const taxable = isNetSubtotalInvoice ? subtotal : subtotal - discount;
  const amount = taxable + gst;

  return {
    subtotal,
    discount,
    taxable,
    gst,
    amount,
  };
}
