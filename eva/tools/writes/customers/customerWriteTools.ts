import { z } from "zod";
import { db } from "@/lib/drizzle";
import { appointments, customers } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { assertShopsBelongToOrg } from "@/eva/security/contextGuard";
import { strictNoTenantFields } from "@/eva/tools/types";
import {
  buildConcurrencySnapshot,
  type EvaWriteToolDefinition,
} from "@/eva/tools/writes/types";

const PHONE_REGEX = /^[0-9+\-\s()]{7,20}$/;

// ─── 1. Tier 1: update_customer_contact_or_notes ───────────────────────────────

const updateCustomerContactSchema = strictNoTenantFields({
  customerId: z.string().uuid().describe("UUID of the customer record to update."),
  phone: z.string().trim().regex(PHONE_REGEX, "Invalid phone format").optional(),
  email: z.string().trim().email("Invalid email address").max(255).optional(),
  address: z.string().trim().max(500).optional(),
  city: z.string().trim().max(100).optional(),
  pincode: z.string().trim().max(20).optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const updateCustomerContactOrNotesTool: EvaWriteToolDefinition<
  typeof updateCustomerContactSchema
> = {
  name: "update_customer_contact_or_notes",
  domain: "customers",
  description:
    "Tier 1 low-risk update for a single customer's phone, email, address, city, pincode, or notes.",
  riskTier: "tier_1_low",
  operationType: "update",
  targetEntityType: "customer",
  inputSchema: updateCustomerContactSchema,
  editableFields: ["phone", "email", "address", "city", "pincode", "notes"],
  async dryRunValidateAndPreview(input, ctx) {
    if (
      input.phone === undefined &&
      input.email === undefined &&
      input.address === undefined &&
      input.city === undefined &&
      input.pincode === undefined &&
      input.notes === undefined
    ) {
      return {
        ok: false,
        errorCode: "NO_FIELDS_PROVIDED",
        message: "Provide at least one contact or note field to update.",
      };
    }

    const [existing] = await db
      .select()
      .from(customers)
      .where(
        and(
          eq(customers.id, input.customerId),
          eq(customers.organizationId, ctx.organizationId)
        )
      )
      .limit(1);

    if (!existing) {
      return {
        ok: false,
        errorCode: "CUSTOMER_NOT_FOUND",
        message: "Customer record not found in your organization.",
      };
    }

    const diffPreview = [];
    if (input.phone !== undefined) {
      diffPreview.push({
        field: "phone",
        label: "Phone",
        before: existing.phone ?? null,
        after: input.phone,
        editable: true,
      });
    }
    if (input.email !== undefined) {
      diffPreview.push({
        field: "email",
        label: "Email",
        before: existing.email ?? null,
        after: input.email,
        editable: true,
      });
    }
    if (input.address !== undefined) {
      diffPreview.push({
        field: "address",
        label: "Address",
        before: existing.address ?? null,
        after: input.address,
        editable: true,
      });
    }
    if (input.city !== undefined) {
      diffPreview.push({
        field: "city",
        label: "City",
        before: existing.city ?? null,
        after: input.city,
        editable: true,
      });
    }
    if (input.pincode !== undefined) {
      diffPreview.push({
        field: "pincode",
        label: "Pincode",
        before: existing.pincode ?? null,
        after: input.pincode,
        editable: true,
      });
    }
    if (input.notes !== undefined) {
      diffPreview.push({
        field: "notes",
        label: "Notes",
        before: existing.notes ?? null,
        after: input.notes,
        editable: true,
      });
    }

    return {
      ok: true,
      preview: {
        targetEntityType: "customer",
        targetEntityId: existing.id,
        targetShopIds: [existing.shopId],
        diffPreview,
        concurrencySnapshot: buildConcurrencySnapshot({
          updatedAt: existing.updatedAt,
          fields: {
            phone: existing.phone,
            email: existing.email,
            address: existing.address,
            city: existing.city,
            pincode: existing.pincode,
            notes: existing.notes,
          },
        }),
        beforeSnapshot: {
          phone: existing.phone,
          email: existing.email,
          address: existing.address,
          city: existing.city,
          pincode: existing.pincode,
          notes: existing.notes,
        },
      },
    };
  },
};

// ─── 2. Tier 2: create_customer ────────────────────────────────────────────────

const createCustomerSchema = strictNoTenantFields({
  shopId: z.string().uuid().describe("Branch shop UUID where customer is registered."),
  fullName: z.string().trim().min(2).max(255),
  phone: z.string().trim().regex(PHONE_REGEX, "Invalid phone format").optional(),
  email: z.string().trim().email().max(255).optional(),
  gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional(),
  city: z.string().trim().max(100).optional(),
  address: z.string().trim().max(500).optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const createCustomerTool: EvaWriteToolDefinition<typeof createCustomerSchema> = {
  name: "create_customer",
  domain: "customers",
  description:
    "Tier 2 confirmation-required creation of a new customer/patient profile in a verified branch.",
  riskTier: "tier_2_high",
  operationType: "create",
  targetEntityType: "customer",
  inputSchema: createCustomerSchema,
  editableFields: ["fullName", "phone", "email", "gender", "city", "address", "notes"],
  async dryRunValidateAndPreview(input, ctx) {
    try {
      await assertShopsBelongToOrg(ctx.organizationId, [input.shopId], {
        preloadedAllowedShopIds: ctx.allowedShopIds,
      });
    } catch {
      return {
        ok: false,
        errorCode: "TENANT_ACCESS_DENIED",
        message: "Requested branch does not belong to your organization.",
      };
    }

    const warnings: string[] = [];
    if (input.phone) {
      const [dup] = await db
        .select({ id: customers.id, fullName: customers.fullName })
        .from(customers)
        .where(
          and(
            eq(customers.organizationId, ctx.organizationId),
            eq(customers.phone, input.phone)
          )
        )
        .limit(1);
      if (dup) {
        warnings.push(`A customer (${dup.fullName}) already uses phone ${input.phone}.`);
      }
    }

    return {
      ok: true,
      preview: {
        targetEntityType: "customer",
        targetEntityId: null,
        targetShopIds: [input.shopId],
        warnings,
        diffPreview: [
          { field: "fullName", label: "Full Name", before: null, after: input.fullName, editable: true },
          { field: "phone", label: "Phone", before: null, after: input.phone ?? null, editable: true },
          { field: "email", label: "Email", before: null, after: input.email ?? null, editable: true },
          { field: "city", label: "City", before: null, after: input.city ?? null, editable: true },
          { field: "notes", label: "Notes", before: null, after: input.notes ?? null, editable: true },
        ],
        concurrencySnapshot: buildConcurrencySnapshot({ fields: { newRecord: true } }),
        beforeSnapshot: null,
      },
    };
  },
};

// ─── 3. Tier 2: create_prescription ────────────────────────────────────────────

const POWER_REGEX = /^[+-]?\d{1,2}(\.\d{1,2})?$/;

const createPrescriptionSchema = strictNoTenantFields({
  customerId: z.string().uuid(),
  shopId: z.string().uuid(),
  prescriptionType: z.enum(["DISTANCE", "NEAR"]),
  rxCategory: z.enum(["SPECTACLES", "CONTACT_LENS"]).optional(),
  rightSphere: z.string().trim().regex(POWER_REGEX, "Invalid OD Sphere").optional(),
  rightCylinder: z.string().trim().regex(POWER_REGEX, "Invalid OD Cylinder").optional(),
  rightAxis: z.number().min(0).max(180).optional(),
  rightAdd: z.string().trim().regex(POWER_REGEX, "Invalid OD Add").optional(),
  leftSphere: z.string().trim().regex(POWER_REGEX, "Invalid OS Sphere").optional(),
  leftCylinder: z.string().trim().regex(POWER_REGEX, "Invalid OS Cylinder").optional(),
  leftAxis: z.number().min(0).max(180).optional(),
  leftAdd: z.string().trim().regex(POWER_REGEX, "Invalid OS Add").optional(),
  pd: z.number().min(40).max(85).optional(),
  doctorName: z.string().trim().max(255).optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const createPrescriptionTool: EvaWriteToolDefinition<
  typeof createPrescriptionSchema
> = {
  name: "create_prescription",
  domain: "customers",
  description:
    "Tier 2 confirmation-required creation of a clinical optical/contact-lens Rx prescription for an existing customer.",
  riskTier: "tier_2_high",
  operationType: "create",
  targetEntityType: "prescription",
  inputSchema: createPrescriptionSchema,
  editableFields: [
    "rightSphere",
    "rightCylinder",
    "rightAxis",
    "rightAdd",
    "leftSphere",
    "leftCylinder",
    "leftAxis",
    "leftAdd",
    "pd",
    "doctorName",
    "notes",
  ],
  async dryRunValidateAndPreview(input, ctx) {
    try {
      await assertShopsBelongToOrg(ctx.organizationId, [input.shopId], {
        preloadedAllowedShopIds: ctx.allowedShopIds,
      });
    } catch {
      return {
        ok: false,
        errorCode: "TENANT_ACCESS_DENIED",
        message: "Requested branch does not belong to your organization.",
      };
    }

    const [cust] = await db
      .select({ id: customers.id, fullName: customers.fullName })
      .from(customers)
      .where(
        and(
          eq(customers.id, input.customerId),
          eq(customers.organizationId, ctx.organizationId)
        )
      )
      .limit(1);

    if (!cust) {
      return {
        ok: false,
        errorCode: "CUSTOMER_NOT_FOUND",
        message: "Customer not found in your organization.",
      };
    }

    return {
      ok: true,
      preview: {
        targetEntityType: "prescription",
        targetEntityId: null,
        targetShopIds: [input.shopId],
        diffPreview: [
          { field: "customerName", label: "Patient", before: null, after: cust.fullName, editable: false },
          { field: "prescriptionType", label: "Rx Type", before: null, after: input.prescriptionType, editable: false },
          { field: "rightSphere", label: "OD Sphere", before: null, after: input.rightSphere ?? null, editable: true },
          { field: "rightCylinder", label: "OD Cylinder", before: null, after: input.rightCylinder ?? null, editable: true },
          { field: "leftSphere", label: "OS Sphere", before: null, after: input.leftSphere ?? null, editable: true },
          { field: "leftCylinder", label: "OS Cylinder", before: null, after: input.leftCylinder ?? null, editable: true },
          { field: "pd", label: "PD (mm)", before: null, after: input.pd ?? null, editable: true },
          { field: "doctorName", label: "Doctor", before: null, after: input.doctorName ?? null, editable: true },
        ],
        concurrencySnapshot: buildConcurrencySnapshot({ fields: { customerId: cust.id } }),
        beforeSnapshot: null,
      },
    };
  },
};

// ─── 4. Tier 1: update_appointment_status ──────────────────────────────────────

const updateAppointmentStatusSchema = strictNoTenantFields({
  appointmentId: z.string().uuid(),
  status: z.enum(["PENDING", "CONFIRMED", "COMPLETED", "CANCELLED", "NO_SHOW"]),
});

export const updateAppointmentStatusTool: EvaWriteToolDefinition<
  typeof updateAppointmentStatusSchema
> = {
  name: "update_appointment_status",
  domain: "customers",
  description:
    "Tier 1 low-risk update for an existing eye-test appointment status.",
  riskTier: "tier_1_low",
  operationType: "update",
  targetEntityType: "appointment",
  inputSchema: updateAppointmentStatusSchema,
  editableFields: ["status"],
  async dryRunValidateAndPreview(input, ctx) {
    const [existing] = await db
      .select()
      .from(appointments)
      .where(
        and(
          eq(appointments.id, input.appointmentId),
          eq(appointments.organizationId, ctx.organizationId)
        )
      )
      .limit(1);

    if (!existing) {
      return {
        ok: false,
        errorCode: "APPOINTMENT_NOT_FOUND",
        message: "Appointment not found in your organization.",
      };
    }

    return {
      ok: true,
      preview: {
        targetEntityType: "appointment",
        targetEntityId: existing.id,
        targetShopIds: [existing.shopId],
        diffPreview: [
          {
            field: "status",
            label: "Appointment Status",
            before: existing.status,
            after: input.status,
            editable: true,
          },
        ],
        concurrencySnapshot: buildConcurrencySnapshot({
          updatedAt: existing.updatedAt,
          fields: { status: existing.status },
        }),
        beforeSnapshot: { status: existing.status },
      },
    };
  },
};
