export const MOBILE_PHONE_10_REGEX = /^(\+91)?0?[6-9]\d{9}$|^[0-9]{10}$/;

const PLACEHOLDER_PHONES = new Set(["0000000000", "9999999999", "1234567890"]);

/**
 * Client-safe check for missing or placeholder dummy mobile numbers
 * before triggering WhatsApp actions.
 */
export function isPlaceholderPhoneNumber(phone: string | null | undefined): boolean {
  const digits = (phone ?? "").replace(/\D/g, "");
  const norm = digits.length >= 10 ? digits.slice(-10) : digits;
  if (!norm || norm.length < 10) return true;
  if (/^0+$/.test(norm)) return true;
  return PLACEHOLDER_PHONES.has(norm);
}

export interface InvoicePhoneValidationResult {
  allowed: boolean;
  normalizedPhone: string | null;
  reason?: string;
}

/**
 * Validates customer mobile number on invoice/bill creation according to the
 * organization/shop `invoice_require_customer_phone` setting.
 *
 * - When `requirePhone` is true (default): a valid 10-digit mobile number is mandatory.
 * - When `requirePhone` is false: empty/omitted phone is permitted (`normalizedPhone: null`),
 *   but any non-empty entry must still be a valid 10-digit mobile number.
 */
export function validateInvoiceCustomerPhone(
  rawPhone: string | null | undefined,
  requirePhone: boolean
): InvoicePhoneValidationResult {
  const cleaned = (rawPhone ?? "").trim().replace(/[\s-]/g, "");

  if (!cleaned) {
    if (requirePhone) {
      return {
        allowed: false,
        normalizedPhone: null,
        reason: "Customer mobile number is required to create an invoice.",
      };
    }
    return {
      allowed: true,
      normalizedPhone: null,
    };
  }

  if (!MOBILE_PHONE_10_REGEX.test(cleaned)) {
    return {
      allowed: false,
      normalizedPhone: null,
      reason: "Please enter a valid 10-digit mobile number.",
    };
  }

  const digits = cleaned.replace(/\D/g, "");
  const normalizedPhone = digits.length >= 10 ? digits.slice(-10) : cleaned;

  return {
    allowed: true,
    normalizedPhone,
  };
}
