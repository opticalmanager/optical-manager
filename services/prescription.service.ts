"use server";

import { db } from "@/lib/drizzle";
import { prescriptions, customers } from "@/db/schema";
import { eq, and, desc, or, ilike, sql } from "drizzle-orm";
import type { Prescription, NewPrescription } from "@/types";
import type { PrescriptionClinicalMeta } from "@/db/schema/prescriptions";
import { sanitizePrescriptionRow } from "@/lib/numeric-sanitize";

export interface PrescriptionLedgerItem {
  id: string;
  customerId: string;
  customerName: string;
  registrationId: string | null;
  customerPhone: string | null;
  rxNumber: string | null;
  rxCategory: string;
  prescriptionType: string;
  lensType: string | null;
  doctorName: string | null;
  prescribedBy: string | null;
  prescribedAt: string | null;
  rightSphere: string | null;
  rightCylinder: string | null;
  rightAxis: string | null;
  rightAdd: string | null;
  rightNv: string | null;
  leftSphere: string | null;
  leftCylinder: string | null;
  leftAxis: string | null;
  leftAdd: string | null;
  leftNv: string | null;
  clinicalMeta: PrescriptionClinicalMeta | null;
  createdAt: Date;
}

export async function getPrescriptionsPaginatedByShop(options: {
  shopId: string;
  organizationId: string;
  page?: number;
  pageSize?: number;
  search?: string;
  rxCategory?: string;
}): Promise<{
  items: PrescriptionLedgerItem[];
  totalCount: number;
  page: number;
  pageSize: number;
  kpis: {
    totalRecords: number;
    todaysExams: number;
    spectacleCount: number;
    contactLensCount: number;
  };
}> {
  const page = Math.max(1, Number(options.page) || 1);
  const pageSize = Math.min(100, Math.max(5, Number(options.pageSize) || 25));
  const offset = (page - 1) * pageSize;

  const whereParts: any[] = [
    eq(prescriptions.shopId, options.shopId),
    eq(prescriptions.organizationId, options.organizationId),
  ];

  const cat = (options.rxCategory || "ALL").toUpperCase();
  if (cat && cat !== "ALL") {
    whereParts.push(eq(prescriptions.rxCategory, cat));
  }

  const q = (options.search || "").trim();
  if (q) {
    const pattern = `%${q}%`;
    whereParts.push(
      or(
        ilike(customers.fullName, pattern),
        ilike(customers.phone, pattern),
        ilike(customers.registrationId, pattern),
        ilike(prescriptions.rxNumber, pattern),
        ilike(prescriptions.doctorName, pattern)
      )
    );
  }

  const combinedWhere = and(...whereParts);
  const todayIso = new Date().toISOString().split("T")[0];

  const [countRes, items, kpiRows] = await Promise.all([
    db
      .select({ value: sql<number>`count(*)::int` })
      .from(prescriptions)
      .innerJoin(customers, eq(prescriptions.customerId, customers.id))
      .where(combinedWhere),

    db
      .select({
        id: prescriptions.id,
        customerId: prescriptions.customerId,
        customerName: customers.fullName,
        registrationId: customers.registrationId,
        customerPhone: customers.phone,
        rxNumber: prescriptions.rxNumber,
        rxCategory: prescriptions.rxCategory,
        prescriptionType: prescriptions.prescriptionType,
        lensType: prescriptions.lensType,
        doctorName: prescriptions.doctorName,
        prescribedBy: prescriptions.prescribedBy,
        prescribedAt: prescriptions.prescribedAt,
        rightSphere: prescriptions.rightSphere,
        rightCylinder: prescriptions.rightCylinder,
        rightAxis: prescriptions.rightAxis,
        rightAdd: prescriptions.rightAdd,
        rightNv: prescriptions.rightNv,
        leftSphere: prescriptions.leftSphere,
        leftCylinder: prescriptions.leftCylinder,
        leftAxis: prescriptions.leftAxis,
        leftAdd: prescriptions.leftAdd,
        leftNv: prescriptions.leftNv,
        clinicalMeta: prescriptions.clinicalMeta,
        createdAt: prescriptions.createdAt,
      })
      .from(prescriptions)
      .innerJoin(customers, eq(prescriptions.customerId, customers.id))
      .where(combinedWhere)
      .orderBy(desc(sql`COALESCE(${prescriptions.prescribedAt}::timestamp, ${prescriptions.createdAt})`), desc(prescriptions.createdAt))
      .limit(pageSize)
      .offset(offset),

    db
      .select({
        totalRecords: sql<number>`count(*)::int`,
        todaysExams: sql<number>`count(*) filter (where ${prescriptions.prescribedAt} = ${todayIso})::int`,
        spectacleCount: sql<number>`count(*) filter (where ${prescriptions.rxCategory} = 'SPECTACLES')::int`,
        contactLensCount: sql<number>`count(*) filter (where ${prescriptions.rxCategory} = 'CONTACT_LENS')::int`,
      })
      .from(prescriptions)
      .where(
        and(
          eq(prescriptions.shopId, options.shopId),
          eq(prescriptions.organizationId, options.organizationId)
        )
      ),
  ]);

  const kpi = kpiRows[0];
  return {
    items,
    totalCount: Number(countRes[0]?.value || 0),
    page,
    pageSize,
    kpis: {
      totalRecords: Number(kpi?.totalRecords || 0),
      todaysExams: Number(kpi?.todaysExams || 0),
      spectacleCount: Number(kpi?.spectacleCount || 0),
      contactLensCount: Number(kpi?.contactLensCount || 0),
    },
  };
}

/**
 * Get all prescriptions for a customer.
 */
export async function getPrescriptionsByCustomer(
  customerId: string,
  organizationId?: string
): Promise<Prescription[]> {
  const filters = [eq(prescriptions.customerId, customerId)];
  if (organizationId) {
    filters.push(eq(prescriptions.organizationId, organizationId));
  }
  return db
    .select()
    .from(prescriptions)
    .where(and(...filters))
    .orderBy(desc(prescriptions.createdAt));
}

/**
 * Get all prescriptions for a shop.
 */
export async function getPrescriptionsByShop(
  shopId: string
): Promise<Prescription[]> {
  return db
    .select()
    .from(prescriptions)
    .where(eq(prescriptions.shopId, shopId))
    .orderBy(desc(prescriptions.createdAt));
}

/**
 * Get a single prescription by ID.
 */
export async function getPrescriptionById(
  id: string,
  organizationId: string
): Promise<Prescription | null> {
  const [prescription] = await db
    .select()
    .from(prescriptions)
    .where(
      and(
        eq(prescriptions.id, id),
        eq(prescriptions.organizationId, organizationId)
      )
    )
    .limit(1);

  return prescription ?? null;
}

/**
 * Create a new prescription.
 */
export async function createPrescription(
  data: NewPrescription
): Promise<Prescription> {
  const sanitized = sanitizePrescriptionRow(data) || data;
  const [prescription] = await db
    .insert(prescriptions)
    .values(sanitized as NewPrescription)
    .returning();
  return prescription;
}

/**
 * Update a prescription.
 */
export async function updatePrescription(
  id: string,
  organizationId: string,
  data: Partial<NewPrescription>
): Promise<Prescription> {
  const sanitized = sanitizePrescriptionRow(data) || data;
  const [prescription] = await db
    .update(prescriptions)
    .set({ ...sanitized, updatedAt: new Date() })
    .where(
      and(
        eq(prescriptions.id, id),
        eq(prescriptions.organizationId, organizationId)
      )
    )
    .returning();

  return prescription;
}
