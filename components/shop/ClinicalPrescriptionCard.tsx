"use client";

import React from "react";
import { Eye, Plus, Calendar, Stethoscope, ChevronDown, Download, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { sanitizeDecimalInput, isZeroNumericToken } from "@/lib/numeric-sanitize";
import type { PrescriptionClinicalMeta } from "@/db/schema/prescriptions";
import {
  normalizeRxTypeCode,
  getRxTypeBadgeMeta,
  deriveNearFromDistance,
  stripRxZeroNoise,
  type CanonicalRxTypeCode,
  type ExamPrescriptionGroup,
} from "@/lib/prescription-helpers";

export interface ClinicalPrescriptionValues {
  rxNumber?: string;
  rxCategory?: string; // "SPECTACLES" | "CONTACT_LENS" | "DISTANCE" | "NEAR"
  activeMode?: "ALL" | "DISTANCE" | "NEAR";
  lensType?: string;
  doctorName?: string;
  prescribedAt?: string;

  // Right eye (OD)
  rightSphere?: string;
  rightCylinder?: string;
  rightAxis?: string;
  rightAdd?: string;
  rightNv?: string;
  pdRight?: string;
  caddRight?: string;

  // Left eye (OS)
  leftSphere?: string;
  leftCylinder?: string;
  leftAxis?: string;
  leftAdd?: string;
  leftNv?: string;
  pdLeft?: string;
  caddLeft?: string;

  // Contact Lens optical fitting parameters
  rightBc?: string;
  leftBc?: string;
  rightDia?: string;
  leftDia?: string;
  rightKrdv?: string;
  leftKrdv?: string;
  rightKrdh?: string;
  leftKrdh?: string;
  clAddTier?: string;

  // Additional
  pd?: string;
  notes?: string;
  clinicalMeta?: PrescriptionClinicalMeta | null;
}

export interface MultiModePrescriptionState {
  activeTab: CanonicalRxTypeCode;
  rxNumber?: string;
  lensType?: string;
  doctorName?: string;
  prescribedAt?: string;
  notes?: string;
  specsDistance: ClinicalPrescriptionValues;
  specsNear: ClinicalPrescriptionValues;
  contactLens: ClinicalPrescriptionValues;
  nearIsOverridden?: boolean;
  /** True when hydrated from a customer's past exam so untouched unselected modes do not leak into a new order. */
  hydratedFromPast?: boolean;
  /** Tracks which mode tabs the user actively modified during this form session. */
  touchedModes?: Partial<Record<CanonicalRxTypeCode, boolean>>;
}

export function emptyClinicalEyeValues(defaultPd = ""): ClinicalPrescriptionValues {
  return {
    rightSphere: "",
    rightCylinder: "",
    rightAxis: "",
    rightAdd: "",
    rightNv: "",
    pdRight: defaultPd,
    caddRight: "",
    leftSphere: "",
    leftCylinder: "",
    leftAxis: "",
    leftAdd: "",
    leftNv: "",
    pdLeft: defaultPd,
    caddLeft: "",
    rightBc: "",
    leftBc: "",
    rightDia: "",
    leftDia: "",
    rightKrdv: "",
    leftKrdv: "",
    rightKrdh: "",
    leftKrdh: "",
    clAddTier: "",
    pd: defaultPd ? String(Number(defaultPd) * 2) : "",
    clinicalMeta: null,
  };
}

export function hasModeClinicalValues(v?: ClinicalPrescriptionValues | null): boolean {
  if (!v) return false;
  return Boolean(
    stripRxZeroNoise(v.rightSphere) ||
      stripRxZeroNoise(v.leftSphere) ||
      stripRxZeroNoise(v.rightCylinder) ||
      stripRxZeroNoise(v.leftCylinder) ||
      stripRxZeroNoise(v.rightAdd) ||
      stripRxZeroNoise(v.leftAdd) ||
      stripRxZeroNoise(v.rightNv) ||
      stripRxZeroNoise(v.leftNv) ||
      stripRxZeroNoise(v.caddRight) ||
      stripRxZeroNoise(v.caddLeft) ||
      stripRxZeroNoise(v.rightBc) ||
      stripRxZeroNoise(v.leftBc) ||
      stripRxZeroNoise(v.rightDia) ||
      stripRxZeroNoise(v.leftDia) ||
      stripRxZeroNoise(v.rightKrdv) ||
      stripRxZeroNoise(v.leftKrdv) ||
      stripRxZeroNoise(v.rightKrdh) ||
      stripRxZeroNoise(v.leftKrdh)
  );
}

/**
 * Converts a database prescription row into clean UI state, removing zero-noise placeholders
 * and flattening structured Contact Lens metadata (BC, DIA, KRDV, KRDH).
 */
export function prescriptionRowToClinicalValues(rx: any): ClinicalPrescriptionValues {
  if (!rx) return emptyClinicalEyeValues();
  const cl = (rx.clinicalMeta?.cl || {}) as NonNullable<PrescriptionClinicalMeta["cl"]>;
  const fmt = (val: unknown) => {
    const clean = stripRxZeroNoise(val);
    if (!clean) return "";
    const n = Number(clean);
    if (!Number.isNaN(n)) return `${n > 0 ? "+" : ""}${n.toFixed(2)}`;
    return clean;
  };
  const sph = (val: unknown) => {
    if (val === null || val === undefined || String(val).trim() === "") return "";
    const n = Number(val);
    if (!Number.isNaN(n)) return `${n > 0 ? "+" : ""}${n.toFixed(2)}`;
    return String(val);
  };
  return {
    rxNumber: rx.rxNumber || "",
    rxCategory: rx.rxCategory || "SPECTACLES",
    activeMode: rx.prescriptionType === "NEAR" ? "NEAR" : "DISTANCE",
    lensType: rx.lensType || "",
    doctorName: rx.doctorName || "",
    prescribedAt: rx.prescribedAt ? String(rx.prescribedAt).slice(0, 10) : "",
    rightSphere: hasModeClinicalValues({
      rightSphere: sph(rx.rightSphere),
      rightCylinder: fmt(rx.rightCylinder),
      rightAdd: fmt(rx.rightAdd),
      rightNv: stripRxZeroNoise(rx.rightNv),
      caddRight: stripRxZeroNoise(rx.caddRight),
      rightBc: stripRxZeroNoise(cl.rightBc),
      rightDia: stripRxZeroNoise(cl.rightDia),
    })
      ? sph(rx.rightSphere)
      : "",
    rightCylinder: fmt(rx.rightCylinder),
    rightAxis: stripRxZeroNoise(rx.rightAxis),
    rightAdd: fmt(rx.rightAdd),
    rightNv: stripRxZeroNoise(rx.rightNv),
    pdRight: stripRxZeroNoise(rx.pdRight),
    caddRight: stripRxZeroNoise(rx.caddRight),
    leftSphere: hasModeClinicalValues({
      leftSphere: sph(rx.leftSphere),
      leftCylinder: fmt(rx.leftCylinder),
      leftAdd: fmt(rx.leftAdd),
      leftNv: stripRxZeroNoise(rx.leftNv),
      caddLeft: stripRxZeroNoise(rx.caddLeft),
      leftBc: stripRxZeroNoise(cl.leftBc),
      leftDia: stripRxZeroNoise(cl.leftDia),
    })
      ? sph(rx.leftSphere)
      : "",
    leftCylinder: fmt(rx.leftCylinder),
    leftAxis: stripRxZeroNoise(rx.leftAxis),
    leftAdd: fmt(rx.leftAdd),
    leftNv: stripRxZeroNoise(rx.leftNv),
    pdLeft: stripRxZeroNoise(rx.pdLeft),
    caddLeft: stripRxZeroNoise(rx.caddLeft),
    rightBc: stripRxZeroNoise(cl.rightBc),
    leftBc: stripRxZeroNoise(cl.leftBc),
    rightDia: stripRxZeroNoise(cl.rightDia),
    leftDia: stripRxZeroNoise(cl.leftDia),
    rightKrdv: stripRxZeroNoise(cl.rightKrdv),
    leftKrdv: stripRxZeroNoise(cl.leftKrdv),
    rightKrdh: stripRxZeroNoise(cl.rightKrdh),
    leftKrdh: stripRxZeroNoise(cl.leftKrdh),
    clAddTier: cl.addTier || "",
    pd: stripRxZeroNoise(rx.pd),
    notes: rx.notes || "",
    clinicalMeta: rx.clinicalMeta || null,
  };
}

/**
 * Hydrates a MultiModePrescriptionState from an ExamPrescriptionGroup (Spectacles + Contact Lens + Near).
 */
export function examGroupToMultiModeState(
  group: ExamPrescriptionGroup,
  defaultLensType = "Single Vision"
): MultiModePrescriptionState {
  const specsDistance = group.specsDistance
    ? prescriptionRowToClinicalValues(group.specsDistance)
    : emptyClinicalEyeValues();
  const specsNear = group.specsNear
    ? prescriptionRowToClinicalValues(group.specsNear)
    : emptyClinicalEyeValues();
  const contactLens = group.contactLens
    ? prescriptionRowToClinicalValues(group.contactLens)
    : emptyClinicalEyeValues();

  let activeTab: CanonicalRxTypeCode = "SPECTACLES";
  if (hasModeClinicalValues(specsDistance)) {
    activeTab =
      normalizeRxTypeCode(group.specsDistance?.rxCategory, group.specsDistance?.prescriptionType) === "DISTANCE"
        ? "DISTANCE"
        : "SPECTACLES";
  } else if (hasModeClinicalValues(contactLens)) {
    activeTab = "CONTACT_LENS";
  } else if (hasModeClinicalValues(specsNear)) {
    activeTab = "NEAR";
  }

  return {
    activeTab,
    rxNumber: group.rxNumber || "",
    lensType: group.lensType || defaultLensType,
    doctorName: group.doctorName || "",
    prescribedAt: group.prescribedAt || "",
    notes: group.notes || "",
    specsDistance,
    specsNear,
    contactLens,
    nearIsOverridden: Boolean(group.specsNear && hasModeClinicalValues(specsNear)),
    hydratedFromPast: true,
    touchedModes: {},
  };
}

/**
 * Serializes a single UI slice into a server/validator-compatible Rx row (with CL clinicalMeta).
 */
export function clinicalValuesToPayloadRow(v: ClinicalPrescriptionValues) {
  const hasClMeta = Boolean(
    v.rightBc || v.leftBc || v.rightDia || v.leftDia || v.rightKrdv || v.leftKrdv || v.rightKrdh || v.leftKrdh || v.clAddTier
  );
  return {
    rightSphere: v.rightSphere || undefined,
    rightCylinder: v.rightCylinder || undefined,
    rightAxis: v.rightAxis || undefined,
    rightAdd: v.rightAdd || undefined,
    rightNv: v.rightNv || undefined,
    caddRight: v.caddRight || undefined,
    leftSphere: v.leftSphere || undefined,
    leftCylinder: v.leftCylinder || undefined,
    leftAxis: v.leftAxis || undefined,
    leftAdd: v.leftAdd || undefined,
    leftNv: v.leftNv || undefined,
    caddLeft: v.caddLeft || undefined,
    pdRight: v.pdRight || undefined,
    pdLeft: v.pdLeft || undefined,
    pd: v.pd || v.pdRight || undefined,
    ...(hasClMeta
      ? {
          clinicalMeta: {
            cl: {
              rightBc: v.rightBc || null,
              leftBc: v.leftBc || null,
              rightDia: v.rightDia || null,
              leftDia: v.leftDia || null,
              rightKrdv: v.rightKrdv || null,
              leftKrdv: v.leftKrdv || null,
              rightKrdh: v.rightKrdh || null,
              leftKrdh: v.leftKrdh || null,
              addTier: v.clAddTier || null,
            },
          },
        }
      : {}),
  };
}

/**
 * Builds unified multi-mode submission fields (Distance, Near, Contact Lens) from MultiModePrescriptionState.
 */
export function buildMultiModeRxSubmission(state: MultiModePrescriptionState) {
  const hasSpecs = hasModeClinicalValues(state.specsDistance);
  const hasNear = Boolean(state.nearIsOverridden && hasModeClinicalValues(state.specsNear));
  const hasCl = hasModeClinicalValues(state.contactLens);
  const activeTab = normalizeRxTypeCode(state.activeTab);

  let includeSpecs = hasSpecs;
  let includeNear = hasNear;
  let includeCl = hasCl;

  if (state.hydratedFromPast) {
    const touched = state.touchedModes || {};
    const specsTouched = Boolean(touched.SPECTACLES || touched.DISTANCE);
    const nearTouched = Boolean(touched.NEAR);
    const clTouched = Boolean(touched.CONTACT_LENS);
    const anyTouched = specsTouched || nearTouched || clTouched;

    if (anyTouched) {
      includeSpecs = hasSpecs && specsTouched;
      includeNear = hasNear && (nearTouched || (specsTouched && activeTab !== "CONTACT_LENS"));
      includeCl = hasCl && clTouched;
    } else {
      // Unedited preloaded exam: submit strictly what matches the active tab view
      includeSpecs = hasSpecs && (activeTab === "SPECTACLES" || activeTab === "DISTANCE");
      includeNear =
        hasNear &&
        (activeTab === "NEAR" || activeTab === "SPECTACLES" || activeTab === "DISTANCE");
      includeCl = hasCl && activeTab === "CONTACT_LENS";
    }
  }

  const distEnabled = includeSpecs;
  const nearEnabled = includeNear;
  const clEnabled = includeCl;

  let resolvedCategory: CanonicalRxTypeCode = activeTab;
  if (includeSpecs) {
    resolvedCategory = activeTab === "DISTANCE" ? "DISTANCE" : "SPECTACLES";
  } else if (includeCl) {
    resolvedCategory = "CONTACT_LENS";
  } else if (includeNear) {
    resolvedCategory = "NEAR";
  }

  return {
    distanceEnabled: distEnabled,
    nearEnabled,
    contactLensEnabled: clEnabled,
    distancePrescription: includeSpecs
      ? clinicalValuesToPayloadRow(state.specsDistance)
      : undefined,
    nearPrescription: nearEnabled ? clinicalValuesToPayloadRow(state.specsNear) : undefined,
    contactLensPrescription: clEnabled ? clinicalValuesToPayloadRow(state.contactLens) : undefined,
    rxCategory: resolvedCategory,
  };
}

export interface PastRxItem {
  id: string;
  date: string;
  doctor?: string;
  rxNumber?: string;
  lensType?: string;
  label?: string;
  shortLabel?: string;
}

export interface ClinicalPrescriptionCardProps {
  values: ClinicalPrescriptionValues;
  onChange?: (updated: ClinicalPrescriptionValues) => void;
  /** Optional unified multi-mode state empowering independent Specs | CL | Dist | Near tabs */
  modeValues?: MultiModePrescriptionState;
  onModeValuesChange?: (updated: MultiModePrescriptionState) => void;
  doctorSuggestions?: string[];
  readOnly?: boolean;
  className?: string;
  onClear?: () => void;
  hideDoctor?: boolean;
  pastRxList?: PastRxItem[];
  selectedPastRxId?: string;
  onSelectPastRx?: (id: string) => void;
}

// Diopter Auto-formatter (+0.50, -1.25, 0.00; strips placeholders like "-" / "--" / "N/A")
export function formatDiopter(val: string | undefined | null): string {
  const sanitized = sanitizeDecimalInput(val, {
    min: -999.99,
    max: 999.99,
    scale: 2,
    treatPlanoAsZero: true,
    fallback: null,
  });
  if (sanitized === null) return "";
  const num = Number(sanitized);
  return `${num > 0 ? "+" : ""}${sanitized}`;
}

// Pupillary Distance Auto-formatter (e.g. "31.5mm" -> "31.5", "-" -> "")
export function formatPupilDistance(val: string | undefined | null): string {
  const sanitized = sanitizeDecimalInput(val, {
    min: 0,
    max: 999.9,
    scale: 1,
    stripDecimalsIfWhole: true,
    fallback: null,
  });
  return sanitized ?? "";
}

// Axis Auto-formatter (1 to 180)
export function formatAxis(val: string | undefined | null): string {
  if (!val || val.trim() === "") return "";
  const num = parseInt(val.replace(/[^0-9]/g, ""), 10);
  if (isNaN(num)) return "";
  const clamped = Math.max(1, Math.min(180, num));
  return `${clamped}`;
}

export const STANDARD_LENS_TYPES = [
  "Single Vision",
  "Bifocal (Kryptok)",
  "Bifocal (D-Segment)",
  "Progressive (Standard)",
  "Progressive (Digital Freeform)",
  "Blue Cut / Computer Protection",
  "Anti-Reflective (ARC)",
  "Photochromic / Transitions",
  "Polarized",
  "Polycarbonate Impact-Resistant",
  "High Index 1.61 / 1.67",
];

const RX_TABS = [
  { id: "SPECTACLES", label: "Specs", title: "Spectacles Prescription" },
  { id: "CONTACT_LENS", label: "CL", title: "Contact Lens Prescription" },
  { id: "DISTANCE", label: "Dist", title: "Distance Vision Mode" },
  { id: "NEAR", label: "Near", title: "Near Vision Mode" },
] as const;

function sanitizeDecimalKeystroke(e: React.KeyboardEvent<HTMLInputElement>) {
  if (e.ctrlKey || e.metaKey || e.altKey || e.key.length > 1) return;
  if (!/^[0-9+\-.]$/.test(e.key)) {
    e.preventDefault();
  }
}

function sanitizeIntegerKeystroke(e: React.KeyboardEvent<HTMLInputElement>) {
  if (e.ctrlKey || e.metaKey || e.altKey || e.key.length > 1) return;
  if (!/^[0-9]$/.test(e.key)) {
    e.preventDefault();
  }
}

function formatReadOnlyDiopterCell(raw: string | undefined | null, isSphere = false): string {
  if (raw === null || raw === undefined || String(raw).trim() === "") return "-";
  if (!isSphere && isZeroNumericToken(raw)) return "-";
  const num = Number(raw);
  if (!Number.isNaN(num)) {
    if (Math.abs(num) < 0.005) return isSphere ? "0.00" : "-";
    return `${num > 0 ? "+" : ""}${num.toFixed(2)}`;
  }
  return String(raw).trim() || "-";
}

export function ClinicalPrescriptionCard({
  values,
  onChange,
  modeValues,
  onModeValuesChange,
  doctorSuggestions = [],
  readOnly = false,
  className = "",
  onClear,
  hideDoctor = false,
  pastRxList = [],
  selectedPastRxId,
  onSelectPastRx,
}: ClinicalPrescriptionCardProps) {
  const isMultiMode = Boolean(modeValues);
  const activeTab: CanonicalRxTypeCode = isMultiMode
    ? modeValues!.activeTab
    : normalizeRxTypeCode(
        values.rxCategory,
        values.activeMode === "NEAR" ? "NEAR" : values.activeMode === "DISTANCE" ? "DISTANCE" : null
      );

  const derivedNearPreview = isMultiMode ? deriveNearFromDistance(modeValues!.specsDistance) : null;
  const nearIsOverridden = isMultiMode
    ? Boolean(modeValues!.nearIsOverridden || hasModeClinicalValues(modeValues!.specsNear))
    : false;

  // Resolve the active clinical values slice for rendering & editing
  const activeSlice: ClinicalPrescriptionValues = (() => {
    if (!isMultiMode) return values;
    const mv = modeValues!;
    const metaOverlay = {
      rxNumber: mv.rxNumber ?? values.rxNumber,
      lensType: mv.lensType ?? values.lensType,
      doctorName: mv.doctorName ?? values.doctorName,
      prescribedAt: mv.prescribedAt ?? values.prescribedAt,
      notes: mv.notes ?? values.notes,
      rxCategory: activeTab,
      activeMode: activeTab === "NEAR" ? ("NEAR" as const) : activeTab === "DISTANCE" ? ("DISTANCE" as const) : ("ALL" as const),
    };
    if (activeTab === "CONTACT_LENS") {
      return { ...mv.contactLens, ...metaOverlay };
    }
    if (activeTab === "NEAR") {
      if (nearIsOverridden) {
        return { ...mv.specsNear, ...metaOverlay };
      }
      if (derivedNearPreview?.isDerived) {
        return {
          ...mv.specsNear,
          ...derivedNearPreview,
          ...metaOverlay,
        };
      }
      return { ...mv.specsNear, ...metaOverlay };
    }
    return { ...mv.specsDistance, ...metaOverlay };
  })();

  const activeTypeMeta = getRxTypeBadgeMeta(
    activeTab,
    activeTab === "NEAR" ? "NEAR" : "DISTANCE"
  );

  const selectRxTab = (tab: CanonicalRxTypeCode) => {
    if (isMultiMode && onModeValuesChange && modeValues) {
      onModeValuesChange({
        ...modeValues,
        activeTab: tab,
      });
      return;
    }
    if (!onChange) return;
    const activeMode: ClinicalPrescriptionValues["activeMode"] =
      tab === "NEAR" ? "NEAR" : tab === "DISTANCE" ? "DISTANCE" : "ALL";
    onChange({
      ...values,
      rxCategory: tab,
      activeMode,
    });
  };

  const updateField = (field: keyof ClinicalPrescriptionValues, val: string) => {
    if (isMultiMode && onModeValuesChange && modeValues) {
      const mv = modeValues;
      if (field === "rxNumber" || field === "lensType" || field === "doctorName" || field === "prescribedAt" || field === "notes") {
        onModeValuesChange({
          ...mv,
          [field]: val,
        });
        return;
      }

      const targetKey: "specsDistance" | "specsNear" | "contactLens" =
        activeTab === "CONTACT_LENS" ? "contactLens" : activeTab === "NEAR" ? "specsNear" : "specsDistance";

      const baseSlice =
        targetKey === "specsNear" && !mv.nearIsOverridden && !hasModeClinicalValues(mv.specsNear) && derivedNearPreview?.isDerived
          ? { ...mv.specsNear, ...derivedNearPreview }
          : { ...mv[targetKey] };

      const updatedSlice: ClinicalPrescriptionValues = { ...baseSlice, [field]: val };

      if (field === "rightAdd" && (!baseSlice.leftAdd || baseSlice.leftAdd === baseSlice.rightAdd)) {
        updatedSlice.leftAdd = val;
      }
      if (field === "pdRight" && (!baseSlice.pdLeft || baseSlice.pdLeft === baseSlice.pdRight)) {
        updatedSlice.pdLeft = val;
      }
      if (field === "rightBc" && (!baseSlice.leftBc || baseSlice.leftBc === baseSlice.rightBc)) {
        updatedSlice.leftBc = val;
      }
      if (field === "rightDia" && (!baseSlice.leftDia || baseSlice.leftDia === baseSlice.rightDia)) {
        updatedSlice.leftDia = val;
      }

      const touchedKey: CanonicalRxTypeCode =
        targetKey === "contactLens"
          ? "CONTACT_LENS"
          : targetKey === "specsNear"
          ? "NEAR"
          : activeTab === "DISTANCE"
          ? "DISTANCE"
          : "SPECTACLES";

      onModeValuesChange({
        ...mv,
        [targetKey]: updatedSlice,
        ...(targetKey === "specsNear" ? { nearIsOverridden: true } : {}),
        touchedModes: {
          ...(mv.touchedModes || {}),
          [touchedKey]: true,
        },
      });
      return;
    }

    if (!onChange) return;
    const updated = { ...values, [field]: val };

    // Smart Optometry Bilateral Logic
    if (field === "rightAdd" && (!values.leftAdd || values.leftAdd === values.rightAdd)) {
      updated.leftAdd = val;
    }
    if (field === "pdRight" && (!values.pdLeft || values.pdLeft === values.pdRight)) {
      updated.pdLeft = val;
    }
    if (field === "rightBc" && (!values.leftBc || values.leftBc === values.rightBc)) {
      updated.leftBc = val;
    }
    if (field === "rightDia" && (!values.leftDia || values.leftDia === values.rightDia)) {
      updated.leftDia = val;
    }

    onChange(updated);
  };

  const handleBlurDiopter = (field: keyof ClinicalPrescriptionValues, val: string) => {
    const formatted = formatDiopter(val);
    if (formatted !== val) {
      updateField(field, formatted);
    }
  };

  const handleBlurAxis = (field: keyof ClinicalPrescriptionValues, val: string) => {
    const formatted = formatAxis(val);
    if (formatted !== val) {
      updateField(field, formatted);
    }
  };

  const handleBlurPD = (field: "pdRight" | "pdLeft", val: string) => {
    const formatted = formatPupilDistance(val);
    if (formatted !== val) {
      updateField(field, formatted);
    }
  };

  const handleBlurClParam = (
    field: "rightBc" | "leftBc" | "rightDia" | "leftDia" | "rightKrdv" | "leftKrdv" | "rightKrdh" | "leftKrdh",
    val: string,
    min: number,
    max: number
  ) => {
    const formatted = sanitizeDecimalInput(val, { min, max, scale: 2, fallback: null }) ?? "";
    if (formatted !== val) {
      updateField(field, formatted);
    }
  };

  const handleClear = () => {
    if (onClear) {
      onClear();
    } else if (isMultiMode && onModeValuesChange && modeValues) {
      const targetKey: "specsDistance" | "specsNear" | "contactLens" =
        activeTab === "CONTACT_LENS" ? "contactLens" : activeTab === "NEAR" ? "specsNear" : "specsDistance";
      const clearedTouched = { ...(modeValues.touchedModes || {}) };
      if (targetKey === "contactLens") {
        delete clearedTouched.CONTACT_LENS;
      } else if (targetKey === "specsNear") {
        delete clearedTouched.NEAR;
      } else {
        delete clearedTouched.SPECTACLES;
        delete clearedTouched.DISTANCE;
      }
      const nextState: MultiModePrescriptionState = {
        ...modeValues,
        [targetKey]: emptyClinicalEyeValues(),
        ...(targetKey === "specsNear" ? { nearIsOverridden: false } : {}),
        touchedModes: clearedTouched,
      };
      if (
        !hasModeClinicalValues(nextState.specsDistance) &&
        !hasModeClinicalValues(nextState.specsNear) &&
        !hasModeClinicalValues(nextState.contactLens)
      ) {
        nextState.hydratedFromPast = false;
      }
      onModeValuesChange(nextState);
    } else if (onChange) {
      onChange({
        ...values,
        ...emptyClinicalEyeValues(),
        rxNumber: values.rxNumber,
        rxCategory: values.rxCategory,
        activeMode: values.activeMode,
        lensType: values.lensType,
        doctorName: values.doctorName,
        prescribedAt: values.prescribedAt,
      });
    }
  };

  const rxDisplayNum = activeSlice.rxNumber || "PR-8821";
  const clMeta = (activeSlice.clinicalMeta?.cl || {}) as NonNullable<PrescriptionClinicalMeta["cl"]>;
  const resolvedCl = {
    rightBc: activeSlice.rightBc ?? clMeta.rightBc ?? "",
    leftBc: activeSlice.leftBc ?? clMeta.leftBc ?? "",
    rightDia: activeSlice.rightDia ?? clMeta.rightDia ?? "",
    leftDia: activeSlice.leftDia ?? clMeta.leftDia ?? "",
    rightKrdv: activeSlice.rightKrdv ?? clMeta.rightKrdv ?? "",
    leftKrdv: activeSlice.leftKrdv ?? clMeta.leftKrdv ?? "",
    rightKrdh: activeSlice.rightKrdh ?? clMeta.rightKrdh ?? "",
    leftKrdh: activeSlice.leftKrdh ?? clMeta.leftKrdh ?? "",
  };
  const hasClFittingData = Object.values(resolvedCl).some((val) => Boolean(stripRxZeroNoise(val)));
  const showClParameters = activeTab === "CONTACT_LENS" && (!readOnly || hasClFittingData);

  const eyeRows: Array<{
    key: "RE" | "LE";
    short: string;
    anat: string;
    pillClass: string;
    dotClass: string;
    textClass: string;
    sphereKey: "rightSphere" | "leftSphere";
    cylKey: "rightCylinder" | "leftCylinder";
    axisKey: "rightAxis" | "leftAxis";
    addKey: "rightAdd" | "leftAdd";
    nvKey: "rightNv" | "leftNv";
    pdKey: "pdRight" | "pdLeft";
    caddKey: "caddRight" | "caddLeft";
  }> = [
    {
      key: "RE",
      short: "RE",
      anat: "(OD)",
      pillClass: "bg-blue-50/70 border-blue-200/80",
      dotClass: "bg-[#2563eb]",
      textClass: "text-[#2563eb]",
      sphereKey: "rightSphere",
      cylKey: "rightCylinder",
      axisKey: "rightAxis",
      addKey: "rightAdd",
      nvKey: "rightNv",
      pdKey: "pdRight",
      caddKey: "caddRight",
    },
    {
      key: "LE",
      short: "LE",
      anat: "(OS)",
      pillClass: "bg-emerald-50/70 border-emerald-200/80",
      dotClass: "bg-emerald-600",
      textClass: "text-emerald-700",
      sphereKey: "leftSphere",
      cylKey: "leftCylinder",
      axisKey: "leftAxis",
      addKey: "leftAdd",
      nvKey: "leftNv",
      pdKey: "pdLeft",
      caddKey: "caddLeft",
    },
  ];

  return (
    <div
      className={`bg-white border border-slate-300 rounded-lg shadow-2xs overflow-hidden transition-all duration-200 ${className}`}
    >
      {/* 1. COMPACT CLINICAL HEADER */}
      <div className="py-1.5 px-3 bg-slate-50 border-b border-slate-300 rounded-t-lg flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-1 h-4 rounded-full bg-[#2563eb] shrink-0" />
          <div className="w-5 h-5 rounded bg-blue-50 border border-blue-200 flex items-center justify-center text-[#2563eb]">
            <Eye className="w-3.5 h-3.5" />
          </div>
          <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-800">
            SPECT(S) RX / CLINICAL PRESCRIPTION
          </h3>
          <span className="bg-blue-50 text-[#2563eb] border border-blue-300 px-1.5 py-0.2 rounded text-[10px] font-bold tracking-tight shadow-2xs">
            Rx #{rxDisplayNum}
          </span>
        </div>

        {/* Right Side: Historical Prescription Selector OR Doctor */}
        {pastRxList && pastRxList.length > 0 ? (
          <div className="flex items-center gap-1.5 ml-auto">
            <span className="text-[10px] font-extrabold uppercase text-slate-400 flex items-center gap-1">
              <RotateCcw className="w-3 h-3 text-[#2563eb]" />
              <span className="hidden sm:inline">Past Rx:</span>
            </span>
            <div className="relative">
              <select
                value={selectedPastRxId || ""}
                onChange={(e) => onSelectPastRx && onSelectPastRx(e.target.value)}
                className="h-6.5 pl-2 pr-6 rounded border border-slate-300 bg-white text-[11px] font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#2563eb] appearance-none cursor-pointer transition-all shadow-2xs max-w-[200px] truncate hover:border-slate-400"
                title="Select historical prescription"
              >
                {pastRxList.map((g, idx) => (
                  <option key={g.id} value={g.id}>
                    {idx === 0 ? "★ " : `#${idx + 1} `}{g.shortLabel || g.date || g.label}
                  </option>
                ))}
                <option value="NEW_BLANK">+ Blank / Fresh Exam</option>
              </select>
              <ChevronDown className="absolute right-1.5 top-2 h-3 w-3 text-slate-400 pointer-events-none" />
            </div>
            <span
              className="text-[9.5px] font-extrabold px-1.5 py-0.5 rounded-full bg-blue-100 text-[#0a52c3] border border-blue-200"
              title={`${pastRxList.length} past prescriptions recorded`}
            >
              {pastRxList.length}
            </span>
          </div>
        ) : !hideDoctor ? (
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-extrabold uppercase text-slate-400">Dr:</span>
            {readOnly ? (
              <span className="text-xs font-bold text-slate-800">{activeSlice.doctorName || "N/A"}</span>
            ) : (
              <div className="relative">
                <input
                  type="text"
                  list="clinical-doctors-list"
                  value={activeSlice.doctorName || ""}
                  onChange={(e) => updateField("doctorName", e.target.value)}
                  placeholder="Doctor name"
                  className="h-6.5 pl-6 pr-2 rounded border border-slate-300 bg-white text-[11px] font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#2563eb] transition-all hover:border-slate-400"
                />
                <Stethoscope className="absolute left-1.5 top-1.5 h-3 w-3 text-slate-400 pointer-events-none" />
              </div>
            )}
          </div>
        ) : null}
      </div>

      {/* SUBHEADER: TABS ON LEFT | LENS TYPE, DATE, SAVE RX SHIFTED TO RIGHT */}
      <div className="py-1 px-2 bg-slate-50/70 border-b border-slate-300 flex items-center justify-between gap-1 min-w-0 overflow-hidden">
        {!readOnly ? (
          <div className="flex items-center gap-1 shrink-0">
            <div className="flex items-center bg-slate-100 p-0.5 rounded border border-slate-300 text-[10px] font-bold">
              {RX_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => selectRxTab(tab.id)}
                  title={tab.title}
                  className={`px-1.5 py-0.5 rounded transition-all cursor-pointer ${
                    activeTab === tab.id
                      ? "bg-[#2563eb] text-white shadow-2xs font-extrabold"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-bold text-[#2563eb] bg-white border border-blue-300 rounded hover:bg-blue-50 transition-colors shadow-2xs cursor-pointer"
              title="Clear / New Prescription Blank"
            >
              <Plus className="w-3 h-3" />
              <span>New Rx</span>
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-extrabold uppercase text-slate-400">Clinical Refraction</span>
            <span className={`px-1.5 py-0.5 rounded text-[9.5px] font-extrabold uppercase border ${activeTypeMeta.badgeClassName}`}>
              {activeTypeMeta.label}
            </span>
          </div>
        )}

        {/* Right: Lens Type + Prescription Date + Save Rx */}
        <div className="flex items-center gap-1 shrink-0 ml-auto">
          <div className="flex items-center gap-1">
            <span className="text-[9.5px] font-extrabold uppercase text-slate-400 hidden sm:inline">Lens:</span>
            {readOnly ? (
              <span className="text-xs font-bold text-slate-800">{activeSlice.lensType || "Single Vision"}</span>
            ) : (
              <div className="relative">
                <select
                  value={activeSlice.lensType || "Single Vision"}
                  onChange={(e) => updateField("lensType", e.target.value)}
                  className="h-6 pl-1 pr-3.5 rounded border border-slate-300 bg-white text-[10px] font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#2563eb] focus:border-[#2563eb] appearance-none cursor-pointer transition-all shadow-2xs hover:border-slate-400 max-w-[95px] truncate"
                >
                  {STANDARD_LENS_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                  {activeSlice.lensType && !STANDARD_LENS_TYPES.includes(activeSlice.lensType) && (
                    <option value={activeSlice.lensType}>{activeSlice.lensType}</option>
                  )}
                </select>
                <ChevronDown className="absolute right-0.5 top-2 h-2.5 w-2.5 text-slate-400 pointer-events-none" />
              </div>
            )}
          </div>

          <div className="flex items-center gap-1">
            {readOnly ? (
              <div className="text-xs font-bold text-slate-800 flex items-center gap-1">
                <Calendar className="w-3 h-3 text-slate-400" />
                <span>{activeSlice.prescribedAt || "Today"}</span>
              </div>
            ) : (
              <div className="relative">
                <input
                  type="date"
                  value={activeSlice.prescribedAt || new Date().toISOString().split("T")[0]}
                  max={new Date().toISOString().split("T")[0]}
                  onChange={(e) => updateField("prescribedAt", e.target.value)}
                  className="h-6 pl-4 pr-1 rounded border border-slate-300 bg-white text-[10px] font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#2563eb] focus:border-[#2563eb] transition-all shadow-2xs hover:border-slate-400 max-w-[90px]"
                />
                <Calendar className="absolute left-1 top-1.5 h-3 w-3 text-slate-400 pointer-events-none" />
              </div>
            )}
          </div>

          {!readOnly && (
            <button
              type="button"
              onClick={() => toast.success("Prescription values ready.")}
              className="h-6 px-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-[10px] font-bold text-slate-700 shadow-2xs flex items-center gap-1 transition-colors cursor-pointer hover:border-slate-400"
              title="Save Rx"
            >
              <Download className="h-3 w-3 text-slate-500" />
              <span className="hidden sm:inline">Save</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. HIGH-DENSITY INDUSTRIAL RX TABLE (NO HORIZONTAL SCROLL) */}
      <div className="px-2 pb-2 pt-1.5 overflow-hidden min-w-0">
        <table className="w-full text-center border-collapse table-fixed border border-slate-200 rounded min-w-0">
          <colgroup>
            <col style={{ width: "12%" }} />
            <col style={{ width: "13%" }} />
            <col style={{ width: "12.5%" }} />
            <col style={{ width: "12.5%" }} />
            <col style={{ width: "13%" }} />
            <col style={{ width: "12.5%" }} />
            <col style={{ width: "12.5%" }} />
            <col style={{ width: "12%" }} />
          </colgroup>
          <thead>
            <tr className="border-b border-slate-300 text-[10px] font-extrabold uppercase text-slate-500 tracking-wider bg-slate-100">
              <th className="py-1 px-0.5 text-center min-w-0">EYE</th>
              <th className="py-1 px-0.5 min-w-0" title="Sphere (Diopter)">SPH</th>
              <th className="py-1 px-0.5 min-w-0" title="Cylinder (Diopter)">CYL</th>
              <th className="py-1 px-0.5 min-w-0" title="Axis (0°-180°)">AXIS</th>
              <th className="py-1 px-0.5 min-w-0 text-[#2563eb]" title="Addition (Diopter)">ADD</th>
              <th className="py-1 px-0.5 min-w-0" title="Visual Acuity / Near Vision (V/N)">V/N</th>
              <th className="py-1 px-0.5 min-w-0" title="Pupillary Distance (PD mm)">P.D.</th>
              <th className="py-1 px-0.5 min-w-0" title="Intermediate Addition / Base (CADD)">CADD</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 text-xs font-bold">
            {eyeRows.map((eye) => {
              const hasAnyRowPower = Boolean(
                activeSlice[eye.sphereKey] ||
                  !isZeroNumericToken(activeSlice[eye.cylKey]) ||
                  !isZeroNumericToken(activeSlice[eye.addKey])
              );
              const sphStr = formatReadOnlyDiopterCell(activeSlice[eye.sphereKey], hasAnyRowPower);
              const cylStr = formatReadOnlyDiopterCell(activeSlice[eye.cylKey], false);
              const axisClean = stripRxZeroNoise(activeSlice[eye.axisKey]);
              const addStr = formatReadOnlyDiopterCell(activeSlice[eye.addKey], false);
              const nvClean = stripRxZeroNoise(activeSlice[eye.nvKey]);
              const pdClean = stripRxZeroNoise(activeSlice[eye.pdKey]);
              const caddClean = stripRxZeroNoise(activeSlice[eye.caddKey]);

              return (
                <tr key={eye.key} className="hover:bg-slate-50/50 transition-colors">
                  <td className="py-0.5 px-0.5 text-center">
                    <div className={`flex items-center justify-center gap-1 border rounded h-6.5 px-1 ${eye.pillClass}`}>
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${eye.dotClass}`} />
                      <span className={`font-black text-xs ${eye.textClass}`}>{eye.short}</span>
                      <span className="text-[9px] text-slate-400 font-bold hidden sm:inline">{eye.anat}</span>
                    </div>
                  </td>
                  {/* SPH */}
                  <td className="py-0.5 px-0.5 min-w-0">
                    {readOnly ? (
                      <span className="font-bold text-slate-800">{sphStr}</span>
                    ) : (
                      <input
                        type="text"
                        inputMode="decimal"
                        list="clinical-sph-options"
                        value={activeSlice[eye.sphereKey] || ""}
                        onKeyDown={sanitizeDecimalKeystroke}
                        onChange={(e) => updateField(eye.sphereKey, e.target.value)}
                        onBlur={(e) => handleBlurDiopter(eye.sphereKey, e.target.value)}
                        placeholder="0.00"
                        className="w-full min-w-0 px-0.5 h-6.5 text-center font-bold text-xs text-slate-800 bg-white border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-[#2563eb] focus:border-[#2563eb] transition-all shadow-2xs placeholder:text-slate-300"
                      />
                    )}
                  </td>
                  {/* CYL */}
                  <td className="py-0.5 px-0.5 min-w-0">
                    {readOnly ? (
                      <span className="font-bold text-slate-800">{cylStr}</span>
                    ) : (
                      <input
                        type="text"
                        inputMode="decimal"
                        list="clinical-cyl-options"
                        value={activeSlice[eye.cylKey] || ""}
                        onKeyDown={sanitizeDecimalKeystroke}
                        onChange={(e) => updateField(eye.cylKey, e.target.value)}
                        onBlur={(e) => handleBlurDiopter(eye.cylKey, e.target.value)}
                        placeholder="0.00"
                        className="w-full min-w-0 px-0.5 h-6.5 text-center font-bold text-xs text-slate-800 bg-white border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-[#2563eb] focus:border-[#2563eb] transition-all shadow-2xs placeholder:text-slate-300"
                      />
                    )}
                  </td>
                  {/* AXIS */}
                  <td className="py-0.5 px-0.5 min-w-0">
                    {readOnly ? (
                      <span className="font-bold text-slate-800">{axisClean ? `${axisClean}°` : "-"}</span>
                    ) : (
                      <input
                        type="text"
                        inputMode="numeric"
                        list="clinical-axis-options"
                        value={activeSlice[eye.axisKey] || ""}
                        onKeyDown={sanitizeIntegerKeystroke}
                        onChange={(e) => updateField(eye.axisKey, e.target.value)}
                        onBlur={(e) => handleBlurAxis(eye.axisKey, e.target.value)}
                        placeholder="180"
                        className="w-full min-w-0 px-0.5 h-6.5 text-center font-bold text-xs text-slate-800 bg-white border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-[#2563eb] focus:border-[#2563eb] transition-all shadow-2xs placeholder:text-slate-300"
                      />
                    )}
                  </td>
                  {/* ADDN (ADD) */}
                  <td className="py-0.5 px-0.5 min-w-0">
                    {readOnly ? (
                      addStr !== "-" ? (
                        <span className="inline-block px-1.5 py-0.5 bg-blue-50/80 text-[#2563eb] font-extrabold rounded border border-blue-200/60">
                          {addStr}
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )
                    ) : (
                      <input
                        type="text"
                        inputMode="decimal"
                        list="clinical-add-options"
                        value={activeSlice[eye.addKey] || ""}
                        onKeyDown={sanitizeDecimalKeystroke}
                        onChange={(e) => updateField(eye.addKey, e.target.value)}
                        onBlur={(e) => handleBlurDiopter(eye.addKey, e.target.value)}
                        placeholder="+2.00"
                        className="w-full min-w-0 px-0.5 h-6.5 text-center font-extrabold text-xs text-[#2563eb] bg-blue-50/60 border border-blue-300 rounded focus:outline-none focus:ring-1 focus:ring-[#2563eb] focus:border-[#2563eb] transition-all shadow-2xs placeholder:text-blue-300"
                      />
                    )}
                  </td>
                  {/* VISION (V/N) */}
                  <td className="py-0.5 px-0.5 min-w-0">
                    {readOnly ? (
                      <span className="font-semibold text-slate-700">{nvClean || "-"}</span>
                    ) : (
                      <input
                        type="text"
                        list="clinical-vn-options"
                        value={activeSlice[eye.nvKey] || ""}
                        onChange={(e) => updateField(eye.nvKey, e.target.value)}
                        placeholder="6/6"
                        className="w-full min-w-0 px-0.5 h-6.5 text-center font-semibold text-xs text-slate-700 bg-white border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-[#2563eb] focus:border-[#2563eb] transition-all shadow-2xs placeholder:text-slate-300"
                      />
                    )}
                  </td>
                  {/* P.D. (MM) */}
                  <td className="py-0.5 px-0.5 min-w-0">
                    {readOnly ? (
                      <span className="font-semibold text-slate-700">{pdClean || "-"}</span>
                    ) : (
                      <input
                        type="text"
                        inputMode="decimal"
                        list="clinical-pd-options"
                        value={activeSlice[eye.pdKey] || ""}
                        onKeyDown={sanitizeDecimalKeystroke}
                        onChange={(e) => updateField(eye.pdKey, e.target.value)}
                        onBlur={(e) => handleBlurPD(eye.pdKey, e.target.value)}
                        placeholder="31.5"
                        className="w-full min-w-0 px-0.5 h-6.5 text-center font-semibold text-xs text-slate-700 bg-white border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-[#2563eb] focus:border-[#2563eb] transition-all shadow-2xs placeholder:text-slate-300"
                      />
                    )}
                  </td>
                  {/* CADD */}
                  <td className="py-0.5 px-0.5 min-w-0">
                    {readOnly ? (
                      <span className="text-slate-500 font-medium">{caddClean || "-"}</span>
                    ) : (
                      <input
                        type="text"
                        list="clinical-cadd-options"
                        value={activeSlice[eye.caddKey] || ""}
                        onChange={(e) => updateField(eye.caddKey, e.target.value)}
                        placeholder="-"
                        className="w-full min-w-0 px-0.5 h-6.5 text-center text-xs text-slate-600 bg-white border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-[#2563eb] focus:border-[#2563eb] transition-all shadow-2xs placeholder:text-slate-300"
                      />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {/* CONTACT LENS FITTING STRIP (Only rendered in CL mode / populated CL records) */}
        {showClParameters && (
          <table className="mt-1.5 w-full text-center border-collapse table-fixed border border-slate-200 rounded min-w-0">
            <colgroup>
              <col style={{ width: "16%" }} />
              <col style={{ width: "21%" }} />
              <col style={{ width: "21%" }} />
              <col style={{ width: "21%" }} />
              <col style={{ width: "21%" }} />
            </colgroup>
            <thead>
              <tr className="border-b border-slate-300 text-[10px] font-extrabold uppercase text-slate-500 tracking-wider bg-slate-100">
                <th className="py-1 px-0.5 text-center">CL FIT</th>
                <th className="py-1 px-0.5" title="Base Curve (mm)">BC (mm)</th>
                <th className="py-1 px-0.5" title="Diameter (mm)">DIA (mm)</th>
                <th className="py-1 px-0.5" title="Vertical Keratometry">KRDV</th>
                <th className="py-1 px-0.5" title="Horizontal Keratometry">KRDH</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs font-bold">
              {(["RE", "LE"] as const).map((side) => {
                const isRight = side === "RE";
                const cols = [
                  {
                    field: (isRight ? "rightBc" : "leftBc") as "rightBc" | "leftBc",
                    val: isRight ? resolvedCl.rightBc : resolvedCl.leftBc,
                    min: 4,
                    max: 20,
                    placeholder: "8.6",
                  },
                  {
                    field: (isRight ? "rightDia" : "leftDia") as "rightDia" | "leftDia",
                    val: isRight ? resolvedCl.rightDia : resolvedCl.leftDia,
                    min: 6,
                    max: 25,
                    placeholder: "14.2",
                  },
                  {
                    field: (isRight ? "rightKrdv" : "leftKrdv") as "rightKrdv" | "leftKrdv",
                    val: isRight ? resolvedCl.rightKrdv : resolvedCl.leftKrdv,
                    min: 1,
                    max: 360,
                    placeholder: "-",
                  },
                  {
                    field: (isRight ? "rightKrdh" : "leftKrdh") as "rightKrdh" | "leftKrdh",
                    val: isRight ? resolvedCl.rightKrdh : resolvedCl.leftKrdh,
                    min: 1,
                    max: 360,
                    placeholder: "-",
                  },
                ];
                return (
                  <tr key={`cl-fit-${side}`} className="hover:bg-slate-50/50 transition-colors">
                    <td className="py-0.5 px-0.5 text-center">
                      <div
                        className={`flex items-center justify-center gap-1 border rounded h-6.5 px-1 ${
                          isRight ? "bg-blue-50/70 border-blue-200/80" : "bg-emerald-50/70 border-emerald-200/80"
                        }`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isRight ? "bg-[#2563eb]" : "bg-emerald-600"}`} />
                        <span className={`font-black text-xs ${isRight ? "text-[#2563eb]" : "text-emerald-700"}`}>
                          {side}
                        </span>
                      </div>
                    </td>
                    {cols.map((col) => (
                      <td key={col.field} className="py-0.5 px-0.5 min-w-0">
                        {readOnly ? (
                          <span className="font-bold text-slate-800">{stripRxZeroNoise(col.val) || "-"}</span>
                        ) : (
                          <input
                            type="text"
                            inputMode="decimal"
                            value={col.val || ""}
                            onKeyDown={sanitizeDecimalKeystroke}
                            onChange={(e) => updateField(col.field, e.target.value)}
                            onBlur={(e) => handleBlurClParam(col.field, e.target.value, col.min, col.max)}
                            placeholder={col.placeholder}
                            className="w-full min-w-0 px-0.5 h-6.5 text-center font-bold text-xs text-slate-800 bg-white border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-[#2563eb] focus:border-[#2563eb] transition-all shadow-2xs placeholder:text-slate-300"
                          />
                        )}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* 4. OPTOMETRY INDUSTRY SMART RECOMMENDATION DATALISTS */}
      {!readOnly && (
        <>
          {/* SPH Datalist: standard diopters from -10.00 to +10.00 */}
          <datalist id="clinical-sph-options">
            <option value="0.00">Plano (0.00)</option>
            <option value="+0.25" />
            <option value="+0.50" />
            <option value="+0.75" />
            <option value="+1.00" />
            <option value="+1.25" />
            <option value="+1.50" />
            <option value="+1.75" />
            <option value="+2.00" />
            <option value="+2.25" />
            <option value="+2.50" />
            <option value="+2.75" />
            <option value="+3.00" />
            <option value="+3.25" />
            <option value="+3.50" />
            <option value="+3.75" />
            <option value="+4.00" />
            <option value="+4.50" />
            <option value="+5.00" />
            <option value="+6.00" />
            <option value="-0.25" />
            <option value="-0.50" />
            <option value="-0.75" />
            <option value="-1.00" />
            <option value="-1.25" />
            <option value="-1.50" />
            <option value="-1.75" />
            <option value="-2.00" />
            <option value="-2.25" />
            <option value="-2.50" />
            <option value="-2.75" />
            <option value="-3.00" />
            <option value="-3.25" />
            <option value="-3.50" />
            <option value="-3.75" />
            <option value="-4.00" />
            <option value="-4.50" />
            <option value="-5.00" />
            <option value="-6.00" />
          </datalist>

          {/* CYL Datalist */}
          <datalist id="clinical-cyl-options">
            <option value="0.00">0.00 (DS)</option>
            <option value="-0.25" />
            <option value="-0.50" />
            <option value="-0.75" />
            <option value="-1.00" />
            <option value="-1.25" />
            <option value="-1.50" />
            <option value="-1.75" />
            <option value="-2.00" />
            <option value="-2.25" />
            <option value="-2.50" />
            <option value="-2.75" />
            <option value="-3.00" />
            <option value="-3.50" />
            <option value="-4.00" />
            <option value="+0.25" />
            <option value="+0.50" />
            <option value="+0.75" />
            <option value="+1.00" />
          </datalist>

          {/* AXIS Datalist */}
          <datalist id="clinical-axis-options">
            <option value="180">180° (Horizontal)</option>
            <option value="90">90° (Vertical)</option>
            <option value="45">45° (Oblique)</option>
            <option value="135">135° (Oblique)</option>
            <option value="175">175°</option>
            <option value="170">170°</option>
            <option value="165">165°</option>
            <option value="160">160°</option>
            <option value="15">15°</option>
            <option value="10">10°</option>
            <option value="5">5°</option>
            <option value="85">85°</option>
            <option value="95">95°</option>
          </datalist>

          {/* ADD Datalist */}
          <datalist id="clinical-add-options">
            <option value="+0.75" />
            <option value="+1.00" />
            <option value="+1.25" />
            <option value="+1.50" />
            <option value="+1.75" />
            <option value="+2.00" />
            <option value="+2.25" />
            <option value="+2.50" />
            <option value="+2.75" />
            <option value="+3.00" />
            <option value="+3.25" />
            <option value="+3.50" />
          </datalist>

          {/* VISION (V/N) Datalist */}
          <datalist id="clinical-vn-options">
            <option value="6/6">6/6 (Standard Perfect)</option>
            <option value="6/6p">6/6p (Partial)</option>
            <option value="6/9">6/9</option>
            <option value="6/9p">6/9p</option>
            <option value="6/12">6/12</option>
            <option value="6/18">6/18</option>
            <option value="6/24">6/24</option>
            <option value="6/36">6/36</option>
            <option value="6/60">6/60</option>
            <option value="N6">N6 (Near Standard)</option>
            <option value="N8">N8</option>
            <option value="N10">N10</option>
            <option value="N12">N12</option>
          </datalist>

          {/* PD Datalist */}
          <datalist id="clinical-pd-options">
            <option value="30.0">30.0 mm</option>
            <option value="30.5">30.5 mm</option>
            <option value="31.0">31.0 mm</option>
            <option value="31.5">31.5 mm (Standard Monocular)</option>
            <option value="32.0">32.0 mm</option>
            <option value="32.5">32.5 mm</option>
            <option value="33.0">33.0 mm</option>
            <option value="33.5">33.5 mm</option>
            <option value="62.0">62.0 mm (Combined Binocular)</option>
            <option value="63.0">63.0 mm</option>
            <option value="64.0">64.0 mm</option>
          </datalist>

          {/* CADD Datalist */}
          <datalist id="clinical-cadd-options">
            <option value="-">- (None)</option>
            <option value="+0.50">+0.50 (Intermediate)</option>
            <option value="+0.75">+0.75</option>
            <option value="+1.00">+1.00</option>
            <option value="+1.25">+1.25</option>
            <option value="+1.50">+1.50</option>
          </datalist>
        </>
      )}
    </div>
  );
}
