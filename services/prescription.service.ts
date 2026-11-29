"use server";

import { db } from "@/lib/drizzle";
import { prescriptions } from "@/db/schema";
import { eq, and, desc } from "drizzle-orm";
import type { Prescription, NewPrescription } from "@/types";
import { sanitizePrescriptionRow } from "@/lib/numeric-sanitize";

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
