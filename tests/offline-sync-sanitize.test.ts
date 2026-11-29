import test from "node:test";
import assert from "node:assert/strict";

import {
  sanitizeDecimalInput,
  sanitizePrescriptionRow,
  sanitizeOfflinePayloadForSync,
} from "../lib/numeric-sanitize";
import { patientVisitSchema } from "../utils/validators";

test("1. sanitizeDecimalInput converts dashes, empty tokens, and non-numeric placeholders to null", () => {
  const placeholders = ["-", "--", "---", "—", "nil", "N/A", "na", "null", "", "  ", ".", "+", "-.", "+.", "6/6"];
  for (const val of placeholders) {
    assert.equal(sanitizeDecimalInput(val), null, `Expected null for ${JSON.stringify(val)}`);
  }
  assert.equal(sanitizeDecimalInput(null), null);
  assert.equal(sanitizeDecimalInput(undefined), null);
  assert.equal(sanitizeDecimalInput(Number.NaN), null);
  assert.equal(sanitizeDecimalInput(Number.POSITIVE_INFINITY), null);
});

test("2. sanitizeDecimalInput parses optical values, unit wrappers, Plano, and enforces precision bounds", () => {
  assert.equal(sanitizeDecimalInput("-0.75", { min: -999.99, max: 999.99, scale: 2 }), "-0.75");
  assert.equal(sanitizeDecimalInput("+1.5", { min: -999.99, max: 999.99, scale: 2 }), "1.50");
  assert.equal(sanitizeDecimalInput("-1.25D", { min: -999.99, max: 999.99, scale: 2 }), "-1.25");
  assert.equal(sanitizeDecimalInput("Plano", { scale: 2, treatPlanoAsZero: true }), "0.00");
  assert.equal(sanitizeDecimalInput("pl", { scale: 2, treatPlanoAsZero: true }), "0.00");
  assert.equal(sanitizeDecimalInput("-0.00", { scale: 2 }), "0.00");
  assert.equal(
    sanitizeDecimalInput("90°", { min: 0, max: 360, scale: 1, stripDecimalsIfWhole: true }),
    "90"
  );
  assert.equal(
    sanitizeDecimalInput("31.5mm", { min: 0, max: 999.9, scale: 1, stripDecimalsIfWhole: true }),
    "31.5"
  );
  // Overflow outside DB column bounds rejects cleanly to fallback null
  assert.equal(sanitizeDecimalInput("1500", { min: -999.99, max: 999.99, scale: 2 }), null);
  assert.equal(sanitizeDecimalInput("-10", { min: 0, max: 360, scale: 1 }), null);
});

test("3. sanitizePrescriptionRow prevents Postgres 22P02 on dash-filled clinical Rx inputs", () => {
  const sanitized = sanitizePrescriptionRow({
    rightSphere: "-",
    rightCylinder: "--",
    rightAxis: "-",
    rightAdd: "-",
    rightNv: "6/6",
    caddRight: "-",
    leftSphere: "+0.25",
    leftCylinder: "-0.75D",
    leftAxis: "180°",
    leftAdd: "nil",
    leftNv: "6/9",
    caddLeft: "",
    pd: "-",
    pdRight: "31.5mm",
    pdLeft: "-",
  });

  assert.ok(sanitized);
  assert.equal(sanitized.rightSphere, null);
  assert.equal(sanitized.rightCylinder, null);
  assert.equal(sanitized.rightAxis, null);
  assert.equal(sanitized.rightAdd, null);
  assert.equal(sanitized.rightNv, "6/6");
  assert.equal(sanitized.caddRight, "-");
  assert.equal(sanitized.leftSphere, "0.25");
  assert.equal(sanitized.leftCylinder, "-0.75");
  assert.equal(sanitized.leftAxis, "180");
  assert.equal(sanitized.leftAdd, null);
  assert.equal(sanitized.leftNv, "6/9");
  assert.equal(sanitized.caddLeft, null);
  assert.equal(sanitized.pd, null);
  assert.equal(sanitized.pdRight, "31.5");
  assert.equal(sanitized.pdLeft, null);
});

test("4. sanitizeOfflinePayloadForSync heals legacy queued offline invoice payloads cleanly for Zod and DB sync", () => {
  const dirtyQueuedPayload = {
    customer: {
      fullName: "ANIL",
      phone: "9876543210",
    },
    prescriptionEnabled: true,
    prescriptionType: { distance: true, near: true },
    distancePrescription: {
      rightSphere: "-",
      rightCylinder: "-0.50",
      rightAxis: "-",
      rightAdd: "-",
      leftSphere: "Plano",
      leftCylinder: "-",
      leftAxis: "90°",
      leftAdd: "+1.75",
      pdRight: "-",
      pdLeft: "32mm",
    },
    nearPrescription: {
      rightSphere: "-",
      rightCylinder: "-",
      rightAxis: "-",
      leftSphere: "-",
      leftCylinder: "-",
      leftAxis: "-",
    },
    invoiceEnabled: true,
    invoiceItems: [
      {
        description: "Frame + Lens",
        quantity: 1,
        unitPrice: 1200,
        subtotal: 1200,
        discountPercent: 0,
        discountAmount: 0,
        cgstPercent: 0,
        cgstAmount: 0,
        sgstPercent: 0,
        sgstAmount: 0,
        igstPercent: 0,
        igstAmount: 0,
      },
    ],
    paymentMethod: "CASH",
    amountPaid: 500,
    balanceDue: 500,
    additionalDiscount: 200,
    fulfillmentStatus: "PROCESSING",
  };

  const cleaned = sanitizeOfflinePayloadForSync(dirtyQueuedPayload);
  const parsed = patientVisitSchema.safeParse(cleaned);

  assert.equal(parsed.success, true, `Expected schema parse to pass: ${JSON.stringify(parsed)}`);
  if (parsed.success) {
    assert.equal(parsed.data.distancePrescription?.rightSphere, null);
    assert.equal(parsed.data.distancePrescription?.rightCylinder, "-0.50");
    assert.equal(parsed.data.distancePrescription?.rightAxis, null);
    assert.equal(parsed.data.distancePrescription?.leftSphere, "0.00");
    assert.equal(parsed.data.distancePrescription?.leftAxis, "90");
    assert.equal(parsed.data.distancePrescription?.pdRight, null);
    assert.equal(parsed.data.distancePrescription?.pdLeft, "32");
    assert.equal(parsed.data.additionalDiscount, 200);
    assert.equal(parsed.data.fulfillmentStatus, "PROCESSING");
  }
});
