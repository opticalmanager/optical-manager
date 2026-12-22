"use client";

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, PhoneCall, Send, X } from "lucide-react";

interface WhatsAppPhonePromptModalProps {
  isOpen: boolean;
  customerName?: string | null;
  canSaveToProfile?: boolean;
  isSubmitting?: boolean;
  onClose: () => void;
  onConfirm: (phone10: string, saveToProfile: boolean) => void | Promise<void>;
}

/**
 * Portal-rendered prompt shown whenever a user triggers a WhatsApp action
 * for a customer/order billed without a valid 10-digit mobile number.
 */
export function WhatsAppPhonePromptModal({
  isOpen,
  customerName,
  canSaveToProfile = true,
  isSubmitting = false,
  onClose,
  onConfirm,
}: WhatsAppPhonePromptModalProps) {
  const [mounted, setMounted] = useState(false);
  const [inputPhone, setInputPhone] = useState("");
  const [saveToProfile, setSaveToProfile] = useState(true);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (isOpen) {
      setInputPhone("");
      setSaveToProfile(canSaveToProfile);
    }
  }, [isOpen, canSaveToProfile]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen || !mounted) return null;

  const cleanDigits = inputPhone.replace(/\D/g, "").slice(0, 10);
  const isValid = cleanDigits.length === 10;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid || isSubmitting) return;
    await onConfirm(cleanDigits, canSaveToProfile && saveToProfile);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4 animate-in fade-in duration-150"
      onClick={(e) => {
        e.stopPropagation();
        if (!isSubmitting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="wa-phone-prompt-title"
        className="bg-white rounded-2xl shadow-2xl border border-slate-200/80 p-5 max-w-sm w-full space-y-4 animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
            <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <PhoneCall className="w-4 h-4" />
            </div>
            <span id="wa-phone-prompt-title">No Phone Number Available</span>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Close"
            className="text-slate-400 hover:text-slate-600 transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-600 font-medium leading-relaxed">
          No mobile number is saved for{" "}
          <strong className="text-slate-900">
            {customerName?.trim() || "this customer"}
          </strong>
          . Please enter a valid 10-digit mobile number to send on WhatsApp.
        </p>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                Customer Mobile Number <span className="text-rose-500">*</span>
              </label>
              <span
                className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                  isValid
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-slate-100 text-slate-500"
                }`}
              >
                {cleanDigits.length}/10 digits
              </span>
            </div>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 select-none">
                +91
              </span>
              <input
                type="tel"
                inputMode="numeric"
                autoFocus
                placeholder="9876543210"
                maxLength={10}
                value={cleanDigits}
                onChange={(e) =>
                  setInputPhone(e.target.value.replace(/\D/g, "").slice(0, 10))
                }
                className="w-full h-9.5 pl-11 pr-3 text-sm font-bold tracking-wider font-mono border border-slate-200 rounded-xl focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15"
              />
            </div>
          </div>

          {canSaveToProfile && (
            <label className="flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={saveToProfile}
                onChange={(e) => setSaveToProfile(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span>Save this number to customer profile</span>
            </label>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="flex-1 h-9 px-3 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!isValid || isSubmitting}
              className="flex-1 h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-1.5"
            >
              {isSubmitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>
                {canSaveToProfile && saveToProfile
                  ? "Save & Send"
                  : "Send on WhatsApp"}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
