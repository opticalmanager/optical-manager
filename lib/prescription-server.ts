import { prescriptions, type PrescriptionClinicalMeta } from "@/db/schema/prescriptions";
import { and, eq, inArray } from "drizzle-orm";
import { sanitizeClinicalMeta, sanitizePrescriptionRow, isZeroNumericToken } from "./numeric-sanitize";
import { safeToISODate } from "./invoice-helpers";

export interface RawPrescriptionModePayload {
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
  pdRight?: string | null;
  pdLeft?: string | null;
  pd?: string | null;
  rightBc?: string | null;
  leftBc?: string | null;
  rightDia?: string | null;
  leftDia?: string | null;
  rightKrdv?: string | null;
  leftKrdv?: string | null;
  rightKrdh?: string | null;
  leftKrdh?: string | null;
  clAddTier?: string | null;
  clinicalMeta?: PrescriptionClinicalMeta | null;
}

export interface PersistMultiModePrescriptionInput {
  customerId: string;
  shopId: string;
  organizationId: string;
  distanceEnabled?: boolean;
  nearEnabled?: boolean;
  contactLensEnabled?: boolean;
  distancePrescription?: RawPrescriptionModePayload | null;
  nearPrescription?: RawPrescriptionModePayload | null;
  contactLensPrescription?: RawPrescriptionModePayload | null;
  doctorName?: string | null;
  prescribedAt?: string | null;
  partyName?: string | null;
  frameName?: string | null;
  estimatedDelivery?: string | null;
  specialInstructions?: string | null;
  notes?: string | null;
  lensType?: string | null;
  rxNumber?: string | null;
  rxCategory?: string | null;
  timestampOverride?: Date;
  onInsertedIds?: (ids: string[]) => void;
}

function extractClinicalMeta(raw: RawPrescriptionModePayload): PrescriptionClinicalMeta | null {
  const existing = raw.clinicalMeta ? { ...raw.clinicalMeta } : {};
  const hasFlatCl =
    raw.rightBc ||
    raw.leftBc ||
    raw.rightDia ||
    raw.leftDia ||
    raw.rightKrdv ||
    raw.leftKrdv ||
    raw.rightKrdh ||
    raw.leftKrdh ||
    raw.clAddTier;

  if (hasFlatCl) {
    existing.cl = {
      ...(existing.cl || {}),
      rightBc: raw.rightBc ?? existing.cl?.rightBc ?? null,
      leftBc: raw.leftBc ?? existing.cl?.leftBc ?? null,
      rightDia: raw.rightDia ?? existing.cl?.rightDia ?? null,
      leftDia: raw.leftDia ?? existing.cl?.leftDia ?? null,
      rightKrdv: raw.rightKrdv ?? existing.cl?.rightKrdv ?? null,
      leftKrdv: raw.leftKrdv ?? existing.cl?.leftKrdv ?? null,
      rightKrdh: raw.rightKrdh ?? existing.cl?.rightKrdh ?? null,
      leftKrdh: raw.leftKrdh ?? existing.cl?.leftKrdh ?? null,
      addTier: raw.clAddTier ?? existing.cl?.addTier ?? null,
    };
  }
  return sanitizeClinicalMeta(existing) as PrescriptionClinicalMeta | null;
}

function hasAnyPayloadValue(raw?: RawPrescriptionModePayload | null): boolean {
  if (!raw) return false;
  return Boolean(
    raw.rightSphere ||
      raw.leftSphere ||
      !isZeroNumericToken(raw.rightCylinder) ||
      !isZeroNumericToken(raw.leftCylinder) ||
      !isZeroNumericToken(raw.rightAdd) ||
      !isZeroNumericToken(raw.leftAdd) ||
      !isZeroNumericToken(raw.rightNv) ||
      !isZeroNumericToken(raw.leftNv) ||
      !isZeroNumericToken(raw.rightBc) ||
      !isZeroNumericToken(raw.leftBc) ||
      !isZeroNumericToken(raw.rightDia) ||
      !isZeroNumericToken(raw.leftDia) ||
      !isZeroNumericToken(raw.rightKrdv) ||
      !isZeroNumericToken(raw.leftKrdv) ||
      extractClinicalMeta(raw)
  );
}

function buildRowValues(
  raw: RawPrescriptionModePayload,
  input: PersistMultiModePrescriptionInput,
  prescriptionType: "DISTANCE" | "NEAR",
  rxCategory: string
) {
  const clean = sanitizePrescriptionRow(raw) || {
    rightSphere: null,
    rightCylinder: null,
    rightAxis: null,
    rightAdd: null,
    rightNv: null,
    caddRight: null,
    leftSphere: null,
    leftCylinder: null,
    leftAxis: null,
    leftAdd: null,
    leftNv: null,
    caddLeft: null,
    pd: null,
    pdRight: null,
    pdLeft: null,
  };
  const rxDateStr =
    safeToISODate(input.prescribedAt) || new Date().toISOString().split("T")[0];

  return {
    customerId: input.customerId,
    shopId: input.shopId,
    organizationId: input.organizationId,
    prescriptionType,
    rightSphere: clean.rightSphere,
    rightCylinder: clean.rightCylinder,
    rightAxis: clean.rightAxis,
    rightAdd: clean.rightAdd,
    rightNv: clean.rightNv,
    caddRight: clean.caddRight,
    leftSphere: clean.leftSphere,
    leftCylinder: clean.leftCylinder,
    leftAxis: clean.leftAxis,
    leftAdd: clean.leftAdd,
    leftNv: clean.leftNv,
    caddLeft: clean.caddLeft,
    rxNumber: input.rxNumber || null,
    rxCategory,
    lensType: input.lensType || null,
    pdRight: clean.pdRight,
    pdLeft: clean.pdLeft,
    pd: clean.pd,
    doctorName: input.doctorName || null,
    partyName: input.partyName || null,
    frameName: input.frameName || null,
    estimatedDelivery: safeToISODate(input.estimatedDelivery),
    specialInstructions: input.specialInstructions || null,
    notes: input.notes || null,
    clinicalMeta: extractClinicalMeta(raw),
    prescribedBy: input.doctorName || null,
    prescribedAt: rxDateStr,
    ...(input.timestampOverride
      ? { createdAt: input.timestampOverride, updatedAt: input.timestampOverride }
      : {}),
  };
}

/**
 * Inserts multi-mode prescriptions (Spectacles Distance, Near, and Contact Lens) in one transaction
 * without letting Contact Lens overwrite Spectacles on shared exams.
 */
export async function persistMultiModePrescriptions(
  tx: any,
  input: PersistMultiModePrescriptionInput
): Promise<string | null> {
  let primaryInsertedId: string | null = null;
  const insertedIds: string[] = [];
  const rawCategory = String(input.rxCategory || "SPECTACLES").toUpperCase();

  // 1. Primary Distance / Spectacles or legacy single-mode CL
  if (input.distanceEnabled && input.distancePrescription) {
    const distCategory =
      rawCategory === "CONTACT_LENS"
        ? "CONTACT_LENS"
        : rawCategory === "DISTANCE"
        ? "DISTANCE"
        : "SPECTACLES";
    const [inserted] = await tx
      .insert(prescriptions)
      .values(buildRowValues(input.distancePrescription, input, "DISTANCE", distCategory))
      .returning({ id: prescriptions.id });
    if (inserted?.id) {
      insertedIds.push(inserted.id);
      if (!primaryInsertedId) primaryInsertedId = inserted.id;
    }
  }

  // 2. Near Prescription
  if (input.nearEnabled && input.nearPrescription) {
    const nearCategory = rawCategory === "CONTACT_LENS" ? "CONTACT_LENS" : "NEAR";
    const [inserted] = await tx
      .insert(prescriptions)
      .values(buildRowValues(input.nearPrescription, input, "NEAR", nearCategory))
      .returning({ id: prescriptions.id });
    if (inserted?.id) {
      insertedIds.push(inserted.id);
      if (!primaryInsertedId) primaryInsertedId = inserted.id;
    }
  }

  // 3. Dedicated Contact Lens Prescription (alongside Spectacles Distance/Near)
  const shouldInsertSeparateCl =
    Boolean(input.contactLensPrescription && hasAnyPayloadValue(input.contactLensPrescription)) &&
    !(input.distanceEnabled && rawCategory === "CONTACT_LENS" && input.contactLensPrescription === input.distancePrescription);

  if (shouldInsertSeparateCl && input.contactLensPrescription) {
    const [inserted] = await tx
      .insert(prescriptions)
      .values(buildRowValues(input.contactLensPrescription, input, "DISTANCE", "CONTACT_LENS"))
      .returning({ id: prescriptions.id });
    if (inserted?.id) {
      insertedIds.push(inserted.id);
      if (!primaryInsertedId) primaryInsertedId = inserted.id;
    }
  }

  if (input.onInsertedIds && insertedIds.length > 0) {
    input.onInsertedIds(insertedIds);
  }

  return primaryInsertedId;
}

/**
 * Stamps newly created prescription rows with exact orderNumber & invoiceId linkage
 * inside clinicalMeta so Order Form / Invoice / Rx Views never pull stale historical visits.
 */
export async function linkPrescriptionsToOrder(
  tx: any,
  prescriptionIds: string[],
  orderNumber: string,
  invoiceId: string
): Promise<void> {
  if (!prescriptionIds || prescriptionIds.length === 0) return;
  const rows = await tx
    .select({ id: prescriptions.id, clinicalMeta: prescriptions.clinicalMeta })
    .from(prescriptions)
    .where(inArray(prescriptions.id, prescriptionIds));

  for (const row of rows) {
    const nextMeta = sanitizeClinicalMeta({
      ...(row.clinicalMeta || {}),
      sourceOrderNo: orderNumber,
      invoiceId,
    });
    await tx
      .update(prescriptions)
      .set({ clinicalMeta: nextMeta })
      .where(eq(prescriptions.id, row.id));
  }
}

/**
 * Upserts a specific (prescriptionType, rxCategory) slot when editing an existing patient profile,
 * preventing CONTACT_LENS updates from overwriting SPECTACLES rows and vice versa.
 */
export async function upsertPatientPrescriptionSlot(
  tx: any,
  input: PersistMultiModePrescriptionInput,
  raw: RawPrescriptionModePayload,
  prescriptionType: "DISTANCE" | "NEAR",
  rxCategory: string
): Promise<void> {
  const rowVals = buildRowValues(raw, input, prescriptionType, rxCategory);
  const categoryFilter =
    rxCategory === "CONTACT_LENS"
      ? eq(prescriptions.rxCategory, "CONTACT_LENS")
      : eq(prescriptions.rxCategory, rxCategory);

  const [existing] = await tx
    .select({ id: prescriptions.id })
    .from(prescriptions)
    .where(
      and(
        eq(prescriptions.customerId, input.customerId),
        eq(prescriptions.organizationId, input.organizationId),
        eq(prescriptions.prescriptionType, prescriptionType),
        categoryFilter
      )
    )
    .limit(1);

  if (existing) {
    const { createdAt: _ignored, ...updateVals } = rowVals as any;
    await tx
      .update(prescriptions)
      .set({ ...updateVals, updatedAt: new Date() })
      .where(eq(prescriptions.id, existing.id));
  } else {
    await tx.insert(prescriptions).values(rowVals);
  }
}
