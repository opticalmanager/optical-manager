import test from "node:test";
import assert from "node:assert/strict";

import {
  resolveOrderPrescriptionPair,
  hasPopulatedRxValues,
  normalizeRxTypeCode,
  getRxTypeBadgeMeta,
  isRedundantNearClone,
  resolvePrescriptionDisplaySections,
} from "../lib/prescription-helpers";
import {
  buildMultiModeRxSubmission,
  emptyClinicalEyeValues,
  type MultiModePrescriptionState,
} from "../components/shop/ClinicalPrescriptionCard";
import {
  formatClinicalDiopter,
  formatClinicalAdd,
  formatClinicalAxis,
} from "../components/shop/PrescriptionClinicalTable";
import { getLivePublicPrescriptionUrl, getLivePublicInvoiceUrl, getLivePublicReceiptUrl } from "../lib/gst-utils";
import { resolvePrescriptionDisplaySettings, DEFAULT_PRESCRIPTION_ADVISORY_NOTE } from "../lib/document-config";
import { DEFAULT_WHATSAPP_TEMPLATES } from "../utils/whatsapp-templates";
import { parseWhatsAppTemplate } from "../utils/whatsapp-parser";
import type { Prescription } from "../types";

function makeRx(overrides: Partial<Prescription>): Prescription {
  return {
    id: "rx-1",
    organizationId: "org-1",
    shopId: "shop-1",
    customerId: "cust-1",
    rxNumber: null,
    rxCategory: "SPECTACLES",
    prescriptionType: "DISTANCE",
    rightSphere: null,
    rightCylinder: null,
    rightAxis: null,
    rightAdd: null,
    rightNv: null,
    leftSphere: null,
    leftCylinder: null,
    leftAxis: null,
    leftAdd: null,
    leftNv: null,
    pd: null,
    pdRight: null,
    pdLeft: null,
    prescribedBy: null,
    doctorName: null,
    notes: null,
    specialInstructions: null,
    prescribedAt: null,
    estimatedDelivery: null,
    createdAt: new Date("2026-11-10T10:00:00Z"),
    updatedAt: new Date("2026-11-10T10:00:00Z"),
    ...overrides,
  } as Prescription;
}

test("1. resolveOrderPrescriptionPair matches visit closest to order timestamp without mixing different visits", () => {
  const orderTime = new Date("2026-11-10T10:05:00Z");

  const records: Prescription[] = [
    // Newer later-day visit (should NOT overwrite earlier order's Rx when timestamp proximity matches Nov 10 10:00)
    makeRx({
      id: "rx-new-dist",
      rxNumber: "RX-200",
      prescriptionType: "DISTANCE",
      rightSphere: "-3.00",
      leftSphere: "-3.25",
      createdAt: new Date("2026-11-20T14:00:00Z"),
      prescribedAt: "2026-11-20",
    }),
    // Same visit on Nov 10 (DISTANCE + NEAR)
    makeRx({
      id: "rx-10-dist",
      rxNumber: "RX-100",
      prescriptionType: "DISTANCE",
      rightSphere: "-1.50",
      leftSphere: "-1.75",
      doctorName: "Dr. Rao",
      createdAt: new Date("2026-11-10T10:02:00Z"),
      prescribedAt: "2026-11-10",
    }),
    makeRx({
      id: "rx-10-near",
      rxNumber: "RX-100",
      prescriptionType: "NEAR",
      rightSphere: "-1.50",
      rightAdd: "+1.75",
      leftSphere: "-1.75",
      leftAdd: "+1.75",
      createdAt: new Date("2026-11-10T10:02:05Z"),
      prescribedAt: "2026-11-10",
    }),
  ];

  const resolved = resolveOrderPrescriptionPair(records, orderTime);
  assert.equal(resolved.hasPrescription, true);
  assert.equal(resolved.hasDistanceRx, true);
  assert.equal(resolved.hasNearRx, true);
  assert.equal(resolved.distRx?.id, "rx-10-dist");
  assert.equal(resolved.nearRx?.id, "rx-10-near");
  assert.equal(resolved.metaRx?.rxNumber, "RX-100");
  assert.equal(resolved.metaRx?.doctorName, "Dr. Rao");
});

test("2. hasPopulatedRxValues returns false when all power fields are blank/null", () => {
  const emptyRx = makeRx({ id: "rx-empty" });
  assert.equal(hasPopulatedRxValues(emptyRx), false);

  const pair = resolveOrderPrescriptionPair([emptyRx], new Date("2026-11-10T10:00:00Z"));
  assert.equal(pair.hasPrescription, false);
  assert.equal(pair.distRx, null);
  assert.equal(pair.nearRx, null);
});

test("3. Public share URL builders generate isolated document paths", () => {
  const id = "11111111-2222-4333-8444-555555555555";
  assert.equal(
    getLivePublicPrescriptionUrl(id, "https://app.opticalmanager.in"),
    `https://app.opticalmanager.in/share/prescription/${id}`
  );
  assert.equal(
    getLivePublicInvoiceUrl(id, "https://app.opticalmanager.in"),
    `https://app.opticalmanager.in/share/invoice/${id}`
  );
  assert.equal(
    getLivePublicReceiptUrl(id, "https://app.opticalmanager.in"),
    `https://app.opticalmanager.in/share/receipt/${id}`
  );
});

test("4. WhatsApp prescription_sent template uses {{prescription_url}} instead of {{invoice_url}}", () => {
  const tpl = DEFAULT_WHATSAPP_TEMPLATES.prescription_sent;
  assert.ok(tpl.availableVariables.includes("prescription_url"));
  assert.ok(tpl.template.includes("{{prescription_url}}"));
  assert.equal(tpl.template.includes("{{invoice_url}}"), false);

  const parsed = parseWhatsAppTemplate(tpl.template, {
    customer_name: "Amit Verma",
    shop_name: "Punjab Optical Store",
    phone: "9876543210",
    re_sph: "-1.25",
    re_cyl: "-0.50",
    re_axis: "90°",
    re_add: "+1.50",
    le_sph: "-1.00",
    le_cyl: "0.00",
    le_axis: "-",
    le_add: "+1.50",
    pd: "62",
    doctor_name: "Dr. Verma",
    prescription_url: "https://app.opticalmanager.in/share/prescription/abc-123",
  });

  assert.ok(parsed.includes("https://app.opticalmanager.in/share/prescription/abc-123"));
  assert.ok(parsed.includes("Amit Verma"));
  assert.ok(parsed.includes("-1.25"));
});

test("5. resolvePrescriptionDisplaySettings merges shop documentTemplates with clean defaults", () => {
  const defaults = resolvePrescriptionDisplaySettings({});
  assert.equal(defaults.showPrescriptionOnInvoice, false);
  assert.equal(defaults.showPrescriptionOnBooking, true);
  assert.equal(defaults.printRxShowEyewearDetails, true);
  assert.equal(defaults.printRxShowMedicalHistory, true);
  assert.equal(defaults.printRxShowDoctorSignature, true);
  assert.equal(defaults.printRxShowGstin, false);
  assert.equal(defaults.prescriptionAdvisoryNote, DEFAULT_PRESCRIPTION_ADVISORY_NOTE);

  const custom = resolvePrescriptionDisplaySettings({
    shop: {
      settings: {
        documentTemplates: {
          showPrescriptionOnInvoice: true,
          showPrescriptionOnBooking: false,
          printRxShowEyewearDetails: false,
          printRxShowGstin: true,
          prescriptionAdvisoryNote: "Valid for 6 months only.",
        },
      },
    },
  });

  assert.equal(custom.showPrescriptionOnInvoice, true);
  assert.equal(custom.showPrescriptionOnBooking, false);
  assert.equal(custom.printRxShowEyewearDetails, false);
  assert.equal(custom.printRxShowGstin, true);
  assert.equal(custom.prescriptionAdvisoryNote, "Valid for 6 months only.");
});

test("6. normalizeRxTypeCode & getRxTypeBadgeMeta map all 4 form types cleanly", () => {
  assert.equal(normalizeRxTypeCode("SPECTACLES"), "SPECTACLES");
  assert.equal(normalizeRxTypeCode("SPECT_RX"), "SPECTACLES");
  assert.equal(normalizeRxTypeCode("CONTACT_LENS"), "CONTACT_LENS");
  assert.equal(normalizeRxTypeCode("CL"), "CONTACT_LENS");
  assert.equal(normalizeRxTypeCode("DISTANCE"), "DISTANCE");
  assert.equal(normalizeRxTypeCode("DIST"), "DISTANCE");
  assert.equal(normalizeRxTypeCode("NEAR"), "NEAR");
  assert.equal(normalizeRxTypeCode(null, "NEAR"), "NEAR");

  assert.equal(getRxTypeBadgeMeta("CONTACT_LENS").label, "CONTACT LENS");
  assert.equal(getRxTypeBadgeMeta("DISTANCE").label, "DISTANCE");
  assert.equal(getRxTypeBadgeMeta("NEAR").label, "NEAR");
  assert.equal(getRxTypeBadgeMeta("SPECTACLES").label, "SPECTACLES");
});

test("7. resolvePrescriptionDisplaySections collapses legacy auto-cloned NEAR rows into single 2-row section", () => {
  const orderTime = new Date("2026-12-03T18:33:00Z");
  const records: Prescription[] = [
    makeRx({
      id: "rx-dist",
      rxNumber: "PR-8821",
      rxCategory: "SPECTACLES",
      prescriptionType: "DISTANCE",
      rightSphere: "-3.00",
      rightCylinder: "-1.25",
      rightAxis: "180.0",
      rightAdd: "0.00",
      rightNv: "6/6",
      leftSphere: "-2.50",
      leftCylinder: "-1.50",
      leftAxis: "180.0",
      leftAdd: "0.00",
      leftNv: "6/6",
      pdRight: "31.5",
      pdLeft: "31.5",
      createdAt: orderTime,
    }),
    makeRx({
      id: "rx-near-clone",
      rxNumber: "PR-8821",
      rxCategory: "SPECTACLES",
      prescriptionType: "NEAR",
      rightSphere: "-3.00",
      rightCylinder: "-1.25",
      rightAxis: "180.0",
      leftSphere: "-2.50",
      leftCylinder: "-1.50",
      leftAxis: "180.0",
      pdRight: "31.5",
      pdLeft: "31.5",
      createdAt: orderTime,
    }),
  ];

  assert.equal(isRedundantNearClone(records[0], records[1]), true);
  const display = resolvePrescriptionDisplaySections(records, orderTime);
  assert.equal(display.hasPrescription, true);
  assert.equal(display.isDualDistinct, false);
  assert.equal(display.sections.length, 1);
  assert.equal(display.primaryTypeMeta.label, "SPECTACLES");
  assert.equal(display.sections[0].rx.id, "rx-dist");
});

test("8. resolvePrescriptionDisplaySections handles Near-only, CL, Dist, and genuine dual Rx", () => {
  const orderTime = new Date("2026-12-03T18:33:00Z");

  // Near-only form selection
  const nearOnly = resolvePrescriptionDisplaySections(
    [
      makeRx({
        id: "rx-near-only",
        rxCategory: "NEAR",
        prescriptionType: "NEAR",
        rightSphere: "+1.75",
        leftSphere: "+1.75",
        rightNv: "N6",
        leftNv: "N6",
        createdAt: orderTime,
      }),
    ],
    orderTime
  );
  assert.equal(nearOnly.sections.length, 1);
  assert.equal(nearOnly.primaryTypeMeta.label, "NEAR");
  assert.equal(nearOnly.isDualDistinct, false);

  // Contact Lens form selection
  const clOnly = resolvePrescriptionDisplaySections(
    [
      makeRx({
        id: "rx-cl",
        rxCategory: "CONTACT_LENS",
        prescriptionType: "DISTANCE",
        rightSphere: "-4.00",
        leftSphere: "-3.75",
        createdAt: orderTime,
      }),
    ],
    orderTime
  );
  assert.equal(clOnly.sections.length, 1);
  assert.equal(clOnly.primaryTypeMeta.label, "CONTACT LENS");

  // Genuine distinct dual Distance + Near (different Near V/N acuity & power)
  const dualDistinct = resolvePrescriptionDisplaySections(
    [
      makeRx({
        id: "rx-d",
        rxNumber: "PR-9901",
        rxCategory: "SPECTACLES",
        prescriptionType: "DISTANCE",
        rightSphere: "-1.00",
        rightNv: "6/6",
        leftSphere: "-1.25",
        leftNv: "6/6",
        createdAt: orderTime,
      }),
      makeRx({
        id: "rx-n",
        rxNumber: "PR-9901",
        rxCategory: "SPECTACLES",
        prescriptionType: "NEAR",
        rightSphere: "+1.25",
        rightNv: "N6",
        leftSphere: "+1.00",
        leftNv: "N6",
        createdAt: orderTime,
      }),
    ],
    orderTime
  );
  assert.equal(dualDistinct.isDualDistinct, true);
  assert.equal(dualDistinct.sections.length, 2);
});

test("9. Clinical formatting helpers render ADD 0.00 as '-' and clean Axis degrees", () => {
  assert.equal(formatClinicalDiopter("-3.00"), "-3.00");
  assert.equal(formatClinicalDiopter("0.00"), "0.00");
  assert.equal(formatClinicalDiopter("1.25"), "+1.25");
  assert.equal(formatClinicalAdd("0.00"), "-");
  assert.equal(formatClinicalAdd(null), "-");
  assert.equal(formatClinicalAdd("2.00"), "+2.00");
  assert.equal(formatClinicalAxis("180.0"), "180°");
  assert.equal(formatClinicalAxis("90"), "90°");
});

test("10. Store 104 regression: exact order linkage & timestamp isolate new CL order from historical Specs/CL rows sharing rxNumber", () => {
  const orderTime = new Date("2026-12-07T13:39:00.000Z");
  const historicalSpecs2024 = makeRx({
    id: "c3c4366c",
    rxNumber: "2024-2025/CK10196",
    rxCategory: "SPECTACLES",
    prescriptionType: "DISTANCE",
    rightSphere: "-3.00",
    rightCylinder: "-1.25",
    rightAxis: "160",
    leftSphere: "-3.25",
    leftCylinder: "-1.00",
    leftAxis: "180",
    prescribedAt: "2024-05-11",
    createdAt: new Date("2024-05-11T06:30:00.000Z"),
  });
  const historicalSpecsJune = makeRx({
    id: "3db1893d",
    rxNumber: "2026-2027/CK10282",
    rxCategory: "SPECTACLES",
    prescriptionType: "DISTANCE",
    rightSphere: "-4.25",
    rightCylinder: "-1.00",
    rightAxis: "160",
    leftSphere: "-4.25",
    leftCylinder: "-0.75",
    leftAxis: "180",
    prescribedAt: "2026-06-19",
    createdAt: new Date("2026-06-19T06:30:00.000Z"),
  });
  const newOrderCl = makeRx({
    id: "c8cf0bf1",
    rxNumber: "2026-2027/CK10282",
    rxCategory: "CONTACT_LENS",
    prescriptionType: "DISTANCE",
    rightSphere: "-4.00",
    rightCylinder: "-0.75",
    rightAxis: "180",
    leftSphere: "-4.00",
    leftCylinder: "-0.75",
    leftAxis: "180",
    prescribedAt: "2026-06-19",
    clinicalMeta: {
      sourceOrderNo: "ORD-1-2026-0002",
    } as any,
    createdAt: orderTime,
  });

  // Even when prescriptions are sorted DESC (newest first), historical Specs must NEVER override the new CL order
  const res = resolvePrescriptionDisplaySections(
    [newOrderCl, historicalSpecsJune, historicalSpecs2024],
    orderTime,
    { orderNumber: "ORD-1-2026-0002", invoiceId: "7ae721c9-654b-4dd8-a0f3-5b3d64f05a46" }
  );

  assert.equal(res.hasPrescription, true);
  assert.equal(res.sections.length, 1);
  assert.equal(res.primaryTypeMeta.label, "CONTACT LENS");
  assert.equal(res.sections[0].rx.id, "c8cf0bf1");
  assert.equal(res.sections[0].rx.rightSphere, "-4.00");
  assert.equal(res.sections[0].rx.rightCylinder, "-0.75");
  assert.equal(res.sections[0].rx.rightAxis, "180");

  // Also test same-day separate orders without sourceOrderNo: morning Specs vs evening CL do not merge
  const morningSpecs = makeRx({
    id: "rx-am",
    rxCategory: "SPECTACLES",
    prescriptionType: "DISTANCE",
    rightSphere: "-1.50",
    leftSphere: "-1.50",
    prescribedAt: "2026-12-07",
    createdAt: new Date("2026-12-07T04:30:00.000Z"),
  });
  const eveningCl = makeRx({
    id: "rx-pm",
    rxCategory: "CONTACT_LENS",
    prescriptionType: "DISTANCE",
    rightSphere: "-1.25",
    leftSphere: "-1.25",
    prescribedAt: "2026-12-07",
    createdAt: new Date("2026-12-07T11:30:00.000Z"),
  });
  const eveningRes = resolvePrescriptionDisplaySections(
    [eveningCl, morningSpecs],
    new Date("2026-12-07T11:31:00.000Z")
  );
  assert.equal(eveningRes.sections.length, 1);
  assert.equal(eveningRes.sections[0].rx.id, "rx-pm");
  assert.equal(eveningRes.primaryTypeMeta.label, "CONTACT LENS");
});

test("11. buildMultiModeRxSubmission isolates selected/edited modalities without leaking preloaded historical tabs", () => {
  const preloadedBothState: MultiModePrescriptionState = {
    activeTab: "CONTACT_LENS",
    hydratedFromPast: true,
    touchedModes: { CONTACT_LENS: true },
    specsDistance: { ...emptyClinicalEyeValues(), rightSphere: "-4.25", leftSphere: "-4.25" },
    specsNear: emptyClinicalEyeValues(),
    contactLens: {
      ...emptyClinicalEyeValues(),
      rightSphere: "-4.00",
      rightCylinder: "-0.75",
      rightAxis: "180",
      leftSphere: "-4.00",
      leftCylinder: "-0.75",
      leftAxis: "180",
    },
    nearIsOverridden: false,
  };

  const clOnlySub = buildMultiModeRxSubmission(preloadedBothState);
  assert.equal(clOnlySub.contactLensEnabled, true);
  assert.equal(clOnlySub.distanceEnabled, false);
  assert.equal(clOnlySub.nearEnabled, false);
  assert.equal(clOnlySub.distancePrescription, undefined);
  assert.equal(clOnlySub.rxCategory, "CONTACT_LENS");
  assert.equal(clOnlySub.contactLensPrescription?.rightCylinder, "-0.75");

  // Fresh exam with cylindrical Distance + distinct Near keeps ALL selected modes & cylindrical fields
  const freshDualState: MultiModePrescriptionState = {
    activeTab: "SPECTACLES",
    hydratedFromPast: false,
    specsDistance: {
      ...emptyClinicalEyeValues(),
      rightSphere: "-1.00",
      rightCylinder: "-0.75",
      rightAxis: "90",
      leftSphere: "-1.25",
    },
    specsNear: {
      ...emptyClinicalEyeValues(),
      rightSphere: "+1.50",
      rightAdd: "+2.50",
      leftSphere: "+1.25",
      leftAdd: "+2.50",
    },
    contactLens: emptyClinicalEyeValues(),
    nearIsOverridden: true,
  };
  const dualSub = buildMultiModeRxSubmission(freshDualState);
  assert.equal(dualSub.distanceEnabled, true);
  assert.equal(dualSub.nearEnabled, true);
  assert.equal(dualSub.contactLensEnabled, false);
  assert.equal(dualSub.distancePrescription?.rightCylinder, "-0.75");
  assert.equal(dualSub.nearPrescription?.rightSphere, "+1.50");
});
