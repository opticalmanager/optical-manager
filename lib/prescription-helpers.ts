import type { Prescription } from "@/types";
import { safeToISODate } from "./invoice-helpers";

/**
 * Checks whether a prescription row has any clinical optical measurement populated.
 */
export function hasPopulatedRxValues(rx?: Partial<Prescription> | null): boolean {
  if (!rx) return false;
  return Boolean(
    rx.rightSphere ||
      rx.rightCylinder ||
      rx.rightAxis ||
      rx.rightAdd ||
      rx.rightNv ||
      rx.leftSphere ||
      rx.leftCylinder ||
      rx.leftAxis ||
      rx.leftAdd ||
      rx.leftNv
  );
}

export interface ResolvedOrderPrescriptionPair {
  distRx: Prescription | null;
  nearRx: Prescription | null;
  metaRx: Prescription | null;
  hasDistanceRx: boolean;
  hasNearRx: boolean;
  hasPrescription: boolean;
}

export type CanonicalRxTypeCode = "SPECTACLES" | "CONTACT_LENS" | "DISTANCE" | "NEAR";

export interface RxTypeBadgeMeta {
  code: CanonicalRxTypeCode;
  label: string;
  shortLabel: string;
  badgeClassName: string;
}

export interface PrescriptionDisplaySection {
  key: "PRIMARY" | "DISTANCE" | "NEAR";
  typeMeta: RxTypeBadgeMeta;
  rx: Prescription;
}

export interface ResolvedPrescriptionDisplay {
  sections: PrescriptionDisplaySection[];
  primaryTypeMeta: RxTypeBadgeMeta;
  metaRx: Prescription | null;
  hasPrescription: boolean;
  isDualDistinct: boolean;
}

/**
 * Normalizes stored rxCategory + prescriptionType into one of the 4 clinical form modes:
 * Specs (SPECTACLES), CL (CONTACT_LENS), Dist (DISTANCE), or Near (NEAR).
 */
export function normalizeRxTypeCode(
  rxCategory?: string | null,
  prescriptionType?: string | null
): CanonicalRxTypeCode {
  const raw = String(rxCategory || "").trim().toUpperCase();
  if (raw === "CONTACT_LENS" || raw === "CONTACT_LENSES" || raw === "CL") {
    return "CONTACT_LENS";
  }
  if (raw === "NEAR") {
    return "NEAR";
  }
  if (raw === "DISTANCE" || raw === "DIST") {
    return "DISTANCE";
  }
  if (raw === "SPECTACLES" || raw === "SPECT_RX" || raw === "SPECS") {
    return "SPECTACLES";
  }
  return String(prescriptionType || "").toUpperCase() === "NEAR" ? "NEAR" : "SPECTACLES";
}

export function getRxTypeBadgeMeta(
  rxCategory?: string | null,
  prescriptionType?: string | null
): RxTypeBadgeMeta {
  const code = normalizeRxTypeCode(rxCategory, prescriptionType);
  switch (code) {
    case "CONTACT_LENS":
      return {
        code,
        label: "CONTACT LENS",
        shortLabel: "CL",
        badgeClassName: "bg-indigo-50 text-indigo-700 border-indigo-200",
      };
    case "DISTANCE":
      return {
        code,
        label: "DISTANCE",
        shortLabel: "DIST",
        badgeClassName: "bg-sky-50 text-sky-700 border-sky-200",
      };
    case "NEAR":
      return {
        code,
        label: "NEAR",
        shortLabel: "NEAR",
        badgeClassName: "bg-violet-50 text-violet-700 border-violet-200",
      };
    case "SPECTACLES":
    default:
      return {
        code: "SPECTACLES",
        label: "SPECTACLES",
        shortLabel: "SPECS",
        badgeClassName: "bg-blue-50 text-[#0a52c3] border-blue-200",
      };
  }
}

function approxEqualOptic(a: unknown, b: unknown): boolean {
  const strA = String(a ?? "").trim();
  const strB = String(b ?? "").trim();
  if (!strA && !strB) return true;
  const numA = Number(strA);
  const numB = Number(strB);
  if (!Number.isNaN(numA) && !Number.isNaN(numB)) {
    return Math.abs(numA - numB) < 0.011;
  }
  return strA.toUpperCase() === strB.toUpperCase();
}

/**
 * Detects whether a NEAR prescription row is an auto-mirrored clone of the paired DISTANCE row
 * created by legacy forms (e.g. nearSphere === distSphere + distAdd with identical cylinder/axis
 * and no distinct near V/N or near ADD).
 */
export function isRedundantNearClone(
  distRx?: Partial<Prescription> | null,
  nearRx?: Partial<Prescription> | null
): boolean {
  if (!distRx || !nearRx) return false;

  // If the NEAR row carries its own distinct V/N acuity (e.g. "N6" vs "6/6"), keep it
  const hasDistinctRightNv =
    Boolean(nearRx.rightNv?.trim()) && nearRx.rightNv?.trim() !== distRx.rightNv?.trim();
  const hasDistinctLeftNv =
    Boolean(nearRx.leftNv?.trim()) && nearRx.leftNv?.trim() !== distRx.leftNv?.trim();
  if (hasDistinctRightNv || hasDistinctLeftNv) return false;

  // If the NEAR row carries its own distinct ADD power different from distRx, keep it
  const hasDistinctRightAdd =
    Boolean(nearRx.rightAdd?.trim()) && !approxEqualOptic(nearRx.rightAdd, distRx.rightAdd);
  const hasDistinctLeftAdd =
    Boolean(nearRx.leftAdd?.trim()) && !approxEqualOptic(nearRx.leftAdd, distRx.leftAdd);
  if (hasDistinctRightAdd || hasDistinctLeftAdd) return false;

  // Cylinder & axis must match (or be empty on nearRx)
  const rightCylOk = !nearRx.rightCylinder || approxEqualOptic(nearRx.rightCylinder, distRx.rightCylinder);
  const leftCylOk = !nearRx.leftCylinder || approxEqualOptic(nearRx.leftCylinder, distRx.leftCylinder);
  const rightAxisOk = !nearRx.rightAxis || approxEqualOptic(nearRx.rightAxis, distRx.rightAxis);
  const leftAxisOk = !nearRx.leftAxis || approxEqualOptic(nearRx.leftAxis, distRx.leftAxis);
  if (!rightCylOk || !leftCylOk || !rightAxisOk || !leftAxisOk) return false;

  // Sphere on nearRx matches distRx.sphere OR (distRx.sphere + distRx.add)
  const checkEyeSphereMatch = (
    distSph: unknown,
    distAdd: unknown,
    nearSph: unknown
  ): boolean => {
    const nStr = String(nearSph ?? "").trim();
    if (!nStr) return true;
    if (approxEqualOptic(distSph, nearSph)) return true;
    const dNum = Number(String(distSph ?? "").trim() || 0);
    const aNum = Number(String(distAdd ?? "").trim() || 0);
    const nNum = Number(nStr);
    if (!Number.isNaN(dNum) && !Number.isNaN(aNum) && !Number.isNaN(nNum)) {
      return Math.abs(dNum + aNum - nNum) < 0.011;
    }
    return false;
  };

  return (
    checkEyeSphereMatch(distRx.rightSphere, distRx.rightAdd, nearRx.rightSphere) &&
    checkEyeSphereMatch(distRx.leftSphere, distRx.leftAdd, nearRx.leftSphere)
  );
}

interface PrescriptionVisitGroup {
  key: string;
  dateKey: string;
  timestampMs: number;
  distRx: Prescription | null;
  nearRx: Prescription | null;
}

/**
 * Resolves the paired Distance + Near clinical prescriptions belonging to a specific order/visit.
 * Groups records by (rxNumber || calendar date) so old DISTANCE values are never mixed with new NEAR values,
 * and prioritizes visits created alongside the reference order timestamp.
 */
export function resolveOrderPrescriptionPair(
  prescriptions: Prescription[] | null | undefined,
  referenceDate?: Date | string | null
): ResolvedOrderPrescriptionPair {
  const list = Array.isArray(prescriptions) ? prescriptions : [];
  if (list.length === 0) {
    return {
      distRx: null,
      nearRx: null,
      metaRx: null,
      hasDistanceRx: false,
      hasNearRx: false,
      hasPrescription: false,
    };
  }

  // Sort newest first so latest exam wins ties deterministically
  const sortedDesc = [...list].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  const groupsMap = new Map<string, PrescriptionVisitGroup>();

  for (const rx of sortedDesc) {
    const createdMs = new Date(rx.createdAt).getTime();
    const dateKey =
      safeToISODate(rx.prescribedAt) ||
      safeToISODate(rx.createdAt) ||
      new Date(rx.createdAt).toISOString().split("T")[0];
    const groupKey = rx.rxNumber?.trim() ? `RX:${rx.rxNumber.trim()}_${dateKey}` : `DT:${dateKey}`;

    if (!groupsMap.has(groupKey)) {
      groupsMap.set(groupKey, {
        key: groupKey,
        dateKey,
        timestampMs: isNaN(createdMs) ? 0 : createdMs,
        distRx: rx.prescriptionType === "DISTANCE" ? rx : null,
        nearRx: rx.prescriptionType === "NEAR" ? rx : null,
      });
    } else {
      const existing = groupsMap.get(groupKey)!;
      if (rx.prescriptionType === "DISTANCE" && !existing.distRx) existing.distRx = rx;
      if (rx.prescriptionType === "NEAR" && !existing.nearRx) existing.nearRx = rx;
      if (createdMs > existing.timestampMs) existing.timestampMs = createdMs;
    }
  }

  const groups = Array.from(groupsMap.values()).filter(
    (g) => hasPopulatedRxValues(g.distRx) || hasPopulatedRxValues(g.nearRx)
  );

  if (groups.length === 0) {
    return {
      distRx: null,
      nearRx: null,
      metaRx: null,
      hasDistanceRx: false,
      hasNearRx: false,
      hasPrescription: false,
    };
  }

  let matchedGroup: PrescriptionVisitGroup = groups[0];

  if (referenceDate) {
    const refMs = new Date(referenceDate).getTime();
    const refDateKey = safeToISODate(referenceDate);

    if (!isNaN(refMs)) {
      // 1. Exact timestamp proximity match (within 10 minutes of invoice booking)
      const nearExact = groups.reduce<{ group: PrescriptionVisitGroup | null; diff: number }>(
        (best, g) => {
          const diff = Math.abs(g.timestampMs - refMs);
          if (diff <= 10 * 60 * 1000 && diff < best.diff) {
            return { group: g, diff };
          }
          return best;
        },
        { group: null, diff: Infinity }
      );

      if (nearExact.group) {
        matchedGroup = nearExact.group;
      } else if (refDateKey) {
        // 2. Same calendar day visit match
        const sameDay = groups.find((g) => g.dateKey === refDateKey);
        if (sameDay) {
          matchedGroup = sameDay;
        } else {
          // 3. Most recent visit recorded on or before the order date
          const onOrBefore = groups.find((g) => g.timestampMs <= refMs || g.dateKey <= refDateKey);
          matchedGroup = onOrBefore || groups[0];
        }
      }
    }
  }

  const distRx = matchedGroup.distRx;
  const nearRx = matchedGroup.nearRx;
  const hasDistanceRx = hasPopulatedRxValues(distRx);
  const hasNearRx = hasPopulatedRxValues(nearRx);

  return {
    distRx,
    nearRx,
    metaRx: distRx || nearRx,
    hasDistanceRx,
    hasNearRx,
    hasPrescription: hasDistanceRx || hasNearRx,
  };
}

/**
 * Resolves the exact table sections to render on Prescription & Document views.
 * - Single-type entries (Specs, CL, Dist, Near) render a single clean 2-row table (RE / LE)
 *   tagged with the exact type selected in the form.
 * - Legacy auto-mirrored NEAR rows generated alongside DISTANCE + ADD are automatically collapsed
 *   so patients see the same concise 2-row clinical card shown in the entry form.
 */
export function resolvePrescriptionDisplaySections(
  prescriptions: Prescription[] | null | undefined,
  referenceDate?: Date | string | null
): ResolvedPrescriptionDisplay {
  const { distRx, nearRx, metaRx, hasDistanceRx, hasNearRx } =
    resolveOrderPrescriptionPair(prescriptions, referenceDate);

  if (!hasDistanceRx && !hasNearRx) {
    return {
      sections: [],
      primaryTypeMeta: getRxTypeBadgeMeta(null, null),
      metaRx: null,
      hasPrescription: false,
      isDualDistinct: false,
    };
  }

  if (hasDistanceRx && distRx && hasNearRx && nearRx) {
    if (isRedundantNearClone(distRx, nearRx)) {
      const primaryTypeMeta = getRxTypeBadgeMeta(distRx.rxCategory, distRx.prescriptionType);
      return {
        sections: [{ key: "PRIMARY", typeMeta: primaryTypeMeta, rx: distRx }],
        primaryTypeMeta,
        metaRx: distRx,
        hasPrescription: true,
        isDualDistinct: false,
      };
    }

    const distMeta = getRxTypeBadgeMeta(
      normalizeRxTypeCode(distRx.rxCategory, "DISTANCE") === "CONTACT_LENS"
        ? "CONTACT_LENS"
        : "DISTANCE",
      "DISTANCE"
    );
    const nearMeta = getRxTypeBadgeMeta("NEAR", "NEAR");
    const primaryTypeMeta = getRxTypeBadgeMeta(distRx.rxCategory, distRx.prescriptionType);
    return {
      sections: [
        { key: "DISTANCE", typeMeta: distMeta, rx: distRx },
        { key: "NEAR", typeMeta: nearMeta, rx: nearRx },
      ],
      primaryTypeMeta,
      metaRx: distRx,
      hasPrescription: true,
      isDualDistinct: true,
    };
  }

  if (hasDistanceRx && distRx) {
    const primaryTypeMeta = getRxTypeBadgeMeta(distRx.rxCategory, distRx.prescriptionType);
    return {
      sections: [{ key: "PRIMARY", typeMeta: primaryTypeMeta, rx: distRx }],
      primaryTypeMeta,
      metaRx: distRx,
      hasPrescription: true,
      isDualDistinct: false,
    };
  }

  // Only NEAR Rx recorded
  const primaryTypeMeta = getRxTypeBadgeMeta(nearRx?.rxCategory || "NEAR", "NEAR");
  return {
    sections: [{ key: "PRIMARY", typeMeta: primaryTypeMeta, rx: nearRx! }],
    primaryTypeMeta,
    metaRx: nearRx || metaRx,
    hasPrescription: true,
    isDualDistinct: false,
  };
}
