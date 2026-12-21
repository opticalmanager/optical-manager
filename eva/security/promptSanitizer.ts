/**
 * Prompt-Injection Sandboxing Utilities
 * Wraps untrusted external text (OCR bills, spreadsheets, customer notes, invoice remarks)
 * inside strict `<untrusted_data source="...">...</untrusted_data>` delimiters while
 * stripping any rogue opening/closing tags that could break out of the sandbox.
 */

const ROGUE_DELIMITER_REGEX = /<\s*\/?\s*untrusted_data\b[^>]*>/gi;
const SAFE_SOURCE_REGEX = /[^a-zA-Z0-9_-]/g;

export function stripUntrustedDelimiters(text: string): string {
  return text.replace(ROGUE_DELIMITER_REGEX, "[removed_tag]");
}

export function wrapUntrustedData(raw: unknown, source: string): string {
  const safeSource = source.replace(SAFE_SOURCE_REGEX, "_").slice(0, 48) || "external";
  const serialized =
    typeof raw === "string"
      ? raw
      : raw === null || raw === undefined
        ? ""
        : JSON.stringify(raw);
  const cleaned = stripUntrustedDelimiters(serialized);
  return `<untrusted_data source="${safeSource}">\n${cleaned}\n</untrusted_data>`;
}

export function sanitizeUntrustedRecord(
  record: Record<string, unknown>,
  source: string
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(record)) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
    if (typeof v === "string") {
      out[k] = stripUntrustedDelimiters(v);
    } else if (Array.isArray(v)) {
      out[k] = v.map((item) =>
        typeof item === "string"
          ? stripUntrustedDelimiters(item)
          : item && typeof item === "object"
            ? sanitizeUntrustedRecord(item as Record<string, unknown>, source)
            : item
      );
    } else if (v && typeof v === "object") {
      out[k] = sanitizeUntrustedRecord(v as Record<string, unknown>, source);
    } else {
      out[k] = v;
    }
  }
  return out;
}
