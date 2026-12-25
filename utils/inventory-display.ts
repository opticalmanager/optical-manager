/**
 * Shared pure display helpers for Inventory listing tables and exports.
 * Zero DB/browser dependencies so it can run safely on both server and client.
 */

export interface InventoryDisplaySource {
  name?: string | null;
  productName?: string | null;
  category?: string | null;
  brand?: string | null;
  model?: string | null;
  modelNumber?: string | null;
  colorCode?: string | null;
  size?: string | null;
  frameShape?: string | null;
  material?: string | null;
  lensColor?: string | null;
  isPolarized?: boolean | null;
  lensDesign?: string | null;
  refractiveIndex?: string | null;
  stockPower?: string | null;
  lensSphere?: string | null;
  lensCylinder?: string | null;
  lensAxis?: string | null;
  lensAddPower?: string | null;
  isBlueControl?: boolean | null;
  isAntiReflective?: boolean | null;
  isPhotochromic?: boolean | null;
  clModality?: string | null;
  clColor?: string | null;
  clSphere?: string | null;
  clCylinder?: string | null;
  clAxis?: string | null;
  clAddPower?: string | null;
  clBoxQuantity?: number | null;
  accessoryType?: string | null;
  sizeVolume?: string | null;
  colorPattern?: string | null;
  rackLocation?: string | null;
}

export interface InventoryItemDescription {
  modelNumber: string | null;
  specs: string[];
  fullText: string;
}

function cleanText(value?: string | null): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function formatPowerValue(val?: string | null): string | null {
  const cleaned = cleanText(val);
  if (!cleaned || cleaned.toUpperCase() === "N/A") return null;
  return cleaned;
}

const EMPTY_BRAND_PLACEHOLDERS = new Set(["n/a", "na", "-", "--", "none", "null", "undefined"]);

/**
 * Returns the trimmed brand name when available, or null when missing/empty/placeholder.
 * Avoids displaying misleading placeholders like "GENERIC" or "N/A".
 */
export function resolveInventoryBrand(brand?: string | null): string | null {
  const cleaned = cleanText(brand);
  if (!cleaned) return null;
  if (EMPTY_BRAND_PLACEHOLDERS.has(cleaned.toLowerCase())) return null;
  return cleaned;
}

/**
 * Resolves the canonical model number across detail tables and base inventory.model.
 */
export function resolveInventoryModelNumber(
  item: Pick<InventoryDisplaySource, "modelNumber" | "model">
): string | null {
  return cleanText(item.modelNumber) ?? cleanText(item.model);
}

/**
 * Builds a concise, category-aware Item Description (model number + secondary specs)
 * while removing null/blank entries and case-insensitive duplicates.
 */
export function buildInventoryItemDescription(
  item: InventoryDisplaySource
): InventoryItemDescription {
  const category = (item.category || "").trim().toUpperCase();
  const modelNumber = resolveInventoryModelNumber(item);
  const seen = new Set<string>();

  if (modelNumber) {
    seen.add(modelNumber.toLowerCase());
  }

  const specs: string[] = [];
  const pushSpec = (raw?: string | null) => {
    const cleaned = cleanText(raw);
    if (!cleaned) return;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    specs.push(cleaned);
  };

  if (category === "FRAME") {
    pushSpec(item.colorCode);
    pushSpec(item.size);
    pushSpec(item.frameShape);
    pushSpec(item.material);
  } else if (category === "SUNGLASSES") {
    pushSpec(item.colorCode);
    const lensColor = cleanText(item.lensColor);
    if (lensColor) pushSpec(`Lens: ${lensColor}`);
    pushSpec(item.size);
    pushSpec(item.frameShape);
    if (item.isPolarized) pushSpec("Polarized");
  } else if (category === "LENS") {
    pushSpec(item.lensDesign);
    const indexVal = cleanText(item.refractiveIndex);
    if (indexVal) pushSpec(`Idx ${indexVal}`);
    pushSpec(item.material);
    const lensSph = formatPowerValue(item.lensSphere);
    const lensCyl = formatPowerValue(item.lensCylinder);
    const lensAxis = formatPowerValue(item.lensAxis);
    const lensAdd = formatPowerValue(item.lensAddPower);
    const lensRxParts: string[] = [];
    if (lensSph) lensRxParts.push(`SPH ${lensSph}`);
    if (lensCyl) lensRxParts.push(`CYL ${lensCyl}`);
    if (lensAxis) lensRxParts.push(`AX ${lensAxis}°`);
    if (lensAdd) lensRxParts.push(`ADD ${lensAdd}`);
    if (lensRxParts.length > 0) {
      pushSpec(lensRxParts.join(" "));
    } else {
      pushSpec(item.stockPower);
    }

    const coatings: string[] = [];
    if (item.isBlueControl) coatings.push("Blue Cut");
    if (item.isAntiReflective) coatings.push("ARC");
    if (item.isPhotochromic) coatings.push("Photo");
    if (item.isPolarized) coatings.push("Polarized");
    if (coatings.length > 0) pushSpec(coatings.join(" / "));
  } else if (category === "CONTACT_LENS") {
    pushSpec(item.clModality);
    pushSpec(item.clColor);

    const sph = formatPowerValue(item.clSphere);
    const cyl = formatPowerValue(item.clCylinder);
    const axis = formatPowerValue(item.clAxis);
    const add = formatPowerValue(item.clAddPower);
    const rxParts: string[] = [];
    if (sph) rxParts.push(`SPH ${sph}`);
    if (cyl) rxParts.push(`CYL ${cyl}`);
    if (axis) rxParts.push(`AX ${axis}`);
    if (add) rxParts.push(`ADD ${add}`);
    if (rxParts.length > 0) pushSpec(rxParts.join(" "));

    if (typeof item.clBoxQuantity === "number" && item.clBoxQuantity > 0) {
      pushSpec(`${item.clBoxQuantity} pcs/box`);
    }
  } else if (category === "ACCESSORY" || category === "SOLUTION") {
    pushSpec(item.accessoryType);
    pushSpec(item.sizeVolume);
    pushSpec(item.colorPattern);
  } else {
    pushSpec(item.colorCode);
    pushSpec(item.size);
    pushSpec(item.material);
    pushSpec(item.frameShape);
    if (!modelNumber && specs.length === 0) {
      const rack = cleanText(item.rackLocation);
      if (rack) pushSpec(`Rack: ${rack}`);
    }
  }

  const fullParts: string[] = [];
  if (modelNumber) fullParts.push(`Model: ${modelNumber}`);
  fullParts.push(...specs);

  return {
    modelNumber,
    specs,
    fullText: fullParts.join(" • "),
  };
}
