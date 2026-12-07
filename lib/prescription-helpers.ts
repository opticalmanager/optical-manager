import type { Prescription } from "@/types";
import type { PrescriptionClinicalMeta } from "@/db/schema/prescriptions";
import { safeToISODate } from "./invoice-helpers";
import { isZeroNumericToken } from "./numeric-sanitize";

/**
 * Strips meaningless zero noise ("0.00", "0.0") from secondary clinical Rx strings for UI/PDF fidelity.
 */
export function stripRxZeroNoise(val: unknown): string {
  if (val === null || val === undefined) return "";
  const s = String(val).trim();
  if (!s || isZeroNumericToken(s)) return "";
  return s;
}

/**
 * Checks whether a prescription row has any meaningful clinical optical measurement populated.
 */
export function hasPopulatedRxValues(rx?: Partial<Prescription> | null): boolean {
  if (!rx) return false;
  const cl = (rx as any).clinicalMeta?.cl as PrescriptionClinicalMeta["cl"] | undefined;
  const hasCl = Boolean(
    cl &&
      (stripRxZeroNoise(cl.rightBc) ||
        stripRxZeroNoise(cl.leftBc) ||
        stripRxZeroNoise(cl.rightDia) ||
        stripRxZeroNoise(cl.leftDia) ||
        stripRxZeroNoise(cl.rightKrdv) ||
        stripRxZeroNoise(cl.leftKrdv) ||
        stripRxZeroNoise(cl.rightKrdh) ||
        stripRxZeroNoise(cl.leftKrdh) ||
        cl.addTier)
  );
  if (hasCl) return true;

  // For Sphere, "0.00" (Plano) counts as populated only alongside CYL/AXIS/ADD/NV/CADD;
  // all-zero placeholder rows should not count as populated clinical prescriptions.
  const hasSecondary = Boolean(
    stripRxZeroNoise(rx.rightCylinder) ||
      stripRxZeroNoise(rx.rightAxis) ||
      stripRxZeroNoise(rx.rightAdd) ||
      stripRxZeroNoise(rx.rightNv) ||
      stripRxZeroNoise(rx.caddRight) ||
      stripRxZeroNoise(rx.leftCylinder) ||
      stripRxZeroNoise(rx.leftAxis) ||
      stripRxZeroNoise(rx.leftAdd) ||
      stripRxZeroNoise(rx.leftNv) ||
      stripRxZeroNoise(rx.caddLeft)
  );
  if (hasSecondary) return true;

  return Boolean(stripRxZeroNoise(rx.rightSphere) || stripRxZeroNoise(rx.leftSphere));
}

export interface ResolvedOrderPrescriptionPair {
  distRx: Prescription | null;
  nearRx: Prescription | null;
  specsDistRx?: Prescription | null;
  contactLensRx?: Prescription | null;
  metaRx: Prescription | null;
  hasDistanceRx: boolean;
  hasNearRx: boolean;
  hasContactLensRx?: boolean;
  hasPrescription: boolean;
}

export interface ExamPrescriptionGroup {
  groupKey: string;
  dateKey: string;
  prescribedAt: string;
  timestampMs: number;
  rxNumber: string | null;
  doctorName: string | null;
  lensType: string | null;
  frameName: string | null;
  partyName: string | null;
  notes: string | null;
  specialInstructions: string | null;
  estimatedDelivery: string | null;
  specsDistance: Prescription | null;
  specsNear: Prescription | null;
  contactLens: Prescription | null;
  /** Primary representative record for badge/metadata display */
  primaryRx: Prescription;
  /** Ordered all underlying rows belonging to this exam group */
  records: Prescription[];
}

export type CanonicalRxTypeCode = "SPECTACLES" | "CONTACT_LENS" | "DISTANCE" | "NEAR";

export interface RxTypeBadgeMeta {
  code: CanonicalRxTypeCode;
  label: string;
  shortLabel: string;
  badgeClassName: string;
}

export interface PrescriptionDisplaySection {
  key: "PRIMARY" | "DISTANCE" | "NEAR" | "CONTACT_LENS";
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
  specsDistRx: Prescription | null;
  contactLensRx: Prescription | null;
  nearRx: Prescription | null;
}

function getEffectiveRxTimeMs(rx: Prescription): number {
  const createdMs = new Date(rx.createdAt).getTime();
  if (rx.prescribedAt) {
    const pMs = new Date(`${safeToISODate(rx.prescribedAt) || rx.prescribedAt}T12:00:00Z`).getTime();
    if (!Number.isNaN(pMs)) return pMs;
  }
  return Number.isNaN(createdMs) ? 0 : createdMs;
}

/**
 * Computes effective Near vision optical values from a Distance prescription + ADD power
 * (Near SPH = Distance SPH + ADD) when an explicit NEAR database row is not separately stored.
 */
export function deriveNearFromDistance(dist: {
  rightSphere?: string | null;
  rightCylinder?: string | null;
  rightAxis?: string | null;
  rightAdd?: string | null;
  rightNv?: string | null;
  caddRight?: string | null;
  leftSphere?: string | null;
  leftCylinder?: string | null;
  leftAxis?: string | null;
  leftAdd?: string | null;
  leftNv?: string | null;
  caddLeft?: string | null;
  pd?: string | null;
  pdRight?: string | null;
  pdLeft?: string | null;
} | null | undefined): {
  rightSphere: string;
  rightCylinder: string;
  rightAxis: string;
  rightAdd: string;
  rightNv: string;
  caddRight: string;
  leftSphere: string;
  leftCylinder: string;
  leftAxis: string;
  leftAdd: string;
  leftNv: string;
  caddLeft: string;
  pd: string;
  pdRight: string;
  pdLeft: string;
  isDerived: boolean;
} {
  const computeEyeNearSph = (sphRaw: unknown, addRaw: unknown): string => {
    const addClean = stripRxZeroNoise(addRaw);
    if (!addClean) return "";
    const addNum = Number(addClean);
    if (Number.isNaN(addNum)) return "";
    const sphClean = String(sphRaw ?? "").trim();
    const sphNum = sphClean && sphClean !== "-" ? Number(sphClean) : 0;
    if (Number.isNaN(sphNum)) return "";
    const sum = sphNum + addNum;
    const formatted = Math.abs(sum) < 0.005 ? "0.00" : sum > 0 ? `+${sum.toFixed(2)}` : sum.toFixed(2);
    return formatted;
  };

  if (!dist) {
    return {
      rightSphere: "",
      rightCylinder: "",
      rightAxis: "",
      rightAdd: "",
      rightNv: "",
      caddRight: "",
      leftSphere: "",
      leftCylinder: "",
      leftAxis: "",
      leftAdd: "",
      leftNv: "",
      caddLeft: "",
      pd: "",
      pdRight: "",
      pdLeft: "",
      isDerived: false,
    };
  }

  const rSph = computeEyeNearSph(dist.rightSphere, dist.rightAdd);
  const lSph = computeEyeNearSph(dist.leftSphere, dist.leftAdd);
  const isDerived = Boolean(rSph || lSph);

  return {
    rightSphere: rSph,
    rightCylinder: rSph ? stripRxZeroNoise(dist.rightCylinder) : "",
    rightAxis: rSph ? stripRxZeroNoise(dist.rightAxis) : "",
    rightAdd: stripRxZeroNoise(dist.rightAdd),
    rightNv: "",
    caddRight: stripRxZeroNoise(dist.caddRight),
    leftSphere: lSph,
    leftCylinder: lSph ? stripRxZeroNoise(dist.leftCylinder) : "",
    leftAxis: lSph ? stripRxZeroNoise(dist.leftAxis) : "",
    leftAdd: stripRxZeroNoise(dist.leftAdd),
    leftNv: "",
    caddLeft: stripRxZeroNoise(dist.caddLeft),
    pd: stripRxZeroNoise(dist.pd),
    pdRight: stripRxZeroNoise(dist.pdRight),
    pdLeft: stripRxZeroNoise(dist.pdLeft),
    isDerived,
  };
}

/**
 * Groups flat prescription rows by visit/order (rxNumber || calendar date) while preserving
 * Spectacles Distance, Spectacles Near, and Contact Lens modalities simultaneously without overwriting.
 */
export function groupPrescriptionsByExamVisit(
  prescriptionsList: Prescription[] | null | undefined
): ExamPrescriptionGroup[] {
  const list = Array.isArray(prescriptionsList) ? prescriptionsList : [];
  if (list.length === 0) return [];

  const sortedDesc = [...list].sort((a, b) => {
    const effDiff = getEffectiveRxTimeMs(b) - getEffectiveRxTimeMs(a);
    if (effDiff !== 0) return effDiff;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  const groupsMap = new Map<string, ExamPrescriptionGroup>();

  for (const rx of sortedDesc) {
    const dateKey =
      safeToISODate(rx.prescribedAt) ||
      safeToISODate(rx.createdAt) ||
      new Date(rx.createdAt).toISOString().split("T")[0];
    const rxNo = rx.rxNumber?.trim() || "";
    const groupKey = rxNo ? `RX:${rxNo}_${dateKey}` : `DT:${dateKey}`;
    const code = normalizeRxTypeCode(rx.rxCategory, rx.prescriptionType);
    const createdMs = new Date(rx.createdAt).getTime();

    let group = groupsMap.get(groupKey);
    if (!group) {
      group = {
        groupKey,
        dateKey,
        prescribedAt: dateKey,
        timestampMs: Number.isNaN(createdMs) ? 0 : createdMs,
        rxNumber: rxNo || null,
        doctorName: rx.doctorName || null,
        lensType: rx.lensType || null,
        frameName: rx.frameName || null,
        partyName: rx.partyName || null,
        notes: rx.notes || null,
        specialInstructions: rx.specialInstructions || null,
        estimatedDelivery: safeToISODate(rx.estimatedDelivery),
        specsDistance: null,
        specsNear: null,
        contactLens: null,
        primaryRx: rx,
        records: [],
      };
      groupsMap.set(groupKey, group);
    }

    group.records.push(rx);
    if (code === "CONTACT_LENS") {
      if (!group.contactLens || (!hasPopulatedRxValues(group.contactLens) && hasPopulatedRxValues(rx))) {
        group.contactLens = rx;
      }
    } else if (code === "NEAR" || rx.prescriptionType === "NEAR") {
      if (!group.specsNear || (!hasPopulatedRxValues(group.specsNear) && hasPopulatedRxValues(rx))) {
        group.specsNear = rx;
      }
    } else {
      if (!group.specsDistance || (!hasPopulatedRxValues(group.specsDistance) && hasPopulatedRxValues(rx))) {
        group.specsDistance = rx;
      }
    }

    // Prefer Spectacles as primary metadata carrier if both Specs & CL exist on the same order
    if (group.specsDistance && hasPopulatedRxValues(group.specsDistance)) {
      group.primaryRx = group.specsDistance;
      if (group.specsDistance.lensType) group.lensType = group.specsDistance.lensType;
      if (group.specsDistance.doctorName && !group.doctorName) group.doctorName = group.specsDistance.doctorName;
    } else if (!hasPopulatedRxValues(group.primaryRx) && hasPopulatedRxValues(rx)) {
      group.primaryRx = rx;
    }
    if (!group.lensType && rx.lensType) group.lensType = rx.lensType;
    if (!group.doctorName && rx.doctorName) group.doctorName = rx.doctorName;
    if (!group.notes && rx.notes) group.notes = rx.notes;
    if (!Number.isNaN(createdMs) && createdMs > group.timestampMs) group.timestampMs = createdMs;
  }

  return Array.from(groupsMap.values());
}

export interface OrderPrescriptionMatchOptions {
  orderNumber?: string | null;
  invoiceId?: string | null;
}

function buildResolvedPairFromSlots(slots: {
  distRx: Prescription | null;
  nearRx: Prescription | null;
  specsDistRx: Prescription | null;
  contactLensRx: Prescription | null;
}): ResolvedOrderPrescriptionPair {
  const { distRx, nearRx, specsDistRx, contactLensRx } = slots;
  const hasDistanceRx = hasPopulatedRxValues(distRx);
  const hasNearRx = hasPopulatedRxValues(nearRx);
  const hasContactLensRx = hasPopulatedRxValues(contactLensRx);

  return {
    distRx,
    nearRx,
    specsDistRx,
    contactLensRx,
    metaRx: specsDistRx || distRx || nearRx || contactLensRx,
    hasDistanceRx,
    hasNearRx,
    hasContactLensRx,
    hasPrescription: hasDistanceRx || hasNearRx || hasContactLensRx,
  };
}

function aggregateOrderRowsToPair(rowsDesc: Prescription[]): ResolvedOrderPrescriptionPair {
  let distRx: Prescription | null = null;
  let specsDistRx: Prescription | null = null;
  let contactLensRx: Prescription | null = null;
  let nearRx: Prescription | null = null;

  for (const rx of rowsDesc) {
    if (!hasPopulatedRxValues(rx)) continue;
    const isCl = normalizeRxTypeCode(rx.rxCategory, rx.prescriptionType) === "CONTACT_LENS";
    if (isCl) {
      if (!contactLensRx) contactLensRx = rx;
      if (rx.prescriptionType === "DISTANCE" && !distRx) distRx = rx;
    } else if (rx.prescriptionType === "DISTANCE") {
      if (!specsDistRx) specsDistRx = rx;
      distRx = specsDistRx;
    }
    if (rx.prescriptionType === "NEAR" && !nearRx) nearRx = rx;
  }

  return buildResolvedPairFromSlots({ distRx, nearRx, specsDistRx, contactLensRx });
}

/**
 * Resolves the paired Distance + Near clinical prescriptions belonging to a specific order/visit.
 * Preserves Contact Lens rows alongside Spectacles without letting either overwrite the other.
 */
export function resolveOrderPrescriptionPair(
  prescriptions: Prescription[] | null | undefined,
  referenceDate?: Date | string | null,
  options?: OrderPrescriptionMatchOptions
): ResolvedOrderPrescriptionPair {
  const list = Array.isArray(prescriptions) ? prescriptions : [];
  if (list.length === 0) {
    return buildResolvedPairFromSlots({
      distRx: null,
      nearRx: null,
      specsDistRx: null,
      contactLensRx: null,
    });
  }

  // Sort newest first so latest exam wins ties deterministically
  const sortedDesc = [...list].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  // 0. Exact orderNumber / invoiceId linkage via clinicalMeta (prevents any historical visit leakage)
  const targetOrderNo = options?.orderNumber?.trim();
  const targetInvoiceId = options?.invoiceId?.trim();
  if (targetOrderNo || targetInvoiceId) {
    const exactLinked = sortedDesc.filter((rx) => {
      if (!hasPopulatedRxValues(rx)) return false;
      const meta = (rx.clinicalMeta || null) as { sourceOrderNo?: string | null; invoiceId?: string | null } | null;
      if (!meta) return false;
      if (targetInvoiceId && meta.invoiceId && meta.invoiceId.trim() === targetInvoiceId) return true;
      if (targetOrderNo && meta.sourceOrderNo && meta.sourceOrderNo.trim() === targetOrderNo) return true;
      return false;
    });
    if (exactLinked.length > 0) {
      return aggregateOrderRowsToPair(exactLinked);
    }
  }

  // 1. Direct transaction timestamp proximity match (within 10 minutes of order/invoice creation)
  // Evaluates raw rows directly before visit-key grouping so reused past rxNumber/prescribedAt cannot merge old orders.
  if (referenceDate) {
    const refMs = new Date(referenceDate).getTime();
    if (!isNaN(refMs)) {
      let closestRow: Prescription | null = null;
      let closestDiff = Infinity;
      for (const rx of sortedDesc) {
        if (!hasPopulatedRxValues(rx)) continue;
        const createdMs = new Date(rx.createdAt).getTime();
        if (isNaN(createdMs)) continue;
        const diff = Math.abs(createdMs - refMs);
        if (diff <= 10 * 60 * 1000 && diff < closestDiff) {
          closestDiff = diff;
          closestRow = rx;
        }
      }
      if (closestRow) {
        const anchorMs = new Date(closestRow.createdAt).getTime();
        const sameTxnRows = sortedDesc.filter((rx) => {
          if (!hasPopulatedRxValues(rx)) return false;
          const createdMs = new Date(rx.createdAt).getTime();
          return !isNaN(createdMs) && Math.abs(createdMs - anchorMs) <= 2 * 60 * 1000;
        });
        if (sameTxnRows.length > 0) {
          return aggregateOrderRowsToPair(sameTxnRows);
        }
      }
    }
  }

  const groupsMap = new Map<string, PrescriptionVisitGroup>();

  for (const rx of sortedDesc) {
    const createdMs = new Date(rx.createdAt).getTime();
    const dateKey =
      safeToISODate(rx.prescribedAt) ||
      safeToISODate(rx.createdAt) ||
      new Date(rx.createdAt).toISOString().split("T")[0];
    const groupKey = rx.rxNumber?.trim() ? `RX:${rx.rxNumber.trim()}_${dateKey}` : `DT:${dateKey}`;
    const isCl = normalizeRxTypeCode(rx.rxCategory, rx.prescriptionType) === "CONTACT_LENS";

    if (!groupsMap.has(groupKey)) {
      groupsMap.set(groupKey, {
        key: groupKey,
        dateKey,
        timestampMs: isNaN(createdMs) ? 0 : createdMs,
        distRx: rx.prescriptionType === "DISTANCE" ? rx : null,
        specsDistRx: rx.prescriptionType === "DISTANCE" && !isCl ? rx : null,
        contactLensRx: isCl ? rx : null,
        nearRx: rx.prescriptionType === "NEAR" ? rx : null,
      });
    } else {
      const existing = groupsMap.get(groupKey)!;
      if (isCl) {
        if (!existing.contactLensRx) existing.contactLensRx = rx;
        if (rx.prescriptionType === "DISTANCE" && !existing.distRx) existing.distRx = rx;
      } else if (rx.prescriptionType === "DISTANCE") {
        if (!existing.specsDistRx) existing.specsDistRx = rx;
        // Spectacles distance takes primary distRx slot over CL if both present in same visit
        existing.distRx = existing.specsDistRx;
      }
      if (rx.prescriptionType === "NEAR" && !existing.nearRx) existing.nearRx = rx;
      if (createdMs > existing.timestampMs) existing.timestampMs = createdMs;
    }
  }

  const groups = Array.from(groupsMap.values()).filter(
    (g) => hasPopulatedRxValues(g.distRx) || hasPopulatedRxValues(g.nearRx) || hasPopulatedRxValues(g.contactLensRx)
  );

  if (groups.length === 0) {
    return buildResolvedPairFromSlots({
      distRx: null,
      nearRx: null,
      specsDistRx: null,
      contactLensRx: null,
    });
  }

  let matchedGroup: PrescriptionVisitGroup = groups[0];

  if (referenceDate) {
    const refMs = new Date(referenceDate).getTime();
    const refDateKey = safeToISODate(referenceDate);

    if (!isNaN(refMs) && refDateKey) {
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

  return buildResolvedPairFromSlots({
    distRx: matchedGroup.distRx,
    nearRx: matchedGroup.nearRx,
    specsDistRx: matchedGroup.specsDistRx,
    contactLensRx: matchedGroup.contactLensRx,
  });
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
  referenceDate?: Date | string | null,
  options?: OrderPrescriptionMatchOptions
): ResolvedPrescriptionDisplay {
  const { distRx, nearRx, contactLensRx, metaRx, hasDistanceRx, hasNearRx, hasContactLensRx } =
    resolveOrderPrescriptionPair(prescriptions, referenceDate, options);

  if (!hasDistanceRx && !hasNearRx && !hasContactLensRx) {
    return {
      sections: [],
      primaryTypeMeta: getRxTypeBadgeMeta(null, null),
      metaRx: null,
      hasPrescription: false,
      isDualDistinct: false,
    };
  }

  const sections: PrescriptionDisplaySection[] = [];
  let primaryTypeMeta = getRxTypeBadgeMeta(null, null);
  let resolvedMetaRx = metaRx;
  let isDualDistinct = false;

  if (hasDistanceRx && distRx && hasNearRx && nearRx) {
    if (isRedundantNearClone(distRx, nearRx)) {
      primaryTypeMeta = getRxTypeBadgeMeta(distRx.rxCategory, distRx.prescriptionType);
      sections.push({ key: "PRIMARY", typeMeta: primaryTypeMeta, rx: distRx });
      resolvedMetaRx = distRx;
    } else {
      const distMeta = getRxTypeBadgeMeta(
        normalizeRxTypeCode(distRx.rxCategory, "DISTANCE") === "CONTACT_LENS"
          ? "CONTACT_LENS"
          : "DISTANCE",
        "DISTANCE"
      );
      const nearMeta = getRxTypeBadgeMeta("NEAR", "NEAR");
      primaryTypeMeta = getRxTypeBadgeMeta(distRx.rxCategory, distRx.prescriptionType);
      sections.push(
        { key: "DISTANCE", typeMeta: distMeta, rx: distRx },
        { key: "NEAR", typeMeta: nearMeta, rx: nearRx }
      );
      resolvedMetaRx = distRx;
      isDualDistinct = true;
    }
  } else if (hasDistanceRx && distRx) {
    primaryTypeMeta = getRxTypeBadgeMeta(distRx.rxCategory, distRx.prescriptionType);
    sections.push({ key: "PRIMARY", typeMeta: primaryTypeMeta, rx: distRx });
    resolvedMetaRx = distRx;
  } else if (hasNearRx && nearRx) {
    primaryTypeMeta = getRxTypeBadgeMeta(nearRx.rxCategory || "NEAR", "NEAR");
    sections.push({ key: "PRIMARY", typeMeta: primaryTypeMeta, rx: nearRx });
    resolvedMetaRx = nearRx || metaRx;
  }

  if (hasContactLensRx && contactLensRx && contactLensRx.id !== distRx?.id) {
    sections.push({
      key: "CONTACT_LENS",
      typeMeta: getRxTypeBadgeMeta("CONTACT_LENS", "DISTANCE"),
      rx: contactLensRx,
    });
    if (sections.length > 1) isDualDistinct = true;
    if (!resolvedMetaRx) {
      resolvedMetaRx = contactLensRx;
      primaryTypeMeta = getRxTypeBadgeMeta("CONTACT_LENS", "DISTANCE");
    }
  }

  return {
    sections,
    primaryTypeMeta,
    metaRx: resolvedMetaRx,
    hasPrescription: true,
    isDualDistinct,
  };
}
