"use client";

import React, { useState, useEffect } from "react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { savePatientPrescriptionAction, getClinicalSuggestionsAction } from "@/actions/patient.actions";
import {
  ClinicalPrescriptionCard,
  emptyClinicalEyeValues,
  buildMultiModeRxSubmission,
  hasModeClinicalValues,
  type MultiModePrescriptionState,
} from "./ClinicalPrescriptionCard";
import { X, Eye, Loader2, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { offlineDB } from "@/lib/offline/db";
import { enqueueOfflineMutation } from "@/lib/offline/mutation-queue";
import { handleEnterKeyNavigation } from "@/utils/form-navigation";

interface AddPrescriptionModalProps {
  isOpen: boolean;
  onClose: () => void;
  customerId: string;
  customerName: string;
  onPrescriptionAdded?: (newRx: any) => void;
}

export function AddPrescriptionModal({
  isOpen,
  onClose,
  customerId,
  customerName,
  onPrescriptionAdded,
}: AddPrescriptionModalProps) {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [doctorSuggestions, setDoctorSuggestions] = useState<string[]>([]);

  const [rxModeState, setRxModeState] = useState<MultiModePrescriptionState>(() => ({
    activeTab: "SPECTACLES",
    rxNumber: "PR-" + Math.floor(1000 + Math.random() * 9000),
    lensType: "Single Vision",
    doctorName: "",
    prescribedAt: new Date().toISOString().split("T")[0],
    notes: "",
    specsDistance: { ...emptyClinicalEyeValues("31.5"), rightNv: "6/6", leftNv: "6/6" },
    specsNear: emptyClinicalEyeValues("31.5"),
    contactLens: emptyClinicalEyeValues(),
    nearIsOverridden: false,
  }));

  useEffect(() => {
    if (isOpen) {
      getClinicalSuggestionsAction().then((res) => {
        if (res.success) {
          setDoctorSuggestions(res.doctorNameList || []);
        }
      });
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    setIsSubmitting(true);
    const loadingToast = toast.loading("Saving new clinical prescription...");

    const sub = buildMultiModeRxSubmission(rxModeState);
    const anyEntered =
      hasModeClinicalValues(rxModeState.specsDistance) ||
      hasModeClinicalValues(rxModeState.contactLens) ||
      hasModeClinicalValues(rxModeState.specsNear);
    if (!anyEntered) {
      setIsSubmitting(false);
      toast.error("Please enter at least one Sphere, Cylinder, ADD, Vision, or CL value.", { id: loadingToast });
      return;
    }

    const rxPayload = {
      customerId,
      doctorName: rxModeState.doctorName?.trim() || undefined,
      prescribedAt: rxModeState.prescribedAt || undefined,
      prescriptionNotes: rxModeState.lensType?.trim() || undefined,
      lensType: rxModeState.lensType?.trim() || undefined,
      rxNumber: rxModeState.rxNumber?.trim() || undefined,
      ...sub,
    };

    const saveOfflinePrescription = async () => {
      try {
        const shopId = (await offlineDB.getCurrentShopId()) || "";
        await enqueueOfflineMutation(shopId, "PRESCRIPTION_CREATE", rxPayload);

        const primaryRow = sub.distancePrescription || sub.contactLensPrescription || sub.nearPrescription;
        const isNearOnly = !sub.distanceEnabled && sub.nearEnabled;
        const localRx = {
          id: "rx-offline-" + Date.now(),
          prescriptionType: (isNearOnly ? "NEAR" : "DISTANCE") as "DISTANCE" | "NEAR",
          rightSphere: primaryRow?.rightSphere || null,
          rightCylinder: primaryRow?.rightCylinder || null,
          rightAxis: primaryRow?.rightAxis || null,
          rightAdd: primaryRow?.rightAdd || null,
          rightNv: primaryRow?.rightNv || null,
          leftSphere: primaryRow?.leftSphere || null,
          leftCylinder: primaryRow?.leftCylinder || null,
          leftAxis: primaryRow?.leftAxis || null,
          leftAdd: primaryRow?.leftAdd || null,
          leftNv: primaryRow?.leftNv || null,
          pd: primaryRow?.pd || null,
          pdRight: primaryRow?.pdRight || null,
          pdLeft: primaryRow?.pdLeft || null,
          caddRight: primaryRow?.caddRight || null,
          caddLeft: primaryRow?.caddLeft || null,
          clinicalMeta: primaryRow?.clinicalMeta || null,
          rxNumber: rxModeState.rxNumber || null,
          rxCategory: sub.rxCategory,
          lensType: rxModeState.lensType || null,
          doctorName: rxModeState.doctorName || "Optometrist",
          prescribedAt: rxModeState.prescribedAt || new Date().toISOString().split("T")[0],
          createdAt: new Date().toISOString(),
        };

        if (onPrescriptionAdded) {
          onPrescriptionAdded(localRx);
        }

        window.dispatchEvent(new CustomEvent("offline-databank-updated"));
        toast.success("Prescription saved locally! Will sync automatically when online.", { id: loadingToast });
        onClose();
      } catch (err: any) {
        toast.error(err.message || "Failed to save prescription locally.", { id: loadingToast });
      }
    };

    if (!navigator.onLine) {
      await saveOfflinePrescription();
      setIsSubmitting(false);
      return;
    }

    try {
      const res = await savePatientPrescriptionAction(rxPayload);

      if (res.success) {
        toast.success(res.message || "Prescription recorded successfully!", { id: loadingToast });
        router.refresh();
        onClose();
      } else {
        toast.error(res.message || "Failed to record prescription.", { id: loadingToast });
      }
    } catch (err: any) {
      console.warn("[AddPrescriptionModal] Online save failed, fallback to offline:", err);
      await saveOfflinePrescription();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in-50">
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xl w-full max-w-4xl max-h-[90vh] overflow-hidden flex flex-col">
        {/* Modal Header */}
        <div className="py-3 px-5 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-blue-50 text-[#2563eb]">
              <Eye className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 tracking-tight">
                Add Clinical Prescription
              </h2>
              <p className="text-[10px] font-semibold text-slate-400">
                Patient: <span className="text-[#2563eb] font-bold">{customerName}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Modal Form Content */}
        <form
          onSubmit={handleSubmit}
          onKeyDown={(e) => handleEnterKeyNavigation(e)}
          className="overflow-y-auto p-4 space-y-4 flex-1 text-xs"
        >
          <ClinicalPrescriptionCard
            values={{
              rxNumber: rxModeState.rxNumber,
              rxCategory: rxModeState.activeTab,
              lensType: rxModeState.lensType,
              doctorName: rxModeState.doctorName,
              prescribedAt: rxModeState.prescribedAt,
              ...rxModeState.specsDistance,
            }}
            modeValues={rxModeState}
            onModeValuesChange={(updated) => setRxModeState(updated)}
            doctorSuggestions={doctorSuggestions}
          />

          {/* Footer Actions */}
          <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 font-bold rounded-lg text-xs border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <Button
              type="submit"
              disabled={isSubmitting}
              className="h-9 px-5 font-bold rounded-lg text-xs bg-[#2563eb] hover:bg-blue-700 text-white transition-all shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving...
                </>
              ) : (
                <>
                  <Check className="h-3.5 w-3.5" /> Save Prescription
                </>
              )}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
