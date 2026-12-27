"use client";

import React, { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Printer, ArrowLeft, Send, X, PhoneCall, Loader2, CheckCircle2, Download } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateCustomerPhoneAction } from "@/actions/customer.actions";
import { parseWhatsAppTemplate, openWhatsAppChat, sendUniversalWhatsAppMessage } from "@/utils/whatsapp-parser";
import { getWhatsAppTemplateText } from "@/utils/whatsapp-templates";
import { formatCurrency } from "@/lib/utils";
import { safeFormatDateLocale } from "@/lib/invoice-helpers";
import { dispatchWhatsAppMessageAction } from "@/actions/desktop-wa.actions";
import { getLivePublicInvoiceUrl, getLivePublicReceiptUrl, getLivePublicPrescriptionUrl } from "@/lib/gst-utils";
import { resolveOrderPrescriptionPair } from "@/lib/prescription-helpers";
import { buildDocumentPdfFileName, exportElementToA4Pdf, sanitizeDocumentFileSegment } from "@/lib/pdf-export";
import { isPlaceholderPhoneNumber } from "@/lib/invoice-customer-policy";

interface DocumentActionBarProps {
  documentType: "Invoice" | "Receipt" | "Prescription";
  data?: any;
  paperFormat?: "A4" | "A5";
  onPaperFormatChange?: (next: "A4" | "A5") => void;
}

const WhatsAppIcon = () => (
  <svg
    className="w-4 h-4 fill-current"
    viewBox="0 0 24 24"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946C.06 5.348 5.397.01 12.008.01c3.202.001 6.212 1.246 8.477 3.513 2.262 2.268 3.507 5.28 3.505 8.484-.004 6.657-5.34 11.997-11.953 11.997-2.005-.001-3.973-.502-5.724-1.455L0 24zm6.59-4.846c1.6.95 3.188 1.449 4.625 1.451 5.48-.002 9.932-4.448 9.935-9.923.001-2.652-1.03-5.143-2.905-7.018C16.426 1.79 13.931.758 11.28.758c-5.478 0-9.93 4.447-9.934 9.925-.001 1.84.482 3.633 1.4 5.207L1.687 22.3l6.59-1.737zM18.82 15.09c-.317-.159-1.88-.93-2.171-1.036-.29-.105-.503-.158-.714.159-.211.318-.82 1.036-1.006 1.248-.185.213-.37.24-.688.082-1.815-.91-2.997-1.615-4.14-3.582-.28-.487.323-.452.923-1.65.1-.2.05-.375-.025-.533-.075-.16-.625-1.507-.856-2.07-.225-.544-.452-.47-.62-.478-.153-.008-.33-.008-.507-.008-.178 0-.468.067-.714.34-.246.273-.94.92-.94 2.247 0 1.327.962 2.607 1.096 2.785.134.178 1.895 2.898 4.59 4.067.64.278 1.14.444 1.53.567.644.205 1.23.176 1.693.107.518-.077 1.58-.646 1.802-1.24.22-.593.22-1.102.155-1.21-.065-.108-.24-.159-.556-.32z" />
  </svg>
);

export function DocumentActionBar({
  documentType,
  data,
  paperFormat = "A4",
  onPaperFormatChange,
}: DocumentActionBarProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  // Local state for missing phone number dialog
  const [showPhoneModal, setShowPhoneModal] = useState(false);
  const [inputPhone, setInputPhone] = useState("");
  const [isSendingWhatsApp, setIsSendingWhatsApp] = useState(false);
  const [justSentSuccess, setJustSentSuccess] = useState(false);

  const isInvoice = documentType === "Invoice";
  const isPrescription = documentType === "Prescription";
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);

  // Build & open WhatsApp redirection link
  const triggerWhatsAppRedirect = async (phoneNumber: string) => {
    if (!data) return;

    // 1. Resolve template from shop settings (with robust industrial optical default fallback)
    const templateKey = isPrescription
      ? "prescription_sent"
      : isInvoice
      ? "invoice_sent"
      : "order_form_sent";
    const templateConfig = isPrescription
      ? data.shop?.settings?.whatsappTemplates?.["prescription_sent"]
      : data.shop?.settings?.whatsappTemplates?.[templateKey] ||
        data.shop?.settings?.whatsappTemplates?.["receipt_sent"];
    const isEnabled = templateConfig?.enabled ?? true;

    if (!isEnabled) {
      toast.warning(`${documentType} notification trigger is disabled in settings.`);
      return;
    }

    const templateText = getWhatsAppTemplateText(
      templateKey,
      data.shop?.settings?.whatsappTemplates
    );

    const baseInvoiceUrl = getLivePublicInvoiceUrl(data.invoice?.id, typeof window !== "undefined" ? window.location.origin : undefined);
    const invoiceUrl =
      paperFormat === "A5"
        ? `${baseInvoiceUrl}${baseInvoiceUrl.includes("?") ? "&" : "?"}format=a5`
        : baseInvoiceUrl;
    const primaryReceiptId = data.receipt?.id || data.allReceipts?.[0]?.id || data.invoice?.id;
    const orderFormUrl = getLivePublicReceiptUrl(primaryReceiptId, typeof window !== "undefined" ? window.location.origin : undefined);
    const prescriptionUrl = getLivePublicPrescriptionUrl(data.invoice?.id || data.order?.id, typeof window !== "undefined" ? window.location.origin : undefined);
    const targetMediaUrl = isPrescription ? prescriptionUrl : isInvoice ? invoiceUrl : orderFormUrl;

    const prescriptions = data.prescriptions || [];
    const latestRx = isPrescription ? (resolveOrderPrescriptionPair(prescriptions, data.invoice?.createdAt).metaRx || prescriptions[0] || null) : (prescriptions[0] || null);

    // 2. Parse template with variables
    const formattedMessage = parseWhatsAppTemplate(templateText, {
      customer_name: data.customer?.fullName || "Valued Customer",
      shop_name: data.shop?.name || "Clarity Eyecare",
      phone: data.shop?.phone || "",
      shop_address: data.shop?.address || "",
      invoice_number: data.invoice?.invoiceNumber || "",
      receipt_number: data.receipt?.receiptNumber || data.allReceipts?.[0]?.receiptNumber || data.order?.orderNumber || data.invoice?.invoiceNumber || "",
      order_number: data.order?.orderNumber || data.invoice?.invoiceNumber || "",
      amount: formatCurrency(parseFloat(data.invoice?.total || "0")),
      amount_paid: formatCurrency(
        parseFloat(
          (isInvoice
            ? data.invoice?.amountPaid
            : data.receipt?.amountPaid ?? data.allReceipts?.[0]?.amountPaid ?? data.invoice?.amountPaid) || "0"
        )
      ),
      balance_due: formatCurrency(
        parseFloat(
          (isInvoice
            ? data.invoice?.balanceDue
            : data.receipt?.balanceDue ?? data.allReceipts?.[0]?.balanceDue ?? data.invoice?.balanceDue) || "0"
        )
      ),
      payment_method:
        (isInvoice
          ? data.invoice?.paymentMethod
          : data.receipt?.paymentMethod || data.allReceipts?.[0]?.paymentMethod || data.invoice?.paymentMethod) || "CASH",
      fulfillment_status: data.invoice?.fulfillmentStatus || "PROCESSING",
      estimated_delivery: safeFormatDateLocale(data.invoice?.estimatedDelivery, "N/A"),
      invoice_url: isPrescription ? prescriptionUrl : invoiceUrl,
      order_form_url: orderFormUrl,
      prescription_url: prescriptionUrl,
      re_sph: latestRx?.rightSphere ? String(latestRx.rightSphere) : "0.00",
      re_cyl: latestRx?.rightCylinder ? String(latestRx.rightCylinder) : "0.00",
      re_axis: latestRx?.rightAxis ? `${latestRx.rightAxis}°` : "-",
      re_add: latestRx?.rightAdd ? String(latestRx.rightAdd) : "-",
      le_sph: latestRx?.leftSphere ? String(latestRx.leftSphere) : "0.00",
      le_cyl: latestRx?.leftCylinder ? String(latestRx.leftCylinder) : "0.00",
      le_axis: latestRx?.leftAxis ? `${latestRx.leftAxis}°` : "-",
      le_add: latestRx?.leftAdd ? String(latestRx.leftAdd) : "-",
      pd: latestRx?.pd ? String(latestRx.pd) : (latestRx?.pdRight ? `${latestRx.pdRight}/${latestRx?.pdLeft}` : "-"),
      doctor_name: latestRx?.prescribedBy || latestRx?.doctorName || "Optometrist",
    });

    setIsSendingWhatsApp(true);
    try {
      const res = await sendUniversalWhatsAppMessage(
        {
          phoneNumber,
          messageText: formattedMessage,
          mediaUrl: targetMediaUrl,
          mediaType: "DOCUMENT",
          templateKey,
          recipientName: data.customer?.fullName,
          shopId: data.shop?.id,
          shopSettings: data.shop?.settings,
          metadata: {
            documentType,
            invoiceId: data.invoice?.id,
            receiptId: data.receipt?.id || primaryReceiptId,
            publicUrl: targetMediaUrl,
          },
          showToast: false,
        },
        dispatchWhatsAppMessageAction
      );

      if (res.mode === "desktop_assistant") {
        if (res.isDesktopOnline) {
          toast.success("Sent directly via Optical Manager Tool! ✓");
          setJustSentSuccess(true);
          setTimeout(() => setJustSentSuccess(false), 4000);
        } else {
          toast.success("Message queued in Optical Manager Tool! (Sent on reconnect)");
          setJustSentSuccess(true);
          setTimeout(() => setJustSentSuccess(false), 4000);
        }
      } else {
        toast.success("WhatsApp message opened in browser!");
      }
    } catch (err) {
      console.warn("Direct dispatch fallback:", err);
      openWhatsAppChat(phoneNumber, formattedMessage);
      toast.success("WhatsApp message launched in browser!");
    } finally {
      setIsSendingWhatsApp(false);
    }
  };

  const handleWhatsAppSendClick = () => {
    if (!data) return;

    const customerPhone = data.customer?.phone;
    if (customerPhone && customerPhone.trim().length >= 10 && !isPlaceholderPhoneNumber(customerPhone)) {
      triggerWhatsAppRedirect(customerPhone);
    } else {
      // Phone is missing or invalid: show input prompt
      setInputPhone("");
      setShowPhoneModal(true);
    }
  };

  const handleConfirmPhoneSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!data || !inputPhone.trim() || inputPhone.trim().length < 10) {
      toast.error("Please enter a valid WhatsApp phone number (minimum 10 digits).");
      return;
    }

    startTransition(async () => {
      // Save phone number in DB via Server Action
      const res = await updateCustomerPhoneAction(data.customer.id, inputPhone.trim());
      if (res.success) {
        toast.success(res.message);
        setShowPhoneModal(false);
        // Refresh router context and trigger the WhatsApp link
        router.refresh();
        triggerWhatsAppRedirect(inputPhone.trim());
      } else {
        toast.error(res.message || "Failed to update phone number.");
      }
    });
  };

  return (
    <div className="flex flex-wrap gap-3.5 print:hidden mb-6 items-center">
      <Button
        variant="outline"
        onClick={() => router.push(isInvoice ? "/shop/invoices" : "/shop/orders")}
        className="h-11 px-5 font-bold text-slate-700 hover:bg-slate-50 border-slate-200 rounded-xl flex items-center gap-2 cursor-pointer bg-white"
      >
        <ArrowLeft className="h-4 w-4 text-slate-500" /> {isInvoice ? "Back to Invoices" : "Back to Orders"}
      </Button>

      {isInvoice && onPaperFormatChange && (
        <div
          className="inline-flex items-center p-1 bg-white border border-slate-300 rounded-xl shadow-2xs h-11 shrink-0"
          role="group"
          aria-label="Invoice Paper Size"
        >
          {(["A4", "A5"] as const).map((fmt) => {
            const active = paperFormat === fmt;
            return (
              <button
                key={fmt}
                type="button"
                onClick={() => onPaperFormatChange(fmt)}
                className={`h-full px-3.5 rounded-lg text-xs font-extrabold tracking-wider transition-all cursor-pointer ${
                  active
                    ? "bg-[#2563eb] text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
                title={`Switch invoice format to ${fmt} (${fmt === "A5" ? "148×210 mm" : "210×297 mm"})`}
              >
                {fmt}
              </button>
            );
          })}
        </div>
      )}

      <Button
        onClick={() => {
          if (isPrescription && typeof document !== "undefined") {
            const origTitle = document.title;
            const rxPair = resolveOrderPrescriptionPair(data?.prescriptions || [], data?.invoice?.createdAt);
            const rawStore = data?.shop?.name || data?.shop?.organizationName || "Optical_Store";
            const rawRxNum = rxPair.metaRx?.rxNumber || data?.order?.orderNumber || data?.invoice?.invoiceNumber || "RX";
            const cleanStore = sanitizeDocumentFileSegment(rawStore, "Optical_Store");
            const cleanDoc = sanitizeDocumentFileSegment(
              String(rawRxNum).toUpperCase().startsWith("RX") ? String(rawRxNum) : `RX_${rawRxNum}`,
              "RX"
            );
            document.title = `${cleanStore}_${cleanDoc}`;
            window.print();
            setTimeout(() => {
              document.title = origTitle;
            }, 1500);
          } else {
            window.print();
          }
        }}
        className={`h-11 px-5 font-bold text-white rounded-xl shadow-lg active:scale-[0.99] transition-all flex items-center gap-2 cursor-pointer ${
          isInvoice
            ? "bg-indigo-600 hover:bg-indigo-700 shadow-indigo-600/10 hover:shadow-indigo-600/20"
            : "bg-[#0a52c3] hover:bg-[#004bb5] shadow-[#0a52c3]/10 hover:shadow-[#0a52c3]/20"
        }`}
      >
        <Printer className="h-4 w-4" /> Print {isPrescription ? "Prescription" : isInvoice ? (onPaperFormatChange ? `Invoice (${paperFormat})` : "Invoice") : "Order Form"}
      </Button>

      {isPrescription && data && (
        <Button
          type="button"
          variant="outline"
          disabled={isDownloadingPdf}
          onClick={async () => {
            if (isDownloadingPdf) return;
            setIsDownloadingPdf(true);
            try {
              const rxPair = resolveOrderPrescriptionPair(data.prescriptions || [], data.invoice?.createdAt);
              const rawStore = data.shop?.name || data.shop?.organizationName || "Optical_Store";
              const rawRxNum = rxPair.metaRx?.rxNumber || data.order?.orderNumber || data.invoice?.invoiceNumber || "RX";
              const cleanStore = sanitizeDocumentFileSegment(rawStore, "Optical_Store");
              const cleanDoc = sanitizeDocumentFileSegment(
                String(rawRxNum).toUpperCase().startsWith("RX") ? String(rawRxNum) : `RX_${rawRxNum}`,
                "RX"
              );
              const ok = await exportElementToA4Pdf("invoice-print-area", buildDocumentPdfFileName(cleanStore, cleanDoc));
              if (ok) {
                toast.success("Prescription PDF downloaded");
              } else {
                toast.error("Unable to export Prescription PDF");
              }
            } catch {
              toast.error("Unable to export Prescription PDF");
            } finally {
              setIsDownloadingPdf(false);
            }
          }}
          className="h-11 px-5 font-bold text-slate-700 hover:bg-slate-50 border-slate-200 rounded-xl flex items-center gap-2 cursor-pointer bg-white shadow-xs"
        >
          {isDownloadingPdf ? (
            <Loader2 className="h-4 w-4 animate-spin text-[#0a52c3]" />
          ) : (
            <Download className="h-4 w-4 text-[#0a52c3]" />
          )}
          <span>{isDownloadingPdf ? "Downloading..." : "Download PDF"}</span>
        </Button>
      )}

      {data && (
        <Button
          onClick={handleWhatsAppSendClick}
          disabled={isSendingWhatsApp}
          className={`h-11 px-5 font-bold text-white rounded-xl shadow-lg active:scale-[0.99] transition-all flex items-center gap-2 cursor-pointer ${
            justSentSuccess
              ? "bg-emerald-700 shadow-emerald-700/20"
              : "bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/10 hover:shadow-emerald-600/20"
          }`}
        >
          {isSendingWhatsApp ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Sending...</span>
            </>
          ) : justSentSuccess ? (
            <>
              <CheckCircle2 className="w-4 h-4 text-emerald-200" />
              <span>Sent ✓</span>
            </>
          ) : (
            <>
              <WhatsAppIcon />
              <span>Send on WhatsApp</span>
            </>
          )}
        </Button>
      )}

      {/* MISSING PHONE NUMBER MODAL DIALOG */}
      {showPhoneModal && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center z-50 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-2xl max-w-sm w-full mx-4 space-y-4 animate-in zoom-in-95 duration-200 relative">
            <button
              onClick={() => setShowPhoneModal(false)}
              className="absolute top-4 right-4 p-1 rounded-lg text-slate-400 hover:text-slate-650 hover:bg-slate-100 transition-colors"
            >
              <X className="w-4.5 h-4.5" />
            </button>

            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-2xl bg-emerald-50 border border-emerald-100 text-emerald-600 shrink-0">
                <PhoneCall className="w-5 h-5" />
              </div>
              <div className="space-y-0.5">
                <h4 className="text-xs font-black uppercase text-slate-800 tracking-wider">WhatsApp Number Required</h4>
                <p className="text-[10px] text-slate-400 font-bold uppercase">Enter phone to send invoice notification</p>
              </div>
            </div>

            <form onSubmit={handleConfirmPhoneSubmit} className="space-y-4">
              <div className="space-y-1">
                <label className="text-[9px] font-black text-slate-450 uppercase tracking-wider">Customer phone number</label>
                <div className="relative">
                  <input
                    type="tel"
                    required
                    value={inputPhone}
                    onChange={(e) => setInputPhone(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-700 outline-none focus:border-emerald-500 focus:bg-white transition-all"
                  />
                </div>
                <span className="block text-[8px] text-slate-400 font-bold uppercase tracking-wider mt-1.5 italic">
                  Note: Format with country code, without "+" or dashes (e.g. 91xxxxxxxxxx). Number will be saved to the database.
                </span>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPhoneModal(false)}
                  className="flex-1 py-2.5 border border-slate-200 hover:bg-slate-50 text-slate-500 hover:text-slate-850 font-black rounded-xl text-[10px] uppercase tracking-wider transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl text-[10px] uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-md shadow-emerald-500/10 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" /> {isPending ? "Saving..." : "Confirm & Send"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
