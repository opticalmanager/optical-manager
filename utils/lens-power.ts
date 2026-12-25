/**
 * Shared pure helpers for ophthalmic Lens & Contact Lens structured optical powers
 * (SPH, CYL, AXIS, ADD). Zero DB/browser dependencies so it runs cleanly on server & client.
 */

export const LENS_ADD_POWERS = [
  "N/A",
  "+0.75",
  "+1.00",
  "+1.25",
  "+1.50",
  "+1.75",
  "+2.00",
  "+2.25",
  "+2.50",
  "+2.75",
  "+3.00",
  "+3.25",
  "+3.50",
] as const;

export interface StructuredPowerInput {
  sphere?: string | null;
  cylinder?: string | null;
  axis?: string | null;
  addPower?: string | null;
}

function cleanPower(val?: string | null): string {
  return typeof val === "string" ? val.trim() : "";
}

export function isNonZeroDiopter(raw?: string | null): boolean {
  const cleaned = cleanPower(raw);
  if (!cleaned) return false;
  return !/^[-+]?0(?:\.0+)?$/.test(cleaned);
}

export function isToricCylinder(cyl?: string | null): boolean {
  return isNonZeroDiopter(cyl);
}

export function isActiveAddPower(add?: string | null): boolean {
  const cleaned = cleanPower(add);
  return Boolean(cleaned && cleaned.toUpperCase() !== "N/A");
}

export function formatDiopter(raw: string): string {
  const cleaned = raw.trim().replace(/[^\d.+-]/g, "");
  if (!cleaned) return "";
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return cleaned;
  if (n === 0) return "0.00";
  return `${n > 0 ? "+" : ""}${n.toFixed(2)}`;
}

export function clampAxis(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  const num = parseInt(digits, 10);
  if (Number.isNaN(num)) return "";
  return String(Math.max(1, Math.min(180, num)));
}

/**
 * Formats a concise human-readable ophthalmic power summary for `lens_details.stock_power`
 * and display tables (e.g. "-2.00 / -0.75 × 180 Add +2.00").
 */
export function formatLensPowerSummary(input: StructuredPowerInput): string {
  const sph = cleanPower(input.sphere);
  const cyl = cleanPower(input.cylinder);
  const ax = cleanPower(input.axis);
  const add = cleanPower(input.addPower);

  const hasSph = Boolean(sph);
  const hasCyl = isToricCylinder(cyl);
  const hasAdd = isActiveAddPower(add);

  // Don't emit a noisy summary if user left everything blank/default
  if (!hasSph && !hasCyl && !hasAdd) return "";
  if (sph && !isNonZeroDiopter(sph) && !hasCyl && !hasAdd) {
    // Allow explicit Plano/0.00 if entered
    return sph === "0.00" || sph === "-0.00" || sph === "+0.00" ? "0.00" : sph;
  }

  let out = sph || "";
  if (hasCyl) {
    out = out ? `${out} / ${cyl}` : cyl;
    if (ax) {
      out = `${out} × ${ax}°`;
    }
  }
  if (hasAdd) {
    out = out ? `${out} Add ${add}` : `Add ${add}`;
  }
  return out.trim();
}

export function getLensPowerBadge(input: StructuredPowerInput): {
  label: string;
  isHighlighted: boolean;
} {
  const hasCyl = isToricCylinder(input.cylinder);
  const hasAdd = isActiveAddPower(input.addPower);
  if (hasAdd && hasCyl) {
    return { label: "Progressive / Toric", isHighlighted: true };
  }
  if (hasAdd) {
    return { label: "Bifocal / Progressive", isHighlighted: true };
  }
  if (hasCyl) {
    return { label: "Cylindrical (Toric)", isHighlighted: true };
  }
  return { label: "Spherical", isHighlighted: false };
}
